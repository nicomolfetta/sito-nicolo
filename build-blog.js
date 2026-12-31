// build-blog.js
// Gira su Netlify ad ogni deploy (e si può lanciare in locale con: node build-blog.js).
// 1. Legge gli articoli in blog/ e genera blog/articles.json
// 2. Sistema la SEO di ogni articolo (canonical, schema, autore, link "Leggi anche")
// 3. Scrive l'elenco degli articoli direttamente nell'HTML di blog/index.html
// 4. Genera sitemap.xml
// Tutto è idempotente: rilanciarlo non duplica niente (i blocchi automatici stanno tra marcatori).

const fs = require('fs');
const path = require('path');

// Dominio unico del sito: SENZA www (www fa redirect qui).
const SITE = 'https://nicolomolfetta.it';

const BLOG_DIR = path.join(__dirname, 'blog');
const OUT = path.join(BLOG_DIR, 'articles.json');

const PERSONA = {
  '@type': 'Person',
  '@id': SITE + '/#nicolo',
  name: 'Nicolò Molfetta',
  url: SITE + '/',
  jobTitle: 'Analista aziendale',
  image: SITE + '/nicolo-molfetta.jpg',
  worksFor: { '@id': SITE + '/#studio' },
  sameAs: [
    'https://www.linkedin.com/in/nicol%C3%B2-molfetta',
    'https://www.instagram.com/re.motivazione/',
    'https://www.facebook.com/remotivazione/'
  ]
};

