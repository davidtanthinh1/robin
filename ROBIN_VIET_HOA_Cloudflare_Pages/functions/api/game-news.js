// Cloudflare Pages Function: /api/game-news?mode=sfw|nsfw
// Nguon tin game uy tin, khong rac/clickbait, tach rieng che do Thuong (SFW) va Khu 18+ (NSFW):
// - SFW: Vietgame.asia RSS (tieng Viet 100%, PC/Console/AAA/Lich Phat Hanh) + Steam Official VN (Sap ra mat & Moi phat hanh) + VNDB (Visual Novel sach moi ra mat)
// - NSFW: F95Zone Live Latest Updates (dung env.F95_COOKIE neu co) + VNDB Live 18+ Releases

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

const toProxy = (u) => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('/api/img-proxy?')) return u;
  return `/api/img-proxy?url=${encodeURIComponent(u)}`;
};

const decodeEntities = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&amp;/g, '&')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&#0*39;|&apos;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/&mdash;|&#8212;/g, '—')
  .replace(/&ndash;|&#8211;/g, '–')
  .replace(/&nbsp;/g, ' ')
  .replace(/&#8203;/g, '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .trim();

const stripHtml = (html) => decodeEntities(
  String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
);

const fmtDateVi = (raw) => {
  if (!raw) return '';
  const d = new Date(raw);
  if (!isNaN(d.getTime())) {
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  return String(raw).trim();
};

const normF95Url = (u) => {
  if (!u || typeof u !== 'string') return '';
  if (u.startsWith('http://') || u.startsWith('https://')) {
    return u.replace(/https?:\/\/preview\.f95zone\.to\//i, 'https://attachments.f95zone.to/').replace('/thumb/', '/');
  }
  if (u.startsWith('//')) return 'https:' + u;
  return 'https://attachments.f95zone.to' + (u.startsWith('/') ? u : '/' + u);
};

async function fetchWithTimeout(url, opts = {}, ms = 4500) {
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(tm);
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const mode = (url.searchParams.get('mode') || 'sfw').toLowerCase() === 'nsfw' ? 'nsfw' : 'sfw';
  const items = [];

  if (mode === 'sfw') {
    const tasks = [];

    // 1. Vietgame.asia RSS (tieng Viet 100%, chuyen PC/Console/AAA/Indie & Lich Phat Hanh)
    tasks.push((async () => {
      try {
        const r = await fetchWithTimeout('https://vietgame.asia/feed/', {
          headers: { 'User-Agent': UA, 'Accept': 'application/rss+xml, application/xml, text/xml' }
        }, 4500);
        if (!r || !r.ok) return;
        const xml = await r.text();
        const itemRe = /<item>([\s\S]*?)<\/item>/gi;
        let m;
        let cnt = 0;
        while ((m = itemRe.exec(xml)) !== null && cnt < 14) {
          const block = m[1];
          const getTag = (tag) => {
            const tm = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
            return tm ? tm[1] : '';
          };
          const title = stripHtml(getTag('title'));
          const link = stripHtml(getTag('link'));
          if (!title || !link) continue;
          const pubDate = getTag('pubDate');
          const descRaw = getTag('description') || getTag('content:encoded');
          const contentRaw = getTag('content:encoded') || descRaw;
          let cover = '';
          const mediaM = block.match(/<(?:media:content|enclosure)[^>]+url="([^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i);
          if (mediaM) cover = mediaM[1];
          if (!cover) {
            const imgM = contentRaw.match(/<img[^>]+src="([^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/i);
            if (imgM) cover = imgM[1];
          }
          const cats = [...block.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)].map((x) => stripHtml(x[1])).filter(Boolean);
          const isCalendar = cats.some((c) => /lịch phát hành/i.test(c)) || /lịch phát hành|game .* mới tháng/i.test(title);
          const excerpt = stripHtml(descRaw).replace(/The post .* appeared first on .*/i, '').slice(0, 220);
          items.push({
            id: 'vg-' + cnt + '-' + Math.abs(title.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)),
            title,
            url: link,
            cover: cover ? toProxy(cover) : '',
            date: fmtDateVi(pubDate),
            ts: pubDate ? (new Date(pubDate).getTime() || 0) : 0,
            excerpt: excerpt || 'Tin game PC/Console mới nhất từ Vietgame.asia.',
            source: isCalendar ? 'Vietgame · Lịch Ra Mắt' : 'Vietgame.asia',
            catKey: 'vietgame',
            badge: isCalendar ? 'Lịch Phát Hành' : (cats[0] || 'Tin Game VN'),
            isNsfw: false,
            isGameRelease: false
          });
          cnt++;
        }
      } catch (_) {}
    })());

    // 2. Steam Official Featured (Sap ra mat & Moi phat hanh noi bat — tieng Viet, gia VND)
    tasks.push((async () => {
      try {
        const r = await fetchWithTimeout('https://store.steampowered.com/api/featuredcategories/?cc=VN&l=vietnamese', {
          headers: { 'User-Agent': UA, 'Accept': 'application/json' }
        }, 4000);
        if (!r || !r.ok) return;
        const d = await r.json();
        const buckets = [
          { list: (d && d.coming_soon && d.coming_soon.items) || [], label: 'Sắp ra mắt trên Steam', badge: 'Sắp ra mắt' },
          { list: (d && d.new_releases && d.new_releases.items) || [], label: 'Mới phát hành trên Steam', badge: 'Mới ra mắt' }
        ];
        const seenIds = new Set();
        for (const bk of buckets) {
          for (const g of bk.list.slice(0, 6)) {
            if (!g || !g.id || !g.name || seenIds.has(g.id)) continue;
            seenIds.add(g.id);
            const cover = g.large_capsule_image || g.header_image || `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${g.id}/header.jpg`;
            const priceStr = g.final_price > 0
              ? `${Math.round(g.final_price / 100).toLocaleString('vi-VN')}₫${g.discount_percent > 0 ? ` (-${g.discount_percent}%)` : ''}`
              : (g.discounted ? 'Đang giảm giá' : 'Chưa công bố giá / Miễn phí');
            items.push({
              id: 'steam-' + g.id,
              title: g.name,
              gameTitle: g.name,
              url: `https://store.steampowered.com/app/${g.id}/`,
              cover: toProxy(cover),
              date: bk.badge,
              ts: Date.now() - seenIds.size * 1000,
              excerpt: `${bk.label} · Giá Steam VN: ${priceStr}. Hỗ trợ PC (Windows${g.mac_available ? '/Mac' : ''}${g.linux_available ? '/Linux' : ''}).`,
              source: 'Steam Mới',
              catKey: 'steam_new',
              badge: bk.badge,
              isNsfw: false,
              isGameRelease: true
            });
          }
        }
      } catch (_) {}
    })());

    // 3. VNDB Live — Visual Novel sach moi ra mat (khong 18+)
    tasks.push((async () => {
      try {
        const now = new Date();
        const todayIso = now.toISOString().slice(0, 10);
        const r = await fetchWithTimeout('https://api.vndb.org/kana/vn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
          body: JSON.stringify({
            filters: ['and', ['released', '<=', todayIso], ['released', '>=', '2025-01-01'], ['votecount', '>=', 15]],
            fields: 'id,title,released,rating,votecount,image.url,image.sexual,image.violence,developers.name,description',
            sort: 'released',
            reverse: true,
            results: 16
          })
        }, 4000);
        if (!r || !r.ok) return;
        const d = await r.json();
        const rows = (d && Array.isArray(d.results)) ? d.results : [];
        let cnt = 0;
        for (const vn of rows) {
          if (!vn || !vn.title) continue;
          if (vn.image && (Number(vn.image.sexual) >= 0.5 || Number(vn.image.violence) >= 1.5)) continue;
          const dev = (Array.isArray(vn.developers) && vn.developers.length) ? vn.developers.map((x) => x.name).filter(Boolean).slice(0, 2).join(', ') : 'Visual Novel';
          const star5 = vn.rating ? Math.min(5, Math.round((Number(vn.rating) / 20) * 10) / 10) : 0;
          const cleanDesc = String(vn.description || '').replace(/\[\/?[a-z]+(?:=[^\]]+)?\]/gi, '').replace(/\s+/g, ' ').trim();
          items.push({
            id: 'vndb-sfw-' + vn.id,
            title: vn.title,
            gameTitle: vn.title,
            url: `https://vndb.org/${vn.id}`,
            cover: (vn.image && vn.image.url) ? toProxy(vn.image.url) : '',
            date: fmtDateVi(vn.released),
            ts: vn.released ? (new Date(vn.released).getTime() || 0) : 0,
            excerpt: `Visual Novel mới phát hành bởi ${dev}${star5 ? ` · ★ ${star5.toFixed(1)}/5 VNDB` : ''}. ${cleanDesc.slice(0, 140)}`,
            source: 'VNDB · Visual Novel',
            catKey: 'vn_new',
            badge: star5 ? `★ ${star5.toFixed(1)}/5 VNDB` : 'VN Mới',
            isNsfw: false,
            isGameRelease: true
          });
          cnt++;
          if (cnt >= 8) break;
        }
      } catch (_) {}
    })());

    await Promise.allSettled(tasks);
  } else {
    // MODE = NSFW (Khu 18+ rieng biet: F95Zone Latest Updates + VNDB 18+ Releases)
    const tasks = [];

    // 1. F95Zone Live Latest Updated 18+ Games
    if (env && env.F95_COOKIE) {
      tasks.push((async () => {
        try {
          const cookieVal = String(env.F95_COOKIE).includes('=') ? String(env.F95_COOKIE).trim() : `xf_user=${String(env.F95_COOKIE).trim()}`;
          const r = await fetchWithTimeout('https://f95zone.to/sam/latest_alpha/latest_data.php?cmd=list&cat=games&sort=date&rows=18', {
            headers: {
              'User-Agent': UA,
              'Accept': 'application/json',
              'Referer': 'https://f95zone.to/sam/latest_alpha/',
              'Cookie': cookieVal
            }
          }, 4500);
          if (!r || !r.ok) return;
          const d = await r.json();
          const rows = (d && d.msg && Array.isArray(d.msg.data)) ? d.msg.data : [];
          for (const g of rows.slice(0, 16)) {
            if (!g || !g.title) continue;
            const cover = normF95Url(g.cover || '');
            const rating = Number(g.rating) ? Math.min(5, Math.round(Number(g.rating) * 10) / 10) : 0;
            const likes = Number(g.likes) || 0;
            const ver = g.version ? String(g.version).trim() : '';
            const dev = g.creator ? String(g.creator).trim() : 'F95Zone Dev';
            items.push({
              id: 'f95-' + (g.thread_id || Math.random().toString(36).slice(2)),
              title: ver ? `${g.title} (${ver})` : g.title,
              gameTitle: g.title,
              url: g.thread_id ? `https://f95zone.to/threads/${g.thread_id}/` : 'https://f95zone.to/sam/latest_alpha/',
              cover: cover ? toProxy(cover) : '',
              date: g.date ? String(g.date).trim() : 'Mới cập nhật',
              ts: Date.now() - items.length * 1000,
              excerpt: `Phát triển bởi ${dev}${ver ? ` · Bản mới: ${ver}` : ''}${rating ? ` · ★ ${rating.toFixed(1)}/5 F95` : ''}${likes ? ` · ${likes.toLocaleString('en-US')} lượt thích` : ''}.`,
              source: 'F95Zone Live',
              catKey: 'f95_new',
              badge: ver || 'Mới cập nhật',
              isNsfw: true,
              isGameRelease: true
            });
          }
        } catch (_) {}
      })());
    }

    // 2. VNDB Live 18+ Releases (Visual Novel 18+ moi phat hanh)
    tasks.push((async () => {
      try {
        const todayIso = new Date().toISOString().slice(0, 10);
        const r = await fetchWithTimeout('https://api.vndb.org/kana/vn', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
          body: JSON.stringify({
            filters: ['and', ['released', '<=', todayIso], ['released', '>=', '2025-01-01'], ['votecount', '>=', 10]],
            fields: 'id,title,released,rating,votecount,image.url,image.sexual,developers.name,description',
            sort: 'released',
            reverse: true,
            results: 24
          })
        }, 4000);
        if (!r || !r.ok) return;
        const d = await r.json();
        const rows = (d && Array.isArray(d.results)) ? d.results : [];
        let cnt = 0;
        for (const vn of rows) {
          if (!vn || !vn.title) continue;
          if (!vn.image || Number(vn.image.sexual) < 0.5) continue;
          const dev = (Array.isArray(vn.developers) && vn.developers.length) ? vn.developers.map((x) => x.name).filter(Boolean).slice(0, 2).join(', ') : 'VNDB 18+';
          const star5 = vn.rating ? Math.min(5, Math.round((Number(vn.rating) / 20) * 10) / 10) : 0;
          const cleanDesc = String(vn.description || '').replace(/\[\/?[a-z]+(?:=[^\]]+)?\]/gi, '').replace(/\s+/g, ' ').trim();
          items.push({
            id: 'vndb-nsfw-' + vn.id,
            title: vn.title,
            gameTitle: vn.title,
            url: `https://vndb.org/${vn.id}`,
            cover: (vn.image && vn.image.url) ? toProxy(vn.image.url) : '',
            date: fmtDateVi(vn.released),
            ts: vn.released ? (new Date(vn.released).getTime() || 0) : 0,
            excerpt: `Visual Novel 18+ mới phát hành bởi ${dev}${star5 ? ` · ★ ${star5.toFixed(1)}/5 VNDB` : ''}. ${cleanDesc.slice(0, 140)}`,
            source: 'VNDB 18+',
            catKey: 'vndb_18',
            badge: star5 ? `★ ${star5.toFixed(1)}/5 VNDB` : 'VN 18+ Mới',
            isNsfw: true,
            isGameRelease: true
          });
          cnt++;
          if (cnt >= 12) break;
        }
      } catch (_) {}
    })());

    // 3. DLsite R18 (Maniax / Ecchi-Eng — Game RPG Maker, Unity, Doujin 18+ Nhat Ban nhanh so 1)
    tasks.push((async () => {
      try {
        const dlFeeds = [
          'https://www.dlsite.com/ecchi-eng/new/=/rss',
          'https://www.dlsite.com/maniax/new/=/rss'
        ];
        let xml = '';
        for (const fUrl of dlFeeds) {
          const r = await fetchWithTimeout(fUrl, {
            headers: { 'User-Agent': UA, 'Accept': 'application/rss+xml, application/xml, text/xml' }
          }, 4000).catch(() => null);
          if (r && r.ok) {
            const txt = await r.text();
            if (txt && txt.includes('<item')) { xml = txt; break; }
          }
        }
        if (!xml) return;
        const itemRe = /<item[^>]*>([\s\S]*?)<\/item>/gi;
        let m;
        let cnt = 0;
        while ((m = itemRe.exec(xml)) !== null && cnt < 10) {
          const block = m[1];
          const getTag = (tag) => {
            const tm = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
            return tm ? tm[1] : '';
          };
          const title = stripHtml(getTag('title'));
          const link = stripHtml(getTag('link'));
          if (!title || !link) continue;
          const pubDate = getTag('dc:date') || getTag('pubDate');
          const descRaw = getTag('description') || getTag('content:encoded');
          let cover = '';
          const imgM = descRaw.match(/<img[^>]+src="([^"]+)"/i) || block.match(/https?:\/\/img\.dlsite\.jp\/[^"'\s<>]+\.(?:jpg|jpeg|png|webp)/i);
          if (imgM) cover = imgM[1] || imgM[0];
          if (cover.startsWith('//')) cover = 'https:' + cover;
          const cleanTitle = title.replace(/\s*\[[^\]]+\]\s*$/g, '').trim() || title;
          items.push({
            id: 'dlsite-' + cnt + '-' + Math.abs(title.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)),
            title,
            gameTitle: cleanTitle,
            url: link,
            cover: cover ? toProxy(cover) : '',
            date: fmtDateVi(pubDate) || 'Mới phát hành',
            ts: pubDate ? (new Date(pubDate).getTime() || 0) : 0,
            excerpt: stripHtml(descRaw).slice(0, 180) || 'Tựa game Doujin / RPG Maker / Unity 18+ mới phát hành trên DLsite R18.',
            source: 'DLsite R18',
            catKey: 'dlsite_18',
            badge: 'DLsite Mới',
            isNsfw: true,
            isGameRelease: true
          });
          cnt++;
        }
      } catch (_) {}
    })());

    // 4. Steam 18+ (New Releases loc tag 12095 Sexual Content / Adult Only — Shiravune, Kagura, Mango Party...)
    tasks.push((async () => {
      try {
        const r = await fetchWithTimeout(
          'https://store.steampowered.com/search/results/?query&start=0&count=14&dynamic_data=&sort_by=Released_DESC&category1=998&tags=12095&infinite=1&cc=VN&l=vietnamese',
          { headers: { 'User-Agent': UA, 'Accept': 'application/json' } },
          4000
        );
        if (!r || !r.ok) return;
        const d = await r.json();
        const htmlStr = (d && d.results_html) || '';
        const blockRe = /<a[^>]+data-ds-appid="(\d+)(?:,\d+)*"[^>]*>[\s\S]*?<\/a>/gi;
        let m;
        let cnt = 0;
        while ((m = blockRe.exec(htmlStr)) !== null && cnt < 10) {
          const aid = m[1];
          const block = m[0];
          const tm = block.match(/<span class="title">([\s\S]*?)<\/span>/i);
          if (!tm) continue;
          const tName = stripHtml(tm[1]);
          if (!tName) continue;
          const rm = block.match(/<div class="col search_released[^>]*>([\s\S]*?)<\/div>/i);
          const relRaw = rm ? stripHtml(rm[1]) : 'Mới ra mắt';
          const revM = block.match(/data-tooltip-html="([^"]+)"/i);
          const pctM = revM && revM[1].match(/(\d+)%/);
          items.push({
            id: 'steam18-' + aid,
            title: tName,
            gameTitle: tName,
            url: `https://store.steampowered.com/app/${aid}/`,
            cover: toProxy(`https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${aid}/header.jpg`),
            date: relRaw || 'Mới ra mắt',
            ts: Date.now() - cnt * 2000,
            excerpt: `Game 18+ mới phát hành trên Steam${pctM ? ` · ${pctM[1]}% đánh giá tích cực` : ''}. Hỗ trợ tải trực tiếp trên Steam Store.`,
            source: 'Steam 18+',
            catKey: 'steam_18',
            badge: pctM ? `${pctM[1]}% Tích cực` : 'Steam 18+',
            isNsfw: true,
            isGameRelease: true
          });
          cnt++;
        }
      } catch (_) {}
    })());

    // 5. Itch.io NSFW Newest RSS (Game Ren'Py / Indie 18+ chinh chu tu Dev)
    tasks.push((async () => {
      try {
        const r = await fetchWithTimeout('https://itch.io/games/newest/nsfw.xml', {
          headers: { 'User-Agent': UA, 'Accept': 'application/rss+xml, application/xml, text/xml' }
        }, 4000);
        if (!r || !r.ok) return;
        const xml = await r.text();
        const itemRe = /<item>([\s\S]*?)<\/item>/gi;
        let m;
        let cnt = 0;
        while ((m = itemRe.exec(xml)) !== null && cnt < 8) {
          const block = m[1];
          const getTag = (tag) => {
            const tm = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
            return tm ? tm[1] : '';
          };
          const rawTitle = stripHtml(getTag('title'));
          const link = stripHtml(getTag('link'));
          if (!rawTitle || !link) continue;
          const pubDate = getTag('pubDate');
          const descRaw = getTag('description');
          const imgM = descRaw.match(/<img[^>]+src="([^"]+)"/i);
          const cleanTitle = rawTitle.replace(/\s*\[[^\]]+\]\s*$/g, '').trim() || rawTitle;
          items.push({
            id: 'itch18-' + cnt + '-' + Math.abs(rawTitle.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)),
            title: rawTitle,
            gameTitle: cleanTitle,
            url: link,
            cover: imgM ? toProxy(imgM[1]) : '',
            date: fmtDateVi(pubDate) || 'Mới đăng',
            ts: pubDate ? (new Date(pubDate).getTime() || 0) : 0,
            excerpt: stripHtml(descRaw).slice(0, 170) || 'Game Indie / Ren\'Py 18+ mới đăng chính chủ từ nhà phát triển trên Itch.io.',
            source: 'Itch.io 18+',
            catKey: 'itch_18',
            badge: 'Itch.io Mới',
            isNsfw: true,
            isGameRelease: true
          });
          cnt++;
        }
      } catch (_) {}
    })());

    await Promise.allSettled(tasks);
  }

  return Response.json(
    {
      mode,
      updatedAt: new Date().toISOString(),
      items: items.slice(0, 48)
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=300'
      }
    }
  );
}
