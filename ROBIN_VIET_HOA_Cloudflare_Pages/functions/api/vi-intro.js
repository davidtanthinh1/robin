const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function generateWithGemini(apiKey, info) {
  const prompt = [
    'Bạn là biên tập viên nội dung của nhóm Việt hóa game PC "ROBIN VIỆT HÓA".',
    'Hãy viết một bài giới thiệu game bằng tiếng Việt thật tự nhiên, cuốn hút, đúng văn phong cộng đồng game thủ Việt, sẵn sàng để đăng thẳng lên website và Discord (tránh dùng từ ngữ thô tục dễ bị AutoMod Discord chặn, kể cả với game 18+ hãy diễn đạt tinh tế, gợi cảm nhưng lịch sự).',
    '',
    'Thông tin game:',
    `- Tên game: ${info.title}`,
    info.developer ? `- Nhà phát triển: ${info.developer}` : '',
    info.genres ? `- Thể loại / Tag: ${info.genres}` : '',
    info.engine ? `- Engine: ${info.engine}` : '',
    info.version ? `- Phiên bản Việt hóa: ${info.version}` : '',
    info.releaseDate ? `- Ngày phát hành: ${info.releaseDate}` : '',
    info.isNsfw ? '- Phân loại: Game 18+ (người trưởng thành)' : '- Phân loại: Game PC thường',
    info.baseDesc ? `- Mô tả gốc:\n${info.baseDesc.slice(0, 2000)}` : '- Mô tả gốc: (không có, hãy viết ngắn gọn dựa trên tên game và thể loại)',
    '',
    'Yêu cầu định dạng đầu ra (chỉ trả về nội dung bài viết, không lời mở đầu hay giải thích):',
    '1. 1–2 đoạn ngắn (tổng ~80–140 từ) giới thiệu cốt truyện và sức hút của game bằng tiếng Việt mượt mà, không dịch máy.',
    '2. Dòng trống, rồi tiêu đề: ✨ ĐIỂM NỔI BẬT',
    '   Kèm 3–4 gạch đầu dòng (•) nêu ngắn gọn điểm hay của game + chất lượng bản Việt hóa ROBIN VIỆT HÓA (dịch trọn vẹn hội thoại/UI, vá full font tiếng Việt có dấu sắc nét, kiểm duyệt QA kỹ).',
    '3. Dòng trống, rồi tiêu đề: 📋 THÔNG TIN GAME',
    '   Kèm các dòng ngắn: Thể loại, Phát triển, Engine, Phiên bản Việt hóa.'
  ].filter(Boolean).join('\n');

  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  for (const model of models) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.75, maxOutputTokens: 900 }
        })
      });
      if (!r || !r.ok) continue;
      const data = await r.json();
      const text = (data && data.candidates && data.candidates[0] && data.candidates[0].content && Array.isArray(data.candidates[0].content.parts))
        ? data.candidates[0].content.parts.map((p) => p.text || '').join('').trim()
        : '';
      if (text && text.length >= 60) {
        return { ok: true, model, text };
      }
    } catch (_) {}
  }
  return { ok: false, text: '' };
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
    const title = String(body.title || '').trim() || 'Tựa Game Mới';
    const developer = String(body.developer || '').trim();
    const genres = Array.isArray(body.genres)
      ? body.genres.filter(Boolean).join(' · ')
      : String(body.genres || '').trim();
    const engine = String(body.engine || '').trim();
    const releaseDate = String(body.releaseDate || '').trim();
    const version = String(body.version || '').split(/[·|]/)[0].trim();
    const rawDesc = String(body.rawDesc || '').trim();
    const isNsfw = !!body.isNsfw;

    const baseDesc = rawDesc
      .split(/【ĐIỂM NỔI BẬT|✨ ĐIỂM NỔI BẬT/i)[0]
      .replace(/\s*\[Edited from [^\]]+\]/gi, '')
      .trim();

    // Tier 0: Gemini AI Pro Writer (if GEMINI_API_KEY is configured in Cloudflare Pages)
    const geminiKey = String((env && env.GEMINI_API_KEY) || '').trim();
    if (geminiKey) {
      const aiRes = await generateWithGemini(geminiKey, {
        title, developer, genres, engine, version, releaseDate, baseDesc, isNsfw
      });
      if (aiRes.ok && aiRes.text) {
        return Response.json({
          ok: true,
          mode: 'gemini',
          model: aiRes.model,
          translated: true,
          baseDesc,
          fullIntro: aiRes.text
        });
      }
    }

    // Fallback: 3-tier server translation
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
      version ? `• Phiên bản Việt hóa: ${version}` : ''
    ].filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''));

    return Response.json({
      ok: true,
      mode: 'translate',
      translated,
      baseDesc,
      viDesc,
      fullIntro: lines.join('\n')
    });
  } catch (err) {
    return Response.json({ ok: false, error: String((err && err.message) || err) }, { status: 500 });
  }
}
