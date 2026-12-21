const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const SAFETY_SETTINGS = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
];

const TITLE_STYLE_GUIDE = [
  'BẮT BUỘC CHỌN NGÔN NGỮ ĐẶT TÊN THEO ĐÚNG BỐI CẢNH & THỂ LOẠI GAME:',
  '• Tu tiên / Tiên hiệp / Huyền huyễn / Thần thoại Á Đông: Hán-Việt mang tiên khí, đạo gia, huyền bí (VD: Thiên Mạc, Trường Sinh, Vấn Đạo, Thần Châm).',
  '• Cổ trang / Kiếm hiệp / Lịch sử / Samurai / Tam Quốc: Hán-Việt cổ phong, trang trọng, hào sảng (VD: Hội Quyển, Giang Hồ, Phong Vân, Dật Kiếm).',
  '• Hiện đại / Đô thị / Học đường / Đời thường / Mô phỏng: Thuần Việt tự nhiên, trẻ trung, gần gũi — CẤM dùng Hán-Việt cổ nghe bị sến.',
  '• Giả tưởng phương Tây (Fantasy / Trung cổ / Souls-like / JRPG sử thi): Chất sử thi, kỳ ảo, oai hùng (VD: Biên Niên Sử, Lời Nguyền, Dư Âm, Vương Quốc).',
  '• Sci-Fi / Cyberpunk / Hậu tận thế / Sinh tồn / Mecha: Ngắn gọn, sắc lạnh, đậm chất công nghệ hoặc hoang tàn.',
  '• Kinh dị / Trinh thám / Tâm lý / Bí ẩn: Lạnh gáy, ám ảnh, giàu sức gợi.',
  '• Anime / JRPG đô thị / Hành động cá tính: Năng động, đúng tinh thần nhân vật (VD: "Persona 5 Royal" -> "Đạo Chích Bóng Ma").',
  '• Game 18+ (AVN / Eroge / Visual Novel / RPG 18+):',
  '  - Tình cảm / Học đường / Harem / Đời thường 18+: Mềm mại, có duyên, gợi cảm xúc & lôi cuốn tinh tế (VD: "My Bully Is My Lover" -> "Kẻ Bắt Nạt Hóa Người Tình", "Lovelorn Sanatorium 3" -> "Trại An Dưỡng Kẻ Thất Tình 3").',
  '  - Tâm lý nặng / Dark / Corruption / NTR / Thế giới ngầm 18+: Sắc sảo, kịch tính, gợi mê hoặc hoặc bóng tối một cách sang trọng (VD: "My Bimbo Dream: Kingpin" -> "Giấc Mơ Phù Phiếm: Ông Trùm Thế Giới Ngầm") — TUYỆT ĐỐI KHÔNG dùng từ ngữ thô tục, phản cảm trên tiêu đề.',
  '  - Hài hước / Isekai / Monster Girl / Fantasy 18+: Vui tươi, dí dỏm, giữ đúng chất phiêu lưu nhẹ nhàng (VD: "My Pig Princess" -> "Công Chúa Heo Của Tôi").',
  'QUY TẮC ĐỘ DÀI & TỈ MỈ:',
  '• Ưu tiên 2–5 chữ (tối đa 6 chữ). CHỈ dùng dấu ":" khi tên gốc có sẵn 2 vế dấu ":"; TUYỆT ĐỐI KHÔNG tự bịa thêm vế phụ dài dòng kiểu "Kẻ Cắp Mặt Nạ: Dạ Khúc Tự Do".',
  '• Chọn từ đắt giá, tinh tế (VD: "Đạo Chích" thay vì "Kẻ Cắp"); CẤM dịch máy móc từng chữ ("Bản Hoàng Gia", "Phiên Bản Đầy Đủ", "— Bản Việt Hóa Full") và KHÔNG lặp lại tên tiếng Anh phía trước.'
].join('\n');

