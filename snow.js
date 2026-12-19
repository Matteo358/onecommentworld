// One Comment World – Snowball War (mini gioco, dal 2026-12-09). Tap = una palla di neve per il TUO paese
// (il paese lo decide Cloudflare dall'IP: niente imbrogli) e, se vuoi, per una città della mappa di quel paese.
// Classifiche live: paesi (stagione + oggi UTC) e città. Server: games-server/ nel repo (worker ocw-games).
// Limite: 1000 palle al giorno (UTC) a persona (Matteo, 2026-12-09), contate dal server per dispositivo e IP.
// Yeti Attack (dal 2026-12-09): ogni giorno uno yeti gigante cammina 24 h verso una città; solo le palle del suo paese lo colpiscono.
// Se cade, città salva; se arriva, la città resta sepolta dalla neve sul sito per 24 h. Coda città nel server (/admin/yeti/queue).
// Last City Standing (dal 2026-12-09): battle royale di 64 città, ogni ora UTC si congela quella con meno palle (tab Battle, ?play=battle).
// ?play=snow apre il gioco subito (link per bio/storie). ?games=URL cambia server (test in locale).
(() => {
  const QS = new URLSearchParams(location.search);
  const SERVER = (QS.get('games') || 'https://ocw-games.matteopirone1123.workers.dev').replace(/\/$/, '');
  const SITE = location.origin + location.pathname;
  const CN = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return c => { try { return d.of(c) || c; } catch (e) { return c; } }; } catch (e) { return c => c; } })();
  const FLAG = c => /^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map(x => 0x1F1E6 + x.charCodeAt(0) - 65)) : '🏳️';
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } } };

  const css = document.createElement('style');
  css.textContent = `
.snow-btn{background:#e9f6ff!important;color:#10324a!important}
@media (max-width:760px){.ctl .snow-btn{width:42px;padding:0;justify-content:center;font-size:19px}.ctl .snow-btn .short,.ctl .snow-btn .long{display:none!important}}
.snw{position:fixed;inset:0;z-index:60;background:rgba(6,18,26,.72);display:grid;place-items:center;padding:12px;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
.snw[hidden]{display:none}
.snw-in{position:relative;width:min(440px,100%);max-height:calc(100dvh - 24px);overflow:auto;background:#122733;color:#eef6fa;border:3px solid #0a1820;border-radius:22px;box-shadow:0 6px 0 #0a1820;padding:16px 16px 14px}
.snw-x{position:absolute;right:10px;top:8px;width:36px;height:36px;border-radius:50%;border:0;background:#1d3a4a;color:#fff;font-size:22px;cursor:pointer}
.snw h2{margin:0;font:400 26px/1.05 "Lilita One",system-ui,sans-serif;letter-spacing:.3px}
.snw-eye{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8fd3ff;margin-bottom:4px}
.snw-eye b{color:#7dff9a}
.snw-me{margin:10px 0 4px;font-size:15px;line-height:1.35}
.snw-me select{max-width:100%;margin-top:6px;font:600 14px system-ui;background:#0d1f29;color:#fff;border:2px solid #2b4d60;border-radius:10px;padding:6px 8px}
.snw-pad{position:relative;display:grid;place-items:center;margin:8px 0 6px;height:170px;user-select:none;-webkit-user-select:none;touch-action:manipulation}
.snw-ball{width:150px;height:150px;border-radius:50%;border:4px solid #0a1820;cursor:pointer;background:radial-gradient(circle at 35% 30%,#fff 0 18%,#e8f4fb 40%,#b9d9ea 75%,#8fb9cf 100%);box-shadow:0 7px 0 #0a1820,inset -10px -14px 0 rgba(80,130,160,.25);font:400 20px "Lilita One",system-ui;color:#1d4258;transition:transform .05s;-webkit-tap-highlight-color:transparent}
.snw-ball:active,.snw-ball.hit{transform:translateY(4px) scale(.96);box-shadow:0 3px 0 #0a1820,inset -10px -14px 0 rgba(80,130,160,.25)}
.snw-ball:disabled{cursor:default;background:radial-gradient(circle at 35% 30%,#dfe9ef 0 18%,#c6d6df 60%,#9fb5c2 100%);color:#4a6474}
.snw-yeti{margin:10px 0 0;background:linear-gradient(135deg,#1d3f55,#14303f);border:2px solid #2f5d78;border-radius:14px;padding:9px 11px;font-size:13px;line-height:1.35}
.snw-yeti b{color:#fff}.snw-yeti .yt{font:400 17px/1.1 "Lilita One",system-ui;color:#e9f6ff;margin-bottom:3px}
.snw-hp{height:10px;border-radius:99px;background:#0a1820;margin:6px 0 3px;overflow:hidden}.snw-hp i{display:block;height:100%;background:linear-gradient(90deg,#ff5a5a,#ff9a3c);transition:width .3s}
.snw-yeti small{color:#9fc3d6}
.yeti-badge{position:absolute;left:0;top:0;z-index:7;border:3px solid #0a1820;border-radius:12px;background:#e9f6ff;color:#10324a;font:400 14px/1.1 "Lilita One",system-ui;padding:5px 9px;box-shadow:0 3px 0 #0a1820;cursor:pointer;white-space:nowrap}
.yeti-badge small{display:block;font:700 10px system-ui;color:#c0392b;letter-spacing:.04em}
.yeti-badge[hidden]{display:none}
.snw-br{margin:10px 0 0;background:linear-gradient(135deg,#3a2350,#24183a);border:2px solid #6a4a8c;border-radius:14px;padding:9px 11px;font-size:13px;line-height:1.35;cursor:pointer}
.snw-br .yt{font:400 17px/1.1 "Lilita One",system-ui;color:#f4e9ff;margin-bottom:3px}.snw-br b{color:#fff}.snw-br small{color:#cdb7e6}
.snw li.out{opacity:.45}.snw li.danger{background:rgba(255,90,90,.18)}
.snw-tabs button{font-size:14px}
.snw-day{margin:2px 0 0;text-align:center;font-size:13px;color:#cfe3ee}.snw-day b{color:#ffd23f}
.snw-bar{height:8px;border-radius:99px;background:#0d1f29;margin:4px auto 0;width:200px;overflow:hidden}.snw-bar i{display:block;height:100%;background:#ffd23f;width:0}
.snw-ball small{display:block;font:700 11px system-ui;letter-spacing:.06em;color:#4a7186;margin-top:2px}
.snw-p{position:absolute;left:50%;top:50%;width:16px;height:16px;margin:-8px;border-radius:50%;background:#fff;box-shadow:0 0 0 2px #0a1820;pointer-events:none;animation:snwfly .7s ease-out forwards}
@keyframes snwfly{to{transform:translate(var(--dx),-170px) scale(.4);opacity:0}}
.snw-plus{position:absolute;left:50%;top:40px;pointer-events:none;font:400 22px "Lilita One",system-ui;color:#ffd23f;text-shadow:0 2px 0 #0a1820;animation:snwup .6s ease-out forwards}
@keyframes snwup{to{transform:translate(var(--dx),-50px);opacity:0}}
.snw-stat{display:flex;gap:8px;justify-content:space-between;background:#0d1f29;border-radius:14px;padding:9px 12px;font-size:13px;line-height:1.3}
.snw-stat b{display:block;font:400 22px/1.1 "Lilita One",system-ui;color:#ffd23f}
.snw-gap{margin:8px 0 2px;font-size:14px;text-align:center;min-height:19px}
.snw-tabs{display:flex;gap:6px;margin:12px 0 6px}
.snw-tabs button{flex:1;border:2px solid #2b4d60;background:#0d1f29;color:#cfe3ee;border-radius:999px;padding:6px 0;font:400 15px "Lilita One",system-ui;cursor:pointer}
.snw-tabs button.on{background:#ffd23f;border-color:#ffd23f;color:#2a2100}
.snw ol{list-style:none;margin:0;padding:0;font-size:14px}
.snw li{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:10px}
.snw li:nth-child(odd){background:rgba(255,255,255,.04)}
.snw li.mine{background:rgba(255,210,63,.18);outline:2px solid rgba(255,210,63,.6)}
.snw li .r{width:26px;color:#8fb0c2;font-weight:700}
.snw li .f{font-size:18px}
.snw li .n{margin-left:auto;font-weight:700;font-variant-numeric:tabular-nums}
.snw-foot{display:flex;gap:8px;margin-top:12px}
.snw-foot a,.snw-foot button{flex:1;text-align:center;text-decoration:none;border:3px solid #0a1820;border-radius:14px;padding:9px 6px;font:400 15px "Lilita One",system-ui;cursor:pointer;box-shadow:0 3px 0 #0a1820}
.snw-foot .s1{background:#ffd23f;color:#2a2100}.snw-foot .s2{background:#e9f6ff;color:#10324a}
.snw-note{margin:10px 0 0;font-size:12px;color:#8fb0c2;line-height:1.4}
.snw-flake{position:absolute;top:-10px;color:#fff;opacity:.6;pointer-events:none;animation:snwfall linear forwards}
@keyframes snwfall{to{transform:translateY(105dvh)}}
`;
  document.head.appendChild(css);

  // città della mappa del paese di chi gioca (town.v = villaggio: {name, cc, lots}), le più grandi prima
  const mapTowns = cc => { const X = window.OCW_SITE_X; return (X && X.towns ? X.towns() : []).filter(t => t.v && t.v.cc === cc && !t.ghost).map(t => [t.v.name, (t.v.lots || []).length]).sort((a, b) => b[1] - a[1]); };

  const ov = document.createElement('div'); ov.className = 'snw'; ov.hidden = true;
  ov.innerHTML = `<div class="snw-in" role="dialog" aria-label="Snowball War">
    <button class="snw-x" aria-label="Close">×</button>
    <div class="snw-eye">Mini game · <b>● live</b> <span class="snw-on"></span></div>
    <h2>❄️ Snowball War</h2>
    <div class="snw-me">Connecting…</div>
    <div class="snw-pad"><button class="snw-ball" type="button">TAP<small>THROW SNOW</small></button></div>
    <div class="snw-day"></div><div class="snw-bar"><i></i></div>
    <div class="snw-yeti" hidden></div>
    <div class="snw-br" hidden></div>
    <div class="snw-gap"></div>
    <div class="snw-stat"><div>Your country<b class="snw-cc">–</b></div><div>You threw<b class="snw-mine">0</b></div><div>The world<b class="snw-tot">–</b></div></div>
    <div class="snw-tabs"><button data-t="br">⚔️ Battle</button><button data-t="cc" class="on">Countries</button><button data-t="today">Today</button><button data-t="towns">Cities</button></div>
    <ol class="snw-list"></ol>
    <div class="snw-foot"><button class="s1 snw-share">📤 Call your country</button><a class="s2" href="https://www.instagram.com/onecommentworld/" target="_blank" rel="noopener">Follow</a></div>
    <p class="snw-note">Your country comes from your connection, so you can only throw for your own. Pick a city of the map to throw for it too. 1,000 snowballs per person a day (resets at midnight UTC). Winners go in the next reels of One Comment World.</p>
  </div>`;
  document.body.appendChild(ov);
  const $ = s => ov.querySelector(s);
  const DAY = () => new Date().toISOString().slice(0, 10);
  let DEV = LS.get('ocw-dev'); if (!DEV || !/^[a-z0-9]{8,32}$/.test(DEV)) { DEV = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => (x % 36).toString(36)).join(''); LS.set('ocw-dev', DEV); }
  let MAX = 1000, used = LS.get('ocw-snow-day') === DAY() ? +(LS.get('ocw-snow-used') || 0) : 0;
  let ws = null, open = false, me = null, B = null, tab = 'cc', pending = 0, mine = +(LS.get('ocw-snow-mine') || 0), retry = 0, flakeT = null, sendT = null;

  function connect() {
    if (ws || !open) return;
    const town = LS.get('ocw-snow-town') || '';
    try { ws = new WebSocket(SERVER.replace(/^http/, 'ws') + '/snow/ws?town=' + encodeURIComponent(town) + '&dev=' + DEV); } catch (e) { ws = null; return; }
    ws.onopen = () => { retry = 0; };
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m.t === 'me') { me = m; setUsed(m.used, m.max); renderMe(); } if (m.t === 'u') setUsed(m.used + pending, m.max); if (m.t === 'b') { B = m; render(); MAPB = m; } };
    ws.onclose = () => { ws = null; if (open) setTimeout(connect, Math.min(15000, 1000 * 2 ** retry++)); };
  }
  function flush() { if (pending && ws && ws.readyState === 1) { ws.send(JSON.stringify({ t: 's', n: pending })); pending = 0; } }

  function setUsed(u, max) {   // il server ha l'ultima parola sul conteggio di oggi
    if (max) MAX = max; if (typeof u === 'number') used = Math.max(0, Math.min(MAX, u));
    LS.set('ocw-snow-day', DAY()); LS.set('ocw-snow-used', used); renderDay();
  }
  function renderDay() {
    if (LS.get('ocw-snow-day') !== DAY()) { used = 0; LS.set('ocw-snow-day', DAY()); LS.set('ocw-snow-used', 0); }
    const left = MAX - used, b = $('.snw-ball'), out = left <= 0;
    $('.snw-bar i').style.width = Math.min(100, used / MAX * 100) + '%';
    if (out) {
      const ms = Date.parse(DAY() + 'T00:00:00Z') + 864e5 - Date.now(), h = Math.floor(ms / 36e5), mn = Math.floor(ms % 36e5 / 6e4);
      $('.snw-day').innerHTML = `<b>Out of snow for today!</b> New snowballs in ${h}h ${mn}m. Call your friends to keep throwing.`;
    } else $('.snw-day').innerHTML = `Snowballs left today: <b>${fmt(left)}</b> / ${fmt(MAX)}`;
    if (b.disabled !== out) { b.disabled = out; b.innerHTML = out ? 'DONE<small>BACK TOMORROW</small>' : 'TAP<small>THROW SNOW</small>'; }
  }
  function renderMe() {
    const el = $('.snw-me');
    if (!me) { el.textContent = 'Connecting…'; return; }
    if (me.cc === 'XX') { el.innerHTML = 'We can\'t tell where you are (VPN?). Turn it off to throw for your country.'; return; }
    const list = mapTowns(me.cc), cur = me.town || '';
    el.innerHTML = `You throw for <b>${FLAG(me.cc)} ${esc(CN(me.cc))}</b>` + (list.length ? `<br><select aria-label="Your city"><option value="">+ pick your city on the map</option>${list.map(([n, h]) => `<option${n === cur ? ' selected' : ''} value="${esc(n)}">${brAlive(n, me.cc) ? '⚔️ ' : ''}${esc(n)} · ${h} houses</option>`).join('')}</select>` : '');
    const sel = el.querySelector('select');
    if (sel) sel.onchange = () => { LS.set('ocw-snow-town', sel.value); if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'town', town: sel.value })); };
  }
  const brAlive = (city, cc) => !!(B && B.br && B.br.state === 'live' && B.br.cities.some(c => c[0] === city && c[1] === cc && !c[3]));
  function brSorted() {   // vive per palle, poi congelate (l'ultima congelata prima)
    const cs = B.br.cities.slice();
    return cs.sort((a, b) => (!!a[3] - !!b[3]) || (a[3] ? a[4] - b[4] : b[2] - a[2]));
  }
  function renderBr() {
    const el = $('.snw-br'), b = B && B.br; if (!b) { el.hidden = true; return; }
    el.hidden = false; el.onclick = () => { tab = 'br'; ov.querySelectorAll('.snw-tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === 'br')); render(); };
    if (b.state === 'over') {
      el.innerHTML = b.winner ? `<div class="yt">🏆 ${FLAG(b.winner[1])} ${esc(b.winner[0])} won Last City Standing #${b.n}!</div><small>${b.restart ? 'Next battle starts in ' + left(b.restart) + '. ' : ''}Same 64 cities, everyone back to zero.</small>` : `<div class="yt">🏟️ Last City Standing</div><small>The next battle is coming soon.</small>`;
      return;
    }
    const alive = b.cities.filter(c => !c[3]).sort((x, y) => x[2] - y[2] || b.cities.indexOf(y) - b.cities.indexOf(x)), low = alive[0], mine = me && me.town && b.cities.find(c => c[0] === me.town && c[1] === me.cc);
    const started = Date.now() >= b.next - 3600e3;
    let you;
    if (mine && !mine[3]) { const rk = alive.length - alive.indexOf(mine); you = `<b>${esc(mine[0])} is in!</b> #${rk} of ${alive.length} with ${fmt(mine[2])}. Every snowball counts for it.`; }
    else if (mine) you = `${esc(mine[0])} froze (#${mine[4]}). Help another city of yours, or wait for the next battle.`;
    else { const mineCc = me && b.cities.filter(c => c[1] === me.cc && !c[3]); you = mineCc && mineCc.length ? `Pick your city ⚔️ above to fight for it: ${mineCc.slice(0, 4).map(c => esc(c[0])).join(', ')}${mineCc.length > 4 ? '…' : ''}` : 'No city of your country in this battle: watch who survives!'; }
    el.innerHTML = `<div class="yt">🏟️ Last City Standing #${b.n} · ${alive.length}/${b.cities.length} left</div>
      ${started ? 'Next freeze' : 'First freeze'} in <b>${left(b.next)}</b>: the city with the fewest snowballs freezes. Now last: ${FLAG(low[1])} <b>${esc(low[0])}</b> (${fmt(low[2])}).<br><small>${you}</small>`;
  }
  function rows() {
    if (!B) return [];
    if (tab === 'br') { if (!B.br) return []; const al = B.br.cities.filter(c => !c[3]).length; return brSorted().map((c, k) => ({ f: c[3] ? '🧊' : FLAG(c[1]), name: c[0] + (c[3] ? ` (#${c[4]})` : ''), n: c[2], mine: me && me.cc === c[1] && me.town === c[0], out: !!c[3], danger: !c[3] && k === al - 1 && al > 1 })); }
    if (tab === 'towns') return B.towns.map(([t, c, n]) => ({ f: FLAG(c), name: t, n, mine: me && me.cc === c && me.town === t }));
    return (tab === 'today' ? B.today : B.cc).map(([c, n]) => ({ f: FLAG(c), name: CN(c), n, mine: me && me.cc === c }));
  }
  function render() {
    if (!B) return;
    renderYeti(); renderBr();
    $('.snw-on').textContent = B.online > 1 ? `· ${fmt(B.online)} playing now` : '';
    $('.snw-tot').textContent = fmt(B.total);
    const all = B.cc, i = me ? all.findIndex(([c]) => c === me.cc) : -1;
    $('.snw-cc').textContent = i >= 0 ? '#' + (i + 1) : (me && me.cc !== 'XX' ? 'new' : '–');
    const gap = $('.snw-gap');
    if (i > 0) gap.innerHTML = `${FLAG(me.cc)} is <b>${fmt(all[i - 1][1] - all[i][1] + 1)}</b> snowballs from passing ${FLAG(all[i - 1][0])} ${esc(CN(all[i - 1][0]))}`;
    else if (i === 0) gap.innerHTML = all[1] ? `${FLAG(me.cc)} leads the world by <b>${fmt(all[0][1] - all[1][1])}</b>. Defend it!` : `${FLAG(me.cc)} leads the world!`;
    else gap.textContent = me && me.cc !== 'XX' ? `Be the first from ${CN(me.cc)}!` : '';
    const r = rows().slice(0, tab === 'br' ? 64 : 15);
    $('.snw-list').innerHTML = r.length ? r.map((x, k) => `<li class="${x.mine ? 'mine' : ''}${x.out ? ' out' : ''}${x.danger ? ' danger' : ''}"><span class="r">${k + 1}</span><span class="f">${x.f}</span><span>${esc(x.name)}</span><span class="n">${fmt(x.n)}</span></li>`).join('')
      : `<li><span>${tab === 'towns' ? 'No city yet: pick yours above and throw!' : 'Nobody threw yet. Be the first!'}</span></li>`;
    if (i < 0 && me && tab !== 'towns' && tab !== 'br' && B.cc.length >= 15) $('.snw-list').insertAdjacentHTML('beforeend', '<li class="mine"><span class="r">…</span><span class="f">' + FLAG(me.cc) + '</span><span>' + esc(CN(me.cc)) + '</span><span class="n">0</span></li>');
  }

  const left = t => { const ms = Math.max(0, t - Date.now()), h = Math.floor(ms / 36e5), m = Math.floor(ms % 36e5 / 6e4); return h ? `${h}h ${m}m` : m ? `${m}m` : '<1m'; };
  function renderYeti() {
    const el = $('.snw-yeti'), y = null; if (!y) { el.hidden = true; return; }   // Yeti tolto (Matteo 19/12)
    el.hidden = false;
    const flag = FLAG(y.cc), hpLeft = Math.max(0, y.hp - y.dmg), pct = Math.round(hpLeft / y.hp * 100), mineC = me && me.cc === y.cc;
    const next = y.next ? `Next target: ${FLAG(y.next.cc)} ${esc(y.next.city)}.` : '';
    const bur = (B.buried || []).filter(b => !(b[0] === y.city && b[1] === y.cc)).map(b => `${FLAG(b[1])} ${esc(b[0])}`).join(', ');
    if (y.state === 'down') el.innerHTML = `<div class="yt">🧊 ${flag} ${esc(CN(y.cc))} knocked out Yeti #${y.n}!</div>${esc(y.city)} is safe.${y.hero ? ` Hero city: <b>${esc(y.hero)}</b>.` : ''} <small>New Yeti in ${left(y.end)}. ${next}</small>`;
    else el.innerHTML = `<div class="yt">🧌 Yeti #${y.n} is walking to ${flag} ${esc(y.city)}</div>
      <div class="snw-hp"><i style="width:${pct}%"></i></div>
      Yeti HP <b>${fmt(hpLeft)}</b> / ${fmt(y.hp)} · arrives in <b>${left(y.end)}</b><br>
      <small>${mineC ? '<b>Your snowballs hit it!</b> Stop it or ' + esc(y.city) + ' gets buried in snow.' : 'Only snowballs from ' + flag + ' ' + esc(CN(y.cc)) + ' can hurt it.'} ${next}${bur ? ' Buried: ' + bur + '.' : ''}</small>`;
  }
  function throwOne(ev) {
    if (!me || me.cc === 'XX') return;
    renderDay(); if (used >= MAX) return;
    pending++; mine++; used++; LS.set('ocw-snow-used', used); renderDay(); LS.set('ocw-snow-mine', mine); $('.snw-mine').textContent = fmt(mine);
    if (B) {   // subito a schermo, il server conferma tra un attimo
      const e = B.cc.find(([c]) => c === me.cc); if (e) e[1]++; else B.cc.push([me.cc, 1]);
      B.cc.sort((a, b) => b[1] - a[1]); B.total++;
      if (B.br && B.br.state === 'live' && me.town) { const c = B.br.cities.find(c => c[0] === me.town && c[1] === me.cc && !c[3]); if (c) c[2]++; }
      if (B.yeti && B.yeti.state === 'walk' && B.yeti.cc === me.cc) B.yeti.dmg = Math.min(B.yeti.hp, B.yeti.dmg + 1);
      render();
    }
    const pad = $('.snw-pad'), dx = (Math.random() * 120 - 60) + 'px';
    const p = document.createElement('i'); p.className = 'snw-p'; p.style.setProperty('--dx', dx); pad.appendChild(p); setTimeout(() => p.remove(), 750);
    const t = document.createElement('i'); t.className = 'snw-plus'; t.textContent = '+1'; t.style.setProperty('--dx', dx); pad.appendChild(t); setTimeout(() => t.remove(), 650);
    const b = $('.snw-ball'); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 60);
    if (navigator.vibrate) try { navigator.vibrate(8); } catch (e) { }
    if (ev) ev.preventDefault();
  }
  $('.snw-ball').addEventListener('pointerdown', throwOne);
  $('.snw-ball').addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') throwOne(e); });
  $('.snw-ball').addEventListener('click', e => e.preventDefault());
  ov.querySelectorAll('.snw-tabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; ov.querySelectorAll('.snw-tabs button').forEach(x => x.classList.toggle('on', x === b)); render(); });
  $('.snw-x').onclick = () => show(false);
  ov.addEventListener('pointerdown', e => { if (e.target === ov) show(false); });
  $('.snw-share').onclick = () => {
    const name = me && me.cc !== 'XX' ? CN(me.cc) : 'my country', i = B && me ? B.cc.findIndex(([c]) => c === me.cc) : -1;
    const text = i >= 0 ? `${name} is #${i + 1} in the Snowball War on One Comment World. Throw snow for us!` : `Throw snow for ${name} in the Snowball War on One Comment World!`;
    const url = SITE + '?play=snow';
    if (navigator.share) navigator.share({ title: 'Snowball War', text, url }).catch(() => { });
    else { try { navigator.clipboard.writeText(text + ' ' + url); $('.snw-share').textContent = 'Link copied ✓'; } catch (e) { } }
  };

  function flakes() {   // neve che cade dietro al pannello
    const f = document.createElement('i'); f.className = 'snw-flake'; f.textContent = '❄';
    f.style.left = Math.random() * 100 + 'vw'; f.style.fontSize = (8 + Math.random() * 14) + 'px'; f.style.animationDuration = (4 + Math.random() * 5) + 's';
    ov.insertBefore(f, ov.firstChild); setTimeout(() => f.remove(), 9500);
  }
  function show(on) {
    open = on; ov.hidden = !on;
    if (on) {
      $('.snw-mine').textContent = fmt(mine); renderMe(); render(); connect();
      renderDay(); sendT = setInterval(() => { flush(); renderDay(); }, 1000); flakeT = setInterval(flakes, 260);
      fetch(SERVER + '/snow/board', { cache: 'no-store' }).then(r => r.json()).then(m => { if (!B) { B = m; render(); } }).catch(() => { });
      setTimeout(() => $('.snw-ball').focus({ preventScroll: true }), 50);
    } else {
      flush(); clearInterval(sendT); clearInterval(flakeT);
      setTimeout(() => { if (!open && ws) { try { ws.close(); } catch (e) { } ws = null; } }, 1500);
    }
  }
  // ---- lo Yeti e le città sepolte sulla mappa ----
  let MAPB = null, ygrp = null, ybody = null, buriedG = null, buriedKey = '', site = null;
  const ybadge = document.createElement('button'); ybadge.type = 'button'; ybadge.className = 'yeti-badge'; ybadge.hidden = true; ybadge.onclick = () => show(true);
  function townV(city, cc) { const X = window.OCW_SITE_X; const t = X && X.towns ? X.towns().find(t => t.v && t.v.cc === cc && t.v.name === city) : null; return t ? t.v : null; }
  function radius(v) { let r = 30; for (const L of v.lots || []) r = Math.max(r, Math.hypot(L.x, L.y) + 25); return r * v.k / 1000; }
  function buildYeti(T) {   // yeti low poly: pelo bianco, faccia azzurra, occhi neri, braccia lunghe
    const g = new T.Group(), M = (c, e) => new T.MeshLambertMaterial({ color: c, emissive: e || 0x000000 });
    const box = (w, h, d, c, x, y, z, e) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), M(c, e)); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
    const fur = 0xf4f8fb, sh = 0x22343e;
    const out = (w, h, d, x, y, z) => box(w + 0.08, h + 0.08, d * 0.5, 0x0a1820, x, y, z - d * 0.3);   // bordo scuro dietro ogni pezzo (si vede sulla mappa chiara)
    out(0.95, 0.95, 0.65, 0, 1.15, 0); out(0.62, 0.55, 0.55, 0, 1.85, 0);
    const legL = box(0.32, 0.7, 0.34, fur, -0.2, 0.35, 0, sh), legR = box(0.32, 0.7, 0.34, fur, 0.2, 0.35, 0, sh);
    box(0.95, 0.95, 0.65, fur, 0, 1.15, 0, sh);
    box(0.62, 0.55, 0.55, fur, 0, 1.85, 0, sh);
    box(0.42, 0.34, 0.06, 0x7fc8ec, 0, 1.82, 0.28);
    box(0.08, 0.08, 0.04, 0x0a1820, -0.1, 1.88, 0.32); box(0.08, 0.08, 0.04, 0x0a1820, 0.1, 1.88, 0.32);
    box(0.2, 0.06, 0.04, 0x0a1820, 0, 1.72, 0.32);
    const armL = box(0.26, 0.95, 0.28, fur, -0.62, 1.05, 0, sh), armR = box(0.26, 0.95, 0.28, fur, 0.62, 1.05, 0, sh);
    g.userData = { legL, legR, armL, armR };
    g.traverse(o => { if (o.isMesh) o.renderOrder = 13; });
    return g;
  }
  function setBuried(T, list) {
    const key = JSON.stringify(list.map(b => b[0] + b[1] + (b[3] || ''))); if (key === buriedKey) return; buriedKey = key;
    if (buriedG) { site.api.scene.remove(buriedG); buriedG = null; }
    if (!list.length) return;
    buriedG = new T.Group(); buriedG.userData.items = [];
    for (const [city, cc, , kind] of list) {
      const v = townV(city, cc); if (!v) continue; const ice = kind === 'ice';
      const r = radius(v), g = new T.Group();
      const disc = new T.Mesh(new T.CylinderGeometry(r, r * 1.05, r * 0.02, 40), new T.MeshLambertMaterial({ color: ice ? 0x9fdcff : 0xffffff, transparent: true, opacity: ice ? 0.7 : 0.82 }));
      disc.position.y = r * 0.03; disc.renderOrder = 12; g.add(disc);
      for (let i = 0; i < 24; i++) {   // cumuli di neve
        const a = i * 2.4, d = r * (0.1 + 0.8 * ((i * 37) % 23) / 23), m = new T.Mesh(ice ? new T.OctahedronGeometry(r * 0.06) : new T.SphereGeometry(r * 0.055, 8, 6), new T.MeshLambertMaterial({ color: ice ? 0xd8f3ff : 0xf6fbff, emissive: ice ? 0x123a50 : 0x000000 }));
        m.scale.y = ice ? 1.6 : 0.5; m.position.set(Math.cos(a) * d, r * 0.05, Math.sin(a) * d); m.renderOrder = 12; g.add(m);
      }
      g.userData.v = v; buriedG.add(g);
    }
    site.api.scene.add(buriedG);
  }
  function yetiPos(y, v) {   // parte 260 km a nord della città e cammina dritto fino a lei in 24 h
    const t = y.state === 'down' ? (y.downAt || Date.now()) : Date.now();
    const u = Math.max(0, Math.min(1, (t - y.start) / (y.end - y.start)));
    return { x: v.cx, y: v.cy + 260 * (1 - u), u };
  }
  function hookMap() {
    return true;   // 19/12 Matteo: via Yeti e cumuli/piramidi di neve dalla mappa (resta solo il gioco Snowball War)
    site = window.OCW_SITE; if (!site || !site.api || !site.api.THREE) return false;
    const api = site.api, T = api.THREE;
    ygrp = new T.Group(); ybody = buildYeti(T); ygrp.add(ybody); ygrp.visible = false; api.scene.add(ygrp);
    document.getElementById('map').parentElement.appendChild(ybadge);
    const r0 = api.render;
    api.render = function () {
      const vw = api.view, b = MAPB, y = b && b.yeti, v = y && townV(y.city, y.cc);
      if (b) setBuried(T, (b.buried || []).concat(b.br ? b.br.cities.filter(c => c[3]).map(c => [c[0], c[1], 0, 'ice']) : []));
      if (buriedG) for (const g of buriedG.children) g.position.set(g.userData.v.cx - vw.x, 0, -(g.userData.v.cy - vw.y));
      ygrp.visible = !!v; ybadge.hidden = true;
      if (v) {
        const p = yetiPos(y, v), S = Math.max(5, vw.h * 0.07), now = performance.now() / 1000, down = y.state === 'down';
        ygrp.position.set(p.x - vw.x, 0, -(p.y - vw.y)); ygrp.scale.setScalar(S);
        // la mappa si guarda dall'alto: lo yeti sta "in piedi" verso la camera (testa a nord), cammina dondolando; a terra = sdraiato
        ybody.rotation.set(-Math.PI / 2, 0, down ? Math.PI / 2 : Math.sin(now * 3) * 0.12); ybody.position.set(0, 0.6, down ? 0 : -Math.abs(Math.sin(now * 3)) * 0.1);
        const sw = down ? 0.9 : Math.sin(now * 3) * 0.35, U = ybody.userData;
        U.legL.rotation.z = sw * 0.5; U.legR.rotation.z = sw * 0.5; U.armL.rotation.z = -0.3 + (down ? 1 : sw); U.armR.rotation.z = 0.3 + (down ? -1 : sw);
        const [sx, sy, z] = api.project(p.x, p.y + S * (down ? 0.9 : 2.5), 0), mapEl = document.getElementById('map');
        if (z <= 1 && sx > -60 && sy > -60 && sx < mapEl.clientWidth + 60 && sy < mapEl.clientHeight + 60) {
          const hp = Math.max(0, y.hp - y.dmg);
          ybadge.innerHTML = down ? `🧊 Yeti knocked out<small>${esc(y.city)} is safe</small>` : `🧌 YETI → ${esc(y.city)}<small>HP ${fmt(hp)} · tap to throw snow</small>`;
          ybadge.hidden = false; ybadge.style.transform = `translate(${sx | 0}px,${sy | 0}px) translate(-50%,-100%)`;
        }
      }
      r0.apply(this, arguments);
    };
    setInterval(() => { if (ygrp.visible && !document.hidden) site.redraw(); }, 80);   // lo yeti cammina: ridisegna
    return true;
  }
  function pollMap() { if (open || document.hidden) return; fetch(SERVER + '/snow/board', { cache: 'no-store' }).then(r => r.json()).then(m => { MAPB = m; if (site) site.redraw(); }).catch(() => { }); }
  const tH = Date.now(), ivH = setInterval(() => { if (hookMap() || Date.now() - tH > 30000) { clearInterval(ivH); pollMap(); setInterval(pollMap, 120000); } }, 400);

  window.OCW_SNOW = { open: () => show(true), close: () => show(false) };

  // il bottone ❄️ con i controlli della mappa (accanto a The Sphere)
  function addButton() {
    const ctl = document.querySelector('.ctl'); if (!ctl) return false; if (ctl.querySelector('#c-snow')) return true;
    const b = document.createElement('button'); b.id = 'c-snow'; b.type = 'button'; b.className = 'rules-btn snow-btn';
    b.setAttribute('aria-label', 'Snowball War: mini game');
    b.innerHTML = '<span aria-hidden="true">❄️</span><span class="long">Snowball War</span><span class="short">Snow</span>';
    b.onclick = () => show(true);
    ctl.insertBefore(b, ctl.firstChild); return true;
  }
  const t0 = Date.now(), iv = setInterval(() => { if (addButton() || Date.now() - t0 > 20000) clearInterval(iv); }, 300);
  if (QS.get('play') === 'snow') setTimeout(() => show(true), 600);
  if (QS.get('play') === 'battle') setTimeout(() => { tab = 'br'; ov.querySelectorAll('.snw-tabs button').forEach(x => x.classList.toggle('on', x.dataset.t === 'br')); show(true); }, 600);
})();
