/**
 * Pure layout helpers shared by the browser and the Node server.
 *
 * A form is a set of tiles, each a normalized rect { x, y, w, h } in [0,1] of the
 * full video frame. Grid presets are generated, but nothing downstream assumes a
 * grid, so asymmetric forms can be added by listing rects directly.
 *
 * A layout is { form: formId, assignments: { [deviceId]: tileId | null } }.
 * null means "waiting" (unassigned).
 */

/** Width/height of one phone screen in each orientation (browser bars included). */
const PORTRAIT = 0.5;
const LANDSCAPE = 2;

function gridForm(cols, rows, names, label, tileAspect) {
  const tiles = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const [ja, en, es, zh] = names[row * cols + col];
      tiles.push({
        id: `r${row}c${col}`,
        x: col / cols,
        y: row / rows,
        w: 1 / cols,
        h: 1 / rows,
        name: { ja, en, es, zh },
      });
    }
  }
  return { label, tiles, tileAspect };
}

const QUAD_NAMES = [
  ['左上', 'Top left', 'Arriba izq.', '左上'],
  ['右上', 'Top right', 'Arriba der.', '右上'],
  ['左下', 'Bottom left', 'Abajo izq.', '左下'],
  ['右下', 'Bottom right', 'Abajo der.', '右下'],
];

/** Each preset fixes how the phones are held: portrait for side-by-side rows, landscape for stacks. */
export const FORMS = Object.freeze({
  '2x2': gridForm(2, 2, QUAD_NAMES, { ja: '田の字（横スマホ）', en: 'Quad (landscape)', es: 'Cuadrícula (horizontal)', zh: '田字形（横屏）' }, LANDSCAPE),
  '2x2p': gridForm(2, 2, QUAD_NAMES, { ja: '田の字（縦スマホ）', en: 'Quad (portrait)', es: 'Cuadrícula (vertical)', zh: '田字形（竖屏）' }, PORTRAIT),
  '1x2': gridForm(1, 2, [['上', 'Top', 'Arriba', '上'], ['下', 'Bottom', 'Abajo', '下']], { ja: '二の字（横スマホ）', en: 'Stacked (landscape)', es: 'Apilado (horizontal)', zh: '上下两屏（横屏）' }, LANDSCAPE),
  '2x1': gridForm(2, 1, [['左', 'Left', 'Izquierda', '左'], ['右', 'Right', 'Derecha', '右']], { ja: 'Ⅱの字（縦スマホ）', en: 'Side by side (portrait)', es: 'Lado a lado (vertical)', zh: '左右两屏（竖屏）' }, PORTRAIT),
  '3x1': gridForm(
    3,
    1,
    [['左', 'Left', 'Izquierda', '左'], ['中央', 'Center', 'Centro', '中'], ['右', 'Right', 'Derecha', '右']],
    { ja: '横3連結（縦スマホ）', en: '3 across (portrait)', es: '3 en fila (vertical)', zh: '横排三屏（竖屏）' },
    PORTRAIT
  ),
  '1x3': gridForm(
    1,
    3,
    [['上', 'Top', 'Arriba', '上'], ['中央', 'Middle', 'Centro', '中'], ['下', 'Bottom', 'Abajo', '下']],
    { ja: '縦3連結（横スマホ）', en: '3 stacked (landscape)', es: '3 apilados (horizontal)', zh: '竖排三屏（横屏）' },
    LANDSCAPE
  ),
  '4x1': gridForm(
    4,
    1,
    [
      ['左端', 'Far left', 'Extremo izq.', '最左'],
      ['左中', 'Center left', 'Centro izq.', '中左'],
      ['右中', 'Center right', 'Centro der.', '中右'],
      ['右端', 'Far right', 'Extremo der.', '最右'],
    ],
    { ja: '横4連結（縦スマホ）', en: '4 across (portrait)', es: '4 en fila (vertical)', zh: '横排四屏（竖屏）' },
    PORTRAIT
  ),
});

export const FORM_IDS = Object.keys(FORMS);
export const DEFAULT_FORM = '2x2';
export const FULL_FRAME = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });

export function isValidForm(formId) {
  return Object.prototype.hasOwnProperty.call(FORMS, formId);
}

export function getForm(formId) {
  return FORMS[formId] ?? FORMS[DEFAULT_FORM];
}

