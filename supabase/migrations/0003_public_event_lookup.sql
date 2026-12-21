-- =============================================================================
-- Queue — Migrasi 0003: Lookup Info Acara Publik Berdasarkan Kode QR
-- =============================================================================
-- Migrasi terpisah (TIDAK mengubah 0001_init.sql maupun 0002_event_staff_management.sql).
-- Jalankan di Supabase SQL Editor SETELAH 0001_init.sql diterapkan.
--
-- Alasan desain:
--   - RLS tabel `public.events` sengaja TETAP ketat: hanya staf acara dan peserta
--     yang sudah check-in yang dapat membaca baris `public.events`.
--   - Pengunjung halaman `/e/<code>` (baik `anon` yang belum login maupun
--     `authenticated` yang belum check-in) hanya perlu mengetahui nama dan status
--     acara untuk kode QR yang dipindai.
--   - Fungsi `public.get_event_by_code(event_code)` ini bersifat SECURITY DEFINER
--     dengan `search_path = ''`, hanya mencari 1 acara berdasarkan kecocokan eksak
--     kode (tidak memungkinkan listing seluruh acara), dan HANYA mengembalikan
--     kolom `id`, `name`, dan `status`.
--
-- File ini idempoten sehingga aman dijalankan ulang di Supabase SQL Editor.
-- =============================================================================

begin;

-- Pastikan role `anon` dan `authenticated` dapat meresolusi fungsi publik yang
-- secara eksplisit di-GRANT (izin tabel tetap dicabut di 0001_init.sql).
grant usage on schema public to anon, authenticated, service_role;

create or replace function public.get_event_by_code(event_code text)
returns table (
	id uuid,
	name text,
	status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	v_code text;
begin
	v_code := pg_catalog.upper(pg_catalog.btrim(coalesce(get_event_by_code.event_code, '')));

	-- Tolak cepat input kosong atau di luar format kode acara (4-16 alfanumerik kapital).
	if v_code = '' or v_code !~ '^[A-Z0-9]{4,16}$' then
		return;
	end if;

	return query
	select e.id, e.name, e.status
	from public.events e
	where e.code = v_code
	limit 1;
end;
$$;

comment on function public.get_event_by_code(text) is
	'Mengambil metadata minimal acara (id, name, status) berdasarkan kecocokan eksak kode QR tanpa melonggarkan RLS public.events.';

-- Cabut EXECUTE bawaan dari PUBLIC lalu berikan hanya ke role yang memerlukan.
revoke all on function public.get_event_by_code(text) from public, anon, authenticated;
grant execute on function public.get_event_by_code(text) to anon, authenticated, service_role;

commit;
