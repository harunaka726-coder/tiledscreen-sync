import { getForm, formAspect } from './layout.js';

export function screenAspect() {
  return window.innerWidth / Math.max(1, window.innerHeight);
}

/**
 * Draw a form as a picture of screens.
 *
 * @param {object} opts
 * @param {string} opts.formId
 * @param {number} opts.maxW
 * @param {number} opts.maxH
 * @param {string|null} [opts.highlight]   tile shown as "you are here"
 * @param {string|null} [opts.selected]    tile picked as the first half of a swap
 * @param {Record<string,string>} [opts.labels]  text inside a tile (e.g. device label)
 * @param {Record<string,{text:string, cls:string, chipKey?:string}>} [opts.chips]
 * @param {Set<string>} [opts.taken]       tiles used by another device
 * @param {string|false} [opts.names]      language for position names, or false
 * @param {(tileId:string)=>void} [opts.onTileClick]
 * @param {string} [opts.className]
 */
export function renderDiagram(opts) {
  const form = getForm(opts.formId);
  // Tiles take the phone orientation the form expects (portrait / landscape), not this screen's.
  const aspect = formAspect(opts.formId, opts.aspect);
  let w = opts.maxW;
  let h = w / aspect;
  if (h > opts.maxH) {
    h = opts.maxH;
    w = h * aspect;
  }

  const root = document.createElement('div');
  root.className = `diagram ${opts.className ?? ''}`.trim();
  root.style.width = `${Math.round(w)}px`;
  root.style.height = `${Math.round(h)}px`;

  for (const tile of form.tiles) {
    const el = document.createElement(opts.onTileClick ? 'button' : 'div');
    if (opts.onTileClick) {
      el.type = 'button';
      el.addEventListener('click', () => opts.onTileClick(tile.id));
    }
    el.className = 'diagram-tile';
    el.dataset.tile = tile.id;
    el.style.left = `${tile.x * 100}%`;
    el.style.top = `${tile.y * 100}%`;
    el.style.width = `${tile.w * 100}%`;
    el.style.height = `${tile.h * 100}%`;
    el.classList.toggle('is-me', tile.id === opts.highlight);
    el.classList.toggle('is-selected', tile.id === opts.selected);
    el.classList.toggle('is-taken', !!opts.taken?.has(tile.id));

    const name = opts.names ? tile.name[opts.names] ?? tile.name.ja : '';
    if (name) {
      const span = document.createElement('span');
      span.className = 'diagram-name';
      span.textContent = name;
      el.append(span);
    }
    const label = opts.labels?.[tile.id];
    if (label) {
      const span = document.createElement('span');
      span.className = 'diagram-label';
      span.textContent = label;
      el.append(span);
    }
    const chip = opts.chips?.[tile.id];
    if (chip) {
      const span = document.createElement('span');
      span.className = `chip ${chip.cls}`;
      if (chip.chipKey) span.dataset.chip = chip.chipKey;
      span.textContent = chip.text;
      el.append(span);
    }
    root.append(el);
  }
  return root;
}
