import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { networkInterfaces, tmpdir } from 'os';
import { fileURLToPath } from 'url';
import { dirname, join, extname } from 'path';
import { readdir, stat, readFile } from 'fs/promises';
import { randomBytes } from 'crypto';
import { MediaStore, HttpError, videoTypeForExt } from './media-store.js';
import {
  DEFAULT_FORM,
  isValidForm,
  sanitizeLayout,
  assignNew,
  claimTile,
  removeDevice as removeFromLayout,
} from '../public/js/layout.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3080;
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB) || 512;
const MEDIA_TTL_MIN = Number(process.env.MEDIA_TTL_MIN) || 30;
const ROOM_GRACE_SEC = Number(process.env.ROOM_GRACE_SEC) || 600;
const DEVICE_GRACE_SEC = Number(process.env.DEVICE_GRACE_SEC) || 300;
const MEDIA_DIR = process.env.MEDIA_DIR || join(tmpdir(), 'tiledscreen-sync');
const SAMPLE_DIR = process.env.SAMPLE_DIR || join(__dirname, '../sample');
const SAMPLES_CONFIG = process.env.SAMPLES_CONFIG || join(__dirname, '../config/samples.json');
const DEFAULT_SAMPLE_BASE_URL = 'https://tiledscreensync.harunakajima.com/media/samples';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEVICE_RE = /^[a-z0-9-]{4,40}$/i;

/**
 * A device stays linked to its room across disconnects (sleep, reload, Wi-Fi blips)
 * for DEVICE_GRACE_SEC, keeping its tile. Only an explicit leave/remove unlinks it.
 *
 * @typedef {{ id: string, role: 'host'|'client', label: string, online: boolean,
 *   ws: import('ws').WebSocket|null, media: object|null, offlineTimer: NodeJS.Timeout|null }} Device
 * @typedef {{ code: string, hostToken: string, devices: Map<string, Device>,
 *   layout: {form:string, assignments:Record<string,string|null>}, config: object,
 *   localOnlyMedia: object|null, destroyTimer: NodeJS.Timeout|null }} Room
 */
/** @type {Map<string, Room>} */
const rooms = new Map();

const media = new MediaStore({
  rootDir: MEDIA_DIR,
  maxBytes: MAX_UPLOAD_MB * 1024 * 1024,
  ttlMs: MEDIA_TTL_MIN * 60 * 1000,
  isRoomActive: (code) => onlineCount(rooms.get(code)) > 0,
  onExpire: (code) => {
    const room = rooms.get(code);
    if (room) broadcast(room, 'media', { media: null, reason: 'expired' });
  },
});

function normalizeCode(raw) {
  const c = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{4,8}$/.test(c) ? c : null;
}

function newCode() {
  for (;;) {
    let code = '';
    for (const b of randomBytes(6)) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    if (!rooms.has(code)) return code;
  }
}

function onlineCount(room) {
  if (!room) return 0;
  let n = 0;
  for (const d of room.devices.values()) if (d.online) n++;
  return n;
}

function currentMedia(room) {
  return media.publicMeta(room.code) ?? room.localOnlyMedia;
}

function send(ws, type, payload = {}) {
  if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type, ...payload }));
}

function broadcast(room, type, payload = {}, exceptId = null) {
  for (const d of room.devices.values()) {
    if (d.online && d.id !== exceptId) send(d.ws, type, payload);
  }
}

function peersSnapshot(room) {
  return [...room.devices.values()].map((d) => ({
    id: d.id,
    role: d.role,
    label: d.label,
    online: d.online,
    media: d.media,
  }));
}

function publishRoster(room) {
  broadcast(room, 'peers', { peers: peersSnapshot(room) });
  broadcast(room, 'layout', { layout: room.layout });
}

function createRoom(preferredCode, form, mode) {
  const code = preferredCode && !rooms.has(preferredCode) ? preferredCode : newCode();
  const room = {
    code,
    hostToken: randomBytes(16).toString('hex'),
    devices: new Map(),
    layout: { form: isValidForm(form) ? form : DEFAULT_FORM, assignments: {} },
    config: { mode: mode === 'canvas' ? 'canvas' : 'video' },
    localOnlyMedia: null,
    destroyTimer: null,
  };
  rooms.set(code, room);
  return room;
}

async function destroyRoom(room) {
  for (const d of room.devices.values()) {
    clearTimeout(d.offlineTimer);
    d.ws = null;
    d.online = false;
  }
  clearTimeout(room.destroyTimer);
  rooms.delete(room.code);
  await media.remove(room.code);
}

