import { DurableObject } from 'cloudflare:workers';
import {
  DEFAULT_FORM,
  isValidForm,
  sanitizeLayout,
  assignNew,
  claimTile,
  removeDevice as removeFromLayout,
} from '../public/js/layout.js';
import { listSamples, resolveVideoType, maxUploadBytes, json } from './shared.js';

const DEVICE_GRACE_MS = 300_000;
const ROOM_GRACE_MS = 600_000;
const DEVICE_RE = /^[a-z0-9-]{4,40}$/i;

/**
 * One invite-code room: the Cloudflare counterpart of the rooms in server/index.js.
 *
 * Persisted (survives hibernation and restarts): code, host token, layout, config, media,
 * and linked devices with when they went offline. Who is online is read from the open
 * WebSockets, each tagged with its device id via serializeAttachment.
 *
 * @typedef {{ id: string, role: 'host'|'client', label: string, offlineAt: number|null }} Device
 * @typedef {{ code: string, hostToken: string, devices: Record<string, Device>,
 *   layout: {form:string, assignments:Record<string,string|null>}, config: object,
 *   media: object|null, localOnlyMedia: object|null, idleSince: number|null }} RoomState
 */
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.env = env;
    /** @type {RoomState|null} */
    this.room = null;
    /** Latest media-status per device; ephemeral, re-sent by devices after reconnecting. */
    this.deviceMedia = new Map();
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get('room')) ?? null;
    });
  }

  // -------------------------------------------------------------------------
  // HTTP (forwarded by the Worker with the room code in X-Room-Code)
  // -------------------------------------------------------------------------

  async fetch(request) {
    const url = new URL(request.url);
    const code = request.headers.get('X-Room-Code');

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'expected-websocket' }, 426);
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ code, deviceId: null });
      this.send(server, 'welcome', { serverTime: Date.now() });
      return new Response(null, { status: 101, webSocket: client });
    }

    const room = this.room;
    if (url.pathname === '/info' && request.method === 'GET') {
      if (!room) return json({ error: 'room-not-found' }, 404);
      return json({ code: room.code, form: room.layout.form, devices: this.onlineIds().size });
    }

    if (url.pathname === '/media' && request.method === 'GET') {
      const meta = room ? this.currentMedia() : null;
      return meta ? json({ media: meta }) : json({ error: 'no-media' }, 404);
    }

    if (!room) return json({ error: 'room-not-found' }, 404);
    if (request.headers.get('X-Host-Token') !== room.hostToken) return json({ error: 'host-only' }, 403);

    if (url.pathname === '/media' && request.method === 'POST') return this.saveUpload(request, url);
    if (url.pathname === '/media/sample' && request.method === 'POST') return this.useSample(request);
    if (url.pathname === '/media' && request.method === 'DELETE') {
      await this.removeMedia();
      this.room.localOnlyMedia = null;
      await this.save();
      this.broadcast('media', { media: null, reason: 'deleted' });
      return new Response(null, { status: 204 });
    }
    return json({ error: 'not-found' }, 404);
  }

  async saveUpload(request, url) {
    const max = maxUploadBytes(this.env);
    const size = Number(request.headers.get('content-length'));
    if (!Number.isFinite(size) || size <= 0) return json({ error: 'empty', maxUploadBytes: max }, 400);
    if (size > max) return json({ error: 'too-large', maxUploadBytes: max }, 413);
    const name = url.searchParams.get('name') || 'video';
    const type = resolveVideoType(name, request.headers.get('content-type'));
    if (!type) return json({ error: 'unsupported-type' }, 415);

    const version = Date.now().toString(36) + randomHex(3);
    const key = `uploads/${this.room.code}/${version}${type.ext}`;
    try {
      await this.env.BUCKET.put(key, request.body, { httpMetadata: { contentType: type.mimeType } });
    } catch (err) {
      return json({ error: 'upload-failed', detail: String(err?.message || err) }, 500);
    }
    await this.removeMedia();
    const duration = Number(url.searchParams.get('duration'));
    this.room.media = {
      kind: 'upload',
      key,
      version,
      url: `/media/${this.room.code}/${version}${type.ext}`,
      mimeType: type.mimeType,
      size,
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      name: String(name).slice(0, 200),
    };
    this.room.localOnlyMedia = null;
    await this.save();
    const meta = this.currentMedia();
    this.broadcast('media', { media: meta });
    return json({ media: meta }, 201);
  }

  async useSample(request) {
    const body = await request.json().catch(() => ({}));
    const sample = listSamples(this.env).find((s) => s.id === body?.id);
    if (!sample) return json({ error: 'sample-not-found' }, 404);
    await this.removeMedia();
    const duration = Number(body?.duration);
    this.room.media = {
      kind: 'sample',
      version: Date.now().toString(36) + randomHex(3),
      url: sample.url,
      mimeType: sample.mimeType,
      size: sample.size,
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      name: String(body?.name || sample.label.en || sample.id).slice(0, 200),
    };
    this.room.localOnlyMedia = null;
    await this.save();
    const meta = this.currentMedia();
    this.broadcast('media', { media: meta });
    return json({ media: meta }, 201);
  }

  async removeMedia() {
    const m = this.room?.media;
    if (!m) return;
    this.room.media = null;
    if (m.kind === 'upload') await this.env.BUCKET.delete(m.key).catch(() => {});
  }

  currentMedia() {
    const m = this.room?.media;
    if (m) {
      return {
        mediaVersion: m.version,
        url: m.url,
        mimeType: m.mimeType,
        size: m.size,
        duration: m.duration,
        name: m.name,
        expiresAt: null,
        localOnly: false,
      };
    }
    return this.room?.localOnlyMedia ?? null;
  }

  // -------------------------------------------------------------------------
  // WebSocket
  // -------------------------------------------------------------------------

  async webSocketMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      this.send(ws, 'pong', { clientSend: msg.clientSend, serverTime: Date.now() });
      return;
    }

    const { code } = ws.deserializeAttachment() ?? {};

    if (msg.type === 'create-room') {
      if (this.room) {
        this.send(ws, 'join-error', { error: 'code-taken', code });
        return;
      }
      this.room = {
        code,
        hostToken: randomHex(16),
        devices: {},
        layout: { form: isValidForm(msg.form) ? msg.form : DEFAULT_FORM, assignments: {} },
        config: { mode: msg.mode === 'canvas' ? 'canvas' : 'video' },
        media: null,
        localOnlyMedia: null,
        idleSince: null,
      };
      await this.attach(ws, msg, 'host');
      return;
    }

    if (msg.type === 'join') {
      if (!this.room) {
        this.send(ws, 'join-error', { error: 'room-not-found', code });
        return;
      }
      await this.attach(ws, msg, msg.hostToken && msg.hostToken === this.room.hostToken ? 'host' : 'client');
      return;
    }

    const room = this.room;
    const deviceId = this.deviceIdOf(ws);
    const device = room && deviceId ? room.devices[deviceId] : null;
    if (!device) return;
    const isHost = device.role === 'host';

    switch (msg.type) {
      case 'leave':
        ws.serializeAttachment({ code, deviceId: null });
        await this.unlinkDevice(deviceId);
        break;

      case 'close-room':
        if (!isHost) return;
        this.broadcast('room-closed', {}, deviceId);
        await this.destroy();
        break;

      case 'remove-device': {
        if (!isHost) return;
        const targetId = String(msg.target);
        if (!room.devices[targetId] || targetId === deviceId) return;
        for (const s of this.socketsOf(targetId)) {
          this.send(s, 'removed', {});
          s.serializeAttachment({ code, deviceId: null });
        }
        await this.unlinkDevice(targetId);
        break;
      }

      case 'claim-tile': {
        const result = claimTile(room.layout, deviceId, msg.tileId ?? null);
        if (!result.ok) {
          this.send(ws, 'claim-result', {
            ok: false,
            error: result.error,
            tileId: msg.tileId,
            occupantLabel: result.occupant ? room.devices[result.occupant]?.label : undefined,
          });
          return;
        }
        room.layout = result.layout;
        await this.save();
        this.send(ws, 'claim-result', { ok: true, tileId: msg.tileId ?? null });
        this.broadcast('layout', { layout: room.layout });
        break;
      }

      case 'layout':
        if (!isHost) return;
        room.layout = sanitizeLayout(msg.layout, Object.keys(room.devices));
        await this.save();
        this.broadcast('layout', { layout: room.layout });
        break;

      case 'media-status':
        this.deviceMedia.set(deviceId, {
          mediaVersion: msg.mediaVersion ?? null,
          status: String(msg.status || 'idle'),
          progress: Number(msg.progress) || 0,
          readyState: Number(msg.readyState) || 0,
          bufferedEnd: Number(msg.bufferedEnd) || 0,
          duration: Number(msg.duration) || 0,
          error: msg.error ? String(msg.error).slice(0, 120) : null,
        });
        this.broadcast('peers', { peers: this.peersSnapshot() });
        break;

      case 'config':
        if (!isHost) return;
        room.config = { ...room.config, ...msg.config };
        await this.save();
        this.broadcast('config', { config: room.config }, deviceId);
        break;

      case 'media-local-only':
        if (!isHost) return;
        await this.removeMedia();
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
        await this.save();
        this.broadcast('media', { media: room.localOnlyMedia });
        break;

      case 'identify': {
        if (!isHost) return;
        for (const s of this.socketsOf(String(msg.target))) this.send(s, 'identify', { durationMs: 3000 });
        break;
      }

      case 'schedule':
      case 'sync-state':
        if (!isHost) return;
        this.broadcast(msg.type, { ...msg, from: deviceId }, deviceId);
        break;

      default:
        break;
    }
  }

  async webSocketClose(ws) {
    await this.detach(ws);
  }

  async webSocketError(ws) {
    await this.detach(ws);
  }

  async attach(ws, msg, role) {
    const room = this.room;
    const { code } = ws.deserializeAttachment() ?? {};
    let id = DEVICE_RE.test(String(msg.deviceId)) ? String(msg.deviceId) : randomHex(4);
    // Duplicated browser tabs share sessionStorage, so an online device id may arrive twice.
    if (this.socketsOf(id).some((s) => s !== ws)) id = `${id.slice(0, 30)}-${randomHex(2)}`;

    const previous = this.deviceIdOf(ws);
    ws.serializeAttachment({ code, deviceId: id });
    if (previous && previous !== id) await this.markOfflineIfGone(previous, ws);

    let d = room.devices[id];
    if (!d) {
      d = { id, role, label: '', offlineAt: null };
      room.devices[id] = d;
      room.layout = assignNew(room.layout, id, msg.preferTile);
    }
    d.role = role;
    d.label = String(msg.label || id).slice(0, 32);
    d.offlineAt = null;
    room.idleSince = null;

    if (role === 'host') {
      for (const other of Object.values(room.devices)) {
        if (other.id !== id && other.role === 'host') {
          other.role = 'client';
          for (const s of this.socketsOf(other.id)) this.send(s, 'role-changed', { role: 'client', reason: 'new-host' });
        }
      }
    }

    await this.save();
    this.send(ws, 'joined', {
      clientId: id,
      code: room.code,
      role,
      hostToken: role === 'host' ? room.hostToken : undefined,
      peers: this.peersSnapshot(),
      layout: room.layout,
      config: room.config,
      media: this.currentMedia(),
      limits: { maxUploadBytes: maxUploadBytes(this.env), ttlSec: ROOM_GRACE_MS / 1000 },
    });
    this.publishRoster();
  }

  /** Socket gone but the device stays linked (keeps its tile) for DEVICE_GRACE_MS. */
  async detach(ws) {
    const id = this.deviceIdOf(ws);
    if (!id || !this.room) return;
    await this.markOfflineIfGone(id, ws);
  }

  async markOfflineIfGone(id, closing) {
    const d = this.room?.devices[id];
    if (!d || this.socketsOf(id).some((s) => s !== closing)) return;
    d.offlineAt = Date.now();
    this.deviceMedia.delete(id);
    if (this.onlineIds(closing).size === 0) this.room.idleSince = Date.now();
    await this.save();
    this.publishRoster();
  }

  async unlinkDevice(id) {
    if (!this.room?.devices[id]) return;
    delete this.room.devices[id];
    this.deviceMedia.delete(id);
    this.room.layout = removeFromLayout(this.room.layout, id);
    if (this.onlineIds().size === 0) this.room.idleSince ??= Date.now();
    await this.save();
    this.publishRoster();
  }

  async destroy() {
    await this.removeMedia();
    for (const s of this.ctx.getWebSockets()) s.serializeAttachment({ ...(s.deserializeAttachment() ?? {}), deviceId: null });
    this.room = null;
    this.deviceMedia.clear();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  /** Unlink devices offline past their grace period; drop the room once nobody has been online for a while. */
  async alarm() {
    if (!this.room) return;
    const now = Date.now();
    for (const d of Object.values(this.room.devices)) {
      if (d.offlineAt && now - d.offlineAt >= DEVICE_GRACE_MS && this.socketsOf(d.id).length === 0) {
        await this.unlinkDevice(d.id);
      }
    }
    if (this.room && this.onlineIds().size === 0 && this.room.idleSince && now - this.room.idleSince >= ROOM_GRACE_MS) {
      await this.destroy();
      return;
    }
    await this.scheduleAlarm();
  }

  async save() {
    if (!this.room) return;
    await this.ctx.storage.put('room', this.room);
    await this.scheduleAlarm();
  }

  async scheduleAlarm() {
    if (!this.room) return;
    const deadlines = Object.values(this.room.devices)
      .filter((d) => d.offlineAt)
      .map((d) => d.offlineAt + DEVICE_GRACE_MS);
    if (this.room.idleSince) deadlines.push(this.room.idleSince + ROOM_GRACE_MS);
    if (deadlines.length === 0) return;
    const next = Math.max(Date.now() + 1000, Math.min(...deadlines));
    const current = await this.ctx.storage.getAlarm();
    if (current == null || current > next) await this.ctx.storage.setAlarm(next);
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  deviceIdOf(ws) {
    return ws.deserializeAttachment()?.deviceId ?? null;
  }

  socketsOf(id) {
    return this.ctx.getWebSockets().filter((s) => this.deviceIdOf(s) === id);
  }

  onlineIds(except = null) {
    const ids = new Set();
    for (const s of this.ctx.getWebSockets()) {
      if (s === except) continue;
      const id = this.deviceIdOf(s);
      if (id && this.room?.devices[id]) ids.add(id);
    }
    return ids;
  }

  peersSnapshot() {
    const online = this.onlineIds();
    return Object.values(this.room?.devices ?? {}).map((d) => ({
      id: d.id,
      role: d.role,
      label: d.label,
      online: online.has(d.id),
      media: this.deviceMedia.get(d.id) ?? null,
    }));
  }

  publishRoster() {
    if (!this.room) return;
    this.broadcast('peers', { peers: this.peersSnapshot() });
    this.broadcast('layout', { layout: this.room.layout });
  }

  send(ws, type, payload = {}) {
    try {
      ws.send(JSON.stringify({ type, ...payload }));
    } catch {
      /* socket already closing */
    }
  }

  broadcast(type, payload = {}, exceptId = null) {
    const data = JSON.stringify({ type, ...payload });
    for (const s of this.ctx.getWebSockets()) {
      const id = this.deviceIdOf(s);
      if (!id || id === exceptId || !this.room?.devices[id]) continue;
      try {
        s.send(data);
      } catch {
        /* socket already closing */
      }
    }
  }
}

function randomHex(bytes) {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
