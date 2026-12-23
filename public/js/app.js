import { t, setLang, getLang, detectLang } from './i18n.js';
import { initSiteChrome, showOnboardingOnce, publicOrigin } from './site.js';
import { SyncClient, waitUntilHostTime } from './sync.js';
import { VideoTilePlayer } from './video-tile.js';
import { CanvasAnimPlayer } from './canvas-anim.js';
import { MediaLoader, uploadMedia } from './media-client.js';
import { renderDiagram, screenAspect } from './diagram.js';
import { icon, hydrateIcons, setIcon } from './icons.js';
import {
  installRipples,
  installTooltips,
  mountDiagram,
  shake,
  revealText,
  snackbar,
  showSkeleton,
  hideSkeleton,
} from './motion.js';
import {
  FORM_IDS,
  DEFAULT_FORM,
  FULL_FRAME,
  isValidForm,
  getForm,
  getTile,
  tileName,
  findOccupant,
  setTile,
  swapTiles,
  changeForm,
  autoFill,
  clearAll,
} from './layout.js';

const PAUSE_LEAD_MS = 150;
const DRIFT_BROADCAST_MS = 500;
const DEVICE_KEY = 'tss-device-id';
const LINK_KEY = 'tss-link';

const params = new URLSearchParams(location.search);

// ---------------------------------------------------------------------------
// Identity & room link (sessionStorage: survives reloads, separate per tab)
// ---------------------------------------------------------------------------

function randomHex(bytes) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}

function deviceKind() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  return 'PC';
}

let deviceId = sessionStorage.getItem(DEVICE_KEY);
if (!deviceId) {
  deviceId = randomHex(4);
  sessionStorage.setItem(DEVICE_KEY, deviceId);
}

function loadLink() {
  try {
    return JSON.parse(sessionStorage.getItem(LINK_KEY));
  } catch {
    return null;
  }
}

function saveLink(link) {
  if (link) sessionStorage.setItem(LINK_KEY, JSON.stringify(link));
  else sessionStorage.removeItem(LINK_KEY);
}

function normalizeCode(raw) {
  const c = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{4,8}$/.test(c) ? c : null;
}

const formatCode = (c) => (c && c.length === 6 ? `${c.slice(0, 3)}-${c.slice(3)}` : c ?? '');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  link: loadLink(), // { code, hostToken? }
  linked: false,
  pendingCreate: null,
  connState: 'offline',
  homeError: '',
  role: 'client',
  mode: params.get('mode') === 'canvas' ? 'canvas' : 'video',
  lang: detectLang(params.get('lang')),
  layout: {
    form: isValidForm(params.get('form')) ? params.get('form') : DEFAULT_FORM,
    assignments: {},
  },
  preferTile: params.get('tile'),
  lastTile: null,
  peers: [],
  media: null,

  hostFile: null,
  hostFileDuration: 0,
  hostSample: null,
  /** This device could not stream the video and shows the Canvas animation instead. */
  fallback: false,
  samples: [],
  sampleBusy: false,
  upload: { status: 'idle', progress: 0, code: '' },
  armedPlay: null,
  selectedTile: null,
  claimError: '',

  scale: Number(params.get('scale')) || 1,
  offsetX: Number(params.get('ox')) || 0,
  offsetY: Number(params.get('oy')) || 0,
  blocked: false,
  identifyUntil: 0,
  uiHidden: false,
  lastDriftMs: null,
  offsetMs: 0,
  rttMs: 0,
  fps: 0,
};

const $ = (id) => document.getElementById(id);
const els = {
  btnCreate: $('btn-create'),
  joinCode: $('join-code'),
  btnJoin: $('btn-join'),
  homeError: $('home-error'),
  inviteCode: $('invite-code'),
  shareUrl: $('share-url'),
  btnCopy: $('btn-copy'),
  btnShare: $('btn-share'),
  joinedRoom: $('joined-room'),
  linkStatus: $('link-status'),
  btnLeave: $('btn-leave'),
  myDiagram: $('my-diagram'),
  myPositionText: $('my-position-text'),
  claimError: $('claim-error'),
  btnWait: $('btn-wait'),
  formPresets: $('form-presets'),
  tileMap: $('tile-map'),
  deviceList: $('device-list'),
  video: $('video'),
  canvas: $('canvas'),
  hostFile: $('host-file'),
  uploadProgress: $('upload-progress'),
  uploadStatus: $('upload-status'),
  btnUploadRetry: $('btn-upload-retry'),
  btnLocalOnly: $('btn-local-only'),
  btnMediaDelete: $('btn-media-delete'),
  downloadProgress: $('download-progress'),
  remoteStatus: $('remote-status'),
  btnFallback: $('btn-fallback'),
  fallbackFile: $('fallback-file'),
  dropzone: $('dropzone'),
  dropzoneName: $('dropzone-name'),
  readySummary: $('ready-summary'),
  armedRow: $('armed-row'),
  armedText: $('armed-text'),
  linkDot: $('link-dot'),
  noticeIcon: $('notice-icon'),
  panel: $('panel'),
  sheetHandle: $('sheet-handle'),
  btnFullscreen: $('btn-fullscreen'),
  autoPlayReady: $('auto-play-ready'),
  leadTime: $('lead-time'),
  seekTime: $('seek-time'),
  scale: $('scale'),
  offsetX: $('offset-x'),
  offsetY: $('offset-y'),
  scaleVal: $('scale-val'),
  oxVal: $('ox-val'),
  oyVal: $('oy-val'),
  mute: $('mute'),
  badgeDiagram: $('badge-diagram'),
  badgeText: $('badge-text'),
  notice: $('notice'),
  noticeDiagram: $('notice-diagram'),
  noticeTitle: $('notice-title'),
  noticeSub: $('notice-sub'),
  stConn: $('st-conn'),
  stOffset: $('st-offset'),
  stDrift: $('st-drift'),
  stMedia: $('st-media'),
  stFps: $('st-fps'),
  btnLang: $('btn-lang'),
  btnToggleUi: $('btn-toggle-ui'),
};

const sync = new SyncClient();
const videoPlayer = new VideoTilePlayer(els.video);
const canvasPlayer = new CanvasAnimPlayer(els.canvas);
canvasPlayer.getHostNow = () => sync.hostNow();
canvasPlayer.onFps = (fps) => {
  state.fps = fps;
  updateStatus();
};

const loader = new MediaLoader(videoPlayer, (status) => {
  setFallback(status.status === 'fallback');
  sync.send('media-status', status);
  renderRemote();
  updateStatus();
});

const JOIN_RETRY_LIMIT = 20;

/** Origin used in invite links: the public site, or while developing locally the PC's LAN address instead of "localhost". */
let shareOrigin = publicOrigin();
if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  fetch('/api/config')
    .then((r) => r.json())
    .then((cfg) => {
      const lan = cfg.lanOrigins?.[0];
      if (!lan) return;
      shareOrigin = lan.replace(/:\d+$/, location.port ? `:${location.port}` : '');
      renderLink();
    })
    .catch(() => {});
}

