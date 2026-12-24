#!/usr/bin/env node
// Yayın öncesi kontrol (her PR'da GitHub Actions çalıştırır):
//
//   node kreatif/kontrol.js
//
// Dosyaları okur, hiçbir şeyi değiştirmez. SEO çıktılarının güncelliğini .github/workflows/kontrol.yml ayrıca denetler.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const KOK = path.join(__dirname, '..');
const oku = yol => fs.readFileSync(path.join(KOK, yol), 'utf8');
const hatalar = [];
const olmali = (kosul, mesaj) => { if (!kosul) hatalar.push(mesaj); };

// 1. JS söz dizimi
for (const klasor of ['.', 'public', 'docs', 'kreatif']) {
  for (const ad of fs.readdirSync(path.join(KOK, klasor)).filter(a => a.endsWith('.js'))) {
    const yol = path.join(klasor, ad);
    try {
      new vm.Script(oku(yol).replace(/^#!.*/, ''), { filename: yol });
    } catch (e) {
      hatalar.push(`${yol}: ${e.message}`);
    }
  }
}

// 2. docs/ (yayındaki site) ile public/ aynı olmalı; HTML'de tek fark HTTPS yönlendirme satırları
for (const ad of ['app.js', 'kampanya.js', 'cerez.js', 'style.css', 'gizlilik-politikasi.html', 'fotograf-kaynaklari.html']) {
  olmali(oku(`public/${ad}`) === oku(`docs/${ad}`), `${ad}: public/ ve docs/ farklı`);
}
const httpsSiz = html => html.split('\n')
  .filter(s => !s.includes('content="upgrade-insecure-requests"') && !s.includes("location.protocol==='http:'"))
  .join('\n');
const kampanyalar = klasor => fs.readdirSync(path.join(KOK, klasor, 'kampanya')).sort();
olmali(kampanyalar('public').join() === kampanyalar('docs').join(), 'kampanya/: public/ ve docs/ dosya listesi farklı');
for (const yol of ['index.html', ...kampanyalar('docs').map(a => `kampanya/${a}`)]) {
  if (!fs.existsSync(path.join(KOK, 'public', yol))) continue;
  olmali(httpsSiz(oku(`public/${yol}`)) === httpsSiz(oku(`docs/${yol}`)), `${yol}: public/ ve docs/ farklı`);
}

// 3. Talep formu sabitleri iki dosyada da aynı olmalı, yoksa kampanya talepleri başka yere gider
const app = oku('docs/app.js');
const kampanya = oku('docs/kampanya.js');
for (const ad of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'HUBSPOT_PORTAL_ID', 'HUBSPOT_FORM_ID']) {
  const deger = kod => (kod.match(new RegExp(`const ${ad} = '([^']+)'`)) || [])[1];
  olmali(deger(app) && deger(app) === deger(kampanya), `${ad}: app.js ve kampanya.js'te farklı ya da boş`);
}

// 4. Araç verisi
const dizi = ad => {
  const m = app.match(new RegExp(`const ${ad} = (\\[[\\s\\S]*?\\n\\]);`));
  if (!m) { hatalar.push(`${ad} app.js içinde bulunamadı`); return []; }
  return vm.runInNewContext(m[1]);
};
const araclar = [...dizi('ARAC_VERILERI'), ...dizi('MOTOSIKLET_VERILERI')];
const idler = new Set();
for (const a of araclar) {
  const ad = `${a.marka} ${a.model} (id ${a.id})`;
  olmali(!idler.has(a.id), `${ad}: id iki kez kullanılmış`);
  idler.add(a.id);
  if (!a.aktif) continue;
  olmali(Number.isFinite(a.fiyat) && a.fiyat > 0, `${ad}: fiyat geçersiz`);
  for (const k of ['docs', 'public']) olmali(fs.existsSync(path.join(KOK, k, a.gorsel)), `${ad}: ${k}/${a.gorsel} yok`);
}

// 5. Kampanya formları: Supabase kaynak kuralı ve noindex
for (const ad of kampanyalar('docs').filter(a => a.endsWith('.html'))) {
  const html = oku(`docs/kampanya/${ad}`);
  const kaynak = (html.match(/data-kaynak="([^"]*)"/) || [])[1];
  olmali(/^kampanya-[a-z0-9-]+$/.test(kaynak || ''), `kampanya/${ad}: data-kaynak kurala uymuyor (${kaynak})`);
  olmali(/name="robots" content="[^"]*noindex/.test(html), `kampanya/${ad}: noindex yok`);
}

// 6. Arama motoru dosyaları
olmali(oku('docs/CNAME').trim() === 'aracfirsat.com', 'docs/CNAME değişmiş');
olmali(fs.existsSync(path.join(KOK, 'docs/69db4784ba09070e51ade1e87a2fb822.txt')), 'IndexNow anahtar dosyası silinmiş');

hatalar.forEach(h => console.error(`✗ ${h}`));
console.log(`${araclar.length} araç kontrol edildi, ${hatalar.length} hata.`);
process.exit(hatalar.length ? 1 : 0);
