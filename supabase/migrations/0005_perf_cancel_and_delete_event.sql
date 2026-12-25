-- =============================================================================
-- Queue — Migrasi 0005: Indeks Performa, Status Cancelled, Batal & Re-Check-In
-- =============================================================================
-- Migrasi terpisah (TIDAK mengubah 0001, 0002, 0003, maupun 0004).
-- Jalankan di Supabase SQL Editor SETELAH 0001..0004 diterapkan.
--
-- Tujuan:
--   1. Menambahkan indeks komposit untuk mempercepat query dashboard, panel staf,
--      filter status antrian, dan pemeriksaan RLS (event_members & queue_entries).
--   2. Menambahkan status `cancelled` pada `public.queue_entries` (peserta
--      membatalkan antrian sendiri saat masih `waiting` atau `called`).
--   3. Menambahkan RPC `public.cancel_my_entry(entry_id)` (SECURITY DEFINER,
--      validasi `auth.uid()` pemilik entri, `search_path = ''`): mengubah status
--      `waiting`/`called` -> `cancelled`, mengosongkan `room_id`, mengisi
--      `finished_at`, serta menghapus `entry_links` miliknya.
--   4. Memperbarui `public.check_in(event_code)` agar peserta yang sebelumnya
--      berstatus `cancelled` dapat check-in lagi dengan nomor BARU di belakang
--      (`max(number) + 1`) dan `checked_in_at` baru (tetap atomik dengan advisory
--      lock dan tetap mencegah check-in ganda untuk status lain).
--   5. Memastikan `call_next` mengabaikan `cancelled` dan `set_entry_status`
--      menolak transisi staf dari/ke `cancelled`.
--   6. Catatan hapus acara: `public.delete_event_data(event_id)` dari migrasi
--      0001 sudah menghapus baris `public.events` beserta seluruh data terkait
--      secara cascade (`rooms`, `event_members`, `queue_entries`, `entry_links`),
--      hanya untuk admin acara.
--
-- File ini idempoten sehingga aman dijalankan ulang di Supabase SQL Editor.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Indeks performa (idempoten)
-- -----------------------------------------------------------------------------
create index if not exists event_members_user_id_idx
	on public.event_members (user_id);

create index if not exists event_members_event_user_role_idx
	on public.event_members (event_id, user_id, role);

create index if not exists queue_entries_user_id_idx
	on public.queue_entries (user_id);

create index if not exists queue_entries_user_checked_in_idx
	on public.queue_entries (user_id, checked_in_at desc);

create index if not exists queue_entries_event_status_number_idx
	on public.queue_entries (event_id, status, number);

-- -----------------------------------------------------------------------------
-- 2. Perluas constraint status `queue_entries` untuk menyertakan `cancelled`
-- -----------------------------------------------------------------------------
alter table public.queue_entries
	drop constraint if exists queue_entries_status_valid;

alter table public.queue_entries
	add constraint queue_entries_status_valid
	check (status in ('waiting', 'called', 'in_progress', 'done', 'skipped', 'cancelled'));

-- -----------------------------------------------------------------------------
-- 3. RPC baru: cancel_my_entry(entry_id)
--    - Hanya pemilik entri (`auth.uid() = queue_entries.user_id`).
--    - Hanya diizinkan ketika status saat ini `waiting` atau `called`.
--    - Mengubah status menjadi `cancelled`, mengosongkan `room_id`, mengisi
--      `finished_at = now()`, dan menghapus `entry_links` milik entri tersebut.
--    - Perubahan pada `queue_entries` otomatis disiarkan oleh Realtime ke panel staf.
-- -----------------------------------------------------------------------------
create or replace function public.cancel_my_entry(entry_id uuid)
returns public.queue_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_entry public.queue_entries;
	v_updated public.queue_entries;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	select qe.*
	into v_entry
	from public.queue_entries qe
	where qe.id = cancel_my_entry.entry_id
	for update;

	if not found then
		raise exception 'Queue entry not found'
			using errcode = 'P0002';
	end if;

	if v_entry.user_id <> v_uid then
		raise exception 'Forbidden: only the queue entry owner can cancel'
			using errcode = '42501';
	end if;

	if v_entry.status not in ('waiting', 'called') then
		raise exception 'Only waiting or called entries can be cancelled'
			using errcode = 'P0001';
	end if;

	update public.queue_entries qe
	set
		status = 'cancelled',
		room_id = null,
		finished_at = pg_catalog.now()
	where qe.id = v_entry.id
	returning qe.* into v_updated;

	delete from public.entry_links el
	where el.entry_id = v_entry.id;

	return v_updated;