function extractJsonObject(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return null;
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  try {
    return JSON.parse(candidate);
  } catch (_) {}
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch (_) {}
  }
  return null;
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function normTitleCmp(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function cleanViTitle(rawVi, engTitle) {
  let t = String(rawVi || '').split('\n')[0].replace(/^["'“”*•\-\s]+|["'“”*\s]+$/g, '').trim();
  if (!t) return '';
  const eng = String(engTitle || '').trim();
  if (eng) {
    // Strip exact leading English title + separator (e.g. "Persona 3 Reload: ..." or "Persona 3 Reload — ...")
    const esc = eng.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp('^' + esc + '\\s*[:—–\\-]\\s*', 'i'), '').trim();
    // Strip leading franchise prefix if AI wrote e.g. "Persona 3 Remake: Tái Khởi Sắc Xanh"
    const words = eng.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      const prefix2 = words.slice(0, 2).join(' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m = t.match(new RegExp('^' + prefix2 + '[^:]{0,18}:\\s*(.+)$', 'i'));
      if (m && m[1] && m[1].trim().length >= 4) {
        t = m[1].trim();
      }
    }
  }
  return t;
}

function normalizeEngineName(raw) {
  const s = String(raw || '').trim();
  if (!s || /^(khác|other|unknown|n\/a|--|none|chưa rõ)$/i.test(s)) return '';
  if (/\b(denuvo|drm|anti[\s-]?cheat|battleye|easy\s*anti[\s-]?cheat|vanguard|securom|arxan|steamworks|directx|vulkan|opengl)\b/i.test(s)) {
    const cleaned = s
      .replace(/\b(denuvo|drm|anti[\s-]?cheat|battleye|easy\s*anti[\s-]?cheat|vanguard|securom|arxan|steamworks|directx|vulkan|opengl)[^,/|+]*/gi, '')
      .replace(/^[\s,/|+•-]+|[\s,/|+•-]+$/g, '')
      .trim();
    if (!cleaned || cleaned.length < 2) return '';
    return normalizeEngineName(cleaned);
  }
  if (/unreal\s*engine\s*5|\bue\s*5\b/i.test(s)) return 'UE5';
  if (/unreal\s*engine\s*4|\bue\s*4\b/i.test(s)) return 'UE4';
  if (/unreal\s*engine\s*3|\bue\s*3\b/i.test(s)) return 'UE3';
  if (/unreal/i.test(s)) return 'Unreal Engine';
  if (/unity/i.test(s)) return 'Unity';
  if (/ren'?py/i.test(s)) return "Ren'Py";
  if (/rpg\s*maker/i.test(s)) return 'RPG Maker';
  if (/wolf\s*rpg/i.test(s)) return 'Wolf RPG';
  if (/godot/i.test(s)) return 'Godot';
  if (/game\s*maker/i.test(s)) return 'GameMaker';
  if (/kirikiri|krkr/i.test(s)) return 'KiriKiri';
  if (/tyrano/i.test(s)) return 'Tyrano';
  if (/\bre\s*engine\b/i.test(s)) return 'RE Engine';
  if (/\bgfd\s*engine\b|\bgfd\b/i.test(s)) return 'GFD Engine';
  if (/anvil/i.test(s)) return 'Anvil';
  if (/frostbite/i.test(s)) return 'Frostbite';
  if (/decima/i.test(s)) return 'Decima';
  if (/creation\s*engine/i.test(s)) return 'Creation Engine';
  if (/dragon\s*engine/i.test(s)) return 'Dragon Engine';
  if (/red\s*engine/i.test(s)) return 'REDengine';
  if (/cry\s*engine/i.test(s)) return 'CryEngine';
  if (/source\s*2/i.test(s)) return 'Source 2';
  if (/html5|javascript|nw\.js|electron/i.test(s)) return 'HTML5 / JS';
  return s;
}

function summarizeGenresShort(rawGenres, isNsfw) {
  const parts = String(rawGenres || '')
    .split(/[·,|/]/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!parts.length) return isNsfw ? '18+ · Visual Novel · Cốt truyện' : 'Nhập vai · Phiêu lưu';
  return parts.slice(0, 5).join(' · ');
}

async function fetchVndbFacts(title) {
  const cleanTitle = String(title || '').replace(/\s*\((?:season\s*\d+|final|completed|ch\.?\s*\d+|ep\.?\s*\d+|v[\d.]+)\)\s*/gi, ' ').trim();
  if (!cleanTitle || cleanTitle.length < 3) return null;
  try {
    const r = await fetchWithTimeout('https://api.vndb.org/kana/vn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA },
      body: JSON.stringify({
        filters: ['search', '=', cleanTitle],
        fields: 'id,title,alttitle,length_minutes,length_votes,rating,votecount,released',
        results: 5
      })
    }, 3500);
    if (!r || !r.ok) return null;
    const data = await r.json();
    const list = Array.isArray(data && data.results) ? data.results : [];
    if (!list.length) return null;

    const target = normTitleCmp(cleanTitle);
    const fullTarget = normTitleCmp(title);
    let best = null;
    for (const item of list) {
      const nt = normTitleCmp(item && item.title);
      if (!nt) continue;
      if (nt === fullTarget || nt === target) {
        best = item;
        break;
      }
      if (!best && (nt.includes(target) || target.includes(nt)) && Math.abs(nt.length - target.length) <= 10) {
        best = item;
      }
    }
    if (!best) return null;

    let playtime = '';
    if (best.length_minutes && best.length_minutes >= 20 && best.length_votes && best.length_votes >= 2) {
      const hrs = Math.round((best.length_minutes / 60) * 2) / 2;
      const hrsStr = Number.isInteger(hrs) ? String(hrs) : hrs.toFixed(1);
      playtime = `khoảng ${hrsStr} giờ (VNDB · ${best.length_votes} báo cáo)`;
    }
    let score = '';
    let ratingLabel = '';
    if (best.rating && best.votecount && best.votecount >= 5) {
      const s10 = (best.rating / 10).toFixed(1);
      score = s10;
      ratingLabel = `${s10}/10 VNDB · ${best.votecount} đánh giá`;
    }
    let releaseDate = '';
    if (best.released && /^\d{4}-\d{2}-\d{2}$/.test(best.released)) {
      const [y, m, d] = best.released.split('-');
      releaseDate = `${d}/${m}/${y}`;
    }
    return { vndbId: best.id || '', playtime, score, ratingLabel, releaseDate };
  } catch (_) {
    return null;
  }
}

async function callGemini(apiKey, prompt, plan, maxOutputTokens = 3000, temperature = 0.65) {
  let lastError = '';
  const skippedErrors = [];
  const startedAt = Date.now();

  for (const step of plan) {
    if (Date.now() - startedAt > 42000) break;
    const { model, withTools, timeoutMs } = step;
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        safetySettings: SAFETY_SETTINGS,
        generationConfig: {
          temperature,
          maxOutputTokens
        }
      };
      if (withTools) {
        payload.tools = [{ google_search: {} }];
      }
      const r = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }, timeoutMs || 14000);

      if (!r || !r.ok) {
        const status = r ? r.status : 0;
        let errMsg = '';
        try {
          const errJson = await r.json();
          errMsg = (errJson && errJson.error && errJson.error.message) || '';
        } catch (_) {}
        lastError = `${model} (${status}): ${errMsg.slice(0, 80)}`;
        skippedErrors.push(`${model} (${status})`);
        continue;
      }
      const data = await r.json();
      const cand = data && data.candidates && data.candidates[0];
      const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
      const text = parts.filter((p) => p && !p.thought && p.text).map((p) => p.text).join('').trim();
      const grounded = !!(withTools && cand && cand.groundingMetadata && (
        (Array.isArray(cand.groundingMetadata.groundingChunks) && cand.groundingMetadata.groundingChunks.length > 0) ||
        (Array.isArray(cand.groundingMetadata.webSearchQueries) && cand.groundingMetadata.webSearchQueries.length > 0)
      ));
      if (text && text.length >= 8) {
        return { ok: true, model, grounded, text, error: '', fallbackReason: skippedErrors.join(' | ') };
      }
      const fin = (cand && cand.finishReason) || (data && data.promptFeedback && data.promptFeedback.blockReason) || 'EMPTY';
      lastError = `${model} (${fin})`; skippedErrors.push(lastError);
    } catch (e) {
      const isAbort = e && (e.name === 'AbortError' || /abort/i.test(String(e.message || '')));
      lastError = isAbort ? `${model} (quá thời gian ${Math.round((timeoutMs || 14000) / 1000)}s)` : `${model}: ${String((e && e.message) || e).slice(0, 80)}`;
      skippedErrors.push(lastError);
    }
  }
  return { ok: false, model: '', grounded: false, text: '', error: skippedErrors.join(' | ') || lastError };
}

