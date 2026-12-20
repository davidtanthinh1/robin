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

async function callGemini(apiKey, prompt, plan, maxOutputTokens = 1600) {
  let lastError = '';
  const startedAt = Date.now();

  for (const step of plan) {
    // Hard server budget: never exceed 22s total so Cloudflare Workers never hangs
    if (Date.now() - startedAt > 21000) break;
    const { model, withTools, timeoutMs } = step;
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const payload = {
        contents: [{ parts: [{ text: prompt }] }],
        safetySettings: SAFETY_SETTINGS,
        generationConfig: {
          temperature: 0.4,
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
      }, timeoutMs || 10000);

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
      lastError = isAbort ? `${model} (quá thời gian ${Math.round((timeoutMs || 10000) / 1000)}s)` : `${model}: ${String((e && e.message) || e).slice(0, 90)}`;
    }
  }
  return { ok: false, model: '', grounded: false, text: '', error: lastError };
}

async function enrichGameWithGemini(apiKey, info) {
  const onlyTitle = info.task === 'viTitle';
  if (onlyTitle) {
    const prompt = [
      'Bạn là chuyên gia Việt hóa tên game PC cho cộng đồng "ROBIN VIỆT HÓA".',
      'Dịch tựa game sau sang tiếng Việt thật hay, sát nghĩa gốc và đúng sắc thái game.',
      'QUY TẮC:',
      '- KHÔNG dùng kiểu máy móc "Tên Game — Bản Việt Hóa Full".',
      '- Dịch trọn vẹn, ngắn gọn, sang và cuốn (VD: "Lovelorn Sanatorium 3" -> "Trại An Dưỡng Kẻ Thất Tình 3", "My Bimbo Dream: Kingpin" -> "Giấc Mơ Phù Phiếm: Ông Trùm Thế Giới Ngầm").',
      '- Chỉ trả về DUY NHẤT 1 dòng tên tiếng Việt, không ngoặc kép, không giải thích.',
      '',
      `Tên game: ${info.title}`,
      info.genres ? `Thể loại: ${info.genres}` : '',
      info.baseDesc ? `Mô tả ngắn: ${info.baseDesc.slice(0, 350)}` : ''
    ].filter(Boolean).join('\n');

    const titlePlan = [
      { model: 'gemini-3.5-flash-lite', withTools: false, timeoutMs: 6500 },
      { model: 'gemini-3.8-flash', withTools: false, timeoutMs: 7500 },
      { model: 'gemini-4-hydrogen', withTools: false, timeoutMs: 8000 }
    ];
    const res = await callGemini(apiKey, prompt, titlePlan, 100);
    if (res.ok && res.text) {
      const cleanTitle = res.text.split('\n')[0].replace(/^["'“”*•\-\s]+|["'“”*\s]+$/g, '').trim();
      if (cleanTitle) return { ok: true, model: res.model, grounded: false, viTitle: cleanTitle };
    }
    return { ok: false, error: res.error || '' };
  }

  const prompt = [
    'Bạn là chuyên gia dữ liệu game & biên tập viên chính của nhóm Việt hóa game PC "ROBIN VIỆT HÓA".',
    'Tra cứu thông tin THỰC TẾ, CHÍNH XÁC về tựa game dưới đây (Steam, HowLongToBeat, VNDB, Metacritic, F95Zone) và trả về DUY NHẤT 1 khối JSON hợp lệ.',
    '',
    'Dữ liệu hiện có:',
    `- Tên game: ${info.title}`,
    info.developer ? `- Nhà phát triển: ${info.developer}` : '',
    info.releaseDate ? `- Ngày phát hành: ${info.releaseDate}` : '',
    info.engine ? `- Engine: ${info.engine}` : '',
    info.version ? `- Phiên bản VH: ${info.version}` : '',
    info.genres ? `- Thể loại/Tag: ${info.genres}` : '',
    info.sourceUrl ? `- Link gốc: ${info.sourceUrl}` : '',
    info.score ? `- Điểm hiện có: ${info.score} (${info.scoreType || 'auto'}, ${info.ratingLabel || ''})` : '',
    info.playtime ? `- Thời lượng hiện có: ${info.playtime}` : '',
    info.size ? `- Dung lượng hiện có: ${info.size}` : '',
    info.isNsfw ? '- Phân loại: Game 18+' : '- Phân loại: Game PC',
    info.baseDesc ? `- Mô tả gốc:\n${info.baseDesc.slice(0, 1400)}` : '- Mô tả gốc: (chưa có, hãy tra cứu cốt truyện thực tế)',
    '',
    'QUY TẮC BẮT BUỘC (KHÔNG BỊA SỐ):',
    '1. "viTitle": Dịch tên game sang tiếng Việt thật hay, tương đồng sát nghĩa với game (KHÔNG ghi "— Bản Việt Hóa Full").',
    '2. "playtime": Thời lượng chơi thực tế tra cứu được (VD: "khoảng 4–6 giờ", "khoảng 25–40 giờ"). Không chắc để "".',
    '3. "score", "scoreType" ("steam"|"metacritic"|"f95"|"vndb"|""), "ratingLabel": Giữ nguyên điểm F95Zone thực tế nếu form đã có; chỉ điền khi có nguồn xác thực (VD: "92%", "steam", "92% Rất tích cực · 1,240 đánh giá Steam"). Không chắc để "".',
    '4. "developer", "releaseDate" (DD/MM/YYYY), "engine", "size" (VD: "2.4 GB"): Chỉ điền khi xác thực, không chắc để "".',
    '5. "features": 5–7 thẻ tiếng Việt ngắn gọn cách nhau bằng dấu phẩy.',
    '6. "fullIntro": Bài giới thiệu tiếng Việt mượt mà (1–2 đoạn ~80–130 từ, sẵn sàng đăng web & Discord, game 18+ diễn đạt tinh tế lịch sự), tiếp theo dòng trống + "✨ ĐIỂM NỔI BẬT" (3–4 gạch đầu dòng •) + dòng trống + "📋 THÔNG TIN GAME".',
    '',
    'Trả về DUY NHẤT JSON:',
    '```json',
    '{"viTitle":"","playtime":"","score":"","scoreType":"","ratingLabel":"","developer":"","releaseDate":"","engine":"","size":"","features":"","fullIntro":""}',
    '```'
  ].filter(Boolean).join('\n');

  const fullPlan = [
    { model: 'gemini-3.5-flash-lite', withTools: true, timeoutMs: 11000 },
    { model: 'gemini-3.8-flash', withTools: true, timeoutMs: 11000 },
    { model: 'gemini-3.5-flash-lite', withTools: false, timeoutMs: 7500 },
    { model: 'gemini-4-hydrogen', withTools: false, timeoutMs: 9000 }
  ];

  const res = await callGemini(apiKey, prompt, fullPlan, 1600);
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
