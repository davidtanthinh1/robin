// Cloudflare Pages Function: /api/game-news
// 1) GET /api/game-news?mode=sfw|nsfw  -> Danh sach tin game chon loc, so luong phong phu
//    - SFW (Game Thuong): Vietgame.asia (Tin Game, Danh Gia, Gioi Thieu, Huong Dan, Lich Phat Hanh)
//                         + Steam Moi & Sap Ra Mat (chon loc game noi bat, bo DLC/rac/18+)
//    - NSFW (Khu 18+): F95Zone Live + VNDB 18+ + DLsite R18 + Steam 18+ + Itch.io 18+
// 2) GET /api/game-news?detail=1&url=<encoded>&cat=<catKey>&appid=<optional>
//    -> Doc full bai viet / thong tin game truc tiep ngay tren web ROBIN VIET HOA

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

const NEED_PROXY_RE = /(f95zone\.to|dlsite\.jp|dlsite\.com|vndb\.org|steamstatic\.com|steampowered\.com|steamusercontent\.com|akamaihd\.net)/i;

const toProxy = (u, forceProxy = false) => {
  if (!u || typeof u !== 'string') return '';
  const clean = u.trim();
  if (!clean) return '';
  if (clean.startsWith('/api/img-proxy?') || clean.startsWith('data:')) return clean;
  if (!forceProxy && /^https?:\/\//i.test(clean) && !NEED_PROXY_RE.test(clean)) {
    return clean; // Tai truc tiep tu CDN goc (Vietgame, Steam, VNDB, Itch) -> nhanh gap 10x, khong nghen Cloudflare Worker!
  }
  return `/api/img-proxy?url=${encodeURIComponent(clean)}`;
};

const decodeEntities = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&#0*39;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/&mdash;|&#8212;/g, '—')
  .replace(/&ndash;|&#8211;/g, '–')
  .replace(/&hellip;|&#8230;/g, '…')
  .replace(/&nbsp;/g, ' ')
  .replace(/&#8203;/g, '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .trim();

const stripHtml = (html) => decodeEntities(
  String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
);

const fmtDateVi = (raw) => {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(s)) return s;
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  return s;
};

const normF95Url = (u) => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('http://') || u.startsWith('https://')) {
    return u.replace(/https?:\/\/preview\.f95zone\.to\//i, 'https://attachments.f95zone.to/').replace('/thumb/', '/');
  }
  if (u.startsWith('//')) return 'https:' + u;
  return 'https://attachments.f95zone.to' + (u.startsWith('/') ? u : '/' + u);
};

const normVietgameImg = (rawSrc) => {
  if (!rawSrc) return '';
  let src = decodeEntities(String(rawSrc)).trim();
  if (!src) return '';
  // Astro /_image?href=https%3A%2F%2Fcdn.vietgame.asia%2F...
  const hrefM = src.match(/[?&]href=([^&]+)/i);
  if (hrefM) {
    try {
      src = decodeURIComponent(hrefM[1]);
    } catch (_) {}
  }
  if (src.startsWith('//')) src = 'https:' + src;
  else if (src.startsWith('/')) src = 'https://vietgame.asia' + src;
  return src;
};

const hashId = (prefix, str) => {
  let h = 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return `${prefix}-${Math.abs(h).toString(36)}`;
};

function parseFlexibleDateMs(raw) {
  if (!raw) return 0;
  if (typeof raw === 'number' && raw > 1e9) return raw < 1e12 ? raw * 1000 : raw;
  const s = String(raw).trim();
  if (!s) return 0;
  // DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1])).getTime() || 0;
  // Vietnamese Steam date: "14 Thg12, 2026" or "14 Thg 12, 2026"
  const vnM = s.match(/(\d{1,2})\s*Thg\s*(\d{1,2}),?\s*(\d{4})/i);
  if (vnM) return new Date(Number(vnM[3]), Number(vnM[2]) - 1, Number(vnM[1])).getTime() || 0;
  // Relative F95Zone dates: "Today", "Yesterday", "X hours ago", "X days ago"
  const low = s.toLowerCase();
  if (low.includes('just now') || low.includes('today') || low.includes('hôm nay')) return Date.now();
  if (low.includes('yesterday') || low.includes('hôm qua')) return Date.now() - 86400000;
  const minAgo = low.match(/(\d+)\s*(?:min|minute|phút)/);
  if (minAgo) return Date.now() - Number(minAgo[1]) * 60000;
  const hrAgo = low.match(/(\d+)\s*(?:hr|hour|giờ)/);
  if (hrAgo) return Date.now() - Number(hrAgo[1]) * 3600000;
  const dayAgo = low.match(/(\d+)\s*(?:day|ngày)/);
  if (dayAgo) return Date.now() - Number(dayAgo[1]) * 86400000;
  const parsed = Date.parse(s);
  return Number.isNaN(parsed) ? 0 : parsed;
}

async function fetchWithTimeout(url, opts = {}, ms = 5500) {
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(tm);
  }
}

// Loc tin hay & bo ich cho Vietgame.asia: loai bai quang cao/phan cung/phim/gadgets khong lien quan game
const VG_EXCLUDE_RE = /(\/danh-gia-gadgets|\/danh-gia-gaming-gear|\/gioi-thieu-gaming-gear|\/danh-gia-phim|\/cong-nghe|gaming-gear|tai nghe|bàn phím cơ|chuột gaming|chuột chơi game|màn hình gaming|ghế gaming|ổ cứng|ssd |rtx \d|card đồ họa|laptop gaming|đánh giá phim|review phim|điện thoại|smartphone)/i;

function classifyVietgame(title, link, catText) {
  const combined = `${catText || ''} ${title || ''} ${link || ''}`;
  if (/lịch phát hành|game .* mới tháng|lich-phat-hanh/i.test(combined)) {
    return { badge: 'Lịch Phát Hành', source: 'Vietgame · Lịch Ra Mắt', priority: 4 };
  }
  if (/đánh giá game|danh-gia-game/i.test(combined)) {
    return { badge: 'Đánh Giá', source: 'Vietgame · Đánh Giá', priority: 3 };
  }
  if (/hướng dẫn|cẩm nang|huong-dan-game/i.test(combined)) {
    return { badge: 'Hướng Dẫn', source: 'Vietgame · Hướng Dẫn', priority: 3 };
  }
  if (/giới thiệu game|gioi-thieu-game|chơi thử/i.test(combined)) {
    return { badge: 'Giới Thiệu', source: 'Vietgame · Giới Thiệu', priority: 2 };
  }
  return { badge: 'Tin Game', source: 'Vietgame.asia', priority: 1 };
}

function cleanVietgameTitle(title) {
  return String(title || '')
    .replace(/\s*[-–—|]\s*(Tin Game|Đánh Giá Game|Giới Thiệu Game|Hướng Dẫn Game|Lịch Phát Hành Game|Chuyên Đề)\s*$/i, '')
    .trim();
}

const HOT_TOPIC_RE = /(gta|grand theft auto|witcher|final fantasy|resident evil|elden ring|cyberpunk|path of exile|persona|monster hunter|silent hill|hollow knight|silksong|valorant|league of legends|steam|game awards|việt hóa|miễn phí|cấu hình|ra mắt|lịch phát hành|đánh giá|capcom|fromsoftware|rockstar|sony|nintendo|playstation|xbox|black myth|wuchang|assassins? creed|zelda|mario|god of war|metal gear|dragon ball|naruto|one piece|triệu|kỷ lục|công bố|rò rỉ|bản 1\.0)/i;

function calcVietgameHotScore(item) {
  const now = Date.now();
  const ageDays = item.ts ? Math.max(0, (now - item.ts) / 86400000) : 30;
  let score = Math.max(0, 100 - ageDays * 4); // Rat uu tien tin moi trong vai ngay qua
  if (HOT_TOPIC_RE.test(item.title || '') || HOT_TOPIC_RE.test(item.excerpt || '')) score += 32;
  if (item.badge === 'Lịch Phát Hành' || item.badge === 'Đánh Giá') score += 18;
  return score;
}

