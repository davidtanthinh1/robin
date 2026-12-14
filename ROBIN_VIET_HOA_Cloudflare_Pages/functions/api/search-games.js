// Cloudflare Pages Function: /api/search-games?q=<keyword>
// Chi lay GAME GOC khop dung ten (loc sach ban dich fan, Demo, DLC, OST, Mod va ket qua rac khong lien quan)
const toProxy = (u) => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('/api/img-proxy?')) return u;
  return `/api/img-proxy?url=${encodeURIComponent(u)}`;
};

const decodeEntities = (s) => String(s || '')
  .replace(/&amp;/g, '&')
  .replace(/&#0*39;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/&mdash;|&#8212;/g, '—')
  .replace(/&ndash;|&#8211;/g, '–')
  .replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .trim();

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  if (q.length < 2) return Response.json({ items: [] });

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/html'
  };

  // 1. Bo loc rac: chi giu lai game goc
  const JUNK_RE = new RegExp(
    [
      '\\b(demo|prologue|playtest|open\\s*beta|closed\\s*beta|trial\\s*version|benchmark|dedicated\\s*server|sdk|mod\\s*tools|rom\\s*hack)\\b',
      '\\b(tradu[çc][ãa]o|traducci[óo]n|traduction|translation|translated|traduzido|portugu[êe]s|espa[ñn]ol|spanish|french|german|russian|turkish|italian|polish|korean|chinese|viet\\s*hoa|việt\\s*hóa|bahasa|indonesian|thai|arabic)\\b',
      '\\b(pt[\\s-]?br|es[\\s-]?la|zh[\\s-]?cn|zh[\\s-]?tw|ko[\\s-]?kr|ru[\\s-]?ru)\\b',
      '[\\(\\[\\-–—]\\s*(pt[\\s-]?br|br|es|esp|ru|fr|de|it|pl|tr|kr|cn|vn|mod|cheat|patch|walkthrough|guide)\\s*[\\)\\]]?$',
      '\\b(walkthrough|strategy\\s*guide|cheat\\s*mod|save\\s*file|save\\s*editor|mod\\s*pack|fan\\s*patch|unofficial\\s*patch|android\\s*port|apk\\s*port|compressed\\s*version)\\b',
      '\\b(soundtrack|original\\s*ost|\\bost\\b|art\\s*book|artbook|digital\\s*art|season\\s*pass|character\\s*pass|expansion\\s*pass|\\bdlc\\b|upgrade\\s*pack|starter\\s*pack|cosmetic|costume\\s*pack|skin\\s*pack|weapon\\s*pack|supporter\\s*pack|pre-?order\\s*bonus|wallpaper|comic\\s*book|deluxe\\s*upgrade|collector\'?s?\\s*upgrade)\\b'
    ].join('|'),
    'i'
  );

  // 2. Kiem tra muc do lien quan: loai bo ket qua khong chua tu khoa (nhu "capybara on a skateboard")
  const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'is', 'my', 'and', 'or', 'for', 'with', 'by']);
  const qTokensAll = q.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const qTokens = qTokensAll.filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  const checkTokens = qTokens.length ? qTokens : qTokensAll.filter((w) => w.length >= 2);

  const isRelevant = (title) => {
    const tLow = String(title || '').toLowerCase();
    if (q.length >= 4 && tLow.includes(q.toLowerCase())) return true;
    if (!checkTokens.length) return true;
    let matched = 0;
    for (const tok of checkTokens) {
      if (tLow.includes(tok)) matched++;
    }
    if (checkTokens.length === 1) return matched === 1;
    // Voi cum tu dai (>= 2 tu quan trong), bat buoc khop it nhat 60% so tu (hoac >= 2 tu)
    return matched >= Math.max(2, Math.ceil(checkTokens.length * 0.6));
  };

  const cleanTitle = (raw) => {
    return decodeEntities(raw)
      .replace(/\s*[\[\(]\s*(v?\d[\d.\w\s-]*|pc\s*\/\s*android|android|mac|linux|final|completed|ch\.?\s*\d+|ep\.?\s*\d+|season\s*\d+)\s*[\]\)]/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const isBaseGame = (title) => {
    const t = decodeEntities(title);
    if (!t || t.length < 2) return false;
    if (JUNK_RE.test(t)) return false;
    if (/^[a-z0-9\s:'\-&]+$/i.test(q) && /[\u0400-\u04FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/.test(t)) {
      return false;
    }
    if (!isRelevant(t)) return false;
    return true;
  };

  const results = [];
  const seen = new Set();
  const addItem = (it) => {
    if (!it || !isBaseGame(it.title)) return;
    const cleaned = cleanTitle(it.title);
    if (!isBaseGame(cleaned)) return;
    const k = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!k || seen.has(k)) return;
    seen.add(k);
    results.push({
      ...it,
      title: cleaned,
      thumb: toProxy(it.thumb || ''),
      screenshots: Array.isArray(it.screenshots) ? it.screenshots.map(toProxy).filter(Boolean) : []
    });
  };

  const mapEngine = (raw) => {
    const s = String(raw || '').toLowerCase();
    if (s.includes('ren')) return "Ren'Py";
    if (s.includes('rpgm') || s.includes('rpg maker')) return 'RPG Maker';
    if (s.includes('unity')) return 'Unity';
    if (s.includes('unreal') || s.includes('ue5')) return 'UE5';
    if (s.includes('ue4')) return 'UE4';
    return raw || 'Khác';
  };

  const normF95Img = (u) => {
    if (!u || typeof u !== 'string') return '';
    if (u.startsWith('http://') || u.startsWith('https://')) return u;
    if (u.startsWith('//')) return 'https:' + u;
    return 'https://attachments.f95zone.to' + (u.startsWith('/') ? u : '/' + u);
  };

  const steamItems = [];
  const f95Items = [];
  const itchItems = [];
  const rawgItems = [];
  const csItems = [];

  const tasks = [];
  const vndbItems = [];

  // 2b. VNDB Kana API (50.000+ Visual Novel / Ren'Py / Indie — khong bao gio lan ban dich fan, kem anh + diem danh gia)
  tasks.push((async () => {
    try {
      const r = await fetch('https://api.vndb.org/kana/vn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': headers['User-Agent']
        },
        body: JSON.stringify({
          filters: ['search', '=', q],
          fields: 'title,rating,released,image.url,image.sexual,screenshots.url,screenshots.sexual,developers.name',
          results: 10
        })
      });
      if (!r.ok) return;
      const d = await r.json();
      const rows = (d && Array.isArray(d.results)) ? d.results : [];
      for (const g of rows) {
        const screens = [];
        if (g.image && g.image.url) screens.push(g.image.url);
        if (Array.isArray(g.screenshots)) {
          for (const sc of g.screenshots) {
            if (sc.url && !screens.includes(sc.url)) screens.push(sc.url);
            if (screens.length >= 10) break;
          }
        }
        const dev = (Array.isArray(g.developers) && g.developers[0] && g.developers[0].name) ? g.developers[0].name : '';
        const star5 = g.rating ? Math.round((Number(g.rating) / 20) * 10) / 10 : 0;
        vndbItems.push({
          title: g.title || '',
          thumb: (g.image && g.image.url) ? g.image.url : '',
          screenshots: screens,
          series: dev,
          engine: "Ren'Py",
          genre: 'Visual Novel',
          meta: 0,
          communityRating: star5,
          steamReview: star5 > 0 ? `★ ${star5}/5 VNDB` : 'VNDB Catalog',
          year: g.released ? String(g.released).slice(0, 4) : '',
          isNsfw: true,
          source: 'VNDB Live'
        });
      }
    } catch (_) {}
  })());


  // 1. Steam Store Search
  tasks.push((async () => {
    try {
      const r = await fetch(
        `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&l=english&cc=US`,
        { headers }
      );
      if (!r.ok) return;
      const d = await r.json();
      const items = (d && Array.isArray(d.items)) ? d.items.slice(0, 20) : [];
      for (const g of items) {
        if (g.type && g.type !== 'app') continue;
        const meta = Number(g.metascore) || 0;
        steamItems.push({
          title: g.name || '',
          appId: g.id ? String(g.id) : '',
          thumb: g.tiny_image || '',
          series: '',
          engine: 'Khác',
          genre: 'Steam Game',
          meta,
          communityRating: 0,
          steamReview: meta > 0 ? `Metascore ${meta}` : 'Steam Store',
          year: '',
          source: 'Steam Live'
        });
      }
    } catch (_) {}
  })());

  // 2. F95Zone Latest Data API
  tasks.push((async () => {
    try {
      const r = await fetch(
        `https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&search=${encodeURIComponent(q)}&rows=10&sort=likes`,
        { headers: { ...headers, 'Referer': 'https://f95zone.to/sam/latest_alpha/' } }
      );
      if (!r.ok) return;
      const d = await r.json();
      const rows = (d && d.msg && Array.isArray(d.msg.data)) ? d.msg.data : [];
      for (const g of rows) {
        const rating = Number(g.rating) || 0;
        const likes = Number(g.likes) || 0;
        const prefixArr = Array.isArray(g.prefixes) ? g.prefixes : [];
        const eng = mapEngine(prefixArr[0] || "Ren'Py");
        const cover = normF95Img(g.cover || '');
        const screens = [];
        if (cover) screens.push(cover);
        if (Array.isArray(g.screens)) {
          for (const sc of g.screens) {
            const full = normF95Img(sc);
            if (full && !screens.includes(full)) screens.push(full);
            if (screens.length >= 10) break;
          }
        }
        f95Items.push({
          title: g.title || '',
          thumb: cover,
          screenshots: screens,
          series: g.creator || '',
          engine: eng,
          genre: (Array.isArray(g.tags) ? g.tags.slice(0, 2).join(' · ') : '') || 'Visual Novel / Indie',
          meta: 0,
          communityRating: rating > 0 ? Math.round(rating * 10) / 10 : 0,
          steamReview: likes > 0 ? `${likes.toLocaleString('en-US')} lượt thích F95` : 'F95Zone',
          year: '',
          isNsfw: true,
          source: 'F95Zone Live'
        });
      }
    } catch (_) {}
  })());

  // 3. Itch.io Live Search
  tasks.push((async () => {
    try {
      const r = await fetch(
        `https://itch.io/search?q=${encodeURIComponent(q)}&classification=game`,
        { headers }
      );
      if (!r.ok) return;
      const html = await r.text();
      const blocks = html.split('class="game_cell ').slice(1, 16);
      for (const b of blocks) {
        const titleM = b.match(/class="title game_link"[^>]*>([^<]+)</);
        if (!titleM) continue;
        const title = decodeEntities(titleM[1]);
        const thumbM = b.match(/data-lazy_src="(https?:\/\/[^"]+)"/) || b.match(/src="(https?:\/\/img\.itch\.zone[^"]+)"/);
        const genreM = b.match(/class="game_genre">([^<]+)</);
        const authorM = b.match(/class="game_author"[^>]*><a[^>]*>([^<]+)</);
        const isRenpy = /ren'?py|visual novel/i.test(b);
        itchItems.push({
          title,
          thumb: thumbM ? thumbM[1] : '',
          screenshots: thumbM ? [thumbM[1]] : [],
          series: authorM ? decodeEntities(authorM[1]) : '',
          engine: isRenpy ? "Ren'Py" : 'Indie',
          genre: genreM ? decodeEntities(genreM[1]) : 'Indie · Itch.io',
          meta: 0,
          communityRating: 0,
          steamReview: 'Itch.io Community',
          year: '',
          source: 'Itch.io Live'
        });
      }
    } catch (_) {}
  })());

  // 4. RAWG.io (neu co RAWG_API_KEY)
  if (env && env.RAWG_API_KEY) {
    tasks.push((async () => {
      try {
        const r = await fetch(
          `https://api.rawg.io/api/games?key=${encodeURIComponent(env.RAWG_API_KEY)}&search=${encodeURIComponent(q)}&page_size=12`,
          { headers }
        );
        if (!r.ok) return;
        const d = await r.json();
        const rows = (d && Array.isArray(d.results)) ? d.results : [];
        for (const g of rows) {
          const screens = [];
          if (g.background_image) screens.push(g.background_image);
          if (Array.isArray(g.short_screenshots)) {
            for (const sc of g.short_screenshots) {
              if (sc.image && !screens.includes(sc.image)) screens.push(sc.image);
              if (screens.length >= 10) break;
            }
          }
          rawgItems.push({
            title: g.name || '',
            thumb: g.background_image || '',
            screenshots: screens,
            series: '',
            engine: 'Khác',
            genre: (Array.isArray(g.genres) ? g.genres.slice(0, 2).map((x) => x.name).join(' · ') : '') || 'PC Game',
            meta: Number(g.metacritic) || 0,
            communityRating: Number(g.rating) ? Math.round(Number(g.rating) * 10) / 10 : 0,
            steamReview: g.metacritic ? `Metascore ${g.metacritic}` : 'RAWG Database',
            year: g.released ? String(g.released).slice(0, 4) : '',
            source: 'RAWG Live'
          });
        }
      } catch (_) {}
    })());
  }

  // 5. CheapShark bo sung kho PC game cu/moi
  tasks.push((async () => {
    try {
      const r = await fetch(
        `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(q)}&limit=15`,
        { headers }
      );
      if (!r.ok) return;
      const rows = await r.json();
      if (!Array.isArray(rows)) return;
      for (const g of rows) {
        csItems.push({
          title: g.external || '',
          appId: g.steamAppID ? String(g.steamAppID) : '',
          thumb: g.thumb || '',
          series: '',
          engine: 'Khác',
          genre: 'PC Game',
          meta: 0,
          communityRating: 0,
          steamReview: g.steamAppID ? 'Steam PC' : 'PC Catalog',
          year: '',
          source: 'PC Live'
        });
      }
    } catch (_) {}
  })());

  await Promise.allSettled(tasks);

  for (const list of [vndbItems, f95Items, steamItems, rawgItems, itchItems, csItems]) {
    for (const it of list) addItem(it);
  }

  const qNorm = q.toLowerCase().trim();
  results.sort((a, b) => {
    const an = a.title.toLowerCase();
    const bn = b.title.toLowerCase();
    const aExact = an === qNorm ? 3 : (an.startsWith(qNorm) ? 2 : (an.includes(qNorm) ? 1 : 0));
    const bExact = bn === qNorm ? 3 : (bn.startsWith(qNorm) ? 2 : (bn.includes(qNorm) ? 1 : 0));
    if (bExact !== aExact) return bExact - aExact;
    const aScore = (a.meta || 0) + (a.communityRating || 0) * 18;
    const bScore = (b.meta || 0) + (b.communityRating || 0) * 18;
    return bScore - aScore;
  });

  return Response.json(
    { items: results.slice(0, 12) },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
