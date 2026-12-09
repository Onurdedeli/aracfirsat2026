// ─── KIVA CRM'E LEAD İLETME (Supabase Edge Function: kiva-gonder) ──────────
// Akış: kampanya formu → public.leads (INSERT) → tetik (supabase/kiva.sql, pg_net) → bu fonksiyon → TOFAŞ Kiva CRM
// Belge: "KIVA CRM – Smatch Lead Entegrasyon Dokümanı 2026.1" — POST {KIVA_API_URL}/data/crm/lead, {records:[...]}
// Sonuç lead satırına yazılır: kiva_durum (gonderildi / hata / kuru / eksik / atlandi), kiva_cevap, kiva_kayit_id.
//
// Kuru mod: KIVA_API_URL / KIVA_APP_ID / KIVA_APP_SECRET / KIVA_API_KEY'den biri boşsa hiçbir yere istek atılmaz,
// Kiva'ya gidecek kayıt kiva_cevap kolonuna yazılır (kiva_durum = 'kuru').
//
// Kurulum: Dashboard → Edge Functions → kiva-gonder → kodu yapıştırıp deploy; "Verify JWT" KAPALI kalmalı.
// Secrets (Edge Functions → Secrets):
//   KIVA_TETIK_ANAHTARI  supabase/kiva.sql'in Vault'ta ürettiği değer (zorunlu)
//   KIVA_API_URL         test: https://sandbox-crm.tofas.com.tr/api/v1   canlı: https://crm.tofas.com.tr/api/v1
//   KIVA_APP_ID, KIVA_APP_SECRET, KIVA_API_KEY   TOFAŞ'ın e-postayla ilettiği uygulama bilgileri
//   KIVA_BAYISIZ_GONDER  "1" ise bayi seçilmemiş leadler de gönderilir (varsayılan: gönderilmez, kiva_durum = 'eksik')

import { createClient } from 'npm:@supabase/supabase-js@2';

const ortam = (ad: string) => (Deno.env.get(ad) ?? '').trim();

const TETIK_ANAHTARI = ortam('KIVA_TETIK_ANAHTARI');
const KIVA_API_URL = ortam('KIVA_API_URL').replace(/\/+$/, '');
const KIVA_APP_ID = ortam('KIVA_APP_ID');
const KIVA_APP_SECRET = ortam('KIVA_APP_SECRET');
const KIVA_API_KEY = ortam('KIVA_API_KEY');
const BAYISIZ_GONDER = ortam('KIVA_BAYISIZ_GONDER') === '1';
const KURU = !(KIVA_API_URL && KIVA_APP_ID && KIVA_APP_SECRET && KIVA_API_KEY);

const SITE = 'https://aracfirsat.com';
const IZIN_ALAN_SIRKET = 'Smatch Bilişim Teknolojileri A.Ş. (aracfirsat.com)';

// Kampanya kaynağı → Kiva marka/model (model: storage.googleapis.com/psagroup/data/model_master.json record_id)
// marka: 1 Citroën, 2 DS, 3 Opel, 4 Peugeot · aday talebi: 1 Araç Almak İstiyorum
const KAMPANYALAR: Record<string, { brand: number; model: number; lead_request: number; bayiListesi: string }> = {
  'kampanya-citroen-c5-aircross-hybrid': { brand: 1, model: 175, lead_request: 1, bayiListesi: '/kampanya/citroen-bayiler.json' }
};
const LEAD_SOURCE = 93; // Smatch
const FORM_TYPE = 1; // Genel Lead Form

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false }
});

type Lead = {
  id: number;
  olusturma: string;
  kaynak: string;
  telefon: string; // +905XXXXXXXXX
  ad_soyad: string | null;
  eposta: string | null;
  arac: string | null;
  sehir: string | null;
  kiva_sehir_id: number | null;
  kiva_bayi_id: number | null;
  bayi: string | null;
  not_text: string | null;
  ticari_izin: boolean | null;
  kvkk_onay: boolean;
  izin_metni: string | null;
  ip: string | null;
  tarayici: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  sayfa: string | null;
};

// "2026-12-09 14:03:11" (İstanbul saati; Kiva biçimi Y-m-d H:i:s)
const kivaTarihi = (iso: string) =>
  new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Istanbul' }).replace('T', ' ');

// ─── Önbellekli yardımcı veriler (fonksiyon örneği yaşadıkça tutulur) ───
const sehirOnbellek = new Map<string, Map<string, number>>();
async function sehirKimligi(bayiListesi: string, sehir: string | null): Promise<number | null> {
  if (!sehir) return null;
  if (!sehirOnbellek.has(bayiListesi)) {
    const res = await fetch(SITE + bayiListesi);
    if (!res.ok) throw new Error(`Bayi listesi alınamadı: HTTP ${res.status}`);
    const veri = await res.json() as { sehirler: { id: number; ad: string }[] };
    sehirOnbellek.set(bayiListesi, new Map(veri.sehirler.map(s => [s.ad.toLocaleUpperCase('tr-TR'), s.id])));
  }
  return sehirOnbellek.get(bayiListesi)!.get(sehir.toLocaleUpperCase('tr-TR')) ?? null;
}

