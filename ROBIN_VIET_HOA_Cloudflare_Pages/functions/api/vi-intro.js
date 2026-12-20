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

async function callGemini(apiKey, prompt, useSearch = true, maxOutputTokens = 1800) {
  const models = [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.6-flash',
    'gemini-2.5-flash-lite'
  ];
  let lastError = '';

  for (let mIdx = 0; mIdx < models.length; mIdx++) {
    const model = models[mIdx];
    const attempts = (useSearch && mIdx < 3) ? [true, false] : [false];
    for (const withTools of attempts) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const payload = {
          contents: [{ parts: [{ text: prompt }] }],
          safetySettings: SAFETY_SETTINGS,
          generationConfig: {
            temperature: 0.45,
            maxOutputTokens
          }
        };
        if (withTools) {
          payload.tools = [{ google_search: {} }];
        }
        const r = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!r || !r.ok) {
          const status = r ? r.status : 0;
          let errMsg = '';
          try {
            const errJson = await r.json();
            errMsg = (errJson && errJson.error && errJson.error.message) || '';
          } catch (_) {}
          lastError = `${model} (${status}): ${errMsg.slice(0, 120)}`;
          // If model itself is 404/deprecated, skip non-tool retry and try next model immediately
          if (status === 404) break;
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
        if (text && text.length >= 12) {
          return { ok: true, model, grounded, text, error: '' };
        }
        const fin = (cand && cand.finishReason) || (data && data.promptFeedback && data.promptFeedback.blockReason) || 'EMPTY';
        lastError = `${model} (${fin})`;
      } catch (e) {
        lastError = `${model}: ${String((e && e.message) || e).slice(0, 100)}`;
      }
    }
  }
  return { ok: false, model: '', grounded: false, text: '', error: lastError };
}

