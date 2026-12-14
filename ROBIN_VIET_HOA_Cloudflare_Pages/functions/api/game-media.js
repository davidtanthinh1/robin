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
  .replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&')
  .replace(/&#39;/g, "'")
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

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
  'thai': 'Thái', 'th': 'Thái'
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
  'character action game': 'Hành Động Chặt Chém',
  'beat \'em up': 'Đấm Đá',
  'fighting': 'Đối Kháng',
  '2d fighter': 'Đối Kháng 2D',
  '3d fighter': 'Đối Kháng 3D',
  'shooter': 'Bắn Súng',
  'fps': 'Bắn Súng FPS',
  'third-person shooter': 'Bắn Súng Góc Nhìn 3',
  'tactical shooter': 'Bắn Súng Chiến Thuật',
  'boomer shooter': 'Bắn Súng Cổ Điển',
  'bullet hell': 'Đạn Mưa',
  'shoot \'em up': 'Bắn Máy Bay',
  'stealth': 'Lén Lút',
  'parkour': 'Parkour',
  'crime': 'Tội Phạm',
  'visual novel': 'Visual Novel',
  'kinetic novel': 'Truyện Tuyến Tính',
  'interactive fiction': 'Tương Tác Cốt Truyện',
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
  'dark fantasy': 'Giả Tưởng U Ám',
  'urban fantasy': 'Giả Tưởng Đô Thị',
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
  'martial arts': 'Võ Hiệp',
  'wuxia': 'Kiếm Hiệp',
  'lovecraftian': 'Kinh Dị Vũ Trụ',
  'noir': 'Noir',
  'western': 'Viễn Tây',
  'sports': 'Thể Thao',
  'racing': 'Đua Xe',
  'driving': 'Lái Xe',
  'card game': 'Thẻ Bài',
  'card battler': 'Đấu Thẻ Bài',
  'deckbuilding': 'Xây Bộ Bài',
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
  'cozy': 'Thư Giãn',
  'relaxing': 'Thư Giãn',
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
  const tagKeys = spyTags && typeof spyTags === 'object' ? Object.keys(spyTags).map((x) => x.toLowerCase()) : [];
  const yr = getReleaseYear(data);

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
  if (/luminous\s*engine/i.test(blob) || /final fantasy xv|forspoken/i.test(low)) return 'Luminous';

  if (/unreal\s*engine\s*5|\bue\s*5\b/i.test(blob)) return 'UE5';
  if (/unreal\s*engine\s*4|\bue\s*4\b/i.test(blob)) return 'UE4';
  if (/unreal\s*engine\s*3|\bue\s*3\b/i.test(blob)) return 'UE3';
  if (/unreal\s*engine|unreal®/i.test(blob)) return (yr >= 2024) ? 'UE5' : 'UE4';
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
    if (/Binaries[\\/]+Win64|Saved[\\/]+SaveGames|UE4Prereq|UEPrereq|UnrealEngine/i.test(cmdBlob)) {
      return (yr >= 2024) ? 'UE5' : 'UE4';
    }
    if (/WinAppDataLocalLow/i.test(cmdBlob)) return 'Unity';
  }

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
  let summary = '';
  let developer = '';
  let releaseDate = '';
  let languages = '';
  let price = '';
  let platforms = '';
  let storeUrl = '';
  let gameVersion = '';
  const dataSources = [];
  const addSrc = (s) => { if (s && !dataSources.includes(s)) dataSources.push(s); };

  const preferVndb = engine.includes('ren') || engine.includes('kirikiri') || source.includes('f95') || source.includes('vndb') || source.includes('itch');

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
            ? 'id,title,released,devstatus,description,languages,developers.name,image.sexual,tags.name,tags.rating,tags.category'
            : 'id,title,rating,released,devstatus,description,languages,developers.name,image.url,image.sexual,screenshots.url,screenshots.sexual,tags.name,tags.rating,tags.category',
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
            pushImg(sc.url);
            if (Number(sc.sexual) >= 0.5) isNsfw = true;
            if (screenshots.length >= 10) break;
          }
        }
      }
      if (source.includes('f95')) isNsfw = true;
      if (!summary && best.description) summary = truncate(stripBbcode(best.description), 230);
      if (!developer && Array.isArray(best.developers) && best.developers.length) {
        developer = best.developers.map((d) => d.name).filter(Boolean).slice(0, 2).join(', ');
      }
      if (!releaseDate && best.released) releaseDate = String(best.released);
      if (!gameVersion && best.id) {
        try {
          const rRes = await fetch('https://api.vndb.org/kana/release', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': headers['User-Agent'] },
            body: JSON.stringify({
              filters: ['vn', '=', ['id', '=', best.id]],
              fields: 'title,released',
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
              if (!latestDate && rl.released && rl.released !== 'TBA') latestDate = fmtDateVi(rl.released);
              if (!foundVer && rl.title) {
                const vm = String(rl.title).match(VER_RE);
                if (vm) foundVer = 'v' + vm[1];
              }
              if (foundVer && latestDate) break;
            }
            if (foundVer && latestDate) gameVersion = `${foundVer} · Cập nhật ${latestDate}`;
            else if (foundVer) gameVersion = foundVer;
            else if (latestDate) gameVersion = `Cập nhật ${latestDate}`;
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
      const builtVnGenre = buildMultiGenres(['Visual Novel'], null, vnTagNames, isNsfw, 8);
      if (builtVnGenre) genre = builtVnGenre;
      if (!detectedEngine && preferVndb && !genresOnly) detectedEngine = "Ren'Py";
    } catch (_) {}
  };

  if (source === 'f95zone live') {
    isNsfw = true;
    addSrc('F95Zone');
    await fetchFromVndb(true);
    return Response.json(
      {
        appId: '', screenshots: [], meta: 0, genre, engine: '', isNsfw: true,
        steamReview: '', communityRating: 0,
        summary, developer, releaseDate, languages, price, platforms: platforms || 'PC', storeUrl, gameVersion, dataSources
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    if (preferVndb && !appId) {
      await fetchFromVndb(false);
    }

    if (!screenshots.length && !appId && title && !preferVndb) {
      const sr = await fetch(
        `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&l=english&cc=US`,
        { headers }
      );
      if (sr.ok) {
        const sd = await sr.json();
        const items = ((sd && Array.isArray(sd.items)) ? sd.items : []).filter((x) => !JUNK_STEAM_RE.test(x.name || ''));
        const tKey = normKey(title);
        const exact = items.find((x) => normKey(x.name) === tKey);
        const editionMatch = items.find((x) => {
          const xk = normKey(x.name);
          if (!xk.startsWith(tKey)) return false;
          const tail = xk.slice(tKey.length);
          return tail.length <= 14 || EDITION_SUFFIX_RE.test(tail);
        });
        const containsMatch = items.find((x) => {
          const xk = normKey(x.name);
          return xk.includes(tKey) && xk.length <= tKey.length + 24;
        });
        const picked = exact || editionMatch || containsMatch;
        if (picked && picked.id) appId = String(picked.id);
      }
    }

    if (!screenshots.length && appId) {
      const [ar, spyRes, cmdRes, newsRes] = await Promise.all([
        fetch(`https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english`, { headers }).catch(() => null),
        fetch(`https://steamspy.com/api.php?request=appdetails&appid=${encodeURIComponent(appId)}`, { headers }).catch(() => null),
        fetch(`https://api.steamcmd.net/v1/info/${encodeURIComponent(appId)}`, { headers }).catch(() => null),
        fetch(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appId)}&count=10&maxlength=260&feeds=steam_community_announcements`, { headers }).catch(() => null)
      ]);

      let data = null;
      let steamGenres = [];
      if (ar && ar.ok) {
        const ad = await ar.json();
        const entry = ad && ad[appId];
        if (entry && entry.success && entry.data) {
          data = entry.data;
          addSrc('Steam');
          storeUrl = `https://store.steampowered.com/app/${appId}`;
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
            addSrc('Metacritic');
          }
          if (Array.isArray(data.genres) && data.genres.length) {
            steamGenres = data.genres.map((g) => g.description);
          }
          if (data.short_description) summary = truncate(stripHtml(data.short_description), 230);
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
          else if (data.price_overview && data.price_overview.final_formatted) price = data.price_overview.final_formatted;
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
          if (tot > 0) {
            addSrc('SteamSpy');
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

      genre = buildMultiGenres(steamGenres, spyTags, null, isNsfw, 9);
      detectedEngine = detectEngineFromSteam(data, spyTags, cmdApp, title);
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

    if (screenshots.length < 4 && env && env.RAWG_API_KEY && title) {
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
              if (screenshots.length >= 10) break;
            }
          }
          if (!meta && g.metacritic) meta = Number(g.metacritic) || 0;
          if (!releaseDate && g.released) releaseDate = String(g.released);
          if (!genre && Array.isArray(g.genres) && g.genres.length) {
            const rawgTags = Array.isArray(g.tags) ? g.tags.slice(0, 12).map((x) => x.name) : [];
            genre = buildMultiGenres(g.genres.map((x) => x.name), null, rawgTags, isNsfw, 9);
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
      communityRating,
      summary,
      developer,
      releaseDate,
      languages,
      price,
      platforms,
      storeUrl,
      gameVersion,
      dataSources
    },
    {
      headers: {
        'Cache-Control': 'no-store'
      }
    }
  );
}
