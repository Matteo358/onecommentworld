// One Comment World – mini games server (Cloudflare Worker + one Durable Object). First game: Snowball War.
// Everyone taps to throw snowballs for their COUNTRY (taken from the IP by Cloudflare, so nobody can pick another one)
// and, optionally, for one town of the map in that country. Live leaderboards: countries (all time + today UTC) and towns.
//
// HTTP GET /snow/board              -> current board (JSON)
//      GET /snow/ws?town=Name&dev=ID -> WebSocket (dev = random id kept by the browser, for the daily limit)
//      POST /admin/snow/town?key=..&cc=RO&town=X&n=0   -> fix/delete a town (n=0 deletes)
//      POST /admin/snow/reset?key=..                   -> new season (keeps last season in "prev")
// WS  C->S {t:"s",n}            n snowballs thrown since the last message (capped by a token bucket)
//         {t:"town",town}       change town
//     S->C {t:"me",cc,town,used,max}  {t:"u",used} (after each accepted batch)  {t:"b",...board}  (every 2 s while somebody is connected)

const RATE = 14;          // max snowballs per second per connection (fast human thumbs ~10-12)
const IP_RATE = 40;       // max per second per IP (several phones behind one mobile IP)
const DAILY = 1000;       // snowballs per person per UTC day (Matteo, 2026-12-09)
const IP_DAILY = 8000;    // per IP per day (many phones can share one mobile IP)
const MAX_TOWNS = 6000;   // town keys kept (anything more is ignored: stops junk names)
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
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)');
    this.s = null; this.dirty = false; this.ipb = new Map(); this.timer = null; this.lastFlush = Date.now();
  }
  load() {
    if (this.s) return;
    const r = [...this.sql.exec("SELECT v FROM kv WHERE k='snow'")][0];
    this.s = r ? JSON.parse(r.v) : null;
    if (!this.s) this.s = { season: 1, since: Date.now(), total: 0, cc: {}, towns: {}, day: day(), today: {}, yday: null, prev: null };
    if (!this.s.used || this.s.used.day !== this.s.day) this.s.used = { day: this.s.day, dev: {}, ip: {} };
  }
  save() { if (!this.dirty) return; this.sql.exec("INSERT OR REPLACE INTO kv(k,v) VALUES('snow',?)", JSON.stringify(this.s)); this.dirty = false; this.lastFlush = Date.now(); }
  roll() {   // new UTC day: today -> yesterday (for "yesterday's winner")
    const d = day(); if (this.s.day === d) return;
    const top = Object.entries(this.s.today).sort((a, b) => b[1] - a[1]).slice(0, 10);
    this.s.yday = { day: this.s.day, top }; this.s.today = {}; this.s.day = d; this.s.used = { day: d, dev: {}, ip: {} }; this.dirty = true;
  }
  board(full) {
    this.roll();
    const s = this.s, cc = Object.entries(s.cc).sort((a, b) => b[1] - a[1]);
    const towns = Object.entries(s.towns).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, n]) => [k.slice(3), k.slice(0, 2), n]);
    return { t: 'b', season: s.season, since: s.since, total: s.total, online: this.state.getWebSockets().length,
      cc: full ? cc : cc.slice(0, 60), today: Object.entries(s.today).sort((a, b) => b[1] - a[1]).slice(0, 15), towns, yday: s.yday, prev: s.prev };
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
      pair[1].serializeAttachment({ ip, cc, town, dev, tok: RATE * 2, at: Date.now() });
      pair[1].send(JSON.stringify({ t: 'me', cc, town, used: this.s.used.dev[dev] || 0, max: DAILY })); pair[1].send(JSON.stringify(this.board()));
      this.tick();
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (url.pathname.startsWith('/admin/')) {
      if (req.method !== 'POST' || !this.env.ADMIN_KEY || url.searchParams.get('key') !== this.env.ADMIN_KEY) return json({ ok: false }, 403);
      if (url.pathname === '/admin/snow/town') {
        const k = (url.searchParams.get('cc') || '').toUpperCase() + '|' + cleanTown(url.searchParams.get('town')), n = +url.searchParams.get('n') || 0;
        if (n > 0) this.s.towns[k] = n; else delete this.s.towns[k];
        this.dirty = true; this.save(); return json({ ok: true });
      }
      if (url.pathname === '/admin/snow/reset') {
        const b = this.board(true);
        this.s = { season: this.s.season + 1, since: Date.now(), total: 0, cc: {}, towns: {}, day: day(), today: {}, yday: null,
          prev: { season: b.season, since: b.since, until: Date.now(), total: b.total, top: b.cc.slice(0, 10), towns: b.towns.slice(0, 10) } };
        this.s.used = { day: this.s.day, dev: {}, ip: {} };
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
