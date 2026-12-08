-- ─── KAMPANYA LEADLERİNİ KIVA CRM'E İLETME ───────────────
-- Yeni bir "kampanya-..." lead'i yazılınca pg_net, kiva-gonder Edge Function'ını çağırır
-- (supabase/functions/kiva-gonder/index.ts). Fonksiyon sonucu satıra yazar:
--   kiva_durum: null (henüz işlenmedi) | gonderiliyor | gonderildi | hata | kuru (KIVA_ENDPOINT boş) | atlandi
-- Hatalı gönderimler 15 dakikada bir, 7 gün boyunca en çok 5 kez yeniden denenir.
--
-- Sıra: 1) önce kiva-gonder fonksiyonunu deploy edin, 2) bu dosyayı SQL Editor'de boş sekmede çalıştırın,
-- 3) en alttaki sorgunun verdiği değeri Edge Functions → Secrets'a KIVA_TETIK_ANAHTARI olarak girin.
-- Tekrar çalıştırılabilir; tetik anahtarı yalnızca ilk seferde üretilir.
--
-- Kiva bilgileri gelince (KIVA_ENDPOINT vb. girildikten sonra) kuru moddaki leadleri göndermek için:
--   select public.lead_kiva_bekleyenleri_ilet(true);
-- Durum özeti:
--   select kiva_durum, count(*) from public.leads where kaynak like 'kampanya-%' group by 1;

create extension if not exists pg_net;
create extension if not exists pg_cron;

alter table public.leads
  add column if not exists kiva_durum    text check (kiva_durum in ('gonderiliyor', 'gonderildi', 'hata', 'kuru', 'atlandi')),
  add column if not exists kiva_cevap    text,
  add column if not exists kiva_gonderim timestamptz,
  add column if not exists kiva_deneme   int not null default 0;
-- anon'un kolon grant'leri (supabase/leads.sql) bu kolonları kapsamaz; tarayıcı bunlara yazamaz.

select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'kiva_tetik_anahtari')
 where not exists (select 1 from vault.secrets where name = 'kiva_tetik_anahtari');

-- Edge Function'ın satırı "kilitleyip" alması: aynı lead iki kez gönderilmesin
create or replace function public.lead_kiva_al(p_id bigint) returns setof public.leads
language sql security definer set search_path = '' as $$
  update public.leads
     set kiva_durum = 'gonderiliyor', kiva_gonderim = now(), kiva_deneme = kiva_deneme + 1
   where id = p_id
     and (kiva_durum is null or kiva_durum in ('hata', 'kuru')
          or (kiva_durum = 'gonderiliyor' and kiva_gonderim < now() - interval '10 minutes'))
  returning *;
$$;

create or replace function public.lead_kiva_sonuc(p_id bigint, p_durum text, p_cevap text) returns void
language sql security definer set search_path = '' as $$
  update public.leads
     set kiva_durum = p_durum, kiva_cevap = left(p_cevap, 2000), kiva_gonderim = now()
   where id = p_id;
$$;

-- Tek lead için fonksiyonu çağırır (asenkron; yanıt net._http_response'a düşer)
create or replace function public.lead_kiva_ilet(p_id bigint) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  anahtar text;
begin
  select decrypted_secret into anahtar from vault.decrypted_secrets where name = 'kiva_tetik_anahtari';
  return net.http_post(
    url     := 'https://pbmdfsjhmbuohcqgzwud.supabase.co/functions/v1/kiva-gonder',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-tetik-anahtari', anahtar),
    body    := jsonb_build_object('id', p_id),
    timeout_milliseconds := 30000
  );
end;
$$;

-- hepsi = true: kuru moddakiler ve hiç işlenmemiş eski leadler dahil, tarih sınırı yok (Kiva bilgileri gelince bir kez)
create or replace function public.lead_kiva_bekleyenleri_ilet(hepsi boolean default false) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  adet int := 0;
begin
  for r in
    select id from public.leads
     where kaynak like 'kampanya-%'
       and (
         (hepsi and (kiva_durum is null or kiva_durum = 'kuru'))
         or (olusturma > now() - interval '7 days' and (
              kiva_durum is null
              or (kiva_durum = 'hata' and kiva_deneme < 5)
              or (kiva_durum = 'gonderiliyor' and kiva_gonderim < now() - interval '10 minutes')))
       )
     order by id
     limit 200
  loop
    perform public.lead_kiva_ilet(r.id);
    adet := adet + 1;
  end loop;
  return adet;
end;
$$;

create or replace function public.lead_kiva_tetik() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lead_kiva_ilet(new.id);
  return new;
end;
$$;

drop trigger if exists lead_kivaya_ilet on public.leads;
create trigger lead_kivaya_ilet
  after insert on public.leads
  for each row when (new.kaynak like 'kampanya-%')
  execute function public.lead_kiva_tetik();

revoke all on function public.lead_kiva_al(bigint), public.lead_kiva_sonuc(bigint, text, text),
  public.lead_kiva_ilet(bigint), public.lead_kiva_bekleyenleri_ilet(boolean), public.lead_kiva_tetik()
  from public, anon, authenticated;
grant execute on function public.lead_kiva_al(bigint), public.lead_kiva_sonuc(bigint, text, text) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'lead-kiva-yeniden-dene';
select cron.schedule('lead-kiva-yeniden-dene', '*/15 * * * *', 'select public.lead_kiva_bekleyenleri_ilet()');

-- Bu değeri Edge Functions → Secrets'a KIVA_TETIK_ANAHTARI olarak girin
select decrypted_secret as kiva_tetik_anahtari from vault.decrypted_secrets where name = 'kiva_tetik_anahtari';
