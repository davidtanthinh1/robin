const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const SAFETY_SETTINGS = [
  { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
  { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
];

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
  const startedAt = Date.now();

  for (const step of plan) {
    if (Date.now() - startedAt > 36000) break;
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
        lastError = `${model} (${status}): ${errMsg.slice(0, 110)}`;
        continue;
      }
      const data = await r.json();
      const cand = data && data.candidates && data.candidates[0];
      const parts = cand && cand.content && Array.isArray(cand.content.parts) ? cand.content.parts : [];
      const text = parts.map((p) => p.text || '').join('').trim();
      const grounded = !!(withTools && cand && cand.groundingMetadata && (
        (Array.isArray(cand.groundingMetadata.groundingChunks) && cand.groundingMetadata.groundingChunks.length > 0) ||
        (Array.isArray(cand.groundingMetadata.webSearchQueries) && cand.groundingMetadata.webSearchQueries.length > 0)
      ));
      if (text && text.length >= 8) {
        return { ok: true, model, grounded, text, error: '' };
      }
      const fin = (cand && cand.finishReason) || (data && data.promptFeedback && data.promptFeedback.blockReason) || 'EMPTY';
      lastError = `${model} (${fin})`;
    } catch (e) {
      const isAbort = e && (e.name === 'AbortError' || /abort/i.test(String(e.message || '')));
      lastError = isAbort ? `${model} (quá thời gian ${Math.round((timeoutMs || 14000) / 1000)}s)` : `${model}: ${String((e && e.message) || e).slice(0, 90)}`;
    }
  }
  return { ok: false, model: '', grounded: false, text: '', error: lastError };
}

