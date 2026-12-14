// Cloudflare Pages Function: /api/game-media?appId=<id>&title=<name>&engine=<eng>&source=<src>
// Lay dung 7-10 anh gameplay/visual cua GAME GOC:
// - Game Ren'Py / VNDB / F95Zone / Itch.io -> tra VNDB truoc (tranh lay nham game Steam trung ten nhu Eternum EX)
// - Game Steam/PC -> tra Steam AppDetails (bat buoc khop ten neu chua co appId)
const toProxy = (u) => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('/api/img-proxy?')) return u;
  return `/api/img-proxy?url=${encodeURIComponent(u)}`;
};

const normKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  let appId = (url.searchParams.get('appId') || '').trim();
  const title = (url.searchParams.get('title') || '').trim();
  const engine = (url.searchParams.get('engine') || '').trim().toLowerCase();
  const source = (url.searchParams.get('source') || '').trim().toLowerCase();

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'application/json'
  };

  let screenshots = [];
  let meta = 0;
  let genre = '';
  let isNsfw = false;
  let steamReview = '';
  let communityRating = 0;

  // F95Zone Live da tra san toi da 10 anh gameplay/visual tu search-games.js -> khong ghi de bang 1 anh VNDB
  if (source === 'f95zone live') {
    return Response.json({ appId: '', screenshots: [], meta: 0, genre: '', isNsfw: true }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const preferVndb = engine.includes('ren') || engine.includes('kirikiri') || source.includes('f95') || source.includes('vndb') || source.includes('itch');

  const fetchFromVndb = async () => {
    if (!title) return;
    try {
      const vr = await fetch('https://api.vndb.org/kana/vn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': headers['User-Agent']
        },
        body: JSON.stringify({
          filters: ['search', '=', title],
          fields: 'title,rating,image.url,image.sexual,screenshots.url,screenshots.sexual',
          results: 5
        })
      });
      if (!vr.ok) return;
      const vd = await vr.json();
      const rows = (vd && Array.isArray(vd.results)) ? vd.results : [];
      if (!rows.length) return;
      const tKey = normKey(title);
      const best = rows.find((x) => normKey(x.title) === tKey) || rows[0];
      const seen = new Set();
      const pushImg = (u) => {
        if (!u || typeof u !== 'string' || seen.has(u)) return;
        seen.add(u);
        screenshots.push(toProxy(u));
      };
      if (best.image && best.image.url) {
        pushImg(best.image.url);
        if (Number(best.image.sexual) >= 0.5) isNsfw = true;
      }
      if (Array.isArray(best.screenshots)) {
        for (const sc of best.screenshots) {
          pushImg(sc.url);
          if (Number(sc.sexual) >= 0.5) isNsfw = true;
          if (screenshots.length >= 10) break;
        }
      }
      if (preferVndb) isNsfw = true;
    } catch (_) {}
  };

  try {
    // 1. Neu la game Ren'Py / F95Zone / VNDB -> uu tien lay anh tu VNDB (dung game goc 100%)
    if (preferVndb && !appId) {
      await fetchFromVndb();
    }

    // 2. Neu chua co anh va chua co appId -> tra Steam Store NHUNG phai khop dung ten game
    if (!screenshots.length && !appId && title && !preferVndb) {
      const sr = await fetch(
        `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=US`,
        { headers }
      );
      if (sr.ok) {
        const sd = await sr.json();
        const items = (sd && Array.isArray(sd.items)) ? sd.items : [];
        const tKey = normKey(title);
        const exact = items.find((x) => normKey(x.name) === tKey);
        const close = items.find((x) => {
          const xk = normKey(x.name);
          return xk.startsWith(tKey) && xk.length <= tKey.length + 12;
        });
        const picked = exact || close;
        if (picked && picked.id) appId = String(picked.id);
      }
    }

    // 3. Lay 7-10 anh thumbnail HD tu Steam AppDetails
    if (!screenshots.length && appId) {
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
              pushImg(sc.path_thumbnail || sc.path_full);
              if (screenshots.length >= 10) break;
            }
          }
          if (data.metacritic && data.metacritic.score) {
            meta = Number(data.metacritic.score) || 0;
          }
          if (Array.isArray(data.genres) && data.genres.length) {
            genre = data.genres.slice(0, 2).map((g) => g.description).filter(Boolean).join(' · ');
          }
          if (data.required_age && Number(data.required_age) >= 18) {
            const desc = data.content_descriptors && Array.isArray(data.content_descriptors.ids) ? data.content_descriptors.ids : [];
            if (desc.includes(3) || desc.includes(4)) isNsfw = true;
          }
        }
      }
      // Lay them diem danh gia nguoi choi Steam (SteamSpy) cho moi game Indie/AAA chua co Metascore
      try {
        const spyRes = await fetch(`https://steamspy.com/api.php?request=appdetails&appid=${encodeURIComponent(appId)}`, { headers });
        if (spyRes.ok) {
          const spy = await spyRes.json();
          const pos = Number(spy && spy.positive) || 0;
          const neg = Number(spy && spy.negative) || 0;
          const tot = pos + neg;
          if (tot > 0) {
            const pct = Math.round((pos / tot) * 100);
            const lbl = (pct >= 95 && tot >= 50) ? 'Cực kỳ tích cực'
              : pct >= 80 ? 'Rất tích cực'
              : pct >= 70 ? 'Khá tích cực'
              : pct >= 40 ? 'Trái chiều'
              : 'Tiêu cực';
            steamReview = `${pct}% ${lbl} (${tot.toLocaleString('en-US')} đánh giá Steam)`;
            if (!meta) communityRating = Math.round((pct / 20) * 10) / 10;
          }
        }
      } catch (_) {}
    }

    // 4. Neu van chua co anh -> thu VNDB
    if (!screenshots.length && !preferVndb) {
      await fetchFromVndb();
    }

    // 5. Fallback RAWG neu co key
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
      genre,
      isNsfw,
      steamReview,
      communityRating
    },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
