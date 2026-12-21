-- =============================================================================
-- Queue — Migrasi Awal Database (0001_init.sql)
-- =============================================================================
-- Dirancang untuk proyek Supabase dengan pengaturan:
--   - "Grant API access to new tables automatically" = OFF
--   - "Enable RLS on new tables automatically"       = ON
--
-- Prinsip keamanan utama:
--   1. Semua tabel di schema `public` mengaktifkan RLS secara eksplisit.
--   2. Semua hak akses tabel & fungsi diberikan lewat GRANT eksplisit (least privilege).
--   3. Role `anon` tidak memiliki akses ke tabel maupun fungsi antrian.
--   4. Role `authenticated` TIDAK boleh INSERT/UPDATE/DELETE langsung ke
--      `queue_entries` atau `entry_links`; semua mutasi wajib lewat fungsi RPC
--      SECURITY DEFINER yang memvalidasi `auth.uid()`, peran, dan transisi status.
--   5. Fungsi helper RLS & trigger disimpan di schema `private` (tidak diekspos Data API).
--   6. Minimisasi data pribadi: `queue_entries` tidak menyimpan email maupun nama lengkap.
--
-- File ini ditulis se-idempoten mungkin agar aman dijalankan ulang di Supabase SQL Editor.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Schema internal (tidak diekspos ke Data API / PostgREST)
-- -----------------------------------------------------------------------------
create schema if not exists private;

revoke all on schema private from public;
revoke all on schema private from anon;
grant usage on schema private to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Fungsi utilitas murni di schema `private`
-- -----------------------------------------------------------------------------

