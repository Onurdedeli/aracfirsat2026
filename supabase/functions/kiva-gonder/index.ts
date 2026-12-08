// ─── KIVA'YA LEAD İLETME (Supabase Edge Function: kiva-gonder) ─────────────
// Akış: form → public.leads (INSERT) → tetik (supabase/kiva.sql, pg_net) → bu fonksiyon → Kiva CRM
// Sonuç lead satırına yazılır: kiva_durum (gonderildi / hata / kuru / atlandi), kiva_cevap, kiva_gonderim.
//
// Kiva bilgileri gelmeden de çalışır: KIVA_ENDPOINT boşsa "kuru mod"dur, hiçbir yere istek atmaz,
// Kiva'ya gidecek gövdeyi kiva_cevap kolonuna yazar (kiva_durum = 'kuru'). Eşleştirmeyi böyle kontrol edin.
//
// Kurulum: Dashboard → Edge Functions → Deploy a new function → Via Editor, adı "kiva-gonder",
// bu dosyayı yapıştırın; fonksiyon ayarlarında "Enforce JWT verification" KAPALI olmalı
// (tetik JWT değil, KIVA_TETIK_ANAHTARI ile doğrulanır). Secrets (Edge Functions → Secrets):
//   KIVA_TETIK_ANAHTARI  zorunlu; supabase/kiva.sql'in Vault'ta ürettiği değer
//   KIVA_ENDPOINT        Kiva'nın lead adresi (boş = kuru mod)
//   KIVA_AUTH_HEADER     kimlik başlığının adı, örn. Authorization veya x-api-key (varsayılan Authorization)
//   KIVA_API_KEY         başlığın değeri, gerekiyorsa "Bearer ..." dahil
//   KIVA_ICERIK_TIPI     json (varsayılan) veya form (application/x-www-form-urlencoded)
//   KIVA_KAYNAKLAR       Kiva'ya gidecek kaynaklar, virgülle (varsayılan: Citroën C5 kampanyası)

import { createClient } from 'npm:@supabase/supabase-js@2';

const ortam = (ad: string, varsayilan = '') => (Deno.env.get(ad) ?? varsayilan).trim();

const TETIK_ANAHTARI = ortam('KIVA_TETIK_ANAHTARI');
const KIVA_ENDPOINT = ortam('KIVA_ENDPOINT');
const KIVA_AUTH_HEADER = ortam('KIVA_AUTH_HEADER', 'Authorization');
const KIVA_API_KEY = ortam('KIVA_API_KEY');
const KIVA_ICERIK_TIPI = ortam('KIVA_ICERIK_TIPI', 'json');
const KIVA_KAYNAKLAR = ortam('KIVA_KAYNAKLAR', 'kampanya-citroen-c5-aircross-hybrid')
  .split(',').map(k => k.trim()).filter(Boolean);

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
  not_text: string | null;
  ticari_izin: boolean | null;
  kvkk_onay: boolean;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  sayfa: string | null;
};

// ─── ALAN EŞLEŞTİRMESİ ─────────────────────────────────
// Kiva'nın alan adları gelince yalnızca burayı düzeltin. Soldaki adlar şimdilik tahmindir.
function kivaGovdesi(lead: Lead): Record<string, string> {
  const adSoyad = (lead.ad_soyad ?? '').trim().split(/\s+/).filter(Boolean);
  const soyad = adSoyad.length > 1 ? adSoyad.pop()! : '';
  const telefon10 = lead.telefon.replace(/^\+90/, ''); // 5XXXXXXXXX
  return {
    ad: adSoyad.join(' '),
    soyad,
    telefon: '0' + telefon10, // 05XXXXXXXXX; Kiva başka biçim isterse: lead.telefon (+90...) veya telefon10
    eposta: lead.eposta ?? '',
    sehir: lead.sehir ?? '',
    model: lead.arac ?? '',
    aciklama: lead.not_text ?? '',
    kaynak: 'AracFirsat',
    kampanya: lead.kaynak,
    kvkk_onay: lead.kvkk_onay ? '1' : '0',
    ticari_ileti_izni: lead.ticari_izin ? '1' : '0',
    utm_source: lead.utm_source ?? '',
    utm_medium: lead.utm_medium ?? '',
    utm_campaign: lead.utm_campaign ?? '',
    talep_tarihi: lead.olusturma,
    referans_no: `aracfirsat-${lead.id}`
  };
}

// Bazı CRM'ler hatada da 200 döner ve gövdede başarısızlık bildirir; Kiva'nın yanıt biçimi gelince burayı netleştirin.
function basariliMi(res: Response, metin: string): boolean {
  if (!res.ok) return false;
  try {
    const json = JSON.parse(metin);
    if (json && typeof json === 'object' && (json.success === false || json.basarili === false)) return false;
  } catch { /* JSON değilse HTTP durumuna güven */ }
  return true;
}

async function sonucYaz(id: number, durum: string, cevap: string) {
  const { error } = await db.rpc('lead_kiva_sonuc', { p_id: id, p_durum: durum, p_cevap: cevap });
  if (error) console.error('Sonuç yazılamadı', id, error.message);
}

async function leadIlet(id: number): Promise<string> {
  // Satırı "gonderiliyor" yapıp alır; zaten gönderilmiş veya başka çağrının işlediği lead boş döner
  const { data, error } = await db.rpc('lead_kiva_al', { p_id: id });
  if (error) throw new Error(`lead_kiva_al: ${error.message}`);
  const lead = (data as Lead[] | null)?.[0];
  if (!lead) return 'islenmis';

  if (!KIVA_KAYNAKLAR.includes(lead.kaynak)) {
    await sonucYaz(id, 'atlandi', `Kaynak listede yok: ${lead.kaynak}`);
    return 'atlandi';
  }

  const govde = kivaGovdesi(lead);
  if (!KIVA_ENDPOINT) {
    await sonucYaz(id, 'kuru', JSON.stringify(govde));
    return 'kuru';
  }

  const basliklar: Record<string, string> = {};
  if (KIVA_API_KEY) basliklar[KIVA_AUTH_HEADER] = KIVA_API_KEY;
  let istekGovdesi: string;
  if (KIVA_ICERIK_TIPI === 'form') {
    basliklar['Content-Type'] = 'application/x-www-form-urlencoded';
    istekGovdesi = new URLSearchParams(govde).toString();
  } else {
    basliklar['Content-Type'] = 'application/json';
    istekGovdesi = JSON.stringify(govde);
  }

  try {
    const res = await fetch(KIVA_ENDPOINT, {
      method: 'POST',
      headers: basliklar,
      body: istekGovdesi,
      signal: AbortSignal.timeout(15000)
    });
    const metin = (await res.text()).slice(0, 1500);
    const durum = basariliMi(res, metin) ? 'gonderildi' : 'hata';
    await sonucYaz(id, durum, `HTTP ${res.status}: ${metin}`);
    return durum;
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
