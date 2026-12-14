// Cloudflare Pages Function: /api/img-proxy?url=<encoded_image_url>
// Proxy anh game qua Cloudflare Edge (vuot chan Steam CDN tai Viet Nam & hotlink F95Zone/Itch.io)
const ALLOWED_HOSTS = [
  'steamstatic.com',
  'steampowered.com',
  'f95zone.to',
  'itch.zone',
  'rawg.io',
  'cheapshark.com',
  'vndb.org'
];

function isAllowedHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return ALLOWED_HOSTS.some((d) => h === d || h.endsWith('.' + d));
}

export async function onRequestGet({ request }) {
  const reqUrl = new URL(request.url);
  const target = (reqUrl.searchParams.get('url') || '').trim();
  if (!target) return new Response('Missing url', { status: 400 });

  let parsed;
  try {
    parsed = new URL(target);
  } catch (_) {
    return new Response('Invalid url', { status: 400 });
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return new Response('Invalid protocol', { status: 400 });
  }
  if (!isAllowedHost(parsed.hostname)) {
    return new Response('Host not allowed', { status: 403 });
  }

  const fetchHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
  };
  if (parsed.hostname.endsWith('f95zone.to')) {
    fetchHeaders['Referer'] = 'https://f95zone.to/';
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      headers: fetchHeaders,
      redirect: 'follow'
    });
    if (!upstream.ok) {
      return new Response('Upstream error', { status: upstream.status });
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, immutable',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } catch (_) {
    return new Response('Fetch failed', { status: 502 });
  }
}
