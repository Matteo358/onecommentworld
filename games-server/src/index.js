// One Comment World – mini games server (Cloudflare Worker + one Durable Object). First game: Snowball War.
// Everyone taps to throw snowballs for their COUNTRY (taken from the IP by Cloudflare, so nobody can pick another one)
// and, optionally, for one town of the map in that country. Live leaderboards: countries (all time + today UTC) and towns.
//
// HTTP GET /snow/board              -> current board (JSON)
//      GET /snow/ws?town=Name&dev=ID -> WebSocket (dev = random id kept by the browser, for the daily limit)
//      POST /admin/snow/town?key=..&cc=RO&town=X&n=0   -> fix/delete a town (n=0 deletes)
//      POST /admin/snow/reset?key=..                   -> new season (keeps last season in "prev")
//      POST /admin/yeti/queue?key=..  body [{city,cc}]  -> cities the next Yetis walk to (one a day)
//      POST /admin/yeti/next?key=..                    -> end the current Yeti now and send the next one
//      POST /admin/br/start?key=..&first=H  body [{city,cc}] (optional, default BR_CITIES) -> new Last City Standing round
//      POST /admin/br/stop?key=..                       -> stop the round now (no winner)
//      GET  /admin/export?key=..&t=players|daily|hourly|yetis[&since=YYYY-MM-DD] -> history (JSON rows)
//
// Last City Standing (2026-12-09): battle royale of 64 cities. Snowballs thrown for an alive city of the round (your town,
// your country) add to it. Every full UTC hour the alive city with the fewest snowballs in the round freezes, until one is left.
// The next round starts by itself 24 h after the winner, with the same cities (or the list of the last /admin/br/start).
//
// History (Matteo, 2026-12-09: "salva i dati importanti di chi tira"): SQLite tables in the Durable Object, written every 30 s.
//   players(dev, cc, town, iph, first, last, total)   dev = random id of the browser, iph = salted hash of the IP (never the IP)
//   daily(day, dev, cc, town, n)   hourly(hour, cc, town, n)   yetis(n, city, cc, hp, dmg, state, hero, start, end, towns)
//
// Yeti Attack: a giant Yeti walks for 24 h towards a city of the map. Every snowball thrown from THAT country hits it.
// Enough hits (hp, based on how much that country threw the day before) and it falls; otherwise the city stays
// buried in snow on the site until the next Yeti ends. Then the next city in the queue.
// WS  C->S {t:"s",n}            n snowballs thrown since the last message (capped by a token bucket)
//         {t:"town",town}       change town
//     S->C {t:"me",cc,town,used,max}  {t:"u",used} (after each accepted batch)  {t:"b",...board}  (every 2 s while somebody is connected)