-- Membentuk nama tampilan publik yang ramah privasi (nama depan + inisial nama belakang).
-- Tidak pernah mengambil atau menyimpan email.
create or replace function private.derive_display_name(p_full_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
	v_clean text;
	v_parts text[];
	v_first text;
	v_last_initial text;
begin
	v_clean := pg_catalog.btrim(pg_catalog.regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
	if v_clean = '' then
		return 'Peserta';
	end if;

	v_parts := pg_catalog.string_to_array(v_clean, ' ');
	v_first := pg_catalog.left(v_parts[1], 40);

	if pg_catalog.array_length(v_parts, 1) >= 2 then
		v_last_initial := pg_catalog.upper(pg_catalog.left(v_parts[pg_catalog.array_length(v_parts, 1)], 1));
		return pg_catalog.left(v_first || ' ' || v_last_initial || '.', 60);
	end if;

	return v_first;
end;
$$;

-- Menghasilkan kode acara pendek unik (alfanumerik kapital tanpa karakter ambigu 0/O/1/I/L)
-- memakai pg_catalog.gen_random_uuid() bawaan PostgreSQL tanpa bergantung ekstensi tambahan.
create or replace function private.generate_event_code(p_len integer default 6)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
	v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
	v_alpha_len constant integer := 31;
	v_bytes bytea;
	v_code text := '';
	v_i integer;
	v_byte integer;
begin
	if p_len < 4 or p_len > 16 then
		raise exception 'Event code length must be between 4 and 16'
			using errcode = '22023';
	end if;

	v_bytes := pg_catalog.decode(
		pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
		'hex'
	);

	for v_i in 1..p_len loop
		v_byte := pg_catalog.get_byte(v_bytes, v_i - 1);
		v_code := v_code || pg_catalog.substr(v_alphabet, (v_byte % v_alpha_len) + 1, 1);
	end loop;

	return v_code;
end;
$$;

revoke all on function private.derive_display_name(text) from public, anon, authenticated;
grant execute on function private.derive_display_name(text) to service_role;

revoke all on function private.generate_event_code(integer) from public, anon, authenticated;
grant execute on function private.generate_event_code(integer) to service_role;

-- -----------------------------------------------------------------------------
-- 3. Tabel utama di schema `public`
-- -----------------------------------------------------------------------------

-- 3.1 profiles: profil minimal yang tersinkron dari auth.users.
-- Tidak menyimpan email agar tidak terjadi duplikasi data sensitif.
create table if not exists public.profiles (
	id uuid primary key references auth.users(id) on delete cascade,
	full_name text not null default '',
	display_name text not null,
	created_at timestamptz not null default pg_catalog.now(),
	constraint profiles_full_name_len check (pg_catalog.char_length(full_name) <= 120),
	constraint profiles_display_name_len check (pg_catalog.char_length(pg_catalog.btrim(display_name)) between 1 and 60)
);

comment on table public.profiles is
	'Profil minimal pengguna (id = auth.users.id). full_name hanya terlihat oleh pemilik profil dan staf acara tempat pengguna terlibat.';

-- 3.2 events: acara interview beserta kode pendek QR (/e/<code>).
create table if not exists public.events (
	id uuid primary key default pg_catalog.gen_random_uuid(),
	code text not null,
	name text not null,
	status text not null default 'open',
	created_by uuid references public.profiles(id) on delete set null,
	created_at timestamptz not null default pg_catalog.now(),
	constraint events_code_unique unique (code),
	constraint events_code_format check (code ~ '^[A-Z0-9]{4,16}$'),
	constraint events_name_len check (pg_catalog.char_length(pg_catalog.btrim(name)) between 1 and 120),
	constraint events_status_valid check (status in ('open', 'closed'))
);

comment on table public.events is
	'Daftar acara interview. Pembuatan acara melalui RPC create_event() agar pembuat otomatis menjadi admin.';

-- 3.3 event_members: daftar staf (admin / interviewer) per acara.
create table if not exists public.event_members (
	event_id uuid not null references public.events(id) on delete cascade,
	user_id uuid not null references public.profiles(id) on delete cascade,
	role text not null,
	created_at timestamptz not null default pg_catalog.now(),
	primary key (event_id, user_id),
	constraint event_members_role_valid check (role in ('admin', 'interviewer'))
);

comment on table public.event_members is
	'Keanggotaan staf acara (admin atau interviewer). Sumber kebenaran otorisasi (bukan user_metadata).';

-- 3.4 rooms: ruang interview milik sebuah acara.
create table if not exists public.rooms (
	id uuid primary key default pg_catalog.gen_random_uuid(),
	event_id uuid not null references public.events(id) on delete cascade,
	name text not null,
	created_at timestamptz not null default pg_catalog.now(),
	constraint rooms_event_name_unique unique (event_id, name),
	constraint rooms_name_len check (pg_catalog.char_length(pg_catalog.btrim(name)) between 1 and 80)
);

comment on table public.rooms is
	'Ruang interview dalam sebuah acara. Hanya admin acara yang boleh membuat/mengubah/menghapus.';

-- 3.5 queue_entries: entri antrian peserta per acara.
-- PENTING: JANGAN simpan email atau nama lengkap di tabel ini.
create table if not exists public.queue_entries (
	id uuid primary key default pg_catalog.gen_random_uuid(),
	event_id uuid not null references public.events(id) on delete cascade,
	user_id uuid not null references public.profiles(id) on delete cascade,
	number integer not null,
	display_name text not null,
	status text not null default 'waiting',
	room_id uuid references public.rooms(id) on delete set null,
	checked_in_at timestamptz not null default pg_catalog.now(),
	called_at timestamptz,
	started_at timestamptz,
	finished_at timestamptz,
	constraint queue_entries_event_user_unique unique (event_id, user_id),
	constraint queue_entries_event_number_unique unique (event_id, number),
	constraint queue_entries_number_positive check (number > 0),
	constraint queue_entries_display_name_len check (pg_catalog.char_length(pg_catalog.btrim(display_name)) between 1 and 60),
	constraint queue_entries_status_valid check (status in ('waiting', 'called', 'in_progress', 'done', 'skipped'))
);

comment on table public.queue_entries is
	'Antrian peserta per acara (hanya display_name publik, tanpa email/nama lengkap). Mutasi wajib via RPC.';

-- 3.6 entry_links: pemisahan tautan Google Meet agar tidak pernah bocor ke peserta lain.
create table if not exists public.entry_links (
	entry_id uuid primary key references public.queue_entries(id) on delete cascade,
	meet_link text not null,
	updated_by uuid references public.profiles(id) on delete set null,
	updated_at timestamptz not null default pg_catalog.now(),
	constraint entry_links_meet_url_valid check (
		meet_link ~ '^https://meet\.google\.com/[A-Za-z0-9._/?=&%-]+$'
		and pg_catalog.char_length(meet_link) between 25 and 255
	)
);

comment on table public.entry_links is
	'Tautan Google Meet per entri antrian, dipisah dari queue_entries agar hanya terbaca oleh staf acara dan pemilik entri saat dipersilakan masuk.';

-- -----------------------------------------------------------------------------
-- 4. Indeks (termasuk seluruh kolom FK, pencarian RLS, dan partial index antrian)
-- -----------------------------------------------------------------------------
create index if not exists events_created_by_idx
	on public.events (created_by)
	where created_by is not null;

create index if not exists event_members_user_id_idx
	on public.event_members (user_id);

create index if not exists queue_entries_user_id_idx
	on public.queue_entries (user_id);

create index if not exists queue_entries_room_id_idx
	on public.queue_entries (room_id)
	where room_id is not null;

-- Partial index khusus untuk mempercepat call_next() (antrian waiting berurutan nomor terkecil)
create index if not exists queue_entries_waiting_order_idx
	on public.queue_entries (event_id, number)
	where status = 'waiting';

create index if not exists entry_links_updated_by_idx
	on public.entry_links (updated_by)
	where updated_by is not null;

-- -----------------------------------------------------------------------------
-- 5. Trigger otomatis pembuatan profil saat pengguna baru login (auth.users)
-- -----------------------------------------------------------------------------
create or replace function private.ensure_profile_for_user(p_user_id uuid)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_profile public.profiles;
	v_full_name text;
	v_display_name text;
begin
	select p.*
	into v_profile
	from public.profiles p
	where p.id = p_user_id;

	if found then
		return v_profile;
	end if;

	select pg_catalog.left(
		pg_catalog.btrim(
			coalesce(
				nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
				nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
				''
			)
		),
		120
	)
	into v_full_name
	from auth.users u
	where u.id = p_user_id;

	if not found then
		raise exception 'Authenticated user not found'
			using errcode = 'P0002';
	end if;

	v_display_name := private.derive_display_name(v_full_name);

	insert into public.profiles (id, full_name, display_name)
	values (p_user_id, coalesce(v_full_name, ''), v_display_name)
	on conflict (id) do nothing;

	select p.*
	into v_profile
	from public.profiles p
	where p.id = p_user_id;

	return v_profile;
end;
$$;

revoke all on function private.ensure_profile_for_user(uuid) from public, anon, authenticated;
grant execute on function private.ensure_profile_for_user(uuid) to service_role;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_full_name text;
	v_display_name text;
begin
	v_full_name := pg_catalog.left(
		pg_catalog.btrim(
			coalesce(
				nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''),
				nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'name'), ''),
				''
			)
		),
		120
	);

	v_display_name := private.derive_display_name(v_full_name);

	insert into public.profiles (id, full_name, display_name)
	values (new.id, coalesce(v_full_name, ''), v_display_name)
	on conflict (id) do nothing;

	return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated, service_role;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
	after insert on auth.users
	for each row
	execute function private.handle_new_user();