async function enrichGameWithGemini(apiKey, info, vndb) {
  const onlyTitle = info.task === 'viTitle';
  if (onlyTitle) {
    const prompt = [
      'Bạn là giám đốc biên tập Việt hóa game PC của cộng đồng "ROBIN VIỆT HÓA".',
      'Hãy phân tích kỹ BỐI CẢNH, THỂ LOẠI và TÔNG MÀU của tựa game dưới đây rồi đặt tên tiếng Việt / phụ đề Việt hóa thật ngắn gọn, tỉ mỉ, tinh tế và đắt giá.',
      '',
      TITLE_STYLE_GUIDE,
      '',
      'Chỉ trả về DUY NHẤT 1 dòng tên tiếng Việt, không ngoặc kép, không giải thích.',
      '',
      `Tên game: ${info.title}`,
      info.isNsfw ? 'Phân loại: Game 18+' : 'Phân loại: Game PC',
      info.genres ? `Thể loại/Tag: ${summarizeGenresShort(info.genres, info.isNsfw)}` : '',
      info.baseDesc ? `Mô tả bối cảnh: ${info.baseDesc.slice(0, 550)}` : ''
    ].filter(Boolean).join('\n');

    const titlePlan = [
      { model: 'gemini-4-hydrogen', withTools: false, timeoutMs: 18000 },
      { model: 'gemini-3-flash-preview', withTools: false, timeoutMs: 16000 },
      { model: 'gemini-3.5-flash-lite', withTools: false, timeoutMs: 8000 },
      { model: 'gemini-2.5-flash-lite', withTools: false, timeoutMs: 8000 }
    ];
    const res = await callGemini(apiKey, prompt, titlePlan, 1024, 0.65);
    if (res.ok && res.text) {
      const cleanTitle = cleanViTitle(res.text, info.title);
      if (cleanTitle) return { ok: true, model: res.model, grounded: false, fallbackReason: res.fallbackReason || '', viTitle: cleanTitle };
    }
    return { ok: false, error: res.error || '' };
  }

  const vndbContext = vndb ? [
    'Dữ liệu THỰC TẾ vừa xác thực từ VNDB API:',
    vndb.playtime ? `- Thời lượng chơi VNDB (CHÍNH XÁC): ${vndb.playtime}` : '',
    vndb.ratingLabel ? `- Đánh giá VNDB: ${vndb.ratingLabel}` : '',
    vndb.releaseDate ? `- Ngày phát hành VNDB: ${vndb.releaseDate}` : ''
  ].filter(Boolean).join('\n') : '';

  const prompt = [
    'Bạn là biên tập viên kỳ cựu & cây bút review game chuyên sâu của cộng đồng Việt hóa "ROBIN VIỆT HÓA".',
    'Nhiệm vụ: Tra cứu dữ liệu THỰC TẾ, CHÍNH XÁC về tựa game (Steam, SteamDB, PCGamingWiki, Wikipedia, HowLongToBeat, VNDB, Metacritic, F95Zone) VÀ viết một bài giới thiệu thật sự hấp dẫn, chi tiết, trình bày mạch lạc có đề mục icon rõ ràng để người chơi đọc là nắm trọn và muốn tải ngay — sau đó trả về DUY NHẤT 1 khối JSON hợp lệ.',
    '',
    'Dữ liệu hiện có:',
    `- Tên game: ${info.title}`,
    info.developer ? `- Nhà phát triển: ${info.developer}` : '',
    info.releaseDate ? `- Ngày phát hành: ${info.releaseDate}` : '',
    (info.engine && !/^khác$/i.test(info.engine)) ? `- Engine hiện có: ${info.engine}` : '- Engine hiện có: (chưa rõ — hãy tra SteamDB / PCGamingWiki / Wikipedia để điền đúng game engine)',
    info.version ? `- Phiên bản VH: ${info.version}` : '',
    info.genres ? `- Thể loại/Tag: ${info.genres}` : '',
    info.sourceUrl ? `- Link gốc: ${info.sourceUrl}` : '',
    info.score ? `- Điểm hiện có: ${info.score} (${info.scoreType || 'auto'}, ${info.ratingLabel || ''})` : '',
    info.playtime ? `- Thời lượng hiện có: ${info.playtime}` : '',
    info.size ? `- Dung lượng hiện có: ${info.size}` : '',
    info.isNsfw ? '- Phân loại: Game 18+' : '- Phân loại: Game PC',
    vndbContext,
    info.baseDesc ? `- Mô tả gốc:\n${info.baseDesc.slice(0, 1600)}` : '- Mô tả gốc: (chưa có, hãy tra cứu cốt truyện & gameplay thực tế)',
    '',
    'QUY TẮC BẮT BUỘC:',
    '1. "viTitle": Đặt tên/phụ đề tiếng Việt theo đúng bộ quy tắc bối cảnh & thể loại dưới đây:',
    TITLE_STYLE_GUIDE,
    '2. "playtime": TUYỆT ĐỐI KHÔNG đoán mò! Nếu có VNDB ở trên thì dùng đúng số đó; hoặc chỉ điền khi Google Search trả về con số thống kê thực tế từ HowLongToBeat / VNDB / Steam. Nếu KHÔNG có số liệu thật, bắt buộc để "".',
    '3. "score", "scoreType" ("steam"|"metacritic"|"f95"|"vndb"|""), "ratingLabel": Giữ nguyên điểm F95Zone thực tế nếu form đã có; chỉ điền khi có nguồn xác thực (VD: "92%", "steam", "92% Rất tích cực · 1,240 đánh giá Steam"). Không chắc để "".',
    '4. "developer", "releaseDate" (DD/MM/YYYY), "size" (VD: "2.4 GB"), "engine": Tra đúng Game Engine từ SteamDB / PCGamingWiki / Wikipedia (VD: "Unity", "UE5", "UE4", "GFD Engine", "RE Engine", "Godot", "Ren\'Py", "RPG Maker", "KiriKiri", "Wolf RPG", "Anvil", "HTML5 / JS"). TUYỆT ĐỐI KHÔNG điền phần mềm chống crack/DRM như Denuvo, Easy Anti-Cheat hay BattlEye vào ô Engine! Không chắc để "".',
    '5. "features": 5–7 thẻ tiếng Việt ngắn gọn, đúng chất game, cách nhau bằng dấu phẩy.',
    '6. "fullIntro": Viết một bài giới thiệu game THẬT SỰ CUỐN HÚT, CHI TIẾT (~250–340 từ), trình bày đúng 4 đề mục kèm icon sau (ngăn cách nhau bởi 1 dòng trống):',
    '   - CẤM TUYỆT ĐỐI văn mẫu "mùi AI" sáo rỗng: CẤM "Chào mừng các bạn đến với...", "Trò chơi đưa bạn nhập vai vào...", "Bước vào thế giới đầy...", "Hứa hẹn mang đến...", "Đồ họa sắc nét, âm thanh sống động", "Cốt truyện chiều sâu đầy cảm xúc", "Hệ thống lựa chọn phong phú mở ra nhiều ngã rẽ".',
    '   - Mục 1 — dòng tiêu đề "📖 GIỚI THIỆU GAME", xuống dòng viết 1 đoạn (~75–95 từ): mở thẳng bằng tình huống hoặc xung đột đắt giá nhất, nêu rõ nhân vật chính là ai, bối cảnh ở đâu và biến cố mở màn.',
    '   - Mục 2 — dòng tiêu đề "🕹️ GAMEPLAY & LỐI CHƠI", xuống dòng viết 1 đoạn (~85–115 từ): mô tả cụ thể trải nghiệm cầm chuột/tay cầm — vòng lặp lối chơi cốt lõi, cơ chế đặc trưng, nhịp độ, cảm giác nghệ thuật/âm nhạc và cái chất khác biệt. Với game 18+, viết tinh tế, trưởng thành, nhấn mạnh sức hút tâm lý/kịch tính thay vì thô tục.',
    '   - Mục 3 — dòng tiêu đề "✨ ĐIỂM NỔI BẬT", xuống dòng viết 4–5 gạch đầu dòng (•): mỗi ý PHẢI nêu chi tiết cụ thể, độc quyền của riêng tựa game này (tên hệ thống, cơ chế, bối cảnh hoặc điểm ăn tiền thật sự).',
    '   - Mục 4 — dòng tiêu đề "🎯 PHÙ HỢP VỚI AI?", xuống dòng viết 2–3 gạch đầu dòng (•) thẳng thắn, thực tế: chỉ rõ game này hợp gu kiểu game thủ nào và lưu ý nhẹ nếu có để người đọc chốt tải ngay.',
    '   - KHÔNG tự viết mục "📋 THÔNG TIN GAME" (hệ thống sẽ tự gắn chuẩn ở cuối).',
    '',
    'Trả về DUY NHẤT JSON:',
    '```json',
    '{"viTitle":"","playtime":"","score":"","scoreType":"","ratingLabel":"","developer":"","releaseDate":"","engine":"","size":"","features":"","fullIntro":""}',
    '```'
  ].filter(Boolean).join('\n');

  const fullPlan = [
    { model: 'gemini-4-hydrogen', withTools: false, timeoutMs: 24000 },
    { model: 'gemini-3-flash-preview', withTools: false, timeoutMs: 20000 },
    { model: 'gemini-3.5-flash-lite', withTools: false, timeoutMs: 12000 },
    { model: 'gemini-2.5-flash-lite', withTools: false, timeoutMs: 10000 }
  ];

  const res = await callGemini(apiKey, prompt, fullPlan, 4096, 0.65);
  if (res.ok && res.text) {
    const parsed = extractJsonObject(res.text);
    if (parsed && typeof parsed === 'object') {
      const cleanStr = (v) => String(v === null || v === undefined ? '' : v).trim();
      const fullIntro = cleanStr(parsed.fullIntro);
      if (fullIntro.length >= 40 || cleanStr(parsed.viTitle)) {
        const validScoreTypes = new Set(['auto', 'metacritic', 'f95', 'steam', 'vndb', '']);
        const rawSt = cleanStr(parsed.scoreType).toLowerCase();
        const finalPlaytime = (vndb && vndb.playtime)
          ? vndb.playtime
          : (res.grounded ? cleanStr(parsed.playtime) : '');
        const finalScore = cleanStr(parsed.score) || (vndb && vndb.score ? vndb.score : '');
        const finalScoreType = validScoreTypes.has(rawSt) && rawSt
          ? rawSt
          : (!cleanStr(parsed.score) && vndb && vndb.score ? 'vndb' : '');
        const finalRatingLabel = cleanStr(parsed.ratingLabel) || (!cleanStr(parsed.score) && vndb && vndb.ratingLabel ? vndb.ratingLabel : '');
        const finalDev = cleanStr(parsed.developer) || info.developer || '';
        const finalEng = normalizeEngineName(parsed.engine) || (info.engine && !/^khác$/i.test(info.engine) ? normalizeEngineName(info.engine) : '');
        const finalFeat = cleanStr(parsed.features);
        const finalGenres = summarizeGenresShort(finalFeat || info.genres, info.isNsfw);
        const strippedIntro = fullIntro.replace(/\n*📋\s*THÔNG TIN GAME[\s\S]*$/i, '').trim();
        const infoLines = [
          '📋 THÔNG TIN GAME',
          `• Thể loại: ${finalGenres}`,
          finalDev ? `• Phát triển: ${finalDev}` : '',
          finalEng ? `• Engine: ${finalEng}` : '',
          (finalPlaytime || info.playtime) ? `• Thời lượng chơi: ${finalPlaytime || info.playtime}` : '',
          info.version ? `• Phiên bản Việt hóa: ${info.version}` : ''
        ].filter(Boolean).join('\n');
        const composedIntro = strippedIntro ? `${strippedIntro}\n\n${infoLines}` : infoLines;
        return {
          ok: true,
          model: res.model,
          grounded: res.grounded,
          fallbackReason: res.fallbackReason || '',
          vndbMatched: !!(vndb && (vndb.playtime || vndb.score)),
          viTitle: cleanViTitle(parsed.viTitle, info.title),
          playtime: finalPlaytime,
          score: finalScore,
          scoreType: finalScoreType,
          ratingLabel: finalRatingLabel,
          developer: cleanStr(parsed.developer),
          releaseDate: cleanStr(parsed.releaseDate) || (vndb && vndb.releaseDate ? vndb.releaseDate : ''),
          engine: normalizeEngineName(parsed.engine),
          size: cleanStr(parsed.size),
          features: finalFeat,
          fullIntro: composedIntro
        };
      }
    }
    if (res.text.length >= 60 && !res.text.trim().startsWith('{')) {
      return {
        ok: true,
        model: res.model,
        grounded: res.grounded,
        vndbMatched: !!(vndb && (vndb.playtime || vndb.score)),
        playtime: (vndb && vndb.playtime) || '',
        fullIntro: res.text.trim()
      };
    }
  }
  return { ok: false, error: res.error || '' };
}