let driftTimer = null;
let pendingSchedule = null;
let joinRetries = 0;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const isHost = () => state.role === 'host';
const isHostOnline = () => isHost() && sync.joined;
const myTile = () => (state.linked ? state.layout.assignments[sync.clientId] ?? null : null);
const activePlayer = () => (state.mode === 'video' && !state.fallback ? videoPlayer : canvasPlayer);
const videoActive = () => activePlayer() === videoPlayer;
const leadMs = () => Math.max(200, (Number(els.leadTime.value) || 1) * 1000);
const formLabel = (formId) => getForm(formId).label[getLang()] ?? getForm(formId).label.ja;
const posName = (tileId) => tileName(state.layout.form, tileId, getLang());
const fmtSec = (s) => (s ? `${s.toFixed(1)}s` : '—');
const peerById = (id) => state.peers.find((p) => p.id === id);
const peerLabel = (id) => peerById(id)?.label ?? id;
const allIds = () => orderedPeers().map((p) => p.id);
const myLabel = () => peerLabel(sync.clientId) || `${deviceKind()}-${deviceId.slice(0, 4)}`;

function fmtBytes(n) {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

function hostIsPlaying() {
  return videoActive() ? !els.video.paused && !els.video.ended : canvasPlayer.playing;
}

/** Host first, then online devices, then offline (still linked) ones. */
function orderedPeers() {
  const rank = (p) => (p.role === 'host' ? 0 : p.online ? 1 : 2);
  return [...state.peers].sort((a, b) => rank(a) - rank(b));
}

function setProgress(el, value) {
  el.hidden = value == null;
  if (value != null) el.firstElementChild.style.width = `${Math.round(value * 100)}%`;
}

/** The centre diagram fills the space between the top bar and the dock. */
function heroSize(el) {
  const hero = $('hero');
  const width = Math.min(640, (el.clientWidth || hero.clientWidth || window.innerWidth) - 2);
  const reserved = isHost() ? 60 : 150;
  return {
    maxW: Math.max(160, width),
    maxH: Math.max(140, Math.min(480, (hero.clientHeight || window.innerHeight * 0.6) - reserved)),
  };
}

function renderHeroMeta() {
  $('hero-form-id').textContent = state.layout.form;
  $('btn-forms').dataset.badge = state.layout.form.toUpperCase();
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderVisibility() {
  document.body.dataset.role = state.role;
  document.body.dataset.linked = String(state.linked);
  document.body.dataset.mode = state.mode;
}

function applyMode() {
  const isVideo = state.mode === 'video';
  const showVideo = videoActive();
  els.video.classList.toggle('active', showVideo);
  els.canvas.classList.toggle('active', !showVideo);
  document.querySelectorAll('#source-mode button').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === state.mode));
  });
  if (!showVideo) canvasPlayer.startPreview();
  renderVisibility();
}

/** Switch this device between the streamed video and the Canvas animation stand-in. */
function setFallback(on) {
  if (state.fallback === on) return;
  const wasPlaying = hostIsPlaying();
  const at = activePlayer().getMediaTime();
  activePlayer().pause();
  state.fallback = on;
  applyMode();
  // Keep the shared clock going; the next sync-state from the host fine-tunes it.
  if (wasPlaying) Promise.resolve(activePlayer().playAt(at)).catch(onPlayError);
}

function setMode(mode) {
  if (mode !== 'video' && mode !== 'canvas') return;
  state.mode = mode;
  applyMode();
  updateStatus();
  renderReadiness();
  if (isHostOnline()) sync.send('config', { config: { mode } });
}

function renderHome() {
  els.homeError.hidden = !state.homeError;
  els.homeError.textContent = state.homeError;
}

function renderLink() {
  const code = state.link?.code ?? '';
  if (state.linked) revealText(els.inviteCode, formatCode(code));
  els.shareUrl.value = code ? `${shareOrigin}/?join=${code}` : '';
  els.btnShare.hidden = !navigator.share;
  els.joinedRoom.textContent = t('joinedRoom', { code: formatCode(code) });
  $('btn-leave-text').textContent = isHost() ? t('closeRoom') : t('leaveRoom');
  setIcon(els.btnLeave.querySelector('i'), isHost() ? 'delete' : 'logout');
  $('drawer-room-code').textContent = code ? formatCode(code) : '';
  const online = state.connState === 'online';
  els.linkStatus.textContent = online
    ? t('linkOnline', { n: state.peers.filter((p) => p.online).length })
    : t('linkReconnecting');
  els.linkDot.className = `link-dot ${online ? 'ok' : 'warn'}`;
}

/** Mount a diagram, skipping DOM work when nothing visible changed and animating when it did. */
function mountD(container, opts) {
  const key = JSON.stringify({
    ...opts,
    taken: opts.taken ? [...opts.taken].sort() : null,
    onTileClick: !!opts.onTileClick,
    aspect: screenAspect().toFixed(3),
  });
  return mountDiagram(container, key, () => renderDiagram(opts));
}

function applyTile() {
  const rect = getTile(state.layout.form, myTile()) ?? FULL_FRAME;
  videoPlayer.setRect(rect);
  videoPlayer.setAdjust({ scale: state.scale, offsetX: state.offsetX, offsetY: state.offsetY });
  canvasPlayer.setTile({ formId: state.layout.form, rect, lang: getLang() });
  canvasPlayer.setAdjust({ scale: state.scale, offsetX: state.offsetX, offsetY: state.offsetY });
}

/** Tiles used by others, labelled with who uses them. */
function othersOnTiles() {
  const labels = {};
  const taken = new Set();
  for (const [id, tileId] of Object.entries(state.layout.assignments)) {
    if (!tileId || id === sync.clientId) continue;
    labels[tileId] = peerLabel(id);
    taken.add(tileId);
  }
  return { labels, taken };
}

function renderPosition() {
  if (!state.linked) return;
  const mine = myTile();
  const { labels, taken } = othersOnTiles();
  mountD(els.myDiagram, {
    formId: state.layout.form,
    ...heroSize(els.myDiagram),
    highlight: mine,
    taken,
    labels,
    names: getLang(),
    onTileClick: claim,
    className: 'large',
  });
  els.myPositionText.textContent = mine ? posName(mine) : t('waiting');
  els.myPositionText.classList.toggle('waiting', !mine);
  const errorChanged = els.claimError.textContent !== state.claimError;
  els.claimError.hidden = !state.claimError;
  els.claimError.textContent = state.claimError;
  if (state.claimError && errorChanged) shake(els.myDiagram);
  els.btnWait.hidden = !mine;
}

function renderForms() {
  if (!isHost() || !state.linked) return;
  const key = `${state.layout.form}|${getLang()}`;
  if (els.formPresets.dataset.key === key) return;
  els.formPresets.dataset.key = key;
  els.formPresets.replaceChildren(
    ...FORM_IDS.map((formId) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'form-preset';
      btn.setAttribute('aria-pressed', String(formId === state.layout.form));
      btn.setAttribute('aria-label', formLabel(formId));
      const id = document.createElement('span');
      id.className = 'form-preset-id';
      id.textContent = formId;
      btn.append(renderDiagram({ formId, maxW: 58, maxH: 52 }), id);
      btn.addEventListener('click', () => {
        if (formId === state.layout.form) return;
        commitLayout(changeForm(state.layout, formId, allIds()));
      });
      return btn;
    })
  );
}

function renderBadge() {
  const mine = myTile();
  mountD(els.badgeDiagram, { formId: state.layout.form, maxW: 56, maxH: 36, highlight: mine });
  // A host without a tile is a remote control that previews the whole picture.
  els.badgeText.textContent = mine ? posName(mine) : isHost() ? t('remoteView') : t('unassignedTitle');
}