const RATE = 14;          // max snowballs per second per connection (fast human thumbs ~10-12)
const IP_RATE = 40;       // max per second per IP (several phones behind one mobile IP)
const DAILY = 1000;       // snowballs per person per UTC day (Matteo, 2026-12-09)
const IP_DAILY = 8000;    // per IP per day (many phones can share one mobile IP)
const MAX_TOWNS = 6000;
const BR_CITIES = [["Stockholm", "SE"], ["Sofia", "BG"], ["Belgrade", "RS"], ["Bucharest", "RO"], ["Athens", "GR"], ["Cluj-Napoca", "RO"], ["Gothenburg", "SE"], ["Budapest", "HU"], ["Brașov", "RO"], ["Hong Kong", "HK"], ["Thessaloniki", "GR"], ["Warsaw", "PL"], ["Iași", "RO"], ["Clinton", "CA"], ["Sarajevo", "BA"], ["Timișoara", "RO"], ["Prague", "CZ"], ["Malmö", "SE"], ["Constanța", "RO"], ["Plovdiv", "BG"], ["Uppsala", "SE"], ["Galați", "RO"], ["Oradea", "RO"], ["Suceava", "RO"], ["Novi Sad", "RS"], ["Craiova", "RO"], ["Copenhagen", "DK"], ["Toronto", "CA"], ["Varna", "BG"], ["Tel Aviv", "IL"], ["Västerås", "SE"], ["Örebro", "SE"], ["Patras", "GR"], ["Zagreb", "HR"], ["Jönköping", "SE"], ["Soria", "ES"], ["Bratislava", "SK"], ["Berlin", "DE"], ["Umeå", "SE"], ["Gävle", "SE"], ["Wrocław", "PL"], ["Niš", "RS"], ["Halmstad", "SE"], ["Kraków", "PL"], ["Calgary", "CA"], ["Istanbul", "TR"], ["Helsinki", "FI"], ["Vienna", "AT"], ["Oslo", "NO"], ["Burgas", "BG"], ["Skopje", "MK"], ["Edmonton", "CA"], ["Amsterdam", "NL"], ["Sydney", "AU"], ["Nicosia", "CY"], ["Munich", "DE"], ["Tallinn", "EE"], ["Pýrgos", "GR"], ["Poznań", "PL"], ["Sérres", "GR"], ["London", "GB"], ["Melbourne", "AU"], ["Amman", "JO"], ["Pilsen", "CZ"]];
const BR_FIRST_H = 3, BR_PAUSE = 24 * 3600e3;
const YETI_LIFE = 24 * 3600e3, YETI_HP_MIN = 3000, YETI_HP_MAX = 300000;
const YETI_QUEUE = [['Bucharest','RO'],['Stockholm','SE'],['Sofia','BG'],['Belgrade','RS'],['Athens','GR'],['Cluj-Napoca','RO'],['Budapest','HU'],['Gothenburg','SE'],['Warsaw','PL'],['Thessaloniki','GR'],['Prague','CZ'],['Iași','RO'],['Plovdiv','BG'],['Novi Sad','RS']];   // town keys kept (anything more is ignored: stops junk names)
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const cleanTown = s => String(s || '').replace(/[\u0000-\u001f<>"\\]/g, '').trim().slice(0, 48);

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const cc = env.DEV_CC || (req.cf && req.cf.country) || 'XX';   // DEV_CC only in local tests (wrangler dev --var DEV_CC:RO)
    const h = new Headers(req.headers); h.set('x-ocw-cc', /^[A-Z]{2}$/.test(cc) && cc !== 'T1' ? cc : 'XX');
    return env.ARENA.get(env.ARENA.idFromName('world')).fetch(new Request(req, { headers: h }));
  },
};