-- Backfill idempoten untuk pengguna yang sudah sempat login sebelum migrasi ini dijalankan.
insert into public.profiles (id, full_name, display_name)
select
	u.id,
	pg_catalog.left(
		pg_catalog.btrim(
			coalesce(
				nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
				nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
				''
			)
		),
		120
	) as full_name,
	private.derive_display_name(
		coalesce(
			nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'full_name'), ''),
			nullif(pg_catalog.btrim(u.raw_user_meta_data ->> 'name'), ''),
			''
		)
	) as display_name
from auth.users u
on conflict (id) do nothing;

-- -----------------------------------------------------------------------------
-- 6. Helper RLS di schema `private` (mencegah rekursi policy, tidak diekspos API)
-- -----------------------------------------------------------------------------
-- Seluruh helper memeriksa `(select auth.uid())` di dalam fungsi dan tidak menerima
-- parameter user_id dari pemanggil.

create or replace function private.is_event_staff(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.event_members em
		where em.event_id = p_event_id
			and em.user_id = (select auth.uid())
			and em.role in ('admin', 'interviewer')
	);
$$;

create or replace function private.is_event_admin(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.event_members em
		where em.event_id = p_event_id
			and em.user_id = (select auth.uid())
			and em.role = 'admin'
	);
$$;