function renderNotice() {
  let title = '';
  let sub = '';
  let variant = '';
  let diagram = null;
  const size = {
    maxW: Math.min(360, window.innerWidth * 0.7),
    maxH: Math.min(260, window.innerHeight * 0.35),
  };

  if (state.blocked) {
    title = t('tapToPlay');
    sub = t('tapToPlaySub');
    variant = 'action';
  } else if (state.linked && Date.now() < state.identifyUntil) {
    const mine = myTile();
    title = mine ? posName(mine) : t('unassignedTitle');
    sub = `${myLabel()} · ${formLabel(state.layout.form)}`;
    variant = 'identify';
    diagram = { formId: state.layout.form, ...size, highlight: mine, names: getLang() };
  } else if (state.linked && !myTile() && !isHost() && state.uiHidden) {
    title = t('unassignedTitle');
    sub = `${myLabel()} · ${t('unassignedSub')}`;
    variant = 'opaque';
    const { labels, taken } = othersOnTiles();
    diagram = { formId: state.layout.form, ...size, taken, labels, names: getLang() };
  }

  els.notice.hidden = !title;
  els.notice.dataset.variant = variant;
  els.noticeIcon.hidden = variant !== 'action';
  els.noticeTitle.textContent = title;
  els.noticeSub.textContent = sub;
  if (diagram) {
    mountD(els.noticeDiagram, diagram);
  } else {
    delete els.noticeDiagram.dataset.key;
    els.noticeDiagram.replaceChildren();
  }
}

function statusChip(peer) {
  if (peer.online === false) return { text: t('offline'), cls: 'bad' };
  const m = peer.media;
  if (!m || m.status === 'idle') return { text: t('stIdle'), cls: '' };
  if (m.status === 'host') return { text: t('stHost'), cls: 'ok' };
  if (state.media && m.mediaVersion !== state.media.mediaVersion) return { text: t('stIdle'), cls: '' };
  switch (m.status) {
    case 'loading':
      return { text: `${t('stLoading')} ${Math.round((m.progress || 0) * 100)}%`, cls: 'warn' };
    case 'ready':
      return { text: t('stReady'), cls: 'ok' };
    case 'local':
      return { text: t('stLocal'), cls: 'ok' };
    case 'fallback':
      return { text: t('stFallback'), cls: 'warn' };
    case 'error':
      return { text: t('stError'), cls: 'bad' };
    default:
      return { text: m.status, cls: '' };
  }
}

let arrangeSignature = '';

function renderArrange(force = false) {
  if (!isHost() || !state.linked) return;
  const peers = orderedPeers();
  const signature = JSON.stringify([
    state.layout,
    peers.map((p) => [p.id, p.label, p.role, p.online]),
    state.selectedTile,
    getLang(),
  ]);
  if (force || signature !== arrangeSignature) {
    arrangeSignature = signature;
    buildTileMap(peers);
    buildDeviceList(peers);
  }
  // Status chips change often; patch them in place.
  for (const peer of peers) {
    const chip = statusChip(peer);
    document.querySelectorAll(`[data-chip="${CSS.escape(peer.id)}"]`).forEach((el) => {
      el.textContent = chip.text;
      el.className = `chip ${chip.cls}`;
    });
  }
}

function buildTileMap(peers) {
  const labels = {};
  const chips = {};
  for (const peer of peers) {
    const tileId = state.layout.assignments[peer.id];
    if (!tileId) continue;
    labels[tileId] = `${peer.role === 'host' ? '★ ' : ''}${peer.label}`;
    chips[tileId] = { ...statusChip(peer), chipKey: peer.id };
  }
  mountD(els.tileMap, {
    formId: state.layout.form,
    ...heroSize(els.tileMap),
    labels,
    chips,
    highlight: myTile(),
    taken: new Set(Object.keys(labels)),
    names: getLang(),
    selected: state.selectedTile,
    onTileClick: (tileId) => {
      if (!state.selectedTile) {
        state.selectedTile = tileId;
      } else if (state.selectedTile === tileId) {
        state.selectedTile = null;
      } else {
        const next = swapTiles(state.layout, state.selectedTile, tileId);
        state.selectedTile = null;
        commitLayout(next);
      }
      renderArrange();
    },
    className: 'large',
  });
}

function buildDeviceList(peers) {
  els.deviceList.replaceChildren(
    ...peers.map((peer) => {
      const tileId = state.layout.assignments[peer.id] ?? null;
      const li = document.createElement('li');
      li.classList.toggle('is-offline', !peer.online);

      const body = document.createElement('div');
      body.className = 'device-body';
      const taken = new Set(
        Object.entries(state.layout.assignments)
          .filter(([id, tid]) => tid && id !== peer.id)
          .map(([, tid]) => tid)
      );
      body.append(
        renderDiagram({
          formId: state.layout.form,
          maxW: 72,
          maxH: 48,
          highlight: tileId,
          taken,
          onTileClick: (tid) => commitLayout(setTile(state.layout, peer.id, tid)),
        })
      );

      const info = document.createElement('div');
      info.className = 'device-info';
      const name = document.createElement('span');
      name.className = 'device-name';
      name.textContent = `${peer.role === 'host' ? '★ ' : ''}${peer.label}`;
      if (peer.id === sync.clientId) {
        const me = document.createElement('span');
        me.className = 'me-tag';
        me.textContent = ` · ${t('thisDevice')}`;
        name.append(me);
      }
      const row = document.createElement('div');
      row.className = 'device-pos-row';
      const pos = document.createElement('span');
      pos.className = 'device-pos';
      pos.classList.toggle('waiting', !tileId);
      pos.textContent = tileId ? posName(tileId) : t('waiting');
      const chip = document.createElement('span');
      chip.dataset.chip = peer.id;
      chip.className = 'chip';
      row.append(pos, chip);
      info.append(name, row);

      const actions = document.createElement('div');
      actions.className = 'device-actions';
      const addAction = (iconName, label, onClick, extra = '') => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `icon-btn sm ${extra}`.trim();
        b.setAttribute('aria-label', label);
        b.innerHTML = icon(iconName, 18);
        b.addEventListener('click', onClick);
        actions.append(b);
      };
      if (peer.online) {
        addAction('my_location', t('identify'), () => {
          if (peer.id === sync.clientId) showIdentify(3000);
          else sync.send('identify', { target: peer.id });
        });
      }
      if (tileId) addAction('hourglass', t('unassign'), () => commitLayout(setTile(state.layout, peer.id, null)));
      if (peer.id !== sync.clientId) {
        addAction('person_remove', t('removeDevice'), () => sync.send('remove-device', { target: peer.id }), 'danger');
      }

      li.append(body, info, actions);
      return li;
    })
  );
}