async function enrichGameWithGemini(apiKey, info, vndb) {
  const onlyTitle = info.task === 'viTitle';
  if (onlyTitle) {
    const prompt = [
      'Bạn là giám đốc biên tập Việt hóa game PC của cộng đồng "ROBIN VIỆT HÓA".',
      'Hãy đặt tên tiếng Việt / phụ đề Việt hóa thật đắt giá, giàu chất văn học và đúng linh hồn tựa game sau.',
      'QUY TẮC BẮT BUỘC:',
      '- TUYỆT ĐỐI KHÔNG dịch máy móc từng chữ (CẤM các kiểu "Bản Hoàng Gia", "Phiên Bản Cao Cấp", "Bản Việt Hóa Full", "Tên Game — Bản Việt Hóa").',
      '- Nếu tựa game là tên riêng / thương hiệu nổi tiếng khó dịch nghĩa đen (VD: "Persona 5 Royal"), hãy đặt phụ đề gợi đúng chủ đề hoặc biểu tượng cốt truyện (VD: "Đạo Chích Bóng Ma").',
      '- Nếu tựa game dịch trọn ý được, hãy Việt hóa tự nhiên, sang, đúng sắc thái thể loại (kiếm hiệp/tiên hiệp dùng Hán-Việt chuẩn; tâm lý/VN mềm mại; kinh dị sắc lạnh).',
      '  VD chuẩn: "Persona 5 Royal" -> "Đạo Chích Bóng Ma"; "The Scroll of Taiwu: Beyond The Dome" -> "Thái Ngô Hội Quyển: Vượt Khỏi Thiên Mạc"; "Lovelorn Sanatorium 3" -> "Trại An Dưỡng Kẻ Thất Tình 3".',
      '- Chỉ trả về DUY NHẤT 1 dòng tên/phụ đề tiếng Việt (không ngoặc kép, không lặp lại tên tiếng Anh phía trước, không giải thích).',
      '',
      `Tên game: ${info.title}`,
      info.genres ? `Thể loại: ${summarizeGenresShort(info.genres, info.isNsfw)}` : '',
      info.baseDesc ? `Mô tả ngắn: ${info.baseDesc.slice(0, 450)}` : ''
    ].filter(Boolean).join('\n');

    // Fast-first plan for title translation (~2s response) with separate quota pools
    const titlePlan = [
      { model: 'gemini-3.5-flash-lite', withTools: false, timeoutMs: 6500 },
      { model: 'gemini-3.6-flash', withTools: false, timeoutMs: 8000 },
      { model: 'gemini-2.5-flash-lite', withTools: false, timeoutMs: 7000 }
    ];
    const res = await callGemini(apiKey, prompt, titlePlan, 120, 0.7);
    if (res.ok && res.text) {
      const cleanTitle = res.text.split('\n')[0].replace(/^["'“”*•\-\s]+|["'“”*\s]+$/g, '').trim();
      if (cleanTitle) return { ok: true, model: res.model, grounded: false, viTitle: cleanTitle };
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
    'Nhiệm vụ: Tra cứu dữ liệu THỰC TẾ, CHÍNH XÁC về tựa game (Steam, SteamDB, PCGamingWiki, Wikipedia, HowLongToBeat, VNDB, Metacritic, F95Zone) VÀ viết một bài giới thiệu thật sự hấp dẫn, chi tiết, đọc xong là người chơi nắm trọn cái hay và biết ngay có hợp gu để tải về chơi hay không — sau đó trả về DUY NHẤT 1 khối JSON hợp lệ.',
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
    '1. "viTitle": Đặt tên/phụ đề tiếng Việt thật đắt giá, đúng linh hồn game. TUYỆT ĐỐI CẤM dịch máy móc từng chữ (như "Bản Hoàng Gia", "Phiên Bản Cao Cấp", "— Bản Việt Hóa Full") và không lặp lại tên tiếng Anh phía trước. Với thương hiệu khó dịch nghĩa đen (VD: "Persona 5 Royal"), đặt phụ đề gợi đúng chủ đề cốt truyện (VD: "Đạo Chích Bóng Ma").',
    '2. "playtime": TUYỆT ĐỐI KHÔNG đoán mò! Nếu có VNDB ở trên thì dùng đúng số đó; hoặc chỉ điền khi Google Search trả về con số thống kê thực tế từ HowLongToBeat / VNDB / Steam. Nếu KHÔNG có số liệu thật, bắt buộc để "".',
    '3. "score", "scoreType" ("steam"|"metacritic"|"f95"|"vndb"|""), "ratingLabel": Giữ nguyên điểm F95Zone thực tế nếu form đã có; chỉ điền khi có nguồn xác thực (VD: "92%", "steam", "92% Rất tích cực · 1,240 đánh giá Steam"). Không chắc để "".',
    '4. "developer", "releaseDate" (DD/MM/YYYY), "size" (VD: "2.4 GB"), "engine": Tra đúng Game Engine từ SteamDB / PCGamingWiki / Wikipedia (VD: "Unity", "UE5", "UE4", "GFD Engine", "RE Engine", "Godot", "Ren\'Py", "RPG Maker", "KiriKiri", "Wolf RPG", "Anvil", "HTML5 / JS"). TUYỆT ĐỐI KHÔNG điền phần mềm chống crack/DRM như Denuvo, Easy Anti-Cheat hay BattlEye vào ô Engine! Không chắc để "".',
    '5. "features": 5–7 thẻ tiếng Việt ngắn gọn, đúng chất game, cách nhau bằng dấu phẩy.',
    '6. "fullIntro": Viết một bài giới thiệu game THẬT SỰ CUỐN HÚT, CHI TIẾT (~250–340 từ), để người chơi đọc 1 lần là nắm trọn cốt truyện, lối chơi và quyết định ngay có nên tải hay không:',
    '   - CẤM TUYỆT ĐỐI văn mẫu "mùi AI" sáo rỗng: CẤM "Chào mừng các bạn đến với...", "Trò chơi đưa bạn nhập vai vào...", "Bước vào thế giới đầy...", "Hứa hẹn mang đến...", "Đồ họa sắc nét, âm thanh sống động", "Cốt truyện chiều sâu đầy cảm xúc", "Hệ thống lựa chọn phong phú mở ra nhiều ngã rẽ".',
    '   - Đoạn 1 (Móc câu + Bối cảnh & Cốt truyện — ~75–95 từ): Mở thẳng bằng tình huống hoặc xung đột đắt giá nhất của game. Nêu rõ nhân vật chính là ai, bối cảnh diễn ra ở đâu và biến cố nào đẩy câu chuyện đi tiếp.',
    '   - Đoạn 2 (Vào game sẽ chơi thế nào? — ~85–115 từ): Mô tả cụ thể trải nghiệm cầm chuột/tay cầm: vòng lặp lối chơi cốt lõi (chiến đấu, khám phá, xây dựng, lựa chọn nhánh, quản lý mối quan hệ...), nhịp độ nhanh hay chậm, cảm giác nghệ thuật/âm nhạc và điều khiến game khác biệt với phần còn lại. Với game 18+, viết tinh tế, trưởng thành, nhấn mạnh chiều sâu tâm lý, kịch tính và sức hút nhân vật thay vì thô tục.',
    '   - Dòng trống + "✨ ĐIỂM NỔI BẬT" kèm 4–5 gạch đầu dòng (•): mỗi ý PHẢI nêu chi tiết cụ thể, độc quyền của riêng tựa game này (nhắc tên hệ thống, cơ chế, phong cách mỹ thuật hoặc điểm ăn tiền thật sự — không viết câu chung chung dán vào game nào cũng đúng).',
    '   - Dòng trống + "🎯 PHÙ HỢP VỚI AI?" kèm 2–3 gạch đầu dòng (•) thực tế, thẳng thắn: chỉ rõ game này "chân ái" với kiểu game thủ nào và lưu ý ngắn nếu có (VD: thiên về đọc thoại, độ khó cao, nhịp mở đầu chậm, hoặc nội dung 18+ thiên cốt truyện) để người đọc chốt tải ngay.',
    '   - KHÔNG tự viết mục "📋 THÔNG TIN GAME" (hệ thống sẽ tự gắn chuẩn ở cuối).',
    '',
    'Trả về DUY NHẤT JSON:',
    '```json',
    '{"viTitle":"","playtime":"","score":"","scoreType":"","ratingLabel":"","developer":"","releaseDate":"","engine":"","size":"","features":"","fullIntro":""}',
    '```'
  ].filter(Boolean).join('\n');

  // Balanced quality + Free-Tier quota resilience (multi-model fallback with & without Search Grounding)
  const fullPlan = [
    { model: 'gemini-3.6-flash', withTools: true, timeoutMs: 14000 },
    { model: 'gemini-3.5-flash-lite', withTools: true, timeoutMs: 11000 },
    { model: 'gemini-3.6-flash', withTools: false, timeoutMs: 12000 },
    { model: 'gemini-3.5-flash-lite', withTools: false, timeoutMs: 9500 },
    { model: 'gemini-2.5-flash-lite', withTools: false, timeoutMs: 9000 }
  ];

  const res = await callGemini(apiKey, prompt, fullPlan, 3000, 0.65);
  if (res.ok && res.text) {
    const parsed = extractJsonObject(res.text);
    if (parsed && typeof parsed === 'object') {
      const cleanStr = (v) => String(v === null || v === undefined ? '' : v).trim();
      const fullIntro = cleanStr(parsed.fullIntro);
      if (fullIntro.length >= 40 || cleanStr(parsed.viTitle)) {
        const validScoreTypes = new Set(['auto', 'metacritic', 'f95', 'steam', 'vndb', '']);
        const rawSt = cleanStr(parsed.scoreType).toLowerCase();
        // Priority: verified VNDB playtime > grounded Gemini playtime > empty (never allow ungrounded guessed playtime!)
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
          finalPlaytime ? `• Thời lượng chơi: ${finalPlaytime}` : '',
          info.version ? `• Phiên bản Việt hóa: ${info.version}` : ''
        ].filter(Boolean).join('\n');
        const composedIntro = strippedIntro ? `${strippedIntro}\n\n${infoLines}` : infoLines;
        return {
          ok: true,
          model: res.model,
          grounded: res.grounded,
          vndbMatched: !!(vndb && (vndb.playtime || vndb.score)),
          viTitle: cleanStr(parsed.viTitle),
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
      .split(/【ĐIỂM NỔI BẬT|✨ ĐIỂM NỔI BẬT/i)[0]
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
