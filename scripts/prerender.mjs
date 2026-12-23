// Writes the SEO head (meta, Open Graph, hreflang, JSON-LD, Google Tag Manager), the static how-to
// content, sitemap.xml, llms.txt and llms-full.txt from public/js/howto-content.js.
// Run after editing that file: node scripts/prerender.mjs
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { CONTENT, SITE_URL, LANG_TAGS } from '../public/js/howto-content.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '../public');
const GTM_ID = 'GTM-M9F69WDR';
const SITE_NAME = 'TiledScreen Sync';
const OG_IMAGE = `${SITE_URL}/og-image.png`;
const TODAY = new Date().toISOString().slice(0, 10);
const LANGS = Object.keys(CONTENT);
const OG_LOCALE = { en: 'en_US', ja: 'ja_JP', es: 'es_ES', zh: 'zh_CN' };

const AUTHOR = {
  '@type': 'Person',
  '@id': 'https://harunakajima.com/#person',
  name: 'Haru Nakajima',
  url: 'https://harunakajima.com/',
  sameAs: [
    'https://x.com/haru_nakajima_',
    'https://www.threads.com/@haru_nakajima_',
    'https://www.instagram.com/haru_nakajima_/',
  ],
};

const PAGES = {
  home: { file: 'index.html', path: '/', titleKey: 'homeTitle', descKey: 'homeDescription' },
  howto: { file: 'howto.html', path: '/howto', titleKey: 'howtoTitle', descKey: 'howtoDescription' },
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const url = (path, lang) => `${SITE_URL}${path}${lang ? `?lang=${lang}` : ''}`;
const blocksText = (blocks) => blocks.map((b) => (Array.isArray(b) ? b.join('; ') : b)).join(' ');

function jsonLd(page) {
  const en = CONTENT.en;
  const graph = [
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      url: `${SITE_URL}/`,
      name: SITE_NAME,
      description: en.meta.homeDescription,
      inLanguage: LANGS.map((l) => LANG_TAGS[l]),
      publisher: { '@id': AUTHOR['@id'] },
    },
    {
      '@type': 'WebApplication',
      '@id': `${SITE_URL}/#app`,
      name: SITE_NAME,
      alternateName: ['TiledScreen', 'タイルドスクリーン・シンク'],
      url: `${SITE_URL}/`,
      description: en.meta.homeDescription,
      applicationCategory: 'MultimediaApplication',
      applicationSubCategory: 'Multi-screen video player',
      operatingSystem: 'Any (web browser: Chrome, Safari, Edge, Firefox; Android, iOS, Windows, macOS)',
      browserRequirements: 'Requires JavaScript, WebSocket and HTML5 video.',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      inLanguage: LANGS.map((l) => LANG_TAGS[l]),
      image: `${SITE_URL}/icons/icon-512.png`,
      screenshot: OG_IMAGE,
      featureList: [
        'Split one video across 2–4 smartphones as a single large screen',
        'Synchronized start and continuous drift correction over WebSocket',
        'Invite devices with a six-character room code or link; no sign-up',
        'Layouts: 2×2 quad (landscape or portrait), stacked, side by side',
        'Built-in sample videos (goldfish, fireworks, train window) or your own video',
        'Streaming playback with automatic fallback to a synced Canvas animation',
        'Works in the browser; installable as a PWA; English, Japanese, Spanish, Chinese',
      ],
      keywords:
        'multi-screen video, video wall with phones, synchronized video playback, multiple smartphones one video, tiled display, スマホ 複数 同期再生, マルチ画面 動画',
      author: { '@id': AUTHOR['@id'] },
      creator: { '@id': AUTHOR['@id'] },
    },
    AUTHOR,
  ];

  if (page === 'howto') {
    graph.push(
      {
        '@type': 'HowTo',
        '@id': `${SITE_URL}/howto#howto`,
        name: en.meta.howtoTitle,
        description: en.meta.howtoDescription,
        inLanguage: 'en',
        totalTime: 'PT3M',
        estimatedCost: { '@type': 'MonetaryAmount', currency: 'USD', value: '0' },
        supply: [{ '@type': 'HowToSupply', name: '2–4 smartphones' }],
        tool: [{ '@type': 'HowToTool', name: 'A web browser' }],
        step: en.sections.map(([, title, blocks], i) => ({
          '@type': 'HowToStep',
          position: i + 1,
          name: title,
          text: blocksText(blocks),
          url: `${SITE_URL}/howto#step-${i + 1}`,
        })),
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE_URL}/howto#faq`,
        inLanguage: 'en',
        mainEntity: en.faq.map(([q, a]) => ({
          '@type': 'Question',
          name: q,
          acceptedAnswer: { '@type': 'Answer', text: a },
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: en.title, item: `${SITE_URL}/howto` },
        ],
      }
    );
  }

  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, null, 2).replace(/</g, '\\u003c');
}

