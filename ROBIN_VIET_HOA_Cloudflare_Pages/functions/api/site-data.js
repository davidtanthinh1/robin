// Cloudflare Pages Function: /api/site-data
// Dong bo Runtime toan bo Kho Game, Tin Game tu viet & Giao dien/Donate cho khach truy cap bang Cloudflare KV (ROBIN_KV)
// Chi Admin co mat khau (ADMIN_PASS trong Cloudflare Environment Variables) moi duoc ghi du lieu.

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'Pragma': 'no-cache'
};

function jsonResp(data, status = 200) {
  return Response.json(data, { status, headers: NO_STORE_HEADERS });
}

function getExpectedPass(env) {
  const configured = env && env.ADMIN_PASS ? String(env.ADMIN_PASS).trim() : '';
  return {
    pass: configured || 'robin2026',
    usingDefaultPass: !configured
  };
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.ROBIN_KV) {
    return jsonResp({ mode: 'local', updatedAt: null });
  }
  const url = new URL(request.url);
  const metaOnly = url.searchParams.get('meta') === '1';

  const metaRaw = await env.ROBIN_KV.get('site_meta', 'json').catch(() => null);
  const meta = (metaRaw && typeof metaRaw === 'object') ? metaRaw : null;

  if (metaOnly) {
    return jsonResp({
      mode: 'cloud',
      updatedAt: meta ? (meta.updatedAt || null) : null,
      gameCount: meta ? (Number(meta.gameCount) || 0) : 0,
      newsCount: meta ? (Number(meta.newsCount) || 0) : 0
    });
  }

  if (!meta || !meta.updatedAt) {
    const annOnly = await env.ROBIN_KV.get('site_announcements', 'json').catch(() => null);
    return jsonResp({ mode: 'cloud', updatedAt: null, games: null, news: null, ui: null, announcements: Array.isArray(annOnly) ? annOnly : [] });
  }

  const [gamesRaw, newsRaw, uiRaw, annRaw] = await Promise.all([
    env.ROBIN_KV.get('site_games', 'json').catch(() => null),
    env.ROBIN_KV.get('site_news', 'json').catch(() => null),
    env.ROBIN_KV.get('site_ui', 'json').catch(() => null),
    env.ROBIN_KV.get('site_announcements', 'json').catch(() => null)
  ]);

  return jsonResp({
    mode: 'cloud',
    updatedAt: meta.updatedAt,
    games: Array.isArray(gamesRaw) ? gamesRaw : null,
    news: Array.isArray(newsRaw) ? newsRaw : null,
    ui: (uiRaw && typeof uiRaw === 'object') ? uiRaw : null,
    announcements: Array.isArray(annRaw) ? annRaw : []
  });
}

