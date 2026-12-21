// ─── KAMPANYA FORM SAYFALARI ─────────────────────────────
// /kampanya/*.html sayfalarının lead formu. app.js'i yüklemeyen hafif sayfalar için leadIlet() ile aynı akış:
// her lead Supabase'e yazılır, e-posta varsa HubSpot'a da gönderilir.
// Sayfadaki form: <form id="kampanyaFormu" data-kaynak="kampanya-..." data-arac="...">
// Supabase'deki kaynak kısıtı "kampanya-" ile başlayan değerleri kabul eder (supabase/leads.sql).
// Şehir select'i data-bayi-listesi verilmişse şehir+bayi listesini o JSON'dan doldurur
// (kreatif/kiva-bayi-guncelle.js üretir); seçilen Kiva şehir/bayi kimlikleri lead'e yazılır.
// Onay kutularının metni olduğu gibi izin_metni kolonuna kaydedilir (Kiva/İYS izin kanıtı).

const SUPABASE_URL = 'https://pbmdfsjhmbuohcqgzwud.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_-UYn_tEd_5sD0JiZlIIm3g_OLaPnBS6';
const HUBSPOT_PORTAL_ID = '148267519';
const HUBSPOT_FORM_ID = '6682f757-8340-4c04-a898-a7c480a431b6';

const UTM = (() => {
  const params = new URLSearchParams(window.location.search);
  return {
    utm_source: params.get('utm_source') || '',
    utm_medium: params.get('utm_medium') || '',
    utm_campaign: params.get('utm_campaign') || ''
  };
})();

// Türkiye cep telefonu: 05XX XXX XX XX, 5XX..., +90 5XX... kabul edilir; +905XXXXXXXXX döner
function telefonDogrula(input) {
  const rakam = input.value.replace(/\D/g, '').replace(/^(90|0)/, '');
  const gecerli = /^5\d{9}$/.test(rakam);
  input.setCustomValidity(gecerli ? '' : 'Lütfen geçerli bir cep telefonu girin (05XX XXX XX XX).');
  if (!gecerli) {
    input.reportValidity();
    return null;
  }
  return '+90' + rakam;
}

async function supabaseLeadKaydet(lead) {
  const bos = v => (v === undefined || v === '' ? null : v);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/leads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY, // sb_publishable_ anahtar JWT değildir; Authorization başlığı gönderilmez
        Prefer: 'return=minimal'
      },
      body: JSON.stringify({
        kaynak: lead.kaynak,
        telefon: lead.telefon,
        ad_soyad: bos(lead.ad_soyad),
        eposta: bos(lead.eposta),
        arac: bos(lead.arac),
        arac_tipi: 'Otomobil',
        sehir: bos(lead.sehir),
        kiva_sehir_id: lead.kiva_sehir_id,
        kiva_bayi_id: lead.kiva_bayi_id,
        bayi: bos(lead.bayi),
        izin_metni: lead.izin_metni,
        not_text: bos(lead.not_text),
        ticari_izin: lead.ticari_izin,
        kvkk_onay: true,
        utm_source: bos(UTM.utm_source),
        utm_medium: bos(UTM.utm_medium),
        utm_campaign: bos(UTM.utm_campaign),
        sayfa: window.location.href.slice(0, 500)
      })
    });
    return res.ok;
  } catch {
    return false;
  }
}

