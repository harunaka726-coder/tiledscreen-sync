import { createWriteStream } from 'fs';
import { mkdir, rm } from 'fs/promises';
import { join, extname } from 'path';
import { randomBytes } from 'crypto';

const MIME_EXT = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/ogg': '.ogv',
};
const EXT_MIME = Object.fromEntries(Object.entries(MIME_EXT).map(([m, e]) => [e, m]));

export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function videoTypeForExt(ext) {
  return EXT_MIME[String(ext).toLowerCase()] ?? null;
}

function resolveType(name, mimeType) {
  const nameExt = extname(String(name || '')).toLowerCase();
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (MIME_EXT[mime]) return { mimeType: mime, ext: MIME_EXT[mime] };
  if (EXT_MIME[nameExt]) return { mimeType: EXT_MIME[nameExt], ext: nameExt };
  if (mime.startsWith('video/')) return { mimeType: mime, ext: '.bin' };
  throw new HttpError(415, 'unsupported-type');
}

/**
 * One temporary media file per room. Files live under rootDir/<room>/<version><ext>.
 * An entry expires `ttlMs` after its last activity; `isRoomActive(room)` keeps it alive
 * while devices are still connected. Rooms being destroyed call `remove()` directly.
 */
export class MediaStore {
  constructor({ rootDir, maxBytes, ttlMs, isRoomActive, onExpire }) {
    this.rootDir = rootDir;
    this.maxBytes = maxBytes;
    this.ttlMs = ttlMs;
    this.isRoomActive = isRoomActive;
    this.onExpire = onExpire;
    /** @type {Map<string, {version:string, ext:string, path:string, mimeType:string, size:number, duration:number, name:string, createdAt:number, expiresAt:number}>} */
    this.entries = new Map();
    this.sweepTimer = null;
  }

  async init() {
    await rm(this.rootDir, { recursive: true, force: true });
    await mkdir(this.rootDir, { recursive: true });
    this.sweepTimer = setInterval(() => this.sweep(), 30_000);
    this.sweepTimer.unref();
  }

  publicMeta(room) {
    const e = this.entries.get(room);
    if (!e) return null;
    return {
      mediaVersion: e.version,
      url: e.url ?? `/media/${room}/${e.version}${e.ext}`,
      mimeType: e.mimeType,
      size: e.size,
      duration: e.duration,
      name: e.name,
      expiresAt: e.expiresAt,
      localOnly: false,
    };
  }

  /** Returns the entry if `file` matches the current version. */
  lookup(room, file) {
    const e = this.entries.get(room);
    if (!e || `${e.version}${e.ext}` !== file) return null;
    this.touch(room);
    return e;
  }

  touch(room) {
    const e = this.entries.get(room);
    if (e) e.expiresAt = Date.now() + this.ttlMs;
  }

  /** Stream the request body to disk, replacing the room's previous file. */
  async save(room, req, { name, mimeType, duration }) {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > this.maxBytes) {
      throw new HttpError(413, 'too-large');
    }
    const type = resolveType(name, mimeType);
    const version = Date.now().toString(36) + randomBytes(3).toString('hex');
    const dir = join(this.rootDir, room);
    await mkdir(dir, { recursive: true });
    const path = join(dir, `${version}${type.ext}`);

    const size = await new Promise((resolve, reject) => {
      const out = createWriteStream(path);
      let bytes = 0;
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        req.unpipe(out);
        out.destroy();
        req.resume();
        rm(path, { force: true }).catch(() => {});
        reject(err);
      };
      req.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > this.maxBytes) fail(new HttpError(413, 'too-large'));
      });
      req.on('aborted', () => fail(new HttpError(400, 'aborted')));
      out.on('error', () => fail(new HttpError(500, 'write-failed')));
      out.on('finish', () => {
        if (settled) return;
        settled = true;
        resolve(bytes);
      });
      req.pipe(out);
    });

    if (size === 0) {
      await rm(path, { force: true });
      throw new HttpError(400, 'empty');
    }

    await this.remove(room);
    const now = Date.now();
    this.entries.set(room, {
      version,
      ext: type.ext,
      path,
      mimeType: type.mimeType,
      size,
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      name: String(name || 'video').slice(0, 200),
      createdAt: now,
      expiresAt: now + this.ttlMs,
    });
    return this.publicMeta(room);
  }

  /** Point the room at a file served elsewhere (e.g. a bundled sample) without copying it. */
  async useExternal(room, { url, name, mimeType, size, duration }) {
    await this.remove(room);
    const now = Date.now();
    this.entries.set(room, {
      version: now.toString(36) + randomBytes(3).toString('hex'),
      ext: '',
      path: null,
      url,
      mimeType,
      size,
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      name: String(name || 'video').slice(0, 200),
      createdAt: now,
      expiresAt: now + this.ttlMs,
    });
    return this.publicMeta(room);
  }

  async remove(room) {
    const e = this.entries.get(room);
    if (!e) return false;
    this.entries.delete(room);
    if (e.path) await rm(e.path, { force: true }).catch(() => {});
    return true;
  }

  async sweep() {
    const now = Date.now();
    for (const [room, e] of this.entries) {
      if (this.isRoomActive(room)) {
        e.expiresAt = now + this.ttlMs;
        continue;
      }
      if (e.expiresAt <= now) {
        await this.remove(room);
        this.onExpire(room);
      }
    }
  }
}