function seoHead(page) {
  const p = PAGES[page];
  const m = CONTENT.en.meta;
  const title = m[p.titleKey];
  const desc = m[p.descKey];
  const lines = [
    `<script>(function(w,d,s,l,i){if(/[?&]embed=/.test(location.search))return;w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${GTM_ID}');</script>`,
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
    `<meta name="author" content="Haru Nakajima" />`,
    `<meta name="application-name" content="${SITE_NAME}" />`,
    `<link rel="author" href="https://harunakajima.com/" />`,
    `<link rel="canonical" href="${url(p.path)}" />`,
    ...LANGS.map((l) => `<link rel="alternate" hreflang="${LANG_TAGS[l]}" href="${url(p.path, l)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${url(p.path)}" />`,
    `<link rel="alternate" type="text/plain" title="LLM summary" href="${SITE_URL}/llms.txt" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:url" content="${url(p.path)}" />`,
    `<meta property="og:image" content="${OG_IMAGE}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="Four phones showing one picture as a single screen – TiledScreen Sync" />`,
    `<meta property="og:locale" content="en_US" />`,
    ...LANGS.filter((l) => l !== 'en').map((l) => `<meta property="og:locale:alternate" content="${OG_LOCALE[l]}" />`),
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:site" content="@haru_nakajima_" />`,
    `<meta name="twitter:creator" content="@haru_nakajima_" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
    `<meta name="twitter:image" content="${OG_IMAGE}" />`,
    `<script type="application/ld+json">\n${jsonLd(page)}\n    </script>`,
  ];
  return lines.join('\n    ');
}

const GTM_NOSCRIPT = `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}" height="0" width="0" style="display:none;visibility:hidden" title="Google Tag Manager"></iframe></noscript>`;

/** English guide + FAQ as static HTML, replaced by howto.js in the visitor's language. */
function howtoHtml() {
  const g = CONTENT.en;
  const sections = g.sections
    .map(([, title, blocks], i) => {
      const body = blocks
        .map((b) => (Array.isArray(b) ? `<ul>${b.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(b)}</p>`))
        .join('');
      return `<li class="howto-card" id="step-${i + 1}"><div class="howto-body"><h2><span class="mono howto-num">${String(i + 1).padStart(2, '0')}</span><span>${esc(title)}</span></h2>${body}</div></li>`;
    })
    .join('\n        ');
  const faq = g.faq.map(([q, a]) => `<details class="howto-faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n          ');
  return `<div class="howto-head"><h1 class="howto-title">${esc(g.title)}</h1><p class="howto-lead">${esc(g.lead)}</p><a class="btn-filled howto-start" href="/"><span>${esc(g.start)}</span></a></div>
      <ol class="howto-sections">
        ${sections}
      </ol>
      <section class="howto-faq" id="faq">
        <h2 class="howto-faq-title">${esc(g.faqTitle)}</h2>
          ${faq}
      </section>`;
}

function replaceBetween(html, name, content) {
  const re = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!re.test(html)) throw new Error(`marker ${name} missing`);
  return html.replace(re, `$1\n    ${content}\n    $2`);
}

for (const [page, p] of Object.entries(PAGES)) {
  const file = join(PUBLIC, p.file);
  let html = readFileSync(file, 'utf8');
  html = replaceBetween(html, 'seo', seoHead(page));
  html = replaceBetween(html, 'gtm-noscript', GTM_NOSCRIPT);
  if (page === 'howto') html = replaceBetween(html, 'prerender', howtoHtml());
  writeFileSync(file, html);
}

// sitemap.xml with hreflang alternates
const sitemapUrls = Object.values(PAGES)
  .flatMap((p) => [null, ...LANGS].map((lang) => ({ p, lang })))
  .map(({ p, lang }) => {
    const alternates = [
      ...LANGS.map((l) => `<xhtml:link rel="alternate" hreflang="${LANG_TAGS[l]}" href="${esc(url(p.path, l))}"/>`),
      `<xhtml:link rel="alternate" hreflang="x-default" href="${esc(url(p.path))}"/>`,
    ].join('\n    ');
    return `  <url>\n    <loc>${esc(url(p.path, lang))}</loc>\n    <lastmod>${TODAY}</lastmod>\n    ${alternates}\n  </url>`;
  })
  .join('\n');
writeFileSync(
  join(PUBLIC, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${sitemapUrls}\n</urlset>\n`
);

// llms.txt (https://llmstxt.org) and the full-text companion
const en = CONTENT.en;
const llms = `# ${SITE_NAME}

> ${en.meta.homeDescription}

${SITE_NAME} is a free web app by Haru Nakajima (https://harunakajima.com/). A host (PC or phone) creates a room, other phones join with a six-character invite code, each phone is assigned a tile of a layout (2×2 quad, stacked or side by side), and one video plays across all screens in sync. Devices only need an internet connection and a modern browser; no install or account. Available in English, Japanese, Spanish and Chinese.

## Pages

- [App](${SITE_URL}/): create or join a room and play
- [How to use and FAQ](${SITE_URL}/howto): step-by-step guide and frequently asked questions
- [Full text for LLMs](${SITE_URL}/llms-full.txt): the complete guide and FAQ in all four languages
- [Privacy policy](https://harunaka726-coder.github.io/tiledscreen-sync-privacy/)

## Key facts

${en.faq.map(([q, a]) => `- **${q}** ${a}`).join('\n')}

## Optional

- [Other works by the author](https://harunakajima.com/)
- [Contact](https://harunakajima.com/contact/)
`;
writeFileSync(join(PUBLIC, 'llms.txt'), llms);

const full = LANGS.map((lang) => {
  const c = CONTENT[lang];
  const steps = c.sections
    .map(([, title, blocks], i) => `### ${i + 1}. ${title}\n\n${blocks.map((b) => (Array.isArray(b) ? b.map((x) => `- ${x}`).join('\n') : b)).join('\n\n')}`)
    .join('\n\n');
  const faq = c.faq.map(([q, a]) => `### ${q}\n\n${a}`).join('\n\n');
  return `## ${c.meta.homeTitle} (${LANG_TAGS[lang]})\n\n${c.meta.homeDescription}\n\nURL: ${url('/', lang)}\n\n### ${c.title}\n\n${c.lead}\n\n${steps}\n\n## ${c.faqTitle}\n\n${faq}`;
}).join('\n\n---\n\n');
writeFileSync(join(PUBLIC, 'llms-full.txt'), `# ${SITE_NAME} – full guide and FAQ\n\n> ${en.meta.homeDescription}\n\nAuthor: Haru Nakajima (https://harunakajima.com/). Updated ${TODAY}.\n\n${full}\n`);

console.log('prerendered index.html, howto.html, sitemap.xml, llms.txt, llms-full.txt');
