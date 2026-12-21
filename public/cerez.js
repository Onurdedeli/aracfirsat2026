// ─── ÇEREZ ONAYI ─────────────────────────────────────────
// Pazarlama ve analitik çerezleri (Google Analytics 4, Meta Pixel, HubSpot izleme) yalnızca "Kabul Et" sonrası yüklenir.
// Meta Pixel yükleyicisi (metaPixelYukle) her sayfanın <head> bölümünde tanımlıdır.
(function () {
  const ANAHTAR = 'cerezOnayi';
  const GA4_OLCUM_KIMLIGI = 'G-5ZPT4ZFPPR'; // GA4 mülkü aracfirsat.com (571265526)

  function tercihOku() {
    try { return localStorage.getItem(ANAHTAR); } catch { return null; }
  }

  function tercihYaz(deger) {
    try { localStorage.setItem(ANAHTAR, deger); } catch {}
  }

  function hubspotIzlemeYukle() {
    if (document.getElementById('hs-script-loader')) return;
    const s = document.createElement('script');
    s.id = 'hs-script-loader';
    s.async = true;
    s.defer = true;
    s.src = 'https://js.hs-scripts.com/148267519.js';
    document.body.appendChild(s);
  }

  function ga4Yukle() {
    if (!GA4_OLCUM_KIMLIGI || document.getElementById('ga4-loader')) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA4_OLCUM_KIMLIGI);
    const s = document.createElement('script');
    s.id = 'ga4-loader';
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA4_OLCUM_KIMLIGI;
    document.head.appendChild(s);
  }

  function izlemeyiBaslat() {
    ga4Yukle();
    if (window.metaPixelYukle) window.metaPixelYukle();
    hubspotIzlemeYukle();
  }

  function bannerKapat() {
    const el = document.getElementById('cerezBanner');
    if (el) el.remove();
  }

  function bannerGoster() {
    if (document.getElementById('cerezBanner')) return;
    const el = document.createElement('div');
    el.id = 'cerezBanner';
    el.className = 'cerez-banner';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Çerez tercihleri');
    el.innerHTML = `
      <p>Sitemizde zorunlu çerezlerin yanı sıra, reklamlarımızın performansını ölçmek ve size uygun içerik sunmak için
      pazarlama ve analitik çerezleri (Google Analytics, Meta, HubSpot) kullanmak istiyoruz. Bu çerezler yalnızca onayınızla kullanılır.
      <a href="/gizlilik-politikasi.html#cerezler">Ayrıntılı bilgi</a></p>
      <div class="cerez-butonlar">
        <button type="button" data-tercih="red">Reddet</button>
        <button type="button" data-tercih="kabul">Kabul Et</button>
      </div>`;
    el.addEventListener('click', (e) => {
      const tercih = e.target.dataset && e.target.dataset.tercih;
      if (!tercih) return;
      const onceki = tercihOku();
      tercihYaz(tercih);
      bannerKapat();
      if (tercih === 'kabul') izlemeyiBaslat();
      // Daha önce kabul edilip şimdi reddedildiyse yüklü izleme kodlarını kaldırmak için sayfayı yenile
      else if (onceki === 'kabul') location.reload();
    });
    document.body.appendChild(el);
  }

  // Altbilgideki "Çerez Tercihleri" bağlantısı için
  window.cerezTercihleriniAc = bannerGoster;

  document.addEventListener('DOMContentLoaded', () => {
    const tercih = tercihOku();
    if (tercih === 'kabul') { ga4Yukle(); hubspotIzlemeYukle(); }
    else if (tercih !== 'red') bannerGoster();
  });
})();