end;
$$;

comment on function public.cancel_my_entry(uuid) is
	'Membatalkan entri antrian milik peserta sendiri (khusus status waiting atau called) menjadi cancelled.';

revoke all on function public.cancel_my_entry(uuid) from public, anon, authenticated;
grant execute on function public.cancel_my_entry(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Perbarui check_in(event_code):
--    - Jika acara `open` dan peserta belum punya entri -> buat baru (max + 1).
--    - Jika peserta punya entri berstatus `cancelled` -> aktifkan kembali dengan
--      nomor BARU di belakang (`max(number) + 1`) dan `checked_in_at = now()`,
--      serta reset room_id/called_at/started_at/finished_at.
--    - Jika peserta punya entri dengan status lain (`waiting`, `called`,
--      `in_progress`, `done`, `skipped`) -> kembalikan entri yang sudah ada
--      (tetap mencegah check-in ganda).
-- -----------------------------------------------------------------------------
create or replace function public.check_in(event_code text)
returns public.queue_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_code text;
	v_event public.events;
	v_existing public.queue_entries;
	v_profile public.profiles;
	v_next_number integer;
	v_entry public.queue_entries;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	v_code := pg_catalog.upper(pg_catalog.btrim(coalesce(check_in.event_code, '')));
	if v_code = '' then
		raise exception 'Event code is required'
			using errcode = '22023';
	end if;

	select e.*
	into v_event
	from public.events e
	where e.code = v_code;

	if not found then
		raise exception 'Event not found'
			using errcode = 'P0002';
	end if;

	-- Kunci level transaksi per acara agar penomoran dan check-in / re-check-in atomik.
	perform pg_catalog.pg_advisory_xact_lock(
		pg_catalog.hashtextextended('queue_check_in:' || v_event.id::text, 0)
	);

	-- Baca ulang status acara setelah memegang kunci agar konsisten jika acara baru ditutup.
	select e.*
	into v_event
	from public.events e
	where e.id = v_event.id;

	if not found then
		raise exception 'Event not found'
			using errcode = 'P0002';
	end if;

	if v_event.status <> 'open' then
		raise exception 'Event is closed for check-in'
			using errcode = 'P0001';
	end if;

	select qe.*
	into v_existing
	from public.queue_entries qe
	where qe.event_id = v_event.id
		and qe.user_id = v_uid
	for update;

	if found and v_existing.status <> 'cancelled' then
		return v_existing;
	end if;

	v_profile := private.ensure_profile_for_user(v_uid);

	select coalesce(pg_catalog.max(qe.number), 0) + 1
	into v_next_number
	from public.queue_entries qe
	where qe.event_id = v_event.id;

	if found and v_existing.status = 'cancelled' then
		delete from public.entry_links el
		where el.entry_id = v_existing.id;

		update public.queue_entries qe
		set
			number = v_next_number,
			display_name = v_profile.display_name,
			status = 'waiting',
			room_id = null,
			checked_in_at = pg_catalog.now(),
			called_at = null,
			started_at = null,
			finished_at = null
		where qe.id = v_existing.id
		returning qe.* into v_entry;

		return v_entry;
	end if;

	insert into public.queue_entries (
		event_id,
		user_id,
		number,
		display_name,
		status,
		checked_in_at
	)
	values (
		v_event.id,
		v_uid,
		v_next_number,
		v_profile.display_name,
		'waiting',
		pg_catalog.now()
	)
	returning * into v_entry;

	return v_entry;
end;
$$;

revoke all on function public.check_in(text) from public, anon, authenticated;
grant execute on function public.check_in(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Perbarui set_entry_status agar mengenali status `cancelled` di enum/check
--    sambil tetap MENOLAK transisi staf dari atau ke `cancelled`.
--    (call_next sudah memfilter `status = 'waiting'` sehingga otomatis mengabaikan `cancelled`.)
-- -----------------------------------------------------------------------------
create or replace function public.set_entry_status(
	entry_id uuid,
	new_status text,
	room_id uuid default null
)
returns public.queue_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_new_status text;
	v_entry public.queue_entries;
	v_updated public.queue_entries;
	v_default_link text;
	v_allowed boolean := false;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	v_new_status := pg_catalog.btrim(coalesce(set_entry_status.new_status, ''));
	if v_new_status not in ('waiting', 'called', 'in_progress', 'done', 'skipped', 'cancelled') then
		raise exception 'Invalid queue status: %', v_new_status
			using errcode = '22023';
	end if;

	select qe.*
	into v_entry
	from public.queue_entries qe
	where qe.id = set_entry_status.entry_id
	for update;

	if not found then
		raise exception 'Queue entry not found'
			using errcode = 'P0002';
	end if;

	if not private.is_event_staff(v_entry.event_id) then
		raise exception 'Forbidden: event staff role required'
			using errcode = '42501';
	end if;

	-- Staf tidak boleh mengubah status ke/dari `cancelled` (hanya peserta via cancel_my_entry / check_in).
	v_allowed :=
		(v_entry.status = 'waiting' and v_new_status in ('called', 'skipped'))
		or (v_entry.status = 'called' and v_new_status in ('in_progress', 'skipped'))
		or (v_entry.status = 'in_progress' and v_new_status = 'done')
		or (v_entry.status = 'skipped' and v_new_status = 'waiting');

	if not v_allowed then
		raise exception 'Invalid status transition from % to %', v_entry.status, v_new_status
			using errcode = 'P0001';
	end if;

	if v_new_status = 'called' and set_entry_status.room_id is not null then
		select r.default_meet_link
		into v_default_link
		from public.rooms r
		where r.id = set_entry_status.room_id
			and r.event_id = v_entry.event_id;

		if not found then
			raise exception 'Room does not belong to this event'
				using errcode = '22023';
		end if;
	end if;

	update public.queue_entries qe
	set
		status = v_new_status,
		called_at = case
			when v_new_status = 'called' then pg_catalog.now()
			when v_new_status = 'waiting' then null
			else qe.called_at
		end,
		started_at = case
			when v_new_status = 'in_progress' then pg_catalog.now()
			when v_new_status = 'waiting' then null
			else qe.started_at
		end,
		finished_at = case
			when v_new_status = 'done' then pg_catalog.now()
			when v_new_status in ('waiting', 'skipped') then null
			else qe.finished_at
		end,
		room_id = case
			when v_new_status = 'called' then coalesce(set_entry_status.room_id, qe.room_id)
			when v_new_status in ('waiting', 'skipped') then null
			else qe.room_id
		end
	where qe.id = v_entry.id
	returning qe.* into v_updated;

	if v_new_status = 'called'
		and v_default_link is not null
		and private.is_valid_meeting_link(v_default_link)
	then
		insert into public.entry_links (entry_id, meet_link, updated_by, updated_at)
		values (v_updated.id, v_default_link, v_uid, pg_catalog.now())
		on conflict on constraint entry_links_pkey do nothing;
	end if;

	return v_updated;
end;
$$;

revoke all on function public.set_entry_status(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.set_entry_status(uuid, text, uuid) to authenticated, service_role;

commit;
