// Cloudflare Pages Function: /api/game-media?appId=<id>&title=<name>&engine=<eng>&source=<src>
// Tu dong lay 7-10 anh gameplay/visual + tu dong nhan dien Engine, The loai tieng Viet, Diem SteamSpy & Phan loai 18+
const toProxy = (u) => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('/api/img-proxy?')) return u;
  return `/api/img-proxy?url=${encodeURIComponent(u)}`;
};

const normKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const GENRE_VI = {
  'action': 'Hành Động',
  'adventure': 'Phiêu Lưu',
  'rpg': 'Nhập Vai (RPG)',
  'action rpg': 'Nhập Vai Hành Động',
  'jrpg': 'JRPG',
  'strategy': 'Chiến Thuật',
  'simulation': 'Mô Phỏng',
  'indie': 'Indie',
  'casual': 'Giải Trí',
  'sports': 'Thể Thao',
  'racing': 'Đua Xe',
  'horror': 'Kinh Dị',
  'survival': 'Sinh Tồn',
  'visual novel': 'Visual Novel',
  'puzzle': 'Giải Đố',
  'platformer': 'Đi Cảnh',
  'fighting': 'Đối Kháng',
  'shooter': 'Bắn Súng',
  'open-world action': 'Hành Động · Thế Giới Mở',
  'massively multiplayer': 'MMO',
  'free to play': 'Miễn Phí',
  'early access': 'Early Access'
};

function translateGenres(list) {
  if (!Array.isArray(list) || !list.length) return '';
  const out = [];
  for (const raw of list) {
    const k = String(raw || '').trim().toLowerCase();
    const mapped = GENRE_VI[k] || String(raw || '').trim();
    if (mapped && !out.includes(mapped)) out.push(mapped);
    if (out.length >= 2) break;
  }
  return out.join(' · ');
}

function detectEngineFromSteam(data, spyTags, title) {
  const blob = [
    data && data.legal_notice,
    data && data.about_the_game,
    data && data.short_description,
    data && data.pc_requirements && data.pc_requirements.minimum,
    Array.isArray(data && data.developers) ? data.developers.join(' ') : '',
    Array.isArray(data && data.publishers) ? data.publishers.join(' ') : '',
    title
  ].filter(Boolean).join(' ');
  const low = blob.toLowerCase();
  const tagKeys = spyTags && typeof spyTags === 'object' ? Object.keys(spyTags).map((x) => x.toLowerCase()) : [];

  if (tagKeys.includes('rpgmaker') || /rpg\s*maker/i.test(blob)) return 'RPG Maker';
  if (/ren'?py/i.test(blob)) return "Ren'Py";
  if (/kirikiri/i.test(blob)) return 'KiriKiri';
  if (/re\s*engine/i.test(blob) || (low.includes('capcom') && /resident evil|monster hunter|devil may cry 5|dragon'?s dogma 2|kunitsu-gami|street fighter 6|pragmata|onimusha/i.test(low))) return 'RE Engine';
  if (/unreal\s*engine\s*5|\bue\s*5\b/i.test(blob)) return 'UE5';
  if (/unreal\s*engine\s*4|\bue\s*4\b/i.test(blob)) return 'UE4';
  if (/unreal\s*engine|unreal®/i.test(blob)) {
    const rel = String((data && data.release_date && data.release_date.date) || '');
    const yr = (rel.match(/\b(20\d{2})\b/) || [])[1];
    return (yr && Number(yr) >= 2024) ? 'UE5' : 'UE4';
  }
  if (/\bunity\b|made with unity|unity technologies/i.test(blob)) return 'Unity';
  return '';
}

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
  let detectedEngine = '';
  let isNsfw = false;
  let steamReview = '';
  let communityRating = 0;

  // F95Zone Live da tra san toi da 10 anh gameplay/visual tu search-games.js -> giu nguyen 10 anh & bat 18+
  if (source === 'f95zone live') {
    return Response.json(
      { appId: '', screenshots: [], meta: 0, genre: '', engine: '', isNsfw: true, steamReview: '', communityRating: 0 },
      { headers: { 'Cache-Control': 'no-store' } }
    );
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
      if (!genre) genre = isNsfw ? 'Visual Novel · 18+' : 'Visual Novel';
      if (!detectedEngine && preferVndb) detectedEngine = "Ren'Py";
    } catch (_) {}
  };

  try {
    if (preferVndb && !appId) {
      await fetchFromVndb();
    }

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

    if (!screenshots.length && appId) {
      const [ar, spyRes] = await Promise.all([
        fetch(`https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english`, { headers }).catch(() => null),
        fetch(`https://steamspy.com/api.php?request=appdetails&appid=${encodeURIComponent(appId)}`, { headers }).catch(() => null)
      ]);

      let data = null;
      if (ar && ar.ok) {
        const ad = await ar.json();
        const entry = ad && ad[appId];
        if (entry && entry.success && entry.data) {
          data = entry.data;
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
            genre = translateGenres(data.genres.map((g) => g.description));
          }
          const descIds = data.content_descriptors && Array.isArray(data.content_descriptors.ids) ? data.content_descriptors.ids : [];
          if (descIds.includes(3) || descIds.includes(4)) isNsfw = true;
        }
      }

      let spyTags = null;
      if (spyRes && spyRes.ok) {
        try {
          const spy = await spyRes.json();
          spyTags = spy && spy.tags;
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
          if (spyTags && typeof spyTags === 'object') {
            const tLow = Object.keys(spyTags).map((k) => k.toLowerCase());
            if (tLow.some((k) => ['hentai', 'nsfw', 'sexual content', 'adult only', 'eroge'].includes(k))) {
              isNsfw = true;
            }
            if (!genre) {
              const topTags = Object.keys(spyTags).slice(0, 2);
              genre = translateGenres(topTags);
            }
          }
        } catch (_) {}
      }

      detectedEngine = detectEngineFromSteam(data, spyTags, title);
      if (isNsfw && genre && !genre.includes('18+')) genre = `${genre} · 18+`;
    }

    if (!screenshots.length && !preferVndb) {
      await fetchFromVndb();
    }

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
            genre = translateGenres(g.genres.map((x) => x.name));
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
      engine: detectedEngine,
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
