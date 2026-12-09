// ─── KIVA BAYİ LİSTESİ (kampanya formu için) ─────────────
// TOFAŞ'ın Kiva CRM'i lead başına şehir ve bayi kimliği (record_id) ister. Bu script Kiva'nın
// herkese açık listelerinden (ESE) bir markanın webform'a açık bayilerini şehir şehir çeker ve
// kampanya sayfasının okuduğu JSON'u yazar:
//
//   node kreatif/kiva-bayi-guncelle.js [marka-no] [dosya-adı]
//   varsayılan: 1 (Citroën) → public/kampanya/citroen-bayiler.json, docs/'a da kopyalanır
//
// Marka no: 1 Citroën, 2 DS, 3 Opel, 4 Peugeot. Bayi listesi değişebilir; kampanya sürdükçe ayda bir çalıştırın.

const fs = require('fs');
const path = require('path');

const KOK = path.join(__dirname, '..');
const ESE = 'https://storage.googleapis.com/psagroup/data';
const marka = Number(process.argv[2] || 1);
const dosyaAdi = process.argv[3] || 'citroen-bayiler.json';

// "AFYONKARAHİSAR" → "Afyonkarahisar"
const baslikYap = s => s.toLocaleLowerCase('tr-TR').replace(/(^|[\s(-])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('tr-TR'));

async function getir(ad) {
  const res = await fetch(`${ESE}/${ad}.json`);
  if (!res.ok) throw new Error(`${ad}.json: HTTP ${res.status}`);
  return (await res.json()).records;
}

(async () => {
  const bayiler = (await getir('acrm_dealer')).filter(b =>
    b.brand?.value === marka && b.active_on_webform === 1 && b.city?.value && b.dealer_name);

  const sehirler = new Map();
  for (const b of bayiler) {
    if (!sehirler.has(b.city.value)) sehirler.set(b.city.value, { id: b.city.value, ad: baslikYap(b.city.label), bayiler: [] });
    // form_name: "AFYONKARAHİSAR - MERKEZ - KUTLU" → "Merkez - KUTLU"
    const ad = (b.form_name || `${b.town?.label || ''} - ${b.dealer_name}`)
      .split(' - ').slice(b.form_name ? 1 : 0).map((p, i, d) => i < d.length - 1 ? baslikYap(p) : p).join(' - ');
    sehirler.get(b.city.value).bayiler.push({ id: b.record_id, ad });
  }

  const liste = [...sehirler.values()].sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  for (const s of liste) s.bayiler.sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));

  const cikti = JSON.stringify({ marka, guncelleme: new Date().toISOString().slice(0, 10), sehirler: liste });
  for (const klasor of ['public', 'docs']) {
    fs.writeFileSync(path.join(KOK, klasor, 'kampanya', dosyaAdi), cikti + '\n');
  }
  console.log(`${liste.length} şehir, ${bayiler.length} bayi → public|docs/kampanya/${dosyaAdi}`);
})().catch(e => { console.error(e.message); process.exit(1); });
