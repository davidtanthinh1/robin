async function translateToVi(text) {
  const clean = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return '';
  // Split into chunks <= 1400 chars preserving paragraphs
  const paras = clean.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  const outParas = [];
  for (const para of paras.slice(0, 8)) {
    const chunk = para.slice(0, 1400);
    try {
      const u = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=vi&dt=t&q=${encodeURIComponent(chunk)}`;
      const r = await fetch(u, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ROBIN-Viet-Hoa/1.0)' }
      });
      if (r && r.ok) {
        const data = await r.json();
        if (Array.isArray(data) && Array.isArray(data[0])) {
          const translated = data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('').trim();
          if (translated) {
            outParas.push(translated);
            continue;
          }
        }
      }
    } catch (_) {}
    outParas.push(chunk);
  }
  return outParas.join('\n\n');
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

export async function onRequestPost({ request }) {
  try {
    const body = await request.json().catch(() => ({}));
    const title = String(body.title || '').trim() || 'Tựa Game Mới';
    const developer = String(body.developer || '').trim();
    const genres = Array.isArray(body.genres)
      ? body.genres.filter(Boolean).join(' · ')
      : String(body.genres || '').trim();
    const engine = String(body.engine || '').trim();
    const releaseDate = String(body.releaseDate || '').trim();
    const version = String(body.version || '').trim();
    const rawDesc = String(body.rawDesc || '').trim();
    const isNsfw = !!body.isNsfw;

    // Strip any previously appended ROBIN highlight block before translating
    const baseDesc = rawDesc.split(/【ĐIỂM NỔI BẬT|✨ ĐIỂM NỔI BẬT/i)[0].trim();

    let viDesc = '';
    if (baseDesc) {
      // Detect if already mostly Vietnamese (has Vietnamese diacritics)
      const hasVnDiacritics = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i.test(baseDesc);
      viDesc = hasVnDiacritics ? baseDesc : polishViGameText(await translateToVi(baseDesc));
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
      viDesc,
      fullIntro: lines.join('\n')
    });
  } catch (err) {
    return Response.json({ ok: false, error: String((err && err.message) || err) }, { status: 500 });
  }
}
