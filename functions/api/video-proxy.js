// Cloudflare Pages Function: /api/video-proxy
// Proxies Steam HLS (.m3u8) manifests & video chunks with CORS headers so hls.js plays Steam trailers inline smoothly.
const ALLOWED_HOSTS = new Set([
  'video.akamai.steamstatic.com',
  'video.fastly.steamstatic.com',
  'video.cloudflare.steamstatic.com',
  'cdn.akamai.steamstatic.com',
  'cdn.fastly.steamstatic.com',
  'shared.akamai.steamstatic.com',
  'shared.fastly.steamstatic.com',
  'steamcdn-a.akamaihd.net'
]);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, Content-Type'
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet({ request }) {
  const reqUrl = new URL(request.url);
  const raw = (reqUrl.searchParams.get('url') || '').trim();
  if (!raw) return new Response('Missing url', { status: 400, headers: CORS_HEADERS });

  let target;
  try {
    target = new URL(raw);
  } catch (_) {
    return new Response('Invalid url', { status: 400, headers: CORS_HEADERS });
  }
  if (!['http:', 'https:'].includes(target.protocol) || !ALLOWED_HOSTS.has(target.hostname.toLowerCase())) {
    return new Response('Host not allowed', { status: 403, headers: CORS_HEADERS });
  }

  const fetchHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Referer': 'https://store.steampowered.com/'
  };
  const range = request.headers.get('Range');
  if (range) fetchHeaders['Range'] = range;

  // Try requested host, fallback between akamai/fastly if 403/404/5xx
  const candidates = [target.toString()];
  if (target.hostname === 'video.akamai.steamstatic.com') {
    candidates.push(target.toString().replace('video.akamai.steamstatic.com', 'video.fastly.steamstatic.com'));
  } else if (target.hostname === 'video.fastly.steamstatic.com') {
    candidates.push(target.toString().replace('video.fastly.steamstatic.com', 'video.akamai.steamstatic.com'));
  }

  let upstream = null;
  let finalUrl = target;
  for (const cand of candidates) {
    try {
      const r = await fetch(cand, { headers: fetchHeaders });
      if (r.ok || r.status === 206) {
        upstream = r;
        finalUrl = new URL(cand);
        break;
      }
    } catch (_) {}
  }
  if (!upstream) {
    return new Response('Upstream trailer unavailable', { status: 502, headers: CORS_HEADERS });
  }

  const ct = (upstream.headers.get('content-type') || '').toLowerCase();
  const isPlaylist = /\.m3u8(\?|$)/i.test(finalUrl.pathname) || ct.includes('mpegurl') || ct.includes('vnd.apple');

  if (isPlaylist) {
    const text = await upstream.text();
    const proxyUrl = (ref) => {
      try {
        const abs = new URL(ref, finalUrl).toString();
        return `/api/video-proxy?url=${encodeURIComponent(abs)}`;
      } catch (_) {
        return ref;
      }
    };
    const rewritten = text.split(/\r?\n/).map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." attributes inside #EXT-X-MAP, #EXT-X-MEDIA, #EXT-X-KEY, etc.
        return line.replace(/URI="([^"]+)"/gi, (_, u) => `URI="${proxyUrl(u)}"`);
      }
      return proxyUrl(trimmed);
    }).join('\n');

    return new Response(rewritten, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Cache-Control': 'public, max-age=300'
      }
    });
  }

  const outHeaders = new Headers(CORS_HEADERS);
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
    const v = upstream.headers.get(h);
    if (v) outHeaders.set(h, v);
  }
  outHeaders.set('Cache-Control', 'public, max-age=3600');
  return new Response(upstream.body, { status: upstream.status, headers: outHeaders });
}