create or replace function private.is_event_participant(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.queue_entries qe
		where qe.event_id = p_event_id
			and qe.user_id = (select auth.uid())
	);
$$;

-- Staf acara boleh membaca profil (full_name) peserta maupun rekan staf di acaranya saja.
create or replace function private.staff_can_view_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.event_members staff
		where staff.user_id = (select auth.uid())
			and (
				exists (
					select 1
					from public.queue_entries qe
					where qe.event_id = staff.event_id
						and qe.user_id = p_profile_id
				)
				or exists (
					select 1
					from public.event_members peer
					where peer.event_id = staff.event_id
						and peer.user_id = p_profile_id
				)
			)
	);
$$;

-- Link Meet hanya terbaca oleh:
--   1. Staf acara (admin / interviewer) dari entri tersebut, ATAU
--   2. Pemilik entri ketika statusnya dipersilakan masuk (`called` atau `in_progress`).
create or replace function private.can_read_entry_link(p_entry_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.queue_entries qe
		where qe.id = p_entry_id
			and (
				(
					qe.user_id = (select auth.uid())
					and qe.status in ('called', 'in_progress')
				)
				or exists (
					select 1
					from public.event_members em
					where em.event_id = qe.event_id
						and em.user_id = (select auth.uid())
						and em.role in ('admin', 'interviewer')
				)
			)
	);
$$;

revoke all on function private.is_event_staff(uuid) from public, anon;
revoke all on function private.is_event_admin(uuid) from public, anon;
revoke all on function private.is_event_participant(uuid) from public, anon;
revoke all on function private.staff_can_view_profile(uuid) from public, anon;
revoke all on function private.can_read_entry_link(uuid) from public, anon;