function scheduleDestroyIfIdle(room) {
  if (onlineCount(room) > 0 || room.destroyTimer) return;
  room.destroyTimer = setTimeout(() => {
    room.destroyTimer = null;
    if (onlineCount(room) === 0) destroyRoom(room);
  }, ROOM_GRACE_SEC * 1000);
}

function unlinkDevice(room, id) {
  const d = room.devices.get(id);
  if (!d) return;
  clearTimeout(d.offlineTimer);
  room.devices.delete(id);
  room.layout = removeFromLayout(room.layout, id);
  publishRoster(room);
  scheduleDestroyIfIdle(room);
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const n of list ?? []) {
      if (n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.')) out.push(n.address);
    }
  }
  // Home Wi-Fi ranges first; 172.x is often a virtual adapter (WSL, Docker, Hyper-V).
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}

// ---------------------------------------------------------------------------
// HTTP: static files + temporary media API
// ---------------------------------------------------------------------------

const app = express();
app.use(express.static(join(__dirname, '../public'), { extensions: ['html'] }));
app.use('/samples', express.static(SAMPLE_DIR, { maxAge: '1h', index: false }));

/**
 * Hosted samples (e.g. R2 objects) from SAMPLES_CONFIG. SAMPLE_BASE_URL overrides the file's baseUrl.
 * Re-read on every call so edits apply without a restart.
 */
async function remoteSamples() {
  let config = {};
  try {
    config = JSON.parse(await readFile(SAMPLES_CONFIG, 'utf8'));
  } catch {
    /* missing or invalid config: no hosted samples */
  }
  const base = String(process.env.SAMPLE_BASE_URL || config.baseUrl || DEFAULT_SAMPLE_BASE_URL).replace(/\/+$/, '');
  return (Array.isArray(config.samples) ? config.samples : [])
    .filter((s) => s?.id && s?.file)
    .map((s) => ({
      id: String(s.id),
      url: `${base}/${String(s.file).split('/').map(encodeURIComponent).join('/')}`,
      mimeType: videoTypeForExt(extname(s.file)) ?? 'video/mp4',
      label: s.label && typeof s.label === 'object' ? s.label : { en: String(s.file) },
      size: Number(s.size) || 0,
    }));
}

/** Videos in SAMPLE_DIR, labelled with their file names. */
async function localSamples() {
  const names = await readdir(SAMPLE_DIR).catch(() => []);
  const out = [];
  for (const name of names.sort()) {
    const mimeType = videoTypeForExt(extname(name));
    if (!mimeType) continue;
    const info = await stat(join(SAMPLE_DIR, name)).catch(() => null);
    if (info?.isFile()) {
      out.push({ id: `local:${name}`, url: `/samples/${encodeURIComponent(name)}`, mimeType, label: { en: name }, size: info.size });
    }
  }
  return out;
}

async function listSamples() {
  return [...(await remoteSamples()), ...(await localSamples())];
}

app.get('/api/samples', async (_req, res) => {
  res.json({ samples: await listSamples() });
});

app.get('/api/config', (_req, res) => {
  res.json({
    maxUploadBytes: media.maxBytes,
    ttlSec: media.ttlMs / 1000,
    // Invite links opened on other phones need an address they can reach, not "localhost".
    lanOrigins: lanAddresses().map((ip) => `http://${ip}:${PORT}`),
  });
});

function roomFromParam(req) {
  const code = normalizeCode(req.params.room);
  return (code && rooms.get(code)) || null;
}

function requireHost(req, res) {
  const room = roomFromParam(req);
  if (!room) {
    res.status(404).json({ error: 'room-not-found' });
    return null;
  }
  if (req.get('x-host-token') !== room.hostToken) {
    res.status(403).json({ error: 'host-only' });
    return null;
  }
  return room;
}

app.get('/api/rooms/:room', (req, res) => {
  const room = roomFromParam(req);
  if (!room) return res.status(404).json({ error: 'room-not-found' });
  res.json({ code: room.code, form: room.layout.form, devices: onlineCount(room) });
});

app.get('/api/rooms/:room/media', (req, res) => {
  const room = roomFromParam(req);
  const meta = room ? currentMedia(room) : null;
  if (!meta) return res.status(404).json({ error: 'no-media' });
  res.json({ media: meta });
});

