-- =============================================================================
-- Queue — Migrasi 0004: Link Rapat Meet/Zoom & Link Default Ruang
-- =============================================================================
-- Migrasi terpisah (TIDAK mengubah 0001, 0002, maupun 0003).
-- Jalankan di Supabase SQL Editor SETELAH 0001_init.sql diterapkan.
--
-- Tujuan:
--   1. Memperluas validasi tautan rapat online di database agar menerima
--      Google Meet (`https://meet.google.com/...`) dan Zoom (`https://*.zoom.us/...`
--      atau `https://zoom.us/...`), khusus HTTPS, tanpa melonggarkan RLS.
--   2. Menambah kolom opsional `default_meet_link` pada `public.rooms` DENGAN
--      proteksi privilege tingkat kolom (`GRANT SELECT (id, event_id, name, created_at)`)
--      sehingga peserta yang masih menunggu (`waiting`) tidak dapat membaca
--      `default_meet_link` dari `public.rooms`. Staf membaca daftar ruang lengkap
--      beserta `default_meet_link` melalui RPC `public.get_event_rooms_for_staff`.
--   3. Memperbarui `call_next` dan `set_entry_status` agar saat peserta dipanggil
--      ke ruang yang memiliki `default_meet_link`, link tersebut otomatis disalin
--      ke `public.entry_links` jika staf belum menempel link khusus (`ON CONFLICT DO NOTHING`).
--
-- File ini idempoten sehingga aman dijalankan ulang di Supabase SQL Editor.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Helper validasi link rapat online (HTTPS saja: meet.google.com & *.zoom.us)
-- -----------------------------------------------------------------------------
create or replace function private.is_valid_meeting_link(p_link text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
	v_link text;
	v_host_and_rest text;
	v_slash_pos integer;
	v_host text;
	v_path text;
begin
	if p_link is null then
		return false;
	end if;

	v_link := pg_catalog.btrim(p_link);
	if pg_catalog.char_length(v_link) < 20 or pg_catalog.char_length(v_link) > 500 then
		return false;
	end if;

	-- Wajib https:// dan bebas spasi / karakter kontrol / backslash
	if pg_catalog.left(pg_catalog.lower(v_link), 8) <> 'https://'
		or v_link ~ '[\s\\]'
	then
		return false;
	end if;

	v_host_and_rest := pg_catalog.substr(v_link, 9);
	v_slash_pos := pg_catalog.strpos(v_host_and_rest, '/');
	if v_slash_pos <= 1 then
		return false;
	end if;

	v_host := pg_catalog.lower(pg_catalog.substr(v_host_and_rest, 1, v_slash_pos - 1));
	v_path := pg_catalog.substr(v_host_and_rest, v_slash_pos + 1);

	-- Cegah userinfo spoofing (@) atau port tak standar (:) serta path kosong
	if v_path = '' or v_host ~ '@' or v_host ~ ':' then
		return false;
	end if;

	-- Host yang diterima: meet.google.com dan *.zoom.us (serta zoom.us)
	if v_host = 'meet.google.com'
		or v_host = 'zoom.us'
		or v_host ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+zoom\.us$'
	then
		return v_path ~ '^[A-Za-z0-9._/?=&%+#-]+$';
	end if;

	return false;
end;
$$;

revoke all on function private.is_valid_meeting_link(text) from public, anon, authenticated;
-- Diperlukan oleh constraint CHECK pada tabel rooms saat admin melakukan INSERT/UPDATE
grant execute on function private.is_valid_meeting_link(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Perluas constraint CHECK pada public.entry_links (Meet & Zoom)
-- -----------------------------------------------------------------------------
alter table public.entry_links
	drop constraint if exists entry_links_meet_url_valid;

alter table public.entry_links
	add constraint entry_links_meet_url_valid
	check (private.is_valid_meeting_link(meet_link));

-- -----------------------------------------------------------------------------
-- 3. Kolom opsional default_meet_link pada public.rooms + isolasi hak SELECT
-- -----------------------------------------------------------------------------
alter table public.rooms
	add column if not exists default_meet_link text;

alter table public.rooms
	drop constraint if exists rooms_default_meet_link_valid;

alter table public.rooms
	add constraint rooms_default_meet_link_valid
	check (default_meet_link is null or private.is_valid_meeting_link(default_meet_link));

comment on column public.rooms.default_meet_link is
	'Tautan rapat default opsional (Meet/Zoom HTTPS) untuk ruang ini. Tidak di-GRANT untuk SELECT langsung oleh authenticated agar peserta waiting tidak bisa mengintip link.';

-- Cabut SELECT tingkat tabel pada `public.rooms` dari `authenticated`, lalu berikan
-- SELECT hanya pada kolom publik non-sensitif (tanpa `default_meet_link`).
-- RLS `rooms_select_staff_or_participant` dan `rooms_*_admin_only` tetap utuh.
revoke select, insert, update, delete on table public.rooms from authenticated;
grant select (id, event_id, name, created_at) on table public.rooms to authenticated;
grant insert (event_id, name, default_meet_link) on table public.rooms to authenticated;
grant update (name, default_meet_link) on table public.rooms to authenticated;
grant delete on table public.rooms to authenticated;

-- -----------------------------------------------------------------------------
-- 4. RPC khusus staf untuk membaca daftar ruang beserta default_meet_link
-- -----------------------------------------------------------------------------
create or replace function public.get_event_rooms_for_staff(event_id uuid)
returns setof public.rooms
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	if not private.is_event_staff(get_event_rooms_for_staff.event_id) then
		raise exception 'Forbidden: event staff role required'
			using errcode = '42501';
	end if;

	return query
	select r.*
	from public.rooms r
	where r.event_id = get_event_rooms_for_staff.event_id
	order by r.name asc;
end;
$$;

revoke all on function public.get_event_rooms_for_staff(uuid) from public, anon, authenticated;
grant execute on function public.get_event_rooms_for_staff(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. Perbarui assign_meet_link(entry_id, link) agar menerima Google Meet & Zoom
-- -----------------------------------------------------------------------------
create or replace function public.assign_meet_link(entry_id uuid, link text)
returns public.entry_links
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_link text;
	v_event_id uuid;
	v_result public.entry_links;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	v_link := pg_catalog.btrim(coalesce(assign_meet_link.link, ''));
	if not private.is_valid_meeting_link(v_link) then
		raise exception 'Meeting link must be a valid https:// Google Meet or Zoom URL'
			using errcode = '22023';
	end if;

	select qe.event_id
	into v_event_id
	from public.queue_entries qe
	where qe.id = assign_meet_link.entry_id;

	if not found then
		raise exception 'Queue entry not found'
			using errcode = 'P0002';
	end if;

	if not private.is_event_staff(v_event_id) then
		raise exception 'Forbidden: event staff role required'
			using errcode = '42501';
	end if;

	insert into public.entry_links (entry_id, meet_link, updated_by, updated_at)
	values (assign_meet_link.entry_id, v_link, v_uid, pg_catalog.now())
	on conflict on constraint entry_links_pkey do update
	set
		meet_link = excluded.meet_link,
		updated_by = excluded.updated_by,
		updated_at = pg_catalog.now()
	returning * into v_result;

	return v_result;
end;
$$;

revoke all on function public.assign_meet_link(uuid, text) from public, anon, authenticated;
grant execute on function public.assign_meet_link(uuid, text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Perbarui call_next(event_id, room_id) untuk menyalin default_meet_link ruang
--    secara otomatis bila peserta belum punya link khusus (staf tetap bisa menimpa).
--    Tetap memakai FOR UPDATE SKIP LOCKED agar dua staf bersamaan tidak pernah
--    memanggil peserta yang sama dua kali.
-- -----------------------------------------------------------------------------
create or replace function public.call_next(event_id uuid, room_id uuid default null)
returns setof public.queue_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_target_id uuid;
	v_default_link text;
	v_entry public.queue_entries;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	if not private.is_event_staff(call_next.event_id) then
		raise exception 'Forbidden: event staff role required'
			using errcode = '42501';
	end if;

	if call_next.room_id is not null then
		select r.default_meet_link
		into v_default_link
		from public.rooms r
		where r.id = call_next.room_id
			and r.event_id = call_next.event_id;

		if not found then
			raise exception 'Room does not belong to this event'
				using errcode = '22023';
		end if;
	end if;

	select qe.id
	into v_target_id
	from public.queue_entries qe
	where qe.event_id = call_next.event_id
		and qe.status = 'waiting'
	order by qe.number asc
	limit 1
	for update skip locked;

	if not found then
		return;
	end if;

	update public.queue_entries qe
	set
		status = 'called',
		room_id = call_next.room_id,
		called_at = pg_catalog.now()
	where qe.id = v_target_id
	returning qe.* into v_entry;

	if v_default_link is not null and private.is_valid_meeting_link(v_default_link) then
		insert into public.entry_links (entry_id, meet_link, updated_by, updated_at)
		values (v_entry.id, v_default_link, v_uid, pg_catalog.now())
		on conflict on constraint entry_links_pkey do nothing;
	end if;

	return next v_entry;
	return;
end;
$$;

revoke all on function public.call_next(uuid, uuid) from public, anon, authenticated;
grant execute on function public.call_next(uuid, uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. Perbarui set_entry_status(entry_id, new_status, room_id default null)
--    - Kompatibel mundur dengan pemanggilan 2 parameter `(entry_id, new_status)`.
--    - Saat memanggil entri spesifik (`waiting -> called`) dengan `room_id`,
--      ruang disimpan dan `default_meet_link` ruang otomatis diterapkan jika
--      belum ada link khusus (`ON CONFLICT DO NOTHING`).
-- -----------------------------------------------------------------------------
drop function if exists public.set_entry_status(uuid, text);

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
	if v_new_status not in ('waiting', 'called', 'in_progress', 'done', 'skipped') then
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