function renderUpload() {
  if (!isHost()) return;
  const u = state.upload;
  const file = state.hostFile;
  const texts = {
    uploading: () => t('upUploading', { pct: Math.round(u.progress * 100) }),
    streaming: () => t('upStreaming', { pct: Math.round(u.progress * 100) }),
    fallback: () => t('upFallback'),
    done: () =>
      state.media
        ? t('upDone', {
            name: state.media.name,
            size: fmtBytes(state.media.size),
            dur: fmtSec(state.media.duration),
          })
        : '',
    'too-large': () => t('upTooLarge', { max: fmtBytes(sync.limits?.maxUploadBytes) }),
    error: () => t('upFailed', { code: u.code }),
    'local-only': () => t('upLocalOnly', { name: file?.name ?? '' }),
    expired: () => t('upExpired'),
  };
  els.uploadStatus.textContent = u.status === 'done' ? '' : texts[u.status]?.() ?? '';
  els.uploadStatus.className = `status-line ${['too-large', 'error', 'expired', 'local-only', 'fallback'].includes(u.status) ? 'warn' : ''}`;
  const shown = state.media?.name ?? file?.name ?? '';
  els.dropzoneName.textContent =
    u.status === 'done' && state.media
      ? [shown, state.media.size ? fmtBytes(state.media.size) : '', fmtSec(state.media.duration)].filter(Boolean).join(' · ')
      : shown;
  els.dropzone.classList.toggle('has-file', !!shown);
  setIcon(els.dropzone.querySelector('i'), 'upload');
  els.dropzone.dataset.badge = u.status === 'uploading' ? `${Math.round(u.progress * 100)}%` : '';
  setProgress(els.uploadProgress, ['uploading', 'streaming'].includes(u.status) ? u.progress : null);
  const online = sync.joined;
  els.btnUploadRetry.hidden = !(file && online && ['error', 'expired', 'local-only'].includes(u.status));
  els.btnLocalOnly.hidden = !(file && online && ['error', 'expired'].includes(u.status));
  els.btnMediaDelete.hidden = !(online && state.media);
  renderSamples();
}

function renderSamples() {
  const box = $('sample-box');
  box.hidden = state.samples.length === 0;
  $('sample-list').replaceChildren(
    ...state.samples.map((s) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sample-btn';
      btn.disabled = state.sampleBusy;
      btn.setAttribute('aria-pressed', String(!!state.media && state.media.url === s.url));
      btn.innerHTML = `${icon('movie', 18)}<span class="sample-name"></span>${s.size ? `<span class="mono">${fmtBytes(s.size)}</span>` : ''}`;
      btn.querySelector('.sample-name').textContent = sampleLabel(s);
      btn.title = sampleLabel(s);
      btn.addEventListener('click', () => onHostSample(s));
      return btn;
    })
  );
}

async function loadSamples() {
  try {
    const res = await fetch('/api/samples');
    state.samples = (await res.json()).samples ?? [];
  } catch {
    state.samples = [];
  }
  renderSamples();
}

function renderRemote() {
  if (isHost()) return;
  const s = loader.status;
  const meta = state.media;
  let text = t('rmNone');

  if (s.status === 'local') {
    text = t('rmLocal');
    const hostDur = meta?.duration || 0;
    if (hostDur && s.duration && Math.abs(hostDur - s.duration) > 0.5) {
      text += ` — ${t('rmDurationMismatch', { host: hostDur.toFixed(1), mine: s.duration.toFixed(1) })}`;
    }
  } else if (meta?.localOnly) {
    text = t('rmLocalOnly', { name: meta.name });
  } else if (s.status === 'loading') {
    text = t('rmLoading', { pct: Math.round((s.progress || 0) * 100) });
  } else if (s.status === 'ready') {
    text = t('rmReady', { name: meta?.name ?? '' });
  } else if (s.status === 'fallback') {
    text = t('rmFallback', { err: s.error || '' });
  } else if (s.status === 'error') {
    text = t('rmError', { err: s.error || '' });
  }

  els.remoteStatus.textContent = text;
  els.remoteStatus.classList.toggle('ok', s.status === 'ready' || s.status === 'local');
  els.remoteStatus.classList.toggle('warn', s.status === 'fallback' || !!meta?.localOnly);
  setProgress(els.downloadProgress, s.status === 'loading' ? s.progress || 0 : null);
  const needsFallback = s.status === 'fallback' || !!meta?.localOnly;
  els.btnFallback.classList.toggle('attention', s.status !== 'local' && needsFallback);
  $('source-card').classList.toggle('needs-fallback', needsFallback || s.status === 'local');
}

/** Online devices that have a tile must hold the current mediaVersion before a synced start. */
function readiness() {
  const targets = state.peers.filter(
    (p) => p.online && p.id !== sync.clientId && state.layout.assignments[p.id]
  );
  const version = state.media?.mediaVersion;
  const isReady = (p) =>
    !!version && p.media?.mediaVersion === version && ['ready', 'local', 'fallback'].includes(p.media.status);
  const pending = targets.filter((p) => !isReady(p));
  const hostReady = videoPlayer.hasSource() || state.fallback;
  return {
    total: targets.length + 1,
    ready: targets.length - pending.length + (hostReady ? 1 : 0),
    pendingNames: [...(hostReady ? [] : [t('thisDevice')]), ...pending.map((p) => p.label)],
    allReady: hostReady && pending.length === 0,
  };
}

function renderReadiness() {
  if (!isHost()) return;
  if (state.mode !== 'video') {
    els.readySummary.textContent = '';
    els.armedRow.hidden = true;
    $('btn-play').classList.remove('is-armed');
    $('btn-play').dataset.badge = '';
    return;
  }
  const r = readiness();
  els.readySummary.textContent = t('readySummary', { ready: r.ready, total: r.total });
  els.readySummary.style.color = r.allReady ? 'var(--tertiary)' : 'var(--warn)';
  els.armedText.textContent = t('readyWaiting', { names: r.pendingNames.join(', ') });
  els.armedRow.hidden = !state.armedPlay;
  const btnPlay = $('btn-play');
  btnPlay.classList.toggle('is-armed', !!state.armedPlay);
  btnPlay.dataset.badge = r.allReady || state.armedPlay ? '' : `${r.ready}/${r.total}`;
  if (state.armedPlay && r.allReady) startPlay(state.armedPlay.mediaTime);
}

function updateStatus() {
  const online = sync.joined;
  els.stConn.textContent = online
    ? t('connOnline')
    : state.connState === 'reconnecting'
      ? t('connReconnecting')
      : state.connState === 'connecting'
        ? t('connConnecting')
        : t('connOffline');
  els.stConn.className = online ? 'ok' : 'bad';
  els.stOffset.textContent = online
    ? `${state.offsetMs.toFixed(1)} ms (rtt ${state.rttMs.toFixed(0)})`
    : '—';

  if (state.lastDriftMs == null) {
    els.stDrift.textContent = '—';
    els.stDrift.className = '';
  } else {
    const d = state.lastDriftMs;
    els.stDrift.textContent = `${d >= 0 ? '+' : ''}${d.toFixed(0)} ms`;
    els.stDrift.className = Math.abs(d) > 80 ? 'warn' : 'ok';
  }

  if (state.mode !== 'video') {
    els.stMedia.textContent = '—';
  } else if (isHost()) {
    els.stMedia.textContent =
      state.upload.status === 'uploading'
        ? `↑ ${Math.round(state.upload.progress * 100)}%`
        : videoPlayer.hasSource()
          ? t('stHost')
          : t('stIdle');
  } else {
    els.stMedia.textContent = statusChip({ media: loader.status }).text;
  }
  els.stFps.textContent = state.mode === 'canvas' ? String(state.fps || '—') : '—';
}

function updateUrl() {
  const q = new URLSearchParams();
  if (state.linked && state.link) {
    if (isHost()) {
      q.set('create', '1');
      q.set('code', state.link.code);
    } else {
      q.set('join', state.link.code);
    }
  }
  const qs = q.toString();
  history.replaceState(null, '', qs ? `${location.pathname}?${qs}` : location.pathname);
}

function renderDiagrams() {
  renderHeroMeta();
  renderPosition();
  renderForms();
  renderArrange(true);
  renderBadge();
  renderNotice();
}

function renderAll() {
  renderVisibility();
  applyMode();
  renderHome();
  renderLink();
  applyTile();
  renderDiagrams();
  renderUpload();
  renderRemote();
  renderReadiness();
  updateStatus();
  renderChrome();
}

