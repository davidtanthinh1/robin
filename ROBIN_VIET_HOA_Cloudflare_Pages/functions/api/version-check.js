export async function onRequestGet({ request }) {
  const url = new URL(request.url);
  const appId = String(url.searchParams.get('steamAppId') || '').replace(/\D/g, '');
  if (!appId) {
    return Response.json({ ok: false, error: 'missing_steamAppId' }, { status: 400 });
  }
  try {
    const apiUrl = `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appId)}&count=12&maxlength=300&feeds=steam_community_announcements`;
    const r = await fetch(apiUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ROBIN-Viet-Hoa/1.0)' }
    });
    if (!r.ok) return Response.json({ ok: false, error: 'steam_http_' + r.status });
    const data = await r.json();
    const items = (data && data.appnews && Array.isArray(data.appnews.newsitems)) ? data.appnews.newsitems : [];

    // Look for official patch / update / version number in announcement titles
    const verPatterns = [
      /\b(?:ver(?:sion)?|v|patch|update|build|hotfix)\s*[:.#-]?\s*(\d+\.\d+(?:\.\d+){0,2}[a-z]?)\b/i,
      /\bv(\d+\.\d+(?:\.\d+){0,2}[a-z]?)\b/i,
      /\b(?:patch|update|build)\s+#?(\d{2,7})\b/i
    ];

    for (const it of items) {
      const title = String((it && it.title) || '').trim();
      if (!title) continue;
      for (const re of verPatterns) {
        const m = title.match(re);
        if (m && m[1]) {
          const raw = m[1];
          const formatted = /^\d{5,}$/.test(raw) ? `Build ${raw}` : `v${raw}`;
          const dateStr = it.date ? new Date(it.date * 1000).toLocaleDateString('vi-VN') : '';
          return Response.json({
            ok: true,
            source: 'steam',
            appId,
            version: formatted,
            title,
            updatedAt: dateStr
          });
        }
      }
    }

    return Response.json({ ok: true, source: 'steam', appId, version: '', updatedAt: '' });
  } catch (err) {
    return Response.json({ ok: false, error: String((err && err.message) || err) });
  }
}