app.post('/api/rooms/:room/media', async (req, res) => {
  const room = requireHost(req, res);
  if (!room) return;
  try {
    const meta = await media.save(room.code, req, {
      name: req.query.name,
      mimeType: req.get('content-type'),
      duration: Number(req.query.duration),
    });
    room.localOnlyMedia = null;
    broadcast(room, 'media', { media: meta });
    res.status(201).json({ media: meta });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    const code = err instanceof HttpError ? err.code : 'upload-failed';
    if (!res.headersSent) {
      res.set('Connection', 'close');
      res.status(status).json({ error: code, maxUploadBytes: media.maxBytes });
    }
  }
});

app.post('/api/rooms/:room/media/sample', express.json(), async (req, res) => {
  const room = requireHost(req, res);
  if (!room) return;
  const sample = (await listSamples()).find((s) => s.id === req.body?.id);
  if (!sample) return res.status(404).json({ error: 'sample-not-found' });
  const meta = await media.useExternal(room.code, {
    url: sample.url,
    name: String(req.body?.name || sample.label.en || sample.id),
    mimeType: sample.mimeType,
    size: sample.size,
    duration: Number(req.body?.duration),
  });
  room.localOnlyMedia = null;
  broadcast(room, 'media', { media: meta });
  res.status(201).json({ media: meta });
});

app.delete('/api/rooms/:room/media', async (req, res) => {
  const room = requireHost(req, res);
  if (!room) return;
  await media.remove(room.code);
  room.localOnlyMedia = null;
  broadcast(room, 'media', { media: null, reason: 'deleted' });
  res.status(204).end();
});

app.get('/media/:room/:file', (req, res) => {
  const code = normalizeCode(req.params.room);
  const entry = code && media.lookup(code, req.params.file);
  if (!entry) return res.status(404).json({ error: 'expired-or-missing' });
  res.type(entry.mimeType);
  res.set('Cache-Control', 'private, max-age=300');
  res.sendFile(entry.path);
});

