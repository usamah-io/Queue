-- =============================================================================
-- Queue — Skrip Verifikasi Manual Database (supabase/verify.sql)
-- =============================================================================
-- Cara menjalankan:
--   1. Jalankan `supabase/migrations/0001_init.sql` terlebih dahulu di Supabase SQL Editor.
--   2. Tempel seluruh isi file ini di Supabase SQL Editor lalu klik Run.
--   3. Seluruh skenario berjalan di dalam transaksi `BEGIN ... ROLLBACK` sehingga
--      TIDAK meninggalkan data dummy di database Anda.
--   4. Jika semua skenario lulus, query selesai tanpa error dan mencetak `PASS: ...`
--      pada log/notice. Jika ada skenario yang gagal, Postgres langsung menghentikan
--      eksekusi dengan pesan `FAIL: ...`.
-- =============================================================================

begin;

do $$
declare
	v_admin_id uuid := gen_random_uuid();
	v_interviewer_id uuid := gen_random_uuid();
	v_p1_id uuid := gen_random_uuid();
	v_p2_id uuid := gen_random_uuid();
	v_outsider_id uuid := gen_random_uuid();

	v_event public.events;
	v_room_id uuid;
	v_entry1 public.queue_entries;
	v_entry1_dup public.queue_entries;
	v_entry2 public.queue_entries;
	v_called public.queue_entries;
	v_updated public.queue_entries;
	v_link public.entry_links;

	v_count integer;
	v_display text;
	v_deleted boolean;
	v_failed boolean;