const ESC = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const escHtml = s => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// decodifica le entità HTML più comuni
function decode(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim()
    .replace(/^["']+|["']+$/g, '')   // toglie virgolette residue (bug formule Make)
    .trim();
}

// legge un <meta ... attr="key" ... content="..."> in qualsiasi ordine,
// usando una backreference sul delimitatore così gli apostrofi dentro
// content="...l'azienda..." non rompono il match
function meta(html, attr, key) {
  const k = ESC(key);
  let m = html.match(new RegExp('<meta[^>]*\\b' + attr + '=(["\\\']{1,2})' + k + '\\1[^>]*\\bcontent=(["\\\']{1,2})([\\s\\S]*?)\\2', 'i'));
  if (m) return decode(m[3]);
  m = html.match(new RegExp('<meta[^>]*\\bcontent=(["\\\']{1,2})([\\s\\S]*?)\\1[^>]*\\b' + attr + '=(["\\\']{1,2})' + k + '\\3', 'i'));
  return m ? decode(m[2]) : '';
}

function titleTag(html) {
  const m = html.match(/<title>([\s\S]*?)<\/title>/i);
  return m ? decode(m[1]).replace(/\s*\|\s*Nicol.*$/i, '').trim() : '';
}

function humanize(slug) {
  return slug.replace(/-/g, ' ').replace(/^\w/, c => c.toUpperCase());
}

// Toglie un blocco automatico già inserito (per poterlo reinserire aggiornato)
function togliBlocco(html, nome) {
  return html.replace(new RegExp('\\s*<!-- SEO:' + nome + ' -->[\\s\\S]*?<!-- /SEO:' + nome + ' -->', 'g'), '');
}

const files = fs.readdirSync(BLOG_DIR)
  .filter(f => f.toLowerCase().endsWith('.html') && f.replace(/\s/g, '').toLowerCase() !== 'index.html');

const articoli = [];
let warnings = 0;

for (const f of files) {
  const slug = f.replace(/\.html$/i, '').trim();

  // intercetta i nomi file sporchi (newline/spazi → il bug %0A)
  if (f !== slug + '.html') {
    console.warn('⚠️  Nome file anomalo: "' + JSON.stringify(f) + '" → andrebbe rinominato in "' + slug + '.html"');
    warnings++;
    continue; // non lo metto in lista: il link sarebbe rotto comunque
  }

  const html = fs.readFileSync(path.join(BLOG_DIR, f), 'utf8');

  const titolo   = meta(html, 'property', 'og:title') || titleTag(html) || humanize(slug);
  const estratto = meta(html, 'name', 'description') || meta(html, 'property', 'og:description') || '';

  let data = meta(html, 'property', 'article:published_time');
  let dataMancante = false;
  if (!data) {
    data = fs.statSync(path.join(BLOG_DIR, f)).mtime.toISOString().slice(0, 10);
    console.warn('⚠️  "' + f + '" senza tag data → uso la data del file (' + data + ') e la scrivo nell\'articolo.');
    dataMancante = true;
    warnings++;
  }
  data = data.slice(0, 10);

  const catM = html.match(/class="art-ey">([^<]*)</);
  const categoria = catM ? catM[1].trim() : 'Strategia';

  const imgM = html.match(/<img[^>]*\bsrc=['"]([^'"]+)['"]/i);
  const immagine = imgM ? (imgM[1].startsWith('http') ? imgM[1] : SITE + imgM[1]) : '';

  const modificato = (meta(html, 'property', 'article:modified_time') || data).slice(0, 10);
  articoli.push({ slug, titolo, estratto, data, modificato, categoria, immagine, dataMancante });
}

articoli.sort((a, b) => new Date(b.data) - new Date(a.data));

// articles.json resta come prima (slug, titolo, estratto, data)
fs.writeFileSync(OUT, JSON.stringify(articoli.map(({ slug, titolo, estratto, data }) => ({ slug, titolo, estratto, data })), null, 2), 'utf8');

// ---- SEO DEGLI ARTICOLI ----

// Pagina pilastro: ogni articolo la linka, con un testo del link che cambia
// a rotazione (mai la stessa ancora ovunque).
const PILASTRO = 'azienda-dipende-dal-titolare';
const ANCORE_PILASTRO = [
  'come far funzionare l\'azienda senza di te',
  'cosa fare se in azienda passa tutto da te',
  'la guida per smettere di fare tutto da solo',
  'perché l\'azienda non deve dipendere dal titolare'
];

// Pagine servizio: gli articoli di una categoria linkano il servizio corrispondente.
const SERVIZI = {
  Organizzazione: {
    url: '/organizzazione-aziendale-pmi/',
    // articoli di altre categorie che parlano di ruoli e responsabili
    anche: ['responsabili-non-pronti-vero-motivo', 'manager-piu-bravo-problema-piu-grande',
      'collaboratore-pigro-problema-chiarezza-obiettivi', 'team-non-disobbedisce-problema-chiarezza-leadership'],
    ancore: [
      'come lavoro su organigramma e ruoli',
      'la consulenza di organizzazione aziendale per PMI',
      'mettere in chiaro chi risponde di cosa',
      'ruoli e mansionari scritti, area per area',
      'dare a ogni responsabile un risultato preciso',
      'cosa fa un consulente di organizzazione aziendale'
    ]
  },
  Numeri: {
    url: '/controllo-di-gestione-pmi/',
    ancore: [
      'come lavoro sul controllo di gestione nelle PMI',
      'il servizio di controllo di gestione',
      'mettere sotto controllo margini e cassa',
      'un controllo di gestione semplice, mese per mese',
      'cosa fa un consulente di controllo di gestione'
    ]
  }
};

// Articoli che linkano un servizio preciso, diverso da quello della categoria.
const SERVIZI_ARTICOLO = {
  'responsabile-vendite-segue-troppi-agenti': { url: '/consulenza-commerciale-pmi/', ancora: 'come organizzare la vendita in una PMI' },
  'perche-continui-cambiare-venditori-fatturato-non-cambia': { url: '/consulenza-commerciale-pmi/', ancora: 'la consulenza commerciale per PMI' },
  'miglior-venditore-rovina-azienda': { url: '/consulenza-commerciale-pmi/', ancora: 'costruire un metodo di vendita che non dipende da una persona' },
  'perche-i-tuoi-clienti-migliori-ti-stanno-rovinando': { url: '/consulenza-commerciale-pmi/', ancora: 'come lavoro su prezzi, sconti e clienti storici' },
  'cliente-si-allontana-problema-non-aspettare': { url: '/consulenza-commerciale-pmi/', ancora: 'mettere ordine nella vendita e nel rapporto con i clienti' },
  'assumere-persona-sbagliata-come-smettere': { url: '/selezione-personale-pmi/', ancora: 'come costruire un metodo di selezione del personale' },
  'hai-assunto-le-persone-giuste-perche-non-rendono': { url: '/selezione-personale-pmi/', ancora: 'selezione e inserimento delle persone nelle PMI' },
  'stipendio-alto-perche-migliore-collaboratore-lascia': { url: '/selezione-personale-pmi/', ancora: 'la consulenza sulla selezione del personale per PMI' },
  'responsabili-non-pronti-vero-motivo': { url: '/passaggio-generazionale-azienda-familiare/', ancora: 'come lavoro sul passaggio generazionale nelle aziende di famiglia' }
};

// Messaggio WhatsApp già pronto nel box finale: ogni articolo dice di cosa si vuole parlare.
// Articolo nuovo senza riga qui sotto: parte il messaggio generico.
const ARGOMENTO_WA = {
  'azienda-dipende-dal-titolare': "sull'azienda che dipende tutta dal titolare",
  'collaboratore-pigro-problema-chiarezza-obiettivi': "sugli obiettivi poco chiari ai collaboratori",
  'stipendio-alto-perche-migliore-collaboratore-lascia': "sullo stipendio e sui collaboratori bravi che se ne vanno",
  'manager-piu-bravo-problema-piu-grande': "sul responsabile bravo che diventa un collo di bottiglia",
  'errori-imprenditore-scriverli-ti-rende-forte': "sugli errori dell'imprenditore",
  'cliente-si-allontana-problema-non-aspettare': "sui clienti che si allontanano",
  'candidato-perfetto-non-esiste-quello-che-sai-preparare': "sul candidato perfetto che non esiste",
  'miglior-collaboratore-smesso-crescere-motivo': "sul collaboratore bravo che ha smesso di crescere",
  'perche-azienda-non-cresce-non-e-mercato': "sul perché un'azienda non cresce",
  'collaboratore-tossico-non-esiste-la-verita': "sul collaboratore che crea problemi in azienda",
  'fatturato-in-calo-problema-non-mercato': "sul fatturato in calo",
  'non-hai-problema-di-tempo-premi-mal-assegnati': "sul tempo che non basta mai",
  'delegare-in-azienda-errore-che-rovina-risultati': "su come delegare in azienda",
  'team-non-disobbedisce-problema-chiarezza-leadership': "sulle decisioni poco chiare al team",
  'dipendente-mediocre-che-stai-proteggendo-tu': "sul collaboratore che non rende",
  'hai-assunto-le-persone-giuste-perche-non-rendono': "sulle persone giuste che non rendono",
  'perche-la-tua-pubblicita-non-vende': "sulla pubblicità che non vende",
  'fido-bancario-affonda-azienda': "sul fido bancario",
  'vera-causa-fallimenti-aziendali-non-quella-che-racconti': "sulle vere cause delle crisi aziendali",
  'incassi-in-ritardo-problema-comunicazione-uffici': "sugli incassi in ritardo",
  'responsabile-vendite-segue-troppi-agenti': "sul responsabile vendite che segue troppi agenti",
  'migliori-venditori-scartano-tua-azienda-prima-colloquio': "su come trovare venditori validi",
  'hai-motivato-il-tuo-team-perche-i-risultati-non-arrivano': "sul team motivato che non porta risultati",
  'assumere-persona-sbagliata-come-smettere': "su come smettere di assumere la persona sbagliata",
  'piu-fatturi-piu-rischi-di-fallire': "sui rischi di fatturare di più",
  'miglior-collaboratore-ti-sta-rovinando-azienda': "sull'azienda che si appoggia troppo al collaboratore migliore",
  'tagliare-stipendio-imprenditore-fa-guadagnare-meno': "sullo stipendio dell'imprenditore",
  'perche-continui-cambiare-venditori-fatturato-non-cambia': "sui venditori che cambiano e il fatturato che resta uguale",
  'perche-i-tuoi-clienti-migliori-ti-stanno-rovinando': "sui clienti grandi che pesano troppo",
  'azienda-sana-sulla-carta-vicina-al-collasso': "sui numeri che sembrano a posto e nascondono un rischio",
  'responsabili-non-pronti-vero-motivo': "sui responsabili che non sono mai pronti",
  'miglior-venditore-rovina-azienda': "sull'azienda che dipende dal venditore migliore",
  'servizio-piu-venduto-fa-guadagnare-meno': "sul servizio più venduto che fa guadagnare meno",
  'licenziare-troppo-poco-costa-piu-di-quanto-pensi': "sul tenere in azienda le persone sbagliate"
};
function linkWhatsApp(slug) {
  const inizio = ARGOMENTO_WA[slug] ? "ho letto l'articolo " + ARGOMENTO_WA[slug] : 'ho letto un articolo sul tuo blog';
  return 'https://wa.me/393713434568?text=' + encodeURIComponent('Ciao Nicolò, ' + inizio +
    '. Vorrei parlarne con te nella chiamata gratuita di 10 minuti, senza impegno. Quando posso chiamarti?');
}

// "Leggi anche": 3 articoli della stessa categoria, scelti a rotazione
// così ogni articolo riceve link da altri articoli (nessuno resta orfano).
function correlati(a) {
  const stessa = articoli.filter(x => x.categoria === a.categoria);
  const i = stessa.indexOf(a);
  const scelti = [];
  for (const off of [1, 2, -1, 3, -2]) {
    const x = stessa[(i + off + stessa.length) % stessa.length];
    if (x && x !== a && !scelti.includes(x)) scelti.push(x);
    if (scelti.length === 3) break;
  }
  for (const x of articoli) {               // categoria piccola: completo con i più recenti
    if (scelti.length === 3) break;
    if (x !== a && !scelti.includes(x)) scelti.push(x);
  }
  return scelti;
}

const CSS_CORRELATI = '<style>.seo-correlati{margin:48px 0 8px;padding:28px 0 0;border-top:1px solid var(--line,#ddd)}' +
  '.seo-correlati h2{font-size:1.15rem;margin:0 0 14px}.seo-correlati ul{list-style:none;margin:0;padding:0}' +
  '.seo-correlati li{margin:0 0 10px}.seo-correlati a{color:inherit;text-decoration:underline;text-underline-offset:3px}' +
  '.seo-test{margin:24px 0 8px;padding:18px 20px;border-radius:12px;background:rgba(201,140,60,.12)}' +
  '.seo-test a{font-weight:600;color:var(--amber,#b8732e)}</style>';

for (const a of articoli) {
  const file = path.join(BLOG_DIR, a.slug + '.html');
  let html = fs.readFileSync(file, 'utf8');
  const url = SITE + '/blog/' + a.slug + '.html';

  // 1. virgolette doppie generate da Make: content=""2026-08-06"" → content="2026-08-06"
  html = html.replace(/content=""([^"]*)""/g, 'content="$1"');

  // 2. data mancante: la scrivo una volta, così non cambia a ogni deploy
  if (a.dataMancante) {
    html = html.replace(/<\/head>/i, '<meta property="article:published_time" content="' + a.data + '">\n</head>');
  }

  // 3. via canonical/og:url vecchi (anche con www) e blocchi automatici precedenti
  html = html.replace(/\s*<link[^>]*rel=["']canonical["'][^>]*>/gi, '');
  html = html.replace(/\s*<meta[^>]*property=["']og:url["'][^>]*>/gi, '');
  html = togliBlocco(html, 'HEAD');
  html = togliBlocco(html, 'CORRELATI');

  // 4. blocco nel <head>: canonical, autore, og, schema
  const schema = {
    '@context': 'https://schema.org',
    '@graph': [
      Object.assign({
        '@type': 'BlogPosting',
        '@id': url + '#articolo',
        headline: a.titolo.slice(0, 110),
        description: a.estratto,
        datePublished: a.data,
        dateModified: a.modificato,
        inLanguage: 'it-IT',
        articleSection: a.categoria,
        mainEntityOfPage: url,
        author: { '@id': PERSONA['@id'] },
        publisher: { '@id': PERSONA['@id'] }
      }, a.immagine ? { image: [a.immagine] } : {}),
      PERSONA,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: SITE + '/blog/' },
          { '@type': 'ListItem', position: 3, name: a.titolo, item: url }
        ]
      }
    ]
  };
  const head = '\n<!-- SEO:HEAD -->\n' +
    '<link rel="canonical" href="' + url + '">\n' +
    '<meta name="author" content="Nicolò Molfetta">\n' +
    '<meta property="og:url" content="' + url + '">\n' +
    (!/property=["']og:image["']/i.test(html) ? '<meta property="og:image" content="' + (a.immagine || SITE + '/anteprima.jpg') + '">\n' : '') +
    '<script type="application/ld+json">' + JSON.stringify(schema) + '</script>\n' +
    CSS_CORRELATI + '\n' +
    '<script src="/consenso.js" defer></script>\n' +
    '<!-- /SEO:HEAD -->\n';
  html = html.replace(/<\/head>/i, head + '</head>');

  // 5. firma: il nome porta alla home
  html = html.replace(/<p class="art-meta">Di Nicolò Molfetta · Analista Aziendale OSM<\/p>/,
    '<p class="art-meta">Di <a href="/" style="color:inherit">Nicolò Molfetta</a> · Analista aziendale</p>');

  // link per cambiare idea sui cookie, nel footer di ogni articolo
  if (!html.includes('#preferenze-cookie')) {
    html = html.replace(/(<a href="\/?note-legali(?:\.html)?"[^>]*>[^<]*<\/a>)(?![\s\S]*note-legali)/, '$1 · <a href="#preferenze-cookie">Preferenze cookie</a>');
  }

  // footer: OSM non è il marchio del sito
  html = html.replace(/Analista Aziendale OSM/g, 'Analista aziendale');

  // 6. immagini senza alt
  let n = 0;
  html = html.replace(/<img(?![^>]*\balt=)([^>]*)>/gi, (m, attrs) =>
    '<img alt="' + escHtml(a.titolo) + ' — immagine ' + (++n) + '" loading="lazy"' + attrs + '>');

  // 7. "Leggi anche" (+ test gratuito negli articoli sulle persone) prima del box finale
  const lista = correlati(a).map(x =>
    '<li><a href="/blog/' + x.slug + '.html">' + escHtml(x.titolo) + '</a></li>').join('');
  const test = a.categoria === 'Persone'
    ? '<p class="seo-test">Hai un collaboratore che non rende e non sai se il problema è lui o il sistema? ' +
      '<a href="/test-collaboratore/">Fai il test gratuito: 10 domande, 2 minuti</a>.</p>'
    : '';
  const iPil = articoli.indexOf(a) % ANCORE_PILASTRO.length;
  const pil = a.slug === PILASTRO ? '' :
    '<p class="seo-test">Il punto da cui parte tutto: <a href="/blog/' + PILASTRO + '.html">' + ANCORE_PILASTRO[iPil] + '</a>.</p>';
  const servizioDi = x => Object.keys(SERVIZI).find(k => (SERVIZI[k].anche || []).includes(x.slug)) || x.categoria;
  const srv = SERVIZI[servizioDi(a)];
  const iSrv = articoli.filter(x => servizioDi(x) === servizioDi(a)).indexOf(a);
  const srvArt = SERVIZI_ARTICOLO[a.slug];
  const servizio = srvArt
    ? '<p class="seo-test">Vuoi farlo nella tua azienda? <a href="' + srvArt.url + '">' + srvArt.ancora + '</a>.</p>'
    : srv
    ? '<p class="seo-test">Vuoi farlo nella tua azienda? <a href="' + srv.url + '">' + srv.ancore[iSrv % srv.ancore.length] + '</a>.</p>'
    : '';
  const blocco = '\n<!-- SEO:CORRELATI -->\n' + servizio + pil + test +
    '<nav class="seo-correlati" aria-label="Articoli correlati"><h2>Leggi anche</h2><ul>' + lista + '</ul></nav>\n' +
    '<!-- /SEO:CORRELATI -->\n';
  if (html.includes('<div class="cta-box">')) html = html.replace('<div class="cta-box">', blocco + '<div class="cta-box">');
  else html = html.replace('</article>', blocco + '</article>');

  // 8. messaggio WhatsApp su misura per l'articolo
  html = html.replace(/https:\/\/wa\.me\/393713434568(?:\?text=[^"]*)?(?=")/g, linkWhatsApp(a.slug));

  fs.writeFileSync(file, html, 'utf8');
}
console.log('✅ SEO applicata a ' + articoli.length + ' articoli');

// ---- ELENCO STATICO IN blog/index.html ----
// I link stanno nell'HTML (Google li legge senza eseguire JavaScript).
const INDEX = path.join(BLOG_DIR, 'index.html');
if (fs.existsSync(INDEX)) {
  let idx = fs.readFileSync(INDEX, 'utf8');
  const fmt = d => new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const cards = articoli.map(a =>
    '      <a class="card" href="' + a.slug + '.html">\n' +
    '        <span class="card-date">' + fmt(a.data) + '</span>\n' +
    '        <h2>' + escHtml(a.titolo) + '</h2>\n' +
    '        <p>' + escHtml(a.estratto) + '</p>\n' +
    '        <span class="card-more">Leggi l\'articolo →</span>\n' +
    '      </a>').join('\n');
  const re = /(<div class="grid" id="lista">)[\s\S]*?(<!-- \/LISTA -->|<p class="empty">Caricamento articoli…<\/p>)\s*(<\/div>)/;
  if (re.test(idx)) {
    idx = idx.replace(re, '$1\n' + cards + '\n    <!-- /LISTA -->\n    $3');
    fs.writeFileSync(INDEX, idx, 'utf8');
    console.log('✅ blog/index.html: elenco statico di ' + articoli.length + ' articoli');
  } else {
    console.warn('⚠️  blog/index.html: contenitore #lista non trovato, elenco non aggiornato');
    warnings++;
  }
}

// ---- SITEMAP ----
const oggi = new Date().toISOString().slice(0, 10);
const urls = [
  { loc: SITE + '/', lastmod: oggi, priority: '1.0' },
  { loc: SITE + '/blog/', lastmod: articoli[0] ? articoli[0].data : oggi, priority: '0.8' },
  { loc: SITE + '/organizzazione-aziendale-pmi/', lastmod: '2026-12-29', priority: '0.9' },
  { loc: SITE + '/controllo-di-gestione-pmi/', lastmod: '2026-12-23', priority: '0.9' },
  { loc: SITE + '/selezione-personale-pmi/', lastmod: '2026-12-29', priority: '0.9' },
  { loc: SITE + '/passaggio-generazionale-azienda-familiare/', lastmod: '2026-12-29', priority: '0.9' },
  { loc: SITE + '/consulenza-commerciale-pmi/', lastmod: '2026-12-30', priority: '0.9' },
  { loc: SITE + '/test-collaboratore/', lastmod: oggi, priority: '0.8' },
  ...articoli.map(a => ({ loc: SITE + '/blog/' + a.slug + '.html', lastmod: a.modificato, priority: '0.7' }))
];
const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map(u => '  <url><loc>' + u.loc + '</loc><lastmod>' + u.lastmod + '</lastmod><priority>' + u.priority + '</priority></url>').join('\n') +
  '\n</urlset>\n';
fs.writeFileSync(path.join(__dirname, 'sitemap.xml'), xml, 'utf8');
console.log('✅ sitemap.xml generata — ' + urls.length + ' URL');

console.log('\n✅ articles.json generato — ' + articoli.length + ' articoli' + (warnings ? ' (' + warnings + ' avvisi)' : ''));
articoli.forEach(a => console.log('   • ' + a.data + '  [' + a.categoria + ']  ' + a.slug));
