/** Motion helpers: ripples, tooltips, FLIP for diagrams, snackbar and the boot skeleton. */

export const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const SPRING_FALLBACK = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const SPRING_FAST =
  'linear(0, 0.0703, 0.2416, 0.4622, 0.6798, 0.8574, 0.9765, 1.0408, 1.0629, 1.0577, 1.0383, 1.0153, 0.9994, 0.9922, 0.9921, 0.9956, 0.9991, 1)';
const springEasing = CSS.supports('transition-timing-function', SPRING_FAST) ? SPRING_FAST : SPRING_FALLBACK;

// ---------------------------------------------------------------------------
// Ripple: pressed state layer that spreads from the pointer
// ---------------------------------------------------------------------------

export function installRipples(root = document) {
  root.addEventListener('pointerdown', (e) => {
    const host = e.target.closest('button, .ripple, label.icon-toggle, summary');
    if (!host || host.disabled || reduceMotion()) return;
    const r = host.getBoundingClientRect();
    const size = Math.hypot(r.width, r.height) * 2;
    const wave = document.createElement('span');
    wave.className = 'ripple-wave';
    wave.style.width = wave.style.height = `${size}px`;
    wave.style.left = `${e.clientX - r.left - size / 2}px`;
    wave.style.top = `${e.clientY - r.top - size / 2}px`;
    host.append(wave);
    const done = () => {
      wave.classList.add('out');
      setTimeout(() => wave.remove(), 450);
    };
    window.addEventListener('pointerup', done, { once: true });
    window.addEventListener('pointercancel', done, { once: true });
  });
}

// ---------------------------------------------------------------------------
// Plain tooltip for icon-only buttons (reads aria-label)
// ---------------------------------------------------------------------------

export function installTooltips() {
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.setAttribute('role', 'tooltip');
  document.body.append(tip);
  let timer = 0;
  let current = null;

  const hide = () => {
    clearTimeout(timer);
    current = null;
    tip.classList.remove('show');
  };

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest('[aria-label]:is(button, a, label, summary, .form-preset)');
    if (el === current) return;
    hide();
    if (!el) return;
    current = el;
    timer = setTimeout(() => {
      if (current !== el || !el.isConnected) return;
      tip.textContent = el.getAttribute('aria-label');
      const r = el.getBoundingClientRect();
      tip.style.left = '0px';
      tip.style.top = '0px';
      tip.classList.add('show');
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      let top = r.bottom + 8;
      if (top + th > window.innerHeight - 8) top = r.top - th - 8;
      const left = Math.min(window.innerWidth - tw - 8, Math.max(8, r.left + r.width / 2 - tw / 2));
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    }, 450);
  });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('scroll', hide, true);
}

// ---------------------------------------------------------------------------
// Diagram mounting with FLIP: tiles glide to their new place instead of jumping
// ---------------------------------------------------------------------------

/**
 * Replace a container's diagram only when its key changed, animating matching tiles.
 * @param {HTMLElement} container
 * @param {string} key   serialised inputs; identical keys skip the DOM work entirely
 * @param {() => HTMLElement} build
 */
export function mountDiagram(container, key, build) {
  if (container.dataset.key === key) return false;
  const first = container.dataset.key != null;
  container.dataset.key = key;

  const before = new Map();
  if (first && !reduceMotion()) {
    container.querySelectorAll('.diagram-tile').forEach((el) => {
      before.set(el.dataset.tile, { rect: el.getBoundingClientRect(), me: el.classList.contains('is-me') });
    });
  }
  const node = build();
  container.replaceChildren(node);
  if (reduceMotion()) return true;

  const tiles = [...node.querySelectorAll('.diagram-tile')];
  tiles.forEach((el, i) => {
    const prev = before.get(el.dataset.tile);
    if (!prev) {
      el.animate(
        [
          { transform: 'scale(0.6)', opacity: 0, borderRadius: '50%' },
          { transform: 'scale(1)', opacity: 1 },
        ],
        { duration: 520, delay: i * 45, easing: springEasing, fill: 'backwards' }
      );
      return;
    }
    const now = el.getBoundingClientRect();
    if (!now.width || !now.height) return;
    const dx = prev.rect.left - now.left;
    const dy = prev.rect.top - now.top;
    const sx = prev.rect.width / now.width;
    const sy = prev.rect.height / now.height;
    const moved = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01;
    if (moved) {
      el.animate(
        [
          { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
          { transformOrigin: '0 0', transform: 'none' },
        ],
        { duration: 560, easing: springEasing }
      );
    }
    if (!prev.me && el.classList.contains('is-me')) {
      el.animate([{ transform: 'scale(0.86)' }, { transform: 'scale(1)' }], { duration: 480, easing: springEasing });
    }
  });
  return true;
}

/** Brief horizontal shake, e.g. when a tile cannot be claimed. */
export function shake(el) {
  if (!el || reduceMotion()) return;
  el.animate(
    [
      { transform: 'translateX(0)' },
      { transform: 'translateX(-8px)' },
      { transform: 'translateX(7px)' },
      { transform: 'translateX(-4px)' },
      { transform: 'translateX(2px)' },
      { transform: 'translateX(0)' },
    ],
    { duration: 420, easing: 'ease-out' }
  );
}

/** Characters of the invite code drop in one by one. */
export function revealText(el, text) {
  if (el.dataset.text === text) return;
  el.dataset.text = text;
  el.replaceChildren(
    ...[...text].map((ch, i) => {
      const s = document.createElement('span');
      s.className = ch === '-' ? 'code-sep' : 'code-char';
      s.textContent = ch;
      s.style.setProperty('--i', String(i));
      return s;
    })
  );
}

// ---------------------------------------------------------------------------
// Snackbar
// ---------------------------------------------------------------------------

let snackTimer = 0;
export function snackbar(text, iconSvg = '') {
  let el = document.getElementById('snackbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'snackbar';
    el.className = 'snackbar';
    el.setAttribute('role', 'status');
    document.body.append(el);
  }
  el.innerHTML = `${iconSvg}<span></span>`;
  el.querySelector('span').textContent = text;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

// ---------------------------------------------------------------------------
// Full-screen skeleton
// ---------------------------------------------------------------------------

let skeletonSince = performance.now();
let skeletonHideTimer = 0;
const MIN_SKELETON_MS = 450;

export function showSkeleton() {
  clearTimeout(skeletonHideTimer);
  const el = document.getElementById('skeleton');
  if (!el) return;
  if (!el.classList.contains('gone') && !el.classList.contains('leaving')) return;
  skeletonSince = performance.now();
  el.classList.remove('gone', 'leaving');
  document.body.classList.add('is-loading');
}

export function hideSkeleton() {
  const el = document.getElementById('skeleton');
  if (!el || el.classList.contains('gone') || el.classList.contains('leaving')) return;
  clearTimeout(skeletonHideTimer);
  const wait = Math.max(0, MIN_SKELETON_MS - (performance.now() - skeletonSince));
  skeletonHideTimer = setTimeout(() => {
    el.classList.add('leaving');
    document.body.classList.remove('is-loading');
    document.body.classList.add('is-entering');
    setTimeout(() => {
      el.classList.add('gone');
      el.classList.remove('leaving');
      document.body.classList.remove('is-entering');
    }, 650);
  }, wait);
}