async function translateChunk(chunk) {
  try {
    const u1 = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=vi&dt=t&q=${encodeURIComponent(chunk)}`;
    const r1 = await fetchWithTimeout(u1, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' } }, 4500);
    if (r1 && r1.ok) {
      const data = await r1.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const tr = data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('').trim();
        if (tr && tr.toLowerCase() !== chunk.toLowerCase()) return { ok: true, text: tr };
      }
    }
  } catch (_) {}

  try {
    const u2 = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=vi&q=${encodeURIComponent(chunk)}`;
    const r2 = await fetchWithTimeout(u2, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' } }, 4500);
    if (r2 && r2.ok) {
      const data = await r2.json();
      let tr = '';
      if (Array.isArray(data)) {
        if (typeof data[0] === 'string') tr = data[0];
        else if (Array.isArray(data[0]) && typeof data[0][0] === 'string') tr = data[0][0];
      }
      tr = String(tr || '').trim();
      if (tr && tr.toLowerCase() !== chunk.toLowerCase()) return { ok: true, text: tr };
    }
  } catch (_) {}

  try {
    const sub = chunk.slice(0, 480);
    const u3 = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(sub)}&langpair=en|vi`;
    const r3 = await fetchWithTimeout(u3, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' } }, 4500);
    if (r3 && r3.ok) {
      const data = await r3.json();
      const tr = String((data && data.responseData && data.responseData.translatedText) || '').trim();
      if (tr && !/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(tr) && tr.toLowerCase() !== sub.toLowerCase()) {
        return { ok: true, text: tr };
      }
    }
  } catch (_) {}

  return { ok: false, text: chunk };
}

async function translateToVi(text) {
  const clean = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\s*\[Edited from [^\]]+\]/gi, '')
    .trim();
  if (!clean) return { text: '', translated: false };
  const paras = clean.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const outParas = [];
  let anyTranslated = false;
  for (const para of paras.slice(0, 8)) {
    const res = await translateChunk(para.slice(0, 1200));
    if (res.ok) anyTranslated = true;
    outParas.push(res.text);
  }
  return { text: outParas.join('\n\n'), translated: anyTranslated };
}

function polishViGameText(viText) {
  return String(viText || '')
    .replace(/\btiểu thuyết hình ảnh\b/gi, 'Visual Novel')
    .replace(/\btrò chơi nhập vai\b/gi, 'game nhập vai (RPG)')
    .replace(/\bhộp cát\b/gi, 'Sandbox')
    .replace(/\bngười chơi đơn\b/gi, 'chơi đơn')
    .replace(/\s+\./g, '.')
    .replace(/\s+,/g, ',')
    .trim();
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await request.json().catch(() => ({}));
    const task = String(body.task || 'full').trim();
    const title = String(body.title || '').trim() || 'Tựa Game Mới';
    const developer = String(body.developer || '').trim();
    const genres = Array.isArray(body.genres)
      ? body.genres.filter(Boolean).join(' · ')
      : String(body.genres || '').trim();
    const engine = String(body.engine || '').trim();
    const releaseDate = String(body.releaseDate || '').trim();
    const version = String(body.version || '').split(/[·|]/)[0].trim();
    const sourceUrl = String(body.sourceUrl || '').trim();
    const score = String(body.score || '').trim();
    const scoreType = String(body.scoreType || '').trim();
    const ratingLabel = String(body.ratingLabel || '').trim();
    const playtime = String(body.playtime || '').trim();
    const size = String(body.size || '').trim();
    const rawDesc = String(body.rawDesc || '').trim();
    const isNsfw = !!body.isNsfw;

    const baseDesc = rawDesc
      .split(/【ĐIỂM NỔI BẬT|✨\s*ĐIỂM NỔI BẬT|🎯\s*PHÙ HỢP VỚI AI/i)[0]
      .replace(/^\s*(?:📖\s*GIỚI THIỆU GAME|🕹️?\s*GAMEPLAY\s*&\s*LỐI CHƠI)\s*$/gim, '')
      .replace(/\s*\[Edited from [^\]]+\]/gi, '')
      .trim();

    const vndb = (task === 'full') ? await fetchVndbFacts(title) : null;

    let aiError = '';
    const geminiKey = String((env && env.GEMINI_API_KEY) || '').trim();
    if (!geminiKey) {
      aiError = 'Chưa nạp GEMINI_API_KEY trên Cloudflare Pages';
    } else {
      const aiRes = await enrichGameWithGemini(geminiKey, {
        task, title, developer, genres, engine, version, releaseDate,
        sourceUrl, score, scoreType, ratingLabel, playtime, size, baseDesc, isNsfw
      }, vndb);
      if (aiRes.ok) {
        return Response.json({
          ok: true,
          mode: 'gemini',
          model: aiRes.model,
          grounded: !!aiRes.grounded,
          fallbackReason: aiRes.fallbackReason || '',
          vndbMatched: !!aiRes.vndbMatched,
          translated: true,
          baseDesc,
          viTitle: aiRes.viTitle || '',
          playtime: aiRes.playtime || '',
          score: aiRes.score || '',
          scoreType: aiRes.scoreType || '',
          ratingLabel: aiRes.ratingLabel || '',
          developer: aiRes.developer || '',
          releaseDate: aiRes.releaseDate || '',
          engine: aiRes.engine || '',
          size: aiRes.size || '',
          features: aiRes.features || '',
          fullIntro: aiRes.fullIntro || ''
        });
      }
      aiError = aiRes.error || 'Gemini không phản hồi';
    }

    if (task === 'viTitle') {
      const trTitle = await translateChunk(title);
      return Response.json({
        ok: true,
        mode: 'translate',
        aiError,
        translated: trTitle.ok,
        viTitle: trTitle.ok ? trTitle.text : title
      });
    }

    let viDesc = '';
    let translated = true;
    if (baseDesc) {
      const vnMatches = baseDesc.match(/[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/gi) || [];
      const isAlreadyVi = vnMatches.length >= 4;
      if (isAlreadyVi) {
        viDesc = baseDesc;
        translated = true;
      } else {
        const res = await translateToVi(baseDesc);
        viDesc = polishViGameText(res.text);
        translated = res.translated;
      }
    } else {
      const shortGenreLabel = isNsfw ? 'Visual Novel 18+ thiên về cốt truyện' : summarizeGenresShort(genres, false);
      viDesc = `${title}${developer ? ` do ${developer} phát triển` : ''}${releaseDate ? ` (${releaseDate})` : ''} là tựa game ${shortGenreLabel}, mang đến hành trình nhiều cung bậc cảm xúc cùng hệ thống lựa chọn ảnh hưởng trực tiếp tới diễn biến câu chuyện.`;
    }

    const finalPt = (vndb && vndb.playtime) || playtime;
    const shortGenres = summarizeGenresShort(genres, isNsfw);
    const lines = [
      '📖 GIỚI THIỆU GAME',
      viDesc,
      '',
      '✨ ĐIỂM NỔI BẬT BẢN VIỆT HÓA ROBIN VIỆT HÓA',
      '• Dịch trọn vẹn cốt truyện chính, hội thoại nhân vật, lựa chọn nhánh và toàn bộ giao diện (UI), menu cài đặt.',
      '• Đã vá font tiếng Việt có dấu sắc nét, hiển thị đẹp mắt, không lỗi ô vuông hay tràn khung chữ.',
      '• Biên tập văn phong tiếng Việt tự nhiên sát ngữ cảnh nguyên tác, chuẩn xưng hô và đã qua kiểm duyệt QA kỹ lưỡng.',
      '',
      '📋 THÔNG TIN GAME',
      `• Thể loại: ${shortGenres}`,
      developer ? `• Phát triển: ${developer}` : '',
      engine ? `• Engine: ${engine}` : '',
      finalPt ? `• Thời lượng chơi: ${finalPt}` : '',
      version ? `• Phiên bản Việt hóa: ${version}` : ''
    ].filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''));

    return Response.json({
      ok: true,
      mode: 'translate',
      aiError,
      translated,
      playtime: (vndb && vndb.playtime) || '',
      baseDesc,
      viDesc,
      fullIntro: lines.join('\n')
    });
  } catch (err) {
    return Response.json({ ok: false, error: String((err && err.message) || err) }, { status: 500 });
  }
}
