// Cloudflare Pages Function: /api/game-media?appId=<id>&title=<name>&engine=<eng>&source=<src>
// Tu dong lay 6-10 anh gameplay/visual + tu dong nhan dien Engine (Steam + SteamCMD + Studio), 6-9 The loai tieng Viet tinh te, Diem, Phan loai 18+ va thong tin chi tiet tu 7 nguon (Studio, Ngay phat hanh, Ngon ngu, Gia, Nen tang, Mo ta, Link goc)
const toProxy = (u) => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('/api/img-proxy?')) return u;
  return `/api/img-proxy?url=${encodeURIComponent(u)}`;
};

const normKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const stripHtml = (s) => String(s || '')
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#(?:8203|8204|8205|65279);|&zwj;|&zwnj;|[\u200B-\u200D\uFEFF]/gi, '')
  .replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&')
  .replace(/&#0*39;|&apos;|&rsquo;|&lsquo;/g, "'")
  .replace(/&ldquo;|&rdquo;/g, '"')
  .replace(/&hellip;/g, '...')
  .replace(/&mdash;|&#8212;/g, '—')
  .replace(/&ndash;|&#8211;/g, '–')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => {
    const code = Number(n);
    return (code >= 32 && code !== 8203) ? String.fromCharCode(code) : '';
  })
  .replace(/\s+/g, ' ')
  .trim();

const fmtCompactNum = (n) => {
  const num = Number(n) || 0;
  if (num >= 1000000) return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (num >= 10000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  return num.toLocaleString('en-US');
};

const stripBbcode = (s) => String(s || '')
  .replace(/\[url=[^\]]*\](.*?)\[\/url\]/gi, '$1')
  .replace(/\[\/?[a-z]+(?:=[^\]]*)?\]/gi, '')
  .replace(/\s+/g, ' ')
  .trim();

const truncate = (s, max = 230) => {
  const t = String(s || '').trim();
  if (!t || t.length <= max) return t;
  return t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
};

const VER_RE = /(?:\bv(?:ersion)?\.?\s*|patch\s+|update\s+|\[v?)(\d+\.\d+(?:\.\d+){0,2}[a-z]?)(?:\]|\b)/i;
const CH_EP_RE = /\b((?:ch(?:apter)?|ep(?:isode)?|season|part|act|vol(?:ume)?)\.?\s*\d+(?:\s*[-–&·]\s*(?:ch(?:apter)?|ep(?:isode)?|part)\.?\s*\d+)?)\b/i;

function extractVersionLabel(txt) {
  if (!txt) return '';
  const s = String(txt);
  const vm = s.match(VER_RE);
  if (vm) return 'v' + vm[1];
  const cm = s.match(CH_EP_RE);
  if (cm) return cm[1].replace(/\bchapter\b/gi, 'Ch.').replace(/\bepisode\b/gi, 'Ep.').replace(/\s+/g, ' ').trim();
  return '';
}

function unwrapRedirectUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) return '';
  // Steam linkfilter/?u=... or ?url=...
  const sfM = u.match(/steamcommunity\.com\/linkfilter\/?\?(?:[^#]*&)?(?:u|url)=([^&#]+)/i);
  if (sfM) {
    try { u = decodeURIComponent(sfM[1]); } catch (_) {}
  }
  // F95Zone masked external link: https://f95zone.to/masked/https%3A%2F%2F... or /masked/https://...
  const f95M = u.match(/f95zone\.to\/masked\/(.+)$/i);
  if (f95M) {
    let inner = f95M[1].trim();
    try { inner = decodeURIComponent(inner); } catch (_) {}
    if (/^https?:\/\//i.test(inner)) {
      u = inner;
    } else if (/^[a-z0-9.-]+\.[a-z]{2,}\//i.test(inner)) {
      u = 'https://' + inner;
    }
  }
  return u;
}

function classifyDevLink(url, fallbackLabel) {
  if (!url || typeof url !== 'string') return null;
  const u = unwrapRedirectUrl(url);
  if (!/^https?:\/\//i.test(u)) return null;
  const low = u.toLowerCase();
  const lblLow = String(fallbackLabel || '').toLowerCase();
  if (low.includes('discord.gg/') || low.includes('discord.com/invite/') || low.includes('discordapp.com/invite/') || low.includes('discord.me/') || low.includes('discord.com/servers/') || (lblLow.includes('discord') && (low.includes('discord') || low.includes('f95zone.to/masked/')))) return { label: 'Discord', url: u, type: 'discord' };
  if (low.includes('patreon.com/')) return { label: 'Patreon', url: u, type: 'patreon' };
  if (low.includes('subscribestar.')) return { label: 'SubscribeStar', url: u, type: 'patreon' };
  if (low.includes('boosty.to/')) return { label: 'Boosty', url: u, type: 'patreon' };
  if (low.includes('ko-fi.com/')) return { label: 'Ko-Fi', url: u, type: 'patreon' };
  if (low.includes('buymeacoffee.com/')) return { label: 'Buy Me a Coffee', url: u, type: 'patreon' };
  if (low.includes('itch.io')) return { label: 'Itch.io', url: u, type: 'store' };
  if (low.includes('store.steampowered.com/app/')) return { label: 'Steam Store', url: u, type: 'store' };
  if (low.includes('gog.com/')) return { label: 'GOG', url: u, type: 'store' };
  if (low.includes('epicgames.com/')) return { label: 'Epic Store', url: u, type: 'store' };
  if (low.includes('dlsite.com/')) return { label: 'DLsite', url: u, type: 'store' };
  if (low.includes('x.com/') || low.includes('twitter.com/')) return { label: 'X / Twitter', url: u, type: 'social' };
  if (low.includes('youtube.com/') || low.includes('youtu.be/')) return { label: 'YouTube', url: u, type: 'social' };
  if (low.includes('vndb.org/') || low.includes('f95zone.to/') || low.includes('metacritic.com/')) return null;
  return { label: fallbackLabel || 'Trang chủ Dev', url: u, type: 'web' };
}

function extractUrlsFromText(text) {
  if (!text) return [];
  const out = [];
  const raw = String(text);
  // Decode Steam linkfilter redirects (?u= or ?url=) so Discord/Patreon links hidden behind Steam linkfilter are captured
  const lfRe = /linkfilter\/\?(?:u|url)=([^"'&\s<>]+)/gi;
  let m;
  while ((m = lfRe.exec(raw)) !== null) {
    try {
      const dec = decodeURIComponent(m[1]);
      if (/^https?:\/\//i.test(dec)) out.push(dec);
    } catch (_) {}
  }
  const matches = raw.match(/https?:\/\/(?:discord\.gg|discord\.com\/invite|discordapp\.com\/invite|discord\.me|(?:www\.)?patreon\.com|subscribestar\.(?:adult|com)|[a-z0-9-]+\.itch\.io|ko-fi\.com|buymeacoffee\.com|(?:www\.)?(?:x|twitter)\.com)\/[^\s"'<>\)\]]+/gi);
  if (matches) out.push(...matches);
  return out;
}


function classifyVoteMod(name) {
  const low = String(name || '').toLowerCase();
  if (/multi[\s-]*mod|all[\s-]*in[\s-]*one|aio|urm|universal\s*mod|mega\s*mod/.test(low)) {
    return { category: 'Mod Tổng Hợp', recommended: true, priority: 10, desc: 'Gộp nhiều tiện ích (Walkthrough, chỉnh chỉ số, mở khóa Gallery, tua nhanh) trong một gói cài.' };
  }
  if (/uncensor|decensor|de-?censor|mosaic/.test(low)) {
    return { category: 'Gỡ Che', recommended: true, priority: 10, desc: 'Gỡ lớp che mờ/cắt xén để xem trọn vẹn hình ảnh gốc của game.' };
  }
  if (/visual\s*walkthrough|walkthrough|guide|hint/.test(low)) {
    return { category: 'Hướng Dẫn', recommended: true, priority: 9, desc: 'Hiển thị gợi ý lựa chọn ngay trong hội thoại giúp đi đúng nhánh, tránh bỏ lỡ cảnh ẩn.' };
  }
  if (/4k|high\s*fps|60\s*fps|upscale|hd\s*mod|realistic|remaster|graphic/.test(low)) {
    return { category: 'Đồ Họa / FPS', recommended: true, priority: 8, desc: 'Nâng cấp độ phân giải sắc nét hơn (4K/HD) và tăng độ mượt hoạt ảnh (60FPS).' };
  }
  if (/music|sound|audio|voice|ost|bgm/.test(low)) {
    return { category: 'Âm Thanh / Nhạc', recommended: true, priority: 8, desc: 'Khôi phục nhạc nền gốc hoặc bổ sung hiệu ứng âm thanh / lồng tiếng sống động.' };
  }
  if (/gallery|unlocker|unlock|replay|100%\s*save|save\s*game/.test(low)) {
    return { category: 'Mở Khóa Gallery', recommended: true, priority: 7, desc: 'Mở khóa toàn bộ ảnh CG và cảnh trong Gallery để xem lại ngay không cần cày lại.' };
  }
  if (/adjust|balance|cheat|sandbox|console|money|stat|qol/.test(low)) {
    return { category: 'Tinh Chỉnh / QoL', recommended: true, priority: 7, desc: 'Tinh chỉnh lối chơi, cân bằng chỉ số, tiền bạc hoặc rút gọn các đoạn cày cuốc lặp lại.' };
  }
  if (/compressed|lite|port|android/.test(low)) {
    return { category: 'Bản Nén / Port', recommended: false, priority: 5, desc: 'Phiên bản nén nhẹ dung lượng hoặc tối ưu cho máy cấu hình yếu / điện thoại.' };
  }
  return { category: 'Mod Mở Rộng', recommended: false, priority: 4, desc: 'Mod cộng đồng bổ sung nội dung, nhánh phụ hoặc tính năng mở rộng riêng cho game.' };
}

function extractF95VoteMods(postHtml) {
  const mods = [];
  const seen = new Set();
  const SKIP_RE = /^(fan\s*art|fan\s*sig|off\s*topic|banner|character\s*banner|character\s*intro|wallpaper|discord|patreon|subscribestar|itch\.io|steam|mega|mediafire|pixeldrain|gofile|datanodes|vikingfile|mixdrop|workupload|buzzheavier|uploadhaven|italian|turkish|russian|german|chinese|spanish|french|polish|portuguese|korean|japanese|vietnamese|multi\s*lang)|\btranslation\b/i;
  const MOD_KW_RE = /(mod|walkthrough|gallery|unlocker|unlock|cheat|4k|fps|music|voice|sound|uncensor|decensor|patch|save|pack|rebalance|overhaul|adjust|compressed)/i;

  const extrasM = String(postHtml || '').match(/Extras\s*:?([\s\S]{0,4500}?)(?:Translations\s*:|This unofficial|<\/div>\s*<div class="js-selectToQuoteEnd"|$)/i);
  const scopes = extrasM ? [extrasM[1], String(postHtml || '')] : [String(postHtml || '')];

  for (let si = 0; si < scopes.length; si++) {
    const scope = scopes[si];
    const linkRe = /<a[^>]+href="(https?:\/\/f95zone\.to\/threads\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = linkRe.exec(scope)) !== null) {
      const href = m[1].replace(/&amp;/g, '&').trim();
      const rawName = stripHtml(m[2]).replace(/\*+$/g, '').trim();
      if (!rawName || rawName.length < 3 || rawName.length > 80) continue;
      if (SKIP_RE.test(rawName)) continue;
      if (si === 1 && !MOD_KW_RE.test(rawName)) continue;
      const key = rawName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const info = classifyVoteMod(rawName);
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
  return mods.sort((a, b) => b.priority - a.priority).slice(0, 12);
}

function buildVoteEngineModTips(title, engine, genre, isNsfw) {
  if (!isNsfw) return [];
  const joined = `${title || ''} ${engine || ''} ${genre || ''}`.toLowerCase();
  if (/ren'?py/.test(joined)) {
    return [
      { name: "Universal Ren'Py Mod (URM)", category: 'Mod Tổng Hợp', recommended: true, desc: "Bật nhanh Walkthrough gợi ý lựa chọn, chỉnh chỉ số/tiền, tua nhanh và mở khóa Gallery cho game Ren'Py." },
      { name: "Ren'Py Save Editor", category: 'Chỉnh Save', recommended: false, desc: 'Chỉnh sửa file save trực tiếp trên trình duyệt mà không cần cài vào thư mục game.' }
    ];
  }
  if (/rpg\s*maker|rpgm/.test(joined)) {
    return [
      { name: 'MTool / RPG Maker Cheat Menu', category: 'Tinh Chỉnh / QoL', recommended: true, desc: 'Chỉnh vàng, cấp độ, bất tử, tăng tốc chạy và hỗ trợ dịch nhanh cho game RPG Maker MV/MZ.' },
      { name: 'Uncensor / Decensor Patch', category: 'Gỡ Che', recommended: true, desc: 'Kiểm tra bản vá gỡ che nếu bản gốc tiếng Nhật có lớp che mosaic.' }
    ];
  }
  if (/unity/.test(joined)) {
    return [
      { name: 'BepInEx + Uncensor / Camera Mod', category: 'Mod Nền Tảng', recommended: true, desc: 'Bộ khung mod chuẩn cho game Unity 18+, hỗ trợ cài thêm mod góc nhìn và gỡ che.' }
    ];
  }
  if (/ue4|ue5|unreal/.test(joined)) {
    return [
      { name: 'UE4SS / Universal Unreal Unlocker', category: 'Mod Nền Tảng', recommended: true, desc: 'Hỗ trợ Free Camera, tinh chỉnh đồ họa và nạp mod pak cho game Unreal Engine.' }
    ];
  }
  return [
    { name: 'Uncensor Patch & Walkthrough', category: 'Đề Xuất 18+', recommended: true, desc: 'Nên kiểm tra bản vá R18/Gỡ che và bảng hướng dẫn chọn nhánh (Walkthrough) trước khi chơi.' }
  ];
}

function extractStorageSize(text) {
  if (!text) return '';
  const clean = stripHtml(text).replace(/\s+/g, ' ');
  const patterns = [
    /(?:storage|hard\s*drive|disk\s*space|hdd|ssd|dung\s*lượng|file\s*size|size)\s*[:\-]?\s*([0-9]+(?:[.,][0-9]+)?\s*(?:TB|GB|MB))/i,
    /([0-9]+(?:[.,][0-9]+)?\s*(?:TB|GB|MB))\s*(?:available\s*space|free\s*space|hard\s*drive|disk\s*space|storage)/i,
    /(?:win(?:dows)?|pc|win\/linux|compressed|uncompressed|download)\s*[:\-–]?\s*\(?([0-9]+(?:[.,][0-9]+)?\s*(?:TB|GB|MB))\)?(?!\s*(?:ram|vram|memory))/i,
    /[\(\[]\s*([0-9]+(?:[.,][0-9]+)?\s*(?:GB|MB))\s*[\)\]](?!\s*(?:ram|vram|memory))/i
  ];
  for (const re of patterns) {
    const m = clean.match(re);
    if (m && m[1]) return m[1].replace(',', '.').replace(/\s+/g, ' ').toUpperCase();
  }
  return '';
}

function formatBytesSize(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n >= 1024 * 1024 * 1024) return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (n >= 1024 * 1024) return `${Math.round(n / (1024 * 1024))} MB`;
  return '';
}

function fmtDateVi(val) {
  if (!val) return '';
  if (typeof val === 'number' && val > 0) {
    const dt = new Date(val * 1000);
    return `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}/${dt.getUTCFullYear()}`;
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

const LANG_VI = {
  'english': 'Anh', 'en': 'Anh',
  'japanese': 'Nhật', 'ja': 'Nhật',
  'simplified chinese': 'Trung (Giản)', 'zh-hans': 'Trung (Giản)',
  'traditional chinese': 'Trung (Phồn)', 'zh-hant': 'Trung (Phồn)', 'zh': 'Trung',
  'korean': 'Hàn', 'ko': 'Hàn',
  'vietnamese': 'Việt', 'vi': 'Việt',
  'french': 'Pháp', 'fr': 'Pháp',
  'german': 'Đức', 'de': 'Đức',
  'spanish - spain': 'Tây Ban Nha', 'spanish - latin america': 'Tây Ban Nha', 'es': 'Tây Ban Nha',
  'russian': 'Nga', 'ru': 'Nga',
  'italian': 'Ý', 'it': 'Ý',
  'portuguese - brazil': 'Bồ Đào Nha', 'portuguese - portugal': 'Bồ Đào Nha', 'pt-br': 'Bồ Đào Nha', 'pt': 'Bồ Đào Nha',
  'thai': 'Thái', 'th': 'Thái',
  'indonesian': 'Indonesia', 'id': 'Indonesia',
  'spanish': 'Tây Ban Nha', 'chinese': 'Trung', 'portuguese': 'Bồ Đào Nha'
};

function parseSteamLanguages(rawHtml) {
  if (!rawHtml) return '';
  const clean = stripHtml(rawHtml).replace(/languages with full audio support/gi, '').replace(/\*/g, '');
  const parts = clean.split(',').map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const mapped = LANG_VI[p.toLowerCase()];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  if (!out.length) return '';
  const shown = out.slice(0, 5).join(' · ');
  return parts.length > 5 ? `${shown} (+${parts.length - 5})` : shown;
}

function parseVndbLanguages(arr) {
  if (!Array.isArray(arr) || !arr.length) return '';
  const out = [];
  for (const code of arr) {
    const mapped = LANG_VI[String(code || '').toLowerCase()];
    if (mapped && !out.includes(mapped)) out.push(mapped);
  }
  return out.slice(0, 5).join(' · ');
}

const GENRE_VI = {
  'action': 'Hành Động',
  'adventure': 'Phiêu Lưu',
  'rpg': 'Nhập Vai (RPG)',
  'action rpg': 'Nhập Vai Hành Động',
  'action-adventure': 'Hành Động Phiêu Lưu',
  'jrpg': 'JRPG',
  'crpg': 'CRPG',
  'strategy': 'Chiến Thuật',
  'tactical': 'Chiến Thuật',
  'tactical rpg': 'Nhập Vai Chiến Thuật',
  'strategy rpg': 'Nhập Vai Chiến Thuật',
  'turn-based': 'Theo Lượt',
  'turn-based combat': 'Theo Lượt',
  'turn-based strategy': 'Chiến Thuật Theo Lượt',
  'turn-based tactics': 'Chiến Thuật Theo Lượt',
  'rts': 'Chiến Thuật Thời Gian Thực',
  'grand strategy': 'Đại Chiến Lược',
  '4x': 'Chiến Thuật 4X',
  'simulation': 'Mô Phỏng',
  'life sim': 'Mô Phỏng Cuộc Sống',
  'farming sim': 'Nông Trại',
  'management': 'Quản Lý',
  'city builder': 'Xây Dựng Thành Phố',
  'colony sim': 'Xây Dựng Thuộc Địa',
  'base building': 'Xây Dựng',
  'building': 'Xây Dựng',
  'crafting': 'Chế Tạo',
  'sandbox': 'Sandbox',
  'open world': 'Thế Giới Mở',
  'open-world action': 'Thế Giới Mở',
  'open world survival craft': 'Sinh Tồn Thế Giới Mở',
  'horror': 'Kinh Dị',
  'survival horror': 'Kinh Dị Sinh Tồn',
  'psychological horror': 'Kinh Dị Tâm Lý',
  'psychological': 'Tâm Lý',
  'thriller': 'Giật Gân',
  'psychological': 'Tâm Lý',
  'suspense': 'Giật Gân',
  'thriller': 'Giật Gân',
  'survival': 'Sinh Tồn',
  'puzzle': 'Giải Đố',
  'puzzle-platformer': 'Giải Đố Đi Cảnh',
  'platformer': 'Đi Cảnh',
  '2d platformer': 'Đi Cảnh 2D',
  '3d platformer': 'Đi Cảnh 3D',
  'precision platformer': 'Đi Cảnh Kỹ Năng',
  'metroidvania': 'Metroidvania',
  'roguelike': 'Roguelike',
  'roguelite': 'Roguelike',
  'action roguelike': 'Hành Động Roguelike',
  'souls-like': 'Soulslike',
  'soulslike': 'Soulslike',
  'hack and slash': 'Chặt Chém',
  'character action game': 'Chặt Chém',
  'beat \'em up': 'Đấm Đá',
  'fighting': 'Đối Kháng',
  '2d fighter': 'Đối Kháng 2D',
  '3d fighter': 'Đối Kháng 3D',
  'shooter': 'Bắn Súng',
  'fps': 'Bắn Súng',
  'third-person shooter': 'Bắn Súng',
  'tactical shooter': 'Bắn Súng',
  'boomer shooter': 'Bắn Súng Cổ Điển',
  'bullet hell': 'Đạn Mưa',
  'shoot \'em up': 'Bắn Máy Bay',
  'stealth': 'Lén Lút',
  'parkour': 'Parkour',
  'crime': 'Tội Phạm',
  'visual novel': 'Visual Novel',
  'kinetic novel': 'Truyện Tuyến Tính',
  'interactive fiction': 'Lựa Chọn Cốt Truyện',
  'fmv': 'FMV / Điện Ảnh',
  'full motion video': 'FMV / Điện Ảnh',
  'interactive movie': 'FMV / Điện Ảnh',
  'live action': 'FMV / Điện Ảnh',
  'choose your own adventure': 'Lựa Chọn Cốt Truyện',
  'choices matter': 'Lựa Chọn Cốt Truyện',
  'multiple endings': 'Nhiều Kết Thúc',
  'story rich': 'Cốt Truyện Sâu',
  'narrative': 'Cốt Truyện Sâu',
  'dating sim': 'Hẹn Hò',
  'romance': 'Lãng Mạn',
  'otome': 'Otome',
  'harem': 'Harem',
  'slice of life': 'Đời Thường',
  'daily life': 'Đời Thường',
  'school': 'Học Đường',
  'high school': 'Học Đường',
  'college': 'Đại Học',
  'university': 'Đại Học',
  'mystery': 'Trinh Thám',
  'detective': 'Trinh Thám',
  'investigation': 'Điều Tra',
  'conspiracy': 'Âm Mưu',
  'drama': 'Chính Kịch',
  'life and death drama': 'Chính Kịch',
  'tragedy': 'Bi Kịch',
  'emotional': 'Cảm Động',
  'comedy': 'Hài Hước',
  'funny': 'Hài Hước',
  'parody': 'Hài Châm Biếm',
  'anime': 'Anime',
  'sci-fi': 'Khoa Học Viễn Tưởng',
  'science fiction': 'Khoa Học Viễn Tưởng',
  'cyberpunk': 'Cyberpunk',
  'steampunk': 'Steampunk',
  'space': 'Không Gian',
  'mecha': 'Mecha',
  'virtual reality': 'Thực Tế Ảo',
  'time travel': 'Du Hành Thời Gian',
  'fantasy': 'Giả Tưởng',
  'dark fantasy': 'Giả Tưởng',
  'urban fantasy': 'Giả Tưởng',
  'magic': 'Phép Thuật',
  'supernatural': 'Siêu Nhiên',
  'superpowers': 'Siêu Năng Lực',
  'isekai': 'Xuyên Không',
  'another world': 'Xuyên Không',
  'mythology': 'Thần Thoại',
  'medieval': 'Trung Cổ',
  'historical': 'Lịch Sử',
  'war': 'Chiến Tranh',
  'military': 'Quân Sự',
  'world war ii': 'Thế Chiến II',
  'post-apocalyptic': 'Hậu Tận Thế',
  'dystopian': 'Phản Địa Đàng',
  'zombies': 'Zombie',
  'vampire': 'Ma Cà Rồng',
  'pirates': 'Hải Tặc',
  'ninja': 'Ninja',
  'samurai': 'Samurai',
  'martial arts': 'Kiếm Hiệp',
  'wuxia': 'Kiếm Hiệp',
  'lovecraftian': 'Kinh Dị Vũ Trụ',
  'noir': 'Noir',
  'western': 'Viễn Tây',
  'sports': 'Thể Thao',
  'racing': 'Đua Xe',
  'driving': 'Lái Xe',
  'card game': 'Thẻ Bài',
  'card battler': 'Thẻ Bài',
  'deckbuilding': 'Thẻ Bài',
  'board game': 'Board Game',
  'tower defense': 'Thủ Thành',
  'rhythm': 'Âm Nhạc',
  'music': 'Âm Nhạc',
  'dungeon crawler': 'Khám Phá Hầm Ngục',
  'point & click': 'Trỏ & Nhấn',
  'hidden object': 'Tìm Đồ Vật',
  'walking simulator': 'Khám Phá Cốt Truyện',
  'indie': 'Indie',
  'casual': 'Giải Trí',
  'cozy': 'Đời Thường',
  'relaxing': 'Đời Thường',
  'pixel graphics': 'Pixel Art',
  'isometric': 'Góc Nhìn Isometric',
  'top-down': 'Góc Nhìn Từ Trên',
  'co-op': 'Co-op',
  'online co-op': 'Co-op',
  'local co-op': 'Co-op Nội Bộ',
  'multiplayer': 'Chơi Mạng',
  'massively multiplayer': 'MMO',
  'free to play': 'Miễn Phí'
};

const SKIP_GENERIC_TAGS = new Set([
  'singleplayer', 'single-player', 'great soundtrack', 'atmospheric', 'controller',
  'full controller support', 'steam achievements', 'difficult', '3d', '2d',
  'first-person', 'third person', 'female protagonist', 'male protagonist',
  'character customization', 'gore', 'violent', 'blood', 'mature', 'nudity',
  'exploration', 'combat', 'classic', 'remake', 'remaster', 'masterpiece',
  'short', 'cute', 'colorful', 'dark', 'stylized', 'realistic', 'replay value',
  'moddable', 'early access', 'free to play', 'sexual content', 'hentai',
  'nsfw', 'adult only', 'eroge'
]);

const EDITION_SUFFIX_RE = /(definitive|remaster|remake|complete|goty|gameoftheyear|hd|director|anniversary|collection|edition|enhanced|ultimate|gold|royal|reload|reboot|deluxe|special)/i;
const JUNK_STEAM_RE = /\b(soundtrack|ost|demo|playtest|prologue|artbook|art book|dlc|season pass|expansion|beta|benchmark|dedicated server|sdk|tool)\b/i;


const F95_TAG_MAP = {
  '3dcg': '3DCG',
  '2dcg': '2DCG',
  'visual novel': 'Visual Novel',
  'vn': 'Visual Novel',
  'kinetic novel': 'Kinetic Novel',
  'sandbox': 'Sandbox',
  'dating sim': 'Dating Sim',
  'romance': 'Romance',
  'rpg': 'RPG',
  'jrpg': 'RPG',
  'action rpg': 'RPG',
  'adventure': 'Adventure',
  'simulation': 'Simulation',
  'harem': 'Harem',
  'slice of life': 'Slice of Life',
  'daily life': 'Slice of Life',
  'school': 'School',
  'school setting': 'School',
  'high school': 'School',
  'college': 'School',
  'university': 'School',
  'fantasy': 'Fantasy',
  'dark fantasy': 'Fantasy',
  'urban fantasy': 'Fantasy',
  'sci-fi': 'Sci-Fi',
  'science fiction': 'Sci-Fi',
  'cyberpunk': 'Sci-Fi',
  'superpowers': 'Superpowers',
  'supernatural': 'Superpowers',
  'magic': 'Fantasy',
  'comedy': 'Comedy',
  'funny': 'Comedy',
  'humor': 'Comedy',
  'drama': 'Drama',
  'mystery': 'Mystery',
  'detective': 'Mystery',
  'horror': 'Horror',
  'psychological horror': 'Horror',
  'parody': 'Parody',
  'action': 'Action',
  'strategy': 'Strategy',
  'tactical': 'Strategy',
  'management': 'Management',
  'point & click': 'Point & Click',
  'point and click': 'Point & Click',
  'trainer': 'Trainer',
  'animated': 'Animated',
  'animation': 'Animated',
  'voiced': 'Voiced',
  'voice acting': 'Voiced',
  'male protagonist': 'Male Protagonist',
  'female protagonist': 'Female Protagonist',
  'multiple endings': 'Multiple Endings',
  'choice-driven': 'Choice-Driven',
  'choices matter': 'Choice-Driven',
  'branching plot': 'Choice-Driven',
  'interactive fiction': 'Choice-Driven',
  'milf': 'MILF',
  'corruption': 'Corruption',
  'ntr': 'NTR / Netorare',
  'netorare': 'NTR / Netorare',
  'netori': 'Netori',
  'monster girl': 'Monster Girl',
  'furry': 'Furry',
  'bdsm': 'BDSM',
  'completed': 'Completed',
  'complete': 'Completed',
  'linear': 'Linear',
  'turn based combat': 'Turn-Based Combat',
  'turn-based combat': 'Turn-Based Combat',
  'turn-based': 'Turn-Based Combat',
  'puzzle': 'Puzzle',
  'side-scroller': 'Side-Scroller',
  'sidescroller': 'Side-Scroller',
  'platformer': 'Side-Scroller',
  'incest': 'Incest',
  'cheating': 'Cheating',
  'blackmail': 'Blackmail',
  'mind control': 'Mind Control',
  'hypnosis': 'Mind Control',
  'femdom': 'Femdom',
  'futa/trans': 'Futa / Trans',
  'futa': 'Futa / Trans',
  'futanari': 'Futa / Trans',
  'shemale': 'Futa / Trans'
};

function buildF95Genres(f95Tags, vnTags, maxCount = 30) {
  const out = [];
  const extras = [];
  const SKIP_F95_NOISE = new Set([
    'unity', "ren'py", 'renpy', 'rpgm', 'rpg maker', 'unreal engine', 'ue4', 'ue5',
    'html', 'html5', 'flash', 'qsp', 'godot', 'wolf rpg', 'others', 'other', 'adrift', 'java', 'rags', 'tads', 'webgl',
    'abandoned', 'onhold', 'on hold', 'completed', 'siterip', 'collection', 'mod', 'mods'
  ]);
  const push = (val) => {
    if (!val) return;
    const clean = String(val).trim();
    if (!clean || out.some((x) => x.toLowerCase() === clean.toLowerCase())) return;
    out.push(clean);
  };
  const all = [
    ...(Array.isArray(f95Tags) ? f95Tags : []),
    ...(Array.isArray(vnTags) ? vnTags : [])
  ];
  for (const raw of all) {
    const cleanRaw = String(raw || '').trim();
    const k = cleanRaw.toLowerCase();
    if (!k || /^\d+$/.test(k) || SKIP_F95_NOISE.has(k)) continue;
    const mapped = F95_TAG_MAP[k]
      || (k === 'final' ? 'Completed' : null)
      || (k === '2d game' ? '2D Game' : k === '2d' ? '2DCG' : null)
      || (k === '3d game' ? '3D Game' : k === '3d' ? '3DCG' : null)
      || (k === 'male mc' ? 'Male Protagonist' : null)
      || (k === 'female mc' ? 'Female Protagonist' : null)
      || (k === 'turn-based' || k === 'turn based' ? 'Turn-Based Combat' : null);
    if (mapped) {
      push(mapped);
      if (out.length >= maxCount) break;
    } else if (cleanRaw.length >= 2 && cleanRaw.length <= 28 && !extras.some((x) => x.toLowerCase() === k)) {
      const titled = cleanRaw.replace(/\b\w/g, (c) => c.toUpperCase());
      extras.push(titled);
    }
  }
  for (const ex of extras) {
    if (out.length >= maxCount) break;
    push(ex);
  }
  if (!out.length) push('Visual Novel');
  if (!out.includes('18+')) out.push('18+');
  return out.join(' · ');
}

function buildMultiGenres(steamGenres, spyTags, extraTags, isNsfw, maxCount = 9) {
  const out = [];
  const push = (val) => {
    if (!val) return;
    const clean = String(val).trim();
    if (!clean || out.includes(clean)) return;
    out.push(clean);
  };

  if (Array.isArray(steamGenres)) {
    for (const raw of steamGenres) {
      const k = String(raw || '').trim().toLowerCase();
      if (k === 'free to play' || k === 'early access') continue;
      const mapped = GENRE_VI[k] || String(raw || '').trim();
      push(mapped);
      if (out.length >= 4) break;
    }
  }

  if (spyTags && typeof spyTags === 'object') {
    const sorted = Object.entries(spyTags)
      .sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0))
      .map(([k]) => k);
    for (const raw of sorted) {
      const k = String(raw || '').trim().toLowerCase();
      if (SKIP_GENERIC_TAGS.has(k)) continue;
      const mapped = GENRE_VI[k];
      if (mapped && mapped !== '18+') {
        push(mapped);
        if (out.length >= maxCount) break;
      }
    }
  }

  if (Array.isArray(extraTags)) {
    for (const raw of extraTags) {
      const k = String(raw || '').trim().toLowerCase();
      if (SKIP_GENERIC_TAGS.has(k)) continue;
      const mapped = GENRE_VI[k];
      if (mapped && mapped !== '18+') {
        push(mapped);
        if (out.length >= maxCount) break;
      }
    }
  }

  if (isNsfw && !out.includes('18+')) {
    if (out.length >= maxCount) out[maxCount - 1] = '18+';
    else out.push('18+');
  }

  return out.join(' · ');
}

function getReleaseYear(data) {
  const rel = String((data && data.release_date && data.release_date.date) || '');
  const yr = (rel.match(/\b(19\d{2}|20\d{2})\b/) || [])[1];
  return yr ? Number(yr) : 0;
}

function normalizeEngineName(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (/unreal\s*engine\s*5|\bue\s*5\b/i.test(s)) return 'UE5';
  if (/unreal\s*engine\s*4|\bue\s*4\b/i.test(s)) return 'UE4';
  if (/unreal\s*engine\s*3|\bue\s*3\b/i.test(s)) return 'UE3';
  if (/unreal\s*engine|unreal®|\bue\b/i.test(s)) return 'Unreal Engine';
  if (/\bunity\b/i.test(s)) return 'Unity';
  if (/\bgodot\b/i.test(s)) return 'Godot';
  if (/gamemaker|game\s*maker/i.test(s)) return 'GameMaker';
  if (/re\s*engine|reach for the moon/i.test(s)) return 'RE Engine';
  if (/mt\s*framework/i.test(s)) return 'MT Framework';
  if (/dragon\s*engine/i.test(s)) return 'Dragon Engine';
  if (/frostbite/i.test(s)) return 'Frostbite';
  if (/creation\s*engine|gamebryo/i.test(s)) return 'Creation Engine';
  if (/redengine/i.test(s)) return 'REDengine';
  if (/ubisoft\s*anvil|\banvil\b|anvilnext|scimitar/i.test(s)) return 'Anvil';
  if (/snowdrop/i.test(s)) return 'Snowdrop';
  if (/\brage\b|rockstar advanced/i.test(s)) return 'RAGE';
  if (/decima/i.test(s)) return 'Decima';
  if (/source\s*2|\bsource\b/i.test(s)) return 'Source / Source 2';
  if (/cryengine/i.test(s)) return 'CryEngine';
  if (/id\s*tech/i.test(s)) return 'id Tech';
  if (/katana\s*engine/i.test(s)) return 'Katana Engine';
  if (/falcom|phyreengine.*falcom/i.test(low)) return 'Falcom Engine';
  if (/phyreengine|phyre\s*engine/i.test(s)) return 'PhyreEngine';
  if (/luminous/i.test(s)) return 'Luminous';
  if (/ren'?py/i.test(s)) return "Ren'Py";
  if (/rpg\s*maker|rpgmaker/i.test(s)) return 'RPG Maker';
  if (/wolf\s*rpg/i.test(s)) return 'Wolf RPG';
  if (/kirikiri|krkr/i.test(s)) return 'KiriKiri';
  if (/tyrano/i.test(s)) return 'Tyrano';
  if (/html5|nw\.js|electron|twine|sugarcube/i.test(s)) return 'HTML5 / JS';
  return '';
}

async function fetchEngineFromPCGamingWiki(appId, title, headers) {
  const tryCargo = async (whereClause) => {
    try {
      const qs = new URLSearchParams({
        action: 'cargoquery',
        tables: 'Infobox_game',
        fields: 'Infobox_game._pageName=Page,Infobox_game.Engines=Engines',
        where: whereClause,
        limit: '3',
        format: 'json'
      });
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 4500) : null;
      const res = await fetch(`https://www.pcgamingwiki.com/w/api.php?${qs.toString()}`, {
        headers: { ...headers, 'Accept': 'application/json' },
        ...(ctrl ? { signal: ctrl.signal } : {})
      }).catch(() => null);
      if (timer) clearTimeout(timer);
      if (!res || !res.ok) return '';
      const d = await res.json().catch(() => null);
      const rows = (d && Array.isArray(d.cargoquery)) ? d.cargoquery : [];
      for (const r of rows) {
        const rawEng = r && r.title && r.title.Engines ? String(r.title.Engines) : '';
        if (!rawEng) continue;
        // PCGamingWiki may return "Engine:Unreal Engine 4" or comma-separated engines
        const cleaned = rawEng.replace(/Engine:/gi, '').trim();
        const parts = cleaned.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
        for (const p of parts) {
          const mapped = normalizeEngineName(p);
          if (mapped) return mapped;
        }
        const whole = normalizeEngineName(cleaned);
        if (whole) return whole;
      }
    } catch (_) {}
    return '';
  };

  if (appId && /^\d+$/.test(String(appId))) {
    const byId = await tryCargo(`Infobox_game.Steam_AppID HOLDS '${String(appId)}'`);
    if (byId) return byId;
  }
  const cleanTitle = String(title || '').replace(/'/g, "''").trim();
  if (cleanTitle && cleanTitle.length >= 2) {
    const byTitle = await tryCargo(`Infobox_game._pageName='${cleanTitle}'`);
    if (byTitle) return byTitle;
  }
  return '';
}

function mapSteamReviewDescVi(desc, pct, tot) {
  const d = String(desc || '').toLowerCase();
  if (d.includes('overwhelmingly positive')) return 'Cực kỳ tích cực';
  if (d.includes('very positive')) return 'Rất tích cực';
  if (d.includes('mostly positive')) return 'Khá tích cực';
  if (d === 'positive') return 'Tích cực';
  if (d.includes('mixed')) return 'Trái chiều';
  if (d.includes('mostly negative')) return 'Khá tiêu cực';
  if (d.includes('very negative')) return 'Rất tiêu cực';
  if (d.includes('overwhelmingly negative')) return 'Cực kỳ tiêu cực';
  if (d === 'negative') return 'Tiêu cực';
  if (pct >= 95 && tot >= 500) return 'Cực kỳ tích cực';
  if (pct >= 80 && tot >= 50) return 'Rất tích cực';
  if (pct >= 70) return 'Khá tích cực';
  if (pct >= 40) return 'Trái chiều';
  return 'Tiêu cực';
}

function detectEngineFromSteam(data, spyTags, cmdApp, title) {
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
  const titleLow = String(title || '').toLowerCase();
  const tagKeys = spyTags && typeof spyTags === 'object' ? Object.keys(spyTags).map((x) => x.toLowerCase()) : [];

  // Verified studio/title engine overrides where Steam store text lacks engine version
  if (/persona\s*3\s*reload|shin\s*megami\s*tensei\s*v|octopath\s*traveler|wandering\s*sword|final\s*fantasy\s*vii\s*(remake|rebirth)|lies\s*of\s*p|stellar\s*blade|hogwarts\s*legacy|hi-fi\s*rush|stray\b|tales\s*of\s*arise/i.test(titleLow)) return 'UE4';
  if (/black\s*myth:?\s*wukong|silent\s*hill\s*2|s\.t\.a\.l\.k\.e\.r\.?\s*2|clair\s*obscur|expedition\s*33|final\s*fantasy\s*resonance|dinghai|senua'?s\s*saga|hellblade\s*ii|metal\s*gear\s*solid\s*δ|delta.*snake\s*eater|tekken\s*8|lords\s*of\s*the\s*fallen|remnant\s*ii/i.test(titleLow)) return 'UE5';
  if (/persona\s*5\s*royal|metaphor:?\s*refantazio/i.test(titleLow)) return 'Khác';

  if (tagKeys.includes('rpgmaker') || /rpg\s*maker/i.test(blob)) return 'RPG Maker';
  if (/wolf\s*rpg/i.test(blob)) return 'Wolf RPG';
  if (/ren'?py/i.test(blob)) return "Ren'Py";
  if (/kirikiri/i.test(blob)) return 'KiriKiri';
  if (/tyrano/i.test(blob)) return 'Tyrano';
  if (/\bgodot\b/i.test(blob)) return 'Godot';
  if (/gamemaker|game\s*maker\s*studio/i.test(blob)) return 'GameMaker';

  if (/re\s*engine/i.test(blob) || (low.includes('capcom') && /resident evil (2|3|4|7|village|9)|monster hunter (rise|wilds)|devil may cry 5|dragon'?s dogma 2|kunitsu-gami|street fighter 6|pragmata|onimusha/i.test(low))) return 'RE Engine';
  if (/mt\s*framework/i.test(blob) || (low.includes('capcom') && /monster hunter:?\s*world|dragon'?s dogma:?\s*dark arisen|devil may cry 4|resident evil (5|6|0|revelations)/i.test(low))) return 'MT Framework';
  if (/dragon\s*engine/i.test(blob) || (low.includes('ryu ga gotoku') && /yakuza (kiwami 2|6)|like a dragon|judgment|lost judgment/i.test(low))) return 'Dragon Engine';
  if (/frostbite/i.test(blob) || (low.includes('electronic arts') && /battlefield|need for speed|dead space|dragon age|star wars battlefront|fifa|ea sports fc|mass effect:?\s*andromeda/i.test(low))) return 'Frostbite';
  if (/creation\s*engine/i.test(blob) || (low.includes('bethesda game studios') && /skyrim|fallout (4|76)|starfield|oblivion/i.test(low))) return 'Creation Engine';
  if (/redengine/i.test(blob) || (low.includes('cd projekt') && /witcher (2|3)|cyberpunk 2077/i.test(low))) return 'REDengine';
  if (/\banvil\b|ubisoft anvil/i.test(blob) || (low.includes('ubisoft') && /assassin'?s creed|prince of persia|for honor|immortals fenyx|rainbow six/i.test(low))) return 'Anvil';
  if (/snowdrop/i.test(blob) || (low.includes('ubisoft') && /the division|avatar:?\s*frontiers|star wars outlaws/i.test(low))) return 'Snowdrop';
  if (/\brage\b.*rockstar|rockstar advanced game engine/i.test(blob) || (low.includes('rockstar') && /grand theft auto (iv|v|vi|4|5|6)|red dead redemption|max payne 3/i.test(low))) return 'RAGE';
  if (/decima/i.test(blob) || /death stranding|horizon zero dawn|horizon forbidden west/i.test(low)) return 'Decima';
  if (/source\s*2|\bsource\b\s*engine/i.test(blob) || (low.includes('valve') && /half-life|portal|counter-strike|dota 2|left 4 dead|team fortress|deadlock/i.test(low))) return 'Source / Source 2';
  if (/cryengine/i.test(blob) || /crysis|kingdom come:?\s*deliverance|hunt:?\s*showdown/i.test(low)) return 'CryEngine';
  if (/id\s*tech/i.test(blob) || (low.includes('id software') || /doom (eternal|the dark ages)|wolfenstein ii|indiana jones and the great circle/i.test(low))) return 'id Tech';
  if (/katana\s*engine/i.test(blob) || (low.includes('koei tecmo') && /wo long|rise of the ronin|wild hearts|dynasty warriors:?\s*origins|fate\/samurai remnant/i.test(low))) return 'Katana Engine';
  if (low.includes('nihon falcom') || /the legend of heroes|trails (in|of|through)|ys (viii|ix|x)/i.test(low)) return 'Falcom Engine';
  if (/phyreengine|phyre\s*engine/i.test(blob)) return 'PhyreEngine';
  if (/luminous\s*engine/i.test(blob) || /final fantasy xv|forspoken/i.test(low)) return 'Luminous';

  if (/unreal\s*engine\s*5|\bue\s*5\b/i.test(blob)) return 'UE5';
  if (/unreal\s*engine\s*4|\bue\s*4\b/i.test(blob)) return 'UE4';
  if (/unreal\s*engine\s*3|\bue\s*3\b/i.test(blob)) return 'UE3';
  if (/\bunity\b|made with unity|unity technologies/i.test(blob)) return 'Unity';

  if (cmdApp && typeof cmdApp === 'object') {
    const cmdBlob = JSON.stringify({
      config: cmdApp.config || {},
      ufs: cmdApp.ufs || {},
      extended: cmdApp.extended || {}
    });
    if (/rpgsave|rmmzsave|www[\\/]+save|nw\.exe/i.test(cmdBlob)) return 'RPG Maker';
    if (/renpy|game[\\/]+saves/i.test(cmdBlob)) return "Ren'Py";
    if (/godot[\\/]+app_userdata/i.test(cmdBlob)) return 'Godot';
    if (/UE4Prereq/i.test(cmdBlob)) return 'UE4';
    if (/UE5Prereq|UnrealEngine5/i.test(cmdBlob)) return 'UE5';
    if (/Binaries[\\/]+Win64|Saved[\\/]+SaveGames|UEPrereq|UnrealEngine/i.test(cmdBlob)) return 'Unreal Engine';
    if (/WinAppDataLocalLow/i.test(cmdBlob)) return 'Unity';
  }

  if (/unreal\s*engine|unreal®/i.test(blob)) return 'Unreal Engine';

  return '';
}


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

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const skipCache = url.searchParams.get('refresh') === '1';
  const cache = (typeof caches !== 'undefined' && caches.default) ? caches.default : null;
  const cacheUrl = new URL(url.toString());
  cacheUrl.searchParams.set('_cv', '7');
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' });
  if (cache && !skipCache) {
    const cached = await cache.match(cacheKey).catch(() => null);
    if (cached) return cached;
  }
  const sendCachedJson = (payload) => {
    const shotCount = (payload && Array.isArray(payload.screenshots)) ? payload.screenshots.length : 0;
    const resp = Response.json(payload, {
      headers: { 'Cache-Control': shotCount >= 3 ? 'public, max-age=120, s-maxage=21600' : 'no-store' }
    });
    if (cache && shotCount >= 3) {
      const pPut = cache.put(cacheKey, resp.clone()).catch(() => {});
      if (typeof waitUntil === 'function') waitUntil(pPut);
    }
    return resp;
  };
  let appId = (url.searchParams.get('appId') || '').trim();
  const title = (url.searchParams.get('title') || '').trim();
  const engine = (url.searchParams.get('engine') || '').trim().toLowerCase();
  const source = (url.searchParams.get('source') || '').trim().toLowerCase();
  const reqStoreUrl = (url.searchParams.get('storeUrl') || '').trim();
  const reqCode = (url.searchParams.get('code') || '').trim().toUpperCase();
  const dlsiteCode = (
    (reqCode.match(/^(?:RJ|BJ|VJ)\d{5,8}$/i) || [])[0]
    || (reqStoreUrl.match(/\b((?:RJ|BJ|VJ)\d{5,8})\b/i) || [])[1]
    || (title.match(/\b((?:RJ|BJ|VJ)\d{5,8})\b/i) || [])[1]
    || ''
  ).toUpperCase();

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    'Accept': 'application/json'
  };

  let screenshots = [];
  let meta = 0;
  let genre = '';
  let detectedEngine = '';
  let f95Status = '';
  let isNsfw = false;
  let steamReview = '';
  let steamPct = 0;
  let communityRating = 0;
  let summary = '';
  let fullSummary = '';
  let developer = '';
  let releaseDate = '';
  let languages = '';
  let price = '';
  let platforms = '';
  let storeUrl = '';
  let gameVersion = '';
  let storageSize = '';
  let playtime = '';
  let playtimeSource = '';
  let trailerUrl = '';
  let coverUrl = '';
  const dataSources = [];
  const devLinks = [];
  let mods = [];
  const seenDevKey = new Set();
  const addDevLink = (url, fallbackLabel) => {
    const obj = classifyDevLink(url, fallbackLabel);
    if (!obj) return;
    const key = obj.label + '|' + obj.url.replace(/\/+$/, '').toLowerCase();
    const labelKey = obj.type === 'web' ? key : obj.label;
    if (seenDevKey.has(key) || seenDevKey.has(labelKey)) return;
    seenDevKey.add(key);
    seenDevKey.add(labelKey);
    devLinks.push(obj);
  };
  const addSrc = (s) => { if (s && !dataSources.includes(s)) dataSources.push(s); };

  const preferVndb = engine.includes('ren') || engine.includes('kirikiri') || source.includes('f95') || source.includes('vndb') || source.includes('itch');
  const f95RawTags = [];
  const collectedVnTags = [];

  const fetchFromVndb = async (genresOnly = false) => {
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
          fields: genresOnly
            ? 'id,title,released,devstatus,length,length_minutes,description,languages,extlinks.url,extlinks.label,developers.name,developers.extlinks.url,developers.extlinks.label,image.sexual,tags.name,tags.rating,tags.category'
            : 'id,title,rating,votecount,released,devstatus,length,length_minutes,description,languages,extlinks.url,extlinks.label,developers.name,developers.extlinks.url,developers.extlinks.label,image.url,image.sexual,screenshots.thumbnail,screenshots.url,screenshots.sexual,tags.name,tags.rating,tags.category',
          results: 5
        })
      });
      if (!vr.ok) return;
      const vd = await vr.json();
      const rows = (vd && Array.isArray(vd.results)) ? vd.results : [];
      if (!rows.length) return;
      const tKey = normKey(title);
      const best = rows.find((x) => normKey(x.title) === tKey) || rows[0];
      addSrc('VNDB');
      if (!genresOnly) {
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
            pushImg(sc.thumbnail || sc.url);
            if (Number(sc.sexual) >= 0.5) isNsfw = true;
            if (screenshots.length >= 15) break;
          }
        }
      }
      if (source.includes('f95')) isNsfw = true;
      if (!summary && best.description) summary = truncate(stripBbcode(best.description), 230);
      if (!fullSummary && best.description) fullSummary = truncate(stripBbcode(best.description), 900);
      if (!developer && Array.isArray(best.developers) && best.developers.length) {
        developer = best.developers.map((d) => d.name).filter(Boolean).slice(0, 2).join(', ');
      }
      if (!releaseDate && best.released) releaseDate = String(best.released);
      if (!playtime) {
        const lm = Number(best.length_minutes) || 0;
        if (lm >= 30) {
          const hrs = lm >= 600 ? Math.round(lm / 60) : Math.round((lm / 60) * 10) / 10;
          playtime = `~${hrs} giờ (VNDB)`;
          playtimeSource = 'VNDB';
        } else if (best.length) {
          const vTier = { 1: '< 2 giờ', 2: '2–10 giờ', 3: '10–30 giờ', 4: '30–50 giờ', 5: '> 50 giờ' }[Number(best.length)];
          if (vTier) { playtime = `${vTier} (VNDB)`; playtimeSource = 'VNDB'; }
        }
      }
      if (Array.isArray(best.extlinks)) {
        for (const el of best.extlinks) addDevLink(el && el.url, el && el.label);
      }
      if (Array.isArray(best.developers)) {
        for (const dev of best.developers) {
          if (dev && Array.isArray(dev.extlinks)) {
            for (const el of dev.extlinks) addDevLink(el && el.url, el && el.label);
          }
        }
      }
      if (best.description) {
        for (const u of extractUrlsFromText(best.description)) addDevLink(u);
      }
      if (best.id) {
        try {
          const rRes = await fetch('https://api.vndb.org/kana/release', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': headers['User-Agent'] },
            body: JSON.stringify({
              filters: ['vn', '=', ['id', '=', best.id]],
              fields: 'title,released,official,extlinks.url,extlinks.label',
              sort: 'released',
              reverse: true,
              results: 6
            })
          });
          if (rRes.ok) {
            const rd = await rRes.json();
            const rels = (rd && Array.isArray(rd.results)) ? rd.results : [];
            let foundVer = '';
            let latestDate = '';
            for (const rl of rels) {
              if (rl.official !== false && Array.isArray(rl.extlinks)) {
                for (const el of rl.extlinks) addDevLink(el && el.url, el && el.label);
              }
              if (!latestDate && rl.released && rl.released !== 'TBA') latestDate = fmtDateVi(rl.released);
              if (!foundVer && rl.title) {
                const vl = extractVersionLabel(rl.title);
                if (vl) foundVer = vl;
              }
            }
            if (!gameVersion) {
              if (foundVer && latestDate) gameVersion = `${foundVer} · Cập nhật ${latestDate}`;
              else if (foundVer) gameVersion = foundVer;
              else if (latestDate) gameVersion = `Cập nhật ${latestDate}`;
            }
          }
        } catch (_) {}
      }
      if (!gameVersion && typeof best.devstatus === 'number') {
        gameVersion = best.devstatus === 0 ? 'Bản đầy đủ' : best.devstatus === 1 ? 'Đang phát triển' : 'Tạm dừng';
      }
      if (!languages && Array.isArray(best.languages)) languages = parseVndbLanguages(best.languages);
      if (!storeUrl && best.id) storeUrl = `https://vndb.org/${best.id}`;
      if (!platforms) platforms = 'PC';

      const vnTagNames = Array.isArray(best.tags)
        ? best.tags
            .filter((t) => t && t.category === 'cont' && Number(t.rating) >= 1.5)
            .sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0))
            .map((t) => t.name)
        : [];
      if (vnTagNames.length) collectedVnTags.push(...vnTagNames);
      const builtVnGenre = isNsfw
        ? buildF95Genres(f95RawTags, collectedVnTags, 30)
        : buildMultiGenres(['Visual Novel'], null, vnTagNames, isNsfw, 10);
      if (builtVnGenre) genre = builtVnGenre;
      if (!genresOnly && Number(best.rating) > 0 && !communityRating && !source.includes('f95')) {
        const vn10 = Math.round((Number(best.rating) / 10) * 10) / 10;
        communityRating = vn10;
        const vc = Number(best.votecount) || 0;
        if (!steamReview) steamReview = vc > 0 ? `${vn10}/10 VNDB (${vc.toLocaleString('en-US')} đánh giá)` : `${vn10}/10 VNDB`;
      }
    } catch (_) {}
  };

  if (source.includes('f95') || (reqStoreUrl && reqStoreUrl.includes('f95zone.to'))) {
    isNsfw = true;
    addSrc('F95Zone');
    if (reqStoreUrl) storeUrl = reqStoreUrl;

    const normF95Img = (u) => {
      if (!u || typeof u !== 'string') return '';
      if (u.startsWith('http://') || u.startsWith('https://')) return u;
      if (u.startsWith('//')) return 'https:' + u;
      return 'https://attachments.f95zone.to' + (u.startsWith('/') ? u : '/' + u);
    };
    const seenF95Img = new Set();
    const pushF95Img = (rawU) => {
      const full = normF95Img(rawU).replace(/https?:\/\/preview\.f95zone\.to\//i, 'https://attachments.f95zone.to/').replace('/thumb/', '/');
      if (!full || seenF95Img.has(full)) return;
      if (/\/(avatars|assets|styles|smilies|banners)\//i.test(full)) return;
      seenF95Img.add(full);
      if (!coverUrl) coverUrl = toProxy(full);
      screenshots.push(toProxy(full));
    };

    let f95Likes = 0;
    let f95Views = 0;
    let f95Reviews = 0;
    const parseF95Thread = async () => {
      if (!env || !env.F95_COOKIE) return;
      try {
        const cookieVal = env.F95_COOKIE.includes('=') ? env.F95_COOKIE.trim() : `xf_user=${env.F95_COOKIE.trim()}`;
        let targetUrl = (reqStoreUrl && reqStoreUrl.includes('f95zone.to/threads/')) ? reqStoreUrl : '';

        const reqTidM = targetUrl ? targetUrl.match(/\/threads\/(?:[^/?#]+\.)?(\d+)/i) : null;
        const reqTid = reqTidM ? String(reqTidM[1]) : '';
        // Luon tra cuu latest_data.php de lay dung anh bia chinh thuc (best.cover) theo thread_id neu co
        if (title) {
          try {
            const lr = await fetch(
              `https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&search=${encodeURIComponent(title)}&rows=12&sort=likes`,
              {
                headers: {
                  'User-Agent': headers['User-Agent'],
                  'Referer': 'https://f95zone.to/sam/latest_alpha/',
                  'Cookie': cookieVal
                }
              }
            );
            if (lr.ok) {
              const ld = await lr.json();
              const rows = (ld && ld.msg && Array.isArray(ld.msg.data)) ? ld.msg.data : [];
              if (rows.length) {
                const tk = normKey(title);
                const best = reqTid
                  ? rows.find((x) => x && String(x.thread_id) === reqTid)
                  : (rows.find((x) => normKey(x.title) === tk)
                    || rows.find((x) => normKey(x.title).includes(tk) || tk.includes(normKey(x.title)))
                    || rows[0]);
                if (best) {
                  if (best.thread_id) {
                    targetUrl = `https://f95zone.to/threads/${best.thread_id}/`;
                    storeUrl = targetUrl;
                  }
                  if (best.cover) pushF95Img(best.cover);
                  if (Array.isArray(best.screens)) {
                    for (const sc of best.screens) {
                      pushF95Img(sc);
                      if (screenshots.length >= 15) break;
                    }
                  }
                  if (!developer && best.creator) developer = String(best.creator).trim();
                  if (!communityRating && Number(best.rating) > 0) communityRating = Math.round(Number(best.rating) * 10) / 10;
                  if (Number(best.likes) > 0) f95Likes = Number(best.likes);
                  if (Number(best.views) > 0) f95Views = Number(best.views);
                  const f95Meta1 = await getF95Meta({ 'User-Agent': headers['User-Agent'], 'Cookie': cookieVal });
                  if (Array.isArray(best.tags) && best.tags.length) {
                    f95RawTags.push(...resolveF95TagList(best.tags, f95Meta1.tagMap));
                  }
                  if (Array.isArray(best.prefixes)) {
                    const pi = resolveF95Prefixes(best.prefixes, f95Meta1.prefixMap, '');
                    if (pi.engine && !detectedEngine) detectedEngine = pi.engine;
                    if (pi.f95Status && !f95Status) f95Status = pi.f95Status;
                  }
                  if (!gameVersion && best.version) {
                    const vStr = String(best.version).trim();
                    const vLbl = /^v/i.test(vStr) ? vStr : (/^\d/.test(vStr) ? `v${vStr}` : vStr);
                    gameVersion = best.date ? `${vLbl} · Cập nhật ${String(best.date).trim()}` : vLbl;
                  }
                }
              }
            }
          } catch (_) {}
        }

        if (!targetUrl || !targetUrl.includes('f95zone.to/threads/')) return;
        const tr = await fetch(targetUrl, {
          headers: {
            'User-Agent': headers['User-Agent'],
            'Accept': 'text/html,application/xhtml+xml',
            'Cookie': cookieVal,
            'Referer': 'https://f95zone.to/sam/latest_alpha/'
          },
          redirect: 'follow'
        });
        if (!tr.ok) return;
        const html = await tr.text();
        const revM = html.match(/Reviews\s*\(\s*(\d[\d,]*)\s*\)/i)
          || html.match(/data-tab=["']reviews["'][^>]*>[\s\S]{0,120}?(\d[\d,]*)/i);
        if (revM) f95Reviews = Number(revM[1].replace(/,/g, '')) || 0;
        const postMatch = html.match(/<div class="bbWrapper">([\s\S]*?)<\/div>\s*<div class="js-selectToQuoteEnd"/i)
          || html.match(/<article[^>]*class="[^"]*message-body[^"]*"[^>]*>([\s\S]*?)<\/article>/i);
        const postHtml = postMatch ? postMatch[1] : html.slice(0, 40000);
        const plain = stripHtml(postHtml);

        const ovMatch = postHtml.match(/Overview\s*:?<\/b>([\s\S]{20,700}?)(?:<div class="bbCodeSpoiler|<b[^>]*>Thread Updated|<b[^>]*>Release Date|<b[^>]*>Developer)/i);
        if (ovMatch) {
          const ovClean = stripHtml(ovMatch[1]).replace(/^[:\s-]+/, '');
          if (ovClean.length > 20) { summary = truncate(ovClean, 240); fullSummary = truncate(ovClean, 900); }
        }

        const updM = plain.match(/Thread Updated\s*:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/i);
        const relM = plain.match(/Release Date\s*:\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/i);
        const verM = plain.match(/Version\s*:\s*([^\n\r]{1,30}?)(?:\s+(?:OS|Language|Genre|Censored|Installation)|$)/i);
        const osM = plain.match(/\bOS\s*:\s*([^\n\r]{2,60}?)(?:\s+(?:Language|Genre|Censored|Installation|Version)|$)/i);
        const langM = plain.match(/Language\s*:\s*([^\n\r]{2,100}?)(?:\s+(?:Genre|OS|Censored|Installation|Version)|$)/i);

        if (relM) releaseDate = fmtDateVi(relM[1]);
        const updVi = updM ? fmtDateVi(updM[1]) : '';
        const verClean = verM ? verM[1].trim() : '';
        const verLabel = verClean ? (/^v/i.test(verClean) ? verClean : (/^\d/.test(verClean) ? `v${verClean}` : verClean)) : '';
        if (verLabel && updVi) gameVersion = `${verLabel} · Cập nhật ${updVi}`;
        else if (verLabel) gameVersion = verLabel;
        else if (updVi && !gameVersion) gameVersion = `Cập nhật ${updVi}`;

        if (osM) platforms = osM[1].split(/[,/]+/).map((x) => x.trim()).filter(Boolean).join(' · ');
        if (langM) languages = parseSteamLanguages(langM[1]);
        if (!storageSize) storageSize = extractStorageSize(plain);

        // Developer & tat ca link Dev (Patreon, Itch.io, Ko-Fi, Buy Me a Coffee, Discord, SubscribeStar...)
        const devLineM = postHtml.match(/Developer\s*:?\s*<\/b>([\s\S]{1,2200}?)(?:<br|<b[^>]*>Censored|<b[^>]*>Version|<b[^>]*>OS)/i);
        if (devLineM) {
          const devHtml = devLineM[1];
          const linkRe = /<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
          let lm;
          while ((lm = linkRe.exec(devHtml)) !== null) {
            const href = lm[1].replace(/&amp;/g, '&');
            const lbl = stripHtml(lm[2]);
            if (!developer && lbl && !/patreon|itch|ko-fi|coffee|discord|subscribestar|boosty|twitter|x\.com/i.test(lbl)) {
              developer = lbl;
            }
            addDevLink(href, lbl);
          }
        }
        // Quet them moi the <a> trong bai dau (bao gom link F95Zone masked va text Discord)
        const allAnchorRe = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
        let am;
        while ((am = allAnchorRe.exec(postHtml)) !== null) {
          const u = am[1].replace(/&amp;/g, '&');
          const lbl = stripHtml(am[2]);
          if (/discord\.gg|discord\.com\/invite|discordapp\.com\/invite|discord\.me|patreon\.com|itch\.io|ko-fi\.com|buymeacoffee\.com|subscribestar\.|boosty\.to|x\.com\/|twitter\.com\//i.test(u) || /f95zone\.to\/masked\//i.test(u) || /discord/i.test(lbl)) {
            addDevLink(u, lbl);
          }
        }

        // Lay them anh gameplay tu bai viet (toi da 15 anh)
        const imgRe = /https?:\/\/(?:attachments|preview)\.f95zone\.to\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)/gi;
        let im;
        while ((im = imgRe.exec(postHtml)) !== null) {
          pushF95Img(im[0]);
          if (screenshots.length >= 15) break;
        }
        // Trich xuat toan bo F95Zone official tags (<a class="tagItem">), prefixes (Completed, VN...) va dong Genre: trong bai dau
        const tagItemRe = /<a[^>]+(?:class="[^"]*tagItem[^"]*"|href="\/tags\/[^"]+")[^>]*>([\s\S]*?)<\/a>/gi;
        let tm;
        while ((tm = tagItemRe.exec(html)) !== null) {
          const tVal = stripHtml(tm[1]).trim();
          if (tVal) f95RawTags.push(tVal);
        }
        const titleBlkM = html.match(/<h1[^>]*class="[^"]*p-title-value[^"]*"[^>]*>([\s\S]*?)<\/h1>/i);
        if (titleBlkM) {
          const prefRe = /<span[^>]+class="[^"]*label[^"]*"[^>]*>([\s\S]*?)<\/span>/gi;
          let pm;
          const htmlLabels = [];
          while ((pm = prefRe.exec(titleBlkM[1])) !== null) {
            const pVal = stripHtml(pm[1]).trim();
            if (pVal) {
              htmlLabels.push(pVal);
              f95RawTags.push(pVal);
            }
          }
          const piH = resolveF95Prefixes(htmlLabels, null, '');
          if (piH.engine) detectedEngine = piH.engine;
          if (piH.f95Status) f95Status = piH.f95Status;
        }
        const opGenreM = plain.match(/\bGenre\s*:\s*([^\n\r]{2,240})/i);
        if (opGenreM) {
          for (const part of opGenreM[1].split(/[,|•·]+/)) {
            const c = part.trim();
            if (c && c.length <= 40) f95RawTags.push(c);
          }
        }
        if (!f95RawTags.length && title) {
          try {
            const lr2 = await fetch(
              `https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&search=${encodeURIComponent(title)}&page=1&rows=8&sort=likes`,
              { headers: { 'User-Agent': headers['User-Agent'], 'Referer': 'https://f95zone.to/sam/latest_alpha/', 'Cookie': cookieVal } }
            );
            if (lr2.ok) {
              const ld2 = await lr2.json().catch(() => null);
              const rows2 = (ld2 && ld2.msg && Array.isArray(ld2.msg.data)) ? ld2.msg.data : [];
              const tk2 = normKey(title);
              const hit2 = rows2.find((x) => targetUrl && x.thread_id && targetUrl.includes(String(x.thread_id)))
                || rows2.find((x) => normKey(x.title) === tk2)
                || rows2[0];
              if (hit2) {
                const f95Meta2 = await getF95Meta({ 'User-Agent': headers['User-Agent'], 'Cookie': cookieVal });
                if (Array.isArray(hit2.tags) && hit2.tags.length) {
                  f95RawTags.push(...resolveF95TagList(hit2.tags, f95Meta2.tagMap));
                }
                if (Array.isArray(hit2.prefixes)) {
                  const pi2 = resolveF95Prefixes(hit2.prefixes, f95Meta2.prefixMap, '');
                  if (pi2.engine && !detectedEngine) detectedEngine = pi2.engine;
                  if (pi2.f95Status && !f95Status) f95Status = pi2.f95Status;
                }
              }
            }
          } catch (_) {}
        }
        if (f95RawTags.length) {
          genre = buildF95Genres(f95RawTags, collectedVnTags, 30);
        }

        const f95Mods = extractF95VoteMods(postHtml);
        if (f95Mods.length) mods = f95Mods;
      } catch (_) {}
    };

    await Promise.all([
      parseF95Thread(),
      fetchFromVndb(false)
    ]);
    if (f95RawTags.length || collectedVnTags.length) {
      genre = buildF95Genres(f95RawTags, collectedVnTags, 30);
    }
    if (!storageSize) {
      const itchLink = devLinks.find((l) => l && l.type === 'itch' && l.url && /itch\.io/i.test(l.url));
      if (itchLink) {
        try {
          const ctrl = new AbortController();
          const tm = setTimeout(() => ctrl.abort(), 900);
          const ir = await fetch(itchLink.url, { headers: { 'User-Agent': UA, 'Accept': 'text/html' }, signal: ctrl.signal });
          clearTimeout(tm);
          if (ir && ir.ok) {
            const iHtml = await ir.text();
            const sizeMatches = [...iHtml.matchAll(/class="file_size"[^>]*>[\s\S]*?([0-9]+(?:[.,][0-9]+)?\s*(?:GB|MB))/gi)];
            let bestBytes = 0;
            let bestStr = '';
            for (const sm of sizeMatches) {
              const sVal = sm[1].replace(',', '.').replace(/\s+/g, ' ').toUpperCase();
              const num = parseFloat(sVal);
              const bytes = /GB/i.test(sVal) ? num * 1024 : num;
              if (bytes > bestBytes) { bestBytes = bytes; bestStr = sVal; }
            }
            if (bestStr) storageSize = bestStr;
          }
        } catch (_) {}
      }
    }
    {
      const statParts = [];
      if (f95Reviews > 0) statParts.push(`${f95Reviews.toLocaleString('en-US')} đánh giá`);
      if (f95Likes > 0) statParts.push(`${f95Likes.toLocaleString('en-US')} thích`);
      if (f95Views > 0) statParts.push(`${fmtCompactNum(f95Views)} xem`);
      if (statParts.length) steamReview = `${statParts.join(' · ')} F95`;
    }
    return sendCachedJson(
      {
        appId: '', screenshots: screenshots.slice(0, 15), meta: 0, genre, engine: detectedEngine || '', f95Status, isNsfw: true,
        steamReview, communityRating,
        summary, fullSummary: fullSummary || summary, developer, releaseDate, languages, price, platforms: platforms || 'PC', storeUrl, gameVersion, storageSize,
        trailerUrl, coverUrl: coverUrl || screenshots[0] || '',
        devLinks: [...devLinks].sort((a, b) => (a.type === 'discord' ? -1 : b.type === 'discord' ? 1 : 0)).slice(0, 8),
        mods: mods.length ? mods : buildVoteEngineModTips(title, detectedEngine || engine || '', genre, true),
        dataSources
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (dlsiteCode) {
    const buildDlCover = (code) => {
      const m = String(code || '').toUpperCase().match(/^(RJ|BJ|VJ)(\d{5,8})$/);
      if (!m) return '';
      const prefix = m[1], numStr = m[2], num = parseInt(numStr, 10);
      const groupNum = Math.ceil(num / 1000) * 1000;
      const folder = `${prefix}${String(groupNum).padStart(numStr.length >= 8 ? 8 : 6, '0')}`;
      const cat = prefix === 'BJ' ? 'books' : (prefix === 'VJ' ? 'professional' : 'doujin');
      return `https://img.dlsite.jp/modpub/images2/work/${cat}/${folder}/${prefix}${numStr}_img_main.jpg`;
    };
    const dlStoreUrl = `https://www.dlsite.com/maniax/work/=/product_id/${dlsiteCode}.html`;
    let dlTitle = '';
    try {
      let work = null;
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 5000);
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
      isNsfw = true;
      storeUrl = dlStoreUrl;
      addDevLink(dlStoreUrl, 'DLsite Store');
      if (reqStoreUrl && /ryuugames\.com/i.test(reqStoreUrl)) addDevLink(reqStoreUrl, 'RyuuGames');
      const seenDl = new Set();
      const pushDlImg = (u) => {
        if (!u || typeof u !== 'string') return;
        const full = u.startsWith('//') ? 'https:' + u : u;
        const px = toProxy(full);
        if (!px || seenDl.has(px)) return;
        seenDl.add(px);
        screenshots.push(px);
      };
      if (work) {
        addSrc('DLsite R18');
        dlTitle = stripHtml(work.work_name || '').trim();
        const mainRaw = (work.image_main && work.image_main.url) ? work.image_main.url : buildDlCover(dlsiteCode);
        if (mainRaw) {
          pushDlImg(mainRaw);
          coverUrl = screenshots[0] || '';
        }
        if (Array.isArray(work.image_samples)) {
          for (const sc of work.image_samples) {
            if (sc && sc.url) pushDlImg(sc.url);
            if (screenshots.length >= 15) break;
          }
        }
        developer = String(work.maker_name || work.maker_name_en || '').trim();
        const regDate = String(work.regist_date || '').trim();
        if (regDate) releaseDate = regDate.slice(0, 10).split('-').reverse().join('/');
        if (Number(work.price) > 0) price = `¥${Number(work.price).toLocaleString('en-US')}`;
        const ratingVal = Number(work.rate_average_2dp) || 0;
        if (ratingVal > 0) communityRating = Math.round(ratingVal * 10) / 10;
        const dlCnt = Number(work.dl_count) || 0;
        const rateCnt = Number(work.rate_count) || 0;
        const sp = [];
        if (dlCnt > 0) sp.push(`${fmtCompactNum(dlCnt)} lượt bán`);
        if (rateCnt > 0) sp.push(`${fmtCompactNum(rateCnt)} đánh giá`);
        steamReview = sp.length ? `${sp.join(' · ')} DLsite` : `DLsite ${dlsiteCode}`;
        const gList = Array.isArray(work.genres)
          ? work.genres.map((g) => (g && (g.name || g.name_base)) || '').filter(Boolean).slice(0, 18)
          : [];
        genre = gList.length ? [...gList, '18+'].join(' · ') : 'Doujin · 18+';
        const introClean = stripHtml(work.intro_s || '');
        if (introClean) {
          fullSummary = introClean;
          summary = truncate(introClean, 260);
        }
        const fSize = Number(work.file_size || work.contents_size || 0);
        if (fSize > 0) {
          storageSize = fSize >= 1073741824 ? `${(fSize / 1073741824).toFixed(2)} GB` : `${Math.round(fSize / 1048576)} MB`;
        }
        const blob = `${work.work_type_string || ''} ${genre} ${introClean}`.toLowerCase();
        detectedEngine = /rpg\s*maker|rpgm|ツクール/.test(blob) ? 'RPGM'
          : /wolf\s*rpg|ウディタ/.test(blob) ? 'Wolf RPG'
          : /unity/.test(blob) ? 'Unity'
          : /unreal|ue4|ue5/.test(blob) ? 'Unreal Engine'
          : /ren'?py/.test(blob) ? "Ren'Py"
          : /html5|browser/.test(blob) ? 'HTML'
          : 'Others';
        const langs = ['Nhật'];
        if (work.translation_info && work.translation_info.is_translation_agree) langs.push('Hỗ trợ dịch');
        if (/english|eng/i.test(dlTitle + ' ' + JSON.stringify(work.options || ''))) langs.push('Anh');
        languages = langs.join(', ');
        platforms = 'Windows';
      } else {
        // Fallback: HTML product page
        const hr = await fetch(dlStoreUrl, {
          headers: { 'User-Agent': headers['User-Agent'], 'Accept': 'text/html', 'Cookie': 'adultchecked=1; locale=en-us' }
        });
        const html = hr.ok ? await hr.text() : '';
        addSrc('DLsite R18');
        const ogT = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
        if (ogT) dlTitle = stripHtml(ogT[1]).replace(/\s*\|\s*DLsite.*$/i, '').trim();
        const ogI = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
        pushDlImg(ogI ? ogI[1] : buildDlCover(dlsiteCode));
        for (const sm of html.matchAll(/(?:data-src|src)=["']((?:https?:)?\/\/img\.dlsite\.jp\/modpub\/images2\/work\/[^"']+_img_smp\d+\.(?:jpg|jpeg|png|webp))["']/gi)) {
          pushDlImg(sm[1]);
          if (screenshots.length >= 15) break;
        }
        coverUrl = screenshots[0] || '';
        const mk = html.match(/class=["']maker_name["'][^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>/i);
        if (mk) developer = stripHtml(mk[1]);
        const ogD = html.match(/<meta[^>]+(?:name|property)=["'](?:og:description|description)["'][^>]+content=["']([^"']+)["']/i);
        if (ogD) {
          fullSummary = stripHtml(ogD[1]);
          summary = truncate(fullSummary, 260);
        }
        const tagMatches = [...html.matchAll(/class=["']main_genre["'][^>]*>([\s\S]*?)<\/div>/gi)];
        const tagSet = new Set();
        for (const tm2 of tagMatches) {
          for (const a of tm2[1].matchAll(/<a[^>]*>([^<]{2,35})<\/a>/gi)) {
            tagSet.add(stripHtml(a[1]));
          }
        }
        genre = tagSet.size ? [...[...tagSet].slice(0, 16), '18+'].join(' · ') : 'Doujin · 18+';
        steamReview = `DLsite ${dlsiteCode}`;
        languages = 'Nhật';
        platforms = 'Windows';
        detectedEngine = 'Others';
      }
    } catch (_) {
      const fbCov = buildDlCover(dlsiteCode);
      if (fbCov) { screenshots.push(toProxy(fbCov)); coverUrl = screenshots[0]; }
      isNsfw = true;
      storeUrl = dlStoreUrl;
      addDevLink(dlStoreUrl, 'DLsite Store');
      addSrc('DLsite R18');
    }
    return sendCachedJson({
      appId: '',
      code: dlsiteCode,
      title: dlTitle || title || dlsiteCode,
      screenshots: screenshots.slice(0, 15),
      meta: 0,
      genre,
      engine: detectedEngine || 'Others',
      f95Status: '',
      isNsfw: true,
      steamReview,
      steamPct: 0,
      communityRating,
      summary,
      fullSummary: fullSummary || summary,
      developer,
      releaseDate,
      languages,
      price,
      platforms,
      storeUrl,
      gameVersion: '',
      storageSize,
      playtime: '',
      playtimeSource: '',
      trailerUrl: '',
      coverUrl,
      devLinks: devLinks.slice(0, 8),
      mods: buildVoteEngineModTips(dlTitle || title, detectedEngine || 'Others', genre, true),
      dataSources
    });
  }

  try {
    if (preferVndb && !appId) {
      await fetchFromVndb(false);
    }

    const isExplicitF95Thread = Boolean(reqStoreUrl && reqStoreUrl.includes('f95zone.to/threads/'));
    if (screenshots.length < 4 && !appId && title && !preferVndb && !(isExplicitF95Thread && screenshots.length > 0)) {
      const baseTitle = title
        .replace(/\s*[:\-–—]?\s*\b(gold|ultimate|deluxe|collector'?s?|special|standard|enhanced|expanded|platinum|legendary|royal|golden|definitive|complete|goty|game\s*of\s*the\s*year|director'?s?\s*cut|anniversary|remake|hd\s*remaster|remastered|resynced|re:?boot|reload)(?:\s+(?:edition|cut|version|collection|bundle))?\b/gi, '')
        .replace(/[:\-–—\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const tKey = normKey(title);
      const bKey = normKey(baseTitle || title);

      const searchSteamFor = async (qStr) => {
        const sr = await fetch(
          `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(qStr)}&l=english&cc=US`,
          { headers }
        );
        if (!sr.ok) return '';
        const sd = await sr.json();
        const items = ((sd && Array.isArray(sd.items)) ? sd.items : []).filter((x) => !JUNK_STEAM_RE.test(x.name || ''));
        if (!items.length) return '';
        const exact = items.find((x) => normKey(x.name) === tKey) || items.find((x) => normKey(x.name) === bKey);
        const editionMatch = items.find((x) => {
          const xk = normKey(x.name);
          if (xk.startsWith(tKey)) {
            const tail = xk.slice(tKey.length);
            return tKey.length >= 8 || tail.length <= 20 || EDITION_SUFFIX_RE.test(tail);
          }
          if (bKey.length >= 6 && xk.startsWith(bKey)) {
            const tail = xk.slice(bKey.length);
            return bKey.length >= 8 || tail.length <= 20 || EDITION_SUFFIX_RE.test(tail);
          }
          return false;
        });
        const reversePrefix = items.find((x) => {
          const xk = normKey(x.name);
          return xk.length >= 6 && (tKey.startsWith(xk) || bKey.startsWith(xk));
        });
        const containsMatch = items.find((x) => {
          const xk = normKey(x.name);
          return (tKey.length >= 6 && xk.includes(tKey))
            || (bKey.length >= 6 && xk.includes(bKey))
            || (xk.includes(tKey) && xk.length <= tKey.length + 40)
            || (bKey.length >= 5 && xk.includes(bKey) && xk.length <= bKey.length + 40);
        });
        const qWords = String(qStr || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);
        const wordMatch = qWords.length >= 2 ? items.find((x) => {
          const xn = String(x.name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
          const hits = qWords.filter((w) => xn.includes(w)).length;
          return (hits / qWords.length) >= 0.75;
        }) : null;
        // Steam backend tu khop ten tieng Anh voi ten CJK (VD: "JIANGHU CHRONICLES" -> "江湖录", "Hero's Adventure" -> "大侠立志传")
        const cjkTopMatch = (!exact && !editionMatch && items[0] && /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(items[0].name || ''))
          ? items[0]
          : null;
        const singleHit = (items.length === 1 && items[0] && items[0].id) ? items[0] : null;
        const picked = exact || editionMatch || reversePrefix || containsMatch || wordMatch || cjkTopMatch || singleHit;
        return (picked && picked.id) ? String(picked.id) : '';
      };

      appId = await searchSteamFor(title);
      if (!appId && /['’:\-–—]/.test(title)) {
        const cleanPunct = title.replace(/['’]/g, '').replace(/[:\-–—]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (cleanPunct && cleanPunct.toLowerCase() !== title.toLowerCase()) {
          appId = await searchSteamFor(cleanPunct);
        }
      }
      if (!appId && baseTitle && normKey(baseTitle) !== tKey) {
        appId = await searchSteamFor(baseTitle);
      }
      // Fallback CheapShark -> lay dung steamAppID cho cac game co ten ngan tu Metacritic (VD: "Hero's Adventure" -> 1948980)
      if (!appId) {
        try {
          const csRes = await fetch(`https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(title)}&limit=6`, { headers }).catch(() => null);
          if (csRes && csRes.ok) {
            const csList = await csRes.json();
            if (Array.isArray(csList)) {
              const csMatch = csList.find((x) => {
                if (!x || !x.steamAppID || JUNK_STEAM_RE.test(x.external || '')) return false;
                const xk = normKey(x.external || '');
                return xk === tKey || xk === bKey || (tKey.length >= 6 && xk.includes(tKey)) || (bKey.length >= 6 && xk.includes(bKey));
              });
              if (csMatch && csMatch.steamAppID) appId = String(csMatch.steamAppID);
            }
          }
        } catch (_) {}
      }
    }

    if (screenshots.length < 4 && appId) {
      const [ar, revRes, spyRes, cmdRes, newsRes, storePageRes, pcgwEngine] = await Promise.all([
        fetch(`https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english&cc=US`, { headers }).catch(() => null),
        fetch(`https://store.steampowered.com/appreviews/${encodeURIComponent(appId)}?json=1&language=all&purchase_type=all&num_per_page=0`, { headers }).catch(() => null),
        fetch(`https://steamspy.com/api.php?request=appdetails&appid=${encodeURIComponent(appId)}`, { headers }).catch(() => null),
        fetch(`https://api.steamcmd.net/v1/info/${encodeURIComponent(appId)}`, { headers }).catch(() => null),
        fetch(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appId)}&count=10&maxlength=260&feeds=steam_community_announcements`, { headers }).catch(() => null),
        fetch(`https://store.steampowered.com/app/${encodeURIComponent(appId)}/?l=english`, {
          headers: {
            ...headers,
            'Accept': 'text/html,application/xhtml+xml',
            'Cookie': 'birthtime=631152001; lastagecheckage=1-January-1990; wants_mature_content=1; mature_content=1'
          }
        }).catch(() => null),
        fetchEngineFromPCGamingWiki(appId, title, headers)
      ]);

      // Official Steam Store Reviews API (100% live authoritative review counts & positive %)
      if (revRes && revRes.ok) {
        try {
          const rj = await revRes.json();
          const qs = rj && rj.query_summary;
          const pos = Number(qs && qs.total_positive) || 0;
          const neg = Number(qs && qs.total_negative) || 0;
          const tot = Number(qs && qs.total_reviews) || (pos + neg);
          if (tot > 0) {
            addSrc('Steam Reviews');
            const pct = Math.round((pos / tot) * 100);
            steamPct = pct;
            const lbl = mapSteamReviewDescVi(qs.review_score_desc, pct, tot);
            steamReview = `${pct}% ${lbl} (${tot.toLocaleString('en-US')} đánh giá Steam)`;
          }
        } catch (_) {}
      }

      let data = null;
      let steamGenres = [];
      if (ar && ar.ok) {
        const ad = await ar.json();
        const entry = ad && ad[appId];
        if (entry && entry.success && entry.data) {
          data = entry.data;
          addSrc('Steam');
          storeUrl = `https://store.steampowered.com/app/${appId}`;
          addDevLink(storeUrl, 'Steam Store');
          if (data.website) addDevLink(data.website, 'Trang chủ Dev');
          if (data.support_info && data.support_info.url) addDevLink(data.support_info.url, 'Hỗ trợ Dev');
          for (const u of extractUrlsFromText((data.about_the_game || '') + ' ' + (data.detailed_description || ''))) addDevLink(u);
          const seen = new Set(screenshots);
          const pushImg = (u) => {
            if (!u || typeof u !== 'string' || seen.has(u)) return;
            seen.add(u);
            screenshots.push(toProxy(u));
          };
          if (data.header_image) {
            if (!coverUrl) coverUrl = toProxy(data.header_image);
            pushImg(data.header_image);
          }
          if (!trailerUrl && Array.isArray(data.movies) && data.movies.length) {
            const mv = data.movies.find((m) => m && (m.mp4 || m.webm || m.hls_h264)) || data.movies[0];
            if (mv) {
              trailerUrl = (mv.mp4 && (mv.mp4.max || mv.mp4['480']))
                || (mv.webm && (mv.webm.max || mv.webm['480']))
                || mv.hls_h264
                || '';
            }
          }
          if (Array.isArray(data.screenshots)) {
            for (const sc of data.screenshots) {
              pushImg(sc.path_full || sc.path_thumbnail);
              if (screenshots.length >= 15) break;
            }
          }
          if (data.metacritic && data.metacritic.score) {
            meta = Number(data.metacritic.score) || 0;
            addSrc('Metacritic');
          }
          if (Array.isArray(data.genres) && data.genres.length) {
            steamGenres = data.genres.map((g) => g.description);
          }
          if (data.short_description) summary = truncate(stripHtml(data.short_description), 230);
          if (!fullSummary) {
            const rawLong = data.about_the_game || data.detailed_description || data.short_description || '';
            if (rawLong) fullSummary = truncate(stripHtml(rawLong), 900);
          }
          if (!storageSize && data.pc_requirements) {
            const reqMin = typeof data.pc_requirements === 'object' ? (data.pc_requirements.minimum || '') : '';
            const reqRec = typeof data.pc_requirements === 'object' ? (data.pc_requirements.recommended || '') : '';
            storageSize = extractStorageSize(reqMin) || extractStorageSize(reqRec) || '';
          }
          if (Array.isArray(data.developers) && data.developers.length) {
            developer = data.developers.slice(0, 2).join(', ');
          } else if (Array.isArray(data.publishers) && data.publishers.length) {
            developer = data.publishers.slice(0, 2).join(', ');
          }
          if (data.release_date && data.release_date.date) {
            releaseDate = data.release_date.coming_soon ? `Sắp ra mắt (${data.release_date.date})` : String(data.release_date.date);
          }
          if (data.supported_languages) languages = parseSteamLanguages(data.supported_languages);
          if (data.is_free) price = 'Miễn phí';
          else if (data.price_overview && data.price_overview.final_formatted) {
            const disc = Number(data.price_overview.discount_percent) || 0;
            price = disc > 0 ? `${data.price_overview.final_formatted} (-${disc}%)` : data.price_overview.final_formatted;
          }
          if (data.platforms && typeof data.platforms === 'object') {
            const plats = [];
            if (data.platforms.windows) plats.push('Windows');
            if (data.platforms.mac) plats.push('macOS');
            if (data.platforms.linux) plats.push('Linux');
            platforms = plats.join(' · ');
          }
          const descIds = data.content_descriptors && Array.isArray(data.content_descriptors.ids) ? data.content_descriptors.ids : [];
          if (descIds.includes(3)) isNsfw = true;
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
          if (tot > 0 && !steamReview) {
            addSrc('SteamSpy');
            const pct = Math.round((pos / tot) * 100);
            steamPct = pct;
            const lbl = mapSteamReviewDescVi('', pct, tot);
            steamReview = `${pct}% ${lbl} (${tot.toLocaleString('en-US')} đánh giá Steam)`;
          }
          if (!playtime) {
            const medMin = Number(spy && spy.median_forever) || 0;
            const avgMin = Number(spy && spy.average_forever) || 0;
            const fmtH = (m) => m >= 600 ? Math.round(m / 60) : Math.round((m / 60) * 10) / 10;
            if (medMin >= 30 && avgMin >= 30) {
              const medH = fmtH(medMin);
              const avgH = fmtH(avgMin);
              if (avgH > medH * 2.5 || Math.abs(avgH - medH) < 1) {
                playtime = `~${medH} giờ (trung vị SteamSpy)`;
              } else {
                const lo = Math.min(medH, avgH);
                const hi = Math.max(medH, avgH);
                playtime = `~${lo}–${hi} giờ (SteamSpy)`;
              }
              playtimeSource = 'SteamSpy';
            } else if (medMin >= 30 || avgMin >= 30) {
              playtime = `~${fmtH(medMin || avgMin)} giờ (SteamSpy)`;
              playtimeSource = 'SteamSpy';
            }
          }
          if (spyTags && typeof spyTags === 'object') {
            const tLow = Object.keys(spyTags).map((k) => k.toLowerCase());
            if (tLow.some((k) => ['hentai', 'nsfw', 'adult only', 'eroge'].includes(k))) {
              isNsfw = true;
            }
          }
        } catch (_) {}
      }

      let cmdApp = null;
      if (cmdRes && cmdRes.ok) {
        try {
          const cd = await cmdRes.json();
          cmdApp = cd && cd.data && cd.data[appId] ? cd.data[appId] : null;
          let latestDate = '';
          let foundVer = '';
          if (cmdApp) {
            addSrc('SteamCMD');
            if (!storageSize && cmdApp.depots && typeof cmdApp.depots === 'object') {
              let maxDepotBytes = 0;
              for (const [dk, dv] of Object.entries(cmdApp.depots)) {
                if (/^\d+$/.test(dk) && dv && dv.maxsize) {
                  const b = Number(dv.maxsize) || 0;
                  if (b > maxDepotBytes) maxDepotBytes = b;
                }
              }
              if (maxDepotBytes > 50 * 1024 * 1024) storageSize = formatBytesSize(maxDepotBytes);
            }
            const pub = cmdApp.depots && cmdApp.depots.branches && cmdApp.depots.branches.public;
            if (pub) {
              const ts = Number(pub.timeupdated || pub.timebuildupdated || 0);
              if (ts > 0) latestDate = fmtDateVi(ts);
              if (pub.description) {
                const dm = String(pub.description).match(VER_RE);
                if (dm) foundVer = 'v' + dm[1];
              }
            }
          }
          if (newsRes && newsRes.ok) {
            try {
              const nd = await newsRes.json();
              const nItems = (nd && nd.appnews && Array.isArray(nd.appnews.newsitems)) ? nd.appnews.newsitems : [];
              for (const ni of nItems) {
                const txt = `${ni.title || ''} ${ni.contents || ''}`;
                for (const u of extractUrlsFromText(txt)) {
                  if (/discord\.(?:gg|com\/invite|me)|discordapp\.com\/invite/i.test(u)) addDevLink(u, 'Discord');
                }
                const vm = txt.match(VER_RE);
                if (vm) {
                  foundVer = 'v' + vm[1];
                  if (!latestDate && ni.date) latestDate = fmtDateVi(Number(ni.date));
                  break;
                }
              }
            } catch (_) {}
          }
          if (foundVer && latestDate) gameVersion = `${foundVer} · Cập nhật ${latestDate}`;
          else if (foundVer) gameVersion = foundVer;
          else if (latestDate) gameVersion = `Cập nhật ${latestDate}`;
        } catch (_) {}
      }

      const steamPageTags = [];
      if (storePageRes && storePageRes.ok) {
        try {
          const spHtml = await storePageRes.text();
          const appTagRe = /<a[^>]+class="[^"]*app_tag[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
          let atm;
          while ((atm = appTagRe.exec(spHtml)) !== null && steamPageTags.length < 20) {
            const tClean = stripHtml(atm[1]).replace(/\s+/g, ' ').trim();
            if (tClean && tClean !== '+' && !steamPageTags.includes(tClean)) steamPageTags.push(tClean);
          }
          if (steamPageTags.some((t) => ['hentai', 'nsfw', 'adult only', 'eroge'].includes(t.toLowerCase()))) {
            isNsfw = true;
          }
          // Fallback cuc manh khi Steam appdetails API bi rate-limit tren IP Cloudflare: rut truc tiep 15 anh HD + Trailer + Header tu HTML trang Steam!
          if (screenshots.length < 4) {
            const seenImg = new Set(screenshots);
            const pushSpImg = (u) => {
              if (!u) return false;
              const clean = String(u).replace(/&amp;/g, '&').split('?')[0];
              const px = toProxy(clean);
              if (seenImg.has(px)) return false;
              seenImg.add(px);
              screenshots.push(px);
              return true;
            };
            const ogImg = spHtml.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
            const hdrUrl = (ogImg && ogImg[1]) ? ogImg[1].replace(/&amp;/g, '&') : `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;
            if (!coverUrl) coverUrl = toProxy(hdrUrl);
            pushSpImg(hdrUrl);

            let addedShots = 0;
            // 1. Bat toan bo link anh full-res tu highlight_screenshot_link (ho tro ca URL moi 2025-2026 khong co tien to ss_)
            const hlRe1 = /<a[^>]+class="[^"]*highlight_screenshot_link[^"]*"[^>]+href="([^"]+)"/gi;
            const hlRe2 = /<a[^>]+href="([^"]+)"[^>]+class="[^"]*highlight_screenshot_link[^"]*"/gi;
            for (const re of [hlRe1, hlRe2]) {
              let hm;
              while ((hm = re.exec(spHtml)) !== null && screenshots.length < 15) {
                if (/steamstatic\.com/i.test(hm[1]) && pushSpImg(hm[1])) addedShots++;
              }
            }
            // 2. Bat them bat ky URL ss_... (ke ca co thu muc hash con /apps/<id>/<hash>/ss_...)
            const seenHash = new Set();
            const ssRe = /https?:\/\/[^"'\s<>]*steamstatic\.com\/[^"'\s<>]*?\/apps\/\d+\/(?:[a-f0-9]+\/)?(ss_[a-f0-9]{20,})(?:\.[0-9]+x[0-9]+)?\.(jpg|png)/gi;
            let ssm;
            while ((ssm = ssRe.exec(spHtml)) !== null && screenshots.length < 15) {
              const ssHash = ssm[1];
              if (seenHash.has(ssHash)) continue;
              seenHash.add(ssHash);
              const fullUrl = ssm[0].replace(/\.[0-9]+x[0-9]+\.(jpg|png)$/i, '.1920x1080.$1');
              if (pushSpImg(fullUrl)) addedShots++;
            }
            if (addedShots > 0) {
              addSrc('Steam');
              if (!storeUrl) storeUrl = `https://store.steampowered.com/app/${appId}`;
              addDevLink(storeUrl, 'Steam Store');
            }
          }
          if (!trailerUrl) {
            const trM = spHtml.match(/data-(?:mp4-hd-source|mp4-source|webm-hd-source|hls-source)="([^"]+)"/i);
            if (trM && trM[1]) trailerUrl = trM[1].replace(/&amp;/g, '&');
          }
          if (!steamReview) {
            const rvM = spHtml.match(/data-tooltip-html="(\d+)%\s+of\s+the\s+([\d,]+)\s+user\s+reviews/i);
            if (rvM) {
              const pct = Number(rvM[1]) || 0;
              const tot = Number(rvM[2].replace(/,/g, '')) || 0;
              if (tot > 0) {
                steamPct = pct;
                const lbl = mapSteamReviewDescVi('', pct, tot);
                steamReview = `${pct}% ${lbl} (${tot.toLocaleString('en-US')} đánh giá Steam)`;
                addSrc('Steam Reviews');
              }
            }
          }
        } catch (_) {}
      }
      // Game thuong: uu tien 100% tag truc tiep tu Steam Store (app_tag + genres), chi dung SteamSpy du phong khi Steam Store khong tra ve tag
      genre = isNsfw
        ? buildF95Genres(steamPageTags.length ? [...steamPageTags, ...steamGenres] : [...steamGenres, ...Object.keys(spyTags || {})], [], 12)
        : (steamPageTags.length
            ? buildMultiGenres([], null, [...steamPageTags, ...steamGenres], isNsfw, 10)
            : buildMultiGenres(steamGenres, spyTags, null, isNsfw, 9));
      if (pcgwEngine) {
        detectedEngine = pcgwEngine;
        addSrc('PCGamingWiki');
      } else {
        detectedEngine = detectEngineFromSteam(data, spyTags, cmdApp, title);
      }
    }

    if (!screenshots.length && title && !preferVndb) {
      try {
        const slug = title.toLowerCase().replace(/['’:]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        if (slug) {
          const mr = await fetch(
            `https://backend.metacritic.com/games/metacritic/${encodeURIComponent(slug)}/web?apiKey=1MOZgmNFxvmljaQR1X9KAij9Mo4xAY3u`,
            { headers }
          );
          if (mr.ok) {
            const md = await mr.json();
            const it = md && md.data && md.data.item;
            if (it) {
              addSrc('Metacritic');
              if (!storeUrl) storeUrl = `https://www.metacritic.com/game/${encodeURIComponent(slug)}/`;
              const seen = new Set();
              if (Array.isArray(it.images)) {
                for (const im of it.images) {
                  if (im && im.bucketPath && !seen.has(im.bucketPath)) {
                    seen.add(im.bucketPath);
                    screenshots.push(toProxy(`https://www.metacritic.com/a/img/catalog${im.bucketPath}`));
                  }
                }
              }
              if (!meta && it.criticScoreSummary && it.criticScoreSummary.score) {
                meta = Number(it.criticScoreSummary.score) || 0;
              }
              if (!summary && it.description) summary = truncate(stripHtml(it.description), 230);
              if (!releaseDate && (it.releaseDateText || it.premiereYear)) {
                releaseDate = String(it.releaseDateText || it.premiereYear);
              }
              if (!developer && it.production && Array.isArray(it.production.companies) && it.production.companies.length) {
                developer = it.production.companies.map((c) => c.name).filter(Boolean).slice(0, 2).join(', ');
              }
              if (!platforms && Array.isArray(it.platforms) && it.platforms.length) {
                platforms = it.platforms.map((p) => p.name).filter(Boolean).slice(0, 4).join(' · ');
              }
              if (!genre && Array.isArray(it.genres) && it.genres.length) {
                genre = buildMultiGenres(it.genres.map((g) => g.name), null, null, isNsfw, 7);
              }
            }
          }
        }
      } catch (_) {}
    }

    if (!screenshots.length && !preferVndb) {
      await fetchFromVndb(false);
    }

    if (screenshots.length < 15 && env && env.RAWG_API_KEY && title && !(isExplicitF95Thread && screenshots.length > 0)) {
      const rr = await fetch(
        `https://api.rawg.io/api/games?key=${encodeURIComponent(env.RAWG_API_KEY)}&search=${encodeURIComponent(title)}&page_size=1`,
        { headers }
      );
      if (rr.ok) {
        const rd = await rr.json();
        const g = rd && Array.isArray(rd.results) && rd.results[0];
        if (g) {
          addSrc('RAWG');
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
              if (screenshots.length >= 15) break;
            }
          }
          if (!meta && g.metacritic) meta = Number(g.metacritic) || 0;
          if (!releaseDate && g.released) releaseDate = String(g.released);
          if (!playtime && Number(g.playtime) > 0) {
            playtime = `~${Math.round(Number(g.playtime))} giờ (RAWG)`;
            playtimeSource = 'RAWG';
          }
          if (!genre && Array.isArray(g.genres) && g.genres.length) {
            const rawgTags = Array.isArray(g.tags) ? g.tags.slice(0, 12).map((x) => x.name) : [];
            genre = buildMultiGenres(g.genres.map((x) => x.name), null, rawgTags, isNsfw, 9);
          }
        }
      }
    }
    if (!detectedEngine && title && !source.includes('f95')) {
      const pcgwFallback = await fetchEngineFromPCGamingWiki('', title, headers);
      if (pcgwFallback) {
        detectedEngine = pcgwFallback;
        addSrc('PCGamingWiki');
      }
    }
  } catch (_) {}

  return sendCachedJson(
    {
      appId: appId || '',
      screenshots: screenshots.slice(0, 15),
      meta,
      genre,
      engine: detectedEngine,
      isNsfw,
      steamReview,
      steamPct,
      communityRating,
      summary,
      fullSummary: fullSummary || summary,
      developer,
      releaseDate,
      languages,
      price,
      platforms,
      storeUrl,
      gameVersion,
      storageSize,
      playtime,
      playtimeSource,
      trailerUrl,
      coverUrl,
      devLinks: [...devLinks].sort((a, b) => (a.type === 'discord' ? -1 : b.type === 'discord' ? 1 : 0)).slice(0, 8),
      mods: mods.length ? mods : buildVoteEngineModTips(title, detectedEngine || engine || '', genre, isNsfw),
      dataSources
    },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
