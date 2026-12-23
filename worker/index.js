/**
 * Cloudflare Worker for TiledScreen Sync.
 *
 *   static files      public/ (Workers static assets; served before this script runs)
 *   /ws?room=CODE     WebSocket into that room's Durable Object
 *   /api/...          config, samples, room info and media (room routes go to the Durable Object)
 *   /media/samples/*  sample videos from the R2 bucket (Range requests, CORS for local dev)
 *   /media/CODE/FILE  a room's temporary upload, from the same bucket under uploads/
 */
import { Room } from './room.js';
import { listSamples, maxUploadBytes, normalizeCode, json } from './shared.js';

export { Room };

const ROOM_ROUTES = { '': '/info', '/media': '/media', '/media/sample': '/media/sample' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/ws') {
      const code = normalizeCode(url.searchParams.get('room'));
      if (!code) return json({ error: 'room-required' }, 400);
      return toRoom(env, code, '/ws', request);
    }

    if (path === '/api/config') {
      return json({ maxUploadBytes: maxUploadBytes(env), ttlSec: 600, lanOrigins: [] });
    }

    if (path === '/api/samples') {
      return json({ samples: listSamples(env).map(({ file, ...s }) => s) }, 200, { 'Cache-Control': 'public, max-age=300' });
    }

    const roomRoute = /^\/api\/rooms\/([^/]+)(|\/media|\/media\/sample)$/.exec(path);
    if (roomRoute) {
      const code = normalizeCode(roomRoute[1]);
      if (!code) return json({ error: 'room-not-found' }, 404);
      return toRoom(env, code, ROOM_ROUTES[roomRoute[2]], request);
    }

    if (path.startsWith('/media/samples/')) {
      const file = decodeURIComponent(path.slice('/media/samples/'.length));
      const sample = listSamples(env).find((s) => s.file === file);
      if (!sample) return json({ error: 'not-found' }, 404);
      return serveObject(request, env, `${env.SAMPLE_PREFIX || ''}${sample.file}`, {
        'Cache-Control': 'public, max-age=86400',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
      });
    }

    const upload = /^\/media\/([A-Z0-9]{4,8})\/([a-z0-9]+\.[a-z0-9]+)$/i.exec(path);
    if (upload) {
      return serveObject(request, env, `uploads/${upload[1].toUpperCase()}/${upload[2]}`, {
        'Cache-Control': 'private, max-age=300',
        'X-Robots-Tag': 'noindex',
      });
    }

    return env.ASSETS.fetch(request);
  },
};

function toRoom(env, code, innerPath, request) {
  const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
  const forwarded = new Request(`https://room${innerPath}${new URL(request.url).search}`, request);
  forwarded.headers.set('X-Room-Code', code);
  return stub.fetch(forwarded);
}

/** Stream an R2 object with Range / conditional request support (needed for <video> seeking). */
async function serveObject(request, env, key, extraHeaders) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...extraHeaders, 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Allow-Headers': 'Range' },
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method-not-allowed' }, 405);

  const object = await env.BUCKET.get(key, { range: request.headers, onlyIf: request.headers });
  if (!object) return json({ error: 'expired-or-missing' }, 404);

  const headers = new Headers(extraHeaders);
  object.writeHttpMetadata(headers);
  headers.set('ETag', object.httpEtag);
  headers.set('Accept-Ranges', 'bytes');

  // onlyIf failed (e.g. If-None-Match matched): R2 returns metadata without a body.
  if (!('body' in object)) return new Response(null, { status: 304, headers });

  const range = object.range;
  if (range && request.headers.has('range')) {
    const offset = 'suffix' in range ? object.size - range.suffix : range.offset ?? 0;
    const length = 'suffix' in range ? range.suffix : range.length ?? object.size - offset;
    headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${object.size}`);
    headers.set('Content-Length', String(length));
    return new Response(request.method === 'HEAD' ? null : object.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(object.size));
  return new Response(request.method === 'HEAD' ? null : object.body, { status: 200, headers });
}
