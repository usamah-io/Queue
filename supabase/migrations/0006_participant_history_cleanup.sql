-- =============================================================================
-- Queue — Migrasi 0006: Pembersihan Riwayat "Antrian Saya" Lintas Perangkat
-- =============================================================================
-- Migrasi terpisah (TIDAK mengubah 0001, 0002, 0003, 0004, maupun 0005).
-- Jalankan di Supabase SQL Editor SETELAH 0001..0005 diterapkan.
--
-- Tujuan:
--   1. Menambahkan kolom opsional `hidden_by_participant_at timestamptz` pada
--      `public.queue_entries` agar peserta dapat membersihkan riwayat antrian
--      secara permanen lintas perangkat TANPA menghapus baris `queue_entries`
--      (statistik panitia tetap utuh & aturan 1 akun 1 check-in tetap aman).
--   2. Menambahkan indeks parsial untuk mempercepat query "Antrian Saya" dan
--      hitungan badge antrian aktif di navigasi.
--   3. Menambahkan 2 RPC aman (`SECURITY DEFINER`, `search_path = ''`, validasi
--      `auth.uid()`):
--      - `public.hide_my_queue_entry(entry_id uuid)`
--      - `public.clear_my_queue_history()`
--   4. Memperbarui `public.check_in(event_code)` dan `public.set_entry_status`
--      agar `hidden_by_participant_at` otomatis di-reset ke `null` bila entri
--      diaktifkan kembali (`cancelled -> waiting` atau `skipped -> waiting`).
--
-- File ini idempoten sehingga aman dijalankan ulang di Supabase SQL Editor.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Kolom arsip/sembunyikan milik peserta pada public.queue_entries
-- -----------------------------------------------------------------------------
alter table public.queue_entries
	add column if not exists hidden_by_participant_at timestamptz;

comment on column public.queue_entries.hidden_by_participant_at is
	'Waktu saat peserta membersihkan entri riwayat dari daftar "Antrian Saya" lintas perangkat. Tidak menghapus baris sehingga statistik panitia dan pencegahan check-in ganda tetap utuh.';

-- Indeks parsial untuk query daftar "Antrian Saya" (yang belum dibersihkan)
create index if not exists queue_entries_user_visible_checked_in_idx
	on public.queue_entries (user_id, checked_in_at desc)
	where hidden_by_participant_at is null;

-- Indeks parsial untuk hitungan badge antrian aktif di sidebar/navigasi
create index if not exists queue_entries_user_active_idx
	on public.queue_entries (user_id)
	where status in ('waiting', 'called', 'in_progress');

-- -----------------------------------------------------------------------------
-- 2. RPC: hide_my_queue_entry(entry_id)
--    - Hanya pemilik entri (`auth.uid() = queue_entries.user_id`).
--    - Hanya diizinkan untuk status riwayat: `done`, `cancelled`, atau `skipped`
--      ketika acara terkait sudah berstatus `closed`.
--    - Mengisi `hidden_by_participant_at = coalesce(hidden_by_participant_at, now())`.
-- -----------------------------------------------------------------------------
create or replace function public.hide_my_queue_entry(entry_id uuid)
returns public.queue_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_entry public.queue_entries;
	v_event_status text;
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
	where qe.id = hide_my_queue_entry.entry_id
	for update;

	if not found then
		raise exception 'Queue entry not found'
			using errcode = 'P0002';
	end if;

	if v_entry.user_id <> v_uid then
		raise exception 'Forbidden: only the queue entry owner can hide history'
			using errcode = '42501';
	end if;

	select e.status
	into v_event_status
	from public.events e
	where e.id = v_entry.event_id;

	if not (
		v_entry.status in ('done', 'cancelled')
		or (v_entry.status = 'skipped' and v_event_status = 'closed')
	) then
		raise exception 'Only completed, cancelled, or closed-event skipped entries can be cleared'
			using errcode = 'P0001';
	end if;

	update public.queue_entries qe
	set hidden_by_participant_at = coalesce(qe.hidden_by_participant_at, pg_catalog.now())
	where qe.id = v_entry.id
	returning qe.* into v_updated;

	return v_updated;
end;
$$;

comment on function public.hide_my_queue_entry(uuid) is
	'Membersihkan satu entri riwayat milik peserta sendiri dari daftar "Antrian Saya" lintas perangkat tanpa menghapus data statistik.';

revoke all on function public.hide_my_queue_entry(uuid) from public, anon, authenticated;
grant execute on function public.hide_my_queue_entry(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. RPC: clear_my_queue_history()
--    - Membersihkan seluruh entri riwayat milik pengguna saat ini (`auth.uid()`)
--      yang berstatus `done`, `cancelled`, atau `skipped` pada acara `closed`
--      dan belum dibersihkan sebelumnya.
--    - Mengembalikan jumlah baris yang dibersihkan.
-- -----------------------------------------------------------------------------
create or replace function public.clear_my_queue_history()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_cleared_count integer := 0;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	update public.queue_entries qe
	set hidden_by_participant_at = pg_catalog.now()
	from public.events e
	where qe.event_id = e.id
		and qe.user_id = v_uid
		and qe.hidden_by_participant_at is null
		and (
			qe.status in ('done', 'cancelled')
			or (qe.status = 'skipped' and e.status = 'closed')
		);

	get diagnostics v_cleared_count = row_count;
	return v_cleared_count;
end;
$$;

comment on function public.clear_my_queue_history() is
	'Membersihkan semua entri riwayat (selesai, dibatalkan, atau dilewati pada acara tertutup) milik peserta saat ini di semua perangkat.';

revoke all on function public.clear_my_queue_history() from public, anon, authenticated;
grant execute on function public.clear_my_queue_history() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. Perbarui check_in(event_code):
--    - Mempertahankan seluruh aturan 0005 (advisory lock, cegah check-in ganda,
--      re-check-in dari `cancelled` mendapat nomor baru max + 1).
--    - Mereset `hidden_by_participant_at = null` saat entri `cancelled`
--      diaktifkan kembali sehingga muncul lagi di "Antrian Saya".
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
			finished_at = null,
			hidden_by_participant_at = null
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
		checked_in_at,
		hidden_by_participant_at
	)
	values (
		v_event.id,
		v_uid,
		v_next_number,
		v_profile.display_name,
		'waiting',
		pg_catalog.now(),
		null
	)
	returning * into v_entry;

	return v_entry;
end;
$$;

revoke all on function public.check_in(text) from public, anon, authenticated;
grant execute on function public.check_in(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Perbarui set_entry_status(entry_id, new_status, room_id):
--    - Mempertahankan seluruh aturan 0004 & 0005.
--    - Jika staf mengembalikan entri `skipped -> waiting`, reset
--      `hidden_by_participant_at = null` agar kembali tampil di daftar peserta.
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
		end,
		hidden_by_participant_at = case
			when v_new_status = 'waiting' then null
			else qe.hidden_by_participant_at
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
