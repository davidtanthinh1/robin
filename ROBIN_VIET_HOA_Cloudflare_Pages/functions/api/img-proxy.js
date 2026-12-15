// Cloudflare Pages Function: /api/img-proxy?url=<encoded_image_url>
// Proxy anh game & tin game qua Cloudflare Edge + tu dong doi mirror Steam CDN neu bi chan/loi
const ALLOWED_HOSTS = [
  'steamstatic.com',
  'steampowered.com',
  'steamusercontent.com',
  'akamaihd.net',
  'f95zone.to',
  'itch.zone',
  'itch.io',
  'rawg.io',
  'cheapshark.com',
  'vndb.org',
  'metacritic.com',
  'vietgame.asia',
  'dlsite.jp',
  'dlsite.com',
  'ryuugames.com',
  'wp.com',
  'imgur.com',
  'postimg.cc',
  'catbox.moe',
  'ytimg.com',
  'blogspot.com',
  'googleusercontent.com',
  'ibb.co',
  'imgbb.com',
  'discordapp.com',
  'discordapp.net',
  'pixhost.to',
  'imgbox.com',
  'imagebam.com',
  'imgchest.com'
];

function isAllowedHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return ALLOWED_HOSTS.some((d) => h === d || h.endsWith('.' + d));
}

export async function onRequestGet({ request }) {
  const reqUrl = new URL(request.url);
  const target = (reqUrl.searchParams.get('url') || '').trim();
  if (!target) return new Response('Missing url', { status: 400 });

  const cache = (typeof caches !== 'undefined' && caches.default) ? caches.default : null;
  const cacheKey = new Request(reqUrl.toString(), { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch (_) {}
  }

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
  } else if (parsed.hostname.endsWith('vietgame.asia')) {
    fetchHeaders['Referer'] = 'https://vietgame.asia/';
  } else if (parsed.hostname.endsWith('dlsite.jp') || parsed.hostname.endsWith('dlsite.com')) {
    fetchHeaders['Referer'] = 'https://www.dlsite.com/';
  } else if (parsed.hostname.endsWith('ryuugames.com')) {
    fetchHeaders['Referer'] = 'https://www.ryuugames.com/';
  }

  // Tao danh sach mirror & fallback kich thuoc anh neu la Steam CDN
  const candidates = [parsed.toString()];
  if (parsed.hostname.endsWith('steamstatic.com')) {
    const pathLower = parsed.pathname.toLowerCase();
    // Neu la anh capsule/header cua Steam, them fallback cung thu muc hash (khong bao gio 404)
    if (/\/(?:header|capsule_616x353|capsule_231x87|capsule_sm_120)[^/]*\.jpg$/i.test(pathLower)) {
      const variants = ['header.jpg', 'capsule_616x353.jpg', 'capsule_231x87.jpg', 'capsule_sm_120.jpg'];
      for (const v of variants) {
        const altPath = parsed.pathname.replace(/\/(?:header|capsule_616x353|capsule_231x87|capsule_sm_120)[^/]*\.jpg$/i, '/' + v);
        if (altPath !== parsed.pathname) {
          const u = new URL(parsed.toString());
          u.pathname = altPath;
          candidates.push(u.toString());
        }
      }
    }
    const mirrors = [
      'shared.fastly.steamstatic.com',
      'cdn.akamai.steamstatic.com',
      'shared.akamai.steamstatic.com'
    ];
    for (const m of mirrors) {
      if (m !== parsed.hostname) {
        const alt = new URL(parsed.toString());
        alt.hostname = m;
        candidates.push(alt.toString());
      }
    }
  }

  for (const cand of candidates) {
    try {
      const upstream = await fetch(cand, {
        headers: fetchHeaders,
        redirect: 'follow'
      });
      if (!upstream.ok) continue;
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) continue;
      const resp = new Response(upstream.body, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          'Access-Control-Allow-Origin': '*'
        }
      });
      if (cache) { try { await cache.put(cacheKey, resp.clone()); } catch (_) {} }
      return resp;
    } catch (_) {}
  }

  // Fallback dac biet cho Steam game moi (2025-2026) co hash thu muc tren CDN:
  // Goi Steam appdetails?filters=basic de lay dung header_image that
  const steamAppM = parsed.pathname.match(/\/steam\/apps\/(\d+)\//i);
  if (steamAppM && parsed.hostname.endsWith('steamstatic.com')) {
    try {
      const aid = steamAppM[1];
      const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${aid}&filters=basic`, {
        headers: { 'User-Agent': fetchHeaders['User-Agent'], 'Accept': 'application/json' }
      });
      if (r && r.ok) {
        const d = await r.json();
        const realImg = d && d[aid] && d[aid].success && d[aid].data && (d[aid].data.header_image || d[aid].data.capsule_image);
        if (realImg) {
          const up2 = await fetch(realImg, { headers: fetchHeaders, redirect: 'follow' });
          if (up2 && up2.ok) {
            const ct2 = up2.headers.get('content-type') || 'image/jpeg';
            if (ct2.startsWith('image/')) {
              return new Response(up2.body, {
                status: 200,
                headers: {
                  'Content-Type': ct2,
                  'Cache-Control': 'public, max-age=86400',
                  'Access-Control-Allow-Origin': '*'
                }
              });
            }
          }
        }
      }
    } catch (_) {}
  }

  return new Response('Fetch failed', { status: 502 });
}