function renderChrome() {
  els.btnToggleUi.setAttribute('aria-label', state.uiHidden ? t('showUi') : t('hideUi'));
  setIcon(els.btnToggleUi.querySelector('i'), state.uiHidden ? 'visibility' : 'visibility_off');
  const fs = !!document.fullscreenElement;
  els.btnFullscreen.hidden = !document.documentElement.requestFullscreen;
  els.btnFullscreen.setAttribute('aria-label', fs ? t('exitFullscreen') : t('fullscreen'));
  setIcon(els.btnFullscreen.querySelector('i'), fs ? 'fullscreen_exit' : 'fullscreen');
  delete $('btn-play').dataset.busy;
  renderTransport();
}

function showIdentify(ms) {
  state.identifyUntil = Date.now() + ms;
  renderNotice();
  setTimeout(renderNotice, ms + 50);
}

// ---------------------------------------------------------------------------
// Room link: create / join / leave
// ---------------------------------------------------------------------------

function joinMessage() {
  const base = {
    deviceId,
    label: `${deviceKind()}-${deviceId.slice(0, 4)}`,
    // Only used if the server has never seen this device in the room (e.g. after a server restart).
    preferTile: state.preferTile ?? state.lastTile,
  };
  if (state.link) {
    return { type: 'join', code: state.link.code, hostToken: state.link.hostToken, ...base };
  }
  return {
    type: 'create-room',
    preferredCode: state.pendingCreate?.preferredCode,
    form: state.layout.form,
    mode: state.mode,
    ...base,
  };
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

function createRoom(preferredCode = null) {
  state.link = null;
  // A generated code that happens to be taken is silently replaced; a code from the URL is reported.
  state.pendingCreate = { preferredCode: preferredCode ?? randomCode(), generated: !preferredCode };
  state.homeError = '';
  renderHome();
  startLinking();
}

function joinRoom(code) {
  state.link = { code };
  state.pendingCreate = null;
  state.homeError = '';
  renderHome();
  startLinking();
}

const LINK_SKELETON_TIMEOUT_MS = 6000;
let linkSkeletonTimer = 0;

/** Connect behind the full-screen skeleton; it lifts on join, on error, or after a timeout. */
function startLinking() {
  $('skeleton').dataset.variant = 'room';
  showSkeleton();
  clearTimeout(linkSkeletonTimer);
  linkSkeletonTimer = setTimeout(hideSkeleton, LINK_SKELETON_TIMEOUT_MS);
  sync.start(joinMessage);
}

function resetToHome(message = '') {
  stopDriftLoop();
  saveLink(null);
  Object.assign(state, {
    link: null,
    linked: false,
    pendingCreate: null,
    role: 'client',
    layout: { form: state.layout.form, assignments: {} },
    peers: [],
    lastTile: null,
    media: null,
    hostFile: null,
    hostSample: null,
    fallback: false,
    upload: { status: 'idle', progress: 0, code: '' },
    armedPlay: null,
    selectedTile: null,
    claimError: '',
    homeError: message,
    lastDriftMs: null,
  });
  loader.reset();
  els.hostFile.value = '';
  closeHowto();
  closePopovers();
  closeDrawer();
  renderAll();
  updateUrl();
  clearTimeout(linkSkeletonTimer);
  hideSkeleton();
}

function leaveRoom() {
  if (isHost()) {
    if (!confirm(t('confirmClose'))) return;
    sync.stop({ type: 'close-room' });
  } else {
    sync.stop({ type: 'leave' });
  }
  resetToHome();
}

/** Closes (host) or leaves (client) the current room, then creates a fresh one as host. */
function startNewRoom() {
  if (isHost()) {
    if (!confirm(t('confirmNewRoom'))) return;
    sync.stop({ type: 'close-room' });
  } else {
    sync.stop({ type: 'leave' });
  }
  resetToHome();
  createRoom();
}

// ---------------------------------------------------------------------------
// Positions & layout
// ---------------------------------------------------------------------------

function claim(tileId) {
  if (!sync.joined || tileId === myTile()) return;
  const occupant = findOccupant(state.layout, tileId, sync.clientId);
  if (occupant) {
    state.claimError = t('claimOccupied', { pos: posName(tileId), who: peerLabel(occupant) });
    renderPosition();
    return;
  }
  state.claimError = '';
  sync.send('claim-tile', { tileId });
}

function onClaimResult(msg) {
  if (msg.ok) {
    state.claimError = '';
  } else if (msg.error === 'occupied') {
    state.claimError = t('claimOccupied', { pos: posName(msg.tileId), who: msg.occupantLabel ?? '?' });
  } else {
    state.claimError = t('claimInvalid');
  }
  renderPosition();
}

/** Re-tiling only moves each device's crop; currentTime and play/pause carry on untouched. */
function commitLayout(next) {
  if (!isHostOnline()) return;
  sync.send('layout', { layout: next });
}

function onLayout(layout) {
  state.layout = layout;
  state.lastTile = myTile();
  if (state.selectedTile && !getTile(layout.form, state.selectedTile)) state.selectedTile = null;
  if (state.lastTile) state.claimError = '';
  applyTile();
  renderDiagrams();
  renderReadiness();
}

// ---------------------------------------------------------------------------
// Media: host upload / client download / fallback
// ---------------------------------------------------------------------------

function reportHostMedia() {
  sync.send('media-status', {
    mediaVersion: state.media?.mediaVersion ?? null,
    status: state.fallback ? 'fallback' : videoPlayer.hasSource() ? 'host' : 'idle',
    progress: 1,
    ...videoPlayer.snapshot(),
  });
}

function pauseBeforeSourceChange() {
  state.armedPlay = null;
  if (hostIsPlaying()) {
    sync.schedule('pause', {
      mediaTime: activePlayer().getMediaTime() + PAUSE_LEAD_MS / 1000,
      leadMs: PAUSE_LEAD_MS,
    });
  }
}

/**
 * Samples are hosted (R2 or the local sample folder), so every device streams them directly with no upload.
 * If this device cannot stream it, it falls back to the Canvas animation; the room still gets the sample.
 */
async function onHostSample(sample) {
  if (state.sampleBusy) return;
  pauseBeforeSourceChange();
  state.hostFile = null;
  state.hostSample = { ...sample, name: sampleLabel(sample) };
  state.sampleBusy = true;
  state.hostFileDuration = 0;
  setFallback(false);
  setMode('video');
  renderSamples();
  state.upload = { status: 'streaming', progress: 0, code: '' };
  renderUpload();
  try {
    try {
      const snap = await videoPlayer.loadStream(sample.url, {
        onProgress: (p) => {
          state.upload.progress = p;
          renderUpload();
        },
      });
      state.hostFileDuration = snap.duration;
    } catch (err) {
      console.warn('sample stream failed on host, falling back to canvas', err);
      setFallback(true);
    }
    await postSample();
    armAutoPlay();
  } catch (err) {
    state.upload = { status: 'error', progress: 0, code: err.code || 'decode' };
  }
  state.sampleBusy = false;
  reportHostMedia();
  renderUpload();
  renderReadiness();
  updateStatus();
}

async function postSample() {
  const s = state.hostSample;
  if (!s || !isHostOnline()) return;
  const res = await fetch(`/api/rooms/${encodeURIComponent(state.link.code)}/media/sample`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Host-Token': state.link.hostToken },
    body: JSON.stringify({ id: s.id, name: s.name, duration: state.hostFileDuration }),
  });
  if (!res.ok) throw Object.assign(new Error('sample'), { code: String(res.status) });
  state.media = (await res.json()).media;
  state.upload = { status: state.fallback ? 'fallback' : 'done', progress: 1, code: '' };
}

