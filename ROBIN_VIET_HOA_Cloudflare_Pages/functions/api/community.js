// Cloudflare Pages Function: /api/community
// Dong bo Vote Game, Lich Chot Vote, Binh Luan & Danh Gia 1-5 Sao bang Cloudflare KV (ROBIN_KV)
// Tich hop chong spam vote (1 IP / 1 Thiet bi = 1 phieu/game) va ghi Nhat ky hoat dong cho Admin
import { getClientIdentity, loadUserStores, appendActivityLog } from './users.js';

function resolveVoterKey(ident, user) {
  return user && user.id ? user.id : ('ip:' + ident.ipHash);
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.ROBIN_KV) {
    return Response.json({ mode: 'local' });
  }
  const url = new URL(request.url);
  const deviceId = url.searchParams.get('deviceId') || '';

  const [votesRaw, commentsRaw, scheduleRaw, ballotsRaw, modBallotsRaw, metricsRaw, ident, stores] = await Promise.all([
    env.ROBIN_KV.get('votes', 'json'),
    env.ROBIN_KV.get('comments', 'json'),
    env.ROBIN_KV.get('vote_schedule', 'json'),
    env.ROBIN_KV.get('vote_ballots', 'json'),
    env.ROBIN_KV.get('mod_ballots', 'json'),
    env.ROBIN_KV.get('game_metrics', 'json'),
    getClientIdentity(request, deviceId),
    loadUserStores(env)
  ]);
  const gameMetrics = (metricsRaw && typeof metricsRaw === 'object') ? metricsRaw : {};

  const votes = Array.isArray(votesRaw) ? votesRaw : [];
  const comments = (commentsRaw && typeof commentsRaw === 'object') ? commentsRaw : {};
  const voteSchedule = (scheduleRaw && typeof scheduleRaw === 'object') ? scheduleRaw : null;
  const ballots = (ballotsRaw && typeof ballotsRaw === 'object') ? ballotsRaw : {};
  const modBallots = (modBallotsRaw && typeof modBallotsRaw === 'object') ? modBallotsRaw : {};

  const existingId = stores.ipIdx[ident.ipHash] || (ident.deviceId ? stores.devIdx[ident.deviceId] : '');
  const user = existingId && stores.users[existingId] ? stores.users[existingId] : null;
  const vKey = resolveVoterKey(ident, user);
  const ipKey = 'ip:' + ident.ipHash;

  // Tra ve danh sach game & mod ma IP/User nay da vote tren server (chong xoa cookie/an danh vote lai)
  const userVotedIds = [];
  Object.keys(ballots).forEach((vid) => {
    const b = ballots[vid];
    if (b && (b[vKey] || b[ipKey])) userVotedIds.push(vid);
  });

  const userModVotes = {};
  Object.keys(modBallots).forEach((mk) => {
    const b = modBallots[mk];
    if (b && (b[vKey] || b[ipKey])) userModVotes[mk] = true;
  });

  return Response.json({
    mode: 'cloud',
    votes,
    comments,
    voteSchedule,
    userVotedIds,
    userModVotes,
    gameMetrics,
    user
  });
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.ROBIN_KV) {
    return Response.json({ mode: 'local' });
  }
  let body = {};
  try { body = await request.json(); } catch (_) { return Response.json({ error: 'bad_json' }, { status: 400 }); }

  const [votesRaw, commentsRaw, scheduleRaw, ballotsRaw, modBallotsRaw, ident, stores] = await Promise.all([
    env.ROBIN_KV.get('votes', 'json'),
    env.ROBIN_KV.get('comments', 'json'),
    env.ROBIN_KV.get('vote_schedule', 'json'),
    env.ROBIN_KV.get('vote_ballots', 'json'),
    env.ROBIN_KV.get('mod_ballots', 'json'),
    getClientIdentity(request, body.deviceId || ''),
    loadUserStores(env)
  ]);

  let votes = Array.isArray(votesRaw) ? votesRaw : [];
  let comments = (commentsRaw && typeof commentsRaw === 'object') ? commentsRaw : {};
  let voteSchedule = (scheduleRaw && typeof scheduleRaw === 'object') ? scheduleRaw : null;
  const ballots = (ballotsRaw && typeof ballotsRaw === 'object') ? ballotsRaw : {};
  const modBallots = (modBallotsRaw && typeof modBallotsRaw === 'object') ? modBallotsRaw : {};

  const existingId = stores.ipIdx[ident.ipHash] || (ident.deviceId ? stores.devIdx[ident.deviceId] : '');
  const user = existingId && stores.users[existingId] ? stores.users[existingId] : null;
  const vKey = resolveVoterKey(ident, user);
  const ipKey = 'ip:' + ident.ipHash;

  const updateUserStat = async (statField, delta) => {
    if (!user) return;
    if (!user.stats) user.stats = { votes: 0, modVotes: 0, proposes: 0, comments: 0, downloads: 0 };
    user.stats[statField] = Math.max(0, (Number(user.stats[statField]) || 0) + delta);
    user.lastSeen = new Date().toISOString();
    user.device = ident.device;
    user.ipMasked = ident.ipMasked;
    stores.users[user.id] = user;
    await env.ROBIN_KV.put('users_registry', JSON.stringify(stores.users));
  };

  if (body.action === 'track_game_metric' && body.gameId) {
    const gid = String(body.gameId).slice(0, 120);
    const metric = body.metric === 'download' ? 'downloads' : 'views';
    const rawM = await env.ROBIN_KV.get('game_metrics', 'json');
    const gameMetrics = (rawM && typeof rawM === 'object') ? rawM : {};
    if (!gameMetrics[gid] || typeof gameMetrics[gid] !== 'object') {
      gameMetrics[gid] = { views: 0, downloads: 0 };
    }
    const baseVal = Math.max(0, Number(body.baseVal) || 0);
    gameMetrics[gid][metric] = Math.max(Number(gameMetrics[gid][metric]) || 0, baseVal) + 1;
    await env.ROBIN_KV.put('game_metrics', JSON.stringify(gameMetrics));
    return Response.json({ mode: 'cloud', gameMetrics });
  }

  if (body.action === 'toggle_vote' && body.voteId) {
    const vid = String(body.voteId);
    const item = votes.find((x) => x.id === vid);
    if (!item) return Response.json({ error: 'not_found', votes, comments, voteSchedule }, { status: 404 });
    if (!ballots[vid] || typeof ballots[vid] !== 'object') ballots[vid] = {};

    const already = !!(ballots[vid][vKey] || ballots[vid][ipKey]);
    let votedNow = false;
    if (already) {
      delete ballots[vid][vKey];
      delete ballots[vid][ipKey];
      item.votes = Math.max(0, (Number(item.votes) || 1) - 1);
      votedNow = false;
      await Promise.all([
        env.ROBIN_KV.put('votes', JSON.stringify(votes)),
        env.ROBIN_KV.put('vote_ballots', JSON.stringify(ballots)),
        updateUserStat('votes', -1),
        appendActivityLog(env, {
          userId: user ? user.id : ('guest_' + ident.ipHashShort),
          userName: user ? user.name : `Khách (${ident.ipMasked})`,
          userAvatar: user ? user.avatar : 'preset:guest',
          action: 'unvote_game',
          target: item.title,
          detail: `Hủy phiếu vote (còn ${item.votes} phiếu)`,
          device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
        })
      ]);
    } else {
      ballots[vid][vKey] = true;
      ballots[vid][ipKey] = true;
      item.votes = (Number(item.votes) || 0) + 1;
      votedNow = true;
      await Promise.all([
        env.ROBIN_KV.put('votes', JSON.stringify(votes)),
        env.ROBIN_KV.put('vote_ballots', JSON.stringify(ballots)),
        updateUserStat('votes', 1),
        appendActivityLog(env, {
          userId: user ? user.id : ('guest_' + ident.ipHashShort),
          userName: user ? user.name : `Khách (${ident.ipMasked})`,
          userAvatar: user ? user.avatar : 'preset:guest',
          action: 'vote_game',
          target: item.title,
          detail: `Bình chọn game (tổng ${item.votes} phiếu)`,
          device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
        })
      ]);
    }

    const userVotedIds = Object.keys(ballots).filter((id) => ballots[id] && (ballots[id][vKey] || ballots[id][ipKey]));
    return Response.json({ mode: 'cloud', votedNow, votes, comments, voteSchedule, userVotedIds });
  }

  if (body.action === 'toggle_mod_vote' && body.voteId && body.modName) {
    const vid = String(body.voteId);
    const mName = String(body.modName).slice(0, 120);
    const item = votes.find((x) => x.id === vid);
    if (!item) return Response.json({ error: 'not_found', votes, comments, voteSchedule }, { status: 404 });
    if (!item.modVotes || typeof item.modVotes !== 'object') item.modVotes = {};
    const mk = `${vid}::${mName}`;
    if (!modBallots[mk] || typeof modBallots[mk] !== 'object') modBallots[mk] = {};

    const already = !!(modBallots[mk][vKey] || modBallots[mk][ipKey]);
    let pickedNow = false;
    if (already) {
      delete modBallots[mk][vKey];
      delete modBallots[mk][ipKey];
      item.modVotes[mName] = Math.max(0, (Number(item.modVotes[mName]) || 1) - 1);
      if (item.modVotes[mName] === 0) delete item.modVotes[mName];
      pickedNow = false;
      await Promise.all([
        env.ROBIN_KV.put('votes', JSON.stringify(votes)),
        env.ROBIN_KV.put('mod_ballots', JSON.stringify(modBallots)),
        updateUserStat('modVotes', -1),
        appendActivityLog(env, {
          userId: user ? user.id : ('guest_' + ident.ipHashShort),
          userName: user ? user.name : `Khách (${ident.ipMasked})`,
          userAvatar: user ? user.avatar : 'preset:guest',
          action: 'unvote_mod',
          target: item.title,
          detail: `Bỏ chọn mod: ${mName}`,
          device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
        })
      ]);
    } else {
      modBallots[mk][vKey] = true;
      modBallots[mk][ipKey] = true;
      item.modVotes[mName] = (Number(item.modVotes[mName]) || 0) + 1;
      pickedNow = true;
      await Promise.all([
        env.ROBIN_KV.put('votes', JSON.stringify(votes)),
        env.ROBIN_KV.put('mod_ballots', JSON.stringify(modBallots)),
        updateUserStat('modVotes', 1),
        appendActivityLog(env, {
          userId: user ? user.id : ('guest_' + ident.ipHashShort),
          userName: user ? user.name : `Khách (${ident.ipMasked})`,
          userAvatar: user ? user.avatar : 'preset:guest',
          action: 'vote_mod',
          target: item.title,
          detail: `Chọn cài sẵn mod: ${mName}`,
          device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
        })
      ]);
    }

    const userModVotes = {};
    Object.keys(modBallots).forEach((k) => {
      if (modBallots[k] && (modBallots[k][vKey] || modBallots[k][ipKey])) userModVotes[k] = true;
    });
    return Response.json({ mode: 'cloud', pickedNow, votes, comments, voteSchedule, userModVotes });
  }

  if (body.action === 'propose_game' && body.item && body.item.id && body.item.title) {
    const it = body.item;
    if (user && user.name) {
      it.proposedBy = { id: user.id, name: user.name, avatar: user.avatar || 'preset:pepe' };
    }
    const dup = votes.find((x) => String(x.title || '').toLowerCase() === String(it.title || '').toLowerCase());
    if (!dup) {
      votes.unshift(it);
      votes = votes.slice(0, 200);
      if (!ballots[it.id]) ballots[it.id] = {};
      ballots[it.id][vKey] = true;
      ballots[it.id][ipKey] = true;
      if (it.modVotes && typeof it.modVotes === 'object') {
        Object.keys(it.modVotes).forEach((mName) => {
          const mk = `${it.id}::${mName}`;
          if (!modBallots[mk]) modBallots[mk] = {};
          modBallots[mk][vKey] = true;
          modBallots[mk][ipKey] = true;
        });
      }
      await Promise.all([
        env.ROBIN_KV.put('votes', JSON.stringify(votes)),
        env.ROBIN_KV.put('vote_ballots', JSON.stringify(ballots)),
        env.ROBIN_KV.put('mod_ballots', JSON.stringify(modBallots)),
        updateUserStat('proposes', 1),
        appendActivityLog(env, {
          userId: user ? user.id : ('guest_' + ident.ipHashShort),
          userName: user ? user.name : `Khách (${ident.ipMasked})`,
          userAvatar: user ? user.avatar : 'preset:guest',
          action: 'propose_game',
          target: it.title,
          detail: `Đề xuất game mới (${it.engine || 'Khác'})`,
          device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
        })
      ]);
    }
    const userVotedIds = Object.keys(ballots).filter((id) => ballots[id] && (ballots[id][vKey] || ballots[id][ipKey]));
    return Response.json({ mode: 'cloud', votes, comments, voteSchedule, userVotedIds });
  }

  if (body.action === 'sync_votes' && Array.isArray(body.votes)) {
    votes = body.votes.slice(0, 200);
    await env.ROBIN_KV.put('votes', JSON.stringify(votes));
  } else if (body.action === 'sync_schedule' && body.schedule && typeof body.schedule === 'object') {
    voteSchedule = {
      enabled: !!body.schedule.enabled,
      title: String(body.schedule.title || 'Đợt Vote Game Tiếp Theo').slice(0, 120),
      deadline: String(body.schedule.deadline || '').slice(0, 40),
      lockMode: body.schedule.lockMode === 'propose_only' ? 'propose_only' : 'both',
      manualClosed: !!body.schedule.manualClosed,
      updatedAt: new Date().toISOString()
    };
    await env.ROBIN_KV.put('vote_schedule', JSON.stringify(voteSchedule));
  } else if (body.action === 'add_comment' && body.key && body.comment) {
    if (!Array.isArray(comments[body.key])) comments[body.key] = [];
    const cmt = body.comment;
    if (user) {
      cmt.userId = user.id;
      if (!cmt.avatar) cmt.avatar = user.avatar;
    }
    comments[body.key].unshift(cmt);
    comments[body.key] = comments[body.key].slice(0, 200);
    await Promise.all([
      env.ROBIN_KV.put('comments', JSON.stringify(comments)),
      updateUserStat('comments', 1),
      appendActivityLog(env, {
        userId: user ? user.id : ('guest_' + ident.ipHashShort),
        userName: user ? user.name : (cmt.author || `Khách (${ident.ipMasked})`),
        userAvatar: user ? user.avatar : (cmt.avatar || 'preset:guest'),
        action: 'comment',
        target: cmt.targetTitle || body.key,
        targetKey: String(body.key || '').slice(0, 160),
        targetUrl: String(cmt.targetUrl || '').slice(0, 400),
        targetSource: String(cmt.targetSource || '').slice(0, 60),
        targetCatKey: String(cmt.targetCatKey || '').slice(0, 40),
        targetCover: String(cmt.targetCover || '').slice(0, 400),
        targetIsNsfw: Boolean(cmt.targetIsNsfw),
        detail: String(cmt.content || '').slice(0, 140),
        device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
      })
    ]);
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

  return Response.json({ mode: 'cloud', votes, comments, voteSchedule });
}