export function getTile(formId, tileId) {
  if (typeof tileId !== 'string') return null;
  return getForm(formId).tiles.find((t) => t.id === tileId) ?? null;
}

export function tileName(formId, tileId, lang = 'ja') {
  const tile = getTile(formId, tileId);
  return tile ? tile.name[lang] ?? tile.name.ja : null;
}

/** Width/height of the whole form; tiles default to the orientation the preset expects. */
export function formAspect(formId, tileAspect = getForm(formId).tileAspect ?? 1) {
  const ref = getForm(formId).tiles[0];
  return (tileAspect * ref.h) / ref.w;
}

function clone(layout) {
  return { form: layout.form, assignments: { ...layout.assignments } };
}

/** Keep only known ids, existing tiles, and the first claimant of each tile. */
export function sanitizeLayout(input, ids) {
  const form = isValidForm(input?.form) ? input.form : DEFAULT_FORM;
  const assignments = {};
  const taken = new Set();
  for (const id of ids) {
    const tileId = input?.assignments?.[id];
    if (getTile(form, tileId) && !taken.has(tileId)) {
      assignments[id] = tileId;
      taken.add(tileId);
    } else {
      assignments[id] = null;
    }
  }
  return { form, assignments };
}

export function findOccupant(layout, tileId, exceptId = null) {
  return (
    Object.keys(layout.assignments).find(
      (id) => id !== exceptId && layout.assignments[id] === tileId
    ) ?? null
  );
}

export function freeTiles(layout) {
  const taken = new Set(Object.values(layout.assignments).filter(Boolean));
  return getForm(layout.form)
    .tiles.filter((t) => !taken.has(t.id))
    .map((t) => t.id);
}

/** A new device gets its preferred tile only if it exists and is free; otherwise it waits. */
export function assignNew(layout, id, preferredTileId) {
  const next = clone(layout);
  const ok = getTile(next.form, preferredTileId) && !findOccupant(next, preferredTileId, id);
  next.assignments[id] = ok ? preferredTileId : null;
  return next;
}

/** A device choosing its own tile. Never displaces anyone. */
export function claimTile(layout, id, tileId) {
  if (tileId === null) {
    const next = clone(layout);
    next.assignments[id] = null;
    return { ok: true, layout: next };
  }
  if (!getTile(layout.form, tileId)) return { ok: false, error: 'invalid-tile' };
  const occupant = findOccupant(layout, tileId, id);
  if (occupant) return { ok: false, error: 'occupied', occupant };
  const next = clone(layout);
  next.assignments[id] = tileId;
  return { ok: true, layout: next };
}

/** Host move: the previous occupant (if any) takes the moved device's old tile. */
export function setTile(layout, id, tileId) {
  const next = clone(layout);
  const prev = next.assignments[id] ?? null;
  const target = getTile(next.form, tileId) ? tileId : null;
  if (target) {
    const occupant = findOccupant(next, target, id);
    if (occupant) next.assignments[occupant] = prev;
  }
  next.assignments[id] = target;
  return next;
}

/** Swap whatever occupies tile a and tile b (either may be empty). */
export function swapTiles(layout, a, b) {
  const next = clone(layout);
  const oa = findOccupant(next, a);
  const ob = findOccupant(next, b);
  if (oa) next.assignments[oa] = b;
  if (ob) next.assignments[ob] = a;
  return next;
}

/** Switch form. Tiles keep their id across forms; devices on tiles that no longer exist wait. */
export function changeForm(layout, formId, ids) {
  const form = isValidForm(formId) ? formId : DEFAULT_FORM;
  const assignments = {};
  for (const id of ids) {
    const tileId = layout.assignments[id];
    assignments[id] = getTile(form, tileId) ? tileId : null;
  }
  return { form, assignments };
}

/** Put waiting devices onto free tiles, in the given order. Assigned devices stay put. */
export function autoFill(layout, ids) {
  const next = clone(layout);
  for (const id of ids) {
    if (next.assignments[id]) continue;
    const free = freeTiles(next);
    if (!free.length) break;
    next.assignments[id] = free[0];
  }
  return next;
}

export function clearAll(layout, ids) {
  const next = clone(layout);
  for (const id of ids) next.assignments[id] = null;
  return next;
}

export function removeDevice(layout, id) {
  const next = clone(layout);
  delete next.assignments[id];
  return next;
}