function sampleLabel(s) {
  return s.label?.[getLang()] ?? s.label?.en ?? s.id;
}

async function onHostFile(file) {
  pauseBeforeSourceChange();
  state.hostSample = null;
  state.hostFile = file;
  setFallback(false);
  setMode('video');
  try {
    const snap = await videoPlayer.loadSource(file);
    state.hostFileDuration = snap.duration;
  } catch {
    state.upload = { status: 'error', progress: 0, code: 'decode' };
    renderUpload();
    return;
  }
  reportHostMedia();
  startUpload();
}

function armAutoPlay() {
  if (els.autoPlayReady.checked) requestPlay(0);
}

async function startUpload() {
  const file = state.hostFile;
  if (!file || !isHostOnline()) return;

  const limit = sync.limits?.maxUploadBytes;
  if (limit && file.size > limit) {
    requestLocalOnly('too-large');
    state.upload = { status: 'too-large', progress: 0, code: '' };
    renderUpload();
    armAutoPlay();
    return;
  }

  state.upload = { status: 'uploading', progress: 0, code: '' };
  renderUpload();
  try {
    const meta = await uploadMedia({
      code: state.link.code,
      hostToken: state.link.hostToken,
      file,
      duration: state.hostFileDuration,
      onProgress: (p) => {
        state.upload.progress = p;
        renderUpload();
        updateStatus();
      },
    });
    state.media = meta;
    state.upload = { status: 'done', progress: 1, code: '' };
    armAutoPlay();
  } catch (err) {
    if (err.status === 413) {
      requestLocalOnly('too-large');
      state.upload = { status: 'too-large', progress: 0, code: '' };
      armAutoPlay();
    } else {
      state.upload = { status: 'error', progress: 0, code: err.code || String(err.status) };
    }
  }
  reportHostMedia();
  renderUpload();
  renderReadiness();
  updateStatus();
}

function requestLocalOnly(reason) {
  const file = state.hostFile;
  if (!file) return;
  sync.send('media-local-only', {
    name: file.name,
    size: file.size,
    duration: state.hostFileDuration,
    mimeType: file.type,
    reason,
  });
  state.upload = { status: 'local-only', progress: 0, code: '' };
  renderUpload();
}

function onMedia(meta, reason) {
  state.media = meta;
  if (isHost()) {
    if (!meta && reason === 'expired') state.upload = { status: 'expired', progress: 0, code: '' };
    reportHostMedia();
    renderUpload();
    renderReadiness();
    return;
  }

  if (!meta) {
    if (loader.status.status !== 'local') loader.reset();
  } else if (meta.localOnly) {
    // A file the user already picked locally now stands in for this version.
    if (loader.status.status === 'local') loader.update({ mediaVersion: meta.mediaVersion });
  } else if (loader.status.mediaVersion !== meta.mediaVersion || loader.status.status === 'error') {
    loader.loadRemote(meta);
  }
  renderRemote();
  updateStatus();
}

// ---------------------------------------------------------------------------
// Playback scheduling & drift
// ---------------------------------------------------------------------------

function pauseAll() {
  const wasArmed = !!state.armedPlay;
  state.armedPlay = null;
  renderReadiness();
  if (wasArmed && !hostIsPlaying()) return;
  sync.schedule('pause', {
    mediaTime: activePlayer().getMediaTime() + PAUSE_LEAD_MS / 1000,
    leadMs: PAUSE_LEAD_MS,
  });
}

/** One round button: play, or pause while playing (or while waiting to start). */
function renderTransport() {
  // Ads and the footer stay until the picture actually plays.
  document.body.classList.toggle('is-playing', state.linked && hostIsPlaying());
  if (!isHost()) return;
  const btn = $('btn-play');
  const busy = hostIsPlaying() || !!state.armedPlay;
  if (btn.dataset.busy === String(busy)) return;
  btn.dataset.busy = String(busy);
  btn.setAttribute('aria-label', busy ? t('pause') : t('play'));
  setIcon(btn.querySelector('i'), busy ? 'pause' : 'play_arrow');
}

function requestPlay(mediaTime) {
  if (state.mode === 'video' && !readiness().allReady) {
    state.armedPlay = { mediaTime };
    renderReadiness();
    return;
  }
  startPlay(mediaTime);
}

function startPlay(mediaTime) {
  state.armedPlay = null;
  renderReadiness();
  sync.schedule('play', { mediaTime, leadMs: leadMs() });
}

async function runSchedule(msg) {
  const token = {};
  pendingSchedule = token;
  if (videoActive() && !videoPlayer.hasSource()) return;

  const player = activePlayer();
  if (msg.action === 'play' && videoActive()) videoPlayer.prepare(msg.mediaTime);

  await waitUntilHostTime(sync, msg.executeAt);
  if (pendingSchedule !== token) return;
  const lateSec = Math.max(0, (sync.hostNow() - msg.executeAt) / 1000);

  try {
    if (msg.action === 'play') await player.playAt((msg.mediaTime ?? 0) + lateSec);
    else if (msg.action === 'pause') player.pause(msg.mediaTime);
    else if (msg.action === 'seek') player.seek(msg.mediaTime ?? 0);
  } catch (err) {
    onPlayError(err);
  }
}

/** Only an autoplay-policy rejection needs a user tap; AbortError just means a later pause/seek won. */
function onPlayError(err) {
  if (err?.name !== 'NotAllowedError') return;
  state.blocked = true;
  renderNotice();
}

function pastEnd(mediaTime) {
  const d = els.video.duration;
  return videoActive() && Number.isFinite(d) && mediaTime >= d - 0.3;
}

function startDriftLoop() {
  stopDriftLoop();
  driftTimer = setInterval(() => {
    if (!isHostOnline()) return;
    if (videoActive() && !videoPlayer.hasSource()) return;
    sync.send('sync-state', {
      mode: state.mode,
      playing: hostIsPlaying(),
      mediaTime: activePlayer().getMediaTime(),
      hostTime: sync.hostNow(),
    });
  }, DRIFT_BROADCAST_MS);
}

function stopDriftLoop() {
  if (driftTimer) clearInterval(driftTimer);
  driftTimer = null;
}

function onSyncState(msg) {
  if (isHost()) return;
  if (msg.mode && msg.mode !== state.mode) {
    state.mode = msg.mode;
    applyMode();
  }
  if (videoActive() && !videoPlayer.hasSource()) return;
  if (state.blocked || typeof msg.mediaTime !== 'number') return;

  const player = activePlayer();
  const expected = msg.playing
    ? msg.mediaTime + Math.max(0, (sync.hostNow() - msg.hostTime) / 1000)
    : msg.mediaTime;
  const localPlaying = videoActive() ? !els.video.paused : canvasPlayer.playing;

  if (msg.playing) {
    if (!localPlaying) {
      if (!pastEnd(expected)) Promise.resolve(player.playAt(expected)).catch(onPlayError);
      return;
    }
    state.lastDriftMs = player.correctDrift(expected) * 1000;
  } else {
    const drift = player.getMediaTime() - expected;
    if (localPlaying || Math.abs(drift) > 0.05) player.pause(expected);
    state.lastDriftMs = drift * 1000;
  }
  updateStatus();
}

// ---------------------------------------------------------------------------
// Sync wiring
// ---------------------------------------------------------------------------

