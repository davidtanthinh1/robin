// Cloudflare Pages Function: /api/search-games?q=<keyword>
// Lay kho game day du tu Steam Store (20 ket qua), F95Zone (kem screens + thang 5 sao), Itch.io, CheapShark & RAWG (neu co RAWG_API_KEY)
export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  if (q.length < 2) return Response.json({ items: [] });

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/html'
  };

  const results = [];
  const seen = new Set();
  const addItem = (it) => {
    const k = (it.title || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!k || seen.has(k)) return;
    seen.add(k);
    results.push(it);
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

  // 1. Steam Store Search (lay toi da 20 game PC day du cac phan trong series)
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

  // 2. F95Zone Latest Data API (Ren'Py, RPGM, Unity, Others — kem anh screens & thang 5 sao F95)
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
          source: 'F95Zone Live'
        });
      }
    } catch (_) {}
  })());

  // 3. Itch.io Live Search (Indie / Ren'Py)
  tasks.push((async () => {
    try {
      const r = await fetch(
        `https://itch.io/search?q=${encodeURIComponent(q)}&classification=game`,
        { headers }
      );
      if (!r.ok) return;
      const html = await r.text();
      const blocks = html.split('class="game_cell ').slice(1, 9);
      for (const b of blocks) {
        const titleM = b.match(/class="title game_link"[^>]*>([^<]+)</);
        if (!titleM) continue;
        const title = titleM[1].replace(/&amp;/g, '&').replace(/&#039;/g, "'").replace(/&quot;/g, '"').trim();
        const thumbM = b.match(/data-lazy_src="(https?:\/\/[^"]+)"/) || b.match(/src="(https?:\/\/img\.itch\.zone[^"]+)"/);
        const genreM = b.match(/class="game_genre">([^<]+)</);
        const authorM = b.match(/class="game_author"[^>]*><a[^>]*>([^<]+)</);
        const isRenpy = /ren'?py|visual novel/i.test(b);
        itchItems.push({
          title,
          thumb: thumbM ? thumbM[1] : '',
          screenshots: thumbM ? [thumbM[1]] : [],
          series: authorM ? authorM[1].trim() : '',
          engine: isRenpy ? "Ren'Py" : 'Indie',
          genre: genreM ? genreM[1].trim() : 'Indie · Itch.io',
          meta: 0,
          communityRating: 0,
          steamReview: 'Itch.io Community',
          year: '',
          source: 'Itch.io Live'
        });
      }
    } catch (_) {}
  })());

  // 4. RAWG.io (850.000+ game — tu dong kich hoat neu ban them bien moi truong RAWG_API_KEY)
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

  // 5. CheapShark bo sung them kho PC game cu/moi (co san steamAppID de lay 7-10 anh)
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

  // Sap xep uu tien: Steam -> RAWG -> F95Zone -> Itch.io -> CheapShark
  for (const list of [steamItems, rawgItems, f95Items, itchItems, csItems]) {
    for (const it of list) addItem(it);
  }

  return Response.json(
    { items: results.slice(0, 30) },
    {
      headers: {
        'Cache-Control': 'public, max-age=300'
      }
    }
  );
}