async function enrichGameWithGemini(apiKey, info) {
  const onlyTitle = info.task === 'viTitle';
  if (onlyTitle) {
    const prompt = [
      'Bạn là chuyên gia Việt hóa tên game PC cho cộng đồng "ROBIN VIỆT HÓA".',
      'Hãy dịch / chuyển ngữ tên game sau sang tiếng Việt thật hay, tự nhiên, sát nghĩa gốc và đúng sắc thái thể loại game.',
      'QUY TẮC BẮT BUỘC:',
      '- KHÔNG dùng kiểu máy móc như "Tên Game — Bản Việt Hóa Full" hay "Tên Game (Việt Hóa)".',
      '- Nếu là tựa game có nghĩa rõ (VD: "Lovelorn Sanatorium 3" -> "Trại An Dưỡng Kẻ Thất Tình 3", "My Bimbo Dream: Kingpin" -> "Giấc Mơ Phù Phiếm: Ông Trùm Thế Giới Ngầm", "STEINS;GATE RE:BOOT" -> "Cổng Thời Gian: Tái Khởi Động", "Wandering Sword" -> "Dật Kiếm Phong Vân Quyết"), hãy dịch trọn vẹn, súc tích, nghe sang và cuốn hút.',
      '- Nếu là tên riêng / thương hiệu không nên dịch chữ (VD: Persona 5 Royal), giữ tên gốc kèm phụ đề tiếng Việt chuẩn (VD: "Persona 5 Royal — Đạo Chích Bóng Đêm").',
      '- Chỉ trả về DUY NHẤT 1 dòng tên tiếng Việt ngắn gọn, không ngoặc kép, không giải thích.',
      '',
      `Tên game: ${info.title}`,
      info.developer ? `Nhà phát triển: ${info.developer}` : '',
      info.genres ? `Thể loại: ${info.genres}` : '',
      info.baseDesc ? `Mô tả ngắn: ${info.baseDesc.slice(0, 600)}` : ''
    ].filter(Boolean).join('\n');

    const res = await callGemini(apiKey, prompt, false, 160);
    if (res.ok && res.text) {
      const cleanTitle = res.text.split('\n')[0].replace(/^["'“”*•\-\s]+|["'“”*\s]+$/g, '').trim();
      if (cleanTitle) return { ok: true, model: res.model, grounded: res.grounded, viTitle: cleanTitle };
    }
    return { ok: false, error: res.error || '' };
  }

  const prompt = [
    'Bạn là chuyên gia dữ liệu game & biên tập viên chính của nhóm Việt hóa game PC "ROBIN VIỆT HÓA".',
    'Hãy sử dụng Google Search để tra cứu thông tin THỰC TẾ, CHÍNH XÁC 100% về tựa game dưới đây (từ Steam, HowLongToBeat, VNDB, Metacritic, OpenCritic, F95Zone, SteamDB) và trả về DUY NHẤT một khối JSON hợp lệ.',
    '',
    'Dữ liệu hiện có trên form:',
    `- Tên game: ${info.title}`,
    info.developer ? `- Nhà phát triển hiện có: ${info.developer}` : '',
    info.releaseDate ? `- Ngày phát hành hiện có: ${info.releaseDate}` : '',
    info.engine ? `- Engine hiện có: ${info.engine}` : '',
    info.version ? `- Phiên bản Việt hóa: ${info.version}` : '',
    info.genres ? `- Thể loại / Tag: ${info.genres}` : '',
    info.sourceUrl ? `- Link trang gốc: ${info.sourceUrl}` : '',
    info.score ? `- Điểm hiện có trên form: ${info.score} (loại: ${info.scoreType || 'auto'}, nhãn: ${info.ratingLabel || ''})` : '',
    info.playtime ? `- Thời lượng chơi hiện có: ${info.playtime}` : '',
    info.size ? `- Dung lượng hiện có: ${info.size}` : '',
    info.isNsfw ? '- Phân loại: Game 18+ (người trưởng thành)' : '- Phân loại: Game PC thường',
    info.baseDesc ? `- Mô tả gốc:\n${info.baseDesc.slice(0, 1800)}` : '- Mô tả gốc: (chưa có, hãy tra cứu cốt truyện thực tế của game)',
    '',
    'QUY TẮC CHÍNH XÁC TUYỆT ĐỐI (KHÔNG ĐƯỢC BỊA DỮ LIỆU):',
    '1. "viTitle": Dịch tựa game sang tiếng Việt thật hay, tương đồng sát nghĩa với nội dung & chất game nhất (VD: "STEINS;GATE RE:BOOT" -> "Cổng Thời Gian: Tái Khởi Động", "Lovelorn Sanatorium 3" -> "Trại An Dưỡng Kẻ Thất Tình 3", "My Bimbo Dream: Kingpin" -> "Giấc Mơ Phù Phiếm: Ông Trùm Thế Giới Ngầm"). TUYỆT ĐỐI KHÔNG ghi "Tên Game — Bản Việt Hóa Full".',
    '2. "playtime": Thời lượng chơi THỰC TẾ đã tra cứu từ HowLongToBeat / VNDB / Steam / F95Zone, viết gọn bằng tiếng Việt (VD: "khoảng 4–6 giờ", "khoảng 25–40 giờ (chính tuyến + phụ)"). Nếu không tìm được nguồn đáng tin cậy, trả về chuỗi rỗng "".',
    '3. "score", "scoreType", "ratingLabel":',
    '   - Nếu form đã có điểm thực tế từ F95Zone (scoreType="f95" và có điểm hợp lệ) mà bạn không tìm thấy số mới hơn chính xác hơn, giữ nguyên điểm F95Zone đó.',
    '   - Nếu tra được điểm thực tế chuẩn xác từ Steam (VD: scoreType="steam", score="91%", ratingLabel="91% Rất tích cực · 1,240 đánh giá Steam"), Metacritic (scoreType="metacritic", score="88", ratingLabel="Metacritic 88/100"), VNDB (scoreType="vndb", score="8.1", ratingLabel="8.1/10 trên VNDB"), hoặc F95Zone (scoreType="f95", score="4.6", ratingLabel="4.6/5 trên F95Zone"), hãy điền chuẩn xác.',
    '   - Nếu không có nguồn điểm xác thực, trả về "" cho cả 3 trường.',
    '4. "developer": Tên nhà phát triển chính xác (nếu không chắc giữ nguyên dữ liệu hiện có hoặc "").',
    '5. "releaseDate": Ngày phát hành gốc định dạng DD/MM/YYYY (nếu chỉ biết năm ghi YYYY, không chắc để "").',
    '6. "engine": Engine thực tế (chọn chuẩn như: "Unity", "Ren\'Py", "UE5", "UE4", "RPG Maker", "Godot", "RE Engine", "Anvil", "KiriKiri", "Wolf RPG", "HTML5 / JS"). Không chắc để "".',
    '7. "size": Dung lượng cài đặt thực tế nếu tra được trên Steam / F95Zone (VD: "2.4 GB" hoặc "850 MB"). Không chắc để "".',
    '8. "features": 5–7 thẻ đặc điểm & thể loại tiếng Việt ngắn gọn, ngăn cách bằng dấu phẩy (VD: "Visual Novel, Cốt Truyện, Hài Hước, Nhiều Kết Cục, Full Tiếng Việt, Đã Vá Font").',
    '9. "fullIntro": Bài giới thiệu tiếng Việt cực cuốn, tự nhiên (không dịch máy), sẵn sàng đăng web và copy thẳng lên Discord (tránh từ thô tục bị AutoMod chặn; game 18+ diễn đạt tinh tế, lịch sự). Cấu trúc gồm:',
    '   - 1–2 đoạn ngắn (tổng ~80–140 từ) giới thiệu cốt truyện & sức hút thực tế của game.',
    '   - Dòng trống + tiêu đề "✨ ĐIỂM NỔI BẬT" kèm 3–4 gạch đầu dòng (•) nêu điểm hay của game và bản Việt hóa ROBIN VIỆT HÓA.',
    '   - Dòng trống + tiêu đề "📋 THÔNG TIN GAME" kèm các dòng ngắn: Thể loại, Phát triển, Engine, Thời lượng chơi (nếu có), Phiên bản Việt hóa.',
    '',
    'Trả về DUY NHẤT JSON đúng cấu trúc sau (không thêm văn bản giải thích bên ngoài JSON):',
    '```json',
    '{',
    '  "viTitle": "",',
    '  "playtime": "",',
    '  "score": "",',
    '  "scoreType": "",',
    '  "ratingLabel": "",',
    '  "developer": "",',
    '  "releaseDate": "",',
    '  "engine": "",',
    '  "size": "",',
    '  "features": "",',
    '  "fullIntro": ""',
    '}',
    '```'
  ].filter(Boolean).join('\n');

  const res = await callGemini(apiKey, prompt, true, 2000);
  if (res.ok && res.text) {
    const parsed = extractJsonObject(res.text);
    if (parsed && typeof parsed === 'object') {
      const cleanStr = (v) => String(v === null || v === undefined ? '' : v).trim();
      const fullIntro = cleanStr(parsed.fullIntro);
      if (fullIntro.length >= 40 || cleanStr(parsed.viTitle)) {
        const validScoreTypes = new Set(['auto', 'metacritic', 'f95', 'steam', 'vndb', '']);
        const rawSt = cleanStr(parsed.scoreType).toLowerCase();
        return {
          ok: true,
          model: res.model,
          grounded: res.grounded,
          viTitle: cleanStr(parsed.viTitle),
          playtime: cleanStr(parsed.playtime),
          score: cleanStr(parsed.score),
          scoreType: validScoreTypes.has(rawSt) ? rawSt : '',
          ratingLabel: cleanStr(parsed.ratingLabel),
          developer: cleanStr(parsed.developer),
          releaseDate: cleanStr(parsed.releaseDate),
          engine: cleanStr(parsed.engine),
          size: cleanStr(parsed.size),
          features: cleanStr(parsed.features),
          fullIntro
        };
      }
    }
    if (res.text.length >= 60 && !res.text.trim().startsWith('{')) {
      return { ok: true, model: res.model, grounded: res.grounded, fullIntro: res.text.trim() };
    }
  }
  return { ok: false, error: res.error || '' };
}

async function translateChunk(chunk) {
  try {
    const u1 = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=vi&dt=t&q=${encodeURIComponent(chunk)}`;
    const r1 = await fetch(u1, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' } });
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
    const r2 = await fetch(u2, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' } });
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
    const r3 = await fetch(u3, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/json' } });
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

    let aiError = '';
    const geminiKey = String((env && env.GEMINI_API_KEY) || '').trim();
    if (!geminiKey) {
      aiError = 'Chưa nạp GEMINI_API_KEY trên Cloudflare Pages';
    } else {
      const aiRes = await enrichGameWithGemini(geminiKey, {
        task, title, developer, genres, engine, version, releaseDate,
        sourceUrl, score, scoreType, ratingLabel, playtime, size, baseDesc, isNsfw
      });
      if (aiRes.ok) {
        return Response.json({
          ok: true,
          mode: 'gemini',
          model: aiRes.model,
          grounded: !!aiRes.grounded,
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
      viDesc = `${title}${developer ? ` do ${developer} phát triển` : ''}${releaseDate ? ` (${releaseDate})` : ''} là tựa game ${genres || 'nhập vai · cốt truyện'} cực cuốn, mang đến trải nghiệm giàu cảm xúc cùng nhiều tình tiết hấp dẫn cho người chơi.`;
    }

    const lines = [
      viDesc,
      '',
      '✨ ĐIỂM NỔI BẬT BẢN VIỆT HÓA ROBIN VIỆT HÓA',
      '• Dịch trọn vẹn cốt truyện chính, hội thoại nhân vật, lựa chọn nhánh và toàn bộ giao diện (UI), menu cài đặt.',
      '• Đã vá font tiếng Việt có dấu sắc nét, hiển thị đẹp mắt, không lỗi ô vuông hay tràn khung chữ.',
      '• Biên tập văn phong tiếng Việt tự nhiên sát ngữ cảnh nguyên tác, chuẩn xưng hô và đã qua kiểm duyệt QA kỹ lưỡng.',
      '',
      '📋 THÔNG TIN GAME',
      `• Thể loại: ${genres || (isNsfw ? '18+ · Visual Novel · Cốt truyện' : 'Nhập vai · Phiêu lưu')}`,
      developer ? `• Phát triển: ${developer}` : '',
      engine ? `• Engine: ${engine}` : '',
      playtime ? `• Thời lượng chơi: ${playtime}` : '',
      version ? `• Phiên bản Việt hóa: ${version}` : ''
    ].filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''));

    return Response.json({
      ok: true,
      mode: 'translate',
      aiError,
      translated,
      baseDesc,
      viDesc,
      fullIntro: lines.join('\n')
    });
  } catch (err) {
    return Response.json({ ok: false, error: String((err && err.message) || err) }, { status: 500 });
  }
}
