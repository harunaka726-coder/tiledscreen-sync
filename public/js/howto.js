import { setLang, getLang, detectLang } from './i18n.js';
import { hydrateIcons, icon } from './icons.js';
import { installRipples, installTooltips } from './motion.js';
import { initSiteChrome } from './site.js';
import { contentFor } from './howto-content.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function render() {
  const g = contentFor(getLang());
  const root = document.getElementById('howto');
  const head = el('div', 'howto-head');
  head.append(el('h1', 'howto-title', g.title), el('p', 'howto-lead', g.lead));
  const start = el('a', 'btn-filled howto-start');
  start.href = '/';
  start.innerHTML = icon('add', 20);
  start.append(el('span', null, g.start));
  head.append(start);

  const list = el('ol', 'howto-sections');
  g.sections.forEach(([iconName, title, blocks], i) => {
    const card = el('li', 'howto-card');
    card.style.setProperty('--i', String(i));
    const badge = el('span', 'step-icon');
    badge.innerHTML = icon(iconName, 22);
    const body = el('div', 'howto-body');
    const h = el('h2', null);
    h.append(el('span', 'mono howto-num', String(i + 1).padStart(2, '0')), el('span', null, title));
    body.append(h);
    for (const block of blocks) {
      if (Array.isArray(block)) {
        const ul = el('ul');
        block.forEach((item) => ul.append(el('li', null, item)));
        body.append(ul);
      } else {
        body.append(el('p', null, block));
      }
    }
    card.append(badge, body);
    list.append(card);
  });

  const faq = el('section', 'howto-faq');
  faq.append(el('h2', 'howto-faq-title', g.faqTitle));
  for (const [q, a] of g.faq) {
    const item = el('details', 'howto-faq-item');
    item.append(el('summary', null, q), el('p', null, a));
    faq.append(item);
  }

  root.replaceChildren(head, list, faq);
}

hydrateIcons();
setLang(detectLang(new URLSearchParams(location.search).get('lang')));
installRipples();
installTooltips();
initSiteChrome({ onLangChange: render });
render();