function wireSync() {
  sync.on('status', ({ state: s }) => {
    state.connState = s;
    if (s !== 'online') stopDriftLoop();
    renderLink();
    updateStatus();
    renderUpload();
  });

  sync.on('joined', (msg) => {
    joinRetries = 0;
    state.connState = 'online';
    state.linked = true;
    state.pendingCreate = null;
    state.preferTile = null;
    state.role = msg.role;
    state.peers = msg.peers;
    state.link = {
      code: msg.code,
      hostToken: msg.hostToken ?? (state.link?.code === msg.code ? state.link.hostToken : undefined),
    };
    saveLink(state.link);
    if (msg.clientId !== deviceId) {
      deviceId = msg.clientId;
      sessionStorage.setItem(DEVICE_KEY, deviceId);
    }
    if (msg.config?.mode) state.mode = msg.config.mode;
    state.layout = msg.layout;
    state.lastTile = myTile();

    if (isHost()) {
      state.media = msg.media;
      const m = msg.media;
      const file = state.hostFile;
      const alreadyServed = m && !m.localOnly && file && m.name === file.name && m.size === file.size;
      const sample = state.hostSample;
      if (sample && !(m && m.url === sample.url)) postSample().then(() => renderUpload()).catch(() => {});
      else if (file && !alreadyServed) startUpload();
      else if (alreadyServed) state.upload = { status: 'done', progress: 1, code: '' };
      reportHostMedia();
      startDriftLoop();
    } else {
      onMedia(msg.media);
      if (loader.status.mediaVersion) sync.send('media-status', loader.status);
    }
    renderAll();
    updateUrl();
    clearTimeout(linkSkeletonTimer);
    requestAnimationFrame(hideSkeleton);
  });

  sync.on('join-error', (msg) => {
    // Server restarted: the host re-creates the same code, linked clients keep retrying until it exists.
    if (msg.error === 'room-not-found' && state.link?.hostToken) {
      state.pendingCreate = { preferredCode: state.link.code };
      state.link = null;
      const m = joinMessage();
      sync.send(m.type, m);
      return;
    }
    if (msg.error === 'room-not-found' && state.linked && joinRetries < JOIN_RETRY_LIMIT) {
      joinRetries++;
      setTimeout(() => {
        if (!sync.connected || sync.joined) return;
        const m = joinMessage();
        sync.send(m.type, m);
      }, 3000);
      return;
    }
    if (msg.error === 'code-taken' && state.pendingCreate?.generated && joinRetries < JOIN_RETRY_LIMIT) {
      joinRetries++;
      state.pendingCreate = { preferredCode: randomCode(), generated: true };
      sync.start(joinMessage);
      return;
    }
    const code = formatCode(msg.code ?? '');
    sync.stop();
    resetToHome(msg.error === 'code-taken' ? t('errCodeTaken', { code }) : t('errRoomNotFound', { code }));
  });

  sync.on('removed', () => {
    sync.stop();
    resetToHome(t('msgRemoved'));
  });

  sync.on('room-closed', () => {
    sync.stop();
    resetToHome(t('msgClosed'));
  });

  sync.on('peers', ({ peers }) => {
    state.peers = peers;
    renderLink();
    renderArrange();
    renderReadiness();
  });

  sync.on('layout', ({ layout }) => onLayout(layout));
  sync.on('claim-result', onClaimResult);

  sync.on('role-changed', ({ role }) => {
    state.role = role;
    stopDriftLoop();
    if (state.link) state.link = { code: state.link.code };
    saveLink(state.link);
    renderAll();
    updateUrl();
    onMedia(state.media);
  });

  sync.on('clock', ({ offsetMs, rttMs }) => {
    state.offsetMs = offsetMs;
    state.rttMs = rttMs;
    updateStatus();
  });

  sync.on('schedule', (msg) => runSchedule(msg));
  sync.on('sync-state', (msg) => onSyncState(msg));
  sync.on('media', (msg) => onMedia(msg.media, msg.reason));
  sync.on('identify', (msg) => showIdentify(msg.durationMs || 3000));

  sync.on('config', ({ config }) => {
    if (isHost() || !config?.mode || config.mode === state.mode) return;
    state.mode = config.mode;
    applyMode();
    updateStatus();
  });
}

// ---------------------------------------------------------------------------
// UI bindings
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Popovers above the dock, and the settings drawer
// ---------------------------------------------------------------------------

function closePopovers(except = null) {
  document.querySelectorAll('[data-pop]').forEach((btn) => {
    if (btn.dataset.pop === except) return;
    btn.setAttribute('aria-expanded', 'false');
    $(btn.dataset.pop).hidden = true;
  });
}

function togglePopover(id) {
  const pop = $(id);
  const open = pop.hidden;
  closePopovers(id);
  pop.hidden = !open;
  document.querySelector(`[data-pop="${id}"]`)?.setAttribute('aria-expanded', String(open));
  if (open && id === 'form-pop') {
    delete els.formPresets.dataset.key;
    renderForms();
  }
}

function openDrawer() {
  closePopovers();
  document.body.classList.add('drawer-open');
  els.panel.setAttribute('aria-hidden', 'false');
  $('btn-settings').setAttribute('aria-expanded', 'true');
  renderArrange(true);
}

function closeDrawer() {
  document.body.classList.remove('drawer-open');
  els.panel.setAttribute('aria-hidden', 'true');
  $('btn-settings').setAttribute('aria-expanded', 'false');
}

function bindOverlays() {
  document.querySelectorAll('[data-pop]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePopover(btn.dataset.pop);
    });
  });
  $('btn-settings').addEventListener('click', openDrawer);
  $('drawer-scrim').addEventListener('click', closeDrawer);
  $('room-chip').addEventListener('click', (e) => {
    e.stopPropagation();
    if (isHost()) togglePopover('share-pop');
    else openDrawer();
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.popover, [data-pop], #room-chip')) return;
    closePopovers();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    closeHowto();
    closePopovers();
    closeDrawer();
  });

  // Inside a room, links to the guide open it as an overlay instead of leaving the room.
  document.addEventListener('click', (e) => {
    const link = e.target.closest?.('a[href="/howto"]');
    if (!link || !state.linked) return;
    e.preventDefault();
    openHowto();
  });
  $('howto-close').addEventListener('click', closeHowto);

  // The whole window accepts a dropped video on the host.
  window.addEventListener('dragover', (e) => {
    if (!isHost() || !state.linked) return;
    e.preventDefault();
    els.dropzone.classList.add('dragover');
  });
  window.addEventListener('dragleave', (e) => {
    if (e.relatedTarget == null) els.dropzone.classList.remove('dragover');
  });
  window.addEventListener('drop', (e) => {
    if (!isHost() || !state.linked) return;
    e.preventDefault();
    els.dropzone.classList.remove('dragover');
    const file = [...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('video/'));
    if (file) onHostFile(file);
  });
}

function openHowto() {
  closePopovers();
  closeDrawer();
  $('howto-frame').src = `/howto?embed=1&lang=${getLang()}`;
  $('howto-sheet').hidden = false;
  $('howto-close').focus({ preventScroll: true });
}

function closeHowto() {
  const sheet = $('howto-sheet');
  if (sheet.hidden) return;
  sheet.hidden = true;
  $('howto-frame').src = 'about:blank';
  $('btn-help').focus({ preventScroll: true });
}

