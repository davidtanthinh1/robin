// Cloudflare Pages Function: /api/users
// He thong 1 IP / 1 Thiet bi = 1 Tai khoan (chong tao nhieu acc spam vote) + Nhat ky hoat dong Realtime cho Admin

export async function sha256Hex(str) {
  const data = new TextEncoder().encode(String(str || ''));
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function getClientIp(request) {
  const cf = request.headers.get('CF-Connecting-IP');
  if (cf) return cf.trim();
  const xff = request.headers.get('X-Forwarded-For');
  if (xff) return xff.split(',')[0].trim();
  return '0.0.0.0';
}

export function maskIp(ip) {
  const s = String(ip || '').trim();
  if (!s || s === '0.0.0.0') return 'Ẩn IP';
  if (s.includes('.')) {
    const parts = s.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.xxx.${parts[3]}`;
  }
  if (s.includes(':')) {
    const parts = s.split(':').filter(Boolean);
    if (parts.length >= 2) return `${parts[0]}:${parts[1]}:•••:${parts[parts.length - 1]}`;
  }
  return s.slice(0, 8) + '…';
}

export function parseDeviceSummary(ua) {
  const s = String(ua || '');
  let os = 'Thiết bị khác';
  if (/iPhone|iPad|iPod/i.test(s)) os = /iPad/i.test(s) ? 'iPad' : 'iPhone';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/Windows NT/i.test(s)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(s)) os = 'macOS';
  else if (/Linux/i.test(s)) os = 'Linux';

  let br = 'Browser';
  if (/Edg\//i.test(s)) br = 'Edge';
  else if (/OPR\/|Opera/i.test(s)) br = 'Opera';
  else if (/CocCoc/i.test(s)) br = 'Cốc Cốc';
  else if (/Chrome\//i.test(s) && !/Edg\//i.test(s)) br = 'Chrome';
  else if (/Firefox\//i.test(s)) br = 'Firefox';
  else if (/Safari\//i.test(s) && !/Chrome\//i.test(s)) br = 'Safari';
  return `${os} · ${br}`;
}

export async function getClientIdentity(request, deviceId) {
  const rawIp = getClientIp(request);
  const ipHash = await sha256Hex('robin_ip_v1::' + rawIp);
  const cleanDev = String(deviceId || '').trim().slice(0, 80);
  const ipMasked = maskIp(rawIp);
  const device = parseDeviceSummary(request.headers.get('User-Agent'));
  return { rawIp, ipHash, ipHashShort: ipHash.slice(0, 8), ipMasked, deviceId: cleanDev, device };
}

export async function loadUserStores(env) {
  const [usersRaw, ipIdxRaw, devIdxRaw] = await Promise.all([
    env.ROBIN_KV.get('users_registry', 'json'),
    env.ROBIN_KV.get('user_ip_index', 'json'),
    env.ROBIN_KV.get('user_dev_index', 'json')
  ]);
  return {
    users: (usersRaw && typeof usersRaw === 'object') ? usersRaw : {},
    ipIdx: (ipIdxRaw && typeof ipIdxRaw === 'object') ? ipIdxRaw : {},
    devIdx: (devIdxRaw && typeof devIdxRaw === 'object') ? devIdxRaw : {}
  };
}

export async function appendActivityLog(env, entry) {
  if (!env || !env.ROBIN_KV) return;
  try {
    const raw = await env.ROBIN_KV.get('activity_logs', 'json');
    const logs = Array.isArray(raw) ? raw : [];
    logs.unshift({
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      time: new Date().toISOString(),
      userId: String(entry.userId || ''),
      userName: String(entry.userName || 'Khách chưa đặt tên').slice(0, 40),
      userAvatar: String(entry.userAvatar || '').slice(0, 48000),
      action: String(entry.action || 'other').slice(0, 32),
      target: String(entry.target || '').slice(0, 140),
      ...(entry.targetKey ? { targetKey: String(entry.targetKey).slice(0, 160) } : {}),
      ...(entry.targetUrl ? { targetUrl: String(entry.targetUrl).slice(0, 400) } : {}),
      ...(entry.targetSource ? { targetSource: String(entry.targetSource).slice(0, 60) } : {}),
      ...(entry.targetCatKey ? { targetCatKey: String(entry.targetCatKey).slice(0, 40) } : {}),
      ...(entry.targetCover ? { targetCover: String(entry.targetCover).slice(0, 400) } : {}),
      ...(entry.targetIsNsfw ? { targetIsNsfw: true } : {}),
      detail: String(entry.detail || '').slice(0, 220),
      device: String(entry.device || '').slice(0, 60),
      ipMasked: String(entry.ipMasked || '').slice(0, 40),
      ipHashShort: String(entry.ipHashShort || '').slice(0, 12)
    });
    await env.ROBIN_KV.put('activity_logs', JSON.stringify(logs.slice(0, 600)));
  } catch (_) {}
}

function checkAdminAuth(request, env) {
  const pass = String((env && env.ADMIN_PASS) || '').trim();
  if (!pass) return false;
  const given = String(request.headers.get('X-Admin-Pass') || '').trim();
  return given === pass;
}

function sanitizeAvatar(av) {
  const s = String(av || '').trim();
  if (!s) return 'preset:pepe';
  if (s.startsWith('preset:') && s.length <= 32) return s;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(s) && s.length <= 48000) return s;
  return 'preset:pepe';
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.ROBIN_KV) {
    return Response.json({ mode: 'local', user: null });
  }
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || 'me';

  if (action === 'admin_dashboard') {
    if (!checkAdminAuth(request, env)) {
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
    const [usersRaw, logsRaw, reportsRaw] = await Promise.all([
      env.ROBIN_KV.get('users_registry', 'json'),
      env.ROBIN_KV.get('activity_logs', 'json'),
      env.ROBIN_KV.get('bug_reports', 'json')
    ]);
    const usersObj = (usersRaw && typeof usersRaw === 'object') ? usersRaw : {};
    const users = Object.values(usersObj).sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')));
    const logs = Array.isArray(logsRaw) ? logsRaw : [];
    const reports = Array.isArray(reportsRaw) ? reportsRaw : [];
    return Response.json({
      mode: 'cloud',
      users,
      logs,
      reports,
      totalUsers: users.length,
      totalLogs: logs.length,
      totalReports: reports.length
    });
  }

  const deviceId = url.searchParams.get('deviceId') || '';
  const ident = await getClientIdentity(request, deviceId);
  const { users, ipIdx, devIdx } = await loadUserStores(env);

  let foundId = ipIdx[ident.ipHash] || (ident.deviceId ? devIdx[ident.deviceId] : '');
  let boundBy = ipIdx[ident.ipHash] ? 'ip' : (foundId ? 'device' : '');
  const user = foundId && users[foundId] ? users[foundId] : null;

  if (user) {
    let dirtyIp = false;
    let dirtyDev = false;
    if (ident.deviceId && devIdx[ident.deviceId] !== user.id) {
      devIdx[ident.deviceId] = user.id;
      dirtyDev = true;
    }
    if (ipIdx[ident.ipHash] !== user.id) {
      ipIdx[ident.ipHash] = user.id;
      dirtyIp = true;
    }
    const lastMs = user.lastSeen ? new Date(user.lastSeen).getTime() : 0;
    const staleLastSeen = !lastMs || (Date.now() - lastMs) > (6 * 60 * 60 * 1000);
    if (dirtyIp || dirtyDev || staleLastSeen) {
      user.lastSeen = new Date().toISOString();
      user.device = ident.device;
      user.ipMasked = ident.ipMasked;
      users[user.id] = user;
      const saves = [env.ROBIN_KV.put('users_registry', JSON.stringify(users))];
      if (dirtyIp) saves.push(env.ROBIN_KV.put('user_ip_index', JSON.stringify(ipIdx)));
      if (dirtyDev) saves.push(env.ROBIN_KV.put('user_dev_index', JSON.stringify(devIdx)));
      await Promise.all(saves);
    }
  }

  return Response.json({
    mode: 'cloud',
    user,
    boundBy,
    ipMasked: ident.ipMasked,
    device: ident.device
  });
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.ROBIN_KV) {
    return Response.json({ mode: 'local' });
  }
  let body = {};
  try { body = await request.json(); } catch (_) { return Response.json({ error: 'bad_json' }, { status: 400 }); }

  const action = String(body.action || '');

  if (action === 'clear_logs') {
    if (!checkAdminAuth(request, env)) {
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
    await env.ROBIN_KV.put('activity_logs', JSON.stringify([]));
    return Response.json({ mode: 'cloud', cleared: true });
  }

  const ident = await getClientIdentity(request, body.deviceId || '');
  const { users, ipIdx, devIdx } = await loadUserStores(env);

  if (action === 'register_or_update') {
    const cleanName = String(body.name || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (cleanName.length < 2) {
      return Response.json({ error: 'Tên hiển thị cần ít nhất 2 ký tự.' }, { status: 400 });
    }
    const cleanAvatar = sanitizeAvatar(body.avatar);
    const nowIso = new Date().toISOString();

    const existingId = ipIdx[ident.ipHash] || (ident.deviceId ? devIdx[ident.deviceId] : '');
    let user = existingId && users[existingId] ? users[existingId] : null;
    let existed = !!user;

    if (user) {
      const oldName = user.name;
      const isNameChanged = cleanName !== oldName;
      const isAdminCaller = checkAdminAuth(request, env);
      const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
      if (isNameChanged && !isAdminCaller) {
        const lastCh = new Date(user.lastNameChangeAt || user.createdAt || 0).getTime();
        const elapsed = Date.now() - lastCh;
        if (lastCh > 0 && elapsed < SEVEN_DAYS_MS) {
          const remainMs = SEVEN_DAYS_MS - elapsed;
          const remainDays = Math.floor(remainMs / (24 * 60 * 60 * 1000));
          const remainHours = Math.max(1, Math.ceil((remainMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000)));
          const waitText = remainDays > 0 ? `${remainDays} ngày ${remainHours} giờ` : `${remainHours} giờ`;
          return Response.json({
            error: `Bạn chỉ được đổi tên 7 ngày 1 lần. Còn ${waitText} nữa mới đổi tên được (vẫn có thể đổi ảnh đại diện).`,
            nextNameChangeAt: new Date(lastCh + SEVEN_DAYS_MS).toISOString()
          }, { status: 429 });
        }
        user.lastNameChangeAt = nowIso;
      } else if (isNameChanged) {
        user.lastNameChangeAt = nowIso;
      }
      user.name = cleanName;
      user.avatar = cleanAvatar;
      user.lastSeen = nowIso;
      user.device = ident.device;
      user.ipMasked = ident.ipMasked;
      user.ipHashShort = ident.ipHashShort;
      users[user.id] = user;
      ipIdx[ident.ipHash] = user.id;
      if (ident.deviceId) devIdx[ident.deviceId] = user.id;
      await Promise.all([
        env.ROBIN_KV.put('users_registry', JSON.stringify(users)),
        env.ROBIN_KV.put('user_ip_index', JSON.stringify(ipIdx)),
        env.ROBIN_KV.put('user_dev_index', JSON.stringify(devIdx)),
        appendActivityLog(env, {
          userId: user.id, userName: user.name, userAvatar: user.avatar,
          action: 'update_profile',
          target: user.name,
          detail: oldName !== cleanName ? `Đổi tên từ "${oldName}" thành "${cleanName}"` : 'Cập nhật ảnh đại diện / hồ sơ',
          device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
        })
      ]);
    } else {
      const newId = 'u_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      user = {
        id: newId,
        name: cleanName,
        avatar: cleanAvatar,
        ipHash: ident.ipHash,
        ipHashShort: ident.ipHashShort,
        ipMasked: ident.ipMasked,
        device: ident.device,
        createdAt: nowIso,
        lastNameChangeAt: nowIso,
        lastSeen: nowIso,
        stats: { votes: 0, modVotes: 0, proposes: 0, comments: 0, downloads: 0 }
      };
      users[newId] = user;
      ipIdx[ident.ipHash] = newId;
      if (ident.deviceId) devIdx[ident.deviceId] = newId;
      await Promise.all([
        env.ROBIN_KV.put('users_registry', JSON.stringify(users)),
        env.ROBIN_KV.put('user_ip_index', JSON.stringify(ipIdx)),
        env.ROBIN_KV.put('user_dev_index', JSON.stringify(devIdx)),
        appendActivityLog(env, {
          userId: user.id, userName: user.name, userAvatar: user.avatar,
          action: 'register',
          target: user.name,
          detail: 'Tạo tài khoản mới (gắn cố định 1 IP / 1 thiết bị)',
          device: ident.device, ipMasked: ident.ipMasked, ipHashShort: ident.ipHashShort
        })
      ]);
    }

    return Response.json({
      mode: 'cloud',
      user,
      existed,
      message: existed
        ? `Đã cập nhật hồ sơ "${user.name}" (thiết bị/IP này đã gắn cố định 1 tài khoản duy nhất).`
        : `Chào mừng "${user.name}"! Tài khoản đã được tạo và liên kết với thiết bị của bạn.`
    });
  }

  if (action === 'log_activity') {
    const existingId = ipIdx[ident.ipHash] || (ident.deviceId ? devIdx[ident.deviceId] : '');
    const user = existingId && users[existingId] ? users[existingId] : null;
    const act = String(body.act || 'visit').slice(0, 32);
    const target = String(body.target || '').slice(0, 140);
    const detail = String(body.detail || '').slice(0, 220);

    if (user) {
      user.lastSeen = new Date().toISOString();
      user.device = ident.device;
      user.ipMasked = ident.ipMasked;
      if (!user.stats) user.stats = { votes: 0, modVotes: 0, proposes: 0, comments: 0, downloads: 0 };
      if (act === 'download_click') user.stats.downloads = (user.stats.downloads || 0) + 1;
      users[user.id] = user;
      await env.ROBIN_KV.put('users_registry', JSON.stringify(users));
    }

    await appendActivityLog(env, {
      userId: user ? user.id : ('guest_' + ident.ipHashShort),
      userName: user ? user.name : `Khách (${ident.ipMasked})`,
      userAvatar: user ? user.avatar : 'preset:guest',
      action: act,
      target,
      detail,
      device: ident.device,
      ipMasked: ident.ipMasked,
      ipHashShort: ident.ipHashShort
    });
    return Response.json({ mode: 'cloud', ok: true });
  }

  if (action === 'submit_bug_report') {
    const existingId = ipIdx[ident.ipHash] || (ident.deviceId ? devIdx[ident.deviceId] : '');
    const user = existingId && users[existingId] ? users[existingId] : null;
    const gameId = String(body.gameId || '').slice(0, 120);
    const gameTitle = String(body.gameTitle || 'Game chưa rõ').slice(0, 140);
    const allowedCats = ['font', 'crash', 'bug', 'update'];
    const category = allowedCats.includes(body.category) ? body.category : 'bug';
    const description = String(body.description || '').trim().slice(0, 1200);
    if (!description) {
      return Response.json({ error: 'Vui lòng mô tả ngắn gọn lỗi hoặc bản cập nhật.' }, { status: 400 });
    }
    const rawImgs = Array.isArray(body.images) ? body.images.slice(0, 3) : [];
    const cleanImgs = rawImgs.filter((im) => typeof im === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(im) && im.length <= 220000);

    const catLabels = {
      font: 'Lỗi Font / Ô vuông',
      crash: 'Crash / Văng game',
      bug: 'Lỗi Bug / Dịch sót',
      update: 'Báo bản cập nhật mới'
    };

    const rawRep = await env.ROBIN_KV.get('bug_reports', 'json');
    const reports = Array.isArray(rawRep) ? rawRep : [];
    const report = {
      id: 'bug_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      time: new Date().toISOString(),
      status: 'new',
      gameId,
      gameTitle,
      category,
      description,
      images: cleanImgs,
      userId: user ? user.id : ('guest_' + ident.ipHashShort),
      userName: user ? user.name : `Khách (${ident.ipMasked})`,
      userAvatar: user ? user.avatar : 'preset:guest',
      device: ident.device,
      ipMasked: ident.ipMasked
    };
    reports.unshift(report);
    await Promise.all([
      env.ROBIN_KV.put('bug_reports', JSON.stringify(reports.slice(0, 200))),
      appendActivityLog(env, {
        userId: report.userId,
        userName: report.userName,
        userAvatar: report.userAvatar,
        action: 'bug_report',
        target: gameTitle,
        detail: `[${catLabels[category]}] ${description.slice(0, 130)}${cleanImgs.length ? ` (kèm ${cleanImgs.length} ảnh)` : ''}`,
        device: ident.device,
        ipMasked: ident.ipMasked,
        ipHashShort: ident.ipHashShort
      })
    ]);
    return Response.json({ mode: 'cloud', ok: true, reportId: report.id });
  }

  if (action === 'update_bug_report') {
    if (!checkAdminAuth(request, env)) {
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
    const rid = String(body.reportId || '');
    const rawRep = await env.ROBIN_KV.get('bug_reports', 'json');
    let reports = Array.isArray(rawRep) ? rawRep : [];
    if (body.delete) {
      reports = reports.filter((r) => r.id !== rid);
    } else {
      const target = reports.find((r) => r.id === rid);
      if (target && ['new', 'fixing', 'fixed'].includes(body.status)) {
        target.status = body.status;
      }
    }
    await env.ROBIN_KV.put('bug_reports', JSON.stringify(reports));
    return Response.json({ mode: 'cloud', ok: true, reports });
  }

  return Response.json({ error: 'unknown_action' }, { status: 400 });
}
