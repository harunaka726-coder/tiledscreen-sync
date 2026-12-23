import samplesConfig from '../config/samples.json';

const MIME_EXT = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/x-m4v': '.m4v',
  'video/ogg': '.ogv',
};
const EXT_MIME = Object.fromEntries(Object.entries(MIME_EXT).map(([m, e]) => [e, m]));

export function extOf(name) {
  const m = /\.[a-z0-9]+$/i.exec(String(name || ''));
  return m ? m[0].toLowerCase() : '';
}

export function resolveVideoType(name, mimeType) {
  const mime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (MIME_EXT[mime]) return { mimeType: mime, ext: MIME_EXT[mime] };
  const ext = extOf(name);
  if (EXT_MIME[ext]) return { mimeType: EXT_MIME[ext], ext };
  if (mime.startsWith('video/')) return { mimeType: mime, ext: '.bin' };
  return null;
}

/** Workers accept request bodies up to 100 MB on the Free plan, so uploads stay under that. */
export function maxUploadBytes(env) {
  return (Number(env.MAX_UPLOAD_MB) || 95) * 1024 * 1024;
}

/**
 * Samples from config/samples.json. Served same-origin from the R2 binding at /media/samples/<file>
 * unless SAMPLE_BASE_URL points somewhere else.
 */
export function listSamples(env) {
  const base = String(env.SAMPLE_BASE_URL || '/media/samples').replace(/\/+$/, '');
  return (samplesConfig.samples ?? [])
    .filter((s) => s?.id && s?.file)
    .map((s) => ({
      id: String(s.id),
      file: String(s.file),
      url: `${base}/${String(s.file).split('/').map(encodeURIComponent).join('/')}`,
      mimeType: EXT_MIME[extOf(s.file)] ?? 'video/mp4',
      label: s.label && typeof s.label === 'object' ? s.label : { en: String(s.file) },
      size: Number(s.size) || 0,
    }));
}

export function normalizeCode(raw) {
  const c = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return /^[A-Z0-9]{4,8}$/.test(c) ? c : null;
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers },
  });
}