export async function onRequestPost({ request, env }) {
  let body = {};
  try {
    body = await request.json();
  } catch (_) {
    return jsonResp({ ok: false, error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const { pass: expectedPass, usingDefaultPass } = getExpectedPass(env);
  const providedPass = String(request.headers.get('X-Admin-Pass') || body.password || '').trim();

  if (!providedPass || providedPass !== expectedPass) {
    return jsonResp({ ok: false, error: 'Sai mật khẩu quản trị!' }, 401);
  }

  if (body.action === 'verify_admin') {
    return jsonResp({
      ok: true,
      mode: (env && env.ROBIN_KV) ? 'cloud' : 'local',
      usingDefaultPass
    });
  }

  if (!env || !env.ROBIN_KV) {
    return jsonResp({
      ok: false,
      mode: 'local',
      error: 'Chưa gắn ROBIN_KV trong Cloudflare Pages Settings -> Functions -> KV namespace bindings.'
    }, 503);
  }

  if (body.action === 'publish_all') {
    const games = Array.isArray(body.games) ? body.games : [];
    const news = Array.isArray(body.news) ? body.news : [];
    const ui = (body.ui && typeof body.ui === 'object') ? body.ui : {};
    const updatedAt = new Date().toISOString();

    const gamesJson = JSON.stringify(games);
    const newsJson = JSON.stringify(news);
    const uiJson = JSON.stringify(ui);

    // Kiem tra gioi han 24MB/key cua Cloudflare KV
    if (gamesJson.length > 24 * 1024 * 1024) {
      return jsonResp({
        ok: false,
        error: 'Dung lượng danh sách Game vượt quá 24MB (nên dùng link ảnh URL thay vì ảnh Base64 quá nặng).'
      }, 413);
    }

    const meta = {
      updatedAt,
      gameCount: games.length,
      newsCount: news.length
    };

    // Chi ghi KV nhung muc thuc su thay doi (tiet kiem 50-75% luot ghi Free Tier)
    const [prevGames, prevNews, prevUi, prevAnnRaw] = await Promise.all([
      env.ROBIN_KV.get('site_games').catch(() => null),
      env.ROBIN_KV.get('site_news').catch(() => null),
      env.ROBIN_KV.get('site_ui').catch(() => null),
      env.ROBIN_KV.get('site_announcements', 'json').catch(() => null)
    ]);
    const writes = [];
    if (prevGames !== gamesJson) {
      writes.push(env.ROBIN_KV.put('site_games', gamesJson));
      // Tu dong tao thong bao toan site khi Admin dang game moi hoac cap nhat phien ban moi
      try {
        const oldList = prevGames ? JSON.parse(prevGames) : null;
        if (Array.isArray(oldList) && oldList.length > 0) {
          const oldById = new Map(oldList.filter((x) => x && x.id).map((x) => [x.id, x]));
          const newAnns = [];
          const detectNsfw = (g) => Boolean(
            g && (g.isNsfw || g.nsfw || (Array.isArray(g.genres) && g.genres.some((t) => /18\+|nsfw|adult/i.test(String(t)))))
          );
          games.forEach((g) => {
            if (!g || !g.id || !g.title) return;
            const prev = oldById.get(g.id);
            const safeCover = (g.cover && typeof g.cover === 'string' && g.cover.length <= 600) ? g.cover : '';
            if (!prev) {
              newAnns.push({
                id: `ann_new_${g.id}_${Date.now()}`,
                kind: 'new_game',
                gameId: g.id,
                title: String(g.title).slice(0, 140),
                version: String(g.version || 'v1.0').slice(0, 40),
                cover: safeCover,
                engine: String(g.engine || '').slice(0, 40),
                isNsfw: detectNsfw(g),
                note: String(g.updateNote || 'Bản Việt hóa mới vừa lên kệ tại ROBIN!').slice(0, 140),
                createdAt: updatedAt
              });
            } else {
              const oldVer = String(prev.version || '').trim();
              const newVer = String(g.version || '').trim();
              if (newVer && oldVer && newVer !== oldVer) {
                newAnns.push({
                  id: `ann_upd_${g.id}_${newVer.replace(/[^a-zA-Z0-9._-]/g, '')}_${Date.now()}`,
                  kind: 'update_game',
                  gameId: g.id,
                  title: String(g.title).slice(0, 140),
                  version: newVer.slice(0, 40),
                  cover: safeCover,
                  engine: String(g.engine || '').slice(0, 40),
                  isNsfw: detectNsfw(g),
                  note: String(g.updateNote || `Đã cập nhật bản Việt hóa ${newVer}`).slice(0, 140),
                  createdAt: updatedAt
                });
              }
            }
          });
          if (newAnns.length > 0) {
            const existing = Array.isArray(prevAnnRaw) ? prevAnnRaw : [];
            const merged = [...newAnns, ...existing].slice(0, 30);
            writes.push(env.ROBIN_KV.put('site_announcements', JSON.stringify(merged)));
          }
        }
      } catch (_) {}
    }
    if (prevNews !== newsJson) writes.push(env.ROBIN_KV.put('site_news', newsJson));
    if (prevUi !== uiJson) writes.push(env.ROBIN_KV.put('site_ui', uiJson));
    if (writes.length > 0) {
      writes.push(env.ROBIN_KV.put('site_meta', JSON.stringify(meta)));
      await Promise.all(writes);
    }

    return jsonResp({
      ok: true,
      mode: 'cloud',
      updatedAt,
      gameCount: games.length,
      newsCount: news.length,
      usingDefaultPass
    });
  }

  if (body.action === 'broadcast_announcement') {
    const title = String(body.title || '').trim().slice(0, 160);
    const note = String(body.message || body.note || '').trim().slice(0, 600);
    if (!title || !note) {
      return jsonResp({ ok: false, error: 'Vui lòng nhập đầy đủ tiêu đề và nội dung thông báo.' }, 400);
    }
    const allowedLevels = new Set(['info', 'event', 'update', 'warning']);
    const level = allowedLevels.has(String(body.level || '')) ? String(body.level) : 'info';
    const allowedAud = new Set(['all', 'sfw', 'nsfw']);
    const audience = allowedAud.has(String(body.audience || '')) ? String(body.audience) : 'all';
    const targetView = String(body.targetView || '').trim().slice(0, 40);
    const targetUrl = String(body.targetUrl || '').trim().slice(0, 500);
    const updatedAt = new Date().toISOString();

    const ann = {
      id: `ann_admin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      kind: 'admin_broadcast',
      title,
      note,
      level,
      audience,
      isNsfw: audience === 'nsfw',
      targetView,
      targetUrl,
      createdAt: updatedAt
    };

    const [prevAnnRaw, prevMetaRaw] = await Promise.all([
      env.ROBIN_KV.get('site_announcements', 'json').catch(() => null),
      env.ROBIN_KV.get('site_meta', 'json').catch(() => null)
    ]);
    const existing = Array.isArray(prevAnnRaw) ? prevAnnRaw : [];
    const merged = [ann, ...existing].slice(0, 40);
    const nextMeta = Object.assign(
      { gameCount: 0, newsCount: 0 },
      (prevMetaRaw && typeof prevMetaRaw === 'object') ? prevMetaRaw : {},
      { updatedAt }
    );

    await Promise.all([
      env.ROBIN_KV.put('site_announcements', JSON.stringify(merged)),
      env.ROBIN_KV.put('site_meta', JSON.stringify(nextMeta))
    ]);

    return jsonResp({
      ok: true,
      mode: 'cloud',
      announcement: ann,
      announcements: merged,
      updatedAt
    });
  }

  if (body.action === 'delete_announcement') {
    const delId = String(body.id || '').trim();
    if (!delId) {
      return jsonResp({ ok: false, error: 'Thiếu mã thông báo cần xóa.' }, 400);
    }
    const [prevAnnRaw, prevMetaRaw] = await Promise.all([
      env.ROBIN_KV.get('site_announcements', 'json').catch(() => null),
      env.ROBIN_KV.get('site_meta', 'json').catch(() => null)
    ]);
    const existing = Array.isArray(prevAnnRaw) ? prevAnnRaw : [];
    const filtered = existing.filter((a) => a && a.id !== delId);
    const updatedAt = new Date().toISOString();
    const nextMeta = Object.assign(
      { gameCount: 0, newsCount: 0 },
      (prevMetaRaw && typeof prevMetaRaw === 'object') ? prevMetaRaw : {},
      { updatedAt }
    );

    await Promise.all([
      env.ROBIN_KV.put('site_announcements', JSON.stringify(filtered)),
      env.ROBIN_KV.put('site_meta', JSON.stringify(nextMeta))
    ]);

    return jsonResp({
      ok: true,
      mode: 'cloud',
      announcements: filtered,
      updatedAt
    });
  }

  return jsonResp({ ok: false, error: 'Hành động không hợp lệ.' }, 400);
}
