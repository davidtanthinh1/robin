// Cloudflare Pages Function: /api/community
// Dong bo Vote Game, Binh Luan & Danh Gia 1-5 Sao cho tat ca khach truy cap bang Cloudflare KV (ROBIN_KV)
export async function onRequestGet({ env }) {
  if (!env || !env.ROBIN_KV) {
    return Response.json({ mode: 'local' });
  }
  const [votesRaw, commentsRaw] = await Promise.all([
    env.ROBIN_KV.get('votes', 'json'),
    env.ROBIN_KV.get('comments', 'json')
  ]);
  return Response.json({
    mode: 'cloud',
    votes: Array.isArray(votesRaw) ? votesRaw : [],
    comments: (commentsRaw && typeof commentsRaw === 'object') ? commentsRaw : {}
  });
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.ROBIN_KV) {
    return Response.json({ mode: 'local' });
  }
  let body = {};
  try { body = await request.json(); } catch (_) { return Response.json({ error: 'bad_json' }, { status: 400 }); }

  let votes = (await env.ROBIN_KV.get('votes', 'json')) || [];
  let comments = (await env.ROBIN_KV.get('comments', 'json')) || {};
  if (!Array.isArray(votes)) votes = [];
  if (!comments || typeof comments !== 'object') comments = {};

  if (body.action === 'sync_votes' && Array.isArray(body.votes)) {
    votes = body.votes.slice(0, 200);
    await env.ROBIN_KV.put('votes', JSON.stringify(votes));
  } else if (body.action === 'add_comment' && body.key && body.comment) {
    if (!Array.isArray(comments[body.key])) comments[body.key] = [];
    comments[body.key].unshift(body.comment);
    comments[body.key] = comments[body.key].slice(0, 200);
    await env.ROBIN_KV.put('comments', JSON.stringify(comments));
  } else if (body.action === 'like_comment' && body.key && body.id) {
    const item = (comments[body.key] || []).find((x) => x.id === body.id);
    if (item) {
      item.likes = (item.likes || 0) + 1;
      await env.ROBIN_KV.put('comments', JSON.stringify(comments));
    }
  } else if (body.action === 'del_comment' && body.key && body.id) {
    if (Array.isArray(comments[body.key])) {
      comments[body.key] = comments[body.key].filter((x) => x.id !== body.id);
      await env.ROBIN_KV.put('comments', JSON.stringify(comments));
    }
  }

  return Response.json({ mode: 'cloud', votes, comments });
}