// ---------------------------------------------------------------------------
// WebSocket: invite-code rooms, linked devices, layout, clock sync, playback relay
// ---------------------------------------------------------------------------

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  /** @type {Room|null} */
  let room = null;
  /** @type {Device|null} */
  let device = null;

  send(ws, 'welcome', { serverTime: Date.now() });

  function attach(r, msg, role) {
    let id = DEVICE_RE.test(String(msg.deviceId)) ? String(msg.deviceId) : randomBytes(4).toString('hex');
    const existing = r.devices.get(id);
    // Duplicated browser tabs share sessionStorage, so an online device id may arrive twice.
    if (existing && existing.online && existing.ws !== ws) {
      id = `${id.slice(0, 30)}-${randomBytes(2).toString('hex')}`;
    }

    if (device && (room !== r || device.id !== id)) detach();

    let d = r.devices.get(id);
    if (!d) {
      d = { id, role, label: '', online: false, ws: null, media: null, offlineTimer: null };
      r.devices.set(id, d);
      r.layout = assignNew(r.layout, id, msg.preferTile);
    }
    d.role = role;
    d.label = String(msg.label || id).slice(0, 32);
    d.online = true;
    d.ws = ws;
    clearTimeout(d.offlineTimer);
    d.offlineTimer = null;
    clearTimeout(r.destroyTimer);
    r.destroyTimer = null;

    if (role === 'host') {
      for (const other of r.devices.values()) {
        if (other.id !== id && other.role === 'host') {
          other.role = 'client';
          send(other.ws, 'role-changed', { role: 'client', reason: 'new-host' });
        }
      }
    }

    room = r;
    device = d;
    send(ws, 'joined', {
      clientId: id,
      code: r.code,
      role,
      hostToken: role === 'host' ? r.hostToken : undefined,
      peers: peersSnapshot(r),
      layout: r.layout,
      config: r.config,
      media: currentMedia(r),
      limits: { maxUploadBytes: media.maxBytes, ttlSec: media.ttlMs / 1000 },
    });
    publishRoster(r);
  }

  /** Socket gone but the device stays linked (keeps its tile) for DEVICE_GRACE_SEC. */
  function detach() {
    if (!room || !device || device.ws !== ws) return;
    const r = room;
    const d = device;
    d.online = false;
    d.ws = null;
    d.offlineTimer = setTimeout(() => unlinkDevice(r, d.id), DEVICE_GRACE_SEC * 1000);
    room = null;
    device = null;
    publishRoster(r);
    scheduleDestroyIfIdle(r);
  }

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      send(ws, 'pong', { clientSend: msg.clientSend, serverTime: Date.now() });
      return;
    }

    if (msg.type === 'create-room') {
      const preferred = normalizeCode(msg.preferredCode);
      if (preferred && rooms.has(preferred)) {
        send(ws, 'join-error', { error: 'code-taken', code: preferred });
        return;
      }
      attach(createRoom(preferred, msg.form, msg.mode), msg, 'host');
      return;
    }

    if (msg.type === 'join') {
      const code = normalizeCode(msg.code);
      const r = code && rooms.get(code);
      if (!r) {
        send(ws, 'join-error', { error: 'room-not-found', code });
        return;
      }
      attach(r, msg, msg.hostToken && msg.hostToken === r.hostToken ? 'host' : 'client');
      return;
    }

    if (!room || !device || device.ws !== ws) return;
    const isHost = device.role === 'host';

    switch (msg.type) {
      case 'leave': {
        const r = room;
        const id = device.id;
        room = null;
        device = null;
        unlinkDevice(r, id);
        break;
      }

      case 'close-room':
        if (!isHost) return;
        broadcast(room, 'room-closed', {}, device.id);
        device.ws = null;
        destroyRoom(room);
        room = null;
        device = null;
        break;

      case 'remove-device': {
        if (!isHost) return;
        const target = room.devices.get(String(msg.target));
        if (!target || target.id === device.id) return;
        send(target.ws, 'removed', {});
        target.ws = null;
        target.online = false;
        unlinkDevice(room, target.id);
        break;
      }

      case 'claim-tile': {
        const result = claimTile(room.layout, device.id, msg.tileId ?? null);
        if (!result.ok) {
          send(ws, 'claim-result', {
            ok: false,
            error: result.error,
            tileId: msg.tileId,
            occupantLabel: result.occupant ? room.devices.get(result.occupant)?.label : undefined,
          });
          return;
        }
        room.layout = result.layout;
        send(ws, 'claim-result', { ok: true, tileId: msg.tileId ?? null });
        broadcast(room, 'layout', { layout: room.layout });
        break;
      }

      case 'layout':
        if (!isHost) return;
        room.layout = sanitizeLayout(msg.layout, [...room.devices.keys()]);
        broadcast(room, 'layout', { layout: room.layout });
        break;

      case 'media-status':
        device.media = {
          mediaVersion: msg.mediaVersion ?? null,
          status: String(msg.status || 'idle'),
          progress: Number(msg.progress) || 0,
          readyState: Number(msg.readyState) || 0,
          bufferedEnd: Number(msg.bufferedEnd) || 0,
          duration: Number(msg.duration) || 0,
          error: msg.error ? String(msg.error).slice(0, 120) : null,
        };
        broadcast(room, 'peers', { peers: peersSnapshot(room) });
        break;

      case 'config':
        if (!isHost) return;
        room.config = { ...room.config, ...msg.config };
        broadcast(room, 'config', { config: room.config }, device.id);
        break;

      case 'media-local-only':
        if (!isHost) return;
        media.remove(room.code).catch(() => {});
        room.localOnlyMedia = {
          mediaVersion: `local-${Date.now().toString(36)}`,
          url: null,
          localOnly: true,
          name: String(msg.name || '').slice(0, 200),
          size: Number(msg.size) || 0,
          duration: Number(msg.duration) || 0,
          mimeType: String(msg.mimeType || ''),
          reason: String(msg.reason || ''),
        };
        broadcast(room, 'media', { media: room.localOnlyMedia });
        break;

      case 'identify': {
        if (!isHost) return;
        const target = room.devices.get(String(msg.target));
        if (target) send(target.ws, 'identify', { durationMs: 3000 });
        break;
      }

      case 'schedule':
      case 'sync-state':
        if (!isHost) return;
        broadcast(room, msg.type, { ...msg, from: device.id }, device.id);
        break;

      default:
        break;
    }
  });

  ws.on('close', detach);
  ws.on('error', detach);
});

await media.init();

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('  TiledScreen Sync');
  console.log(`  Local:   http://localhost:${PORT}`);
  for (const ip of lanAddresses()) console.log(`  Network: http://${ip}:${PORT}`);
  console.log(`  Media:   ${MEDIA_DIR}  (max ${MAX_UPLOAD_MB} MB, TTL ${MEDIA_TTL_MIN} min idle)`);
  remoteSamples().then((list) => {
    if (list.length) console.log(`  Samples: ${list.map((s) => s.url).join(', ')}`);
  });
  console.log('');
});