grant execute on function private.is_event_staff(uuid) to authenticated, service_role;
grant execute on function private.is_event_admin(uuid) to authenticated, service_role;
grant execute on function private.is_event_participant(uuid) to authenticated, service_role;
grant execute on function private.staff_can_view_profile(uuid) to authenticated, service_role;
grant execute on function private.can_read_entry_link(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. Fungsi RPC bisnis (SECURITY DEFINER, search_path aman, validasi auth.uid())
-- -----------------------------------------------------------------------------

-- 7.1 create_event(name): membuat acara baru & otomatis menjadikan pembuat sebagai admin.
create or replace function public.create_event(name text)
returns public.events
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_name text;
	v_code text;
	v_event public.events;
	v_attempt integer := 0;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	v_name := pg_catalog.btrim(coalesce(create_event.name, ''));
	if pg_catalog.char_length(v_name) < 1 or pg_catalog.char_length(v_name) > 120 then
		raise exception 'Event name must be between 1 and 120 characters'
			using errcode = '22023';
	end if;

	perform private.ensure_profile_for_user(v_uid);

	loop
		v_attempt := v_attempt + 1;
		v_code := private.generate_event_code(6);

		begin
			insert into public.events (code, name, status, created_by)
			values (v_code, v_name, 'open', v_uid)
			returning * into v_event;

			exit;
		exception
			when unique_violation then
				if v_attempt >= 10 then
					raise exception 'Failed to generate a unique event code after 10 attempts'
						using errcode = 'P0001';
				end if;
		end;
	end loop;

	insert into public.event_members (event_id, user_id, role)
	values (v_event.id, v_uid, 'admin');

	return v_event;
end;
$$;

-- 7.2 check_in(event_code):
--     - Hanya jika acara berstatus `open`.
--     - Nomor urut berikutnya diberikan atomik memakai advisory lock per acara
--       agar tidak ada bentrok/nomor ganda saat banyak peserta check-in bersamaan.
--     - checked_in_at selalu memakai now() server.
--     - Mencegah check-in ganda: jika user sudah terdaftar di acara, kembalikan entri yang ada.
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

	-- Kunci level transaksi per acara agar penomoran dan pengecekan check-in ganda bersifat atomik.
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

	-- Cegah check-in ganda: kembalikan entri yang sudah ada.
	select qe.*
	into v_existing
	from public.queue_entries qe
	where qe.event_id = v_event.id
		and qe.user_id = v_uid;

	if found then
		return v_existing;
	end if;

	v_profile := private.ensure_profile_for_user(v_uid);

	select coalesce(pg_catalog.max(qe.number), 0) + 1
	into v_next_number
	from public.queue_entries qe
	where qe.event_id = v_event.id;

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

-- 7.3 call_next(event_id, room_id):
--     - Hanya admin/interviewer acara terkait.
--     - Mengambil entri `waiting` bernomor terkecil secara aman untuk konkurensi
--       (`FOR UPDATE SKIP LOCKED`), lalu mengubah statusnya ke `called`.
--     - Mengembalikan SETOF queue_entries (1 baris jika ada yang dipanggil, 0 baris jika antrian kosong).
create or replace function public.call_next(event_id uuid, room_id uuid default null)
returns setof public.queue_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_target_id uuid;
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
		if not exists (
			select 1
			from public.rooms r
			where r.id = call_next.room_id
				and r.event_id = call_next.event_id
		) then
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

	return next v_entry;
	return;
end;
$$;

-- 7.4 set_entry_status(entry_id, new_status):
--     - Hanya staf (admin/interviewer) acara terkait.
--     - Validasi ketat transisi status:
--         waiting     -> called
--         called      -> in_progress
--         in_progress -> done
--         waiting     -> skipped
--         called      -> skipped
--         skipped     -> waiting (nomor urut asli tetap, tidak pindah ke belakang)
create or replace function public.set_entry_status(entry_id uuid, new_status text)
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
			when v_new_status in ('waiting', 'skipped') then null
			else qe.room_id
		end
	where qe.id = v_entry.id
	returning qe.* into v_updated;

	return v_updated;
end;
$$;

-- 7.5 assign_meet_link(entry_id, link):
--     - Hanya staf acara terkait.
--     - Link harus diawali https://meet.google.com/ dan panjangnya wajar (25..255 karakter).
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
	if v_link !~ '^https://meet\.google\.com/[A-Za-z0-9._/?=&%-]+$'
		or pg_catalog.char_length(v_link) < 25
		or pg_catalog.char_length(v_link) > 255
	then
		raise exception 'Meet link must start with https://meet.google.com/ and have a valid length (25-255 chars)'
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

-- 7.6 delete_event_data(event_id):
--     - Hanya admin acara terkait.
--     - Menghapus acara beserta seluruh rooms, event_members, queue_entries, dan entry_links
--       secara cascade agar data operasional tidak disimpan lebih lama dari perlu.
create or replace function public.delete_event_data(event_id uuid)
returns boolean
language plpgsql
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

	if not exists (
		select 1
		from public.events e
		where e.id = delete_event_data.event_id
	) then
		raise exception 'Event not found'
			using errcode = 'P0002';
	end if;

	if not private.is_event_admin(delete_event_data.event_id) then
		raise exception 'Forbidden: event admin role required'
			using errcode = '42501';
	end if;

	delete from public.events e
	where e.id = delete_event_data.event_id;

	return true;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Aktivasi RLS & Kebijakan Row Level Security (semua tabel di `public`)
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.event_members enable row level security;
alter table public.rooms enable row level security;
alter table public.queue_entries enable row level security;
alter table public.entry_links enable row level security;

-- 8.1 Policies: public.profiles
-- Pemilik boleh membaca profilnya sendiri; staf acara boleh membaca profil (full_name)
-- peserta maupun rekan staf di acaranya saja.
drop policy if exists "profiles_select_self_or_event_staff" on public.profiles;
create policy "profiles_select_self_or_event_staff"
	on public.profiles
	for select
	to authenticated
	using (
		id = (select auth.uid())
		or (select private.staff_can_view_profile(id))
	);

-- 8.2 Policies: public.events
-- Hanya staf acara dan peserta yang sudah check-in pada acara tersebut yang dapat membaca acara.
-- Admin acara dapat memperbarui nama/status acara (kolom dibatasi di level GRANT).
drop policy if exists "events_select_staff_or_participant" on public.events;
create policy "events_select_staff_or_participant"
	on public.events
	for select
	to authenticated
	using (
		(select private.is_event_staff(id))
		or (select private.is_event_participant(id))
	);

drop policy if exists "events_update_admin_only" on public.events;
create policy "events_update_admin_only"
	on public.events
	for update
	to authenticated
	using ((select private.is_event_admin(id)))
	with check ((select private.is_event_admin(id)));

-- 8.3 Policies: public.event_members
-- Staf dapat melihat daftar staf di acaranya; hanya admin yang boleh menambah/mengubah/menghapus staf.
drop policy if exists "event_members_select_staff" on public.event_members;
create policy "event_members_select_staff"
	on public.event_members
	for select
	to authenticated
	using (
		user_id = (select auth.uid())
		or (select private.is_event_staff(event_id))
	);

drop policy if exists "event_members_insert_admin_only" on public.event_members;
create policy "event_members_insert_admin_only"
	on public.event_members
	for insert
	to authenticated
	with check ((select private.is_event_admin(event_id)));

drop policy if exists "event_members_update_admin_only" on public.event_members;
create policy "event_members_update_admin_only"
	on public.event_members
	for update
	to authenticated
	using ((select private.is_event_admin(event_id)))
	with check ((select private.is_event_admin(event_id)));

drop policy if exists "event_members_delete_admin_only" on public.event_members;
create policy "event_members_delete_admin_only"
	on public.event_members
	for delete
	to authenticated
	using ((select private.is_event_admin(event_id)));

-- 8.4 Policies: public.rooms
-- Peserta yang sudah check-in & staf acara dapat melihat daftar room acara; hanya admin yang boleh menulis.
drop policy if exists "rooms_select_staff_or_participant" on public.rooms;
create policy "rooms_select_staff_or_participant"
	on public.rooms
	for select
	to authenticated
	using (
		(select private.is_event_staff(event_id))
		or (select private.is_event_participant(event_id))
	);

drop policy if exists "rooms_insert_admin_only" on public.rooms;
create policy "rooms_insert_admin_only"
	on public.rooms
	for insert
	to authenticated
	with check ((select private.is_event_admin(event_id)));

drop policy if exists "rooms_update_admin_only" on public.rooms;
create policy "rooms_update_admin_only"
	on public.rooms
	for update
	to authenticated
	using ((select private.is_event_admin(event_id)))
	with check ((select private.is_event_admin(event_id)));

drop policy if exists "rooms_delete_admin_only" on public.rooms;
create policy "rooms_delete_admin_only"
	on public.rooms
	for delete
	to authenticated
	using ((select private.is_event_admin(event_id)));

-- 8.5 Policies: public.queue_entries
-- Peserta yang sudah check-in dan staf acara boleh membaca SEMUA entri pada acara tersebut.
-- Tidak ada policy INSERT/UPDATE/DELETE untuk `authenticated` (dan hak DML juga tidak di-GRANT).
drop policy if exists "queue_entries_select_participants_and_staff" on public.queue_entries;
create policy "queue_entries_select_participants_and_staff"
	on public.queue_entries
	for select
	to authenticated
	using (
		(select private.is_event_participant(event_id))
		or (select private.is_event_staff(event_id))
	);

-- 8.6 Policies: public.entry_links
-- Hanya terbaca oleh staf acara ATAU pemilik entri ketika dipersilakan masuk (`called`/`in_progress`).
-- Tidak ada policy INSERT/UPDATE/DELETE untuk `authenticated`; mutasi hanya lewat assign_meet_link().
drop policy if exists "entry_links_select_owner_when_called_or_staff" on public.entry_links;
create policy "entry_links_select_owner_when_called_or_staff"
	on public.entry_links
	for select
	to authenticated
	using ((select private.can_read_entry_link(entry_id)));

-- -----------------------------------------------------------------------------
-- 9. GRANT eksplisit (wajib karena automatic Data API grants = OFF)
-- -----------------------------------------------------------------------------

-- Pastikan schema public bisa diakses role API terautentikasi & service_role.
grant usage on schema public to authenticated, service_role;

-- Cabut semua hak bawaan dari PUBLIC, anon, dan authenticated sebelum memberikan hak minimal.
revoke all on table
	public.profiles,
	public.events,
	public.event_members,
	public.rooms,
	public.queue_entries,
	public.entry_links
from public, anon, authenticated;

-- Hak minimal untuk role `authenticated` (tetap dibatasi RLS):
grant select on table public.profiles to authenticated;
grant select, update (name, status) on table public.events to authenticated;
grant select, insert, update, delete on table public.event_members to authenticated;
grant select, insert, update, delete on table public.rooms to authenticated;
grant select on table public.queue_entries to authenticated;
grant select on table public.entry_links to authenticated;

-- Hak penuh untuk role `service_role` (khusus backend server dengan SUPABASE_SECRET_KEY):
grant select, insert, update, delete on table
	public.profiles,
	public.events,
	public.event_members,
	public.rooms,
	public.queue_entries,
	public.entry_links
to service_role;

-- Cabut EXECUTE dari PUBLIC & anon untuk semua fungsi RPC publik, lalu GRANT hanya ke authenticated & service_role.
revoke all on function public.create_event(text) from public, anon, authenticated;
revoke all on function public.check_in(text) from public, anon, authenticated;
revoke all on function public.call_next(uuid, uuid) from public, anon, authenticated;
revoke all on function public.set_entry_status(uuid, text) from public, anon, authenticated;
revoke all on function public.assign_meet_link(uuid, text) from public, anon, authenticated;
revoke all on function public.delete_event_data(uuid) from public, anon, authenticated;

grant execute on function public.create_event(text) to authenticated, service_role;
grant execute on function public.check_in(text) to authenticated, service_role;
grant execute on function public.call_next(uuid, uuid) to authenticated, service_role;
grant execute on function public.set_entry_status(uuid, text) to authenticated, service_role;
grant execute on function public.assign_meet_link(uuid, text) to authenticated, service_role;
grant execute on function public.delete_event_data(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 10. Realtime Publication: hanya `public.queue_entries`
-- -----------------------------------------------------------------------------
-- `entry_links` dan `profiles` sengaja TIDAK dimasukkan ke publication agar
-- tautan Google Meet dan nama lengkap tidak ikut tersiar melalui Postgres Changes.
-- Supabase Realtime menerapkan policy SELECT RLS `queue_entries` untuk event INSERT/UPDATE.
do $$
begin
	if exists (
		select 1
		from pg_catalog.pg_publication
		where pubname = 'supabase_realtime'
	) and not exists (
		select 1
		from pg_catalog.pg_publication_tables
		where pubname = 'supabase_realtime'
			and schemaname = 'public'
			and tablename = 'queue_entries'
	) then
		execute 'alter publication supabase_realtime add table public.queue_entries';
	end if;
end;
$$;

commit;
