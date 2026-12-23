// Banner cookie + Google Analytics 4.
// Analytics NON viene caricato finché il visitatore non clicca "Accetta".
// Per attivarlo: sostituire GA_ID con l'ID di misurazione (G-...).
(function () {
  var GA_ID = 'G-DA-INSERIRE';
  var CHIAVE = 'scelta_cookie';
  var SEI_MESI = 183 * 24 * 60 * 60 * 1000; // il Garante: non richiedere prima di 6 mesi
  var gaValido = /^G-[A-Z0-9]{6,}$/.test(GA_ID);
  var banner = null;

  function leggi() {
    try {
      var s = JSON.parse(localStorage.getItem(CHIAVE));
      return s && Date.now() - s.quando < SEI_MESI ? s.scelta : null;
    } catch (e) { return null; }
  }
  function salva(scelta) {
    try { localStorage.setItem(CHIAVE, JSON.stringify({ scelta: scelta, quando: Date.now() })); } catch (e) {}
  }

  function avviaAnalytics() {
    if (!gaValido || window.gtag) return;
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
  }
  function cancellaCookieAnalytics() {
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (n.indexOf('_ga') !== 0) return;
      [location.hostname, '.' + location.hostname].forEach(function (d) {
        document.cookie = n + '=; Max-Age=0; path=/; domain=' + d;
      });
      document.cookie = n + '=; Max-Age=0; path=/';
    });
  }

  function chiudi() { if (banner) { banner.remove(); banner = null; } }
  function scegli(scelta) {
    var prima = leggi();
    salva(scelta);
    chiudi();
    if (scelta === 'si') { avviaAnalytics(); return; }
    cancellaCookieAnalytics();
    if (prima === 'si') location.reload(); // ferma Analytics già caricato
  }

  function mostra() {
    if (banner) return;
    var st = document.createElement('style');
    st.textContent = '#cookie-banner{position:fixed;left:16px;right:16px;bottom:16px;z-index:9999;max-width:560px;margin:0 auto;padding:20px 22px;background:#fbf7f0;color:#1a1613;border:1px solid #d9cfc0;border-radius:14px;box-shadow:0 18px 50px -12px rgba(26,22,19,.35);font:15px/1.5 "Hanken Grotesk",system-ui,sans-serif}' +
      '#cookie-banner p{margin:0 34px 14px 0;font-size:15px;color:#3a332d}#cookie-banner a{color:#1a1613;text-decoration:underline}' +
      '#cookie-banner .cb-b{display:flex;gap:10px}#cookie-banner .cb-b button{flex:1;padding:11px 14px;border:1px solid #1a1613;border-radius:999px;background:#1a1613;color:#fff;font:600 15px/1.2 inherit;font-family:inherit;cursor:pointer}' +
      '#cookie-banner .cb-x{position:absolute;top:8px;right:8px;width:40px;height:40px;border:0;background:none;color:#1a1613;font-size:22px;line-height:1;cursor:pointer}' +
      '#cookie-banner button:focus-visible{outline:3px solid #c2541d;outline-offset:2px}';
    document.head.appendChild(st);
    banner = document.createElement('div');
    banner.id = 'cookie-banner';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Preferenze sui cookie');
    banner.innerHTML = '<button type="button" class="cb-x" aria-label="Chiudi e continua senza accettare">×</button>' +
      '<p>Vorrei usare i cookie di Google Analytics per capire quali pagine sono utili. Niente pubblicità. Se rifiuti o chiudi con la X, il sito funziona uguale e non attivo niente. <a href="/privacy#cookie">Dettagli</a></p>' +
      '<div class="cb-b"><button type="button" data-s="no">Rifiuta</button><button type="button" data-s="si">Accetta</button></div>';
    banner.addEventListener('click', function (e) {
      if (e.target.classList.contains('cb-x')) scegli('no');
      else if (e.target.dataset.s) scegli(e.target.dataset.s);
    });
    document.body.appendChild(banner);
  }

  // Clic su WhatsApp e tappe del test: partono solo se Analytics è stato accettato
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a');
    if (!a) return;
    if (a.hash === '#preferenze-cookie') { e.preventDefault(); mostra(); return; }
    if (window.gtag && a.hostname === 'wa.me') window.gtag('event', 'click_whatsapp', { pagina: location.pathname });
  });
  window.tracciaEvento = function (nome, dati) { if (window.gtag) window.gtag('event', nome, dati || {}); };

  function avvio() {
    var s = leggi();
    if (s === 'si') avviaAnalytics();
    else if (s === null) mostra();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', avvio); else avvio();
})();
