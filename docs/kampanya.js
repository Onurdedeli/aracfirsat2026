// ─── KAMPANYA FORM SAYFALARI ─────────────────────────────
// /kampanya/*.html sayfalarının lead formu. app.js'i yüklemeyen hafif sayfalar için leadIlet() ile aynı akış:
// her lead Supabase'e yazılır, e-posta varsa HubSpot'a da gönderilir.
// Sayfadaki form: <form id="kampanyaFormu" data-kaynak="kampanya-..." data-arac="...">
// Supabase'deki kaynak kısıtı "kampanya-" ile başlayan değerleri kabul eder (supabase/leads.sql).

const SUPABASE_URL = 'https://avwqlrpeuwzatciwnhxp.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_PJXaj6K9LDnQN--KTyjAaA_FMZcCgiy';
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

  const lead = {
    kaynak: form.dataset.kaynak,
    arac: form.dataset.arac,
    telefon,
    ad_soyad: form.elements.adSoyad.value.trim(),
    eposta: form.elements.eposta.value.trim(),
    sehir: form.elements.sehir.value,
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
  form.hidden = true;
  document.getElementById('kampanyaBasari').hidden = false;
}

document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('kampanyaFormu');
  form.addEventListener('submit', kampanyaFormGonder);
  form.elements.telefon.addEventListener('input', () => form.elements.telefon.setCustomValidity(''));
});
