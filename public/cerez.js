// ─── ÇEREZ ONAYI ─────────────────────────────────────────
// Pazarlama ve analitik çerezleri (Google Analytics 4, Meta Pixel, TikTok Pixel, HubSpot izleme) yalnızca "Kabul Et" sonrası yüklenir.
// Meta Pixel yükleyicisi (metaPixelYukle) her sayfanın <head> bölümünde tanımlıdır.
(function () {
  const ANAHTAR = 'cerezOnayi';
  // Onay metnine yeni bir araç eklenince sürümü artırın: eski onaylar yeni aracı kapsamaz, banner tekrar sorulur.
  const SURUM_ANAHTARI = 'cerezOnayiSurum';
  const ONAY_SURUMU = '2'; // 2: TikTok eklendi
  const GA4_OLCUM_KIMLIGI = 'G-5ZPT4ZFPPR'; // GA4 mülkü aracfirsat.com (571265526)
  const TIKTOK_PIXEL_KIMLIGI = 'DCKQEQJC77U95FDGH2FG'; // TikTok Events Manager: Aracfirsat Web Pixel

  function tercihOku() {
    try { return localStorage.getItem(ANAHTAR); } catch { return null; }
  }

  function tercihYaz(deger) {
    try {
      localStorage.setItem(ANAHTAR, deger);
      localStorage.setItem(SURUM_ANAHTARI, ONAY_SURUMU);
    } catch {}
  }

  function onayGuncelMi() {
    try { return localStorage.getItem(SURUM_ANAHTARI) === ONAY_SURUMU; } catch { return false; }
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

  // TikTok Pixel temel kodu (Events Manager'dan alındı). ttq çağrıları yükleme bitene kadar kuyrukta bekler.
  function tiktokPixelYukle() {
    if (!TIKTOK_PIXEL_KIMLIGI || window.__tiktokPixelYuklendi) return;
    window.__tiktokPixelYuklendi = true;
    !function (w, d, t) {
      w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(
      var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script")
      ;n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};
      ttq.load(TIKTOK_PIXEL_KIMLIGI);
      ttq.page();
    }(window, document, 'ttq');
  }

  function izlemeyiBaslat() {
    ga4Yukle();
    tiktokPixelYukle();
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
      pazarlama ve analitik çerezleri (Google Analytics, Meta, TikTok, HubSpot) kullanmak istiyoruz. Bu çerezler yalnızca onayınızla kullanılır.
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
    if (tercih === 'kabul') {
      ga4Yukle();
      hubspotIzlemeYukle();
      if (onayGuncelMi()) tiktokPixelYukle();
      else bannerGoster();
    }
    else if (tercih !== 'red') bannerGoster();
  });
})();
