-- ─── 12 SAATLİK LEAD ÖZETİ (Resend + pg_cron) ────────────
-- Her gün 09:00 ve 21:00'de (İstanbul) son 12 saatte gelen lead sayısını e-postayla gönderir.
-- Edge Function/deploy gerekmez: pg_cron zamanlar, pg_net Resend API'yi çağırır.
--
-- Kurulum (Supabase SQL Editor, boş sekmede):
--   1) Gizli değerler Supabase Vault'ta durur (bu değerleri repoya yazmayın). Tekrar çalıştırılabilir:
--        delete from vault.secrets where name in ('resend_api_key', 'lead_bildirim_alici');
--        select vault.create_secret('re_...', 'resend_api_key');
--        select vault.create_secret('siz@ornek.com', 'lead_bildirim_alici');
--      İsteğe bağlı, alan adı Resend'de doğrulandıktan sonra:
--        select vault.create_secret('AraçFırsat <lead@aracfirsat.com>', 'lead_bildirim_gonderen');
--      Doğrulanmış alan adı yokken onboarding@resend.dev kullanılır; bu adres yalnızca
--      Resend hesabının sahibi olan e-postaya gönderebilir.
--   2) Bu dosyanın tamamını çalıştırın.
--   Hemen denemek için: select public.lead_ozet_gonder();
--
-- Hata ayıklama: select status_code, content from net._http_response order by created desc limit 5;

create extension if not exists pg_net;
create extension if not exists pg_cron;

create or replace function public.lead_ozet_gonder() returns void
language plpgsql security definer set search_path = '' as $$
declare
  anahtar  text;
  alici    text;
  gonderen text;
  toplam   int;
  dagilim  text;
begin
  select decrypted_secret into anahtar  from vault.decrypted_secrets where name = 'resend_api_key';
  select decrypted_secret into alici    from vault.decrypted_secrets where name = 'lead_bildirim_alici';
  select decrypted_secret into gonderen from vault.decrypted_secrets where name = 'lead_bildirim_gonderen';
  if anahtar is null or alici is null then
    raise warning 'Lead özeti: Vault''ta resend_api_key veya lead_bildirim_alici yok';
    return;
  end if;

  select count(*) into toplam from public.leads
   where olusturma > now() - interval '12 hours' and coalesce(ad_soyad, '') not like 'TEST%';

  select string_agg('<tr><td>' || etiket || '</td><td align="right"><b>' || adet || '</b></td></tr>', '' order by adet desc)
    into dagilim
    from (
      select case kaynak
               when 'test-surusu-formu' then 'Test sürüşü formu'
               when 'karsilastirma-cta' then 'Karşılaştırma - Beni arayın'
               when 'exit-intent'       then 'Çıkış pop-up'
               when 'kampanya-citroen-c5-aircross-hybrid' then 'Citroën C5 Aircross kampanyası'
               else kaynak
             end as etiket,
             count(*) as adet
        from public.leads
       where olusturma > now() - interval '12 hours' and coalesce(ad_soyad, '') not like 'TEST%'
       group by kaynak
    ) k;

  perform net.http_post(
    url     := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || anahtar, 'Content-Type', 'application/json'),
    body    := jsonb_build_object(
      'from',    coalesce(gonderen, 'AraçFırsat <onboarding@resend.dev>'),
      'to',      jsonb_build_array(alici),
      'subject', 'AraçFırsat: son 12 saatte ' || toplam || ' lead',
      'html',    '<div style="font-family:sans-serif;font-size:14px">'
              || '<h2>Son 12 saatte ' || toplam || ' lead</h2>'
              || coalesce('<table cellpadding="6" style="border-collapse:collapse">' || dagilim || '</table>', '')
              || '<p style="color:#888">' || to_char(now() at time zone 'Europe/Istanbul', 'DD.MM.YYYY HH24:MI')
              || ' · Detaylar: Supabase → Table Editor → leads</p></div>'
    )
  );
end;
$$;

revoke all on function public.lead_ozet_gonder() from public, anon, authenticated;

-- 06:00 ve 18:00 UTC = 09:00 ve 21:00 İstanbul
select cron.unschedule(jobid) from cron.job where jobname = 'lead-ozet-12-saat';
select cron.schedule('lead-ozet-12-saat', '0 6,18 * * *', 'select public.lead_ozet_gonder()');