begin
	-- -------------------------------------------------------------------------
	-- Skenario 1: Trigger auth.users -> public.profiles (tanpa email)
	-- -------------------------------------------------------------------------
	insert into auth.users (
		id, instance_id, aud, role, email,
		raw_app_meta_data, raw_user_meta_data, created_at, updated_at
	)
	values
		(
			v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'verify-admin-' || v_admin_id::text || '@example.test',
			'{"provider":"google","providers":["google"]}'::jsonb,
			'{"full_name":"Admin Panitia"}'::jsonb, now(), now()
		),
		(
			v_interviewer_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'verify-interviewer-' || v_interviewer_id::text || '@example.test',
			'{"provider":"google","providers":["google"]}'::jsonb,
			'{"full_name":"Dewi Pewawancara"}'::jsonb, now(), now()
		),
		(
			v_p1_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'verify-p1-' || v_p1_id::text || '@example.test',
			'{"provider":"google","providers":["google"]}'::jsonb,
			'{"full_name":"Budi Santoso"}'::jsonb, now(), now()
		),
		(
			v_p2_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'verify-p2-' || v_p2_id::text || '@example.test',
			'{"provider":"google","providers":["google"]}'::jsonb,
			'{"name":"Siti"}'::jsonb, now(), now()
		),
		(
			v_outsider_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
			'verify-outsider-' || v_outsider_id::text || '@example.test',
			'{"provider":"google","providers":["google"]}'::jsonb,
			'{"full_name":"Orang Luar"}'::jsonb, now(), now()
		);

	select count(*) into v_count
	from public.profiles
	where id in (v_admin_id, v_interviewer_id, v_p1_id, v_p2_id, v_outsider_id);

	if v_count <> 5 then
		raise exception 'FAIL [1]: Trigger profiles tidak membuat 5 profil (ditemukan: %)', v_count;
	end if;

	select display_name into v_display from public.profiles where id = v_p1_id;
	if v_display <> 'Budi S.' then
		raise exception 'FAIL [1]: display_name diharapkan "Budi S.", didapat "%"', v_display;
	end if;

	select display_name into v_display from public.profiles where id = v_p2_id;
	if v_display <> 'Siti' then
		raise exception 'FAIL [1]: display_name diharapkan "Siti", didapat "%"', v_display;
	end if;

	raise notice 'PASS [1]: Trigger pembuatan profiles dan derive display_name berhasil.';

	-- -------------------------------------------------------------------------
	-- Skenario 2: create_event (pembuat otomatis admin), tambah interviewer & room
	-- -------------------------------------------------------------------------
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

	v_event := public.create_event('Oprec Volunteer 2026');

	if v_event.id is null or v_event.status <> 'open' or char_length(v_event.code) <> 6 then
		raise exception 'FAIL [2]: create_event menghasilkan data tidak valid: %', v_event;
	end if;

	select count(*) into v_count
	from public.event_members
	where event_id = v_event.id and user_id = v_admin_id and role = 'admin';

	if v_count <> 1 then
		raise exception 'FAIL [2]: Pembuat acara tidak otomatis menjadi admin';
	end if;

	insert into public.event_members (event_id, user_id, role)
	values (v_event.id, v_interviewer_id, 'interviewer');

	insert into public.rooms (event_id, name)
	values (v_event.id, 'Ruang 1')
	returning id into v_room_id;

	raise notice 'PASS [2]: create_event, penetapan admin otomatis, tambah interviewer, dan buat room berhasil (code=%).', v_event.code;

	-- -------------------------------------------------------------------------
	-- Skenario 3: Urutan nomor & timestamp server pada check_in
	-- -------------------------------------------------------------------------
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_p1_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_p1_id::text, 'role', 'authenticated')::text, true);

	v_entry1 := public.check_in(lower(v_event.code)); -- sekaligus uji case-insensitive code
	if v_entry1.number <> 1 or v_entry1.status <> 'waiting' or v_entry1.checked_in_at is null or v_entry1.display_name <> 'Budi S.' then
		raise exception 'FAIL [3]: Entri peserta 1 tidak sesuai: %', v_entry1;
	end if;

	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_p2_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_p2_id::text, 'role', 'authenticated')::text, true);

	v_entry2 := public.check_in(v_event.code);
	if v_entry2.number <> 2 or v_entry2.status <> 'waiting' or v_entry2.checked_in_at < v_entry1.checked_in_at then
		raise exception 'FAIL [3]: Entri peserta 2 tidak sesuai urutan: %', v_entry2;
	end if;

	raise notice 'PASS [3]: Urutan nomor (1, 2) dan waktu server checked_in_at sesuai.';

	-- -------------------------------------------------------------------------
	-- Skenario 4: Cegah check-in ganda (mengembalikan entri yang sudah ada)
	-- -------------------------------------------------------------------------
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_p1_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_p1_id::text, 'role', 'authenticated')::text, true);

	v_entry1_dup := public.check_in(v_event.code);
	if v_entry1_dup.id <> v_entry1.id or v_entry1_dup.number <> 1 then
		raise exception 'FAIL [4]: Check-in ganda seharusnya mengembalikan entri yang sama';
	end if;

	select count(*) into v_count from public.queue_entries where event_id = v_event.id;
	if v_count <> 2 then
		raise exception 'FAIL [4]: Jumlah entri seharusnya tetap 2, ditemukan %', v_count;
	end if;

	raise notice 'PASS [4]: Check-in ganda dicegah dan mengembalikan entri yang sudah ada.';

	-- -------------------------------------------------------------------------
	-- Skenario 5: Role authenticated diblokir dari DML langsung ke queue_entries & entry_links
	-- -------------------------------------------------------------------------
	v_failed := false;
	begin
		insert into public.queue_entries (event_id, user_id, number, display_name)
		values (v_event.id, v_p1_id, 99, 'Curang');
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [5]: INSERT langsung ke queue_entries seharusnya ditolak (42501)';
	end if;

	v_failed := false;
	begin
		update public.queue_entries set status = 'called' where id = v_entry1.id;
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [5]: UPDATE langsung ke queue_entries seharusnya ditolak (42501)';
	end if;

	v_failed := false;
	begin
		delete from public.queue_entries where id = v_entry1.id;
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [5]: DELETE langsung ke queue_entries seharusnya ditolak (42501)';
	end if;

	v_failed := false;
	begin
		insert into public.entry_links (entry_id, meet_link)
		values (v_entry1.id, 'https://meet.google.com/aaa-bbbb-ccc');
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [5]: INSERT langsung ke entry_links seharusnya ditolak (42501)';
	end if;

	raise notice 'PASS [5]: DML langsung ke queue_entries dan entry_links ditolak untuk role authenticated.';

	-- -------------------------------------------------------------------------
	-- Skenario 6: Role anon tidak punya akses ke data antrian maupun RPC
	-- -------------------------------------------------------------------------
	reset role;
	set local role anon;
	perform set_config('request.jwt.claim.sub', '', true);
	perform set_config('request.jwt.claims', '{"role":"anon"}'::text, true);

	v_failed := false;
	begin
		perform 1 from public.queue_entries limit 1;
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [6]: Role anon seharusnya ditolak membaca queue_entries';
	end if;

	v_failed := false;
	begin
		perform 1 from public.events limit 1;
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [6]: Role anon seharusnya ditolak membaca events';
	end if;

	v_failed := false;
	begin
		perform public.check_in(v_event.code);
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [6]: Role anon seharusnya ditolak memanggil check_in()';
	end if;

	raise notice 'PASS [6]: Role anon tidak memiliki akses ke tabel maupun RPC.';

	-- -------------------------------------------------------------------------
	-- Skenario 7: Akses lintas peran (Outsider, Peserta, Staf) & isolasi profiles
	-- -------------------------------------------------------------------------
	-- 7a. Outsider (authenticated, belum check-in & bukan staf) tidak melihat data acara.
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_outsider_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_outsider_id::text, 'role', 'authenticated')::text, true);

	select count(*) into v_count from public.queue_entries where event_id = v_event.id;
	if v_count <> 0 then
		raise exception 'FAIL [7a]: Outsider seharusnya melihat 0 entri, terlihat %', v_count;
	end if;

	select count(*) into v_count from public.events where id = v_event.id;
	if v_count <> 0 then
		raise exception 'FAIL [7a]: Outsider seharusnya melihat 0 acara, terlihat %', v_count;
	end if;

	select count(*) into v_count from public.profiles where id in (v_p1_id, v_p2_id, v_admin_id);
	if v_count <> 0 then
		raise exception 'FAIL [7a]: Outsider tidak boleh membaca profil orang lain';
	end if;

	-- 7b. Peserta 1 (sudah check-in) boleh baca semua entri acara, TIDAK boleh baca profil peserta lain / panggil RPC staf.
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_p1_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_p1_id::text, 'role', 'authenticated')::text, true);

	select count(*) into v_count from public.queue_entries where event_id = v_event.id;
	if v_count <> 2 then
		raise exception 'FAIL [7b]: Peserta 1 seharusnya bisa melihat semua (2) entri acara, terlihat %', v_count;
	end if;

	select count(*) into v_count from public.profiles where id = v_p2_id;
	if v_count <> 0 then
		raise exception 'FAIL [7b]: Peserta 1 tidak boleh membaca profil (full_name) Peserta 2';
	end if;

	v_failed := false;
	begin
		perform * from public.call_next(v_event.id, v_room_id);
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [7b]: Peserta tidak boleh memanggil call_next()';
	end if;

	v_failed := false;
	begin
		perform public.assign_meet_link(v_entry1.id, 'https://meet.google.com/abc-defg-hij');
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [7b]: Peserta tidak boleh memanggil assign_meet_link()';
	end if;

	-- 7c. Interviewer (staf acara) boleh baca profil peserta acaranya, TIDAK boleh baca profil outsider.
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_interviewer_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_interviewer_id::text, 'role', 'authenticated')::text, true);

	select count(*) into v_count from public.profiles where id in (v_p1_id, v_p2_id);
	if v_count <> 2 then
		raise exception 'FAIL [7c]: Staf seharusnya bisa membaca profil (full_name) peserta di acaranya (ditemukan %)', v_count;
	end if;

	select count(*) into v_count from public.profiles where id = v_outsider_id;
	if v_count <> 0 then
		raise exception 'FAIL [7c]: Staf tidak boleh membaca profil pengguna di luar acaranya';
	end if;

	raise notice 'PASS [7]: Isolasi lintas peran (outsider, peserta, staf) dan profil berhasil.';

	-- -------------------------------------------------------------------------
	-- Skenario 8: assign_meet_link & isolasi entry_links (hanya staf & pemilik saat dipanggil)
	-- -------------------------------------------------------------------------
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

	-- Validasi URL ilegal harus ditolak
	v_failed := false;
	begin
		perform public.assign_meet_link(v_entry1.id, 'https://zoom.us/j/123456789');
	exception
		when invalid_parameter_value then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [8]: Link bukan https://meet.google.com/ seharusnya ditolak';
	end if;

	v_link := public.assign_meet_link(v_entry1.id, 'https://meet.google.com/abc-defg-hij');
	if v_link.meet_link <> 'https://meet.google.com/abc-defg-hij' then
		raise exception 'FAIL [8]: assign_meet_link gagal menyimpan link';
	end if;

	-- Sebelum dipanggil (`waiting`), Peserta 1 belum boleh melihat link Meet
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_p1_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_p1_id::text, 'role', 'authenticated')::text, true);

	select count(*) into v_count from public.entry_links where entry_id = v_entry1.id;
	if v_count <> 0 then
		raise exception 'FAIL [8]: Peserta 1 belum dipanggil (waiting) tetapi bisa membaca entry_links';
	end if;

	-- Interviewer memanggil peserta berikutnya -> Peserta 1 (nomor 1) jadi `called`
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_interviewer_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_interviewer_id::text, 'role', 'authenticated')::text, true);

	select * into v_called from public.call_next(v_event.id, v_room_id);
	if v_called.id <> v_entry1.id or v_called.status <> 'called' or v_called.room_id <> v_room_id or v_called.called_at is null then
		raise exception 'FAIL [8]: call_next tidak memanggil entri nomor 1 dengan benar: %', v_called;
	end if;

	-- Staf bisa membaca entry_links
	select count(*) into v_count from public.entry_links where entry_id = v_entry1.id;
	if v_count <> 1 then
		raise exception 'FAIL [8]: Staf seharusnya bisa membaca entry_links';
	end if;

	-- Setelah dipanggil (`called`), Peserta 1 bisa membaca link Meet miliknya
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_p1_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_p1_id::text, 'role', 'authenticated')::text, true);

	select count(*) into v_count from public.entry_links where entry_id = v_entry1.id;
	if v_count <> 1 then
		raise exception 'FAIL [8]: Peserta 1 yang berstatus called seharusnya bisa membaca link Meet miliknya';
	end if;

	-- Peserta 2 TIDAK BOLEH membaca link Meet milik Peserta 1
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_p2_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_p2_id::text, 'role', 'authenticated')::text, true);

	select count(*) into v_count from public.entry_links where entry_id = v_entry1.id;
	if v_count <> 0 then
		raise exception 'FAIL [8]: Peserta 2 bisa membaca entry_links milik Peserta 1 (KEBOCORAN!)';
	end if;

	raise notice 'PASS [8]: assign_meet_link, call_next, dan isolasi entry_links berhasil.';

	-- -------------------------------------------------------------------------
	-- Skenario 9: Transisi status legal & ilegal (termasuk skipped -> waiting nomor tetap)
	-- -------------------------------------------------------------------------
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_interviewer_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_interviewer_id::text, 'role', 'authenticated')::text, true);

	-- Ilegal: waiting -> in_progress (Peserta 2 masih waiting)
	v_failed := false;
	begin
		perform public.set_entry_status(v_entry2.id, 'in_progress');
	exception
		when raise_exception then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [9]: Transisi ilegal waiting -> in_progress seharusnya ditolak';
	end if;

	-- Ilegal: called -> done (Peserta 1 masih called, belum in_progress)
	v_failed := false;
	begin
		perform public.set_entry_status(v_entry1.id, 'done');
	exception
		when raise_exception then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [9]: Transisi ilegal called -> done seharusnya ditolak';
	end if;

	-- Legal: called -> in_progress
	v_updated := public.set_entry_status(v_entry1.id, 'in_progress');
	if v_updated.status <> 'in_progress' or v_updated.started_at is null then
		raise exception 'FAIL [9]: Transisi called -> in_progress gagal mengisi started_at';
	end if;

	-- Ilegal: in_progress -> skipped
	v_failed := false;
	begin
		perform public.set_entry_status(v_entry1.id, 'skipped');
	exception
		when raise_exception then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [9]: Transisi ilegal in_progress -> skipped seharusnya ditolak';
	end if;

	-- Legal: in_progress -> done
	v_updated := public.set_entry_status(v_entry1.id, 'done');
	if v_updated.status <> 'done' or v_updated.finished_at is null then
		raise exception 'FAIL [9]: Transisi in_progress -> done gagal mengisi finished_at';
	end if;

	-- Ilegal: done -> waiting
	v_failed := false;
	begin
		perform public.set_entry_status(v_entry1.id, 'waiting');
	exception
		when raise_exception then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [9]: Transisi ilegal done -> waiting seharusnya ditolak';
	end if;

	-- Legal: waiting -> skipped -> waiting (nomor asli 2 harus TETAP 2!)
	v_updated := public.set_entry_status(v_entry2.id, 'skipped');
	if v_updated.status <> 'skipped' or v_updated.number <> 2 then
		raise exception 'FAIL [9]: Transisi waiting -> skipped tidak valid';
	end if;

	v_updated := public.set_entry_status(v_entry2.id, 'waiting');
	if v_updated.status <> 'waiting' or v_updated.number <> 2 then
		raise exception 'FAIL [9]: Transisi skipped -> waiting mengubah nomor asli (didapat: %)', v_updated.number;
	end if;

	-- Panggil peserta 2, lalu uji call_next saat antrian waiting kosong (mengembalikan 0 baris)
	select * into v_called from public.call_next(v_event.id, v_room_id);
	if v_called.id <> v_entry2.id or v_called.number <> 2 then
		raise exception 'FAIL [9]: call_next seharusnya memanggil peserta nomor 2 yang dikembalikan ke waiting';
	end if;

	select count(*) into v_count from public.call_next(v_event.id, v_room_id);
	if v_count <> 0 then
		raise exception 'FAIL [9]: call_next saat antrian waiting kosong seharusnya mengembalikan 0 baris';
	end if;

	raise notice 'PASS [9]: Validasi seluruh transisi status legal & ilegal berhasil.';

	-- -------------------------------------------------------------------------
	-- Skenario 10: Check-in ditolak bila acara berstatus closed
	-- -------------------------------------------------------------------------
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

	update public.events set status = 'closed' where id = v_event.id;

	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_outsider_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_outsider_id::text, 'role', 'authenticated')::text, true);

	v_failed := false;
	begin
		perform public.check_in(v_event.code);
	exception
		when raise_exception then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [10]: check_in pada acara closed seharusnya ditolak';
	end if;

	raise notice 'PASS [10]: check_in pada acara closed berhasil ditolak.';

	-- -------------------------------------------------------------------------
	-- Skenario 11: delete_event_data hanya boleh oleh admin (bukan interviewer)
	-- -------------------------------------------------------------------------
	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_interviewer_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_interviewer_id::text, 'role', 'authenticated')::text, true);

	v_failed := false;
	begin
		perform public.delete_event_data(v_event.id);
	exception
		when insufficient_privilege then
			v_failed := true;
	end;
	if not v_failed then
		raise exception 'FAIL [11]: Interviewer tidak boleh memanggil delete_event_data()';
	end if;

	reset role;
	set local role authenticated;
	perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
	perform set_config('request.jwt.claims', json_build_object('sub', v_admin_id::text, 'role', 'authenticated')::text, true);

	v_deleted := public.delete_event_data(v_event.id);
	if v_deleted is not true then
		raise exception 'FAIL [11]: delete_event_data oleh admin gagal';
	end if;

	-- Pastikan semua data acara benar-benar terhapus cascade (cek sebagai postgres)
	reset role;
	select count(*) into v_count from public.events where id = v_event.id;
	if v_count <> 0 then
		raise exception 'FAIL [11]: Event masih tersisa setelah delete_event_data';
	end if;

	select count(*) into v_count from public.queue_entries where event_id = v_event.id;
	if v_count <> 0 then
		raise exception 'FAIL [11]: queue_entries masih tersisa setelah delete_event_data';
	end if;

	select count(*) into v_count from public.entry_links where entry_id in (v_entry1.id, v_entry2.id);
	if v_count <> 0 then
		raise exception 'FAIL [11]: entry_links masih tersisa setelah delete_event_data';
	end if;

	raise notice 'PASS [11]: delete_event_data khusus admin dan penghapusan cascade berhasil.';

	-- -------------------------------------------------------------------------
	-- Skenario 12: Verifikasi RLS aktif di semua tabel & publication Realtime
	-- -------------------------------------------------------------------------
	select count(*) into v_count
	from pg_catalog.pg_class c
	join pg_catalog.pg_namespace n on n.oid = c.relnamespace
	where n.nspname = 'public'
		and c.relname in ('profiles', 'events', 'event_members', 'rooms', 'queue_entries', 'entry_links')
		and c.relrowsecurity = true;

	if v_count <> 6 then
		raise exception 'FAIL [12]: RLS harus aktif di seluruh 6 tabel (aktif: %/6)', v_count;
	end if;

	if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
		select count(*) into v_count
		from pg_catalog.pg_publication_tables
		where pubname = 'supabase_realtime'
			and schemaname = 'public'
			and tablename = 'queue_entries';

		if v_count <> 1 then
			raise exception 'FAIL [12]: public.queue_entries belum masuk publication supabase_realtime';
		end if;

		select count(*) into v_count
		from pg_catalog.pg_publication_tables
		where pubname = 'supabase_realtime'
			and schemaname = 'public'
			and tablename in ('entry_links', 'profiles');

		if v_count <> 0 then
			raise exception 'FAIL [12]: entry_links dan profiles tidak boleh masuk publication supabase_realtime';
		end if;
	end if;

	raise notice 'PASS [12]: RLS aktif di seluruh 6 tabel dan konfigurasi publication supabase_realtime sesuai.';
	raise notice '=== SEMUA 12 SKENARIO VERIFIKASI LULUS (transaksi akan di-ROLLBACK otomatis) ===';
end;
$$;

rollback;