export class Arena {
  constructor(state, env) {
    this.state = state; this.env = env; this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS players(dev TEXT PRIMARY KEY, cc TEXT, town TEXT, iph TEXT, first INTEGER, last INTEGER, total INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS daily(day TEXT, dev TEXT, cc TEXT, town TEXT, n INTEGER, PRIMARY KEY(day, dev));
      CREATE TABLE IF NOT EXISTS hourly(hour TEXT, cc TEXT, town TEXT, n INTEGER, PRIMARY KEY(hour, cc, town));
      CREATE TABLE IF NOT EXISTS rounds(n INTEGER PRIMARY KEY, start INTEGER, end INTEGER, winner TEXT, cc TEXT, cities TEXT);
      CREATE TABLE IF NOT EXISTS yetis(n INTEGER PRIMARY KEY, city TEXT, cc TEXT, hp INTEGER, dmg INTEGER, state TEXT, hero TEXT, start INTEGER, end INTEGER, towns TEXT);`);
    this.H = +env.BR_HOUR_MS || 3600e3;   // BR_HOUR_MS only for local tests
    this.hist = new Map(); this.hours = new Map();   // buffers written by save()
    this.s = null; this.dirty = false; this.ipb = new Map(); this.timer = null; this.lastFlush = Date.now();
  }
  load() {
    if (this.s) return;
    const r = [...this.sql.exec("SELECT v FROM kv WHERE k='snow'")][0];
    this.s = r ? JSON.parse(r.v) : null;
    if (!this.s) this.s = { season: 1, since: Date.now(), total: 0, cc: {}, towns: {}, day: day(), today: {}, yday: null, prev: null };
    if (!this.s.used || this.s.used.day !== this.s.day) this.s.used = { day: this.s.day, dev: {}, ip: {} };
    if (!this.s.yq) this.s.yq = YETI_QUEUE.map(([city, cc]) => ({ city, cc }));
    if (!this.s.buried) this.s.buried = [];
    if (!this.s.br) this.brStart(BR_CITIES.map(x => x.slice()), BR_FIRST_H);
  }
  yeti() {   // advance the Yeti: end it when its 24 h are over, send the next one
    const s = this.s, now = Date.now();
    let y = s.yeti;
    if (y && now >= y.end) {
      if (y.state === 'walk') { y.state = 'won'; s.buried.push({ city: y.city, cc: y.cc, until: now + YETI_LIFE }); }
      this.logYeti(y);
      (s.yh = s.yh || []).unshift({ n: y.n, city: y.city, cc: y.cc, hp: y.hp, dmg: y.dmg, state: y.state, hero: y.hero || null, end: y.end });
      s.yh.length = Math.min(s.yh.length, 20); y = s.yeti = null; this.dirty = true;
    }
    s.buried = s.buried.filter(b => b.until > now);
    if (!y && s.yq.length) {
      const q = s.yq.shift(); s.yq.push(q);   // the queue goes round
      const prev = (s.ydayAll && s.ydayAll[q.cc]) || 0;
      const hp = this.env.YETI_HP ? +this.env.YETI_HP : prev ? Math.max(YETI_HP_MIN, Math.min(YETI_HP_MAX, Math.round(prev * 0.6))) : 5000;
      s.yeti = { n: (s.yn = (s.yn || 0) + 1), city: q.city, cc: q.cc, hp, dmg: 0, start: now, end: now + YETI_LIFE, state: 'walk', towns: {} };
      this.dirty = true;
    }
  }
  br() {   // Last City Standing: freeze one city per full hour, start the next round 24 h after a winner
    const s = this.s, now = Date.now(); let b = s.br;
    if (!b) return;
    if (b.state === 'over') {
      if (now >= b.end + (this.H < 3600e3 ? this.H * 3 : BR_PAUSE) && !b.stopped) this.brStart(b.list, BR_FIRST_H);
      return;
    }
    while (b.state === 'live' && now >= b.next) {
      const alive = b.cities.filter(c => !c.out);
      if (alive.length <= 1) break;
      const ix = c => b.cities.indexOf(c);
      alive.sort((x, y) => x.n - y.n || x.last - y.last || ix(y) - ix(x));   // fewest snowballs; tie: the one that threw longest ago, then the smallest city (list is biggest first)
      const c = alive[0]; c.out = b.next; c.rank = alive.length;
      b.log.unshift([c.city, c.cc, c.n, b.next]); b.next += this.H; this.dirty = true;
      if (alive.length - 1 === 1) {
        const w = alive[1]; w.rank = 1; b.state = 'over'; b.end = c.out; b.winner = [w.city, w.cc, w.n];
        this.sql.exec('INSERT OR REPLACE INTO rounds(n,start,end,winner,cc,cities) VALUES(?,?,?,?,?,?)', b.n, b.start, b.end, w.city, w.cc, JSON.stringify(b.cities));
      }
    }
  }
  brStart(list, firstH) {
    const H = this.H, now = Date.now(), first = Math.ceil((now + (firstH ?? BR_FIRST_H) * H) / H) * H;
    const cities = list.map(([city, cc]) => ({ city, cc, n: 0, last: 0, out: null, rank: null }));
    this.s.br = { n: (this.s.brn = (this.s.brn || 0) + 1), start: now, next: first, state: 'live', cities, list, log: [] };
    this.dirty = true;
  }
  brPub() {
    const b = this.s.br; if (!b) return null;
    return { n: b.n, start: b.start, next: b.next, state: b.state, end: b.end || null, winner: b.winner || null,
      cities: b.cities.map(c => [c.city, c.cc, c.n, c.out, c.rank]), log: b.log.slice(0, 10), restart: b.state === 'over' && !b.stopped ? b.end + BR_PAUSE : null };
  }
  yetiPub() {
    const y = this.s.yeti; if (!y) return null;
    const tw = Object.entries(y.towns || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
    return { n: y.n, city: y.city, cc: y.cc, hp: y.hp, dmg: y.dmg, start: y.start, end: y.end, state: y.state, hero: y.hero || null, towns: tw, next: this.s.yq[0] || null };
  }
  save() {
    if (!this.dirty) return; this.sql.exec("INSERT OR REPLACE INTO kv(k,v) VALUES('snow',?)", JSON.stringify(this.s)); this.dirty = false; this.lastFlush = Date.now();
    const now = Date.now();
    for (const [k, h] of this.hist) {
      const [day, dev] = k.split('|');
      this.sql.exec('INSERT INTO daily(day,dev,cc,town,n) VALUES(?,?,?,?,?) ON CONFLICT(day,dev) DO UPDATE SET n=n+excluded.n, town=excluded.town', day, dev, h.cc, h.town, h.n);
      this.sql.exec('INSERT INTO players(dev,cc,town,iph,first,last,total) VALUES(?,?,?,?,?,?,?) ON CONFLICT(dev) DO UPDATE SET cc=excluded.cc, town=excluded.town, iph=excluded.iph, last=excluded.last, total=total+excluded.total', dev, h.cc, h.town, h.iph, now, now, h.n);
    }
    for (const [k, n] of this.hours) { const [hour, cc, town] = k.split('|'); this.sql.exec('INSERT INTO hourly(hour,cc,town,n) VALUES(?,?,?,?) ON CONFLICT(hour,cc,town) DO UPDATE SET n=n+excluded.n', hour, cc, town, n); }
    this.hist.clear(); this.hours.clear();
    if (this.s.yeti) this.logYeti(this.s.yeti);
  }
  logYeti(y) { this.sql.exec('INSERT OR REPLACE INTO yetis(n,city,cc,hp,dmg,state,hero,start,end,towns) VALUES(?,?,?,?,?,?,?,?,?,?)', y.n, y.city, y.cc, y.hp, y.dmg, y.state, y.hero || null, y.start, y.end, JSON.stringify(y.towns || {})); }
  roll() {   // new UTC day: today -> yesterday (for "yesterday's winner")
    const d = day(); if (this.s.day === d) return;
    const top = Object.entries(this.s.today).sort((a, b) => b[1] - a[1]).slice(0, 10);
    this.s.yday = { day: this.s.day, top }; this.s.ydayAll = this.s.today; this.s.today = {}; this.s.day = d; this.s.used = { day: d, dev: {}, ip: {} }; this.dirty = true;
  }
  board(full) {
    this.roll(); this.yeti(); this.br();
    const s = this.s, cc = Object.entries(s.cc).sort((a, b) => b[1] - a[1]);
    const towns = Object.entries(s.towns).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, n]) => [k.slice(3), k.slice(0, 2), n]);
    return { t: 'b', season: s.season, since: s.since, total: s.total, online: this.state.getWebSockets().length,
      cc: full ? cc : cc.slice(0, 60), today: Object.entries(s.today).sort((a, b) => b[1] - a[1]).slice(0, 15), towns, yday: s.yday, prev: s.prev, yeti: this.yetiPub(), br: this.brPub(), buried: s.buried.map(b => [b.city, b.cc, b.until]), yh: (s.yh || []).slice(0, 5) };
  }
  async fetch(req) {
    this.load();
    const url = new URL(req.url), ip = req.headers.get('CF-Connecting-IP') || 'local', cc = req.headers.get('x-ocw-cc') || 'XX';
    if (url.pathname === '/snow/board') return json(this.board(url.searchParams.get('full') === '1'));
    if (url.pathname === '/snow/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      const pair = new WebSocketPair(); this.state.acceptWebSocket(pair[1]);
      const town = cleanTown(url.searchParams.get('town')), d0 = String(url.searchParams.get('dev') || '');
      const dev = /^[a-z0-9]{8,32}$/.test(d0) ? d0 : 'ip:' + ip;
      this.roll();
      const hb = await crypto.subtle.digest('SHA-256', new TextEncoder().encode((this.env.ADMIN_KEY || 'ocw') + '|' + ip));
      const iph = [...new Uint8Array(hb)].slice(0, 6).map(x => x.toString(16).padStart(2, '0')).join('');
      pair[1].serializeAttachment({ ip, iph, cc, town, dev, tok: RATE * 2, at: Date.now() });
      pair[1].send(JSON.stringify({ t: 'me', cc, town, used: this.s.used.dev[dev] || 0, max: DAILY })); pair[1].send(JSON.stringify(this.board()));
      this.tick();
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname === '/admin/export') {
      if (!this.env.ADMIN_KEY || url.searchParams.get('key') !== this.env.ADMIN_KEY) return json({ ok: false }, 403);
      this.dirty = true; this.save();
      const t = url.searchParams.get('t'), since = url.searchParams.get('since') || '0000';
      const Q = { players: ['SELECT * FROM players WHERE date(last/1000,\'unixepoch\') >= ? ORDER BY total DESC LIMIT 50000', since],
        daily: ['SELECT * FROM daily WHERE day >= ? ORDER BY day, n DESC LIMIT 50000', since],
        hourly: ['SELECT * FROM hourly WHERE hour >= ? ORDER BY hour LIMIT 50000', since],
        rounds: ['SELECT * FROM rounds WHERE date(start/1000,\'unixepoch\') >= ? ORDER BY n', since],
        yetis: ['SELECT * FROM yetis WHERE date(start/1000,\'unixepoch\') >= ? ORDER BY n', since] }[t];
      if (!Q) return json({ ok: false, error: 't = players|daily|hourly|yetis|rounds' }, 400);
      return json({ ok: true, t, rows: [...this.sql.exec(Q[0], Q[1])] });
    }
    if (url.pathname.startsWith('/admin/')) {
      if (req.method !== 'POST' || !this.env.ADMIN_KEY || url.searchParams.get('key') !== this.env.ADMIN_KEY) return json({ ok: false }, 403);
      if (url.pathname === '/admin/snow/town') {
        const k = (url.searchParams.get('cc') || '').toUpperCase() + '|' + cleanTown(url.searchParams.get('town')), n = +url.searchParams.get('n') || 0;
        if (n > 0) this.s.towns[k] = n; else delete this.s.towns[k];
        this.dirty = true; this.save(); return json({ ok: true });
      }
      if (url.pathname === '/admin/yeti/queue') {
        let q; try { q = await req.json(); } catch { return json({ ok: false, error: 'body must be [{city,cc}]' }, 400); }
        if (!Array.isArray(q) || !q.length) return json({ ok: false }, 400);
        this.s.yq = q.map(x => ({ city: cleanTown(x.city), cc: String(x.cc || '').toUpperCase().slice(0, 2) })).filter(x => x.city && x.cc.length === 2);
        this.dirty = true; this.save(); return json({ ok: true, queue: this.s.yq });
      }
      if (url.pathname === '/admin/br/start') {
        let list = BR_CITIES.map(x => x.slice());
        if ((req.headers.get('content-type') || '').includes('json')) { try { const q = await req.json(); if (Array.isArray(q) && q.length > 1) list = q.map(x => [cleanTown(x.city), String(x.cc || '').toUpperCase().slice(0, 2)]); } catch { } }
        const f = url.searchParams.get('first'); this.brStart(list, f === null ? BR_FIRST_H : +f); this.save(); return json({ ok: true, br: this.brPub() });
      }
      if (url.pathname === '/admin/br/stop') {
        if (this.s.br) { this.s.br.state = 'over'; this.s.br.stopped = true; this.s.br.end = Date.now(); }
        this.dirty = true; this.save(); return json({ ok: true });
      }
      if (url.pathname === '/admin/yeti/next') {
        if (this.s.yeti) this.s.yeti.end = Date.now();
        this.yeti(); this.dirty = true; this.save(); return json({ ok: true, yeti: this.yetiPub() });
      }
      if (url.pathname === '/admin/snow/reset') {
        const b = this.board(true), old = this.s;
        this.s = { season: this.s.season + 1, since: Date.now(), total: 0, cc: {}, towns: {}, day: day(), today: {}, yday: null,
          prev: { season: b.season, since: b.since, until: Date.now(), total: b.total, top: b.cc.slice(0, 10), towns: b.towns.slice(0, 10) } };
        this.s.used = { day: this.s.day, dev: {}, ip: {} }; this.s.yq = old.yq; this.s.yeti = old.yeti; this.s.yh = old.yh; this.s.yn = old.yn; this.s.br = old.br; this.s.brn = old.brn; this.s.buried = old.buried || [];
        this.dirty = true; this.save(); return json({ ok: true, prev: this.s.prev });
      }
    }
    return json({ ok: false, error: 'not found' }, 404);
  }
  async webSocketMessage(ws, raw) {
    this.load();
    let m; try { m = JSON.parse(raw); } catch { return; }
    const a = ws.deserializeAttachment(), now = Date.now();
    if (m.t === 'town') { a.town = cleanTown(m.town); ws.serializeAttachment(a); this.roll(); ws.send(JSON.stringify({ t: 'me', cc: a.cc, town: a.town, used: this.s.used.dev[a.dev || 'ip:' + a.ip] || 0, max: DAILY })); return; }
    if (m.t !== 's') return;
    // token buckets: per connection and per IP
    a.tok = Math.min(RATE * 3, a.tok + (now - a.at) / 1000 * RATE); a.at = now;
    let b = this.ipb.get(a.ip); if (!b) { b = { tok: IP_RATE * 3, at: now }; this.ipb.set(a.ip, b); }
    b.tok = Math.min(IP_RATE * 3, b.tok + (now - b.at) / 1000 * IP_RATE); b.at = now;
    this.roll();
    const s = this.s, U = s.used, dev = a.dev || 'ip:' + a.ip;
    const n = Math.max(0, Math.min(Math.floor(+m.n || 0), Math.floor(a.tok), Math.floor(b.tok), DAILY - (U.dev[dev] || 0), IP_DAILY - (U.ip[a.ip] || 0)));
    a.tok -= n; b.tok -= n; ws.serializeAttachment(a);
    if (a.cc === 'XX') return;
    if (n) { U.dev[dev] = (U.dev[dev] || 0) + n; U.ip[a.ip] = (U.ip[a.ip] || 0) + n; }
    ws.send(JSON.stringify({ t: 'u', used: U.dev[dev] || 0, max: DAILY }));
    if (!n) return; s.total += n; s.cc[a.cc] = (s.cc[a.cc] || 0) + n; s.today[a.cc] = (s.today[a.cc] || 0) + n;
    this.br(); const br = s.br;
    if (br && br.state === 'live' && a.town) { const c = br.cities.find(c => !c.out && c.cc === a.cc && c.city === a.town); if (c) { c.n += n; c.last = Date.now(); } }
    this.yeti(); const y = s.yeti;
    if (y && y.state === 'walk' && y.cc === a.cc) {
      y.dmg = Math.min(y.hp, y.dmg + n); if (a.town && (a.town in y.towns || Object.keys(y.towns).length < 500)) y.towns[a.town] = (y.towns[a.town] || 0) + n;
      if (y.dmg >= y.hp) { y.state = 'down'; y.downAt = Date.now(); const h = Object.entries(y.towns).sort((p, q) => q[1] - p[1])[0]; y.hero = h ? h[0] : null; }
    }
    const hk = s.day + '|' + dev, h = this.hist.get(hk) || { cc: a.cc, town: a.town || '', iph: a.iph || '', n: 0 };
    h.n += n; h.town = a.town || ''; this.hist.set(hk, h);
    const ok = new Date().toISOString().slice(0, 13) + '|' + a.cc + '|' + (a.town || ''); this.hours.set(ok, (this.hours.get(ok) || 0) + n);
    if (a.town) { const k = a.cc + '|' + a.town; if (k in s.towns || Object.keys(s.towns).length < MAX_TOWNS) s.towns[k] = (s.towns[k] || 0) + n; }
    this.dirty = true; this.tick();
  }
  tick() {   // broadcast every 2 s while people are connected, save at most every 30 s
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const socks = this.state.getWebSockets();
      if (Date.now() - this.lastFlush > 30000 || !socks.length) this.save();
      if (this.ipb.size > 5000) this.ipb.clear();
      this.roll();
      if (!socks.length) return;
      const msg = JSON.stringify(this.board());
      for (const ws of socks) { try { ws.send(msg); } catch { } }
      this.tick();
    }, 2000);
  }
  async webSocketClose(ws) { try { ws.close(); } catch { } this.load(); this.save(); }
  async webSocketError(ws) { this.load(); this.save(); }
}
