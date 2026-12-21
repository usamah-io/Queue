-- =============================================================================
-- Queue — Migrasi 0002: Manajemen Staf Acara via Email & Proteksi Admin Terakhir
-- =============================================================================
-- Migrasi terpisah (TIDAK mengubah 0001_init.sql).
-- Jalankan di Supabase SQL Editor SETELAH 0001_init.sql berhasil diterapkan.
--
-- Tujuan:
--   1. Memungkinkan admin acara menambahkan staf (interviewer/admin) menggunakan
--      email akun Google rekan yang sudah pernah login ke Queue, tanpa mengekspos
--      tabel `auth.users` dan tanpa menyimpan email di `public.profiles`.
--   2. Mencegah admin terakhir pada sebuah acara menghapus atau menurunkan perannya
--      sendiri sehingga acara tidak kehilangan admin (tetap aman untuk cascade delete
--      saat `delete_event_data()` dijalankan).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Trigger proteksi agar acara yang masih ada selalu memiliki minimal 1 admin
-- -----------------------------------------------------------------------------
create or replace function private.prevent_removing_last_event_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_other_admins integer;
begin
	-- Hanya berlaku bila baris lama adalah admin.
	if old.role <> 'admin' then
		if tg_op = 'DELETE' then
			return old;
		end if;
		return new;
	end if;

	-- Jika UPDATE tidak mengubah role dari admin maupun event_id, izinkan.
	if tg_op = 'UPDATE' and new.role = 'admin' and new.event_id = old.event_id then
		return new;
	end if;

	-- Jika baris induk di public.events sedang dihapus (cascade dari delete_event_data), izinkan.
	if tg_op = 'DELETE' then
		if not exists (
			select 1
			from public.events e
			where e.id = old.event_id
		) then
			return old;
		end if;
	end if;

	select pg_catalog.count(*)
	into v_other_admins
	from public.event_members em
	where em.event_id = old.event_id
		and em.user_id <> old.user_id
		and em.role = 'admin';

	if v_other_admins = 0 then
		raise exception 'Cannot remove or demote the last event admin'
			using errcode = 'P0001';
	end if;

	if tg_op = 'DELETE' then
		return old;
	end if;
	return new;
end;
$$;

revoke all on function private.prevent_removing_last_event_admin() from public, anon, authenticated, service_role;

drop trigger if exists prevent_removing_last_event_admin_trg on public.event_members;
create trigger prevent_removing_last_event_admin_trg
	before update or delete on public.event_members
	for each row
	execute function private.prevent_removing_last_event_admin();

-- -----------------------------------------------------------------------------
-- 2. RPC: add_event_member_by_email(event_id, member_email, member_role)
--    - Khusus admin acara terkait.
--    - Mencari user di auth.users berdasarkan email (case-insensitive) tanpa
--      pernah mengekspos daftar user atau email ke klien.
--    - Jika user sudah pernah login ke Queue, menambahkan/memperbarui perannya
--      di public.event_members.
-- -----------------------------------------------------------------------------
create or replace function public.add_event_member_by_email(
	event_id uuid,
	member_email text,
	member_role text default 'interviewer'
)
returns public.event_members
language plpgsql
security definer
set search_path = ''
as $$
declare
	v_uid uuid;
	v_email text;
	v_role text;
	v_target_user_id uuid;
	v_member public.event_members;
begin
	v_uid := auth.uid();
	if v_uid is null then
		raise exception 'Authentication required'
			using errcode = '42501';
	end if;

	if not private.is_event_admin(add_event_member_by_email.event_id) then
		raise exception 'Forbidden: event admin role required'
			using errcode = '42501';
	end if;

	v_role := pg_catalog.btrim(coalesce(add_event_member_by_email.member_role, ''));
	if v_role not in ('admin', 'interviewer') then
		raise exception 'Invalid member role: %', v_role
			using errcode = '22023';
	end if;

	v_email := pg_catalog.lower(pg_catalog.btrim(coalesce(add_event_member_by_email.member_email, '')));
	if v_email = ''
		or pg_catalog.char_length(v_email) > 254
		or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
	then
		raise exception 'Invalid email format'
			using errcode = '22023';
	end if;

	select u.id
	into v_target_user_id
	from auth.users u
	where pg_catalog.lower(coalesce(u.email, '')) = v_email
		and u.deleted_at is null
	order by u.created_at desc
	limit 1;

	if not found then
		raise exception 'User with that email has not signed in to Queue yet'
			using errcode = 'P0002';
	end if;

	perform private.ensure_profile_for_user(v_target_user_id);

	insert into public.event_members (event_id, user_id, role)
	values (add_event_member_by_email.event_id, v_target_user_id, v_role)
	on conflict on constraint event_members_pkey do update
	set role = excluded.role
	returning * into v_member;

	return v_member;
end;
$$;

revoke all on function public.add_event_member_by_email(uuid, text, text) from public, anon, authenticated;
grant execute on function public.add_event_member_by_email(uuid, text, text) to authenticated, service_role;

commit;
