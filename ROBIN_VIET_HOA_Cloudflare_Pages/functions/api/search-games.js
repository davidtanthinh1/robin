// Cloudflare Pages Function: /api/search-games?q=<keyword>
// Nguon runtime live (khong cache, da bo Itch.io):
// 1. Metacritic Full Search (du moi game PC/PS/Xbox/Switch/Co dien/Sap ra mat: Bloodborne, tron bo GTA 1-6, kem Metascore that!)
// 2. Steam Store Live (du moi game PC/Steam)
// 3. VNDB Kana API Runtime (50.000+ Visual Novel & Ren'Py, cap nhat tuc thi, kem anh & co 18+)
// 4. CheapShark & RAWG (neu co RAWG_API_KEY)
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
  const f95Only = url.searchParams.get('f95only') === '1';
  if (q.length < 2) return Response.json({ items: [], f95Only });

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'application/json'
  };

  // Bo loc rac: chi giu lai game goc
  const JUNK_RE = new RegExp(
    [
      '\\b(demo|prologue|playtest|open\\s*beta|closed\\s*beta|trial\\s*version|benchmark|dedicated\\s*server|sdk|mod\\s*tools|rom\\s*hack)\\b',
      '\\b(tradu[çc][ãa]o|traducci[óo]n|traduction|translation|translated|traduzido|portugu[êe]s|espa[ñn]ol|spanish|french|german|russian|turkish|italian|polish|korean|chinese|viet\\s*hoa|việt\\s*hóa)\\b',
      '\\b(pt[\\s-]?br|es[\\s-]?la|zh[\\s-]?cn|zh[\\s-]?tw|ko[\\s-]?kr|ru[\\s-]?ru)\\b',
      '\\b(walkthrough|strategy\\s*guide|cheat\\s*mod|save\\s*file|save\\s*editor|mod\\s*pack|fan\\s*patch|unofficial\\s*patch|android\\s*port|apk\\s*port)\\b',
      '\\b(soundtrack|original\\s*ost|\\bost\\b|art\\s*book|artbook|digital\\s*art|season\\s*pass|character\\s*pass|expansion\\s*pass|\\bdlc\\b|upgrade\\s*pack|starter\\s*pack|cosmetic|costume\\s*pack|skin\\s*pack|weapon\\s*pack|supporter\\s*pack|pre-?order\\s*bonus|wallpaper|comic\\s*book|deluxe\\s*upgrade|collector\'?s?\\s*upgrade)\\b'
    ].join('|'),
    'i'
  );

  const STOP_WORDS = new Set(['the', 'a', 'an', 'of', 'in', 'on', 'at', 'to', 'is', 'my', 'and', 'or', 'for', 'with', 'by']);
  const qTokensAll = q.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const qTokens = qTokensAll.filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  const checkTokens = qTokens.length ? qTokens : qTokensAll.filter((w) => w.length >= 2);

  const isRelevant = (title) => {
    const tLow = String(title || '').toLowerCase();
    if (q.length >= 3 && tLow.includes(q.toLowerCase())) return true;
    if (!checkTokens.length) return true;
    let matched = 0;
    for (const tok of checkTokens) {
      if (tLow.includes(tok)) matched++;
    }
    if (checkTokens.length === 1) return matched === 1;
    return matched >= Math.max(2, Math.ceil(checkTokens.length * 0.6));
  };

  const cleanTitle = (raw) => {
    return decodeEntities(raw)
      .replace(/\s*[\[\(]\s*(v?\d[\d.\w\s-]*|pc\s*\/\s*android|android|mac|linux|final|completed)\s*[\]\)]/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const isBaseGame = (title, skipTitleRel = false) => {
    const t = decodeEntities(title);
    if (!t || t.length < 2) return false;
    if (JUNK_RE.test(t)) return false;
    if (/^[a-z0-9\s:'\-&]+$/i.test(q) && /[\u0400-\u04FF\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/.test(t)) {
      return false;
    }
    if (!skipTitleRel && !isRelevant(t)) return false;
    return true;
  };

  // Merge thong minh: giu lai appId tu Steam nhung bo sung Metascore + nam phat hanh tu Metacritic
  const byKey = new Map();
  const addItem = (it) => {
    const devMatch = Boolean(it && (it.matchedByDev || (it.developer && String(it.developer).toLowerCase().includes(q.toLowerCase()))));
    if (!it || !isBaseGame(it.title, devMatch)) return;
    const cleaned = cleanTitle(it.title);
    if (!isBaseGame(cleaned, devMatch)) return;
    const k = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!k) return;
    const proxiedThumb = toProxy(it.thumb || '');
    const proxiedScreens = Array.isArray(it.screenshots) ? it.screenshots.map(toProxy).filter(Boolean) : [];
    const existing = byKey.get(k);
    if (!existing) {
      byKey.set(k, {
        ...it,
        title: cleaned,
        thumb: proxiedThumb,
        screenshots: proxiedScreens
      });
    } else {
      if (!existing.appId && it.appId) existing.appId = it.appId;
      if (!existing.meta && it.meta) existing.meta = it.meta;
      if (!existing.year && it.year) existing.year = it.year;
      if (!existing.developer && it.developer) existing.developer = it.developer;
      if (!existing.series && it.series) existing.series = it.series;
      if (!existing.communityRating && it.communityRating) existing.communityRating = it.communityRating;
      if ((!existing.genre || existing.genre === 'Steam Game' || existing.genre === 'PC Game') && it.genre) existing.genre = it.genre;
      if (!existing.thumb && proxiedThumb) existing.thumb = proxiedThumb;
      if ((!existing.screenshots || existing.screenshots.length < proxiedScreens.length) && proxiedScreens.length) {
        existing.screenshots = proxiedScreens;
      }
      if (it.isNsfw) existing.isNsfw = true;
    }
  };

  const metaItems = [];
  const steamItems = [];
  const vndbItems = [];
  const rawgItems = [];
  const csItems = [];

  const tasks = [];

  if (!f95Only) {
  // 1. Metacritic Full Search (du Bloodborne, tron bo GTA 1-6, PS/Xbox/Switch/PC, Metascore that!)
  tasks.push((async () => {
    try {
      const r = await fetch(
        `https://backend.metacritic.com/finder/metacritic/search/${encodeURIComponent(q)}/web?offset=0&limit=18&mcoTypeId=13&sortBy=`,
        { headers }
      );
      if (!r.ok) return;
      const d = await r.json();
      const rows = (d && d.data && Array.isArray(d.data.items)) ? d.data.items : [];
      for (const g of rows) {
        if (g.type && g.type !== 'game-title') continue;
        const score = Number(g.criticScoreSummary && g.criticScoreSummary.score) || 0;
        const genres = Array.isArray(g.genres) ? g.genres.map((x) => x.name).filter(Boolean).slice(0, 2).join(' · ') : '';
        const imgObj = Array.isArray(g.images) && g.images[0];
        const cover = (imgObj && imgObj.bucketPath) ? `https://www.metacritic.com/a/img/catalog${imgObj.bucketPath}` : '';
        const metaCompanies = (g.production && Array.isArray(g.production.companies))
          ? g.production.companies.map((c) => c && c.name).filter(Boolean).slice(0, 2).join(', ')
          : (g.developerName || g.publisherName || (Array.isArray(g.companies) ? g.companies.map((c) => (typeof c === 'string' ? c : c && c.name)).filter(Boolean).slice(0, 2).join(', ') : ''));
        metaItems.push({
          title: g.title || '',
          appId: '',
          thumb: cover,
          screenshots: cover ? [cover] : [],
          series: '',
          developer: metaCompanies || '',
          engine: 'Khác',
          genre: genres || 'PC / Console',
          meta: score,
          communityRating: 0,
          steamReview: score > 0 ? `Metascore ${score}` : 'Metacritic',
          year: g.premiereYear ? String(g.premiereYear) : '',
          source: 'Metacritic Live'
        });
      }
    } catch (_) {}
  })());

  // 2. Steam Store Live Search (PC/Steam, ho tro ca dang so it/so nhieu VD: "tales of immortal" -> "Tale of Immortal")
  const qSingular = q.replace(/\b([a-z]{4,})s\b/gi, '$1').trim();
  const steamQueries = [q];
  if (qSingular && qSingular.toLowerCase() !== q.toLowerCase()) steamQueries.push(qSingular);
  for (const sq of steamQueries) {
    tasks.push((async () => {
      try {
        const r = await fetch(
          `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(sq)}&l=english&cc=US`,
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
  }

  // 3. VNDB Kana API Runtime (50.000+ Visual Novel & Ren'Py, cap nhat truc tiep tuc thi, kem 7-10 anh & co 18+)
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
          results: 12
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
            if (screens.length >= 15) break;
          }
        }
        const dev = (Array.isArray(g.developers) && g.developers[0] && g.developers[0].name) ? g.developers[0].name : '';
        const star5 = g.rating ? Math.round((Number(g.rating) / 10) * 10) / 10 : 0;
        vndbItems.push({
          title: g.title || '',
          thumb: (g.image && g.image.url) ? g.image.url : '',
          screenshots: screens,
          series: dev,
          engine: 'Khác',
          genre: 'Visual Novel',
          meta: 0,
          communityRating: star5,
          steamReview: star5 > 0 ? `★ ${star5}/5 VNDB` : 'VNDB Live',
          year: g.released ? String(g.released).slice(0, 4) : '',
          isNsfw: true,
          source: 'VNDB Live'
        });
      }
    } catch (_) {}
  })());

  } // end if (!f95Only) for Metacritic/Steam/VNDB

  const f95Items = [];

  // 3b. F95Zone Live API (chay voi F95_COOKIE hoac khi bat che do chi tim F95Zone)
  if ((env && env.F95_COOKIE) || f95Only) {
    tasks.push((async () => {
      try {
        const F95_PREFIX_MAP = {
          13: "Ren'Py",
          2: 'RPG Maker',
          3: 'Unity',
          14: 'UE4',
          1: 'Khác',
          7: 'Khác',
          30: 'Unity'
        };
        const mapF95Engine = (prefixes) => {
          const arr = Array.isArray(prefixes) ? prefixes : [prefixes];
          for (const p of arr) {
            const num = Number(p);
            if (!Number.isNaN(num) && F95_PREFIX_MAP[num]) return F95_PREFIX_MAP[num];
            const s = String(p || '').toLowerCase();
            if (s.includes('ren')) return "Ren'Py";
            if (s.includes('rpgm') || s.includes('rpg maker')) return 'RPG Maker';
            if (s.includes('unity')) return 'Unity';
            if (s.includes('ue5') || s.includes('unreal engine 5')) return 'UE5';
            if (s.includes('ue4') || s.includes('unreal engine 4')) return 'UE4';
            if (s.includes('unreal')) return 'Unreal Engine';
            if (s.includes('ue4')) return 'UE4';
          }
          return "Ren'Py";
        };
        const normF95Img = (u) => {
          if (!u || typeof u !== 'string') return '';
          if (u.startsWith('http://') || u.startsWith('https://')) return u.replace(/https?:\/\/preview\.f95zone\.to\//i, 'https://attachments.f95zone.to/').replace('/thumb/', '/');
          if (u.startsWith('//')) return 'https:' + u;
          return 'https://attachments.f95zone.to' + (u.startsWith('/') ? u : '/' + u);
        };
        const f95Headers = {
          ...headers,
          'Referer': 'https://f95zone.to/sam/latest_alpha/'
        };
        if (env && env.F95_COOKIE) {
          const rawC = String(env.F95_COOKIE).trim();
          f95Headers['Cookie'] = rawC.includes('=') ? rawC : `xf_user=${rawC}`;
        }
        const f95Rows = f95Only ? 30 : 12;
        const r = await fetch(
          `https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&search=${encodeURIComponent(q)}&rows=${f95Rows}&sort=likes`,
          { headers: f95Headers }
        );
        if (!r.ok) return;
        const d = await r.json();
        const rows = (d && d.msg && Array.isArray(d.msg.data)) ? d.msg.data : [];
        for (const g of rows) {
          const rating = Number(g.rating) || 0;
          const likes = Number(g.likes) || 0;
          const views = Number(g.views) || 0;
          const fmtV = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : (n >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : n.toLocaleString('en-US'));
          const f95StatStr = [likes > 0 ? `${likes.toLocaleString('en-US')} thích` : '', views > 0 ? `${fmtV(views)} xem` : ''].filter(Boolean).join(' · ');
          const prefixArr = Array.isArray(g.prefixes) ? g.prefixes : [];
          const eng = mapF95Engine(prefixArr);
          const cover = normF95Img(g.cover || '');
          const screens = [];
          if (cover) screens.push(cover);
          if (Array.isArray(g.screens)) {
            for (const sc of g.screens) {
              const full = normF95Img(sc);
              if (full && !screens.includes(full)) screens.push(full);
              if (screens.length >= 15) break;
            }
          }
          f95Items.push({
            title: g.title || '',
            thumb: cover,
            screenshots: screens,
            series: g.creator || '',
            engine: eng,
            genre: (Array.isArray(g.tags) ? g.tags.filter((t) => typeof t === 'string' && isNaN(Number(t))).slice(0, 2).join(' · ') : '') || 'Visual Novel · 18+',
            meta: 0,
            communityRating: rating > 0 ? Math.round(rating * 10) / 10 : 0,
            steamReview: f95StatStr ? `${f95StatStr} F95` : 'F95Zone Live',
            year: '',
            isNsfw: true,
            gameVersion: [g.version ? String(g.version).trim() : '', g.date ? `Cập nhật ${String(g.date).trim()}` : ''].filter(Boolean).join(' · '),
            storeUrl: g.thread_id ? `https://f95zone.to/threads/${g.thread_id}/` : '',
            matchedByDev: true,
            source: 'F95Zone Live'
          });
        }
      } catch (_) {}
    })());
  }

  if (!f95Only) {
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
              if (screens.length >= 15) break;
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
        `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(q)}&limit=12`,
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

  // 6. Tim theo ten Dev / Studio tren Steam (Developer & Publisher, sap xep tu moi nhat)
  tasks.push((async () => {
    try {
      const parseSteamHtmlRows = (htmlStr, roleLabel, devLabel, isDevHit = true) => {
        if (!htmlStr) return;
        const blockRe = /<a[^>]+data-ds-appid="(\d+)(?:,\d+)*"[^>]*>[\s\S]*?<\/a>/gi;
        let m;
        let cnt = 0;
        while ((m = blockRe.exec(htmlStr)) !== null && cnt < 30) {
          const aid = m[1];
          const block = m[0];
          const tm = block.match(/<span class="title">([\s\S]*?)<\/span>/i);
          if (!tm) continue;
          const tName = decodeEntities(tm[1].replace(/<[^>]+>/g, '').trim());
          if (!tName || JUNK_RE.test(tName)) continue;
          const rm = block.match(/<div class="col search_released[^>]*>([\s\S]*?)<\/div>/i);
          const relRaw = rm ? decodeEntities(rm[1].replace(/<[^>]+>/g, '').trim()) : '';
          const ym = relRaw.match(/\b(19[7-9]\d|20\d{2})\b/);
          const revM = block.match(/data-tooltip-html="([^"]+)"/i);
          let steamRevStr = devLabel ? `${roleLabel}: ${devLabel}` : 'Steam Store';
          if (revM) {
            const pctM = revM[1].match(/(\d+)%/);
            if (pctM) steamRevStr = `${pctM[1]}% tích cực Steam`;
          }
          steamItems.push({
            title: tName,
            appId: aid,
            thumb: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${aid}/header.jpg`,
            series: devLabel || '',
            developer: devLabel || '',
            engine: 'Khác',
            genre: 'Steam Game',
            meta: 0,
            communityRating: 0,
            steamReview: steamRevStr,
            year: ym ? ym[1] : '',
            matchedByDev: isDevHit,
            source: 'Steam Live'
          });
          cnt++;
        }
      };
      // Steam developer=/publisher= la case-sensitive (VD: "ATLUS" khac "atlus"), nen thu ca ban goc + Title Case + UPPERCASE + term=
      const qTitle = q.replace(/\b([a-z])/g, (ch) => ch.toUpperCase());
      const qUpper = q.toUpperCase();
      const caseVariants = Array.from(new Set([q, qTitle, qUpper]));
      const steamUrls = [];
      for (const v of caseVariants) {
        steamUrls.push({ url: `https://store.steampowered.com/search/results/?query&start=0&count=30&dynamic_data=&category1=998&developer=${encodeURIComponent(v)}&infinite=1&cc=US&l=english`, role: 'Dev', dev: v, isDev: true });
      }
      for (const v of Array.from(new Set([qTitle, qUpper]))) {
        steamUrls.push({ url: `https://store.steampowered.com/search/results/?query&start=0&count=25&dynamic_data=&category1=998&publisher=${encodeURIComponent(v)}&infinite=1&cc=US&l=english`, role: 'Studio', dev: v, isDev: true });
      }
      // Kem them term= (khong phan biet hoa thuong, tim ca Dev/Publisher/Franchise nhu Catherine Classic cua ATLUS)
      steamUrls.push({ url: `https://store.steampowered.com/search/results/?term=${encodeURIComponent(q)}&start=0&count=25&dynamic_data=&category1=998&infinite=1&cc=US&l=english`, role: 'Steam', dev: '', isDev: true });

      const steamResList = await Promise.all(
        steamUrls.map((cfg) => fetch(cfg.url, { headers }).then((r) => (r && r.ok ? r.json() : null)).catch(() => null))
      );
      steamResList.forEach((dd, i) => {
        if (dd && dd.results_html) {
          const cfg = steamUrls[i];
          parseSteamHtmlRows(dd.results_html, cfg.role, cfg.dev, cfg.isDev);
        }
      });
    } catch (_) {}
  })());

  // 7. Tim theo ten Dev / Studio tren VNDB (Producer/Developer)
  tasks.push((async () => {
    try {
      const r = await fetch('https://api.vndb.org/kana/vn', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': headers['User-Agent']
        },
        body: JSON.stringify({
          filters: ['developer', '=', ['search', '=', q]],
          fields: 'title,rating,released,image.url,image.sexual,screenshots.url,screenshots.sexual,developers.name',
          sort: 'votecount',
          reverse: true,
          results: 15
        })
      });
      if (!r.ok) return;
      const d = await r.json();
      const rows = (d && Array.isArray(d.results)) ? d.results : [];
      for (const vn of rows) {
        if (!vn || !vn.title) continue;
        const scs = [];
        if (vn.image && vn.image.url) scs.push(toProxy(vn.image.url));
        if (Array.isArray(vn.screenshots)) {
          for (const sc of vn.screenshots) {
            if (sc && sc.url) scs.push(toProxy(sc.url));
            if (scs.length >= 15) break;
          }
        }
        const is18 = (vn.image && Number(vn.image.sexual) >= 0.5)
          || (Array.isArray(vn.screenshots) && vn.screenshots.some((sc) => Number(sc.sexual) >= 0.5));
        const devName = Array.isArray(vn.developers) && vn.developers.length
          ? vn.developers.map((x) => x.name).filter(Boolean).slice(0, 2).join(', ')
          : q;
        const ym = String(vn.released || '').match(/\b(19[7-9]\d|20\d{2})\b/);
        vndbItems.push({
          title: vn.title,
          appId: '',
          thumb: scs[0] || '',
          screenshots: scs,
          series: devName,
          developer: devName,
          engine: 'Khác',
          genre: is18 ? 'Visual Novel · 18+' : 'Visual Novel',
          meta: 0,
          communityRating: vn.rating ? Math.min(10, Math.round((Number(vn.rating) / 10) * 10) / 10) : 0,
          steamReview: devName ? `Dev: ${devName}` : 'VNDB Live',
          year: ym ? ym[1] : '',
          isNsfw: is18,
          matchedByDev: true,
          source: 'VNDB Live'
        });
      }
    } catch (_) {}
  })());

  } // end if (!f95Only) for RAWG/CheapShark/SteamDev/VNDBDev

  // 8. Tim theo ten Creator / Dev tren F95Zone (VD: go "Caribdis" ra tron bo Eternum, Once in a Lifetime...)
  if ((env && env.F95_COOKIE) || f95Only) {
    tasks.push((async () => {
      try {
        const rawC8 = (env && env.F95_COOKIE) ? String(env.F95_COOKIE).trim() : '';
        const cookieVal = rawC8 ? (rawC8.includes('=') ? rawC8 : `xf_user=${rawC8}`) : '';
        const normF95 = (u) => {
          if (!u || typeof u !== 'string') return '';
          if (u.startsWith('http://') || u.startsWith('https://')) return u.replace(/https?:\/\/preview\.f95zone\.to\//i, 'https://attachments.f95zone.to/').replace('/thumb/', '/');
          if (u.startsWith('//')) return 'https:' + u;
          return 'https://attachments.f95zone.to' + (u.startsWith('/') ? u : '/' + u);
        };
        const r = await fetch(
          `https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&creator=${encodeURIComponent(q)}&rows=14&sort=likes`,
          {
            headers: {
              ...headers,
              'Referer': 'https://f95zone.to/sam/latest_alpha/',
              ...(cookieVal ? { 'Cookie': cookieVal } : {})
            }
          }
        );
        if (!r.ok) return;
        const d = await r.json();
        const rows = (d && d.msg && Array.isArray(d.msg.data)) ? d.msg.data : [];
        for (const g of rows) {
          if (!g || !g.title) continue;
          const cover = normF95(g.cover || '');
          const screens = [];
          if (cover) screens.push(toProxy(cover));
          if (Array.isArray(g.screens)) {
            for (const sc of g.screens) {
              const full = normF95(sc);
              if (full) {
                const px = toProxy(full);
                if (!screens.includes(px)) screens.push(px);
              }
              if (screens.length >= 15) break;
            }
          }
          const rating = Number(g.rating) || 0;
          const likes = Number(g.likes) || 0;
          const views = Number(g.views) || 0;
          const fmtV = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : (n >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : n.toLocaleString('en-US'));
          const f95StatStr = [likes > 0 ? `${likes.toLocaleString('en-US')} thích` : '', views > 0 ? `${fmtV(views)} xem` : ''].filter(Boolean).join(' · ');
          const ym = String(g.date || '').match(/\b(19[7-9]\d|20\d{2})\b/);
          f95Items.push({
            title: g.title,
            appId: '',
            thumb: cover ? toProxy(cover) : '',
            screenshots: screens,
            series: g.creator || q,
            developer: g.creator || q,
            engine: 'Khác',
            genre: (Array.isArray(g.tags) ? g.tags.filter((t) => typeof t === 'string' && isNaN(Number(t))).slice(0, 3).join(' · ') : '') || 'Visual Novel · 18+',
            meta: 0,
            communityRating: rating > 0 ? Math.round(rating * 10) / 10 : 0,
            steamReview: f95StatStr ? `${f95StatStr} F95` : `Dev: ${g.creator || q}`,
            year: ym ? ym[1] : '',
            isNsfw: true,
            gameVersion: [g.version ? String(g.version).trim() : '', g.date ? `Cập nhật ${String(g.date).trim()}` : ''].filter(Boolean).join(' · '),
            storeUrl: g.thread_id ? `https://f95zone.to/threads/${g.thread_id}/` : '',
            source: 'F95Zone Live'
          });
        }
      } catch (_) {}
    })());
  }

  await Promise.allSettled(tasks);

  // Merge: Steam truoc de lay appId -> Metacritic bo sung game console/co dien/Metascore -> VNDB -> RAWG -> CheapShark
  const mergeLists = f95Only ? [f95Items] : [f95Items, steamItems, metaItems, vndbItems, rawgItems, csItems];
  for (const list of mergeLists) {
    for (const it of list) addItem(it);
  }

  const maxValidYear = new Date().getFullYear() + 2;
  const parseCleanYear = (it) => {
    const raw = String((it && (it.year || it.releaseDate)) || '');
    const m = raw.match(/\b(19[7-9]\d|20\d{2})\b/);
    if (!m) return 0;
    const y = Number(m[1]);
    return (y >= 1975 && y <= maxValidYear) ? y : 0;
  };
  const results = Array.from(byKey.values()).map((it) => {
    const cy = parseCleanYear(it);
    if (it.year && !cy) it.year = '';
    return it;
  });
  const qNorm = q.toLowerCase().trim();
  const qSingNorm = qSingular.toLowerCase().trim();
  results.sort((a, b) => {
    const an = a.title.toLowerCase();
    const bn = b.title.toLowerCase();
    const aExact = (an === qNorm || an === qSingNorm) ? 1 : 0;
    const bExact = (bn === qNorm || bn === qSingNorm) ? 1 : 0;
    if (bExact !== aExact) return bExact - aExact;
    const aYear = parseCleanYear(a);
    const bYear = parseCleanYear(b);
    if (bYear !== aYear) return bYear - aYear;
    const aRel = (an.includes(qNorm) || an.includes(qSingNorm)) ? 1 : 0;
    const bRel = (bn.includes(qNorm) || bn.includes(qSingNorm)) ? 1 : 0;
    if (bRel !== aRel) return bRel - aRel;
    const aScore = (a.meta || 0) + (a.communityRating || 0) * 18;
    const bScore = (b.meta || 0) + (b.communityRating || 0) * 18;
    return bScore - aScore;
  });

  const topItems = results.slice(0, 40);
  // Bo sung ten Dev/Studio cho toi da 8 game Steam top dau chua co developer (chi ~80 bytes/app, timeout 900ms)
  const needDev = topItems.filter((it) => it && it.appId && !it.developer).slice(0, 8);
  if (needDev.length) {
    await Promise.allSettled(needDev.map(async (it) => {
      try {
        const ctrl = new AbortController();
        const tm = setTimeout(() => ctrl.abort(), 900);
        const r = await fetch(
          `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(it.appId)}&filters=developers`,
          { headers, signal: ctrl.signal }
        );
        clearTimeout(tm);
        if (!r.ok) return;
        const j = await r.json();
        const devs = j && j[it.appId] && j[it.appId].success && j[it.appId].data && j[it.appId].data.developers;
        if (Array.isArray(devs) && devs.length) {
          it.developer = devs.filter(Boolean).slice(0, 2).join(', ');
        }
      } catch (_) {}
    }));
  }

  return Response.json(
    { items: topItems, f95Only, f95CookieConfigured: !!(env && env.F95_COOKIE) },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