let aydinlatmaMetni: { metin: string; zaman: number } | null = null;
async function aydinlatmaMetniGetir(): Promise<string> {
  if (aydinlatmaMetni && Date.now() - aydinlatmaMetni.zaman < 3600_000) return aydinlatmaMetni.metin;
  try {
    const html = await (await fetch(`${SITE}/gizlilik-politikasi.html`)).text();
    const govde = (html.match(/<main[\s\S]*?<\/main>/i) ?? html.match(/<body[\s\S]*<\/body>/i) ?? [html])[0];
    const metin = govde
      .replace(/<(script|style|nav|header|footer)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<\/(p|h\d|li|tr|div)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
    aydinlatmaMetni = { metin: metin.slice(0, 30000), zaman: Date.now() };
    return aydinlatmaMetni.metin;
  } catch {
    return `(Metin alınamadı; adres: ${SITE}/gizlilik-politikasi.html)`;
  }
}

// ─── İzin kanıt verisi (İYS'ye iletilecek; kişi, dijital ortam, şirket ünvanı ve onaylanan metinler) ───
async function izinKaniti(lead: Lead, kayit: Record<string, unknown>): Promise<string> {
  const satirlar = [
    'İZİN KANIT VERİSİ',
    `İzin alınan şirket: ${IZIN_ALAN_SIRKET}`,
    `İzin tarihi: ${kivaTarihi(lead.olusturma)} (Europe/Istanbul)`,
    `Form adresi: ${lead.sayfa ?? '-'}`,
    `IP adresi: ${lead.ip ?? '-'}`,
    `Tarayıcı: ${lead.tarayici ?? '-'}`,
    `Kayıt no: aracfirsat-${lead.id}`,
    '',
    'FORM PARAMETRELERİ',
    `ad soyad : ${lead.ad_soyad ?? ''}`,
    `telefon : ${kayit.mobile}`,
    `e-posta : ${lead.eposta ?? ''}`,
    `şehir : ${lead.sehir ?? ''}`,
    `yetkili satıcı : ${lead.bayi ?? ''}`,
    `araç : ${lead.arac ?? ''}`,
    `not : ${lead.not_text ?? ''}`,
    `kvk : ${kayit.kvk_opt_in}`,
    `etk : ${kayit.etk_opt_in}`,
    `kaynak : ${lead.kaynak}`,
    `utm : ${[lead.utm_source, lead.utm_medium, lead.utm_campaign].filter(Boolean).join(' / ') || '-'}`,
    '',
    'ONAYLANAN METİNLER',
    lead.izin_metni ?? '(Onay kutusu metinleri kaydedilmemiş)',
    '',
    'AYDINLATMA METNİ',
    await aydinlatmaMetniGetir()
  ];
  return satirlar.join('\n');
}

// ─── Lead → Kiva kaydı ───
async function kivaKaydi(lead: Lead, k: (typeof KAMPANYALAR)[string]) {
  const parcalar = (lead.ad_soyad ?? '').trim().split(/\s+/).filter(Boolean);
  const soyad = parcalar.length > 1 ? parcalar.pop()! : '';
  const tarih = kivaTarihi(lead.olusturma);
  const etk = lead.ticari_izin ? 1 : 0;
  const kayit: Record<string, unknown> = {
    brand: k.brand,
    model: k.model,
    firstname: parcalar.join(' ').slice(0, 150),
    lastname: soyad.slice(0, 150),
    lead_request: k.lead_request,
    lead_source: LEAD_SOURCE,
    form_type: FORM_TYPE,
    mobile: lead.telefon.replace(/^\+90/, ''), // 5XXXXXXXXX
    email: lead.eposta || undefined,
    address_city: lead.kiva_sehir_id ?? await sehirKimligi(k.bayiListesi, lead.sehir) ?? undefined,
    dealer: lead.kiva_bayi_id ?? undefined,
    kvk_opt_in: lead.kvkk_onay ? 1 : 0,
    kvk_opt_in_date: tarih,
    etk_opt_in: etk,
    etk_opt_in_date: etk ? tarih : undefined,
    utm_source: lead.utm_source || undefined,
    utm_medium: lead.utm_medium || undefined,
    utm_campaign: lead.utm_campaign || undefined
  };
  kayit.consent_proof = await izinKaniti(lead, kayit);
  return JSON.parse(JSON.stringify(kayit)); // undefined alanlar gönderilmez
}

// ─── Token: 24 saat geçerli; her istekte yenisini almak Kiva'da IP bloğuna yol açar, tabloda saklanır ───
async function token(yenile = false): Promise<string> {
  if (!yenile) {
    const { data } = await db.from('kiva_token').select('token, alinma').eq('id', 1).maybeSingle();
    if (data && Date.now() - new Date(data.alinma).getTime() < 23 * 3600_000) return data.token;
  }
  const res = await fetch(`${KIVA_API_URL}/auth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: KIVA_APP_ID, app_secret: KIVA_APP_SECRET, api_key: KIVA_API_KEY }),
    signal: AbortSignal.timeout(15000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) throw new Error(`Token alınamadı: HTTP ${res.status} ${json.error ?? ''}`.trim());
  const { error } = await db.from('kiva_token').upsert({ id: 1, token: json.access_token, alinma: new Date().toISOString() });
  if (error) console.error('Token kaydedilemedi', error.message);
  return json.access_token;
}

async function kivayaGonder(kayit: Record<string, unknown>, ikinciDeneme = false): Promise<{ durum: string; cevap: string; kayitId: number | null }> {
  const res = await fetch(`${KIVA_API_URL}/data/crm/lead`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await token(ikinciDeneme)}` },
    body: JSON.stringify({ records: [kayit] }),
    signal: AbortSignal.timeout(20000)
  });
  const metin = (await res.text()).slice(0, 1500);
  let json: any = null;
  try { json = JSON.parse(metin); } catch { /* JSON değil */ }

  if (res.status === 401 && !ikinciDeneme && json?.error === 'INVALID_TOKEN') return kivayaGonder(kayit, true);

  const kayitId = Number(json?.records?.[0]?.record_id) || null;
  if (res.ok && json?.success === true && kayitId) return { durum: 'gonderildi', cevap: `HTTP ${res.status}: ${metin}`, kayitId };
  if (res.status === 409 && json?.error?.startsWith?.('DUPLICATE_RECORD')) {
    return { durum: 'gonderildi', cevap: `Kiva'da zaten kayıtlı (HTTP 409): ${metin}`, kayitId };
  }
  return { durum: 'hata', cevap: `HTTP ${res.status}: ${metin}`, kayitId: null };
}

