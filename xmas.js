// Addobbi di Natale sul sito (dal 2026-12-09, si spengono da soli il 7 gennaio).
// Tutto in un file a parte, sopra il motore (niente ricompilazione di engine.min.js):
//  - neve che cade solo da vicino (shader, zero lavoro per la CPU), più fitta quanto più si zooma
//  - lucine colorate che lampeggiano sulle grondaie di ogni casa (1 InstancedMesh per villaggio)
//  - albero di Natale con stella e palline nella piazza delle città 12+ (lato opposto alla statua)
//  - cappello di Babbo Natale sul logo e festone di lucine sotto il titolo
// ?xmas=0 lo spegne, ?xmas=1 lo accende fuori stagione (per i reel e le prove).
(function () {
  const q = new URLSearchParams(location.search).get('xmas');
  const d = new Date(), m = d.getUTCMonth(), day = d.getUTCDate();
  const season = (m === 11) || (m === 0 && day <= 6);
  if (q === '0' || (!season && q !== '1')) return;

  // ---------------- interfaccia: cappello sul logo + festone ----------------
  const css = document.createElement('style');
  css.textContent = `
  .xm-hat{position:absolute;width:30px;height:26px;pointer-events:none;z-index:3;transform:rotate(-18deg);filter:drop-shadow(0 1px 1px rgba(0,0,0,.35))}
  .xm-garland{position:absolute;left:12px;right:12px;bottom:-7px;height:12px;pointer-events:none;display:flex;justify-content:space-between;align-items:flex-start}
  .xm-garland::before{content:"";position:absolute;left:0;right:0;top:0;height:6px;border-bottom:1.5px solid #1d5a35;border-radius:0 0 50% 50%/0 0 100% 100%}
  .xm-garland i{position:relative;top:3px;width:6px;height:8px;border-radius:50% 50% 50% 50%/40% 40% 60% 60%;animation:xmTw 1.8s infinite ease-in-out}
  .xm-garland i:nth-child(4n+1){background:#ff3b3b;box-shadow:0 0 6px #ff3b3b}
  .xm-garland i:nth-child(4n+2){background:#ffd23b;box-shadow:0 0 6px #ffd23b;animation-delay:.45s}
  .xm-garland i:nth-child(4n+3){background:#3bd16f;box-shadow:0 0 6px #3bd16f;animation-delay:.9s}
  .xm-garland i:nth-child(4n){background:#4aa8ff;box-shadow:0 0 6px #4aa8ff;animation-delay:1.35s}
  @keyframes xmTw{0%,100%{opacity:1}50%{opacity:.35}}
  @media (prefers-reduced-motion:reduce){.xm-garland i{animation:none}}`;
  document.head.appendChild(css);
  function decorUI() {
    const brand = document.querySelector('.brand'), img = brand && brand.querySelector('img');
    if (!brand || !img) return false;
    if (getComputedStyle(brand).position === 'static') brand.style.position = 'relative';
    const hat = document.createElement('div'); hat.className = 'xm-hat';
    hat.innerHTML = '<svg viewBox="0 0 30 26" width="30" height="26"><path d="M3 21 C6 9 13 2 22 4 C26 5 27 10 26 13 L23 11 C21 15 21 19 22 21 Z" fill="#d7263d" stroke="#10232b" stroke-width="1.4" stroke-linejoin="round"/><rect x="1.5" y="18.5" width="23" height="6" rx="3" fill="#fff" stroke="#10232b" stroke-width="1.4"/><circle cx="25.5" cy="13.5" r="3.4" fill="#fff" stroke="#10232b" stroke-width="1.4"/></svg>';
    const place = () => { hat.style.left = (img.offsetLeft - 9) + 'px'; hat.style.top = (img.offsetTop - 15) + 'px'; };
    brand.appendChild(hat); place(); addEventListener('resize', place);
    const g = document.createElement('div'); g.className = 'xm-garland';
    for (let i = 0; i < 14; i++) g.appendChild(document.createElement('i'));
    brand.appendChild(g);
    return true;
  }
  if (!decorUI()) addEventListener('DOMContentLoaded', decorUI);

  // ---------------- mappa ----------------
  const RED = 0xff3030, COLORS = [0xff3030, 0xffd23b, 0x35d26a, 0x3aa0ff, 0xff7be5, 0xffffff];
  let T = null, snow = null, last = 0, lastTw = 0, phase = 0;
  const built = new Map();   // V -> {n, grp, bulbs}

  function hsh(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function lvOf(n) { return n >= 75 ? 5 : n >= 30 ? 4 : n >= 12 ? 3 : n >= 3 ? 2 : 1; }

  function makeSnow(api) {
    const N = matchMedia('(max-width: 700px)').matches ? 700 : 1200;
    const pos = new Float32Array(N * 3), rnd = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos[i * 3] = Math.random(); pos[i * 3 + 1] = Math.random(); pos[i * 3 + 2] = Math.random(); rnd[i] = Math.random(); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('rnd', new T.BufferAttribute(rnd, 1));
    const mat = new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uT: { value: 0 }, uBox: { value: new T.Vector3(1, 1, 1) }, uA: { value: 1 }, uPx: { value: Math.min(2, devicePixelRatio || 1) } },
      vertexShader: `attribute float rnd; uniform float uT, uPx; uniform vec3 uBox; varying float vA;
        void main(){ vec3 p = position;
          p.y = fract(p.y - uT * (0.05 + 0.05 * rnd));
          p.x = fract(p.x + 0.012 * sin(uT * (0.6 + rnd) + rnd * 40.0));
          vec3 w = vec3((p.x - 0.5) * uBox.x, p.y * uBox.y, (p.z - 0.5) * uBox.z);
          vA = smoothstep(0.0, 0.08, p.y) * (1.0 - smoothstep(0.85, 1.0, p.y));
          vec4 mv = modelViewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = (3.0 + 4.5 * rnd) * uPx; }`,
      fragmentShader: `uniform float uA; varying float vA;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5) discard;
          gl_FragColor = vec4(vec3(1.0) - 0.12 * smoothstep(0.2, 0.5, d), (1.0 - smoothstep(0.3, 0.5, d)) * 0.95 * vA * uA); }`,
    });
    const pts = new T.Points(g, mat); pts.frustumCulled = false; pts.renderOrder = 50; pts.visible = false;
    api.scene.add(pts);
    return pts;
  }

  // lucine sulle grondaie (davanti e dietro) di ogni casa: coordinate della casa come in engine.js house()
  function bulbsFor(V, n, lv) {
    const lots = V.v.lots || [], cnt = Math.min(n, lots.length);
    if (!cnt) return null;
    const H = lv >= 5 ? 5.8 : 3.1, y = 0.45 + H - 0.1, xs = [];
    for (let x = -4.2; x <= 4.21; x += 1.05) xs.push(x);
    const per = xs.length * 2, mesh = new T.InstancedMesh(new T.SphereGeometry(0.28, 6, 4), new T.MeshBasicMaterial({ color: 0xffffff }), cnt * per);
    const M = new T.Matrix4(), R = new T.Matrix4(), P = new T.Vector3(), col = new T.Color();
    let k = 0;
    for (let i = 0; i < cnt; i++) {
      const L = lots[i], rot = L.rot != null ? L.rot : L.face === 1 ? 0 : Math.PI;
      R.makeRotationY(rot).setPosition(L.x, 0, -L.y);
      const off = hsh(L.user || String(i)) % COLORS.length, mono = hsh((L.user || '') + '#x') % 5 === 0;   // 1 casa su 5: lucine tutte bianche calde
      for (const z of [-8.5, -1.5]) xs.forEach((x, j) => {
        const sag = -0.28 * Math.sin(((j % 2) + 0.5) * Math.PI / 2);
        P.set(x, y + sag, z).applyMatrix4(R); M.makeTranslation(P.x, P.y, P.z);
        mesh.setMatrixAt(k, M); mesh.setColorAt(k, col.setHex(mono ? 0xfff1c2 : COLORS[(off + j) % 4])); k++;
      });
    }
    mesh.userData.mono = [];
    for (let i = 0; i < cnt; i++) mesh.userData.mono.push(hsh((lots[i].user || '') + '#x') % 5 === 0);
    mesh.userData.per = per; mesh.userData.off = lots.slice(0, cnt).map((L, i) => hsh(L.user || String(i)) % COLORS.length);
    mesh.instanceMatrix.needsUpdate = true; mesh.renderOrder = 11;
    return mesh;
  }
  function twinkle(mesh) {
    const per = mesh.userData.per, half = per / 2, col = new T.Color();
    for (let h = 0; h < mesh.userData.off.length; h++) {
      if (mesh.userData.mono[h]) continue;
      const off = mesh.userData.off[h];
      for (let j = 0; j < per; j++) mesh.setColorAt(h * per + j, col.setHex(COLORS[(off + (j % half) + phase) % 4]));
    }
    mesh.instanceColor.needsUpdate = true;
  }

  // albero di Natale in piazza (stesso centro della piazza del motore: media dei vertici)
  const treeMats = {};
  function xmasTree(lv) {
    const g = new T.Group(), S = lv >= 4 ? 1.1 : 0.85;
    treeMats.green = treeMats.green || new T.MeshLambertMaterial({ color: 0x1f7a3f, flatShading: true });
    treeMats.trunk = treeMats.trunk || new T.MeshLambertMaterial({ color: 0x6b4428 });
    treeMats.star = treeMats.star || new T.MeshBasicMaterial({ color: 0xffd23b });
    const trunk = new T.Mesh(new T.CylinderGeometry(0.6, 0.7, 2, 6), treeMats.trunk); trunk.position.y = 1; g.add(trunk);
    const tiers = [[4.6, 4.2, 1.6], [3.7, 3.8, 4.4], [2.7, 3.4, 7.0], [1.7, 2.8, 9.3]];
    for (const [r, h, y] of tiers) { const c = new T.Mesh(new T.ConeGeometry(r, h, 8), treeMats.green); c.position.y = y + h / 2; c.castShadow = true; g.add(c); }
    const star = new T.Mesh(new T.OctahedronGeometry(0.9, 0), treeMats.star); star.position.y = 12.7; star.scale.set(1, 1.3, 0.45); g.add(star);
    // palline: sulla superficie dei coni
    const orn = new T.InstancedMesh(new T.SphereGeometry(0.32, 6, 4), new T.MeshBasicMaterial({ color: 0xffffff }), 34), M = new T.Matrix4(), col = new T.Color();
    let k = 0;
    for (const [r, h, y] of tiers) {
      const n = Math.round(r * 2.4);
      for (let i = 0; i < n && k < 34; i++, k++) {
        const a = i / n * Math.PI * 2 + y, t = 0.15 + 0.5 * ((i * 7) % 5) / 5, rr = r * (1 - t) + 0.15;
        M.makeTranslation(Math.cos(a) * rr, y + h * t, Math.sin(a) * rr); orn.setMatrixAt(k, M);
        orn.setColorAt(k, col.setHex(COLORS[k % 5]));
      }
    }
    orn.count = k; orn.instanceMatrix.needsUpdate = true; g.add(orn); g.userData.orn = orn;
    g.traverse(o => { if (o.isMesh) o.renderOrder = 10; });
    g.scale.setScalar(S);
    return g;
  }

  function decorate(V) {
    const n = V.shown;
    if (n == null || n < 1) return;
    const b = built.get(V);
    if (b && b.n === n) return;
    if (b) { V.grp.remove(b.grp); b.grp.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    const lv = lvOf(n), grp = new T.Group(); grp.name = 'xmas';
    const bulbs = bulbsFor(V, n, lv); if (bulbs) grp.add(bulbs);
    const P = V.v.piazza;
    if (lv >= 3 && P && P.length > 2 && !V.v.stages) {
      let cx = 0, cy = 0; for (const [x, y] of P) { cx += x; cy += y; } cx /= P.length; cy /= P.length;
      const tr = xmasTree(lv); tr.position.set(cx + (lv >= 4 ? -10.5 : -6), 0, -cy + (lv >= 4 ? -7.5 : -5)); grp.add(tr);
    }
    V.grp.add(grp);
    built.set(V, { n, grp, bulbs });
  }

  function tick(now) {
    requestAnimationFrame(tick);
    const S = window.OCW_SITE, api = S && S.api;
    if (!api || !api.scene || document.hidden) return;
    if (!T) { T = api.THREE; snow = makeSnow(api); }
    const h = api.view.h;
    // neve: da vicino (sotto i 3 km di vista), più trasparente man mano che ci si allontana
    const on = h < 3;
    snow.visible = on;
    if (on) {
      snow.material.uniforms.uT.value = now / 1000;
      snow.material.uniforms.uBox.value.set(h * 2.2, h * 1.1, h * 2.6);
      snow.material.uniforms.uA.value = h < 1.5 ? 1 : 1 - (h - 1.5) / 1.5;
    }
    if (now - last < 33) return;
    last = now;
    let any = false;
    if (h < 14) for (const V of api.villages) if (V.grp.visible) { decorate(V); any = true; }
    if (any && now - lastTw > 650) {
      lastTw = now; phase = (phase + 1) % 4;
      for (const [V, b] of built) if (V.grp.visible && b.bulbs) twinkle(b.bulbs);
      S.redraw();
    } else if (on) S.redraw();
  }
  requestAnimationFrame(tick);
})();
