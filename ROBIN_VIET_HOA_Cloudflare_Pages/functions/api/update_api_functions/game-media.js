// Cloudflare Pages Function: /api/game-media?appId=<id>&title=<name>
// Tu dong lay 7-10 anh gameplay + visual HD qua /api/img-proxy (khong bi nha mang VN chan Steam)
const toProxy = (u) => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('/api/img-proxy?')) return u;
  return `/api/img-proxy?url=${encodeURIComponent(u)}`;
};

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  let appId = (url.searchParams.get('appId') || '').trim();
  const title = (url.searchParams.get('title') || '').trim();

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'application/json'
  };

  let screenshots = [];
  let meta = 0;
  let genre = '';

  try {
    // Neu chua co appId, tra cuu Steam Store bang ten game
    if (!appId && title) {
      const sr = await fetch(
        `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=US`,
        { headers }
      );
      if (sr.ok) {
        const sd = await sr.json();
        const first = sd && Array.isArray(sd.items) && sd.items[0];
        if (first && first.id) appId = String(first.id);
      }
    }

    // Lay 7-10 anh gameplay + visual tu Steam AppDetails
    if (appId) {
      const ar = await fetch(
        `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english`,
        { headers }
      );
      if (ar.ok) {
        const ad = await ar.json();
        const entry = ad && ad[appId];
        if (entry && entry.success && entry.data) {
          const data = entry.data;
          const seen = new Set();
          const pushImg = (u) => {
            if (!u || typeof u !== 'string' || seen.has(u)) return;
            seen.add(u);
            screenshots.push(toProxy(u));
          };
          if (data.header_image) pushImg(data.header_image);
          if (Array.isArray(data.screenshots)) {
            for (const sc of data.screenshots) {
              pushImg(sc.path_full || sc.path_thumbnail);
              if (screenshots.length >= 10) break;
            }
          }
          if (data.metacritic && data.metacritic.score) {
            meta = Number(data.metacritic.score) || 0;
          }
          if (Array.isArray(data.genres) && data.genres.length) {
            genre = data.genres.slice(0, 2).map((g) => g.description).filter(Boolean).join(' · ');
          }
        }
      }
    }

    // Fallback sang RAWG neu co RAWG_API_KEY va chua du anh
    if (screenshots.length < 4 && env && env.RAWG_API_KEY && title) {
      const rr = await fetch(
        `https://api.rawg.io/api/games?key=${encodeURIComponent(env.RAWG_API_KEY)}&search=${encodeURIComponent(title)}&page_size=1`,
        { headers }
      );
      if (rr.ok) {
        const rd = await rr.json();
        const g = rd && Array.isArray(rd.results) && rd.results[0];
        if (g) {
          const seen = new Set(screenshots);
          const pushImg = (u) => {
            const p = toProxy(u);
            if (!p || seen.has(p)) return;
            seen.add(p);
            screenshots.push(p);
          };
          if (g.background_image) pushImg(g.background_image);
          if (Array.isArray(g.short_screenshots)) {
            for (const sc of g.short_screenshots) {
              pushImg(sc.image);
              if (screenshots.length >= 10) break;
            }
          }
          if (!meta && g.metacritic) meta = Number(g.metacritic) || 0;
          if (!genre && Array.isArray(g.genres) && g.genres.length) {
            genre = g.genres.slice(0, 2).map((x) => x.name).filter(Boolean).join(' · ');
          }
        }
      }
    }
  } catch (_) {}

  return Response.json(
    {
      appId: appId || '',
      screenshots: screenshots.slice(0, 10),
      meta,
      genre
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=3600'
      }
    }
  );
}
