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


// Cached live F95Zone tag & prefix maps (parsed from /sam/latest_alpha/, cached 6h in Worker RAM)
const OFFICIAL_F95_ENGINES = [
  'ADRIFT', 'Flash', 'Godot', 'HTML', 'Java', 'Others', 'QSP', 'RAGS',
  'RPGM', "Ren'Py", 'Tads', 'Unity', 'Unreal Engine', 'WebGL', 'Wolf RPG'
];
const _F95_UPPER_TAGS = {
  '3dcg': '3DCG', '2dcg': '2DCG', '2d game': '2D Game', '3d game': '3D Game',
  'milf': 'MILF', 'dilf': 'DILF', 'bdsm': 'BDSM', 'ntr': 'NTR', 'rpg': 'RPG',
  'pov': 'POV', 'ai cg': 'AI CG', 'futa/trans': 'Futa/Trans',
  'futa/trans protagonist': 'Futa/Trans Protagonist', 'sci-fi': 'Sci-Fi'
};
function prettyF95Tag(s) {
  const low = String(s || '').trim().toLowerCase();
  if (!low) return '';
  if (_F95_UPPER_TAGS[low]) return _F95_UPPER_TAGS[low];
  return low.replace(/(^|[\s\/-])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase());
}
function normalizeF95EngineName(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'adrift' || s.includes('adrift')) return 'ADRIFT';
  if (s === 'flash' || s.includes('flash')) return 'Flash';
  if (s === 'godot' || s.includes('godot')) return 'Godot';
  if (s === 'html' || s === 'html5' || s.includes('html')) return 'HTML';
  if (s === 'java' || s.includes('java')) return 'Java';
  if (s === 'qsp' || s.includes('qsp')) return 'QSP';
  if (s === 'rags' || s.includes('rags')) return 'RAGS';
  if (s === 'rpgm' || s.includes('rpgm') || s.includes('rpg maker')) return 'RPGM';
  if (s === "ren'py" || s === 'renpy' || s.includes("ren'py") || s.includes('renpy')) return "Ren'Py";
  if (s === 'tads' || s.includes('tads')) return 'Tads';
  if (s === 'unity' || s.includes('unity')) return 'Unity';
  if (s === 'unreal engine' || s === 'unreal' || s === 'ue4' || s === 'ue5' || s.includes('unreal')) return 'Unreal Engine';
  if (s === 'webgl' || s.includes('webgl')) return 'WebGL';
  if (s === 'wolf rpg' || s.includes('wolf')) return 'Wolf RPG';
  if (s === 'others' || s === 'other') return 'Others';
  return '';
}
function normalizeF95StatusName(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'completed' || s === 'complete') return 'Completed';
  if (s === 'abandoned' || s === 'abandon') return 'Abandoned';
  if (s === 'onhold' || s === 'on hold' || s === 'on-hold') return 'On Hold';
  return '';
}
let _f95MetaCache = null;
let _f95MetaAt = 0;
async function getF95Meta(f95Headers) {
  if (_f95MetaCache && _f95MetaCache.tagMap.size > 20 && (Date.now() - _f95MetaAt) < 6 * 3600 * 1000) {
    return _f95MetaCache;
  }
  const tagMap = new Map();
  const prefixMap = new Map();
  try {
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch('https://f95zone.to/sam/latest_alpha/', {
      headers: {
        'User-Agent': (f95Headers && f95Headers['User-Agent']) || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        ...(f95Headers && f95Headers['Cookie'] ? { 'Cookie': f95Headers['Cookie'] } : {})
      },
      signal: ctrl.signal
    });
    clearTimeout(tm);
    if (r.ok) {
      const html = await r.text();
      // 1. Parse tags map
      const tagsObjM = html.match(/"tags"\s*:\s*(\{[^}]{200,}\}|\[[^\]]{200,}\])/i);
      if (tagsObjM) {
        try {
          const parsed = JSON.parse(tagsObjM[1]);
          if (Array.isArray(parsed)) {
            for (const it of parsed) {
              if (it && it.id != null && it.name) tagMap.set(String(it.id), String(it.name).trim());
            }
          } else if (parsed && typeof parsed === 'object') {
            for (const [k, v] of Object.entries(parsed)) {
              if (typeof v === 'string' && v.trim()) tagMap.set(String(k), v.trim());
              else if (v && typeof v === 'object' && v.name) tagMap.set(String(k), String(v.name).trim());
            }
          }
        } catch (_) {}
      }
      if (tagMap.size < 20) {
        const selM = html.match(/<select[^>]+(?:id|name)=["'][^"']*tag[^"']*["'][^>]*>([\s\S]*?)<\/select>/i);
        const scope = selM ? selM[1] : html;
        for (const m of scope.matchAll(/<option[^>]+value=["'](\d+)["'][^>]*>([^<]{2,45})<\/option>/gi)) {
          const id = m[1];
          const nm = m[2].replace(/&amp;/g, '&').replace(/\s*\(\d+\)\s*$/, '').trim();
          if (id && nm && !/^\d+$/.test(nm)) tagMap.set(id, nm);
        }
      }
      if (tagMap.size < 20) {
        for (const m of html.matchAll(/["']id["']\s*:\s*(\d+)\s*,\s*["']name["']\s*:\s*["']([^"']{2,45})["']/g)) {
          if (!normalizeF95EngineName(m[2]) && !normalizeF95StatusName(m[2])) tagMap.set(m[1], m[2].trim());
        }
      }
      // 2. Parse prefixes map (engines + Completed/Abandoned/Onhold)
      const collectPrefixObj = (obj) => {
        if (!obj || typeof obj !== 'object') return;
        if (Array.isArray(obj)) {
          for (const it of obj) {
            if (it && it.id != null && it.name) prefixMap.set(String(it.id), String(it.name).trim());
            else collectPrefixObj(it);
          }
          return;
        }
        for (const [k, v] of Object.entries(obj)) {
          if (/^\d+$/.test(k)) {
            if (typeof v === 'string' && v.trim()) prefixMap.set(k, v.trim());
            else if (v && typeof v === 'object' && v.name) prefixMap.set(k, String(v.name).trim());
          } else if (v && typeof v === 'object') {
            collectPrefixObj(v);
          }
        }
      };
      const prefIdx = html.search(/"prefixes"\s*:\s*[\{\[]/i);
      if (prefIdx >= 0) {
        const slice = html.slice(prefIdx, prefIdx + 12000);
        for (const m of slice.matchAll(/["'](\d+)["']\s*:\s*(?:\{\s*["']name["']\s*:\s*["']([^"']{2,35})["']|["']([^"']{2,35})["'])/g)) {
          prefixMap.set(m[1], (m[2] || m[3] || '').trim());
        }
        for (const m of slice.matchAll(/["']id["']\s*:\s*(\d+)\s*,\s*["']name["']\s*:\s*["']([^"']{2,35})["']/g)) {
          prefixMap.set(m[1], m[2].trim());
        }
      }
      // Also parse HTML prefix filter inputs / selects (data-prefix, data-id, <option>)
      for (const m of html.matchAll(/(?:data-prefix|data-id|name=["']prefixes?\[?\]?["'][^>]*value)=["'](\d+)["'][^>]*>(?:\s*<[^>]+>)*\s*([A-Za-z0-9' \/\-]{2,25})/gi)) {
        const nm = m[2].trim();
        if (normalizeF95EngineName(nm) || normalizeF95StatusName(nm)) prefixMap.set(m[1], nm);
      }
      for (const m of html.matchAll(/<option[^>]+value=["'](\d+)["'][^>]*>\s*([^<]{2,30})\s*<\/option>/gi)) {
        const nm = m[2].replace(/&amp;/g, '&').trim();
        if (normalizeF95EngineName(nm) || normalizeF95StatusName(nm)) prefixMap.set(m[1], nm);
      }
    }
  } catch (_) {}
  const allTags = Array.from(new Set(Array.from(tagMap.values()).map(prettyF95Tag).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const meta = { tagMap, prefixMap, allTags };
  if (tagMap.size > 20 || prefixMap.size > 5) {
    _f95MetaCache = meta;
    _f95MetaAt = Date.now();
  }
  return meta;
}
async function getF95TagMap(f95Headers) {
  const m = await getF95Meta(f95Headers);
  return m.tagMap;
}
function resolveF95Prefixes(rawPrefixes, prefixMap, fallbackEngine = '') {
  const arr = Array.isArray(rawPrefixes) ? rawPrefixes : (rawPrefixes != null ? [rawPrefixes] : []);
  let engine = '';
  let f95Status = '';
  for (const p of arr) {
    if (p == null) continue;
    const s = String(p).trim();
    if (!s) continue;
    const label = (/^\d+$/.test(s) && prefixMap && prefixMap.get(s)) ? prefixMap.get(s) : s;
    const eng = normalizeF95EngineName(label);
    if (eng && !engine) engine = eng;
    const st = normalizeF95StatusName(label);
    if (st && !f95Status) f95Status = st;
  }
  return { engine: engine || fallbackEngine, f95Status };
}
function resolveF95TagList(rawTags, tagMap) {
  if (!Array.isArray(rawTags)) return [];
  const out = [];
  for (const t of rawTags) {
    if (t == null) continue;
    const s = String(t).trim();
    if (!s) continue;
    let name = '';
    if (/^\d+$/.test(s)) {
      name = (tagMap && tagMap.get(s)) ? tagMap.get(s) : '';
    } else {
      name = s;
    }
    name = prettyF95Tag(name);
    if (name && !out.some((x) => x.toLowerCase() === name.toLowerCase())) out.push(name);
  }
  return out;
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  if ((url.searchParams.get('meta') || '').toLowerCase() === 'f95') {
    const f95H = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36' };
    if (env && env.F95_COOKIE) {
      const rc = String(env.F95_COOKIE).trim();
      f95H['Cookie'] = rc.includes('=') ? rc : `xf_user=${rc}`;
    }
    const meta = await getF95Meta(f95H);
    return Response.json(
      { tags: meta.allTags, engines: OFFICIAL_F95_ENGINES, statuses: ['Completed', 'Abandoned', 'On Hold'] },
      { headers: { 'Cache-Control': 'public, max-age=3600' } }
    );
  }
  const rawQ = (url.searchParams.get('q') || '').trim();
  const f95UrlMatch = rawQ.match(/f95zone\.to\/threads\/(?:([^\/?#]+)\.)?(\d+)/i);
  const f95ThreadId = f95UrlMatch ? f95UrlMatch[2] : '';
  let f95SlugTitle = '';
  let f95SlugVersion = '';
  let f95SlugCreator = '';
  if (f95UrlMatch && f95UrlMatch[1]) {
    const slugParts = f95UrlMatch[1].replace(/[-_]+/g, ' ').trim();
    const vm = slugParts.match(/\b(v\d+(?:\s+\d+){0,3}[a-z]?|ep\s*\d+|ch\s*\d+|final|completed)\b/i);
    if (vm) {
      f95SlugTitle = slugParts.slice(0, vm.index).trim();
      const verRaw = vm[0].replace(/^v(\d+)\s+/i, 'v$1.').replace(/\s+(?=\d)/g, '.');
      f95SlugVersion = verRaw;
      f95SlugCreator = slugParts.slice(vm.index + vm[0].length).trim();
    } else {
      f95SlugTitle = slugParts;
    }
    f95SlugTitle = f95SlugTitle.replace(/\b\w/g, (c) => c.toUpperCase());
  }
  const dlsiteCodeMatch = rawQ.match(/\b((?:RJ|BJ|VJ)\d{5,8})\b/i);
  const dlsiteCode = dlsiteCodeMatch ? dlsiteCodeMatch[1].toUpperCase() : '';
  const q = f95ThreadId ? (f95SlugTitle || f95ThreadId) : (dlsiteCode || rawQ);
  const f95Only = url.searchParams.get('f95only') === '1' || Boolean(f95ThreadId);
  const isNsfwReq = f95Only || url.searchParams.get('nsfw') === '1';
  const preferF95 = f95Only || isNsfwReq;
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
    if (!it) return;
    if (!isNsfwReq && it.isNsfw) return;
    const isDlItem = Boolean(it.code || String(it.source || '').toLowerCase().includes('dlsite'));
    const devMatch = Boolean(isDlItem || it.matchedByDev || (it.developer && String(it.developer).toLowerCase().includes(q.toLowerCase())));
    if (!isDlItem && !isBaseGame(it.title, devMatch)) return;
    const cleaned = isDlItem ? decodeEntities(it.title || '').trim() : cleanTitle(it.title);
    if (!cleaned || (!isDlItem && !isBaseGame(cleaned, devMatch))) return;
    const k = it.code
      ? ('dl_' + String(it.code).toLowerCase())
      : (cleaned.toLowerCase().replace(/[^a-z0-9]/g, '') || cleaned.toLowerCase().replace(/\s+/g, '').slice(0, 60));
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

  const qSingular = q.replace(/\b([a-z]{4,})s\b/gi, '$1').trim();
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
  const dlsiteItems = [];
  const buildDlsiteCover = (code) => {
    const m = String(code || '').toUpperCase().match(/^(RJ|BJ|VJ)(\d{5,8})$/);
    if (!m) return '';
    const prefix = m[1];
    const numStr = m[2];
    const num = parseInt(numStr, 10);
    const groupNum = Math.ceil(num / 1000) * 1000;
    const padLen = numStr.length >= 8 ? 8 : 6;
    const folder = `${prefix}${String(groupNum).padStart(padLen, '0')}`;
    const cat = prefix === 'BJ' ? 'books' : (prefix === 'VJ' ? 'professional' : 'doujin');
    return `https://img.dlsite.jp/modpub/images2/work/${cat}/${folder}/${prefix}${numStr}_img_main.jpg`;
  };
  const detectDlsiteEngine = (txt) => {
    const low = String(txt || '').toLowerCase();
    if (/rpg\s*maker|rpgm|rpgツクール|ツクール/.test(low)) return 'RPGM';
    if (/wolf\s*rpg|ウディタ/.test(low)) return 'Wolf RPG';
    if (/unity/.test(low)) return 'Unity';
    if (/unreal|ue4|ue5/.test(low)) return 'Unreal Engine';
    if (/ren'?py/.test(low)) return "Ren'Py";
    if (/html5|browser/.test(low)) return 'HTML';
    return 'Others';
  };

  // 3a. DLsite R18 Live Search (ma RJ/BJ/VJ, ten Nhat, Circle/Dev — chi chay trong che do 18+)
  if (isNsfwReq && (dlsiteCode || !f95Only)) {
    tasks.push((async () => {
      try {
        if (dlsiteCode) {
          let work = null;
          try {
            const ctrl = new AbortController();
            const tm = setTimeout(() => ctrl.abort(), 4500);
            const r = await fetch(`https://www.dlsite.com/maniax/api/=/product.json?workno=${encodeURIComponent(dlsiteCode)}&locale=en_US`, {
              headers: { ...headers, 'Accept-Language': 'en-US,en;q=0.9,ja;q=0.8' },
              signal: ctrl.signal
            });
            clearTimeout(tm);
            if (r.ok) {
              const arr = await r.json().catch(() => null);
              if (Array.isArray(arr) && arr[0]) work = arr[0];
              else if (arr && arr.workno) work = arr;
            }
          } catch (_) {}

          const storeUrl = `https://www.dlsite.com/maniax/work/=/product_id/${dlsiteCode}.html`;
          if (work) {
            const rawCover = (work.image_main && work.image_main.url) ? work.image_main.url : buildDlsiteCover(dlsiteCode);
            const coverUrl = rawCover.startsWith('//') ? 'https:' + rawCover : rawCover;
            const screens = [];
            if (coverUrl) screens.push(toProxy(coverUrl));
            if (Array.isArray(work.image_samples)) {
              for (const sc of work.image_samples) {
                const su = (sc && sc.url) ? (sc.url.startsWith('//') ? 'https:' + sc.url : sc.url) : '';
                if (su) {
                  const px = toProxy(su);
                  if (!screens.includes(px)) screens.push(px);
                }
                if (screens.length >= 15) break;
              }
            }
            const genreNames = Array.isArray(work.genres)
              ? work.genres.map((g) => (g && (g.name || g.name_base)) || '').filter(Boolean).slice(0, 14)
              : [];
            const genreStr = genreNames.length ? [...genreNames, '18+'].join(' · ') : 'Doujin · 18+';
            const devName = String(work.maker_name || work.maker_name_en || '').trim();
            const regDate = String(work.regist_date || '').trim();
            const ym = regDate.match(/\b(19[89]\d|20\d{2})\b/);
            const relFormatted = regDate ? regDate.slice(0, 10).split('-').reverse().join('/') : '';
            const ratingVal = Number(work.rate_average_2dp) || 0;
            const dlCnt = Number(work.dl_count) || 0;
            const rateCnt = Number(work.rate_count) || 0;
            const statParts = [];
            if (dlCnt > 0) statParts.push(`${dlCnt.toLocaleString('en-US')} lượt bán`);
            if (rateCnt > 0) statParts.push(`${rateCnt.toLocaleString('en-US')} đánh giá`);
            const priceVal = Number(work.price) || 0;
            const workTitle = decodeEntities(work.work_name || dlsiteCode).trim();
            const summaryTxt = decodeEntities(String(work.intro_s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
            dlsiteItems.push({
              title: workTitle,
              code: dlsiteCode,
              appId: '',
              thumb: coverUrl ? toProxy(coverUrl) : '',
              screenshots: screens,
              series: devName,
              developer: devName,
              engine: detectDlsiteEngine(`${work.work_type_string || ''} ${genreStr} ${summaryTxt}`),
              genre: genreStr,
              meta: 0,
              communityRating: ratingVal > 0 ? Math.round(ratingVal * 10) / 10 : 0,
              steamReview: statParts.length ? `${statParts.join(' · ')} DLsite` : `DLsite ${dlsiteCode}`,
              year: ym ? ym[1] : '',
              releaseDate: relFormatted,
              price: priceVal > 0 ? `¥${priceVal.toLocaleString('en-US')}` : '',
              languages: 'Nhật',
              platforms: 'Windows',
              summary: summaryTxt.slice(0, 260),
              isNsfw: true,
              storeUrl,
              source: 'DLsite R18',
              matchedByDev: true
            });
          } else {
            try {
              const ctrl2 = new AbortController();
              const tm2 = setTimeout(() => ctrl2.abort(), 4500);
              const hr = await fetch(storeUrl, {
                headers: { 'User-Agent': headers['User-Agent'], 'Accept': 'text/html', 'Cookie': 'adultchecked=1; locale=en-us' },
                signal: ctrl2.signal
              });
              clearTimeout(tm2);
              const html = hr.ok ? await hr.text() : '';
              const ogTitleM = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
                || html.match(/<title[^>]*>([^<]+)<\/title>/i);
              const ogImgM = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
              const makerM = html.match(/class=["']maker_name["'][^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>/i);
              const rawT = ogTitleM ? decodeEntities(ogTitleM[1]).replace(/\s*\|\s*DLsite.*$/i, '').trim() : dlsiteCode;
              const cov = ogImgM ? decodeEntities(ogImgM[1]) : buildDlsiteCover(dlsiteCode);
              const covFull = cov.startsWith('//') ? 'https:' + cov : cov;
              const devName = makerM ? decodeEntities(makerM[1]).trim() : '';
              dlsiteItems.push({
                title: rawT || dlsiteCode,
                code: dlsiteCode,
                appId: '',
                thumb: covFull ? toProxy(covFull) : '',
                screenshots: covFull ? [toProxy(covFull)] : [],
                series: devName,
                developer: devName,
                engine: 'Others',
                genre: 'Doujin · 18+',
                meta: 0,
                communityRating: 0,
                steamReview: `DLsite ${dlsiteCode}`,
                year: '',
                isNsfw: true,
                storeUrl,
                source: 'DLsite R18',
                matchedByDev: true
              });
            } catch (_) {
              const cov = buildDlsiteCover(dlsiteCode);
              dlsiteItems.push({
                title: dlsiteCode,
                code: dlsiteCode,
                appId: '',
                thumb: cov ? toProxy(cov) : '',
                screenshots: cov ? [toProxy(cov)] : [],
                series: '',
                developer: '',
                engine: 'Others',
                genre: 'Doujin · 18+',
                meta: 0,
                communityRating: 0,
                steamReview: `DLsite ${dlsiteCode}`,
                year: '',
                isNsfw: true,
                storeUrl,
                source: 'DLsite R18',
                matchedByDev: true
              });
            }
          }
        } else {
          const ctrl = new AbortController();
          const tm = setTimeout(() => ctrl.abort(), 3200);
          const sr = await fetch(`https://www.dlsite.com/suggest/?term=${encodeURIComponent(q)}&site=adult-jp&time=${Date.now()}`, {
            headers,
            signal: ctrl.signal
          });
          clearTimeout(tm);
          if (sr.ok) {
            const sd = await sr.json().catch(() => null);
            const works = (sd && Array.isArray(sd.work)) ? sd.work.slice(0, 10) : [];
            for (const w of works) {
              const wCode = String(w.workno || '').toUpperCase();
              if (!wCode) continue;
              const cov = buildDlsiteCover(wCode);
              const devName = decodeEntities(w.maker_name || '').trim();
              dlsiteItems.push({
                title: decodeEntities(w.work_name || wCode).trim(),
                code: wCode,
                appId: '',
                thumb: cov ? toProxy(cov) : '',
                screenshots: cov ? [toProxy(cov)] : [],
                series: devName,
                developer: devName,
                engine: 'Others',
                genre: 'Doujin · 18+',
                meta: 0,
                communityRating: 0,
                steamReview: `DLsite ${wCode}`,
                year: '',
                isNsfw: true,
                storeUrl: `https://www.dlsite.com/maniax/work/=/product_id/${wCode}.html`,
                source: 'DLsite R18',
                matchedByDev: true
              });
            }
          }
        }
      } catch (_) {}
    })());
  }

  let f95Diag = { status: (env && env.F95_COOKIE) ? 'ok' : 'no_cookie', httpStatus: 0, message: '' };

  // 3b. F95Zone Live API (chi chay khi che do 18+ bat!)
  if (isNsfwReq && !dlsiteCode) {
    tasks.push((async () => {
      try {
        const mapF95Engine = (prefixes, prefixMap) => resolveF95Prefixes(prefixes, prefixMap, 'Others').engine;
        const normF95Img = (u) => {
          if (!u || typeof u !== 'string') return '';
          if (u.startsWith('http://') || u.startsWith('https://')) return u.replace(/https?:\/\/preview\.f95zone\.to\//i, 'https://attachments.f95zone.to/').replace('/thumb/', '/');
          if (u.startsWith('//')) return 'https:' + u;
          return 'https://attachments.f95zone.to' + (u.startsWith('/') ? u : '/' + u);
        };
        const f95Headers = {
          ...headers,
          'Referer': 'https://f95zone.to/sam/latest_alpha/',
          'X-Requested-With': 'XMLHttpRequest'
        };
        if (env && env.F95_COOKIE) {
          const rawC = String(env.F95_COOKIE).trim();
          f95Headers['Cookie'] = rawC.includes('=') ? rawC : `xf_user=${rawC}`;
        }

        // Neu dan truc tiep link thread F95Zone -> doc truc tiep trang thread de lay anh, engine, version, dev
        if (f95ThreadId) {
          try {
            const tr = await fetch(`https://f95zone.to/threads/${f95ThreadId}/`, {
              headers: {
                'User-Agent': headers['User-Agent'],
                'Accept': 'text/html,application/xhtml+xml',
                ...(f95Headers['Cookie'] ? { 'Cookie': f95Headers['Cookie'] } : {})
              }
            });
            if (tr.ok) {
              const htmlTxt = await tr.text();
              const ogTitleM = htmlTxt.match(/<meta[^>]+property=["']og:title["'][^>]+content="([^"]+)"/i)
                || htmlTxt.match(/<meta[^>]+property=["']og:title["'][^>]+content='([^']+)'/i)
                || htmlTxt.match(/<title>([^<]+)<\/title>/i);
              const ogImgM = htmlTxt.match(/<meta[^>]+property=["']og:image["'][^>]+content="([^"]+)"/i)
                || htmlTxt.match(/<meta[^>]+property=["']og:image["'][^>]+content='([^']+)'/i);
              const rawTitle = decodeEntities(ogTitleM ? ogTitleM[1] : f95SlugTitle).replace(/\s*\|\s*F95zone.*$/i, '').trim();
              const F95_LEAD_PREFIX_RE = /^(?:vn|visual\s*novel|unity|ren'?py|rpgm|rpg\s*maker|unreal\s*engine|ue4|ue5|html5?|webgl|godot|wolf\s*rpg|flash|qsp|java|rag[s]?|tads|twine|gamemaker|others?|completed|abandoned|on\s*hold|onhold|siterip|collection|mods?|translations?|assets?|animations?|comics?|3dcg|2dcg)$/i;
              const prefixTokens = Array.from(rawTitle.matchAll(/\[([^\]]+)\]/g)).map((m) => m[1]);
              let strippedTitle = rawTitle.replace(/^\s*(?:\[[^\]]+\]\s*)+/, '').replace(/(?:\s*\[[^\]]+\])+\s*$/g, '').trim();
              const leadParts = strippedTitle.split(/\s+-\s+/);
              while (leadParts.length > 1 && F95_LEAD_PREFIX_RE.test(leadParts[0].trim())) {
                prefixTokens.unshift(leadParts.shift().trim());
              }
              const cleanT = leadParts.join(' - ').trim() || f95SlugTitle || `F95Zone #${f95ThreadId}`;
              const verM = rawTitle.match(/\[((?:v|ver|ep|ch|ch\.|build|demo|final|completed)[^\]]*)\]/i);
              const devM = rawTitle.match(/\[([^\]]+)\]\s*$/);
              const labelTokens = [];
              const h1LabelM = htmlTxt.match(/<h1[^>]*class="[^"]*p-title-value[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
              if (h1LabelM) {
                for (const lm of h1LabelM[1].matchAll(/<span[^>]+class="[^"]*label[^"]*"[^>]*>([^<]{2,30})<\/span>/gi)) {
                  const lv = lm[1].trim();
                  if (lv) labelTokens.push(lv);
                }
              }
              const parsedPref = resolveF95Prefixes([...labelTokens, ...prefixTokens], null, 'Others');
              const detectedEng = parsedPref.engine || 'Others';
              const detectedStatus = parsedPref.f95Status || '';
              const screens = [];
              const isValidF95GameImg = (u) => {
                if (!u) return false;
                if (!/https?:\/\/(?:attachments|preview)\.f95zone\.to\//i.test(u)) return false;
                if (/\/(avatars|assets|styles|smilies|banners)\//i.test(u)) return false;
                return true;
              };
              const postMatch = htmlTxt.match(/<div class="bbWrapper">([\s\S]*?)<\/div>\s*<div class="js-selectToQuoteEnd"/i)
                || htmlTxt.match(/<article[^>]*class="[^"]*message-body[^"]*"[^>]*>([\s\S]*?)<\/article>/i);
              const postScope = postMatch ? postMatch[1] : '';
              if (ogImgM && ogImgM[1]) {
                const ogNorm = normF95Img(ogImgM[1]);
                if (isValidF95GameImg(ogNorm)) screens.push(ogNorm);
              }
              const imgRe = /https?:\/\/(?:attachments|preview)\.f95zone\.to\/[^"'\s<>)]+\.(?:jpg|jpeg|png|webp)/gi;
              for (const im of postScope.matchAll(imgRe)) {
                const u = normF95Img(im[0]);
                if (isValidF95GameImg(u) && !screens.includes(u)) screens.push(u);
                if (screens.length >= 15) break;
              }
              const tagRe = /<a[^>]+(?:class="[^"]*tagItem[^"]*"|href="\/tags\/[^"]+")[^>]*>([\s\S]*?)<\/a>/gi;
              const tags = [];
              const addTag = (rawT) => {
                const tg = prettyF95Tag(decodeEntities(String(rawT || '').replace(/<[^>]+>/g, '')).trim());
                if (!tg || tg.length > 36) return;
                const low = tg.toLowerCase();
                if (!tags.some((x) => x.toLowerCase() === low)) tags.push(tg);
              };
              for (const tm of htmlTxt.matchAll(tagRe)) {
                addTag(tm[1]);
                if (tags.length >= 30) break;
              }
              const h1M = htmlTxt.match(/<h1[^>]*class="[^"]*p-title-value[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
              if (h1M) {
                for (const pm of h1M[1].matchAll(/<span[^>]+class="[^"]*label[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)) {
                  const pv = decodeEntities(pm[1].replace(/<[^>]+>/g, '')).trim();
                  if (/^(completed|vn|visual novel|3dcg|2dcg)$/i.test(pv)) addTag(pv === 'VN' ? 'Visual Novel' : pv);
                }
              }
              f95Items.push({
                title: cleanT,
                thumb: screens[0] || '',
                screenshots: screens,
                series: (devM && devM[1] && devM[1] !== (verM && verM[1])) ? devM[1] : f95SlugCreator,
                developer: (devM && devM[1] && devM[1] !== (verM && verM[1])) ? devM[1] : f95SlugCreator,
                engine: detectedEng,
                genre: (tags.length ? [...tags.slice(0, 30), '18+'].join(' · ') : 'Visual Novel · 18+'),
                f95Status: detectedStatus,
                meta: 0,
                communityRating: 0,
                steamReview: `F95Zone #${f95ThreadId}`,
                year: '',
                isNsfw: true,
                gameVersion: (verM && verM[1]) ? verM[1] : f95SlugVersion,
                storeUrl: `https://f95zone.to/threads/${f95ThreadId}/`,
                matchedByDev: true,
                source: 'F95Zone Live'
              });
            }
          } catch (_) {}
        }

        const f95Rows = f95Only ? 30 : 12;
        const f95Stop = new Set(['the','a','an','of','in','on','at','to','is','my','and','or','for','with','by','from','as','it','be','are','was','its']);
        const qWords = q.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
        const sigWords = qWords.filter((w) => w.length >= 3 && !f95Stop.has(w));
        const f95QueryCandidates = [];
        if (f95ThreadId && f95Items[0] && f95Items[0].title) {
          f95QueryCandidates.push(f95Items[0].title);
        }
        if (q && !f95QueryCandidates.includes(q)) f95QueryCandidates.push(q);
        const cleanKw = sigWords.join(' ').trim();
        if (cleanKw && cleanKw.toLowerCase() !== q.toLowerCase()) f95QueryCandidates.push(cleanKw);
        if (sigWords.length >= 2) {
          const longestWord = [...sigWords].sort((a, b) => b.length - a.length)[0];
          if (longestWord && !f95QueryCandidates.includes(longestWord)) f95QueryCandidates.push(longestWord);
        }

        const seenThreadIds = new Set();
        const rows = [];
        const fetchF95Page = async (searchStr, sortMode, limitRows) => {
          const r = await fetch(
            `https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&search=${encodeURIComponent(searchStr)}&page=1&rows=${limitRows}&sort=${sortMode}`,
            { headers: f95Headers }
          );
          f95Diag.httpStatus = r.status;
          if (!r.ok) {
            f95Diag.status = r.status === 403 ? 'blocked' : 'http_error';
            return [];
          }
          const d = await r.json().catch(() => null);
          if (!d) {
            f95Diag.status = 'non_json';
            return [];
          }
          if (d.status === 'error') {
            f95Diag.status = 'auth_error';
            f95Diag.message = String(d.msg || 'F95Zone yêu cầu đăng nhập (F95_COOKIE)');
            return [];
          }
          return (d.msg && Array.isArray(d.msg.data)) ? d.msg.data : [];
        };

        for (let ci = 0; ci < f95QueryCandidates.length; ci++) {
          const candQ = f95QueryCandidates[ci];
          const isFallback = ci > 0;
          const sortModes = (f95Only || isFallback) ? ['likes', 'date'] : ['likes'];
          let foundForCand = 0;
          for (const sm of sortModes) {
            try {
              const list = await fetchF95Page(candQ, sm, isFallback ? 40 : f95Rows);
              for (const item of list) {
                if (!item || !item.title) continue;
                if (isFallback && sigWords.length >= 2) {
                  const tLow = `${item.title} ${item.creator || ''}`.toLowerCase();
                  if (!sigWords.every((w) => tLow.includes(w))) continue;
                }
                const tid = String(item.thread_id ? `https://f95zone.to/threads/${item.thread_id}/` : '');
                if (tid && seenThreadIds.has(tid)) continue;
                if (tid) seenThreadIds.add(tid);
                rows.push(item);
                foundForCand++;
              }
            } catch (_) {}
          }
          if (foundForCand > 0 || rows.length >= f95Rows) break;
        }
        // Fallback: neu dan link thread ma F95Zone chan fetch/cookie -> van tra ve card tu URL de chon nhanh
        if (f95ThreadId && f95Items.length === 0 && rows.length === 0) {
          f95Items.push({
            title: f95SlugTitle || `F95Zone #${f95ThreadId}`,
            thumb: '',
            screenshots: [],
            series: f95SlugCreator,
            developer: f95SlugCreator,
            engine: 'Others',
            genre: 'Visual Novel · 18+',
            f95Status: '',
            meta: 0,
            communityRating: 0,
            steamReview: `F95Zone #${f95ThreadId}`,
            year: '',
            isNsfw: true,
            gameVersion: f95SlugVersion,
            storeUrl: `https://f95zone.to/threads/${f95ThreadId}/`,
            matchedByDev: true,
            source: 'F95Zone Live'
          });
        }
        if (f95ThreadId && f95Items.length && rows.length) {
          const exactRow = rows.find((g) => g && String(g.thread_id) === String(f95ThreadId));
          if (exactRow) {
            const officialCover = exactRow.cover ? normF95Img(exactRow.cover) : '';
            const officialScreens = [];
            if (officialCover) officialScreens.push(officialCover);
            if (Array.isArray(exactRow.screens)) {
              for (const sc of exactRow.screens) {
                const u = normF95Img(sc);
                if (u && !officialScreens.includes(u)) officialScreens.push(u);
              }
            }
            for (const sc of (f95Items[0].screenshots || [])) {
              if (sc && !officialScreens.includes(sc) && officialScreens.length < 15) officialScreens.push(sc);
            }
            if (officialCover) {
              f95Items[0].thumb = officialCover;
              f95Items[0].screenshots = officialScreens;
            }
          }
        }
        const f95Meta = rows.length ? await getF95Meta(f95Headers) : { tagMap: new Map(), prefixMap: new Map() };
        const f95TagMap = f95Meta.tagMap;
        const f95PrefixMap = f95Meta.prefixMap;
        for (const g of rows) {
          const rating = Number(g.rating) || 0;
          const likes = Number(g.likes) || 0;
          const views = Number(g.views) || 0;
          const fmtV = (n) => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : (n >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : n.toLocaleString('en-US'));
          const f95StatStr = [likes > 0 ? `${likes.toLocaleString('en-US')} thích` : '', views > 0 ? `${fmtV(views)} xem` : ''].filter(Boolean).join(' · ');
          const prefixArr = Array.isArray(g.prefixes) ? g.prefixes : [];
          const prefInfo = resolveF95Prefixes(prefixArr, f95PrefixMap, 'Others');
          const eng = prefInfo.engine;
          const f95Status = prefInfo.f95Status;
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
          const resolvedGenre = (() => { const rt = resolveF95TagList(g.tags, f95TagMap); return rt.length ? [...rt.slice(0, 30), '18+'].join(' · ') : 'Visual Novel · 18+'; })();
          const rowObj = {
            title: g.title || '',
            thumb: cover,
            screenshots: screens,
            series: g.creator || '',
            developer: g.creator || '',
            engine: eng,
            f95Status,
            genre: resolvedGenre,
            meta: 0,
            communityRating: rating > 0 ? Math.round(rating * 10) / 10 : 0,
            steamReview: f95StatStr ? `${f95StatStr} F95` : 'F95Zone Live',
            year: '',
            isNsfw: true,
            gameVersion: [g.version ? String(g.version).trim() : '', g.date ? `Cập nhật ${String(g.date).trim()}` : ''].filter(Boolean).join(' · '),
            storeUrl: g.thread_id ? `https://f95zone.to/threads/${g.thread_id}/` : '',
            matchedByDev: true,
            source: 'F95Zone Live'
          };
          const existingIdx = g.thread_id ? f95Items.findIndex((it) => it.storeUrl && it.storeUrl.includes(`/${g.thread_id}/`)) : -1;
          if (existingIdx >= 0) {
            const ex = f95Items[existingIdx];
            if (resolvedGenre !== 'Visual Novel · 18+') ex.genre = resolvedGenre;
            if (rowObj.screenshots.length > (ex.screenshots || []).length) ex.screenshots = rowObj.screenshots;
            if (!ex.thumb && rowObj.thumb) ex.thumb = rowObj.thumb;
            if (rowObj.communityRating > 0) ex.communityRating = rowObj.communityRating;
            if (f95StatStr) ex.steamReview = rowObj.steamReview;
            if (rowObj.gameVersion && (!ex.gameVersion || rowObj.gameVersion.length > ex.gameVersion.length)) ex.gameVersion = rowObj.gameVersion;
            if (rowObj.engine && rowObj.engine !== 'Others' && (!ex.engine || ex.engine === 'Others' || ex.engine === 'Khác')) ex.engine = rowObj.engine;
            if (rowObj.f95Status && !ex.f95Status) ex.f95Status = rowObj.f95Status;
          } else {
            f95Items.push(rowObj);
          }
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

  // 8. Tim theo ten Creator / Dev tren F95Zone (chi chay khi che do 18+ bat!)
  if (isNsfwReq && !dlsiteCode && ((env && env.F95_COOKIE) || f95Only)) {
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
        const f95TagMap2 = await getF95TagMap(f95Headers);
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
            genre: (() => { const rt = resolveF95TagList(g.tags, f95TagMap2); return rt.length ? [...rt.slice(0, 12), '18+'].join(' · ') : 'Visual Novel · 18+'; })(),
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

  // Merge: DLsite (khi co ma RJ / 18+) -> F95Zone (chi 18+) -> Steam -> Metacritic -> VNDB -> RAWG -> CheapShark
  const mergeLists = dlsiteCode
    ? [dlsiteItems, f95Items, vndbItems, steamItems]
    : (f95Only ? [f95Items] : (isNsfwReq ? [f95Items, dlsiteItems, steamItems, metaItems, vndbItems, rawgItems, csItems] : [steamItems, metaItems, vndbItems, rawgItems, csItems]));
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
    if (dlsiteCode) {
      const aCodeHit = String(a.code || '').toUpperCase() === dlsiteCode ? 1 : 0;
      const bCodeHit = String(b.code || '').toUpperCase() === dlsiteCode ? 1 : 0;
      if (bCodeHit !== aCodeHit) return bCodeHit - aCodeHit;
    }
    const an = a.title.toLowerCase();
    const bn = b.title.toLowerCase();
    const aExact = (an === qNorm || an === qSingNorm) ? 1 : 0;
    const bExact = (bn === qNorm || bn === qSingNorm) ? 1 : 0;
    if (bExact !== aExact) return bExact - aExact;
    const aF95 = String(a.source || '').toLowerCase().includes('f95') ? 1 : 0;
    const bF95 = String(b.source || '').toLowerCase().includes('f95') ? 1 : 0;
    const aVndb = String(a.source || '').toLowerCase().includes('vndb') ? 1 : 0;
    const bVndb = String(b.source || '').toLowerCase().includes('vndb') ? 1 : 0;
    if (preferF95 && bF95 !== aF95) return bF95 - aF95;
    if ((aF95 && bVndb) || (bF95 && aVndb)) return bF95 - aF95;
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
    { items: topItems, f95Only, f95CookieConfigured: !!(env && env.F95_COOKIE), f95Diag },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
