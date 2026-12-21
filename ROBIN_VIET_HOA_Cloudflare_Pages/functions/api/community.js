// Cloudflare Pages Function: /api/community
// Dong bo Vote Game, Lich Chot Vote, Binh Luan & Danh Gia 1-5 Sao bang Cloudflare KV (ROBIN_KV)
// Tich hop chong spam vote (1 IP / 1 Thiet bi = 1 phieu/game) va ghi Nhat ky hoat dong cho Admin
import { getClientIdentity, loadUserStores, appendActivityLog } from './users.js';

function resolveVoterKey(ident, user) {
  return user && user.id ? user.id : ('ip:' + ident.ipHash);
}

const CHAT_ROOMS = ['chung', 'bao-loi', 'khu-18'];
function normChatStore(raw) {
  const base = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  return {
    chung: Array.isArray(base.chung) ? base.chung : [],
    'bao-loi': Array.isArray(base['bao-loi']) ? base['bao-loi'] : [],
    'khu-18': Array.isArray(base['khu-18']) ? base['khu-18'] : []
  };
}

function hydrateChatAvatars(list, usersMap) {
  if (!Array.isArray(list) || !usersMap || typeof usersMap !== 'object') return list;
  const byId = new Map();
  const byName = new Map();
  Object.values(usersMap).forEach((u) => {
    if (!u || !u.avatar) return;
    if (u.id) byId.set(String(u.id), u.avatar);
    if (u.name) byName.set(String(u.name).trim().toLowerCase(), u.avatar);
  });
  return list.map((m) => {
    if (!m || typeof m !== 'object') return m;
    const liveAv = (m.userId && byId.get(String(m.userId)))
      || (m.author && byName.get(String(m.author).trim().toLowerCase()))
      || '';
    const curAv = String(m.avatar || '');
    const isBrokenCur = curAv.startsWith('data:image/') && curAv.length <= 350;
    if (liveAv && (isBrokenCur || !curAv || curAv !== liveAv)) {
      return { ...m, avatar: liveAv };
    }
    return m;
  });
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.ROBIN_KV) {
    return Response.json({ mode: 'local' });
  }
  const url = new URL(request.url);
  const deviceId = url.searchParams.get('deviceId') || '';

  if (url.searchParams.get('chat') === '1') {
    const reqRoom = CHAT_ROOMS.includes(url.searchParams.get('room')) ? url.searchParams.get('room') : 'chung';
    const [chatRaw, chatUserStores] = await Promise.all([
      env.ROBIN_KV.get('community_chat_v1', 'json'),
      loadUserStores(env)
    ]);
    const chatStore = normChatStore(chatRaw);
    return Response.json({
      mode: 'cloud',
      room: reqRoom,
      messages: hydrateChatAvatars(chatStore[reqRoom].slice(-120), chatUserStores && chatUserStores.users),
      counts: {
        chung: chatStore.chung.length,
        'bao-loi': chatStore['bao-loi'].length,
        'khu-18': chatStore['khu-18'].length
      }
    }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const [votesRaw, commentsRaw, scheduleRaw, ballotsRaw, modBallotsRaw, metricsRaw, chatRaw, ident, stores] = await Promise.all([
    env.ROBIN_KV.get('votes', 'json'),
    env.ROBIN_KV.get('comments', 'json'),
    env.ROBIN_KV.get('vote_schedule', 'json'),
    env.ROBIN_KV.get('vote_ballots', 'json'),
    env.ROBIN_KV.get('mod_ballots', 'json'),
    env.ROBIN_KV.get('game_metrics', 'json'),
    env.ROBIN_KV.get('community_chat_v1', 'json'),
    getClientIdentity(request, deviceId),
    loadUserStores(env)
  ]);
  const chatStore = normChatStore(chatRaw);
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
    chat: {
      chung: hydrateChatAvatars(chatStore.chung.slice(-60), stores && stores.users),
      'bao-loi': hydrateChatAvatars(chatStore['bao-loi'].slice(-60), stores && stores.users),
      'khu-18': hydrateChatAvatars(chatStore['khu-18'].slice(-60), stores && stores.users)
    },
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

  if (body.action === 'chat_send' || body.action === 'chat_like' || body.action === 'chat_react' || body.action === 'chat_delete') {
    const room = CHAT_ROOMS.includes(body.room) ? body.room : 'chung';
    const chatStore = normChatStore(await env.ROBIN_KV.get('community_chat_v1', 'json'));
    const adminPass = request.headers.get('X-Admin-Pass') || '';
    const isAdmin = !!(env.ADMIN_PASS && adminPass && adminPass === env.ADMIN_PASS);

    if (body.action === 'chat_send') {
      const text = String(body.content || '').trim().slice(0, 600);
      const rawAtts = Array.isArray(body.attachments) ? body.attachments.slice(0, 4) : [];
      const attachments = [];
      for (const att of rawAtts) {
        if (!att || typeof att !== 'object') continue;
        const kind = att.type === 'image' ? 'image' : (att.type === 'file' ? 'file' : '');
        const data = String(att.data || '').trim();
        if (!kind || !data) continue;
        if (kind === 'image') {
          const isDataImg = /^data:image\//i.test(data) && data.length <= 650000;
          const isHttpImg = /^https?:\/\//i.test(data) && data.length <= 1000;
          if (!isDataImg && !isHttpImg) continue;
          attachments.push({
            type: 'image',
            name: String(att.name || 'image.jpg').trim().slice(0, 80),
            data
          });
        } else if (kind === 'file') {
          if (!/^data:/i.test(data) || data.length > 1800000) continue;
          attachments.push({
            type: 'file',
            name: String(att.name || 'tep-dinh-kem').trim().slice(0, 100),
            size: Math.max(0, Math.min(2000000, Number(att.size) || 0)),
            mime: String(att.mime || 'application/octet-stream').trim().slice(0, 100),
            data
          });
        }
      }
      if (!text && !attachments.length) return Response.json({ error: 'empty_message' }, { status: 400 });
      const author = String((user && user.name) || body.author || 'Game thủ').trim().slice(0, 40) || 'Game thủ';
      const rawAv = String((user && user.avatar) || body.avatar || 'preset:pepe').trim();
      const avatar = rawAv.startsWith('data:image/')
        ? (rawAv.length <= 120000 ? rawAv : 'preset:pepe')
        : rawAv.slice(0, 300);
      const replyTo = (body.replyTo && typeof body.replyTo === 'object' && body.replyTo.id) ? {
        id: String(body.replyTo.id).slice(0, 60),
        author: String(body.replyTo.author || '').slice(0, 40),
        preview: String(body.replyTo.preview || '').slice(0, 120)
      } : null;
      const msg = {
        id: 'cm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        room,
        userId: user ? user.id : ('guest_' + ident.ipHashShort),
        ipHashShort: ident.ipHashShort,
        author,
        avatar,
        isAdmin,
        content: text,
        ...(attachments.length ? { attachments } : {}),
        replyTo,
        likes: 0,
        createdAt: new Date().toISOString()
      };
      chatStore[room].push(msg);
      if (chatStore[room].length > 150) chatStore[room] = chatStore[room].slice(-150);
      // Keep KV payload compact (< 8MB) by trimming oldest attachments if needed
      let serializedChat = JSON.stringify(chatStore);
      if (serializedChat.length > 8000000) {
        outerTrim:
        for (const rk of CHAT_ROOMS) {
          const list = Array.isArray(chatStore[rk]) ? chatStore[rk] : [];
          for (let i = 0; i < list.length - 5; i++) {
            if (list[i] && Array.isArray(list[i].attachments) && list[i].attachments.length) {
              delete list[i].attachments;
              serializedChat = JSON.stringify(chatStore);
              if (serializedChat.length <= 7500000) break outerTrim;
            }
          }
        }
      }
      const attSummary = attachments.length
        ? `[Đính kèm ${attachments.length} ${attachments.every((a) => a.type === 'image') ? 'ảnh' : 'tệp/ảnh'}]`
        : '';
      await Promise.all([
        env.ROBIN_KV.put('community_chat_v1', serializedChat),
        updateUserStat('comments', 1),
        appendActivityLog(env, {
          userId: msg.userId,
          userName: author,
          userAvatar: avatar,
          action: 'chat_message',
          target: `Chat #${room}`,
          detail: (text ? text : attSummary).slice(0, 140),
          device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
        })
      ]);
      return Response.json({ mode: 'cloud', room, message: msg, messages: hydrateChatAvatars(chatStore[room].slice(-120), stores && stores.users) });
    }

    if (body.action === 'chat_like' && body.id) {
      const target = chatStore[room].find((m) => m && m.id === body.id);
      if (target) {
        target.likes = (Number(target.likes) || 0) + 1;
        await env.ROBIN_KV.put('community_chat_v1', JSON.stringify(chatStore));
      }
      return Response.json({ mode: 'cloud', room, messages: hydrateChatAvatars(chatStore[room].slice(-120), stores && stores.users) });
    }

    if (body.action === 'chat_react' && body.id) {
      const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '🔥', '😮', '😢', '🎉'];
      const emoji = ALLOWED_REACTIONS.includes(String(body.emoji || '')) ? String(body.emoji) : '👍';
      const target = chatStore[room].find((m) => m && m.id === body.id);
      if (target) {
        if (!target.reactions || typeof target.reactions !== 'object') target.reactions = {};
        if (!target.reactBy || typeof target.reactBy !== 'object') target.reactBy = {};
        if (!Array.isArray(target.reactBy[emoji])) target.reactBy[emoji] = [];
        const actorKey = user ? ('u:' + user.id) : ('ip:' + ident.ipHashShort);
        const idx = target.reactBy[emoji].indexOf(actorKey);
        if (idx >= 0) {
          target.reactBy[emoji].splice(idx, 1);
          target.reactions[emoji] = Math.max(0, (Number(target.reactions[emoji]) || target.reactBy[emoji].length + 1) - 1);
          if (target.reactions[emoji] <= 0) delete target.reactions[emoji];
        } else {
          target.reactBy[emoji].push(actorKey);
          if (target.reactBy[emoji].length > 500) target.reactBy[emoji] = target.reactBy[emoji].slice(-500);
          target.reactions[emoji] = Math.max(target.reactBy[emoji].length, (Number(target.reactions[emoji]) || 0) + 1);
        }
        await env.ROBIN_KV.put('community_chat_v1', JSON.stringify(chatStore));
      }
      return Response.json({ mode: 'cloud', room, messages: hydrateChatAvatars(chatStore[room].slice(-120), stores && stores.users) });
    }

    if (body.action === 'chat_delete' && body.id) {
      const target = chatStore[room].find((m) => m && m.id === body.id);
      const canDel = isAdmin || (target && ((user && target.userId === user.id) || target.ipHashShort === ident.ipHashShort));
      if (target && canDel) {
        chatStore[room] = chatStore[room].filter((m) => m && m.id !== body.id);
        await env.ROBIN_KV.put('community_chat_v1', JSON.stringify(chatStore));
      }
      return Response.json({ mode: 'cloud', room, messages: hydrateChatAvatars(chatStore[room].slice(-120), stores && stores.users) });
    }
  }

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

  if (body.action === 'admin_set_game_metrics' && body.gameId) {
    const adminPass = request.headers.get('X-Admin-Pass') || '';
    if (!env.ADMIN_PASS || adminPass !== env.ADMIN_PASS) {
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
    const gid = String(body.gameId).slice(0, 120);
    const rawM = await env.ROBIN_KV.get('game_metrics', 'json');
    const gameMetrics = (rawM && typeof rawM === 'object') ? rawM : {};
    if (!gameMetrics[gid] || typeof gameMetrics[gid] !== 'object') {
      gameMetrics[gid] = { views: 0, downloads: 0 };
    }
    if (body.downloads !== undefined && body.downloads !== null) {
      gameMetrics[gid].downloads = Math.max(0, parseInt(body.downloads, 10) || 0);
    }
    if (body.views !== undefined && body.views !== null) {
      gameMetrics[gid].views = Math.max(0, parseInt(body.views, 10) || 0);
    }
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
    const prevById = new Map((votes || []).filter((x) => x && x.id).map((x) => [x.id, x]));
    const nowIso = new Date().toISOString();
    votes = body.votes.slice(0, 200).map((it) => {
      if (!it || typeof it !== 'object') return it;
      const prev = prevById.get(it.id);
      const prevSt = (prev && prev.status) || 'voting';
      const nextSt = it.status || 'voting';
      if (prev && nextSt !== prevSt) {
        return { ...it, statusUpdatedAt: nowIso };
      }
      if (!it.statusUpdatedAt && prev && prev.statusUpdatedAt) {
        return { ...it, statusUpdatedAt: prev.statusUpdatedAt };
      }
      return it;
    });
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