async function sonucYaz(id: number, durum: string, cevap: string, kayitId: number | null = null) {
  const { error } = await db.rpc('lead_kiva_sonuc', { p_id: id, p_durum: durum, p_cevap: cevap, p_kayit_id: kayitId });
  if (error) console.error('Sonuç yazılamadı', id, error.message);
}

async function leadIlet(id: number): Promise<string> {
  // Satırı "gonderiliyor" yapıp alır; gönderilmiş veya başka çağrının işlediği lead boş döner
  const { data, error } = await db.rpc('lead_kiva_al', { p_id: id });
  if (error) throw new Error(`lead_kiva_al: ${error.message}`);
  const lead = (data as Lead[] | null)?.[0];
  if (!lead) return 'islenmis';

  const kampanya = KAMPANYALAR[lead.kaynak];
  if (!kampanya) {
    await sonucYaz(id, 'atlandi', `Kiva eşleştirmesi olmayan kaynak: ${lead.kaynak}`);
    return 'atlandi';
  }

  try {
    const kayit = await kivaKaydi(lead, kampanya);
    if (!kayit.dealer && !BAYISIZ_GONDER) {
      await sonucYaz(id, 'eksik', `Yetkili satıcı seçilmemiş; kiva_bayi_id girilince tekrar gönderilir.\n${JSON.stringify(kayit)}`);
      return 'eksik';
    }
    if (!kayit.address_city && !BAYISIZ_GONDER) {
      await sonucYaz(id, 'eksik', `Şehir Kiva listesinde yok: ${lead.sehir}\n${JSON.stringify(kayit)}`);
      return 'eksik';
    }
    if (KURU) {
      await sonucYaz(id, 'kuru', JSON.stringify(kayit));
      return 'kuru';
    }
    const sonuc = await kivayaGonder(kayit);
    await sonucYaz(id, sonuc.durum, sonuc.cevap, sonuc.kayitId);
    return sonuc.durum;
  } catch (e) {
    await sonucYaz(id, 'hata', `İstek başarısız: ${e instanceof Error ? e.message : String(e)}`);
    return 'hata';
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Yalnızca POST', { status: 405 });
  if (!TETIK_ANAHTARI || req.headers.get('x-tetik-anahtari') !== TETIK_ANAHTARI) {
    return new Response('Yetkisiz', { status: 401 });
  }

  let id: number;
  try {
    const govde = await req.json();
    // {id} (supabase/kiva.sql tetiği) veya Dashboard Database Webhook biçimi {record: {id}}
    id = Number(govde?.id ?? govde?.record?.id);
  } catch {
    return new Response('Geçersiz JSON', { status: 400 });
  }
  if (!Number.isSafeInteger(id) || id <= 0) return new Response('id gerekli', { status: 400 });

  try {
    const durum = await leadIlet(id);
    return Response.json({ id, durum });
  } catch (e) {
    console.error(e);
    return Response.json({ id, hata: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
});