// HubSpot formu e-postayı zorunlu tutar; yalnızca e-posta verilmişse çağrılır
async function hubspotLeadGonder(lead) {
  const not = [
    `Kaynak: ${lead.kaynak}`,
    `Araç: ${lead.arac}`,
    lead.sehir && `Şehir: ${lead.sehir}`,
    lead.bayi && `Yetkili satıcı: ${lead.bayi}`,
    lead.not_text && `Not: ${lead.not_text}`,
    `UTM: ${[UTM.utm_source, UTM.utm_medium, UTM.utm_campaign].filter(Boolean).join(' / ') || '-'}`,
    `KVKK aydınlatma/yetkili satıcıyla paylaşım/yurt dışı aktarım onayı: evet (${new Date().toLocaleString('tr-TR')})`,
    `Ticari ileti izni: ${lead.ticari_izin ? 'evet' : 'hayır'}`
  ].filter(Boolean).join('\n');
  const fields = [
    { name: 'email', value: lead.eposta },
    { name: 'phone', value: lead.telefon },
    { name: 'firstname', value: lead.ad_soyad },
    { name: 'city', value: lead.sehir },
    { name: 'message', value: not }
  ];
  try {
    const res = await fetch(`https://api.hsforms.com/submissions/v3/integration/submit/${HUBSPOT_PORTAL_ID}/${HUBSPOT_FORM_ID}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields, context: { pageUri: window.location.href, pageName: document.title } })
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function kampanyaFormGonder(e) {
  e.preventDefault();
  const form = e.target;
  const telefon = telefonDogrula(form.elements.telefon);
  if (!telefon) return;

  const secili = select => select && select.value ? select.selectedOptions[0] : null;
  const sehirSecim = secili(form.elements.sehir);
  const bayiSecim = secili(form.elements.bayi);
  const metin = el => el.textContent.replace(/\s+/g, ' ').trim();
  const aydinlatma = form.querySelector('[name=kvkkOnay]')?.closest('label')?.querySelector('a');
  const izinMetni = [
    `KVKK açık rıza (işaretlendi): ${metin(form.querySelector('[name=kvkkOnay]').closest('label'))}`,
    aydinlatma && `Aydınlatma Metni: ${new URL(aydinlatma.getAttribute('href'), location.href).href}`,
    `Ticari elektronik ileti izni (${form.elements.ticariIzin.checked ? 'işaretlendi' : 'işaretlenmedi'}): ${metin(form.elements.ticariIzin.closest('label'))}`
  ].filter(Boolean).join('\n');

  const lead = {
    kaynak: form.dataset.kaynak,
    arac: form.dataset.arac,
    telefon,
    ad_soyad: form.elements.adSoyad.value.trim(),
    eposta: form.elements.eposta.value.trim(),
    sehir: form.elements.sehir.value,
    kiva_sehir_id: sehirSecim?.dataset.id ? Number(sehirSecim.dataset.id) : null,
    kiva_bayi_id: bayiSecim ? Number(bayiSecim.value) : null,
    bayi: bayiSecim ? bayiSecim.textContent : '',
    izin_metni: izinMetni,
    not_text: form.elements.zaman.value && `Satın alma zamanı: ${form.elements.zaman.value}`,
    ticari_izin: form.elements.ticariIzin.checked
  };

  const buton = form.querySelector('[type=submit]');
  buton.disabled = true;
  const [supabaseBasarili, hubspotBasarili] = await Promise.all([
    supabaseLeadKaydet(lead),
    lead.eposta ? hubspotLeadGonder(lead) : false
  ]);
  buton.disabled = false;

  if (!supabaseBasarili && !hubspotBasarili) {
    alert('Talebiniz iletilemedi. Lütfen birazdan tekrar deneyin.');
    return;
  }
  if (typeof fbq === 'function') fbq('track', 'Lead', { content_name: lead.kaynak });
  // TikTok kampanyaları "Submit form" (API'de FORM) olayına göre optimize edilir; kişisel veri gönderilmez
  if (window.ttq) window.ttq.track('SubmitForm', { content_name: lead.kaynak });
  form.hidden = true;
  document.getElementById('kampanyaBasari').hidden = false;
}

// Şehir → yetkili satıcı listesi
async function bayiListesiKur(form) {
  const sehir = form.elements.sehir;
  const bayi = form.elements.bayi;
  if (!sehir || !bayi || !sehir.dataset.bayiListesi) return;
  let veri;
  try {
    const res = await fetch(sehir.dataset.bayiListesi);
    if (!res.ok) throw new Error(res.status);
    veri = await res.json();
  } catch {
    sehir.options[0].textContent = 'Liste yüklenemedi, sayfayı yenileyin';
    return;
  }
  sehir.options[0].textContent = 'Şehir seçin';
  for (const s of veri.sehirler) {
    const o = new Option(s.ad, s.ad);
    o.dataset.id = s.id;
    sehir.add(o);
  }
  sehir.addEventListener('change', () => {
    const secilen = veri.sehirler.find(s => s.ad === sehir.value);
    bayi.length = 1;
    if (!secilen) {
      bayi.options[0].textContent = 'Önce şehir seçin';
      bayi.disabled = true;
      return;
    }
    bayi.options[0].textContent = 'Yetkili satıcı seçin';
    for (const b of secilen.bayiler) bayi.add(new Option(b.ad, b.id));
    bayi.disabled = false;
    if (secilen.bayiler.length === 1) bayi.selectedIndex = 1;
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('kampanyaFormu');
  bayiListesiKur(form);
  form.addEventListener('submit', kampanyaFormGonder);
  form.elements.telefon.addEventListener('input', () => form.elements.telefon.setCustomValidity(''));
});
