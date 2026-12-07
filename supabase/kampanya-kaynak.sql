-- ─── KAMPANYA KAYNAKLARI ─────────────────────────────────
-- leads.kaynak kısıtını /kampanya/*.html formlarının "kampanya-<slug>" değerlerini kabul edecek şekilde genişletir.
-- leads.sql'i bu değişiklikten önce çalıştırmış projelerde bir kez çalıştırın (yeni kurulumda gerekmez).

alter table public.leads drop constraint if exists leads_kaynak_check;
alter table public.leads add constraint leads_kaynak_check
  check (kaynak in ('test-surusu-formu', 'karsilastirma-cta', 'exit-intent') or kaynak ~ '^kampanya-[a-z0-9-]{1,60}$');
