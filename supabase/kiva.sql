-- ─── KAMPANYA LEADLERİNİ KIVA CRM'E İLETME ───────────────
-- Yeni bir "kampanya-..." lead'i yazılınca pg_net, kiva-gonder Edge Function'ını çağırır
-- (supabase/functions/kiva-gonder/index.ts). Fonksiyon sonucu satıra yazar:
--   kiva_durum: null (henüz işlenmedi) | gonderiliyor | gonderildi | hata | kuru (Kiva bilgileri girilmemiş)
--               | eksik (bayi/şehir yok; düzeltilince lead_kiva_bekleyenleri_ilet(true) ile gönderilir) | atlandi
-- Form şehir/bayi kimliklerini (kiva_sehir_id, kiva_bayi_id) ve onay kutusu metinlerini (izin_metni) yazar;
-- IP ve tarayıcı bilgisini tetik istek başlıklarından doldurur. Bunlar Kiva'ya giden izin kanıtına (consent_proof) girer.
-- Hatalı gönderimler 15 dakikada bir, 7 gün boyunca en çok 5 kez yeniden denenir.
--
-- Sıra: 1) önce kiva-gonder fonksiyonunu deploy edin, 2) bu dosyayı SQL Editor'de boş sekmede çalıştırın,
-- 3) en alttaki sorgunun verdiği değeri Edge Functions → Secrets'a KIVA_TETIK_ANAHTARI olarak girin.
-- Tekrar çalıştırılabilir; tetik anahtarı yalnızca ilk seferde üretilir.
--
-- Kiva bilgileri girildikten sonra kuru/eksik moddaki leadleri göndermek için:
--   select public.lead_kiva_bekleyenleri_ilet(true);
-- Durum özeti:
--   select kiva_durum, count(*) from public.leads where kaynak like 'kampanya-%' group by 1;

create extension if not exists pg_net;
create extension if not exists pg_cron;

alter table public.leads
  add column if not exists kiva_durum    text,
  add column if not exists kiva_cevap    text,
  add column if not exists kiva_gonderim timestamptz,
  add column if not exists kiva_deneme   int not null default 0,
  add column if not exists kiva_kayit_id bigint,
  add column if not exists kiva_sehir_id int,
  add column if not exists kiva_bayi_id  int,
  add column if not exists bayi          text check (char_length(bayi) <= 150),
  add column if not exists izin_metni    text check (char_length(izin_metni) <= 3000),
  add column if not exists ip            text,
  add column if not exists tarayici      text;

alter table public.leads drop constraint if exists leads_kiva_durum_check;
alter table public.leads add constraint leads_kiva_durum_check
  check (kiva_durum in ('gonderiliyor', 'gonderildi', 'hata', 'kuru', 'eksik', 'atlandi'));

-- Tarayıcı yalnızca formdan gelen alanları yazabilir; kiva_durum/ip/tarayici gibi kolonlar grant'te yok
grant insert (kiva_sehir_id, kiva_bayi_id, bayi, izin_metni) on public.leads to anon;

-- IP ve tarayıcı: PostgREST istek başlıklarından (izin kanıtı için); istemcinin yazdığı değer yok sayılır
create or replace function public.lead_istek_bilgisi() returns trigger
language plpgsql set search_path = '' as $$
declare
  basliklar json := nullif(current_setting('request.headers', true), '')::json;
begin
  new.ip := left(coalesce(basliklar ->> 'cf-connecting-ip',
                          trim(split_part(basliklar ->> 'x-forwarded-for', ',', 1)),
                          basliklar ->> 'x-real-ip'), 64);
  new.tarayici := left(basliklar ->> 'user-agent', 500);
  return new;
end;
$$;

drop trigger if exists lead_istek_bilgisi on public.leads;
create trigger lead_istek_bilgisi before insert on public.leads
  for each row execute function public.lead_istek_bilgisi();

-- Kiva access token'ı (24 saat geçerli; her istekte yenisini almak IP bloğuna yol açar)
create table if not exists public.kiva_token (
  id     int primary key default 1 check (id = 1),
  token  text not null,
  alinma timestamptz not null
);
alter table public.kiva_token enable row level security;
revoke all on public.kiva_token from anon, authenticated;

select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'kiva_tetik_anahtari')
 where not exists (select 1 from vault.secrets where name = 'kiva_tetik_anahtari');

-- Edge Function'ın satırı "kilitleyip" alması: aynı lead iki kez gönderilmesin
create or replace function public.lead_kiva_al(p_id bigint) returns setof public.leads
language sql security definer set search_path = '' as $$
  update public.leads
     set kiva_durum = 'gonderiliyor', kiva_gonderim = now(), kiva_deneme = kiva_deneme + 1
   where id = p_id
     and (kiva_durum is null or kiva_durum in ('hata', 'kuru', 'eksik')
          or (kiva_durum = 'gonderiliyor' and kiva_gonderim < now() - interval '10 minutes'))
  returning *;
$$;

drop function if exists public.lead_kiva_sonuc(bigint, text, text);
create or replace function public.lead_kiva_sonuc(p_id bigint, p_durum text, p_cevap text, p_kayit_id bigint default null)
returns void
language sql security definer set search_path = '' as $$
  update public.leads
     set kiva_durum = p_durum, kiva_cevap = left(p_cevap, 40000), kiva_gonderim = now(),
         kiva_kayit_id = coalesce(p_kayit_id, kiva_kayit_id)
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
         (hepsi and (kiva_durum is null or kiva_durum in ('kuru', 'eksik')))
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

revoke all on function public.lead_kiva_al(bigint), public.lead_kiva_sonuc(bigint, text, text, bigint),
  public.lead_kiva_ilet(bigint), public.lead_kiva_bekleyenleri_ilet(boolean), public.lead_kiva_tetik()
  from public, anon, authenticated;
grant execute on function public.lead_kiva_al(bigint), public.lead_kiva_sonuc(bigint, text, text, bigint) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'lead-kiva-yeniden-dene';
select cron.schedule('lead-kiva-yeniden-dene', '*/15 * * * *', 'select public.lead_kiva_bekleyenleri_ilet()');

-- Bu değeri Edge Functions → Secrets'a KIVA_TETIK_ANAHTARI olarak girin
select decrypted_secret as kiva_tetik_anahtari from vault.decrypted_secrets where name = 'kiva_tetik_anahtari';
