/** Chrome shared by the app and the guide page: language menu, site share, footer links, first-visit tips. */

import { t, getLang, setLang, LANGS } from './i18n.js';
import { icon } from './icons.js';
import { snackbar } from './motion.js';
import { contentFor, SITE_URL, LANG_TAGS } from './howto-content.js';

export const PRIVACY_URL = 'https://harunaka726-coder.github.io/tiledscreen-sync-privacy/';

const SITE = 'https://harunakajima.com/';
const SITE_SECTION = { ja: 'jp/', es: 'es/', zh: 'zh/', en: '' };
const ONBOARD_KEY = 'tss-onboarded';

export function siteLinks(lang = getLang()) {
  const base = SITE + (SITE_SECTION[lang] ?? '');
  return { privacy: PRIVACY_URL, contact: `${base}contact/`, works: base };
}

export function renderSiteLinks() {
  const links = siteLinks();
  document.querySelectorAll('[data-site-link]').forEach((a) => {
    a.href = links[a.dataset.siteLink];
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
}

function initLangMenu(onLangChange) {
  const btn = document.getElementById('btn-lang');
  const pop = document.getElementById('lang-pop');
  if (!btn || !pop) return;

  pop.replaceChildren(
    ...LANGS.map(({ id, name }) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'lang-option';
      item.lang = id;
      item.dataset.lang = id;
      item.setAttribute('role', 'menuitemradio');
      item.innerHTML = `<span>${name}</span>${icon('check', 20)}`;
      return item;
    })
  );

  const markCurrent = () => {
    pop.querySelectorAll('.lang-option').forEach((item) => {
      item.setAttribute('aria-checked', String(item.dataset.lang === getLang()));
    });
  };
  const setOpen = (open) => {
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) markCurrent();
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    setOpen(pop.hidden);
  });
  pop.addEventListener('click', (e) => {
    const item = e.target.closest('.lang-option');
    if (!item) return;
    setLang(item.dataset.lang, { remember: true });
    renderSiteLinks();
    setOpen(false);
    onLangChange(getLang());
  });
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !e.target.closest('#lang-pop, #btn-lang')) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setOpen(false);
  });
}

function initSiteShare(shareUrl) {
  document.getElementById('btn-site-share')?.addEventListener('click', async () => {
    const url = shareUrl();
    const text = t('shareSiteText');
    if (navigator.share) {
      navigator.share({ title: 'TiledScreen Sync', text, url }).catch(() => {});
      return;
    }
    await copyText(`${text} ${url}`);
    snackbar(t('copied'), icon('check', 20));
  });
}

/** Service workers need a secure context: HTTPS or localhost (not plain-HTTP LAN addresses). */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const register = () => navigator.serviceWorker.register('/sw.js').catch(() => {});
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

/** Local development hosts (localhost, loopback, private LAN addresses, .local names). */
export function isLocalHost(host = location.hostname) {
  return (
    host === 'localhost' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  );
}

/** Address put into shared links: always the public site (also when opened via a workers.dev preview URL); the current origin only while developing locally. */
export function publicOrigin() {
  return isLocalHost() ? location.origin : SITE_URL;
}

const OG_LOCALE = { en: 'en_US', ja: 'ja_JP', es: 'es_ES', zh: 'zh_CN' };

function setMeta(attr, key, value) {
  document.querySelector(`meta[${attr}="${key}"]`)?.setAttribute('content', value);
}

/** Title, description and social tags in the current language. */
export function applySeo(lang = getLang()) {
  const meta = contentFor(lang).meta;
  const howto = document.body.classList.contains('page-howto');
  const title = howto ? meta.howtoTitle : meta.homeTitle;
  const description = howto ? meta.howtoDescription : meta.homeDescription;
  if (!document.body.classList.contains('is-embed')) document.title = title;
  setMeta('name', 'description', description);
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', description);
  setMeta('property', 'og:locale', OG_LOCALE[lang] ?? 'en_US');
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', description);
  // A ?lang= URL is its own canonical, matching the hreflang alternates in the static HTML.
  const param = new URLSearchParams(location.search).get('lang');
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical && param && LANG_TAGS[param]) {
    canonical.href = `${SITE_URL}${howto ? '/howto' : '/'}?lang=${param}`;
  }
}

export function initSiteChrome({ onLangChange = () => {}, shareUrl = () => `${publicOrigin()}/` } = {}) {
  initLangMenu((lang) => {
    applySeo(lang);
    onLangChange(lang);
  });
  initSiteShare(shareUrl);
  renderSiteLinks();
  applySeo();
  registerServiceWorker();
}

/** Shows the short "how to play" card once per browser. */
export function showOnboardingOnce() {
  const modal = document.getElementById('onboard');
  if (!modal) return;
  try {
    if (localStorage.getItem(ONBOARD_KEY)) return;
  } catch {
    return;
  }
  const close = () => {
    modal.classList.add('leaving');
    setTimeout(() => {
      modal.hidden = true;
      modal.classList.remove('leaving');
    }, 280);
    try {
      localStorage.setItem(ONBOARD_KEY, '1');
    } catch {}
  };
  document.getElementById('onboard-ok')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  modal.querySelector('a')?.addEventListener('click', close);
  modal.hidden = false;
  document.getElementById('onboard-ok')?.focus({ preventScroll: true });
}