function parseVietgameCardsFromHtml(html, defaultCatLabel) {
  const out = [];
  const artRe = /<article[^>]*class="[^"]*post-card[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;
  let m;
  while ((m = artRe.exec(html)) !== null) {
    const block = m[1];
    const linkM = block.match(/<h[23][^>]*class="[^"]*post-card__title[^"]*"[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
      || block.match(/<a[^>]+class="[^"]*post-card__media-link[^"]*"[^>]+href="([^"]+)"/i);
    if (!linkM) continue;
    let href = decodeEntities(linkM[1]).trim();
    if (!href) continue;
    if (href.startsWith('/')) href = 'https://vietgame.asia' + href;
    const rawTitle = linkM[2] ? stripHtml(linkM[2]) : '';
    if (!rawTitle) continue;
    const catM = block.match(/<a[^>]+class="[^"]*post-card__category[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    const catText = catM ? stripHtml(catM[1]) : (defaultCatLabel || '');
    if (VG_EXCLUDE_RE.test(href) || VG_EXCLUDE_RE.test(catText) || VG_EXCLUDE_RE.test(rawTitle)) continue;

    const imgM = block.match(/<img[^>]+src="([^"]+)"/i);
    const coverRaw = imgM ? normVietgameImg(imgM[1]) : '';
    const timeM = block.match(/<time[^>]*datetime="([^"]+)"[^>]*>([\s\S]*?)<\/time>/i);
    const isoDate = timeM ? timeM[1] : '';
    const dateLabel = timeM ? (stripHtml(timeM[2]) || fmtDateVi(isoDate)) : '';
    const excM = block.match(/<p[^>]+class="[^"]*post-card__excerpt[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
    const excerpt = excM ? stripHtml(excM[1]).slice(0, 220) : '';
    const cls = classifyVietgame(rawTitle, href, catText);

    out.push({
      id: hashId('vg', href),
      title: cleanVietgameTitle(rawTitle),
      url: href,
      cover: coverRaw ? toProxy(coverRaw) : '',
      date: dateLabel || 'Mới nhất',
      ts: isoDate ? (new Date(isoDate).getTime() || 0) : 0,
      excerpt: excerpt || `${cls.badge} chọn lọc từ Vietgame.asia — bấm để đọc đầy đủ ngay trên web.`,
      source: cls.source,
      catKey: 'vietgame',
      badge: cls.badge,
      isNsfw: false,
      isGameRelease: false
    });
  }
  return out;
}

// Sanitize & format HTML cho che do doc bai truc tiep ngay tren web ROBIN
function sanitizeReaderHtml(rawHtml, baseUrl) {
  const rawStr = String(rawHtml || '');
  // Quet truoc cac URL mirror tai game an trong script/data-attr/base64 (truoc khi xoa <script>)
  const MIRROR_HOST_RE = /https?:\/\/(?:www\.)?(?:mega\.nz|mediafire\.com|buzzheavier\.com|pixeldrain\.com|datanodes\.to|vikingfile\.com|gofile\.io|workupload\.com|1fichier\.com|drive\.google\.com|modsfire\.com|katfile\.com|rapidgator\.net|qiwi\.gg|akirabox\.com|ranoz\.gg|krakenfiles\.com|mixdrop\.[a-z]+|ouo\.io|ouo\.press|shrinkme\.[a-z]+|ryuucloud\.[a-z]+|filecrypt\.[a-z]+|uploadhaven\.com|send\.cm|ddownload\.com|terabox\.com|bowfile\.com|anonfiles\.com)[^"'\s<>\)\]]*/gi;
  const extractedMirrors = [];
  const seenMirror = new Set();
  const pushMirror = (u) => {
    const clean = decodeEntities(String(u || '')).replace(/[\\"'\s]+$/g, '').trim();
    if (!clean || seenMirror.has(clean)) return;
    seenMirror.add(clean);
    extractedMirrors.push(clean);
  };
  for (const mm of rawStr.matchAll(MIRROR_HOST_RE)) pushMirror(mm[0]);
  // Giai ma URL dang base64 (aHR0cHM6Ly8...) neu trang goc ma hoa link tai
  for (const bm of rawStr.matchAll(/\b(aHR0cHM6Ly[A-Za-z0-9+/_-]{10,220}={0,2})\b/g)) {
    try {
      const dec = atob(bm[1].replace(/-/g, '+').replace(/_/g, '/'));
      if (/^https?:\/\//i.test(dec)) {
        for (const mm2 of dec.matchAll(MIRROR_HOST_RE)) pushMirror(mm2[0]);
      }
    } catch (_) {}
  }

  let h = rawStr;
  // Xoa script, style, ads, nav, aside quang cao (giu lai nut tai trong form neu co action=https://)
  h = h
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
    .replace(/<div[^>]*class="[^"]*ad-banner[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '')
    .replace(/<aside[^>]*class="[^"]*ad-slot[^"]*"[^>]*>[\s\S]*?<\/aside>/gi, '')
    .replace(/<section[^>]*class="[^"]*author-card[^"]*"[^>]*>[\s\S]*?<\/section>/gi, '')
    .replace(/<ins[^>]*class="[^"]*adsbygoogle[^"]*"[^>]*>[\s\S]*?<\/ins>/gi, '')
    .replace(/<form\b[^>]*action=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/form>/gi, (_, actUrl, inner) => {
      const lbl = stripHtml(inner).trim();
      if (!lbl || lbl.length > 60) return '';
      return `<a href="${decodeEntities(actUrl).replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2.5 py-1 m-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-300 font-bold text-xs">${lbl}</a>`;
    })
    .replace(/<form[\s\S]*?<\/form>/gi, '');

  const collectedImages = [];
  const BTN_LINK_CLS = 'inline-flex items-center gap-1 px-2.5 py-1 m-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-sky-300 font-bold text-xs no-underline';

  // Chuyen bat ky the <a|button|span|div> nao co onclick/data-href/data-url/data-link chua URL thanh link <a> bam duoc
  h = h.replace(/<(a|button|span|div)\b([^>]*)>([\s\S]*?)<\/\1>/gi, (full, tag, attrs, inner) => {
    const lowTag = tag.toLowerCase();
    // Neu la <a> da co href="https://..." hop le thi giu nguyen cho buoc xu ly <a> ben duoi
    if (lowTag === 'a' && /\bhref\s*=\s*(?:"https?:\/\/|'https?:\/\/|https?:\/\/)/i.test(attrs)) return full;
    const dataM = attrs.match(/\b(?:data-href|data-url|data-link|data-target-url|data-download)\s*=\s*(?:"(https?:\/\/[^"]+)"|'(https?:\/\/[^']+)')/i);
    const onclickM = attrs.match(/\bonclick\s*=\s*(?:"[^"]*(https?:\/\/[^"'\s\)]+)[^"]*"|'[^']*(https?:\/\/[^"'\s\)]+)[^']*')/i);
    const b64M = attrs.match(/\b(?:data-href|data-url|data-link|data-b64|onclick)\s*=\s*["'][^"']*\b(aHR0cHM6Ly[A-Za-z0-9+/_-]{10,220}={0,2})/i);
    let targetU = (dataM && (dataM[1] || dataM[2])) || (onclickM && (onclickM[1] || onclickM[2])) || '';
    if (!targetU && b64M) {
      try {
        const dec = atob(b64M[1].replace(/-/g, '+').replace(/_/g, '/'));
        if (/^https?:\/\//i.test(dec)) targetU = dec;
      } catch (_) {}
    }
    if (!targetU) return full;
    const cleanU = decodeEntities(targetU).replace(/"/g, '&quot;');
    return `<a href="${cleanU}" target="_blank" rel="noopener noreferrer" class="${BTN_LINK_CLS}">${inner}</a>`;
  });

  // Chuan hoa anh qua /api/img-proxy
  h = h.replace(/<img\b[^>]*>/gi, (tag) => {
    const srcM = tag.match(/\b(?:data-lazy-src|data-orig-src|data-img-url|data-src|src)="([^"]+)"/i) || tag.match(/\b(?:data-lazy-src|data-orig-src|data-img-url|data-src|src)='([^']+)'/i);
    if (!srcM) return '';
    let src = decodeEntities(srcM[1]).trim();
    if (!src || src.startsWith('data:image/svg')) return '';
    if (baseUrl.includes('vietgame.asia')) {
      src = normVietgameImg(src);
    } else if (src.startsWith('//')) {
      src = 'https:' + src;
    } else if (src.startsWith('/')) {
      try {
        src = new URL(src, baseUrl).href;
      } catch (_) {}
    }
    if (!/^https?:\/\//i.test(src)) return '';
    const altM = tag.match(/\balt="([^"]*)"/i);
    const alt = altM ? decodeEntities(altM[1]).replace(/"/g, '&quot;') : '';
    const proxied = toProxy(src);
    if (!collectedImages.includes(proxied)) collectedImages.push(proxied);
    return `<img src="${proxied}" alt="${alt}" loading="lazy" decoding="async" class="robin-reader-img" />`;
  });

  // Giu <video> & <source> (clip dong GIF/WebM/MP4 trong mo ta Steam)
  h = h.replace(/<video\b([^>]*)>/gi, (_, attrs) => {
    const posterM = attrs.match(/\bposter="([^"]+)"/i);
    let posterAttr = '';
    if (posterM) {
      let pUrl = decodeEntities(posterM[1]).trim();
      if (pUrl.startsWith('//')) pUrl = 'https:' + pUrl;
      if (/^https?:\/\//i.test(pUrl)) posterAttr = ` poster="${toProxy(pUrl)}"`;
    }
    return `<video autoplay muted loop playsinline preload="metadata"${posterAttr} class="robin-reader-img">`;
  });
  h = h.replace(/<source\b([^>]*)>/gi, (_, attrs) => {
    const srcM = attrs.match(/\bsrc="([^"]+)"/i);
    if (!srcM) return '';
    let sUrl = decodeEntities(srcM[1]).trim();
    if (sUrl.startsWith('//')) sUrl = 'https:' + sUrl;
    if (!/^https?:\/\//i.test(sUrl)) return '';
    const typeM = attrs.match(/\btype="([^"]+)"/i);
    const typeAttr = typeM ? ` type="${decodeEntities(typeM[1]).replace(/"/g, '')}"` : '';
    return `<source src="${sUrl.replace(/"/g, '&quot;')}"${typeAttr} />`;
  });

  // Giu iframe YouTube/Vimeo an toan, bo iframe khac
  h = h.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, (tag) => {
    const srcM = tag.match(/\bsrc="([^"]+)"/i);
    if (!srcM) return '';
    const src = decodeEntities(srcM[1]);
    if (/youtube\.com\/embed|youtube-nocookie\.com\/embed|player\.vimeo\.com/i.test(src)) {
      return `<div class="robin-reader-video"><iframe src="${src}" frameborder="0" allowfullscreen loading="lazy"></iframe></div>`;
    }
    return '';
  });

  // Lam sach link (ho tro nhay don, nhay kep, khong nhay, mo tab moi; tao nut pill gon cho link tai mirror)
  h = h.replace(/<a\b([^>]*)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))([^>]*)>/gi, (_, pre, h1, h2, h3) => {
    let href = decodeEntities(h1 !== undefined ? h1 : (h2 !== undefined ? h2 : (h3 || ''))).trim();
    if (!href || /^javascript:/i.test(href) || href === '#') return '<span>';
    if (href.startsWith('//')) href = 'https:' + href;
    else if (href.startsWith('/')) {
      try { href = new URL(href, baseUrl).href; } catch (_) {}
    }
    const isMirrorLink = /(?:mega\.nz|mediafire|buzzheavier|pixeldrain|datanodes|vikingfile|gofile|workupload|1fichier|drive\.google|modsfire|katfile|rapidgator|qiwi\.gg|akirabox|ranoz|krakenfiles|mixdrop|ouo\.|shrinkme|ryuucloud|filecrypt|uploadhaven|terabox|bowfile)/i.test(href);
    const clsAttr = isMirrorLink ? ` class="${BTN_LINK_CLS}"` : '';
    return `<a href="${href.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer"${clsAttr}>`;
  });

  // Xoa event handlers inline & data-astro-* cho gon
  h = h
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\sdata-astro-[a-z0-9-]+(?:="[^"]*")?/gi, '')
    .replace(/\sstyle="[^"]*"/gi, '')
    .replace(/<img\s+src="/gi, '<img referrerpolicy="no-referrer" onerror="imgFallbackToProxy(this)" src="');

  // Tu dong bien cac URL dang chu thuong (https://...) thanh link bam duoc (bo qua ben trong the HTML & the <a>)
  h = h.split(/(<a\b[^>]*>[\s\S]*?<\/a>|<[^>]+>)/gi).map((part) => {
    if (!part || part.startsWith('<')) return part;
    return part.replace(/(https?:\/\/[^\s<>"'()\[\]]+)/gi, (u) => {
      const cleanU = u.replace(/[.,;:!?]+$/, '');
      const tail = u.slice(cleanU.length);
      return `<a href="${cleanU.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer" class="text-sky-400 hover:underline break-all">${cleanU}</a>${tail}`;
    });
  }).join('');

  // Neu trang goc (VD: RyuuGames) co danh sach mirror dang chu (Mediafire, MegaNZ, PixelDrain...) ma bi mat link:
  // 1) Gan lai link mirror da quet duoc tu script/data-attr; 2) Neu trang khoa link bang JS/ad-gate thi chen nut mo trang goc tai nhanh
  const hasMirrorText = /\b(?:Mediafire|MegaNZ|Buzzheavier|PixelDrain|Datanodes|VikingFile|Gofile|Workupload)\b/i.test(h);
  if (hasMirrorText && extractedMirrors.length) {
    const mirrorPairs = [
      ['Mediafire', /mediafire\.com/i],
      ['MegaNZ', /mega\.nz/i],
      ['Buzzheavier', /buzzheavier\.com/i],
      ['PixelDrain', /pixeldrain\.com/i],
      ['Datanodes', /datanodes\.to/i],
      ['VikingFile', /vikingfile\.com/i],
      ['Gofile', /gofile\.io/i],
      ['Workupload', /workupload\.com/i]
    ];
    const usedInHtml = new Set([...h.matchAll(/href="(https?:\/\/[^"]+)"/gi)].map((m) => m[1]));
    const unattached = extractedMirrors.filter((u) => !usedInHtml.has(u));
    if (unattached.length) {
      const pills = unattached.slice(0, 12).map((u) => {
        const hit = mirrorPairs.find(([, re]) => re.test(u));
        const lbl = hit ? hit[0] : (u.replace(/^https?:\/\/(?:www\.)?/i, '').split('/')[0] || 'Download');
        return `<a href="${u.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer" class="${BTN_LINK_CLS}">⬇ ${lbl} ↗</a>`;
      }).join(' ');
      h += `<div class="mt-4 p-3.5 rounded-xl bg-sky-500/10 border border-sky-400/30"><div class="text-xs font-extrabold text-sky-300 mb-2">📦 Link tải trích xuất trực tiếp:</div><div class="flex flex-wrap gap-1">${pills}</div></div>`;
    }
  } else if (hasMirrorText && baseUrl && /ryuugames\.com/i.test(baseUrl)) {
    const linkedMirrorCount = (h.match(/<a\b[^>]+href="https?:\/\/(?:www\.)?(?:mega\.nz|mediafire|buzzheavier|pixeldrain|datanodes|vikingfile|gofile|ouo\.|shrinkme)/gi) || []).length;
    if (linkedMirrorCount === 0) {
      h += `<div class="mt-4 p-3.5 rounded-xl bg-amber-500/10 border border-amber-400/35 flex flex-wrap items-center justify-between gap-3"><span class="text-xs text-amber-200 font-semibold">🔒 Các nút mirror SERVER 1/2/3 trên RyuuGames được bảo vệ bởi nút bấm JS tại trang gốc.</span><a href="${baseUrl.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs no-underline">Mở trang RyuuGames để lấy link tải ↗</a></div>`;
    }
  }

  return { html: h.trim(), images: collectedImages };
}


function classifyGameMod(name) {
  const n = String(name || '').trim();
  const low = n.toLowerCase();
  if (/walkthrough|guide|hướng dẫn/.test(low)) {
    return {
      category: 'Hướng dẫn',
      recommended: true,
      priority: 10,
      desc: 'Hướng dẫn chọn lựa chọn cốt truyện, giúp tránh bỏ lỡ cảnh ẩn và mở đúng ending mong muốn.'
    };
  }
  if (/multi\s*mod|mod\s*pack|all[- ]?in[- ]?one|aio\s*mod|urm|universal/.test(low)) {
    return {
      category: 'Mod Tổng Hợp',
      recommended: true,
      priority: 10,
      desc: 'Gói mod tổng hợp tiện lợi nhất (thường tích hợp sẵn Cheat tiền/chỉ số, gợi ý lựa chọn, mở Gallery và tuỳ chỉnh nhanh).'
    };
  }
  if (/uncensor|decensor|de-?censor|mosaic/.test(low)) {
    return {
      category: 'Gỡ Che',
      recommended: true,
      priority: 10,
      desc: 'Gỡ lớp che mờ/cắt xén để trải nghiệm đầy đủ hình ảnh gốc của game.'
    };
  }
  if (/4k|high\s*fps|60\s*fps|upscale|hd\s*mod|realistic|remaster|graphic/.test(low)) {
    return {
      category: 'Đồ Họa / FPS',
      recommended: true,
      priority: 8,
      desc: 'Nâng cấp độ phân giải ảnh/video sắc nét hơn (4K/HD) và tăng độ mượt chuyển động (60FPS).'
    };
  }
  if (/music|sound|audio|voice|ost|bgm/.test(low)) {
    return {
      category: 'Âm Thanh / Nhạc',
      recommended: true,
      priority: 8,
      desc: 'Khôi phục nhạc nền gốc hoặc bổ sung hiệu ứng âm thanh / lồng tiếng sống động hơn.'
    };
  }
  if (/gallery|unlocker|unlock|replay|100%\s*save|save\s*game/.test(low)) {
    return {
      category: 'Mở Khóa Gallery',
      recommended: true,
      priority: 7,
      desc: 'Mở khóa toàn bộ ảnh CG và cảnh trong Gallery để xem lại ngay mà không cần chơi lại từ đầu.'
    };
  }
  if (/cheat|sandbox|console|money|stat/.test(low)) {
    return {
      category: 'Cheat / Tiện Ích',
      recommended: false,
      priority: 6,
      desc: 'Hỗ trợ chỉnh nhanh tiền, chỉ số nhân vật hoặc bỏ qua các đoạn cày cuốc lặp lại.'
    };
  }
  if (/compressed|lite|port|android/.test(low)) {
    return {
      category: 'Bản Nén / Port',
      recommended: false,
      priority: 5,
      desc: 'Phiên bản nén nhẹ dung lượng hoặc bản port tối ưu cho máy yếu / điện thoại.'
    };
  }
  return {
    category: 'Mod Mở Rộng',
    recommended: false,
    priority: 4,
    desc: 'Mod cộng đồng bổ sung nội dung, cốt truyện phụ hoặc tính năng mở rộng riêng cho tựa game này.'
  };
}

function extractF95Mods(bodyHtml) {
  const mods = [];
  const seen = new Set();
  const SKIP_RE = /^(fan\s*art|fan\s*sig|off\s*topic|banner|character\s*banner|character\s*intro|wallpaper|discord|patreon|subscribestar|itch\.io|steam|mega|mediafire|pixeldrain|gofile|datanodes|vikingfile|mixdrop|workupload|buzzheavier|italian|turkish|russian|german|chinese|spanish|french|polish|portuguese|korean|japanese|vietnamese|multi\s*lang)|\btranslation\b/i;
  const MOD_KW_RE = /(mod|walkthrough|gallery|unlocker|unlock|cheat|4k|fps|music|voice|sound|uncensor|decensor|patch|save|pack|rebalance|overhaul|compressed)/i;

  // Uu tien vung Extras: ... Translations: / cuoi bai
  const extrasM = String(bodyHtml || '').match(/Extras\s*:?([\s\S]{0,4500}?)(?:Translations\s*:|This unofficial|<\/div>\s*<div class="js-selectToQuoteEnd"|$)/i);
  const scanScopes = extrasM ? [extrasM[1], String(bodyHtml || '')] : [String(bodyHtml || '')];

  for (let si = 0; si < scanScopes.length; si++) {
    const scope = scanScopes[si];
    const linkRe = /<a[^>]+href="(https?:\/\/f95zone\.to\/threads\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = linkRe.exec(scope)) !== null) {
      const href = decodeEntities(m[1]).trim();
      const rawName = stripHtml(m[2]).replace(/\*+$/g, '').trim();
      if (!rawName || rawName.length < 3 || rawName.length > 80) continue;
      if (SKIP_RE.test(rawName)) continue;
      // Neu quet toan bai (si === 1) thi bat buoc phai co tu khoa Mod/Walkthrough/Patch...
      if (si === 1 && !MOD_KW_RE.test(rawName)) continue;
      const key = rawName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const info = classifyGameMod(rawName);
      mods.push({
        name: rawName,
        url: href,
        category: info.category,
        recommended: info.recommended,
        priority: info.priority,
        desc: info.desc
      });
    }
  }
  return mods.sort((a, b) => b.priority - a.priority).slice(0, 14);
}

function buildEngineModTips(title, tags, sourceKind) {
  const joined = `${title || ''} ${(tags || []).join(' ')}`.toLowerCase();
  const tips = [];
  if (/ren'?py/.test(joined)) {
    tips.push(
      { name: "Universal Ren'Py Mod (URM)", category: 'Mod Tổng Hợp', recommended: true, desc: "Bật nhanh Walkthrough gợi ý lựa chọn, chỉnh biến/tiền, tua nhanh và mở khóa toàn bộ Gallery cho hầu hết game Ren'Py." },
      { name: "Ren'Py Save Editor", category: 'Chỉnh Save', recommended: false, desc: 'Chỉnh sửa file save trực tiếp trên trình duyệt (tiền, điểm thân mật, chỉ số) mà không cần cài vào thư mục game.' }
    );
  } else if (/rpg\s*maker|rpgm/.test(joined)) {
    tips.push(
      { name: 'RPG Maker Cheat Menu / MTool', category: 'Cheat / Tiện Ích', recommended: true, desc: 'Hỗ trợ chỉnh vàng, kinh nghiệm, bất tử, tăng tốc di chuyển và dịch nhanh cho game làm bằng RPG Maker MV/MZ.' },
      { name: 'Uncensor / Decensor Patch', category: 'Gỡ Che', recommended: true, desc: 'Nên kiểm tra bản vá gỡ che (nếu game gốc từ Nhật/DLsite có che mờ) để xem trọn vẹn hình ảnh.' }
    );
  } else if (/unity/.test(joined)) {
    tips.push(
      { name: 'BepInEx + XUnity / Uncensor', category: 'Mod Nền Tảng', recommended: true, desc: 'Bộ khung mod chuẩn cho game Unity 18+, hỗ trợ cài thêm mod camera, gỡ che và tối ưu hiệu năng.' }
    );
  } else if (/unreal|ue4|ue5/.test(joined)) {
    tips.push(
      { name: 'UE4SS / Universal Unreal Unlocker', category: 'Mod Nền Tảng', recommended: true, desc: 'Hỗ trợ mở khóa Free Camera, tinh chỉnh đồ họa và nạp mod pak cho game 18+ dùng Unreal Engine.' }
    );
  }

  if (sourceKind === 'steam18') {
    tips.unshift(
      { name: 'R18 / Uncensor Patch (Steam)', category: 'Gỡ Che', recommended: true, desc: 'Nhiều game 18+ trên Steam bị cắt bớt nội dung gốc — nên tải bản Patch R18 miễn phí từ trang chủ nhà phát hành hoặc Steam Guides.' }
    );
    if (tips.length < 2) {
      tips.push({ name: 'Steam Guides & 100% Save / Gallery', category: 'Hướng Dẫn', recommended: false, desc: 'Xem mục Guides trên Steam Community để lấy Walkthrough mở khóa đủ Ending và file Save 100% Gallery.' });
    }
  } else if (sourceKind === 'vndb') {
    tips.unshift(
      { name: '18+ Restoration / Uncensor Patch', category: 'Gỡ Che', recommended: true, desc: 'Bản vá khôi phục nội dung 18+ hoặc gỡ che cho Visual Novel (thường được cộng đồng cập nhật theo từng bản phát hành trên VNDB).' }
    );
    tips.push({ name: 'Walkthrough / Flowchart Route Guide', category: 'Hướng Dẫn', recommended: true, desc: 'Visual Novel nhiều nhánh nên dùng kèm bảng hướng dẫn lựa chọn (Route Guide) để không bỏ lỡ True Ending và CG ẩn.' });
  } else if (sourceKind === 'dlsite') {
    if (!tips.some((t) => t.category === 'Gỡ Che')) {
      tips.unshift({ name: 'Mosaic Decensor / Uncensor Mod', category: 'Gỡ Che', recommended: true, desc: 'Game Nhật trên DLsite mặc định có lớp che mosaic — nên kiểm tra bản mod gỡ che từ cộng đồng nếu muốn xem ảnh gốc.' });
    }
    if (tips.length < 2) {
      tips.push({ name: 'MTool / Save Unlocker', category: 'Mở Khóa Gallery', recommended: false, desc: 'Hỗ trợ mở nhanh toàn bộ Recollection / CG Gallery và dịch trực tiếp cho các game indie Nhật.' });
    }
  } else if (sourceKind === 'itch' && tips.length === 0) {
    tips.push(
      { name: 'Walkthrough & Save Editor', category: 'Hướng Dẫn', recommended: true, desc: 'Kiểm tra mục Devlog / Community trên Itch.io để lấy hướng dẫn chọn nhánh hoặc công cụ chỉnh save phù hợp engine.' }
    );
  }
  return tips;
}

function bbcodeToHtml(text) {
  let s = String(text || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  s = s
    .replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, '<a href="$1" target="_blank" rel="noopener noreferrer">$2</a>')
    .replace(/\[b\]([\s\S]*?)\[\/b\]/gi, '<strong>$1</strong>')
    .replace(/\[i\]([\s\S]*?)\[\/i\]/gi, '<em>$1</em>')
    .replace(/\[spoiler\]([\s\S]*?)\[\/spoiler\]/gi, '<span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">[Spoiler ẩn]</span>')
    .replace(/\[\/?[a-z]+(?:=[^\]]+)?\]/gi, '');
  return s.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
}

async function handleDetailRequest(url, env) {
  const targetUrl = String(url.searchParams.get('url') || '').trim();
  const appIdParam = String(url.searchParams.get('appid') || '').trim();
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return Response.json({ error: 'Thiếu đường dẫn bài viết hợp lệ.' }, { status: 400 });
  }

  let parsedHost = '';
  try {
    parsedHost = new URL(targetUrl).hostname.toLowerCase();
  } catch (_) {
    return Response.json({ error: 'URL không hợp lệ.' }, { status: 400 });
  }

  // 1. STEAM APP DETAIL (ca SFW va 18+)
  const steamM = targetUrl.match(/store\.steampowered\.com\/app\/(\d+)/i);
  const steamAppId = appIdParam || (steamM ? steamM[1] : '');
  if (steamAppId) {
    try {
      const r = await fetchWithTimeout(
        `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(steamAppId)}&cc=VN&l=vietnamese`,
        { headers: { 'User-Agent': UA, 'Accept': 'application/json' } },
        8000
      );
      if (r && r.ok) {
        const json = await r.json();
        const entry = json && json[steamAppId];
        if (entry && entry.success && entry.data) {
          const d = entry.data;
          let descRaw = d.detailed_description || d.about_the_game || d.short_description || '';
          if (stripHtml(descRaw).length < 120) {
            try {
              const rEn = await fetchWithTimeout(
                `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(steamAppId)}&cc=US&l=english`,
                { headers: { 'User-Agent': UA, 'Accept': 'application/json' } },
                4500
              );
              if (rEn && rEn.ok) {
                const jEn = await rEn.json();
                const dEn = jEn && jEn[steamAppId] && jEn[steamAppId].data;
                if (dEn && (dEn.detailed_description || dEn.about_the_game)) {
                  descRaw = dEn.detailed_description || dEn.about_the_game || descRaw;
                }
              }
            } catch (_) {}
          }
          const cleaned = sanitizeReaderHtml(descRaw, targetUrl);
          const shots = Array.isArray(d.screenshots)
            ? d.screenshots.slice(0, 25).map((s) => toProxy(s.path_thumbnail || s.path_full)).filter(Boolean)
            : [];
          const priceStr = d.is_free
            ? 'Miễn phí'
            : (d.price_overview
              ? `${d.price_overview.final_formatted}${d.price_overview.discount_percent > 0 ? ` (-${d.price_overview.discount_percent}%)` : ''}`
              : 'Chưa công bố giá');
          const genres = Array.isArray(d.genres) ? d.genres.map((g) => g.description).filter(Boolean) : [];
          const devs = Array.isArray(d.developers) ? d.developers.join(', ') : '';
          const pubs = Array.isArray(d.publishers) ? d.publishers.join(', ') : '';
          const hasVi = /vietnamese|tiếng việt/i.test(d.supported_languages || '');
          const pcMin = d.pc_requirements && d.pc_requirements.minimum ? sanitizeReaderHtml(d.pc_requirements.minimum, targetUrl).html : '';
          const pcRec = d.pc_requirements && d.pc_requirements.recommended ? sanitizeReaderHtml(d.pc_requirements.recommended, targetUrl).html : '';

          return Response.json({
            kind: 'steam',
            title: d.name || '',
            cover: d.header_image ? toProxy(d.header_image) : '',
            excerpt: stripHtml(d.short_description || ''),
            author: devs || pubs || 'Steam Store',
            date: (d.release_date && d.release_date.date) || '',
            sourceUrl: targetUrl,
            bodyHtml: cleaned.html,
            images: shots,
            meta: {
              price: priceStr,
              developers: devs,
              publishers: pubs,
              genres,
              metacritic: d.metacritic ? d.metacritic.score : null,
              hasVietnamese: hasVi,
              pcMin,
              pcRec,
              mods: ((d.content_descriptors && Array.isArray(d.content_descriptors.ids) && (d.content_descriptors.ids.includes(3) || d.content_descriptors.ids.includes(4))) || /sexual|nudity|hentai|nsfw|adult/i.test(`${d.name || ''} ${genres.join(' ')} ${d.short_description || ''}`))
                ? buildEngineModTips(d.name || '', genres, 'steam18')
                : []
            }
          }, { headers: { 'Cache-Control': 'public, max-age=600' } });
        }
      }
    } catch (_) {}
  }

  // 2. VIETGAME.ASIA FULL ARTICLE READER
  if (parsedHost.endsWith('vietgame.asia')) {
    try {
      const r = await fetchWithTimeout(targetUrl, {
        headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml' }
      }, 8500);
      if (r && r.ok) {
        const html = await r.text();
        const ogTitleM = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)
          || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
        const ogDescM = html.match(/<meta[^>]+property="og:description"[^>]+content="([^"]+)"/i);
        const ogImgM = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
        const timeM = html.match(/<time[^>]*datetime="([^"]+)"[^>]*>([\s\S]*?)<\/time>/i);
        const authorM = html.match(/class="[^"]*article-header__bylines[^"]*"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i)
          || html.match(/<meta[^>]+name="author"[^>]+content="([^"]+)"/i);

        // Vietgame.asia: giu ~60-65% noi dung chinh cua bai viet (khong cat qua 50%) + giu day du tat ca hinh anh minh hoa & trailer YouTube
        const artM = html.match(/<article[^>]*class="[^"]*\barticle\b[^"]*"[^>]*>([\s\S]*?)<\/article>/i);
        const artScope = artM ? artM[1] : html;
        const bodyChunks = [...artScope.matchAll(/<div[^>]*class="[^"]*article-body[^"]*"[^>]*>([\s\S]*?)<\/div>(?=\s*(?:<div[^>]*class="[^"]*(?:ad-banner|article-body)|<section|<footer|<\/article))/gi)]
          .map((x) => x[1]);
        const cleanScope = (bodyChunks.length ? bodyChunks.join('\n') : artScope)
          .replace(/<header[^>]*class="[^"]*article-header[^"]*"[^>]*>[\s\S]*?<\/header>/gi, '')
          .replace(/<figure[^>]*class="[^"]*article-hero[^"]*"[^>]*>[\s\S]*?<\/figure>/gi, '')
          .replace(/<div[^>]*class="[^"]*ad-banner[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '')
          .replace(/<aside[^>]*class="[^"]*ad-slot[^"]*"[^>]*>[\s\S]*?<\/aside>/gi, '')
          .replace(/<section[^>]*class="[^"]*author-card[^"]*"[^>]*>[\s\S]*?<\/section>/gi, '');

        const cleanedFull = sanitizeReaderHtml(cleanScope, targetUrl);
        const coverRaw = ogImgM ? normVietgameImg(ogImgM[1]) : '';
        const tags = [...artScope.matchAll(/<a[^>]+href="\/tag\/[^"]+"[^>]*>([\s\S]*?)<\/a>/gi)]
          .map((x) => stripHtml(x[1])).filter(Boolean).slice(0, 10);

        // Tach cac khoi block (p, h2, h3, figure, ul, ol, blockquote, video) de giu ~60-65% text nhung giu FULL toan bo anh & video
        const blockRe = /<(p|h2|h3|figure|ul|ol|blockquote|div\s+class="robin-reader-video")\b[^>]*>[\s\S]*?<\/(?:p|h2|h3|figure|ul|ol|blockquote|div)>/gi;
        const blocks = [...cleanedFull.html.matchAll(blockRe)].map((m) => m[0]);
        const textBlocks = blocks.filter((b) => !/^<(?:figure|div\s+class="robin-reader-video")/i.test(b));
        const totalTextChars = textBlocks.reduce((acc, b) => acc + stripHtml(b).length, 0);
        const targetChars = Math.max(600, Math.round(totalTextChars * 0.65));

        const keptBlocks = [];
        let accChars = 0;
        let trimmed = false;
        for (const b of blocks) {
          const isMedia = /^<(?:figure|div\s+class="robin-reader-video")/i.test(b);
          if (isMedia) {
            // Luon giu day du anh & video trong bai
            keptBlocks.push(b);
          } else if (!trimmed) {
            keptBlocks.push(b);
            accChars += stripHtml(b).length;
            if (accChars >= targetChars && textBlocks.length >= 4) {
              trimmed = true;
            }
          }
        }
        const previewHtml = keptBlocks.length ? keptBlocks.join('\n') : cleanedFull.html;

        const wordCount = stripHtml(cleanScope).split(/\s+/).filter(Boolean).length;
        const readMinutes = Math.max(1, Math.round(wordCount / 220));

        return Response.json({
          kind: 'vietgame_preview',
          sourceLabel: 'Vietgame.asia',
          title: cleanVietgameTitle(stripHtml(ogTitleM ? ogTitleM[1] : '')),
          cover: coverRaw ? toProxy(coverRaw) : '',
          excerpt: ogDescM ? decodeEntities(ogDescM[1]) : '',
          author: authorM ? stripHtml(authorM[1]) : 'Vietgame.asia',
          date: timeM ? (stripHtml(timeM[2]) || fmtDateVi(timeM[1])) : '',
          sourceUrl: targetUrl,
          bodyHtml: previewHtml,
          images: cleanedFull.images.slice(0, 20),
          meta: {
            tags,
            readMinutes,
            photoCount: cleanedFull.images.length,
            isTrimmed: trimmed
          }
        }, { headers: { 'Cache-Control': 'public, max-age=600' } });
      }
    } catch (_) {}
  }

  // 3. VNDB DETAIL (v12345)
  const vndbM = targetUrl.match(/vndb\.org\/(v\d+)/i);
  if (vndbM) {
    try {
      const r = await fetchWithTimeout('https://api.vndb.org/kana/vn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
        body: JSON.stringify({
          filters: ['id', '=', vndbM[1]],
          fields: 'id,title,alttitle,released,rating,votecount,length_minutes,image.url,image.thumbnail,screenshots.thumbnail,screenshots.url,developers.name,description,tags.name'
        })
      }, 5000);
      if (r && r.ok) {
        const d = await r.json();
        const vn = d && Array.isArray(d.results) && d.results[0];
        if (vn) {
          const devs = Array.isArray(vn.developers) ? vn.developers.map((x) => x.name).filter(Boolean).join(', ') : 'VNDB';
          const shots = Array.isArray(vn.screenshots) ? vn.screenshots.slice(0, 18).map((s) => toProxy(s.thumbnail || s.url)).filter(Boolean) : [];
          const tags = Array.isArray(vn.tags) ? vn.tags.slice(0, 20).map((t) => t.name).filter(Boolean) : [];
          const star5 = vn.rating ? Math.min(5, Math.round((Number(vn.rating) / 20) * 10) / 10) : null;
          return Response.json({
            kind: 'vndb',
            title: vn.title || '',
            cover: (vn.image && vn.image.url) ? toProxy(vn.image.url) : '',
            excerpt: vn.alttitle ? `Tên gốc: ${vn.alttitle}` : '',
            author: devs,
            date: fmtDateVi(vn.released),
            sourceUrl: targetUrl,
            bodyHtml: bbcodeToHtml(vn.description || 'Chưa có mô tả chi tiết trên VNDB.'),
            images: shots,
            meta: {
              developers: devs,
              genres: tags,
              ratingText: star5 ? `★ ${star5.toFixed(1)}/5 (${vn.votecount || 0} votes)` : '',
              lengthHours: vn.length_minutes ? `~${Math.round(vn.length_minutes / 60)} giờ chơi` : '',
              mods: buildEngineModTips(vn.title || '', tags, 'vndb')
            }
          }, { headers: { 'Cache-Control': 'public, max-age=600' } });
        }
      }
    } catch (_) {}
  }

  // 4. GAME CATALOG DETAIL CHO F95ZONE, DLSITE R18, ITCH.IO 18+ (Day du mo ta, tags & toi da 15 anh screenshots)
  try {
    const hdrs = { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml' };
    if (parsedHost.includes('f95zone.to') && env && env.F95_COOKIE) {
      const ck = String(env.F95_COOKIE).trim();
      hdrs.Cookie = ck.includes('=') ? ck : `xf_user=${ck}`;
    } else if (parsedHost.includes('dlsite.com')) {
      hdrs.Cookie = 'adultchecked=1; locale=en_US';
    }
    const r = await fetchWithTimeout(targetUrl, { headers: hdrs }, 8500);
    if (r && r.ok) {
      const html = await r.text();
      const ogTitleM = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)
        || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const ogDescM = html.match(/<meta[^>]+property="og:description"[^>]+content="([^"]+)"/i)
        || html.match(/<meta[^>]+name="description"[^>]+content="([^"]+)"/i);
      const ogImgM = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);

      let bodyRaw = '';
      let extraShots = [];
      let tags = [];
      let devName = parsedHost.replace(/^www\./, '');
      let priceStr = '';
      let modsList = [];

      let f95Info = null;
      let f95Downloads = [];
      let f95ChangelogVersions = [];
      const extractF95ChangelogVersions = (rawHtml, curVer, threadUpd) => {
        const list = [];
        const addVer = (ver, date, notes) => {
          const v = String(ver || '').replace(/\s+/g, ' ').trim();
          if (!v || v.length > 48) return;
          const k = v.toLowerCase();
          if (list.some((x) => x.version.toLowerCase() === k)) return;
          list.push({ version: v, date: date || '', notes: (Array.isArray(notes) ? notes : []).slice(0, 6) });
        };
        if (curVer) addVer(curVer, threadUpd || '', ['Phiên bản mới nhất hiện tại trên F95Zone Live']);
        if (!rawHtml) return list;
        const plainAll = decodeEntities(
          rawHtml
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
        );
        // Find changelog zone if present, else scan whole post for version headings
        const chIdx = plainAll.search(/\b(?:change\s*log|version\s*history|update\s*log)\b/i);
        const dlIdx = plainAll.search(/\bDOWNLOAD\b/i);
        const scope = chIdx >= 0
          ? plainAll.slice(chIdx, dlIdx > chIdx ? dlIdx : plainAll.length)
          : plainAll.slice(0, dlIdx > 0 ? dlIdx : plainAll.length);
        const lines = scope.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
        let cur = null;
        const VER_LINE_RE = /^(?:(?:version|ver\.?|build|update|release|episode|ep\.?|chapter|ch\.?)\s+)?(v?\d+(?:\.\d+){1,3}[a-z0-9\-_]*(?:\s*&\s*v?\d+(?:\.\d+){1,3}[a-z0-9\-_]*)?|ep\.?\s*\d+(?:\.\d+)?|ch\.?\s*\d+(?:\.\d+)?|final(?:\s+v?\d+(?:\.\d+)*)?)(?:\s*[:\-–—(]\s*([\d\/\-\.]{6,14}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})?\)?.*)?$/i;
        for (const ln of lines) {
          if (/^(?:spoiler|show|hide|n\/a|changelog:?|change\s*log:?)$/i.test(ln)) continue;
          const m = ln.match(VER_LINE_RE);
          if (m && ln.length <= 65) {
            if (cur) addVer(cur.version, cur.date, cur.notes);
            cur = { version: m[1].trim(), date: (m[2] || '').trim(), notes: [] };
          } else if (cur && cur.notes.length < 6 && ln.length >= 3 && ln.length <= 180) {
            cur.notes.push(ln.replace(/^[-•*]+\s*/, ''));
          }
        }
        if (cur) addVer(cur.version, cur.date, cur.notes);
        return list.slice(0, 20);
      };
      const extractF95DownloadGroups = (rawHtml) => {
        if (!rawHtml) return [];
        const dlStartM = rawHtml.match(/\bDOWNLOAD\b[\s\S]*/i);
        const scope = dlStartM ? dlStartM[0] : rawHtml;
        // Split into lines by <br>, </p>, </div>, </li>
        const lines = scope.split(/<br\s*\/?>|<\/(?:p|div|li|tr)>/i);
        const groups = [];
        const HOST_RE = /(mega\.nz|megaup|mediafire|gofile|pixeldrain|buzzheavier|datanodes|mixdrop|workupload|uploadhaven|krakenfiles|files\.fm|catbox|anonfiles|bunkr|cyberfile|send\.cm|ranoz|vikingfile|rootz|f95zone\.to\/masked|drive\.google|dropbox|1fichier|rapidgator|nitroflare|katfile)/i;
        for (const line of lines) {
          const links = [];
          for (const am of line.matchAll(/<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
            const href = decodeEntities(am[1]).trim();
            const label = stripHtml(am[2]).trim();
            if (!href || !label || label.length > 45) continue;
            if (/^https?:\/\/f95zone\.to\/(?:members|tags|forums|threads\/[^/]+\/page)/i.test(href)) continue;
            if (!HOST_RE.test(href) && !/\b(mega|mediafire|gofile|pixeldrain|buzzheavier|datanodes|mixdrop|workupload|mirror|download|drive|win|mac|linux|android|apk|patch|mod|walkthrough|tutorial|extra|compressed)\b/i.test(label)) continue;
            if (!links.some((x) => x.url === href)) links.push({ label, url: href });
          }
          if (!links.length) continue;
          const plainLine = stripHtml(line);
          const platM = plainLine.match(/^\s*([A-Za-z0-9\/+\- ]{2,28})\s*:/);
          const platform = platM ? platM[1].trim() : (groups.length ? 'Khác' : 'Download');
          const ex = groups.find((g) => g.platform.toLowerCase() === platform.toLowerCase());
          if (ex) {
            for (const lk of links) { if (!ex.links.some((x) => x.url === lk.url)) ex.links.push(lk); }
          } else {
            groups.push({ platform, links });
          }
        }
        return groups.slice(0, 12);
      };
      const stripF95ChangelogHtml = (rawHtml) => {
        if (!rawHtml) return '';
        let s = rawHtml;
        // 1) Remove XenForo spoiler blocks that are changelogs or old version logs
        s = s.replace(/<div[^>]+class="[^"]*bbCodeSpoiler[^"]*"[^>]*>[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/gi, (blk) => {
          const plain = stripHtml(blk).toLowerCase();
          if (/\b(changelog|change\s*log|old\s*version|previous\s*version|version\s*history|patch\s*notes?|what'?s\s*new)\b/i.test(plain)
            || /^\s*(?:spoiler\s*:?\s*)?(?:v?\d+\.\d+|ep\.?\s*\d+|ch\.?\s*\d+|update\s+\d)/i.test(plain)) {
            return '';
          }
          return blk;
        });
        // 2) Remove explicit Changelog heading/section up to DOWNLOAD / INSTALLATION / EXTRAS / SUPPORT / end
        s = s.replace(/(?:<(?:b|strong|h[1-6]|span|p|div)[^>]*>\s*)*(?:change\s*log|version\s*history|update\s*log)\s*:?\s*(?:<\/(?:b|strong|h[1-6]|span|p|div)>\s*)*[\s\S]*?(?=(?:<(?:b|strong|h[1-6]|span|p|div)[^>]*>\s*)*(?:download|installation|install\s*instructions|extras|mirrors?)\b|$)/gi, '');
        // 3) Remove standalone leftover version changelog paragraphs like "v0.06 & v0.07 N/A" or "v0.05 Spoiler -quest 5..."
        s = s.replace(/(?:<(?:b|strong|p|div)[^>]*>\s*)*v\d+\.\d+(?:\s*&amp;\s*v\d+\.\d+|\s*&\s*v\d+\.\d+)?\s*(?:<\/(?:b|strong|p|div)>\s*)*(?:<br\s*\/?>\s*)*(?:N\/A|Spoiler[\s\S]*?)(?=(?:<(?:b|strong|p|div)[^>]*>\s*)*(?:v\d+\.\d+|download|extras|installation)\b|$)/gi, '');
        return s;
      };
      const annotateF95DownloadsHtml = (cleanHtml, verStr) => {
        if (!cleanHtml || !verStr) return cleanHtml;
        const safeVer = verStr.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        let out = cleanHtml.replace(
          /(<(?:b|strong|h[2-4]|p)[^>]*>\s*DOWNLOAD\s*)(<\/(?:b|strong|h[2-4]|p)>)/gi,
          `$1<span class="f95-dl-ver"> · Phiên bản hiện tại: ${safeVer}</span>$2`
        );
        out = out.replace(
          /(<(?:b|strong)[^>]*>\s*(?:Win(?:dows)?|Mac(?:OS)?|Linux|Android|PC|Win\/Linux|Win\/Mac)\s*)(:?\s*<\/(?:b|strong)>)/gi,
          `$1 (${safeVer})$2`
        );
        out = out.replace(
          /(>\s*)(Win(?:dows)?|Mac(?:OS)?|Linux|Android)(\s*:\s*<a\b)/gi,
          `$1$2 (${safeVer})$3`
        );
        return out;
      };
      if (parsedHost.includes('f95zone.to')) {
        // Lay toan bo bai gioi thieu dau tien trong thread F95Zone (khong bi cat som boi </div> con)
        const firstArtM = html.match(/<article[^>]*class="[^"]*message-body[^"]*"[^>]*>([\s\S]*?)<\/article>/i);
        const artHtml = firstArtM ? firstArtM[1] : html;
        const bbM = artHtml.match(/<div class="bbWrapper">([\s\S]*?)(?:<div class="js-selectToQuoteEnd">|<\/article>|$)/i);
        if (bbM) bodyRaw = bbM[1];
        // Thu thap tat ca anh attachments HD tu F95Zone (ca src, data-src, href)
        const shotSet = new Set();
        for (const am of (bodyRaw || artHtml).matchAll(/https?:\/\/(?:attachments|preview)\.f95zone\.to\/[^"'\s<>)]+\.(?:jpg|jpeg|png|webp)/gi)) {
          const full = normF95Url(am[0]);
          if (full && !/avatar|icon|logo|smilie|emoji/i.test(full)) shotSet.add(toProxy(full));
        }
        extraShots = [...shotSet].slice(0, 30);
        tags = [...html.matchAll(/<a[^>]+class="[^"]*tagItem[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)]
          .map((x) => stripHtml(x[1])).filter(Boolean).slice(0, 30);
        // Boc tach day du thong tin phien ban hien tai + metadata F95Zone Live
        const plainBody = decodeEntities((bodyRaw || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n').replace(/<[^>]+>/g, ' '));
        const pickField = (re) => {
          const m = plainBody.match(re);
          return m ? m[1].replace(/\s+/g, ' ').trim() : '';
        };
        const titleStr = stripHtml(ogTitleM ? ogTitleM[1] : '');
        const verFromTitleM = titleStr.match(/\[((?:v\d|final|completed|ep\.?\s*\d|ch\.?\s*\d|20\d{2}-\d{2}-\d{2})[^\]]{0,35})\]/i);
        const verVal = pickField(/(?:^|\n)\s*Version\s*:\s*([^\n]{1,60})/i) || (verFromTitleM ? verFromTitleM[1].trim() : '');
        const devVal = pickField(/(?:^|\n)\s*Developer\s*:\s*([^\n]{2,120})/i);
        if (devVal) devName = devVal.replace(/\s+(?:Patreon|SubscribeStar|Itch\.io|Steam|DLSite|Ci-En|Twitter|Discord|Website).*$/i, '').trim() || devVal;
        // Doc nhan Engine & Trang thai (Completed / Abandoned / On Hold) tu tieu de thread
        let f95Engine = '';
        let f95Status = '';
        const h1M = html.match(/<h1[^>]*class="[^"]*p-title-value[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
        if (h1M) {
          for (const lm of h1M[1].matchAll(/<span[^>]+class="[^"]*label[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)) {
            const lv = stripHtml(lm[1]).trim();
            const low = lv.toLowerCase();
            if (low === 'completed' || low === 'complete') f95Status = 'Completed';
            else if (low === 'abandoned' || low === 'abandon') f95Status = 'Abandoned';
            else if (low === 'onhold' || low === 'on hold' || low === 'on-hold') f95Status = 'On Hold';
            else if (/^(adrift|flash|godot|html|java|others|qsp|rags|rpgm|ren'py|tads|unity|unreal engine|webgl|wolf rpg)$/i.test(low)) f95Engine = lv;
          }
        }
        f95Info = {
          version: verVal,
          threadUpdated: pickField(/(?:^|\n)\s*Thread\s*Updated\s*:\s*([^\n]{2,40})/i),
          releaseDate: pickField(/(?:^|\n)\s*Release\s*Date\s*:\s*([^\n]{2,40})/i),
          originalTitle: pickField(/(?:^|\n)\s*Original\s*Title\s*:\s*([^\n]{1,120})/i),
          developer: devVal || devName,
          censored: pickField(/(?:^|\n)\s*Censored\s*:\s*([^\n]{2,60})/i),
          os: pickField(/(?:^|\n)\s*OS\s*:\s*([^\n]{2,80})/i),
          language: pickField(/(?:^|\n)\s*Language\s*:\s*([^\n]{2,120})/i),
          store: pickField(/(?:^|\n)\s*Store\s*:\s*([^\n]{2,80})/i),
          engine: f95Engine,
          f95Status
        };
        modsList = extractF95Mods(bodyRaw || artHtml);
        // Bo toan bo Changelog cua F95Zone, chi giu Overview + Thong tin phien ban hien tai + Anh + Download
        f95ChangelogVersions = extractF95ChangelogVersions(bodyRaw, f95Info ? f95Info.version : '', f95Info ? f95Info.threadUpdated : '');
        bodyRaw = stripF95ChangelogHtml(bodyRaw);
        f95Downloads = extractF95DownloadGroups(bodyRaw);
      } else if (parsedHost.includes('dlsite.com')) {
        const dlM = html.match(/<div[^>]+class="[^"]*work_parts_container[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<!--/i)
          || html.match(/<div[^>]+itemprop="description"[^>]*>([\s\S]*?)<\/div>/i);
        if (dlM) bodyRaw = dlM[1];
        const shotSet = new Set();
        for (const sm of html.matchAll(/(?:https?:)?\/\/img\.dlsite\.jp\/modpub\/images2\/work\/[^"'\s<>]+_img_(?:main|smp\d+)\.(?:jpg|jpeg|png|webp)/gi)) {
          const u = sm[0].startsWith('//') ? 'https:' + sm[0] : sm[0];
          shotSet.add(toProxy(u));
        }
        extraShots = [...shotSet].slice(0, 25);
        const makerM = html.match(/<span[^>]+class="[^"]*maker_name[^"]*"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
        if (makerM) devName = stripHtml(makerM[1]);
        tags = [...html.matchAll(/<div[^>]+class="[^"]*main_genre[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)]
          .flatMap((x) => [...x[1].matchAll(/<a[^>]*>([\s\S]*?)<\/a>/gi)].map((a) => stripHtml(a[1])))
          .filter(Boolean).slice(0, 20);
        const priceM = html.match(/<strong[^>]+class="[^"]*price[^"]*"[^>]*>([\s\S]*?)<\/strong>/i);
        if (priceM) priceStr = stripHtml(priceM[1]);
      } else if (parsedHost.includes('ryuugames.com')) {
        const cleanRyuuBody = (raw) => String(raw || '')
          .replace(/<div[^>]+class="[^"]*(?:td-post-sharing|td-a-rec|code-block|sharedaddy|related-posts|td_block_related_posts|yarpp|jp-relatedposts|wp-block-adv)[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '')
          .replace(/<ins[^>]*>[\s\S]*?<\/ins>/gi, '');
        const bodyM = html.match(/<div[^>]+class="[^"]*(?:td-post-content|entry-content)[^"]*"[^>]*>([\s\S]*?)(?:<footer|<div[^>]+class="[^"]*(?:td-post-source-tags|td-post-sharing-bottom|td_block_related_posts|comments-area))/i)
          || html.match(/<div[^>]+class="[^"]*(?:td-post-content|entry-content)[^"]*"[^>]*>([\s\S]*?)<\/article>/i)
          || html.match(/<article[^>]*>([\s\S]*?)<\/article>/i)
          || html.match(/<div[^>]+class="[^"]*(?:td-post-content|entry-content)[^"]*"[^>]*>([\s\S]*?)<\/div>\s*(?:<\/main>|<\/section>|<\/body>|$)/i);
        if (bodyM) bodyRaw = cleanRyuuBody(bodyM[1]);
        if (!bodyRaw || bodyRaw.length < 120) {
          try {
            const slugM = targetUrl.match(/ryuugames\.com\/([^\/?#]+)\/?/i);
            if (slugM && slugM[1]) {
              const wr = await fetchWithTimeout(`https://www.ryuugames.com/wp-json/wp/v2/posts?slug=${encodeURIComponent(slugM[1])}&_embed`, {
                headers: { 'User-Agent': UA, 'Accept': 'application/json' }
              }, 4500);
              if (wr && wr.ok) {
                const posts = await wr.json().catch(() => null);
                if (Array.isArray(posts) && posts[0] && posts[0].content && posts[0].content.rendered) {
                  bodyRaw = cleanRyuuBody(posts[0].content.rendered);
                }
              }
            }
          } catch (_) {}
        }
        const plainBody = stripHtml(String(bodyRaw || html).replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n'));
        const pickField = (re) => {
          const fm = plainBody.match(re);
          return fm ? fm[1].trim().replace(/\s+/g, ' ').slice(0, 220) : '';
        };
        const rDev = pickField(/Developer\s*[:：]\s*([^\n\r]+?)(?=\s*(?:Released\s*date|Release\s*date|Language|Original\s*Title|Title\s*[:：]|Steam\s*[:：]|DLsite|VNDB|Genre|Description|18\+|Download|https?:\/\/)|\n|\r|$)/i);
        if (rDev) devName = rDev.replace(/\.$/, '').trim().slice(0, 65);
        const shotSet = new Set();
        const imgScope = bodyRaw || html;
        for (const im of imgScope.matchAll(/(?:data-lazy-src|data-src|data-img-url|src)=["'](https?:\/\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>]*)?)["']/gi)) {
          const u = decodeEntities(im[1]);
          if (/logo|avatar|gravatar|favicon|banner|vip|patreon|discord-btn|150x150|100x70|218x150/i.test(u)) continue;
          shotSet.add(toProxy(u));
        }
        extraShots = [...shotSet].slice(0, 25);
        tags = [...html.matchAll(/<a[^>]+href="https?:\/\/(?:www\.)?ryuugames\.com\/(?:tag|category)\/[^"]+"[^>]*>([\s\S]*?)<\/a>/gi)]
          .map((x) => stripHtml(x[1]).trim())
          .filter((t) => t && t.length < 40 && !/^(home|uncategorized|vip|how to download)$/i.test(t))
          .slice(0, 20);
        tags = [...new Set(tags)];
      } else if (parsedHost.includes('itch.io')) {
        const itM = html.match(/<div[^>]+class="[^"]*formatted_description[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
        if (itM) bodyRaw = itM[1];
        const shotSet = new Set();
        for (const sm of html.matchAll(/https?:\/\/img\.itch\.zone\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)/gi)) {
          if (!/315x250|favicon|avatar/i.test(sm[0])) shotSet.add(toProxy(sm[0]));
        }
        extraShots = [...shotSet].slice(0, 25);
        const authM = html.match(/<td>Author<\/td>\s*<td><a[^>]*>([\s\S]*?)<\/a>/i);
        if (authM) devName = stripHtml(authM[1]);
        tags = [...html.matchAll(/<a[^>]+href="https?:\/\/itch\.io\/games\/tag-[^"]+"[^>]*>([\s\S]*?)<\/a>/gi)]
          .map((x) => stripHtml(x[1])).filter(Boolean).slice(0, 20);
      }

      const balanceDivTags = (h) => {
        if (!h) return '';
        let depth = 0;
        let out = h.replace(/<(\/)?div\b[^>]*>/gi, (m, isClose) => {
          if (isClose) {
            if (depth <= 0) return '';
            depth--;
            return '</div>';
          }
          depth++;
          return m;
        });
        while (depth > 0) { out += '</div>'; depth--; }
        return out;
      };
      const cleaned = bodyRaw ? sanitizeReaderHtml(bodyRaw, targetUrl) : { html: '', images: [] };
      if (cleaned.html) {
        cleaned.html = balanceDivTags(cleaned.html);
      }
      if (f95Info && f95Info.version && cleaned.html) {
        cleaned.html = annotateF95DownloadsHtml(cleaned.html, f95Info.version);
      }
      const allShots = [...new Set([...extraShots, ...cleaned.images])].slice(0, 30);
      const rawOgImg = ogImgM ? decodeEntities(ogImgM[1]) : '';
      // Khong lay logo mac dinh cua dien dan (vd logo F95Zone) de de len anh game that
      const isGenericLogo = !rawOgImg || /\/assets\/logo|f95.*logo|site-logo|default[-_]?og|favicon/i.test(rawOgImg);
      const detailCodeM = (String(ogTitleM ? ogTitleM[1] : '') + ' ' + targetUrl).match(/\b((?:RJ|BJ|VJ)\d{5,8})\b/i);
      const safeCover = !isGenericLogo
        ? toProxy(rawOgImg.startsWith('//') ? 'https:' + rawOgImg : rawOgImg)
        : (allShots[0] || (detailCodeM ? buildDlsiteCoverFromCode(detailCodeM[1]) : ''));
      return Response.json({
        kind: 'game_catalog',
        sourceLabel: parsedHost.replace(/^www\./, ''),
        title: stripHtml(ogTitleM ? ogTitleM[1] : ''),
        cover: safeCover,
        excerpt: ogDescM ? decodeEntities(ogDescM[1]) : '',
        author: devName,
        date: '',
        sourceUrl: targetUrl,
        bodyHtml: cleaned.html || (ogDescM ? `<p>${decodeEntities(ogDescM[1])}</p>` : ''),
        images: allShots,
        f95Info,
        f95Downloads,
        f95ChangelogVersions,
        meta: {
          developers: devName,
          genres: tags,
          price: priceStr,
          mods: modsList.length ? modsList : buildEngineModTips(stripHtml(ogTitleM ? ogTitleM[1] : ''), tags, parsedHost.includes('dlsite.com') ? 'dlsite' : (parsedHost.includes('itch.io') ? 'itch' : 'f95'))
        }
      }, { headers: { 'Cache-Control': 'public, max-age=300' } });
    }
  } catch (_) {}

  return Response.json({ error: 'Không thể tải nội dung chi tiết từ nguồn này, bạn có thể bấm nút Xem trang gốc.' }, { status: 502 });
}


function buildDlsiteCoverFromCode(rawCode) {
  const code = String(rawCode || '').toUpperCase().trim();
  const m = code.match(/^(RJ|BJ|VJ)(\d{6,8})$/);
  if (!m) return '';
  const prefix = m[1];
  const digits = m[2];
  const num = parseInt(digits, 10);
  if (!num) return '';
  const bucket = Math.ceil(num / 1000) * 1000;
  const bucketStr = prefix + String(bucket).padStart(digits.length, '0');
  const folder = prefix === 'BJ' ? 'books' : (prefix === 'VJ' ? 'professional' : 'doujin');
  return toProxy(`https://img.dlsite.jp/modpub/images2/work/${folder}/${bucketStr}/${code}_img_main.jpg`);
}

function buildDlsiteWorkUrl(rawCode) {
  const code = String(rawCode || '').toUpperCase().trim();
  const m = code.match(/^(RJ|BJ|VJ)(\d{6,8})$/);
  if (!m) return '';
  const seg = m[1] === 'BJ' ? 'books' : (m[1] === 'VJ' ? 'pro' : 'maniax');
  return `https://www.dlsite.com/${seg}/work/=/product_id/${code}.html`;
}

function parseDlsiteHtmlCards(html, fallbackStudio = '') {
  const out = [];
  const seen = new Set();
  if (!html) return out;
  const cardRe = /<a[^>]+href="(https?:\/\/www\.dlsite\.com\/(?:maniax|pro|books|ecchi-eng)\/work\/=\/product_id\/((?:RJ|BJ|VJ)\d{6,8})\.html)"[^>]*>([\s\S]*?)<\/a>/gi;
  let cm;
  while ((cm = cardRe.exec(html)) !== null && out.length < 28) {
    const link = cm[1];
    const code = cm[2].toUpperCase();
    if (seen.has(code)) continue;
    const inner = cm[3] || '';
    const titleAttrM = cm[0].match(/\btitle="([^"]{2,260})"/i);
    const imgAltM = inner.match(/\balt="([^"]{2,260})"/i);
    const textTitle = stripHtml(inner).trim();
    const title = decodeEntities((titleAttrM && titleAttrM[1]) || (imgAltM && imgAltM[1]) || textTitle || '').trim();
    if (!title || title.length < 2 || /^(dl|buy|cart|詳細|購入|無料|体験版)$/i.test(title)) continue;
    seen.add(code);
    const after = html.slice(cm.index, cm.index + 700);
    const makerM = after.match(/class="[^"]*maker_name[^"]*"[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i)
      || after.match(/maker_id\/RG\d+\.html"[^>]*>([\s\S]*?)<\/a>/i);
    const maker = decodeEntities(stripHtml(makerM ? makerM[1] : '')).trim() || fallbackStudio;
    out.push({
      id: 'dlsite-' + code,
      code,
      title,
      gameTitle: title,
      developer: maker,
      url: link,
      cover: buildDlsiteCoverFromCode(code),
      date: 'DLsite R18',
      excerpt: [code, maker ? `Studio: ${maker}` : '', 'DLsite R18'].filter(Boolean).join(' · '),
      source: 'DLsite R18',
      catKey: 'dlsite_18',
      badge: code,
      isNsfw: true,
      isGameRelease: true
    });
  }
  return out;
}


function parseRyuuGamesWpPosts(posts) {
  const out = [];
  if (!Array.isArray(posts)) return out;
  const STOP_LBL = '(?=\\s*(?:Released\\s*date|Release\\s*date|Language|Original\\s*Title|Title\\s*[:：]|Developer|Steam\\s*[:：]|DLsite|VNDB|Genre|Description|18\\+|Download|https?:\\/\\/)|\\n|\\r|$)';
  for (const p of posts) {
    if (!p || !p.link || !p.title || !p.title.rendered) continue;
    const rawTitle = decodeEntities(stripHtml(p.title.rendered)).trim();
    if (!rawTitle || /get vip access|unreleased games \(vip\)|how to download/i.test(rawTitle)) continue;
    const link = String(p.link).trim();
    const contentHtml = String((p.content && p.content.rendered) || '');
    const excerptHtml = String((p.excerpt && p.excerpt.rendered) || '');
    const plain = stripHtml(String(contentHtml || excerptHtml).replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, '\n'));
    const verM = rawTitle.match(/\(\s*(v[\d.]+[^)]*)\s*\)/i);
    const codeM = (rawTitle + ' ' + plain.slice(0, 500)).match(/\b((?:RJ|BJ|VJ)\d{6,8})\b/i);
    const ver = verM ? verM[1].trim() : '';
    const code = codeM ? codeM[1].toUpperCase() : '';
    let cover = '';
    try {
      const embMedia = p._embedded && Array.isArray(p._embedded['wp:featuredmedia']) && p._embedded['wp:featuredmedia'][0];
      const szUrl = embMedia && embMedia.media_details && embMedia.media_details.sizes && (embMedia.media_details.sizes.medium_large?.source_url || embMedia.media_details.sizes.large?.source_url);
      if (szUrl) cover = toProxy(szUrl);
      else if (embMedia && embMedia.source_url) cover = toProxy(embMedia.source_url);
    } catch (_) {}
    if (!cover && p.jetpack_featured_media_url) cover = toProxy(p.jetpack_featured_media_url);
    if (!cover && p.yoast_head_json && Array.isArray(p.yoast_head_json.og_image) && p.yoast_head_json.og_image[0]?.url) {
      cover = toProxy(p.yoast_head_json.og_image[0].url);
    }
    if (!cover) {
      const im = contentHtml.match(/(?:data-lazy-src|data-orig-src|data-src|data-img-url|src)=["'](https?:\/\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>]*)?)["']/i)
        || contentHtml.match(/(https?:\/\/(?:www\.)?ryuugames\.com\/wp-content\/uploads\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp))/i)
        || contentHtml.match(/(https?:\/\/i\d\.wp\.com\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp))/i);
      if (im && !/logo|avatar|favicon|vip|patreon/i.test(im[1])) cover = toProxy(decodeEntities(im[1]));
    }
    if (!cover && code) cover = buildDlsiteCoverFromCode(code);
    const devM = plain.match(new RegExp('Developer\\s*[:：]\\s*([^\\n\\r]{1,80}?)' + STOP_LBL, 'i'));
    const langM = plain.match(new RegExp('Language\\s*[:：]\\s*([^\\n\\r]{1,80}?)' + STOP_LBL, 'i'));
    const origM = plain.match(new RegExp('Original\\s*Title\\s*[:：]\\s*([^\\n\\r]{1,90}?)' + STOP_LBL, 'i'));
    const dev = devM ? devM[1].replace(/\.$/, '').trim().slice(0, 65) : '';
    const cleanGameTitle = rawTitle
      .replace(/^\s*(?:\[(?:ENG|JP|CN|KR|Official|Itch|DLsite|Steam)\]\s*)+/gi, '')
      .replace(/\s*\([^)]*(?:v\d|RJ\d|BJ\d|VJ\d|PC|Android|Official|Uncensored)[^)]*\)/gi, '')
      .replace(/\s+Uncensored\s*$/i, '')
      .trim() || rawTitle;
    const excerptParts = [];
    if (dev) excerptParts.push(`Dev: ${dev}`);
    if (langM) excerptParts.push(langM[1].trim());
    if (origM && origM[1].trim() !== '–' && origM[1].trim() !== '-') excerptParts.push(origM[1].trim());
    const cleanFallbackExc = stripHtml(excerptHtml)
      .replace(/^Ryuugames\s*[-–—]\s*Free Download Visual Novel Eroge Japanese and English\s*(?:Riz|Shuvi Dola|Ryuu)?\s*(?:INFO)?\s*/i, '')
      .trim();
    const excerpt = excerptParts.join(' · ').slice(0, 175) || cleanFallbackExc.slice(0, 175) || 'Game 18+ cập nhật đầy đủ thông tin, ảnh & link tải trên RyuuGames.';
    out.push({
      id: 'ryuu-' + (p.id || hashId('ryuu', link)),
      code,
      version: ver,
      title: rawTitle,
      gameTitle: cleanGameTitle,
      developer: dev,
      url: link,
      cover,
      date: fmtDateVi(p.date) || 'RyuuGames',
      ts: p.date ? (new Date(p.date).getTime() || 0) : 0,
      excerpt,
      source: 'RyuuGames',
      catKey: 'ryuugames_18',
      badge: ver || code || (/uncensored/i.test(rawTitle) ? 'Uncensored' : 'RyuuGames'),
      isNsfw: true,
      isGameRelease: true
    });
  }
  return out;
}

function parseRyuuGamesHtmlCards(html) {
  const out = [];
  const seen = new Set();
  if (!html) return out;
  const blocks = html.split(/<div[^>]+class="[^"]*td_module_wrap[^"]*"|<article\b/i).slice(1);
  for (const blk of blocks) {
    if (out.length >= 28) break;
    const linkM = blk.match(/<a[^>]+href="(https?:\/\/(?:www\.)?ryuugames\.com\/(?!category\/|tag\/|author\/|page\/|wp-)[^"?#]+\/?)"[^>]+title="([^"]{3,260})"/i)
      || blk.match(/<h[23][^>]*>\s*<a[^>]+href="(https?:\/\/(?:www\.)?ryuugames\.com\/(?!category\/|tag\/|author\/|page\/|wp-)[^"?#]+\/?)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkM) continue;
    const link = decodeEntities(linkM[1]).trim();
    const rawTitle = decodeEntities(stripHtml(linkM[2])).trim();
    if (!rawTitle || seen.has(link) || /get vip access|unreleased games \(vip\)|how to download/i.test(rawTitle)) continue;
    seen.add(link);
    const imgM = blk.match(/(?:data-img-url|data-lazy-src|data-src|src)=["'](https?:\/\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s<>]*)?)["']/i);
    const dateM = blk.match(/<time[^>]+datetime="([^"]+)"/i) || blk.match(/<time[^>]*>([\s\S]*?)<\/time>/i);
    const verM = rawTitle.match(/\(\s*(v[\d.]+[^)]*)\s*\)/i);
    const codeM = rawTitle.match(/\b((?:RJ|BJ|VJ)\d{6,8})\b/i);
    const ver = verM ? verM[1].trim() : '';
    const code = codeM ? codeM[1].toUpperCase() : '';
    const cleanGameTitle = rawTitle
      .replace(/^\s*(?:\[(?:ENG|JP|CN|KR|Official|Itch|DLsite|Steam)\]\s*)+/gi, '')
      .replace(/\s*\([^)]*(?:v\d|RJ\d|BJ\d|VJ\d|PC|Android|Official|Uncensored)[^)]*\)/gi, '')
      .replace(/\s+Uncensored\s*$/i, '')
      .trim() || rawTitle;
    out.push({
      id: hashId('ryuu', link),
      code,
      version: ver,
      title: rawTitle,
      gameTitle: cleanGameTitle,
      developer: '',
      url: link,
      cover: imgM ? toProxy(decodeEntities(imgM[1])) : (code ? buildDlsiteCoverFromCode(code) : ''),
      date: dateM ? (fmtDateVi(stripHtml(dateM[1])) || stripHtml(dateM[1])) : 'RyuuGames',
      ts: dateM ? (new Date(stripHtml(dateM[1])).getTime() || 0) : 0,
      excerpt: [code, ver, 'RyuuGames · Xem đầy đủ thông tin, ảnh & link tải'].filter(Boolean).join(' · '),
      source: 'RyuuGames',
      catKey: 'ryuugames_18',
      badge: ver || code || (/uncensored/i.test(rawTitle) ? 'Uncensored' : 'RyuuGames'),
      isNsfw: true,
      isGameRelease: true
    });
  }
  return out;
}

async function handleNewsLiveSearch(url, env) {
  const rawQ = String(url.searchParams.get('q') || '').trim();
  const source = String(url.searchParams.get('source') || 'all').toLowerCase();
  const limit = Math.max(5, Math.min(40, parseInt(url.searchParams.get('limit') || '24', 10) || 24));
  if (!rawQ) return Response.json({ ok: true, q: '', source, items: [] });

  const hasCjk = /[\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/.test(rawQ);
  const codeMatch = rawQ.match(/\b((?:RJ|BJ|VJ)\d{6,8})\b/i);
  const f95ThreadMatch = rawQ.match(/f95zone\.to\/threads\/(?:([^\/?#]+)\.)?(\d+)/i);
  if (!hasCjk && !codeMatch && !f95ThreadMatch && rawQ.length < 2) {
    return Response.json({ ok: true, q: rawQ, source, items: [] });
  }

  const results = [];
  const seenKeys = new Set();
  const pushItem = (it) => {
    if (!it || !it.title) return;
    const key = String(it.code || it.url || it.id || it.title).toLowerCase().replace(/\/+$/, '');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(it);
  };

  const ryuuUrlMatch = rawQ.match(/https?:\/\/(?:www\.)?ryuugames\.com\/([^\/?#]+)\/?/i);
  const wantDlsite = (source === 'all' || source === 'dlsite' || Boolean(codeMatch)) && !ryuuUrlMatch;
  const wantF95 = (source === 'all' || source === 'f95' || Boolean(f95ThreadMatch)) && !codeMatch && !ryuuUrlMatch;
  const wantRyuu = source === 'all' || source === 'ryuu' || source === 'ryuugames' || Boolean(ryuuUrlMatch) || Boolean(codeMatch);
  const tasks = [];

  if (wantRyuu) {
    tasks.push((async () => {
      try {
        const searchQ = ryuuUrlMatch ? decodeURIComponent(ryuuUrlMatch[1]).replace(/[-_]+/g, ' ').trim() : rawQ;
        const wpUrl = ryuuUrlMatch
          ? `https://www.ryuugames.com/wp-json/wp/v2/posts?slug=${encodeURIComponent(ryuuUrlMatch[1])}&_embed`
          : `https://www.ryuugames.com/wp-json/wp/v2/posts?search=${encodeURIComponent(searchQ)}&per_page=20&_embed`;
        const r = await fetchWithTimeout(wpUrl, {
          headers: { 'User-Agent': UA, 'Accept': 'application/json' }
        }, 5000);
        if (r && r.ok) {
          const posts = await r.json().catch(() => null);
          const parsed = parseRyuuGamesWpPosts(posts);
          if (parsed.length) {
            for (const it of parsed) {
              it._priority = ryuuUrlMatch ? 110 : 78;
              pushItem(it);
            }
            return;
          }
        }
        const hr = await fetchWithTimeout(`https://www.ryuugames.com/?s=${encodeURIComponent(searchQ)}`, {
          headers: { 'User-Agent': UA, 'Accept': 'text/html' }
        }, 5000);
        if (hr && hr.ok) {
          const html = await hr.text();
          for (const it of parseRyuuGamesHtmlCards(html).slice(0, 18)) {
            it._priority = 72;
            pushItem(it);
          }
        }
        if (ryuuUrlMatch && !results.some((x) => x.url && x.url.includes(ryuuUrlMatch[1]))) {
          pushItem({
            id: hashId('ryuu', rawQ),
            title: searchQ,
            gameTitle: searchQ,
            url: rawQ.trim(),
            cover: '',
            date: 'RyuuGames',
            excerpt: 'Bài viết trực tiếp từ RyuuGames — bấm để xem đầy đủ thông tin, ảnh & link tải.',
            source: 'RyuuGames',
            catKey: 'ryuugames_18',
            badge: 'RyuuGames',
            isNsfw: true,
            isGameRelease: true,
            _priority: 105
          });
        }
      } catch (_) {}
    })());
  }

  if (wantDlsite) {
    if (codeMatch) {
      const code = codeMatch[1].toUpperCase();
      const seg = code.startsWith('BJ') ? 'books' : (code.startsWith('VJ') ? 'pro' : 'maniax');
      tasks.push((async () => {
        try {
          const r = await fetchWithTimeout(
            `https://www.dlsite.com/${seg}/product/info/ajax?product_id=${encodeURIComponent(code)}&cdn_cache_min=1`,
            { headers: { 'Accept': 'application/json, text/plain, */*', 'Referer': 'https://www.dlsite.com/maniax/' } },
            5000
          );
          if (r && r.ok) {
            const data = await r.json().catch(() => null);
            const info = data && (data[code] || Object.values(data)[0]);
            if (info && info.work_name) {
              const rawImg = info.work_image ? (info.work_image.startsWith('//') ? 'https:' + info.work_image : info.work_image) : '';
              const cover = rawImg ? toProxy(rawImg) : buildDlsiteCoverFromCode(code);
              const maker = String(info.maker_name || '').trim();
              const rate = info.rate_average_2dp ? `★ ${info.rate_average_2dp}/5` : '';
              const dlCount = info.dl_count ? `${Number(info.dl_count).toLocaleString('vi-VN')} DL` : '';
              const regDate = info.regist_date ? String(info.regist_date).slice(0, 10) : 'DLsite R18';
              pushItem({
                id: 'dlsite-' + code,
                code,
                title: decodeEntities(info.work_name),
                gameTitle: decodeEntities(info.work_name),
                developer: maker,
                url: buildDlsiteWorkUrl(code),
                cover,
                date: regDate,
                excerpt: [code, maker ? `Studio: ${maker}` : '', info.work_type_string || '', rate, dlCount].filter(Boolean).join(' · '),
                source: 'DLsite R18',
                catKey: 'dlsite_18',
                badge: code,
                isNsfw: true,
                isGameRelease: true,
                _priority: 100
              });
              return;
            }
          }
        } catch (_) {}
        pushItem({
          id: 'dlsite-' + code,
          code,
          title: `${code} · DLsite R18`,
          gameTitle: code,
          developer: '',
          url: buildDlsiteWorkUrl(code),
          cover: buildDlsiteCoverFromCode(code),
          date: 'DLsite R18',
          excerpt: `Mã sản phẩm ${code} trên DLsite R18 — bấm để tải đầy đủ thông tin, ảnh & mô tả.`,
          source: 'DLsite R18',
          catKey: 'dlsite_18',
          badge: code,
          isNsfw: true,
          isGameRelease: true,
          _priority: 95
        });
      })());
    }

    tasks.push((async () => {
      try {
        const sugUrl = `https://www.dlsite.com/suggest/?term=${encodeURIComponent(rawQ)}&site=adult-jp&time=${Date.now()}`;
        const r = await fetchWithTimeout(sugUrl, {
          headers: { 'Accept': 'application/json, text/plain, */*', 'Referer': 'https://www.dlsite.com/maniax/' }
        }, 4500);
        if (!r || !r.ok) return;
        const data = await r.json().catch(() => null);
        if (!data || typeof data !== 'object') return;
        const works = Array.isArray(data.work) ? data.work : [];
        for (const w of works.slice(0, 18)) {
          const code = String(w.workno || '').toUpperCase().trim();
          const name = decodeEntities(w.work_name || '').trim();
          if (!code || !name) continue;
          const maker = decodeEntities(w.maker_name || '').trim();
          pushItem({
            id: 'dlsite-' + code,
            code,
            title: name,
            gameTitle: name,
            developer: maker,
            url: buildDlsiteWorkUrl(code),
            cover: buildDlsiteCoverFromCode(code),
            date: 'DLsite R18',
            excerpt: [code, maker ? `Studio: ${maker}` : '', w.work_type || 'DLsite R18'].filter(Boolean).join(' · '),
            source: 'DLsite R18',
            catKey: 'dlsite_18',
            badge: code,
            isNsfw: true,
            isGameRelease: true,
            _priority: 85
          });
        }
        const makers = Array.isArray(data.maker) ? data.maker : [];
        if (makers.length) {
          const topMaker = makers[0];
          const mid = String(topMaker.maker_id || '').trim();
          const mName = decodeEntities(topMaker.maker_name || '').trim();
          if (/^RG\d+$/i.test(mid)) {
            const mr = await fetchWithTimeout(
              `https://www.dlsite.com/maniax/circle/profile/=/maker_id/${encodeURIComponent(mid)}.html`,
              { headers: { 'Accept-Language': 'ja,en;q=0.8', 'Referer': 'https://www.dlsite.com/maniax/' } },
              4500
            );
            if (mr && mr.ok) {
              const mHtml = await mr.text();
              for (const card of parseDlsiteHtmlCards(mHtml, mName).slice(0, 14)) {
                card._priority = 80;
                pushItem(card);
              }
            }
          }
        }
      } catch (_) {}
    })());

    if (!codeMatch) {
      tasks.push((async () => {
        try {
          const kwUrl = `https://www.dlsite.com/maniax/fsr/=/keyword/${encodeURIComponent(rawQ)}/order/trend/per_page/30`;
          const r = await fetchWithTimeout(kwUrl, {
            headers: { 'Accept-Language': 'ja,en;q=0.8', 'Referer': 'https://www.dlsite.com/maniax/' }
          }, 5000);
          if (r && r.ok) {
            const html = await r.text();
            for (const card of parseDlsiteHtmlCards(html).slice(0, 18)) {
              card._priority = 70;
              pushItem(card);
            }
          }
        } catch (_) {}
      })());
    }
  }

  if (wantF95) {
    tasks.push((async () => {
      try {
        const f95Hdrs = {
          'Accept': 'application/json, text/plain, */*',
          'Referer': 'https://f95zone.to/sam/latest_alpha/',
          'X-Requested-With': 'XMLHttpRequest'
        };
        if (env && env.F95_COOKIE) f95Hdrs['Cookie'] = String(env.F95_COOKIE).trim();
        const searchTerm = f95ThreadMatch
          ? decodeURIComponent(f95ThreadMatch[1] || '').replace(/[-_.]+/g, ' ').trim() || f95ThreadMatch[2]
          : rawQ;
        const urlsToTry = [
          `https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&search=${encodeURIComponent(searchTerm)}&sort=likes&rows=24`
        ];
        if (!f95ThreadMatch && !hasCjk && searchTerm.length >= 2) {
          urlsToTry.push(`https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&creator=${encodeURIComponent(searchTerm)}&sort=likes&rows=16`);
        }
        const f95ResList = await Promise.all(urlsToTry.map((u) => fetchWithTimeout(u, { headers: f95Hdrs }, 5000).then((r) => (r && r.ok ? r.json().catch(() => null) : null)).catch(() => null)));
        const ENGINE_MAP = { 1: 'ADRIFT', 2: 'Flash', 3: 'HTML', 4: 'Java', 5: 'Others', 6: 'QSP', 7: 'RAGS', 8: 'RPGM', 9: "Ren'Py", 10: 'Tads', 11: 'Unity', 12: 'Unreal Engine', 13: 'WebGL', 14: 'Wolf RPG', 33: 'Godot' };
        const STATUS_MAP = { 18: 'Completed', 20: 'On Hold', 22: 'Abandoned' };
        for (const payload of f95ResList) {
          const list = (payload && payload.msg && Array.isArray(payload.msg.data)) ? payload.msg.data : [];
          for (const g of list) {
            if (!g || !g.thread_id || !g.title) continue;
            const tid = String(g.thread_id);
            const tUrl = `https://f95zone.to/threads/${tid}/`;
            const ver = g.version ? String(g.version).trim() : '';
            const creator = String(g.creator || '').trim();
            const prefs = Array.isArray(g.prefixes) ? g.prefixes.map(Number) : [];
            const eng = prefs.map((p) => ENGINE_MAP[p]).find(Boolean) || '';
            const f95St = prefs.map((p) => STATUS_MAP[p]).find(Boolean) || '';
            const rating = g.rating ? Number(g.rating).toFixed(1) : '';
            const cover = g.cover ? toProxy(g.cover.startsWith('//') ? 'https:' + g.cover : g.cover) : '';
            const titleClean = decodeEntities(String(g.title));
            pushItem({
              id: 'f95-search-' + tid,
              title: ver ? `${titleClean} (${ver})` : titleClean,
              gameTitle: titleClean,
              version: ver,
              engine: eng,
              f95Status: f95St,
              developer: creator,
              url: tUrl,
              cover,
              date: ver ? `${ver} · F95Zone Live` : 'F95Zone Live',
              excerpt: [creator ? `Dev: ${creator}` : '', eng, f95St, rating ? `★ ${rating}/5 F95` : ''].filter(Boolean).join(' · '),
              source: 'F95Zone Live',
              catKey: 'f95_new',
              badge: rating ? `★ ${rating}/5 F95` : (eng || 'F95Zone'),
              isNsfw: true,
              isGameRelease: true,
              _priority: f95ThreadMatch && f95ThreadMatch[2] === tid ? 105 : 75
            });
          }
        }
        if (f95ThreadMatch && !results.some((x) => x.url && x.url.includes('/threads/' + f95ThreadMatch[2]))) {
          const tid = f95ThreadMatch[2];
          pushItem({
            id: 'f95-search-' + tid,
            title: searchTerm || `F95Zone Thread #${tid}`,
            gameTitle: searchTerm || `F95Zone #${tid}`,
            url: `https://f95zone.to/threads/${tid}/`,
            cover: '',
            date: 'F95Zone Live',
            excerpt: `Thread F95Zone #${tid} — bấm để xem đầy đủ thông tin, ảnh & link tải.`,
            source: 'F95Zone Live',
            catKey: 'f95_new',
            badge: 'F95Zone',
            isNsfw: true,
            isGameRelease: true,
            _priority: 100
          });
        }
      } catch (_) {}
    })());
  }

  await Promise.all(tasks);

  const qLow = rawQ.toLowerCase();
  results.sort((a, b) => {
    const score = (x) => {
      let s = x._priority || 50;
      const tLow = String(x.gameTitle || x.title || '').toLowerCase();
      const dLow = String(x.developer || '').toLowerCase();
      const cLow = String(x.code || '').toLowerCase();
      if (cLow && cLow === qLow) s += 60;
      if (tLow === qLow) s += 40;
      else if (tLow.startsWith(qLow)) s += 20;
      else if (tLow.includes(qLow)) s += 10;
      if (dLow && dLow.includes(qLow)) s += 15;
      return s;
    };
    return score(b) - score(a);
  });

  const cleanItems = results.slice(0, limit).map(({ _priority, ...rest }) => rest);
  return Response.json({ ok: true, q: rawQ, source, items: cleanItems }, {
    headers: { 'Cache-Control': 'public, max-age=120' }
  });
}


// =============================================================================
// CHANGELOG EXTRACTORS: DLSITE (RJ/BJ/VJ) & RYUUGAMES
// =============================================================================
function fmtChangelogDate(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (!s) return '';
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${String(m[1]).padStart(2, '0')}/${String(m[2]).padStart(2, '0')}/${m[3]}`;
  m = s.match(/(\d{4})[\/\-\.年](\d{1,2})[\/\-\.月](\d{1,2})日?/);
  if (m) return `${String(m[3]).padStart(2, '0')}/${String(m[2]).padStart(2, '0')}/${m[1]}`;
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  return '';
}

function htmlToCleanLines(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '\n')
      .replace(/<style[\s\S]*?<\/style>/gi, '\n')
      .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/dd|\/dt)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function normalizeVerKey(v) {
  return String(v || '')
    .toLowerCase()
    .replace(/^(?:version|ver\.?|v|update|patch|build|rev\.?)\s*/i, '')
    .replace(/\s+/g, '')
    .trim();
}

function extractVersionsFromLines(lines, fallbackUrl = '', maxItems = 15) {
  const out = [];
  const seen = new Set();
  const STOP_RE = /^(?:LINK\s*DOWNLOAD|DOWNLOAD\s*LINK|DIRECT\s*LINK|SERVER\s*\d+|PASSWORD\b|SYSTEM\s*REQUIREMENTS|SCREENSHOTS?|COMMENTS?|RELATED\s*POSTS?|TAGS?\s*:)/i;
  const DATE_INLINE_RE = /(\d{4}[\/\-\.年]\d{1,2}[\/\-\.月]\d{1,2}日?|\d{1,2}\/\d{1,2}\/\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})/i;
  const VER_LINE_RE = /(?:^|[\s\[\(【「\-•*·:])((?:ver\.?\s*\d+(?:\.\d+){1,3}[a-z0-9\-]*|version\s*\d+(?:\.\d+){1,3}[a-z0-9\-]*|v\d+(?:\.\d+){1,3}[a-z0-9\-]*|update\s*v?\d+(?:\.\d+){0,3}[a-z]?|patch\s*v?\d+(?:\.\d+){0,3}[a-z]?|build\s*#?\d+(?:\.\d+)*|rev\.?\s*\d+(?:\.\d+)*))(?=$|[\s\]\)】」:,;\-–—/])/i;

  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.length > 260) continue;
    if (STOP_RE.test(line)) {
      current = null;
      continue;
    }

    const vm = line.match(VER_LINE_RE);
    const dm = line.match(DATE_INLINE_RE);
    const looksLikeHeader = vm && (
      line.length <= 120
      || /^[\[\(【「\-•*·]?\s*(?:ver|version|v\d|update|patch|build|rev|\d{4}[\/\-\.年])/i.test(line)
    );

    if (looksLikeHeader) {
      let verLabel = vm[1].replace(/\s+/g, ' ').trim();
      if (/^ver\.?\s*\d/i.test(verLabel)) verLabel = 'v' + verLabel.replace(/^ver\.?\s*/i, '');
      else if (/^version\s*\d/i.test(verLabel)) verLabel = 'v' + verLabel.replace(/^version\s*/i, '');
      const key = normalizeVerKey(verLabel) || verLabel.toLowerCase();
      const dateStr = dm ? fmtChangelogDate(dm[1]) : '';
      const cleanTitle = line
        .replace(DATE_INLINE_RE, '')
        .replace(/[\(\[【「]\s*[\)\]】」]/g, '')
        .replace(/^[\[\(【「\-•*·:\s]+|[\(\[【「\]\)】」:\s\-–—]+$/g, '')
        .trim();

      if (!seen.has(key)) {
        seen.add(key);
        current = {
          version: verLabel,
          title: (cleanTitle && cleanTitle.toLowerCase() !== verLabel.toLowerCase()) ? cleanTitle.slice(0, 120) : verLabel,
          date: dateStr,
          notes: [],
          url: fallbackUrl
        };
        out.push(current);
        if (out.length >= maxItems) break;
      } else {
        current = out.find((x) => (normalizeVerKey(x.version) || x.version.toLowerCase()) === key) || null;
        if (current && !current.date && dateStr) current.date = dateStr;
      }
      continue;
    }

    if (current && current.notes.length < 6) {
      if (!current.date && dm && line.length <= 40) {
        current.date = fmtChangelogDate(dm[1]);
        continue;
      }
      const cleanedNote = line.replace(/^[\-•*·・\s]+/, '').trim();
      if (cleanedNote.length >= 3 && cleanedNote.length <= 220 && !current.notes.includes(cleanedNote)) {
        current.notes.push(cleanedNote);
      }
    }
  }
  return out;
}

async function fetchDlsiteChangelog(rawCode, rawUrl, qTitle) {
  let code = '';
  const codeCandidates = [rawCode, rawUrl, qTitle];
  for (const c of codeCandidates) {
    const m = String(c || '').match(/\b((?:RJ|BJ|VJ)\d{5,8})\b/i);
    if (m) { code = m[1].toUpperCase(); break; }
  }

  if (!code && qTitle) {
    try {
      const sr = await fetchWithTimeout(
        `https://www.dlsite.com/suggest/?term=${encodeURIComponent(qTitle)}&site=adult-jp&time=${Date.now()}`,
        { headers: { 'User-Agent': UA, Accept: 'application/json' } },
        5000
      );
      if (sr && sr.ok) {
        const sd = await sr.json();
        const workList = (sd && Array.isArray(sd.work)) ? sd.work : [];
        if (workList[0] && workList[0].workno) {
          code = String(workList[0].workno).toUpperCase();
        }
      }
    } catch (_) {}
  }

  if (!code) {
    return { source: 'DLsite', code: '', url: rawUrl || '', versions: [] };
  }

  let site = code.startsWith('VJ') ? 'pro' : (code.startsWith('BJ') ? 'books' : 'maniax');
  const siteMatch = String(rawUrl || '').match(/dlsite\.com\/(maniax|pro|books|home|girls|bl|ai)\//i);
  if (siteMatch) site = siteMatch[1].toLowerCase();

  const pageUrl = `https://www.dlsite.com/${site}/work/=/product_id/${code}.html`;
  const apiUrl = `https://www.dlsite.com/${site}/api/=/product.json?workno=${code}&locale=en_US`;

  const [prodRes, htmlRes] = await Promise.all([
    fetchWithTimeout(apiUrl, { headers: { 'User-Agent': UA, Accept: 'application/json', Cookie: 'adultchecked=1; locale=en-us' } }, 6500).catch(() => null),
    fetchWithTimeout(pageUrl, { headers: { 'User-Agent': UA, Accept: 'text/html', Cookie: 'adultchecked=1; locale=en-us' } }, 6500).catch(() => null)
  ]);

  let prod = null;
  if (prodRes && prodRes.ok) {
    try {
      const pj = await prodRes.json();
      prod = Array.isArray(pj) ? pj[0] : pj;
    } catch (_) {}
  }
  if (!prod && site !== 'maniax') {
    try {
      const fr = await fetchWithTimeout(
        `https://www.dlsite.com/maniax/api/=/product.json?workno=${code}&locale=en_US`,
        { headers: { 'User-Agent': UA, Accept: 'application/json', Cookie: 'adultchecked=1; locale=en-us' } },
        5000
      );
      if (fr && fr.ok) {
        const fj = await fr.json();
        prod = Array.isArray(fj) ? fj[0] : fj;
      }
    } catch (_) {}
  }

  let html = '';
  if (htmlRes && htmlRes.ok) {
    try { html = await htmlRes.text(); } catch (_) {}
  }

  const versions = [];
  const seen = new Set();
  const pushVer = (item) => {
    if (!item || !item.version) return;
    const key = normalizeVerKey(item.version) || item.version.toLowerCase();
    if (seen.has(key)) {
      const ex = versions.find((x) => (normalizeVerKey(x.version) || x.version.toLowerCase()) === key);
      if (ex) {
        if (!ex.date && item.date) ex.date = item.date;
        if (Array.isArray(item.notes) && item.notes.length && (!ex.notes || !ex.notes.length)) ex.notes = item.notes;
      }
      return;
    }
    seen.add(key);
    versions.push({
      version: item.version,
      title: item.title || item.version,
      date: item.date || '',
      notes: Array.isArray(item.notes) ? item.notes.slice(0, 6) : [],
      url: item.url || pageUrl
    });
  };

  if (html) {
    const updateBlocks = [];
    const blockPatterns = [
      /<(?:div|section|dl|table)[^>]+(?:class|id)=["'][^"']*(?:ver_up|update_info|work_update|version_history|changelog)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section|dl|table)>/gi,
      /(?:更新履歴|アップデート履歴|修正履歴|バージョン履歴|Update\s*History|Version\s*History|Changelog)[\s\S]{0,3500}/gi
    ];
    for (const pat of blockPatterns) {
      let m;
      while ((m = pat.exec(html)) !== null) {
        updateBlocks.push(m[1] || m[0]);
      }
    }
    for (const blk of updateBlocks) {
      const parsed = extractVersionsFromLines(htmlToCleanLines(blk), pageUrl, 15);
      for (const p of parsed) pushVer(p);
    }
  }

  const workName = prod ? decodeEntities(String(prod.work_name || prod.title || '')) : '';
  const updateDate = prod ? fmtChangelogDate(prod.update_date || '') : '';
  const registDate = prod ? fmtChangelogDate(prod.regist_date || '') : '';

  if (prod) {
    const jsonTexts = [prod.update_info, prod.intro_s, prod.intro]
      .filter((x) => typeof x === 'string' && x.trim())
      .join('\n');
    if (jsonTexts) {
      const parsedJson = extractVersionsFromLines(htmlToCleanLines(jsonTexts), pageUrl, 12);
      for (const p of parsedJson) pushVer(p);
    }
    if (Array.isArray(prod.contents)) {
      for (const c of prod.contents) {
        const fn = String((c && (c.file_name || c.name)) || '');
        const fm = fn.match(/(?:ver\.?\s*|v)(\d+(?:\.\d+){1,3}[a-z]?)/i);
        if (fm) {
          pushVer({
            version: `v${fm[1]}`,
            title: `${code} — Gói file ${fn.slice(0, 60)}`,
            date: updateDate || registDate,
            notes: [`Tệp gốc DLsite: ${fn}`],
            url: pageUrl
          });
        }
      }
    }
  }

  const titleVerM = workName.match(/(?:ver\.?\s*|version\s*|v)(\d+(?:\.\d+){1,3}[a-z]?)/i);
  if (titleVerM) {
    pushVer({
      version: `v${titleVerM[1]}`,
      title: `${code} — Bản hiện tại trên DLsite`,
      date: updateDate || registDate,
      notes: workName ? [workName] : [],
      url: pageUrl
    });
  }

  if (updateDate && updateDate !== registDate && !versions.some((v) => v.date === updateDate)) {
    pushVer({
      version: titleVerM ? `v${titleVerM[1]}` : 'Bản cập nhật mới nhất',
      title: `${code} — Cập nhật mới nhất trên DLsite`,
      date: updateDate,
      notes: workName ? [workName] : [`Cập nhật gần nhất ngày ${updateDate}`],
      url: pageUrl
    });
  }
  if (registDate && (!versions.length || (versions.length < 15 && !versions.some((v) => v.date === registDate)))) {
    pushVer({
      version: 'v1.0 (Phát hành gốc)',
      title: `${code} — Bản phát hành đầu tiên trên DLsite`,
      date: registDate,
      notes: workName ? [workName] : [`Phát hành lần đầu ngày ${registDate}`],
      url: pageUrl
    });
  }

  if (!versions.length && html) {
    const htmlDateM = html.match(/(?:Release\s*date|Update\s*date|販売日|更新日)[\s\S]{0,200}?(\d{4}[\/\-年]\d{1,2}[\/\-月]\d{1,2}日?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4})/i);
    const dStr = htmlDateM ? fmtChangelogDate(htmlDateM[1]) : '';
    if (dStr) {
      pushVer({
        version: 'v1.0 (DLsite)',
        title: `${code} — Thông tin phát hành trên DLsite`,
        date: dStr,
        notes: [`Trang gốc DLsite ${code}`],
        url: pageUrl
      });
    }
  }

  return { source: 'DLsite', code, url: pageUrl, versions: versions.slice(0, 15) };
}

async function fetchRyuuGamesChangelog(rawUrl, qTitle, rawCode = '') {
  let postUrl = /ryuugames\.com\//i.test(String(rawUrl || '')) ? String(rawUrl).trim() : '';
  let posts = [];

  try {
    let apiUrl = '';
    if (postUrl) {
      const u = new URL(postUrl);
      const slug = u.pathname.replace(/^\/+|\/+$/g, '').split('/').pop() || '';
      if (slug) {
        apiUrl = `https://www.ryuugames.com/wp-json/wp/v2/posts?slug=${encodeURIComponent(slug)}&per_page=3`;
      }
    } else if (qTitle) {
      apiUrl = `https://www.ryuugames.com/wp-json/wp/v2/posts?search=${encodeURIComponent(qTitle)}&per_page=8`;
    }
    if (apiUrl) {
      const r = await fetchWithTimeout(apiUrl, { headers: { 'User-Agent': UA, Accept: 'application/json' } }, 6500);
      if (r && r.ok) {
        const d = await r.json();
        if (Array.isArray(d)) posts = d;
      }
    }
  } catch (_) {}

  let htmlContent = '';
  let postTitle = '';
  let postModified = '';
  let postDate = '';

  if (posts.length > 0) {
    const p0 = posts[0];
    postUrl = p0.link || postUrl;
    postTitle = stripHtml((p0.title && p0.title.rendered) || '');
    htmlContent = String((p0.content && p0.content.rendered) || '');
    postModified = fmtChangelogDate(p0.modified || '');
    postDate = fmtChangelogDate(p0.date || '');
  } else if (postUrl) {
    try {
      const hr = await fetchWithTimeout(postUrl, { headers: { 'User-Agent': UA, Accept: 'text/html' } }, 6500);
      if (hr && hr.ok) {
        const pageHtml = await hr.text();
        const tm = pageHtml.match(/<h1[^>]*class=["'][^"']*entry-title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)
          || pageHtml.match(/<title>([\s\S]*?)<\/title>/i);
        if (tm) postTitle = stripHtml(tm[1]).replace(/\s*[-–|]\s*Ryuugames.*$/i, '').trim();
        const bm = pageHtml.match(/<div[^>]*class=["'][^"']*(?:td-post-content|entry-content)[^"']*["'][^>]*>([\s\S]*?)<div[^>]*class=["'][^"']*(?:td-post-source-tags|sharedaddy|comments-area)/i)
          || pageHtml.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
        htmlContent = bm ? bm[1] : pageHtml;
        const dm = pageHtml.match(/article:(?:modified|published)_time["'][^>]+content=["']([^"']+)["']/i);
        if (dm) postModified = fmtChangelogDate(dm[1]);
      }
    } catch (_) {}
  }

  const versions = [];
  const seen = new Set();
  const pushVer = (item) => {
    if (!item || !item.version) return;
    const key = normalizeVerKey(item.version) || item.version.toLowerCase();
    if (seen.has(key)) {
      const ex = versions.find((x) => (normalizeVerKey(x.version) || x.version.toLowerCase()) === key);
      if (ex && !ex.date && item.date) ex.date = item.date;
      return;
    }
    seen.add(key);
    versions.push({
      version: item.version,
      title: item.title || item.version,
      date: item.date || '',
      notes: Array.isArray(item.notes) ? item.notes.slice(0, 6) : [],
      url: item.url || postUrl
    });
  };

  const cleanLines = htmlToCleanLines(htmlContent);
  const fullText = cleanLines.join('\n');

  let metaReleaseDate = '';
  const relM = fullText.match(/Released\s*date\s*:\s*([^\n\r|]{4,30})/i);
  if (relM) metaReleaseDate = fmtChangelogDate(relM[1]);

  const chIdx = cleanLines.findIndex((l) => /^(?:changelog|change\s*log|update\s*(?:log|history|notes?)|what['’]?s\s*new|version\s*history|patch\s*notes?)\b/i.test(l));
  if (chIdx >= 0) {
    const chLines = cleanLines.slice(chIdx + 1, chIdx + 80);
    for (const v of extractVersionsFromLines(chLines, postUrl, 12)) pushVer(v);
  }
  for (const v of extractVersionsFromLines(cleanLines, postUrl, 12)) pushVer(v);

  const titleSrc = postTitle || qTitle || '';
  const titleVerM = titleSrc.match(/(?:\b(?:ver\.?\s*|version\s*|v)(\d+(?:\.\d+){1,3}[a-z0-9\-]*)|\b(Final|Complete|Remastered|Uncensored)\b)/i);
  if (titleVerM) {
    const vLabel = titleVerM[1] ? `v${titleVerM[1]}` : titleVerM[2];
    pushVer({
      version: vLabel,
      title: postTitle || `${vLabel} — RyuuGames`,
      date: postModified || postDate || metaReleaseDate,
      notes: [postTitle || 'Bài đăng trên RyuuGames'],
      url: postUrl
    });
  } else if (postTitle && !versions.length) {
    pushVer({
      version: 'Bản mới nhất (RyuuGames)',
      title: postTitle,
      date: postModified || postDate || metaReleaseDate,
      notes: [postTitle],
      url: postUrl
    });
  }

  if (posts.length > 1) {
    for (let i = 1; i < posts.length; i++) {
      const pi = posts[i];
      const pt = stripHtml((pi.title && pi.title.rendered) || '');
      const vm = pt.match(/\b(?:ver\.?\s*|version\s*|v)(\d+(?:\.\d+){1,3}[a-z0-9\-]*)/i);
      if (vm) {
        pushVer({
          version: `v${vm[1]}`,
          title: pt,
          date: fmtChangelogDate(pi.modified || pi.date || ''),
          notes: [pt],
          url: pi.link || postUrl
        });
      }
    }
  }

  const rjMatch = (rawCode || `${postTitle} ${fullText}`).match(/\b((?:RJ|BJ|VJ)\d{5,8})\b/i);
  if (rjMatch && versions.length <= 2) {
    try {
      const dlData = await fetchDlsiteChangelog(rjMatch[1].toUpperCase(), '', '');
      if (dlData && Array.isArray(dlData.versions)) {
        for (const dv of dlData.versions) pushVer(dv);
      }
    } catch (_) {}
  }

  return {
    source: 'RyuuGames',
    url: postUrl,
    versions: versions.slice(0, 15)
  };
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const bypassCache = url.searchParams.has('t');
  const cache = (typeof caches !== 'undefined' && caches.default) ? caches.default : null;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache && !bypassCache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch (_) {}
  }

  if (url.searchParams.get('search') === '1') {
    return handleNewsLiveSearch(url, env);
  }

  if (url.searchParams.get('changelog') === '1') {
    let appId = String(url.searchParams.get('appid') || '').trim();
    const qTitle = String(url.searchParams.get('title') || '').trim();
    const rawUrl = String(url.searchParams.get('url') || '').trim();
    const rawCode = String(url.searchParams.get('code') || '').trim();
    const reqSource = String(url.searchParams.get('source') || '').trim().toLowerCase();

    // 1. RyuuGames Changelog
    if (reqSource === 'ryuugames' || /ryuugames\.com\//i.test(rawUrl)) {
      const ryuuRes = await fetchRyuuGamesChangelog(rawUrl, qTitle, rawCode);
      return Response.json(ryuuRes, {
        headers: { 'Cache-Control': ryuuRes.versions.length ? 'public, max-age=300' : 'no-store' }
      });
    }

    // 2. DLsite (RJ / BJ / VJ) Changelog
    const hasDlsiteCode = /\b(?:RJ|BJ|VJ)\d{5,8}\b/i.test(`${rawCode} ${rawUrl} ${qTitle}`);
    if (reqSource === 'dlsite' || /dlsite\.com\//i.test(rawUrl) || hasDlsiteCode) {
      const dlRes = await fetchDlsiteChangelog(rawCode, rawUrl, qTitle);
      return Response.json(dlRes, {
        headers: { 'Cache-Control': dlRes.versions.length ? 'public, max-age=300' : 'no-store' }
      });
    }

    // 3. Steam Patch Notes (Game thuong / Steam)
    if (!appId && rawUrl) {
      const m = rawUrl.match(/store\.steampowered\.com\/app\/(\d+)/i);
      if (m) appId = m[1];
    }
    if (!appId && qTitle) {
      try {
        const sr = await fetchWithTimeout(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(qTitle)}&l=english&cc=US`, { headers: { 'User-Agent': UA } }, 5000);
        if (sr && sr.ok) {
          const sd = await sr.json();
          if (sd && Array.isArray(sd.items) && sd.items[0] && sd.items[0].id) appId = String(sd.items[0].id);
        }
      } catch (_) {}
    }
    if (!appId) {
      return Response.json({ source: 'Steam', appId: '', versions: [] }, { headers: { 'Cache-Control': 'no-store' } });
    }
    try {
      const nr = await fetchWithTimeout(
        `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appId)}&count=18&maxlength=500&feeds=steam_community_announcements`,
        { headers: { 'User-Agent': UA } },
        6500
      );
      if (nr && nr.ok) {
        const nd = await nr.json();
        const items = (nd && nd.appnews && Array.isArray(nd.appnews.newsitems)) ? nd.appnews.newsitems : [];
        const versions = [];
        const fmtUnix = (sec) => {
          if (!sec) return '';
          const d = new Date(sec * 1000);
          return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
        };
        const isPatchTitle = (t) => /\b(patch|update|hotfix|version|ver\.?|v\d+\.\d+|build|changelog|notes?|fix|release|dlc)\b/i.test(t);
        const sorted = [...items].sort((a, b) => (isPatchTitle(b.title || '') ? 1 : 0) - (isPatchTitle(a.title || '') ? 1 : 0));
        for (const it of sorted) {
          const ttl = String(it.title || '').trim();
          if (!ttl) continue;
          const vm = ttl.match(/\b(v\d+(?:\.\d+){1,3}[a-z]?|patch\s*[\d\.]+|update\s*[\d\.]+|hotfix\s*#?\d+|build\s*[\d\.]+)\b/i);
          const verLabel = vm ? vm[1].trim() : ttl.slice(0, 42);
          const bodyTxt = stripHtml(String(it.contents || '').replace(/\[[^\]]+\]/g, ' '));
          const notes = bodyTxt ? [ttl, bodyTxt.slice(0, 220)] : [ttl];
          if (!versions.some((x) => x.version.toLowerCase() === verLabel.toLowerCase())) {
            versions.push({
              version: verLabel,
              title: ttl,
              date: fmtUnix(it.date),
              notes,
              url: it.url || `https://store.steampowered.com/app/${appId}/`
            });
          }
          if (versions.length >= 12) break;
        }
        return Response.json({ source: 'Steam', appId, versions }, { headers: { 'Cache-Control': 'public, max-age=300' } });
      }
    } catch (_) {}
    return Response.json({ source: 'Steam', appId, versions: [] }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (url.searchParams.get('detail') === '1') {
    const resp = await handleDetailRequest(url, env);
    if (cache && resp && resp.ok) {
      try { await cache.put(cacheKey, resp.clone()); } catch (_) {}
    }
    return resp;
  }

  const mode = (url.searchParams.get('mode') || 'sfw').toLowerCase() === 'nsfw' ? 'nsfw' : 'sfw';
  const page = Math.max(1, Math.min(20, parseInt(url.searchParams.get('page') || '1', 10) || 1));
  const items = [];

  if (mode === 'sfw') {
    const tasks = [];

    // 1. VIETGAME.ASIA — Chon loc tin hay & bo ich (feed.xml + Danh Gia + Gioi Thieu + Huong Dan + Lich Phat Hanh)
    tasks.push((async () => {
      const vgMap = new Map();
      const minTs = Date.now() - 365 * 24 * 60 * 60 * 1000; // Chi lay bai trong vong 1 nam gan nhat
      const addVg = (item) => {
        if (!item || !item.url || !item.title) return;
        if (item.ts && item.ts < minTs) return;
        const normUrl = item.url.replace(/\/+$/, '').toLowerCase();
        if (!vgMap.has(normUrl)) vgMap.set(normUrl, item);
      };

      const vgSubTasks = page === 1 ? [
        // 1a. RSS chinh thuc moi cua Vietgame.asia (/feed.xml)
        (async () => {
          try {
            const r = await fetchWithTimeout('https://vietgame.asia/feed.xml', {
              headers: { 'User-Agent': UA, 'Accept': 'application/rss+xml, application/xml, text/xml' }
            }, 5000);
            if (!r || !r.ok) return;
            const xml = await r.text();
            const itemRe = /<item>([\s\S]*?)<\/item>/gi;
            let m;
            while ((m = itemRe.exec(xml)) !== null) {
              const block = m[1];
              const getTag = (tag) => {
                const tm = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
                return tm ? tm[1] : '';
              };
              const rawTitle = stripHtml(getTag('title'));
              const link = stripHtml(getTag('link'));
              if (!rawTitle || !link) continue;
              if (VG_EXCLUDE_RE.test(link) || VG_EXCLUDE_RE.test(rawTitle)) continue;
              const pubDate = getTag('pubDate');
              const descRaw = getTag('description');
              const mediaM = block.match(/<media:content[^>]+url="([^"]+)"/i)
                || block.match(/<enclosure[^>]+url="([^"]+)"/i);
              const coverRaw = mediaM ? normVietgameImg(mediaM[1]) : '';
              const cls = classifyVietgame(rawTitle, link, '');
              const excerpt = stripHtml(descRaw).slice(0, 230);
              addVg({
                id: hashId('vg', link),
                title: cleanVietgameTitle(rawTitle),
                url: link,
                cover: coverRaw ? toProxy(coverRaw) : '',
                date: fmtDateVi(pubDate),
                ts: pubDate ? (new Date(pubDate).getTime() || 0) : 0,
                excerpt: excerpt || 'Tin game PC/Console chọn lọc từ Vietgame.asia.',
                source: cls.source,
                catKey: 'vietgame',
                badge: cls.badge,
                isNsfw: false,
                isGameRelease: false
              });
            }
          } catch (_) {}
        })(),
        // 1b. Cac chuyen muc cap nhat lien tuc cua Vietgame.asia (bo chuyen muc cu tu 2020)
        ...[
          { url: 'https://vietgame.asia/tin-game/', label: 'Tin Game' },
          { url: 'https://vietgame.asia/danh-gia-game/', label: 'Đánh Giá Game' },
          { url: 'https://vietgame.asia/lich-phat-hanh-game/', label: 'Lịch Phát Hành Game' }
        ].map((sec) => (async () => {
          try {
            const r = await fetchWithTimeout(sec.url, {
              headers: { 'User-Agent': UA, 'Accept': 'text/html' }
            }, 5000);
            if (!r || !r.ok) return;
            const html = await r.text();
            const parsed = parseVietgameCardsFromHtml(html, sec.label);
            for (const it of parsed.slice(0, 8)) addVg(it);
          } catch (_) {}
        })())
      ] : [
        // Trang 2+: keo bai cu hon theo tung chuyen muc cua Vietgame.asia
        ...[
          { url: `https://vietgame.asia/tin-game/page/${page}/`, label: 'Tin Game', take: 22 },
          { url: `https://vietgame.asia/danh-gia-game/page/${page}/`, label: 'Đánh Giá Game', take: 10 }
        ].map((sec) => (async () => {
          try {
            const r = await fetchWithTimeout(sec.url, {
              headers: { 'User-Agent': UA, 'Accept': 'text/html' }
            }, 5000);
            if (!r || !r.ok) return;
            const html = await r.text();
            const parsed = parseVietgameCardsFromHtml(html, sec.label);
            for (const it of parsed.slice(0, sec.take)) addVg(it);
          } catch (_) {}
        })())
      ];

      await Promise.allSettled(vgSubTasks);
      const sortedVg = [...vgMap.values()]
        .map((it) => {
          const hs = calcVietgameHotScore(it);
          const isHot = page === 1 && hs >= 115;
          return { ...it, hotScore: hs, badge: isHot && it.badge === 'Tin Game' ? '🔥 Tin Hot' : it.badge };
        })
        .sort((a, b) => (page === 1 ? (b.hotScore - a.hotScore) : ((b.ts || 0) - (a.ts || 0))))
        .slice(0, 32);
      items.push(...sortedVg);
    })());

    // 2. STEAM MOI & SAP RA MAT — Chon loc game noi bat, bo DLC/rac/18+
    tasks.push((async () => {
      const seenIds = new Set();
      const steamItems = [];
      const NSFW_NAME_RE = /\b(hentai|sex|porn|xxx|eroge|nude|nsfw|milf|futanari|waifu strip|succubus|fetish)\b/i;
      const DLC_SKIP_RE = /(\b(dlc|soundtrack|ost|artbook|season pass|expansion|starter pack|supporter pack|cosmetic pack|upgrade pack)\b| - .*expansion$)/i;

      const steamTasks = [
        // 2a. Steam Featured Categories (chi lay o trang 1)
        ...(page === 1 ? [(async () => {
          try {
            const r = await fetchWithTimeout('https://store.steampowered.com/api/featuredcategories/?cc=VN&l=vietnamese', {
              headers: { 'User-Agent': UA, 'Accept': 'application/json' }
            }, 4500);
            if (!r || !r.ok) return;
            const d = await r.json();
            const buckets = [
              { list: (d && d.top_sellers && d.top_sellers.items) || [], label: 'Đang bán chạy & Trending trên Steam VN', badge: '🔥 Trending', rank: 1 },
              { list: (d && d.coming_soon && d.coming_soon.items) || [], label: 'Sắp ra mắt được mong chờ trên Steam', badge: 'Sắp ra mắt', rank: 2 },
              { list: (d && d.new_releases && d.new_releases.items) || [], label: 'Mới phát hành nổi bật trên Steam', badge: 'Mới ra mắt', rank: 3 }
            ];
            for (const bk of buckets) {
              for (const g of bk.list.slice(0, 10)) {
                if (!g || !g.id || !g.name || seenIds.has(String(g.id))) continue;
                if (NSFW_NAME_RE.test(g.name) || DLC_SKIP_RE.test(g.name)) continue;
                seenIds.add(String(g.id));
                const cover = g.large_capsule_image || g.header_image || `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${g.id}/header.jpg`;
                const priceStr = g.final_price > 0
                  ? `${Math.round(g.final_price / 100).toLocaleString('vi-VN')}₫${g.discount_percent > 0 ? ` (-${g.discount_percent}%)` : ''}`
                  : (g.discounted ? 'Đang giảm giá' : 'Miễn phí / Chưa công bố giá');
                steamItems.push({
                  id: 'steam-' + g.id,
                  appId: String(g.id),
                  title: g.name,
                  gameTitle: g.name,
                  url: `https://store.steampowered.com/app/${g.id}/`,
                  cover: toProxy(cover),
                  date: bk.badge,
                  ts: Date.now() - (bk.rank * 100000 + steamItems.length * 1000),
                  excerpt: `${bk.label} · Giá Steam VN: ${priceStr}. Hỗ trợ PC (Windows${g.mac_available ? '/Mac' : ''}${g.linux_available ? '/Linux' : ''}).`,
                  source: 'Steam Mới',
                  catKey: 'steam_new',
                  badge: g.discount_percent > 0 ? `${bk.badge} -${g.discount_percent}%` : bk.badge,
                  isNsfw: false,
                  isGameRelease: true
                });
              }
            }
          } catch (_) {}
        })()] : []),
        // 2b. Steam Popular New Releases (phan trang start=(page-1)*25, chi game chinh category1=998)
        (async () => {
          try {
            const steamStart = (page - 1) * 25;
            const r = await fetchWithTimeout(
              `https://store.steampowered.com/search/results/?query&start=${steamStart}&count=25&dynamic_data=&sort_by=Released_DESC${page === 1 ? '&filter=popularnew' : ''}&category1=998&infinite=1&cc=VN&l=vietnamese`,
              { headers: { 'User-Agent': UA, 'Accept': 'application/json' } },
              4500
            );
            if (!r || !r.ok) return;
            const d = await r.json();
            const htmlStr = (d && d.results_html) || '';
            const blockRe = /<a[^>]+data-ds-appid="(\d+)(?:,\d+)*"[^>]*>[\s\S]*?<\/a>/gi;
            let m;
            let idx = 0;
            while ((m = blockRe.exec(htmlStr)) !== null && idx < 18) {
              const aid = m[1];
              if (seenIds.has(aid)) continue;
              const block = m[0];
              const tm = block.match(/<span class="title">([\s\S]*?)<\/span>/i);
              if (!tm) continue;
              const tName = stripHtml(tm[1]);
              if (!tName || NSFW_NAME_RE.test(tName)) continue;
              const revM = block.match(/data-tooltip-html="([^"]+)"/i);
              const pctM = revM && revM[1].match(/(\d+)%/);
              const pct = pctM ? Number(pctM[1]) : 0;
              // Chon loc game chat luong: neu da co review thi bo game < 65% tich cuc
              if (pct > 0 && pct < 65) continue;
              const rm = block.match(/<div class="col search_released[^>]*>([\s\S]*?)<\/div>/i);
              const relRaw = rm ? stripHtml(rm[1]) : 'Mới ra mắt';
              const priceM = block.match(/<div class="discount_final_price">([\s\S]*?)<\/div>/i);
              const priceTxt = priceM ? stripHtml(priceM[1]) : '';
              const imgTagM = block.match(/<img[^>]+src="([^"]+)"/i);
              const steamCover = imgTagM
                ? decodeEntities(imgTagM[1]).replace(/capsule_sm_120(?:_alt_assets_\d+)?/i, 'header').replace(/\?.*$/, '')
                : `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${aid}/header.jpg`;
              seenIds.add(aid);
              steamItems.push({
                id: 'steam-' + aid,
                appId: aid,
                title: tName,
                gameTitle: tName,
                url: `https://store.steampowered.com/app/${aid}/`,
                cover: toProxy(steamCover),
                date: relRaw || 'Mới ra mắt',
                ts: Date.now() - (400000 + idx * 1000),
                excerpt: `Game PC mới nổi bật trên Steam${pct ? ` · ${pct}% đánh giá tích cực` : ''}${priceTxt ? ` · ${priceTxt}` : ''}. Bấm để xem chi tiết, ảnh & cấu hình ngay trên web.`,
                source: 'Steam Mới',
                catKey: 'steam_new',
                badge: pct ? `${pct}% Tích cực` : 'Mới nổi bật',
                isNsfw: false,
                isGameRelease: true
              });
              idx++;
            }
          } catch (_) {}
        })()
      ];

      await Promise.allSettled(steamTasks);
      items.push(...steamItems.slice(0, 32));
    })());

    await Promise.allSettled(tasks);
  } else {
    // MODE = NSFW (Khu 18+ rieng biet: F95Zone + VNDB 18+ + DLsite R18 + Steam 18+ + Itch.io 18+)
    const tasks = [];

    // 1. F95Zone Live Latest Updated 18+ Games
    if (env && env.F95_COOKIE) {
      tasks.push((async () => {
        try {
          const cookieVal = String(env.F95_COOKIE).includes('=') ? String(env.F95_COOKIE).trim() : `xf_user=${String(env.F95_COOKIE).trim()}`;
          const r = await fetchWithTimeout(`https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&sort=date&rows=28&page=${page}`, {
            headers: {
              'User-Agent': UA,
              'Accept': 'application/json',
              'Referer': 'https://f95zone.to/sam/latest_alpha/',
              'Cookie': cookieVal
            }
          }, 5000);
          if (!r || !r.ok) return;
          const d = await r.json();
          const rows = (d && d.msg && Array.isArray(d.msg.data)) ? d.msg.data : [];
          // Giu dung thu tu moi cap nhat giam dan (sort=date)
          for (let fi = 0; fi < Math.min(rows.length, 24); fi++) {
            const g = rows[fi];
            if (!g || !g.title) continue;
            const cover = normF95Url(g.cover || '');
            const rating = Number(g.rating) ? Math.min(5, Math.round(Number(g.rating) * 10) / 10) : 0;
            const likes = Number(g.likes) || 0;
            const ver = g.version ? String(g.version).trim() : '';
            const dev = g.creator ? String(g.creator).trim() : 'F95Zone Dev';
            const isHotF95 = likes >= 400 || rating >= 4.2;
            items.push({
              id: 'f95-' + (g.thread_id || hashId('f', g.title)),
              version: ver,
              title: ver ? `${g.title} (${ver})` : g.title,
              gameTitle: g.title,
              url: g.thread_id ? `https://f95zone.to/threads/${g.thread_id}/` : 'https://f95zone.to/sam/latest_alpha/',
              cover: cover ? toProxy(cover, true) : '',
              date: g.date ? String(g.date).trim() : 'Mới cập nhật',
              ts: parseFlexibleDateMs(g.ts || g.date) || (Date.now() - (page * 100 + fi) * 60000),
              excerpt: `Phát triển bởi ${dev}${ver ? ` · Bản mới: ${ver}` : ''}${rating ? ` · ★ ${rating.toFixed(1)}/5 F95` : ''}${likes ? ` · ${likes.toLocaleString('en-US')} lượt thích` : ''}.`,
              source: 'F95Zone Live',
              catKey: 'f95_new',
              badge: isHotF95 ? `🔥 ${ver || 'Hot'}` : (ver || 'Mới cập nhật'),
              isNsfw: true,
              isGameRelease: true
            });
          }
        } catch (_) {}
      })());
    }

    // 2. VNDB Live 18+ Releases
    tasks.push((async () => {
      try {
        const todayIso = new Date().toISOString().slice(0, 10);
        const r = await fetchWithTimeout('https://api.vndb.org/kana/vn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
          body: JSON.stringify({
            filters: ['and', ['released', '<=', todayIso], ['released', '>=', '2025-01-01'], ['votecount', '>=', 8]],
            fields: 'id,title,released,rating,votecount,image.url,image.sexual,developers.name,description',
            sort: 'released',
            reverse: true,
            page,
            results: 35
          })
        }, 4500);
        if (!r || !r.ok) return;
        const d = await r.json();
        const rows = (d && Array.isArray(d.results)) ? d.results : [];
        let cnt = 0;
        for (const vn of rows) {
          if (!vn || !vn.title) continue;
          if (!vn.image || Number(vn.image.sexual) < 0.5) continue;
          const dev = (Array.isArray(vn.developers) && vn.developers.length) ? vn.developers.map((x) => x.name).filter(Boolean).slice(0, 2).join(', ') : 'VNDB 18+';
          const star5 = vn.rating ? Math.min(5, Math.round((Number(vn.rating) / 20) * 10) / 10) : 0;
          const cleanDesc = String(vn.description || '').replace(/\[\/?[a-z]+(?:=[^\]]+)?\]/gi, '').replace(/\s+/g, ' ').trim();
          items.push({
            id: 'vndb-nsfw-' + vn.id,
            title: vn.title,
            gameTitle: vn.title,
            url: `https://vndb.org/${vn.id}`,
            cover: (vn.image && vn.image.url) ? toProxy(vn.image.url) : '',
            date: fmtDateVi(vn.released),
            ts: vn.released ? (new Date(vn.released).getTime() || 0) : 0,
            excerpt: `Visual Novel 18+ mới phát hành bởi ${dev}${star5 ? ` · ★ ${star5.toFixed(1)}/5 VNDB` : ''}. ${cleanDesc.slice(0, 140)}`,
            source: 'VNDB 18+',
            catKey: 'vndb_18',
            badge: star5 ? `★ ${star5.toFixed(1)}/5 VNDB` : 'VN 18+ Mới',
            isNsfw: true,
            isGameRelease: true
          });
          cnt++;
          if (cnt >= 18) break;
        }
      } catch (_) {}
    })());

    // 3. DLsite R18 (RSS trang 1 + phan trang HTML cho page >= 2)
    tasks.push((async () => {
      try {
        let added = 0;
        if (page === 1) {
          const dlFeeds = [
            'https://www.dlsite.com/maniax/new/=/rss',
            'https://www.dlsite.com/ecchi-eng/new/=/rss'
          ];
          let xml = '';
          for (const fUrl of dlFeeds) {
            const r = await fetchWithTimeout(fUrl, {
              headers: { 'User-Agent': UA, 'Accept': 'application/rss+xml, application/xml, text/xml' }
            }, 4000).catch(() => null);
            if (r && r.ok) {
              const txt = await r.text();
              if (txt && txt.includes('<item')) { xml = txt; break; }
            }
          }
          if (xml) {
            const itemRe = /<item[^>]*>([\s\S]*?)<\/item>/gi;
            let m;
            while ((m = itemRe.exec(xml)) !== null && added < 20) {
              const block = m[1];
              const getTag = (tag) => {
                const tm = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
                return tm ? tm[1] : '';
              };
              const title = stripHtml(getTag('title'));
              const link = stripHtml(getTag('link'));
              if (!title || !link) continue;
              const pubDate = getTag('dc:date') || getTag('pubDate');
              const descRaw = getTag('description') || getTag('content:encoded');
              let cover = '';
              const imgM = descRaw.match(/<img[^>]+src="([^"]+)"/i) || block.match(/https?:\/\/img\.dlsite\.jp\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)/i);
              if (imgM) cover = imgM[1] || imgM[0];
              if (cover.startsWith('//')) cover = 'https:' + cover;
              const cleanTitle = title.replace(/\s*\[[^\]]+\]\s*$/g, '').trim() || title;
              items.push({
                id: hashId('dlsite', link),
                title,
                gameTitle: cleanTitle,
                url: link,
                cover: cover ? toProxy(cover) : '',
                date: fmtDateVi(pubDate) || 'Mới phát hành',
                ts: pubDate ? (new Date(pubDate).getTime() || 0) : 0,
                excerpt: stripHtml(descRaw).slice(0, 180) || 'Tựa game Doujin / RPG Maker / Unity 18+ mới phát hành trên DLsite R18.',
                source: 'DLsite R18',
                catKey: 'dlsite_18',
                badge: 'DLsite Mới',
                isNsfw: true,
                isGameRelease: true
              });
              added++;
            }
          }
        }
        if (added === 0) {
          // Phan trang HTML DLsite Maniax cho page >= 2 (va fallback cho page 1)
          const pageUrls = page === 1
            ? ['https://www.dlsite.com/maniax/new']
            : [
                `https://www.dlsite.com/maniax/fsr/=/order/release_d/page/${page}/per_page/30`,
                `https://www.dlsite.com/maniax/works/type/=/work_type_category/game/order/release_d/page/${page}`
              ];
          for (const pUrl of pageUrls) {
            const r = await fetchWithTimeout(pUrl, {
              headers: { 'User-Agent': UA, 'Accept': 'text/html', 'Cookie': 'adultchecked=1; locale=en-us' }
            }, 4500).catch(() => null);
            if (!r || !r.ok) continue;
            const html = await r.text();
            const cardRe = /<a[^>]+href="(https?:\/\/www\.dlsite\.com\/maniax\/work\/=\/product_id\/(RJ\d+)\.html)"[^>]*>([\s\S]*?)<\/a>/gi;
            const seenRj = new Set();
            let m;
            while ((m = cardRe.exec(html)) !== null && added < 24) {
              const link = m[1];
              const rj = m[2];
              const title = stripHtml(m[3]).trim();
              if (!title || title.length < 2 || seenRj.has(rj)) continue;
              seenRj.add(rj);
              const num = Number(rj.slice(2));
              const bucket = Math.ceil(num / 1000) * 1000;
              const bucketStr = 'RJ' + String(bucket).padStart(rj.length - 2, '0');
              const cover = `https://img.dlsite.jp/modpub/images2/work/doujin/${bucketStr}/${rj}_img_main.jpg`;
              items.push({
                id: 'dlsite-' + rj,
                title,
                gameTitle: title,
                url: link,
                cover: toProxy(cover),
                date: page > 1 ? `Trang ${page}` : 'Mới phát hành',
                ts: Date.now() - (page * 100 + added) * 2000,
                excerpt: `Mã ${rj} · Tựa game Doujin / RPG Maker / Unity 18+ trên DLsite R18.`,
                source: 'DLsite R18',
                catKey: 'dlsite_18',
                badge: rj,
                isNsfw: true,
                isGameRelease: true
              });
              added++;
            }
            if (added > 0) break;
          }
        }
      } catch (_) {}
    })());

    // 4. Steam 18+ (New Releases loc tag 12095)
    tasks.push((async () => {
      try {
        const r = await fetchWithTimeout(
          `https://store.steampowered.com/search/results/?query&start=${(page - 1) * 24}&count=24&dynamic_data=&sort_by=Released_DESC&category1=998&tags=12095&infinite=1&cc=VN&l=vietnamese`,
          { headers: { 'User-Agent': UA, 'Accept': 'application/json' } },
          4500
        );
        if (!r || !r.ok) return;
        const d = await r.json();
        const htmlStr = (d && d.results_html) || '';
        const blockRe = /<a[^>]+data-ds-appid="(\d+)(?:,\d+)*"[^>]*>[\s\S]*?<\/a>/gi;
        let m;
        let cnt = 0;
        while ((m = blockRe.exec(htmlStr)) !== null && cnt < 18) {
          const aid = m[1];
          const block = m[0];
          const tm = block.match(/<span class="title">([\s\S]*?)<\/span>/i);
          if (!tm) continue;
          const tName = stripHtml(tm[1]);
          if (!tName) continue;
          const rm = block.match(/<div class="col search_released[^>]*>([\s\S]*?)<\/div>/i);
          const relRaw = rm ? stripHtml(rm[1]) : 'Mới ra mắt';
          const revM = block.match(/data-tooltip-html="([^"]+)"/i);
          const pctM = revM && revM[1].match(/(\d+)%/);
          const priceM = block.match(/<div class="discount_final_price">([\s\S]*?)<\/div>/i);
          const priceTxt = priceM ? stripHtml(priceM[1]) : '';
          const imgTagM = block.match(/<img[^>]+src="([^"]+)"/i);
          const steamCover = imgTagM
            ? decodeEntities(imgTagM[1]).replace(/capsule_sm_120(?:_alt_assets_\d+)?/i, 'header').replace(/\?.*$/, '')
            : `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${aid}/header.jpg`;
          items.push({
            id: 'steam18-' + aid,
            appId: aid,
            title: tName,
            gameTitle: tName,
            url: `https://store.steampowered.com/app/${aid}/`,
            cover: toProxy(steamCover),
            date: relRaw || 'Mới ra mắt',
            ts: parseFlexibleDateMs(relRaw) || (Date.now() - (page * 100 + cnt) * 60000),
            excerpt: `Game 18+ mới phát hành trên Steam${priceTxt ? ` · Giá VN: ${priceTxt}` : ''}${pctM ? ` · ${pctM[1]}% đánh giá tích cực` : ''}. Bấm để xem đầy đủ mô tả, bộ ảnh HD & cấu hình PC ngay tại web.`,
            source: 'Steam 18+',
            catKey: 'steam_18',
            badge: pctM ? `${pctM[1]}% Tích cực` : (priceTxt || 'Steam 18+'),
            isNsfw: true,
            isGameRelease: true
          });
          cnt++;
        }
      } catch (_) {}
    })());

    // 5. RyuuGames (WP REST API + RSS trang 1 + HTML fallback, ho tro phan trang page >= 1)
    tasks.push((async () => {
      try {
        const wr = await fetchWithTimeout(`https://www.ryuugames.com/wp-json/wp/v2/posts?per_page=24&page=${page}&_embed=wp:featuredmedia`, {
          headers: { 'User-Agent': UA, 'Accept': 'application/json' }
        }, 5500).catch(() => null);
        if (wr && wr.ok) {
          const posts = await wr.json().catch(() => null);
          const parsed = parseRyuuGamesWpPosts(posts);
          if (parsed.length) {
            for (const it of parsed) items.push(it);
            return;
          }
        }
        if (page === 1) {
          const rr = await fetchWithTimeout('https://www.ryuugames.com/feed/', {
            headers: { 'User-Agent': UA, 'Accept': 'application/rss+xml, application/xml, text/xml' }
          }, 5000).catch(() => null);
          if (rr && rr.ok) {
            const xml = await rr.text();
            const itemRe = /<item>([\s\S]*?)<\/item>/gi;
            let m;
            let cnt = 0;
            while ((m = itemRe.exec(xml)) !== null && cnt < 24) {
              const block = m[1];
              const getTag = (tag) => {
                const tm = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
                return tm ? tm[1] : '';
              };
              const rawTitle = decodeEntities(stripHtml(getTag('title'))).trim();
              const link = stripHtml(getTag('link')).trim();
              if (!rawTitle || !link || /get vip access|unreleased games \(vip\)|how to download/i.test(rawTitle)) continue;
              const pubDate = getTag('pubDate');
              const contentRaw = getTag('content:encoded') || getTag('description');
              const imgM = block.match(/<media:(?:content|thumbnail)[^>]+url="([^"]+)"/i) || block.match(/<enclosure[^>]+url="([^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i) || contentRaw.match(/(?:data-lazy-src|data-src|src)="([^"]+)"/i);
              const verM = rawTitle.match(/\(\s*(v[\d.]+[^)]*)\s*\)/i);
              const codeM = rawTitle.match(/\b((?:RJ|BJ|VJ)\d{6,8})\b/i);
              const ver = verM ? verM[1].trim() : '';
              const code = codeM ? codeM[1].toUpperCase() : '';
              items.push({
                id: hashId('ryuu', link),
                code,
                version: ver,
                title: rawTitle,
                gameTitle: rawTitle.replace(/^\s*(?:\[(?:ENG|JP|CN|KR|Official)\]\s*)+/gi, '').trim() || rawTitle,
                url: link,
                cover: imgM ? toProxy(decodeEntities(imgM[1])) : (code ? buildDlsiteCoverFromCode(code) : ''),
                date: fmtDateVi(pubDate) || 'RyuuGames',
                ts: pubDate ? (new Date(pubDate).getTime() || 0) : 0,
                excerpt: stripHtml(contentRaw).replace(/^Ryuugames\s*[-–—]\s*Free Download Visual Novel Eroge Japanese and English\s*(?:Riz|Shuvi Dola|Ryuu)?\s*(?:INFO)?\s*/i, '').trim().slice(0, 175) || 'Game 18+ mới cập nhật trên RyuuGames.',
                source: 'RyuuGames',
                catKey: 'ryuugames_18',
                badge: ver || code || 'RyuuGames',
                isNsfw: true,
                isGameRelease: true
              });
              cnt++;
            }
            if (cnt > 0) return;
          }
        }
        const pageUrl = page > 1 ? `https://www.ryuugames.com/page/${page}/` : 'https://www.ryuugames.com/';
        const hr = await fetchWithTimeout(pageUrl, {
          headers: { 'User-Agent': UA, 'Accept': 'text/html' }
        }, 5000).catch(() => null);
        if (hr && hr.ok) {
          const html = await hr.text();
          for (const it of parseRyuuGamesHtmlCards(html)) items.push(it);
        }
      } catch (_) {}
    })());

    // 6. 🔥 GAME 18+ ĐANG TRENDING (F95Zone Hot + Steam 18+ Top Sellers + Itch.io 18+ Popular)
    tasks.push((async () => {
      const trendTasks = [];
      // 6a. F95Zone Trending (lay truc tiep tu https://f95zone.to/trending/ - dung thu tu #1..#100)
      trendTasks.push((async () => {
        try {
          const hasCookie = !!(env && env.F95_COOKIE);
          const cookieVal = hasCookie
            ? (String(env.F95_COOKIE).includes('=') ? String(env.F95_COOKIE).trim() : `xf_user=${String(env.F95_COOKIE).trim()}`)
            : '';
          const f95Hdrs = {
            'User-Agent': UA,
            'Referer': 'https://f95zone.to/',
            ...(cookieVal ? { 'Cookie': cookieVal } : {})
          };

          // Chay song song: (1) Trang Trending: Games (/trending/) + (2) latest_data 7 & 30 ngay (dung tham so date=7/30) de bo sung anh bia HD, version & rating
          const reqs = [
            fetchWithTimeout('https://f95zone.to/trending/', {
              headers: { ...f95Hdrs, 'Accept': 'text/html,application/xhtml+xml' }
            }, 5000).catch(() => null),
            hasCookie ? fetchWithTimeout(`https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&sort=views&date=7&rows=60&page=1`, {
              headers: { ...f95Hdrs, 'Accept': 'application/json', 'Referer': 'https://f95zone.to/sam/latest_alpha/' }
            }, 4500).catch(() => null) : Promise.resolve(null),
            hasCookie ? fetchWithTimeout(`https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&sort=likes&date=30&rows=60&page=1`, {
              headers: { ...f95Hdrs, 'Accept': 'application/json', 'Referer': 'https://f95zone.to/sam/latest_alpha/' }
            }, 4500).catch(() => null) : Promise.resolve(null)
          ];
          const [trendPageResp, api7dResp, api30dResp] = await Promise.all(reqs);

          // Map du lieu HD tu latest_data theo thread_id
          const byTid = new Map();
          const api7dRows = [];
          for (const [resp, is7d] of [[api7dResp, true], [api30dResp, false]]) {
            if (!resp || !resp.ok) continue;
            const d = await resp.json().catch(() => null);
            const rows = (d && d.msg && Array.isArray(d.msg.data)) ? d.msg.data : [];
            for (const g of rows) {
              if (!g || !g.thread_id) continue;
              const k = String(g.thread_id);
              if (!byTid.has(k)) byTid.set(k, g);
              if (is7d) api7dRows.push(g);
            }
          }

          // Helper tach Ten game + [Version] + [Dev] tu tieu de thread F95Zone (loai bo prefix Engine/Status nhu "Unreal Engine - Completed - ")
          const parseF95Title = (raw) => {
            const brackets = [];
            let clean = String(raw || '').replace(/\[([^\]]+)\]/g, (_, b) => {
              brackets.push(b.trim());
              return ' ';
            }).replace(/\s+/g, ' ').trim();
            const prefStripRe = /^(?:(?:ren'?py|unity|rpgm|rpg\s*maker|unreal\s*engine|ue4|ue5|html|flash|godot|qsp|java|rag\s*s?|wolf\s*rpg|kirikiri|tyrano|others?|vn|visual\s*novel|completed|on\s*hold|abandoned|siterip|collection|mod|web|android)\s*[-–—:|]\s*)+/i;
            clean = clean.replace(prefStripRe, '').trim();
            let ver = '';
            let dev = '';
            for (const b of brackets) {
              if (!ver && /^(?:v?\d|ep\.?\s*\d|ch\.?\s*\d|act\s*\d|season|part|final|complete|demo|beta|alpha|build|ver)/i.test(b)) {
                ver = b;
              } else if (!dev && !/^(?:ren'?py|unity|rpgm|html|flash|godot|unreal|others|vn|completed|onhold|abandoned|new|hot)$/i.test(b)) {
                dev = b;
              }
            }
            return { clean: clean || raw, ver, dev };
          };

          // Boc tach danh sach Trending theo dung thu tu #1..#100 tu HTML cua https://f95zone.to/trending/
          const parsedTrending = [];
          const seenTrendTid = new Set();

          if (trendPageResp && trendPageResp.ok) {
            const fullHtml = await trendPageResp.text().catch(() => '');

            // Pass 1: Kiem tra xem trang co nhung JSON mang thread_id khong
            if (fullHtml && /"thread_id"\s*:\s*\d+/.test(fullHtml)) {
              const jsonRe = /"thread_id"\s*:\s*(\d+)[\s\S]{0,600}?"title"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/g;
              let jm;
              while ((jm = jsonRe.exec(fullHtml)) !== null && parsedTrending.length < 100) {
                const tid = jm[1];
                if (seenTrendTid.has(tid)) continue;
                let title = jm[2].replace(/\\"/g, '"').replace(/\\\//g, '/').replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).trim();
                if (!title || title.length < 2) continue;
                const chunk = fullHtml.slice(Math.max(0, jm.index - 200), Math.min(fullHtml.length, jm.index + 900));
                const covM = chunk.match(/"(?:cover|image|thumbnail|thumb)"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/i);
                const covUrl = covM ? normF95Url(covM[1].replace(/\\\//g, '/')) : '';
                seenTrendTid.add(tid);
                parsedTrending.push({ tid, href: `/threads/${tid}/`, rawTitle: title, cover: covUrl, dateIso: '' });
              }
            }

            // Cat bo header/nav/aside/footer/script/style de tranh bat nham link menu
            const bodyStart = fullHtml.search(/class="[^"]*p-body-content\b|<main\b/i);
            let mainHtml = bodyStart >= 0 ? fullHtml.slice(bodyStart) : fullHtml;
            mainHtml = mainHtml
              .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
              .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
              .replace(/<nav\b[\s\S]*?<\/nav>/gi, ' ')
              .replace(/<aside\b[\s\S]*?<\/aside>/gi, ' ')
              .replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ');

            // Pass 2: Kieu XenForo structItem--thread (neu trang tra ve dang List chuan)
            if (parsedTrending.length < 5 && mainHtml.includes('structItem--thread')) {
              const blocks = mainHtml.split(/<div[^>]+class="[^"]*structItem--thread\b/i).slice(1);
              for (const blk of blocks) {
                if (parsedTrending.length >= 100) break;
                const linkM = blk.match(/<div class="structItem-title"[\s\S]*?<a[^>]+href="(?:https?:\/\/f95zone\.to)?(\/threads\/[^"'?#]+?\.(\d+)\/?)"[^>]*>([\s\S]*?)<\/a>/i)
                  || blk.match(/<a[^>]+href="(?:https?:\/\/f95zone\.to)?(\/threads\/[^"'?#]+?\.(\d+)\/?)"[^>]*data-tp-primary="on"[^>]*>([\s\S]*?)<\/a>/i);
                if (!linkM) continue;
                const tid = linkM[2];
                if (seenTrendTid.has(tid)) continue;
                const rawTitle = stripHtml(linkM[3]).trim();
                if (!rawTitle || rawTitle.length < 2) continue;
                const thumbM = blk.match(/(?:src|data-src|data-lazy|url\()=["']?(https?:\/\/(?:attachments|preview)\.f95zone\.to\/[^"')\s]+)/i);
                const dateM = blk.match(/<time[^>]+datetime="([^"]+)"/i);
                seenTrendTid.add(tid);
                parsedTrending.push({
                  tid,
                  href: linkM[1],
                  rawTitle,
                  cover: thumbM ? normF95Url(thumbM[1]) : '',
                  dateIso: dateM ? dateM[1] : ''
                });
              }
            }

            // Pass 3: Kieu Custom Cards tren https://f95zone.to/trending/ (moi card co anh bia attachments/preview.f95zone.to + link /threads/... - tu bo qua cac chip nho CLIMBING / NEW IN THE TOP 100 khong co anh bia)
            if (parsedTrending.length < 5 && mainHtml) {
              const anchorRe = /<a\b[^>]*href="(?:https?:\/\/f95zone\.to)?(\/threads\/[^"'?#]+?\.(\d+)\/?(?:\?[^"]*)?)"[^>]*>([\s\S]*?)<\/a>/gi;
              const cardMatches = [];
              const textOnlyMatches = [];
              let am;
              while ((am = anchorRe.exec(mainHtml)) !== null) {
                const relHref = am[1].split('?')[0];
                const tid = am[2];
                const innerHtml = am[3] || '';
                const innerText = stripHtml(innerHtml).replace(/\s+/g, ' ').trim();
                const fullTag = am[0] || '';
                const titleAttrM = fullTag.match(/\btitle="([^"]+)"/i) || fullTag.match(/\baria-label="([^"]+)"/i);
                const altM = innerHtml.match(/\balt="([^"]+)"/i);
                const candidateTitle = (innerText && innerText.length >= 2 ? innerText : (titleAttrM ? stripHtml(titleAttrM[1]).trim() : (altM ? stripHtml(altM[1]).trim() : '')));

                // Helper nhan dien text badge thu hang tren card Trending ("1 =", "3 New", "5 2 places down", "12 4 places up"...)
                const isRankBadgeText = (s) => {
                  const t = String(s || '').replace(/\s+/g, ' ').trim();
                  if (!t || t.length < 2) return true;
                  if (/^#?\d+\s*(?:=|–|-|new|\d+\s*places?\s*(?:up|down)|places?\s*(?:up|down)|↑|↓|▲|▼|\+\s*\d+|-\s*\d+)?$/i.test(t)) return true;
                  if (/^(?:\d+\s*places?\s*(?:up|down)|new|climbing|rising|read more|view|open|latest|last|next|prev|page\s*\d+)$/i.test(t)) return true;
                  return false;
                };

                // Bo qua link phan trang, latest post, hoac chip CLIMBING / NEW IN TOP 100
                if (/\/(?:latest|unread|page-\d+)\/?$/i.test(relHref)) continue;
                if (/^(?:↑|▲|\+\s*\d+)$/i.test(innerText)) continue;
                if (/^New\s+/i.test(innerText) && !/<img\b/i.test(innerHtml)) continue;

                const cleanCandidateTitle = isRankBadgeText(candidateTitle) ? '' : candidateTitle;

                // Kiem tra vung xung quanh (trong cung card) co anh bia F95Zone khong
                const winBefore = mainHtml.slice(Math.max(0, am.index - 850), am.index);
                const winAfter = mainHtml.slice(am.index, Math.min(mainHtml.length, am.index + 850));
                const ctx = winBefore + winAfter;
                const imgM = innerHtml.match(/(?:src|data-src|data-lazy|data-url)="?(https?:\/\/(?:attachments|preview)\.f95zone\.to\/[^"'\s>]+)/i)
                  || ctx.match(/(?:src|data-src|data-lazy|data-url)="?(https?:\/\/(?:attachments|preview)\.f95zone\.to\/[^"'\s>]+)/i)
                  || ctx.match(/background-image\s*:\s*url\(["']?(https?:\/\/(?:attachments|preview)\.f95zone\.to\/[^"')\s]+)/i);
                const dateM = ctx.match(/<time[^>]+datetime="([^"]+)"/i);

                if (imgM) {
                  cardMatches.push({
                    tid,
                    href: relHref,
                    rawTitle: cleanCandidateTitle,
                    cover: normF95Url(imgM[1]),
                    dateIso: dateM ? dateM[1] : ''
                  });
                } else if (cleanCandidateTitle && cleanCandidateTitle.length >= 2) {
                  textOnlyMatches.push({
                    tid,
                    href: relHref,
                    rawTitle: cleanCandidateTitle,
                    cover: '',
                    dateIso: dateM ? dateM[1] : ''
                  });
                }
              }

              // Gop tieu de game that (khong phai badge "1 =", "3 New", "5 2 places down") theo tung tid
              const titleByTid = new Map();
              for (const t of [...cardMatches, ...textOnlyMatches]) {
                if (t.rawTitle && t.rawTitle.length >= 2 && (!titleByTid.has(t.tid) || t.rawTitle.length > titleByTid.get(t.tid).length)) {
                  titleByTid.set(t.tid, t.rawTitle);
                }
              }
              const titleFromSlug = (href) => {
                const sm = String(href || '').match(/\/threads\/([^/?#]+?)\.\d+\/?$/i);
                if (!sm) return '';
                return sm[1].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
              };

              const sourceList = cardMatches.length >= 5 ? cardMatches : textOnlyMatches;
              for (const m of sourceList) {
                if (parsedTrending.length >= 100) break;
                if (seenTrendTid.has(m.tid)) continue;
                const finalTitle = titleByTid.get(m.tid) || m.rawTitle || titleFromSlug(m.href);
                if (!finalTitle || finalTitle.length < 2) continue;
                seenTrendTid.add(m.tid);
                parsedTrending.push({
                  tid: m.tid,
                  href: m.href,
                  rawTitle: finalTitle,
                  cover: m.cover,
                  dateIso: m.dateIso
                });
              }
            }
          }

          const pageSize = 20;
          const startIdx = (page - 1) * pageSize;
          const addedTids = new Set();

          if (parsedTrending.length > 0) {
            const slice = parsedTrending.slice(startIdx, startIdx + pageSize);
            slice.forEach((tr, idx) => {
              const globalRank = startIdx + idx + 1;
              const meta = byTid.get(tr.tid) || null;
              const parsedT = parseF95Title(tr.rawTitle);
              const cleanGameTitle = (meta && meta.title) ? meta.title : parsedT.clean;
              const ver = (meta && meta.version) ? String(meta.version).trim() : parsedT.ver;
              const dev = (meta && meta.creator) ? String(meta.creator).trim() : (parsedT.dev || 'F95Zone');
              const rawCover = (meta && meta.cover) ? normF95Url(meta.cover) : tr.cover;
              const rating = meta && Number(meta.rating) ? Math.min(5, Math.round(Number(meta.rating) * 10) / 10) : 0;
              const likes = meta && Number(meta.likes) ? Number(meta.likes) : 0;
              addedTids.add(tr.tid);
              items.push({
                id: 'trend-f95-' + tr.tid,
                version: ver,
                title: ver ? `${cleanGameTitle} (${ver})` : cleanGameTitle,
                gameTitle: cleanGameTitle,
                url: `https://f95zone.to${tr.href.startsWith('/') ? tr.href : '/' + tr.href}`,
                cover: rawCover ? toProxy(rawCover, true) : '',
                date: (meta && meta.date) ? String(meta.date).trim() : (fmtDateVi(tr.dateIso) || 'Đang Trending'),
                ts: parseFlexibleDateMs((meta && (meta.ts || meta.date)) || tr.dateIso) || (Date.now() - globalRank * 60000),
                // Giu DUNG thu tu #1, #2, #3... tren https://f95zone.to/trending/ (khong cong +likes lam xao tron rank)
                trendScore: 100000 - globalRank * 100,
                excerpt: `🔥 F95Zone Trending #${globalRank} · ${dev}${ver ? ` · ${ver}` : ''}${rating ? ` · ★ ${rating.toFixed(1)}/5` : ''}${likes ? ` · ${likes.toLocaleString('en-US')} thích` : ''}.`,
                source: 'F95Zone Trending',
                catKey: 'trending_18',
                badge: `🔥 Trending #${globalRank}`,
                isNsfw: true,
                isTrending: true,
                isGameRelease: true
              });
            });
          } else if (api7dRows.length > 0) {
            // Fallback: neu trang /trending/ bi chan/khong tra HTML, dung F95Zone 7-Day Views (date=7)
            const slice = api7dRows.slice(startIdx, startIdx + pageSize);
            slice.forEach((g, idx) => {
              if (!g || !g.title) return;
              const globalRank = startIdx + idx + 1;
              const tid = String(g.thread_id || '');
              if (tid && addedTids.has(tid)) return;
              if (tid) addedTids.add(tid);
              const cover = normF95Url(g.cover || '');
              const rating = Number(g.rating) ? Math.min(5, Math.round(Number(g.rating) * 10) / 10) : 0;
              const likes = Number(g.likes) || 0;
              const ver = g.version ? String(g.version).trim() : '';
              const dev = g.creator ? String(g.creator).trim() : 'F95Zone Dev';
              items.push({
                id: 'trend-f95-' + (tid || hashId('tf', g.title)),
                version: ver,
                title: ver ? `${g.title} (${ver})` : g.title,
                gameTitle: g.title,
                url: tid ? `https://f95zone.to/threads/${tid}/` : 'https://f95zone.to/trending/',
                cover: cover ? toProxy(cover, true) : '',
                date: g.date ? String(g.date).trim() : 'Hot 7 ngày',
                ts: parseFlexibleDateMs(g.ts || g.date) || (Date.now() - globalRank * 60000),
                trendScore: 80000 - globalRank * 100,
                excerpt: `🔥 Hot 7 Ngày F95Zone · ${dev}${ver ? ` · ${ver}` : ''}${rating ? ` · ★ ${rating.toFixed(1)}/5` : ''}${likes ? ` · ${likes.toLocaleString('en-US')} lượt thích` : ''}.`,
                source: 'F95Zone Trending',
                catKey: 'trending_18',
                badge: `🔥 Top 7D #${globalRank}`,
                isNsfw: true,
                isTrending: true,
                isGameRelease: true
              });
            });
          }
        } catch (_) {}
      })());

      // 6b. Steam 18+ Top Sellers / Trending
      trendTasks.push((async () => {
        try {
          const r = await fetchWithTimeout(
            `https://store.steampowered.com/search/results/?query&start=${(page - 1) * 12}&count=12&dynamic_data=&filter=topsellers&category1=998&tags=12095&infinite=1&cc=VN&l=vietnamese`,
            { headers: { 'User-Agent': UA, 'Accept': 'application/json' } },
            4500
          );
          if (!r || !r.ok) return;
          const d = await r.json();
          const htmlStr = (d && d.results_html) || '';
          const blockRe = /<a[^>]+data-ds-appid="(\d+)(?:,\d+)*"[^>]*>[\s\S]*?<\/a>/gi;
          let m;
          let ti = 0;
          while ((m = blockRe.exec(htmlStr)) !== null && ti < 10) {
            const aid = m[1];
            const block = m[0];
            const tm = block.match(/<span class="title">([\s\S]*?)<\/span>/i);
            if (!tm) continue;
            const tName = stripHtml(tm[1]);
            if (!tName) continue;
            const rm = block.match(/<div class="col search_released[^>]*>([\s\S]*?)<\/div>/i);
            const relRaw = rm ? stripHtml(rm[1]) : 'Đang hot';
            const revM = block.match(/data-tooltip-html="([^"]+)"/i);
            const pctM = revM && revM[1].match(/(\d+)%/);
            const priceM = block.match(/<div class="discount_final_price">([\s\S]*?)<\/div>/i);
            const priceTxt = priceM ? stripHtml(priceM[1]) : '';
            const imgTagM = block.match(/<img[^>]+src="([^"]+)"/i);
            const steamCover = imgTagM
              ? decodeEntities(imgTagM[1]).replace(/capsule_sm_120(?:_alt_assets_\d+)?/i, 'header').replace(/\?.*$/, '')
              : `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${aid}/header.jpg`;
            items.push({
              id: 'trend-steam18-' + aid,
              appId: aid,
              title: tName,
              gameTitle: tName,
              url: `https://store.steampowered.com/app/${aid}/`,
              cover: toProxy(steamCover),
              date: relRaw || 'Đang bán chạy',
              ts: parseFlexibleDateMs(relRaw) || (Date.now() - ti * 60000),
              trendScore: 40000 - ((page - 1) * 12 + ti) * 100,
              excerpt: `🔥 Top Bán Chạy Steam 18+${priceTxt ? ` · ${priceTxt}` : ''}${pctM ? ` · ${pctM[1]}% tích cực` : ''}. Bấm để xem chi tiết, ảnh HD & cấu hình PC.`,
              source: 'Steam 18+ Hot',
              catKey: 'trending_18',
              badge: `🔥 Top #${(page - 1) * 10 + ti + 1} Steam`,
              isNsfw: true,
              isTrending: true,
              isGameRelease: true
            });
            ti++;
          }
        } catch (_) {}
      })());
      // 6c. (Da bo Itch.io 18+ theo yeu cau, thay bang nguon RyuuGames)
      await Promise.allSettled(trendTasks);
    })());

    await Promise.allSettled(tasks);

    // Sap xep tin thuong theo moi nhat giam dan (ts DESC), giu trending theo do hot (trendScore DESC)
    const trendList = items.filter((x) => x.catKey === 'trending_18').sort((a, b) => (b.trendScore || 0) - (a.trendScore || 0));
    const latestList = items.filter((x) => x.catKey !== 'trending_18').sort((a, b) => (b.ts || 0) - (a.ts || 0));
    items.length = 0;
    items.push(...latestList, ...trendList);
  }

  const finalResp = Response.json(
    {
      mode,
      page,
      hasMore: items.length > 0 && page < 20,
      updatedAt: new Date().toISOString(),
      items: items.slice(0, 130)
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=300, s-maxage=300'
      }
    }
  );
  if (cache && !bypassCache && items.length > 0) {
    try { await cache.put(cacheKey, finalResp.clone()); } catch (_) {}
  }
  return finalResp;
}