/** Expressive sliders draw their active track from --p. */
function paintSliders() {
  for (const el of [els.scale, els.offsetX, els.offsetY]) {
    const p = ((Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100;
    el.style.setProperty('--p', `${p}%`);
  }
}

function bindUi() {
  els.scale.value = String(state.scale);
  els.offsetX.value = String(state.offsetX);
  els.offsetY.value = String(state.offsetY);
  paintSliders();
  els.scaleVal.textContent = state.scale.toFixed(2);
  els.oxVal.textContent = String(state.offsetX);
  els.oyVal.textContent = String(state.offsetY);
  els.video.muted = true;

  els.btnCreate.addEventListener('click', () => createRoom());
  const submitJoin = () => {
    const code = normalizeCode(els.joinCode.value);
    if (!code) {
      state.homeError = t('errInvalidCode');
      renderHome();
      return;
    }
    joinRoom(code);
  };
  els.btnJoin.addEventListener('click', submitJoin);
  els.joinCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitJoin();
  });

  els.btnCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(els.shareUrl.value);
    } catch {
      els.shareUrl.select();
      document.execCommand('copy');
      window.getSelection()?.removeAllRanges();
      els.shareUrl.blur();
    }
    snackbar(t('copied'), icon('check', 20));
  });
  els.btnShare.addEventListener('click', () => {
    navigator.share?.({ title: 'TiledScreen Sync', url: els.shareUrl.value }).catch(() => {});
  });
  els.btnLeave.addEventListener('click', leaveRoom);
  $('btn-new-room').addEventListener('click', startNewRoom);

  els.btnWait.addEventListener('click', () => sync.send('claim-tile', { tileId: null }));
  $('btn-auto-assign').addEventListener('click', () => {
    const online = orderedPeers().filter((p) => p.online).map((p) => p.id);
    commitLayout(autoFill(state.layout, online));
  });
  $('btn-clear-assign').addEventListener('click', () => commitLayout(clearAll(state.layout, allIds())));

  document.querySelectorAll('#source-mode button').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!isHost()) return;
      setMode(btn.dataset.mode);
    });
  });

  els.hostFile.addEventListener('change', () => {
    const file = els.hostFile.files?.[0];
    if (file) onHostFile(file);
    els.hostFile.value = '';
  });
  els.btnUploadRetry.addEventListener('click', () => startUpload());
  els.btnLocalOnly.addEventListener('click', () => {
    requestLocalOnly('host-request');
    armAutoPlay();
  });
  els.btnMediaDelete.addEventListener('click', async () => {
    await fetch(`/api/rooms/${encodeURIComponent(state.link.code)}/media`, {
      method: 'DELETE',
      headers: { 'X-Host-Token': state.link.hostToken },
    }).catch(() => {});
    state.upload = { status: 'idle', progress: 0, code: '' };
    renderUpload();
  });

  els.btnFallback.addEventListener('click', () => els.fallbackFile.click());

  els.dropzone.addEventListener('click', () => els.hostFile.click());
  els.fallbackFile.addEventListener('change', async () => {
    const file = els.fallbackFile.files?.[0];
    if (!file) return;
    await loader.loadLocal(file, state.media?.mediaVersion ?? 'local').catch(() => {});
  });

  $('btn-play').addEventListener('click', () => {
    if (hostIsPlaying() || state.armedPlay) pauseAll();
    else requestPlay(activePlayer().getMediaTime());
    renderTransport();
  });
  for (const ev of ['play', 'pause', 'ended']) els.video.addEventListener(ev, renderTransport);
  setInterval(renderTransport, 400);
  $('btn-restart').addEventListener('click', () => requestPlay(0));
  $('btn-force-play').addEventListener('click', () => startPlay(state.armedPlay?.mediaTime ?? 0));
  $('btn-cancel-play').addEventListener('click', () => {
    state.armedPlay = null;
    renderReadiness();
  });
  $('btn-seek').addEventListener('click', () => {
    sync.schedule('seek', { mediaTime: Number(els.seekTime.value) || 0, leadMs: 300 });
  });

  const onAdjust = () => {
    state.scale = Number(els.scale.value);
    state.offsetX = Number(els.offsetX.value);
    state.offsetY = Number(els.offsetY.value);
    els.scaleVal.textContent = state.scale.toFixed(2);
    els.oxVal.textContent = String(state.offsetX);
    els.oyVal.textContent = String(state.offsetY);
    paintSliders();
    applyTile();
  };
  els.scale.addEventListener('input', onAdjust);
  els.offsetX.addEventListener('input', onAdjust);
  els.offsetY.addEventListener('input', onAdjust);
  $('btn-reset-adjust').addEventListener('click', () => {
    els.scale.value = '1';
    els.offsetX.value = '0';
    els.offsetY.value = '0';
    onAdjust();
  });

  els.mute.addEventListener('change', () => {
    els.video.muted = els.mute.checked;
  });

  els.notice.addEventListener('click', () => {
    if (!state.blocked) return;
    state.blocked = false;
    renderNotice();
    els.video
      .play()
      .then(() => {
        videoPlayer.playing = true;
      })
      .catch(onPlayError);
  });

  initSiteChrome({
    onLangChange: (lang) => {
      state.lang = lang;
      renderAll();
    },
    shareUrl: () => `${shareOrigin}/`,
  });

  const toggleUi = () => {
    state.uiHidden = !state.uiHidden;
    document.body.classList.toggle('ui-hidden', state.uiHidden);
    if (state.uiHidden) {
      closePopovers();
      closeDrawer();
    }
    renderChrome();
    renderNotice();
  };
  els.btnToggleUi.addEventListener('click', toggleUi);

  els.btnFullscreen.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });
  // Entering fullscreen means "just show the picture": hide every overlay; leaving restores them.
  document.addEventListener('fullscreenchange', () => {
    const fs = !!document.fullscreenElement;
    document.body.classList.toggle('is-fullscreen', fs);
    if (state.linked && state.uiHidden !== fs) toggleUi();
    renderChrome();
    setTimeout(renderDiagrams, 200);
  });

  els.sheetHandle.addEventListener('click', closeDrawer);

  let lastTap = 0;
  $('stage').addEventListener('pointerdown', (e) => {
    if (e.target.closest('.notice[data-variant="action"]')) return;
    const now = Date.now();
    if (now - lastTap < 320) toggleUi();
    lastTap = now;
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    videoPlayer.applyTransform();
    canvasPlayer.resize();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderDiagrams, 150);
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

hydrateIcons();
setLang(state.lang);
installRipples();
installTooltips();
bindUi();
bindOverlays();
wireSync();
renderAll();
canvasPlayer.resize();
canvasPlayer.startPreview();

const createParam = params.get('create');
const joinParam = params.get('join');
if (createParam) {
  const preferred = normalizeCode(params.get('code'));
  if (state.link?.hostToken && (!preferred || state.link.code === preferred)) startLinking();
  else createRoom(preferred);
} else if (joinParam) {
  const code = normalizeCode(joinParam);
  els.joinCode.value = formatCode(code ?? joinParam);
  if (!code) {
    state.homeError = t('errInvalidCode');
    renderHome();
    hideSkeleton();
  } else {
    if (state.link?.code !== code) state.link = { code };
    startLinking();
  }
} else if (state.link) {
  startLinking();
} else {
  const fontsReady = document.fonts?.ready ?? Promise.resolve();
  Promise.race([fontsReady, new Promise((r) => setTimeout(r, 1500))]).then(() => requestAnimationFrame(hideSkeleton));
}
loadSamples();
setTimeout(showOnboardingOnce, 900);
