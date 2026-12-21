SELECT 'col:', string_agg(column_name, ',') FROM information_schema.columns WHERE table_name='perjalanan_dinas_requests' AND column_name='dibatalkan_pada';
SELECT 'idx:', indexname FROM pg_indexes WHERE schemaname='public' AND tablename='perjalanan_dinas_requests' AND indexname ILIKE '%dibatalkan_pada%';
SELECT 'fk:', conname FROM pg_constraint WHERE connamespace='public'::regnamespace AND conrelid::regclass::text='perjalanan_dinas_requests' AND conname='perjalanan_dinas_requests_dibatalkan_oleh_id_fkey';
SELECT 'status_default:', COALESCE(column_default,'(none)'), 'nullable:', is_nullable FROM information_schema.columns WHERE table_name='perjalanan_dinas_requests' AND column_name='status';
