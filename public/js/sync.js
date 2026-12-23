/**
 * Clock sync + room messaging over WebSocket, with automatic reconnect.
 *
 * Offset estimation:
 *   clientSend -> server responds { clientSend, serverTime }
 *   RTT = now - clientSend
 *   offset ≈ serverTime + RTT/2 - now   (so sharedTime ≈ localNow + offset)
 */

const PING_INTERVAL_MS = 1500;
const OFFSET_SAMPLES = 8;
const RECONNECT_MIN_MS = 1000;
const RECONNECT_MAX_MS = 8000;
const RELAYED = [
  'schedule',
  'sync-state',
  'config',
  'layout',
  'media',
  'identify',
  'claim-result',
  'join-error',
  'removed',
  'room-closed',
];

export class SyncClient {
  constructor() {
    this.ws = null;
    this.clientId = null;
    this.connected = false;
    this.joined = false;
    this.role = 'client';
    this.code = null;
    this.offsetMs = 0;
    this.rttMs = 0;
    this.peers = [];
    this.limits = null;
    this._getJoinMessage = null;
    this._samples = [];
    this._pingTimer = null;
    this._reconnectTimer = null;
    this._reconnectDelay = RECONNECT_MIN_MS;
    this._handlers = new Map();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this._getJoinMessage && !this.connected) {
        this._open();
      }
    });
  }

  on(type, fn) {
    if (!this._handlers.has(type)) this._handlers.set(type, new Set());
    this._handlers.get(type).add(fn);
    return () => this._handlers.get(type)?.delete(fn);
  }

  emit(type, payload) {
    for (const fn of this._handlers.get(type) ?? []) fn(payload);
  }

  hostNow() {
    return Date.now() + this.offsetMs;
  }

  /**
   * Keep a connection open until stop(). `getJoinMessage()` is called on every
   * (re)connect, so after the first `joined` it can switch from create-room to join.
   */
  start(getJoinMessage) {
    this._getJoinMessage = getJoinMessage;
    this._reconnectDelay = RECONNECT_MIN_MS;
    this._open();
  }

  /** Stop reconnecting and close. Optionally send a final message (e.g. leave). */
  stop(finalMessage) {
    if (finalMessage) this.send(finalMessage.type, finalMessage);
    this._getJoinMessage = null;
    clearTimeout(this._reconnectTimer);
    this._closeSocket();
    this.emit('status', { state: 'offline' });
  }

  _closeSocket() {
    this._stopPing();
    const ws = this.ws;
    this.ws = null;
    this.connected = false;
    this.joined = false;
    this.peers = [];
    if (ws) ws.close();
  }

  _open() {
    clearTimeout(this._reconnectTimer);
    this._closeSocket();
    this._samples = [];

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Each room lives on its own server-side object, so the code is part of the connection URL.
    const first = this._getJoinMessage?.();
    const room = first?.code || first?.preferredCode || '';
    const ws = new WebSocket(`${proto}//${location.host}/ws${room ? `?room=${encodeURIComponent(room)}` : ''}`);
    this.ws = ws;
    this.emit('status', { state: 'connecting' });

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.connected = true;
      this._reconnectDelay = RECONNECT_MIN_MS;
      const msg = this._getJoinMessage?.();
      if (msg) this.send(msg.type, msg);
      this._startPing();
    });

    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws) return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      this._handle(msg);
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.connected = false;
      this.joined = false;
      this._stopPing();
      this.emit('status', { state: this._getJoinMessage ? 'reconnecting' : 'offline' });
      if (this._getJoinMessage) {
        this._reconnectTimer = setTimeout(() => this._open(), this._reconnectDelay);
        this._reconnectDelay = Math.min(RECONNECT_MAX_MS, this._reconnectDelay * 2);
      }
    });
  }

  send(type, payload = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ ...payload, type }));
  }

  /** Host: schedule a synchronized action at hostNow + leadMs (applied locally too). */
  schedule(action, { mediaTime = 0, leadMs = 1000 } = {}) {
    const executeAt = this.hostNow() + leadMs;
    this.send('schedule', { action, mediaTime, executeAt });
    this.emit('schedule', { action, mediaTime, executeAt, from: this.clientId });
  }

  _handle(msg) {
    switch (msg.type) {
      case 'welcome':
        if (typeof msg.serverTime === 'number') this.offsetMs = msg.serverTime - Date.now();
        break;
      case 'joined':
        this.joined = true;
        this.clientId = msg.clientId;
        this.code = msg.code;
        this.role = msg.role;
        this.peers = msg.peers || [];
        this.limits = msg.limits || null;
        this.emit('joined', msg);
        this.emit('peers', { peers: this.peers });
        break;
      case 'peers':
        this.peers = msg.peers || [];
        this.emit('peers', { peers: this.peers });
        break;
      case 'role-changed':
        this.role = msg.role;
        this.emit('role-changed', msg);
        break;
      case 'pong':
        this._onPong(msg);
        break;
      default:
        if (RELAYED.includes(msg.type)) this.emit(msg.type, msg);
        break;
    }
  }

  _startPing() {
    this._stopPing();
    const tick = () => {
      if (this.connected) this.send('ping', { clientSend: Date.now() });
    };
    tick();
    this._pingTimer = setInterval(tick, PING_INTERVAL_MS);
  }

  _stopPing() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = null;
  }

  _onPong(msg) {
    const now = Date.now();
    const rtt = now - msg.clientSend;
    this.rttMs = rtt;
    this._samples.push(msg.serverTime + rtt / 2 - now);
    if (this._samples.length > OFFSET_SAMPLES) this._samples.shift();
    const sorted = [...this._samples].sort((a, b) => a - b);
    this.offsetMs = sorted[Math.floor(sorted.length / 2)];
    this.emit('clock', { offsetMs: this.offsetMs, rttMs: this.rttMs });
  }
}

/** Resolve on the first animation frame at or after executeAt (shared clock). */
export function waitUntilHostTime(sync, executeAt) {
  return new Promise((resolve) => {
    const step = () => {
      if (sync.hostNow() >= executeAt) resolve();
      else requestAnimationFrame(step);
    };
    step();
  });
}
