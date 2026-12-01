// PDoc · Körper: 3D-Explosionsmodell des Menschen.
// Modell: BodyParts3D, © The Database Center for Life Science, Lizenz CC BY-SA 2.1 JP
// (für die App vereinfacht und mit deutschen und lateinischen Namen versehen).
import * as THREE from './three.module.js';
import { OrbitControls } from './OrbitControls.js';

const GROUPS = [
  // id, Name, Farbe, Spalte beim Zerlegen, Streuung innerhalb der Spalte
  ['haut', 'Haut', '#e3b496', 0, 0],
  ['muskeln', 'Muskeln', '#c2524b', 1, .26],
  ['baender', 'Sehnen & Bänder', '#d9cfa6', 1, .26],
  ['knochen', 'Knochen & Zähne', '#ece5d6', 2, .3],
  ['knorpel', 'Knorpel & Bandscheiben', '#8fd0df', 2, .3],
  ['arterien', 'Arterien', '#e23b3b', 3, .16],
  ['venen', 'Venen', '#4573e6', 3, .16],
  ['nerven', 'Nerven', '#f3d23c', 4, .25],
  ['gehirn', 'Gehirn & Rückenmark', '#eaa5b6', 4, .7],
  ['sinne', 'Auge & Tränenwege', '#86d6c6', 4, .7],
  ['herz', 'Herz', '#c4343f', 5, .9],
  ['lunge', 'Atemwege', '#9cc5f2', 5, .65],
  ['verdauung', 'Verdauung', '#cf9a58', 5, .7],
  ['urogenital', 'Harn- & Geschlechtsorgane', '#d9a44c', 5, .7],
  ['druesen', 'Drüsen & Milz', '#9e7fd0', 5, .7],
];
const G = Object.fromEntries(GROUPS.map(([id, name, color, col, spread]) => [id, { id, name, color, col, spread }]));
const grp = id => G[id] || G.knochen;
const SPACING = 760;           // Abstand der Schichten in mm
const ROW_H = 2600;            // Abstand der Reihen auf schmalen Bildschirmen
const KEY = 'pdoc.body';

let root, ui = {}, renderer, scene, camera, controls, raycaster;
let parts = [], meshes = [], mats = {}, ghostMats = {}, selMat, ghost = false;
let state = { on: Object.fromEntries(GROUPS.map(g => [g[0], true])), t: 0, style: 'farbe', labels: true };
let hidden = new Set(), isolate = null, selected = -1, bodyCY = 850;
let dirty = true, running = false, autoFit = true, lastMove = 0, labelsShown = false;
const fit = { target: new THREE.Vector3(), dist: 2500 };

try { Object.assign(state, JSON.parse(localStorage.getItem(KEY) || '{}')); state.t = 0; } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ on: state.on, style: state.style, labels: state.labels })); } catch (e) {} };
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sideTxt = s => s === 'l' ? 'links' : s === 'r' ? 'rechts' : '';
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ───────── Darstellung ───────── */
const VERT = `
varying vec3 vN; varying vec3 vV;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const FRAG = `
uniform vec3 uColor; uniform float uMode; uniform float uSel; uniform float uAlpha;
varying vec3 vN; varying vec3 vV;
void main(){
  vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
  vec3 v = normalize(vV);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float rim = pow(1.0 - ndv, 2.4);
  vec3 cyan = vec3(0.50, 0.84, 1.0);
  if (uMode < 0.5) {
    vec3 l1 = normalize(vec3(0.35, 0.75, 0.6)); vec3 l2 = normalize(vec3(-0.6, -0.2, 0.4));
    float d = 0.42 + 0.55 * max(dot(n, l1), 0.0) + 0.18 * max(dot(n, l2), 0.0);
    vec3 h = normalize(l1 + v); float sp = pow(max(dot(n, h), 0.0), 40.0) * 0.18;
    vec3 c = uColor * d + sp + cyan * rim * 0.32;
    c = mix(c, vec3(0.3, 0.9, 1.0), uSel * 0.22) + uSel * (rim * 0.9 + 0.06) * vec3(0.4, 0.9, 1.0);
    gl_FragColor = vec4(c, 1.0);
  } else {
    vec3 c = mix(cyan, uColor, 0.22);
    float a = 0.035 + 0.8 * rim;
    c = mix(c, vec3(1.0), uSel * 0.5); a = mix(a, 0.25 + rim, uSel);
    gl_FragColor = vec4(c, a * uAlpha);
  }
}`;
function makeMat(color, sel) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color).convertLinearToSRGB() }, uMode: { value: 0 }, uSel: { value: sel ? 1 : 0 }, uAlpha: { value: 1 } } });
}
function applyStyle() {
  const x = state.style === 'blau';
  for (const m of [...Object.values(mats), selMat]) {
    m.uniforms.uMode.value = x ? 1 : 0;
    m.transparent = x; m.depthWrite = !x; m.blending = x ? THREE.AdditiveBlending : THREE.NormalBlending; m.needsUpdate = true;
  }
  root.classList.toggle('xray', x);
  if (x && ghost) { ghost = false; applyMaterials(); }
  ui.style.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === state.style)));
  dirty = true;
}

/* ───────── Laden ───────── */
async function load() {
  const [meta, buf] = await Promise.all([
    fetch('koerper.json').then(r => { if (!r.ok) throw new Error('koerper.json'); return r.json(); }),
    fetchProgress('koerper.bin'),
  ]);
  const q = new Uint16Array(buf, 0, meta.posBytes / 2);
  const ix = new Uint16Array(buf, meta.posBytes);
  const [mx, my, mz] = meta.min, [sx, sy, sz] = meta.scale;
  for (const g of GROUPS) {
    mats[g[0]] = makeMat(g[2]);
    const gm = ghostMats[g[0]] = makeMat(g[2]);
    gm.uniforms.uMode.value = 1; gm.uniforms.uAlpha.value = .16; gm.transparent = true; gm.depthWrite = false; gm.blending = THREE.AdditiveBlending;
  }
  selMat = makeMat('#ffffff', true);
  meta.parts.forEach((p, i) => {
    const [vo, vn] = p.v, [io, inum] = p.i;
    const pos = new Float32Array(vn * 3);
    for (let k = 0; k < vn; k++) { const a = (vo + k) * 3; pos[k * 3] = q[a] * sx + mx; pos[k * 3 + 1] = q[a + 1] * sy + my; pos[k * 3 + 2] = q[a + 2] * sz + mz; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(ix.slice(io, io + inum), 1));
    geo.computeVertexNormals(); geo.computeBoundingSphere(); geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, (mats[p.g] || mats.knochen));
    mesh.userData.i = i;
    mesh.frustumCulled = true;
    scene.add(mesh);
    meshes.push(mesh);
    parts.push({ ...p, c: new THREE.Vector3(...p.c), off: new THREE.Vector3(), key: norm(p.d + ' ' + p.l + ' ' + p.e) });
  });
  // Mittelpunkt jeder Spalte für das Auseinanderziehen innerhalb der Schicht
  const sums = {};
  parts.forEach(p => { const c = grp(p.g).col; (sums[c] ||= { v: new THREE.Vector3(), n: 0 }); sums[c].v.add(p.c); sums[c].n++; });
  parts.forEach(p => { const s = sums[grp(p.g).col]; p.colCenter = s.v.clone().divideScalar(s.n); });
  const sk = parts.find(p => p.e === 'skin'); if (sk) bodyCY = sk.c.y;
}
async function fetchProgress(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(url);
  const total = +r.headers.get('content-length') || 0;
  if (!r.body || !total) return r.arrayBuffer();
  const reader = r.body.getReader(); const chunks = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; ui.prog.style.setProperty('--p', Math.min(1, got / total)); }
  const out = new Uint8Array(got); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

/* ───────── Sichtbarkeit und Zerlegen ───────── */
const visible = i => state.on[parts[i].g] && !hidden.has(i) && (!isolate || isolate.has(i));
function layout() {
  const cols = [...new Set(GROUPS.filter(g => state.on[g[0]]).map(g => g[3]))].sort((a, b) => a - b);
  const u = smooth(0, .62, state.t), w = smooth(.5, 1, state.t);
  // Schmaler Bildschirm (Hochformat): Schichten in zwei Reihen statt in einer
  const rows = camera.aspect < .8 && cols.length > 3 ? 2 : 1, per = Math.ceil(cols.length / rows);
  meshes.forEach((m, i) => {
    const p = parts[i], g = grp(p.g);
    m.visible = visible(i);
    const ci = cols.indexOf(g.col);
    if (ci < 0) p.off.set(0, 0, 0);
    else {
      const row = Math.floor(ci / per), c = ci % per, inRow = row < rows - 1 ? per : cols.length - per * (rows - 1);
      p.off.set((c - (inRow - 1) / 2) * SPACING * u, (-(row - (rows - 1) / 2) * ROW_H + (bodyCY - p.colCenter.y) * .8) * u, 0);
    }
    if (w > 0 && g.spread) p.off.addScaledVector(new THREE.Vector3().subVectors(p.c, p.colCenter), g.spread * w);
    m.position.copy(p.off);
  });
  dirty = true;
}
function computeFit(only) {
  const box = new THREE.Box3(), bb = new THREE.Box3();
  meshes.forEach((m, i) => {
    if (!m.visible || (only != null && i !== only)) return;
    bb.copy(m.geometry.boundingBox).translate(parts[i].off); box.union(bb);
  });
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const r = root.getBoundingClientRect();
  const topUi = ui.top.offsetHeight + 8, botUi = ui.bottom.offsetHeight + 96 + (ui.info.hidden ? 0 : ui.info.offsetHeight + 10);
  const usable = Math.max(.35, (r.height - topUi - botUi) / r.height);
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const dist = Math.max(size.y / 2 / (t * usable), size.x / 2 / (t * camera.aspect * .94)) * 1.14 + size.z * .3;
  // Bildmitte so verschieben, dass das Modell zwischen den Bedienelementen sitzt
  const shift = (botUi - topUi) / 2 / r.height * 2 * t * dist;
  fit.target.copy(c).add(new THREE.Vector3(0, -shift, 0).applyQuaternion(camera.quaternion));
  fit.dist = Math.min(controls.maxDistance, Math.max(controls.minDistance, dist));
}

/* ───────── Rendern ───────── */
function resize() {
  const r = root.getBoundingClientRect();
  if (!r.width || !r.height) return;
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
  dirty = true;
}
let lastT = 0;
function loop(now) {
  if (!running) return;
  requestAnimationFrame(loop);
  now = now || performance.now();
  const dt = Math.min(.25, lastT ? (now - lastT) / 1000 : .016); lastT = now;
  let moved = controls.update();
  if (autoFit) {
    const k = 1 - Math.exp(-dt * 9);
    const d = camera.position.distanceTo(controls.target);
    const dir = camera.position.clone().sub(controls.target).normalize();
    controls.target.lerp(fit.target, k);
    const nd = d + (fit.dist - d) * k;
    camera.position.copy(controls.target).addScaledVector(dir, nd);
    if (controls.target.distanceTo(fit.target) < fit.dist * .002 && Math.abs(nd - fit.dist) < fit.dist * .004) autoFit = false;
    moved = true;
  }
  if (moved) { dirty = true; lastMove = now; hideLabels(); }
  if (dirty) { renderer.render(scene, camera); dirty = false; }
  if (state.labels && !labelsShown && now - lastMove > 160) updateLabels();
}

/* ───────── Beschriftungen ───────── */
function hideLabels() { if (labelsShown) { ui.labels.classList.remove('on'); labelsShown = false; } }
function updateLabels() {
  labelsShown = true;
  const r = root.getBoundingClientRect(), W = r.width, H = r.height;
  const top = ui.top.offsetHeight + 14, bottom = H - ui.bottom.offsetHeight - 96;
  const cand = [];
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const v = new THREE.Vector3();
  let minX = W, maxX = 0;
  meshes.forEach((m, i) => {
    if (!m.visible || (ghost && i !== selected)) return;
    const p = parts[i];
    v.copy(p.c).add(p.off);
    const dist = v.distanceTo(camera.position);
    v.project(camera);
    if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) return;
    const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
    const k = H / 2 / (dist * t);
    minX = Math.min(minX, x - p.r * k * .6); maxX = Math.max(maxX, x + p.r * k * .6);
    if (y < top || y > bottom || x < 4 || x > W - 4) return;
    const size = Math.sqrt(p.a || 1) * k;            // Größe auf dem Bildschirm (aus der Oberfläche)
    if (size < 9) return;
    cand.push({ i, x, y, size, col: grp(p.g).col, ndc: new THREE.Vector2(v.x, v.y) });
  });
  cand.sort((a, b) => b.size - a.size);
  const xray = state.style === 'blau' || (ghost && selected >= 0);
  const maxN = Math.max(4, Math.min(W < 500 ? 10 : 16, Math.floor((bottom - top) / 40) * 2));
  const vis = meshes.filter(m => m.visible);
  const ok = c => {
    if (xray) return true;
    raycaster.setFromCamera(c.ndc, camera);
    const hit = raycaster.intersectObjects(vis, false)[0];
    return hit && hit.object.userData.i === c.i;
  };
  const pick = [], tried = new Set();
  const tryAdd = c => {
    if (tried.has(c.i) || pick.length >= maxN) return false;
    tried.add(c.i);
    if (pick.some(p => Math.hypot(p.x - c.x, p.y - c.y) < 30)) return false;
    if (!ok(c)) return false;
    pick.push(c); return true;
  };
  // Erst das größte sichtbare Teil jeder Schicht, dann nach Größe auffüllen
  const cols = [...new Set(cand.map(c => c.col))];
  for (const col of cols) for (const c of cand.filter(c => c.col === col).slice(0, 6)) if (tryAdd(c)) break;
  for (const c of cand.slice(0, 120)) tryAdd(c);
  if (selected >= 0 && meshes[selected].visible && !pick.some(p => p.i === selected)) {
    const c = cand.find(c => c.i === selected); if (c) { if (pick.length >= maxN) pick.pop(); pick.push(c); }
  }
  const maxW = Math.min(W * .4, 190);
  const Lx = Math.max(minX - 12, maxW + 8), Rx = Math.min(maxX + 12, W - maxW - 8);
  const sides = { L: pick.filter(p => p.x < (Lx + Rx) / 2), R: pick.filter(p => p.x >= (Lx + Rx) / 2) };
  ui.labels.innerHTML = '<svg></svg>' + ['L', 'R'].map(s => sides[s].map(p => {
    const P = parts[p.i];
    return `<button class="kl ${s}${p.i === selected ? ' sel' : ''}" data-i="${p.i}" style="${s === 'L' ? 'right:' + (W - Lx) : 'left:' + Rx}px;max-width:${maxW}px"><b>${esc(P.d)}</b><span>${esc(P.l)}${P.s ? ' · ' + sideTxt(P.s) : ''}</span></button>`;
  }).join('')).join('');
  const els = [...ui.labels.querySelectorAll('.kl')];
  const all = [...sides.L, ...sides.R];
  all.forEach((p, k) => { p.el = els[k]; p.h = els[k].offsetHeight; });
  const lines = [];
  for (const s of ['L', 'R']) {
    // Nur so viele Namen, wie zwischen die Bedienelemente passen – die kleinsten Teile fallen weg
    let arr = sides[s];
    const fits = () => arr.reduce((h, p) => h + p.h + 5, 0) <= bottom - top;
    while (arr.length && !fits()) { const k = arr.reduce((m, p, j) => p.i !== selected && p.size < arr[m].size ? j : m, arr.findIndex(p => p.i !== selected)); if (k < 0) break; arr[k].el.remove(); arr.splice(k, 1); }
    arr = arr.sort((a, b) => a.y - b.y);
    let prev = top;
    arr.forEach(p => { p.ly = Math.max(p.y - p.h / 2, prev); prev = p.ly + p.h + 5; });
    let over = prev - 5 - bottom;
    for (let k = arr.length - 1; k >= 0 && over > 0; k--) {
      arr[k].ly -= over;
      over = k > 0 ? arr[k - 1].ly + arr[k - 1].h + 5 - arr[k].ly : 0;
    }
    arr.forEach(p => {
      p.el.style.top = p.ly + 'px';
      const ly = p.ly + p.h / 2, ex = s === 'L' ? Lx : Rx;
      lines.push(`<polyline points="${ex},${ly} ${ex + (s === 'L' ? 8 : -8)},${ly} ${p.x},${p.y}"/><circle cx="${p.x}" cy="${p.y}" r="2.6"/>`);
    });
  }
  ui.labels.querySelector('svg').outerHTML = `<svg width="${W}" height="${H}">${lines.join('')}</svg>`;
  requestAnimationFrame(() => ui.labels.classList.add('on'));
}

/* ───────── Auswahl ───────── */
function applyMaterials() {
  const gh = ghost && selected >= 0;
  if (selected >= 0) selMat.uniforms.uColor.value.copy((mats[parts[selected].g] || mats.knochen).uniforms.uColor.value);
  meshes.forEach((m, k) => { const g = parts[k].g; m.material = k === selected ? selMat : gh ? (ghostMats[g] || ghostMats.knochen) : (mats[g] || mats.knochen); });
  dirty = true;
}
function select(i, focus) {
  selected = i;
  // Fokus: gewähltes Teil farbig, der Rest wird durchsichtig – so sieht man auch innere Organe
  ghost = i >= 0 && !!focus && state.style !== 'blau';
  applyMaterials();
  if (i >= 0) {
    const p = parts[i], g = grp(p.g);
    ui.info.innerHTML = `
      <div class="ki-head"><span class="kdot" style="background:${g.color}"></span><span class="ki-g">${esc(g.name)}${p.s ? ' · ' + sideTxt(p.s) : ''}</span>
        <button class="ki-x" type="button" aria-label="Schließen" data-a="close">✕</button></div>
      <h3>${esc(p.d)}</h3><p class="ki-la">${esc(p.l)} <span class="ki-en">· engl. ${esc(p.e)}</span></p>
      <div class="ki-act"><button type="button" data-a="focus">Zoomen</button><button type="button" data-a="solo">Nur das zeigen</button><button type="button" data-a="hide">Ausblenden</button></div>`;
    ui.info.hidden = false; ui.info.classList.remove('pop'); void ui.info.offsetWidth; ui.info.classList.add('pop');
    if (focus) { computeFit(i); fit.dist = Math.max(fit.dist * 1.8, 420); autoFit = true; }
  } else ui.info.hidden = true;
  labelsShown = false; dirty = true;
}
function updateReset() { ui.showAll.hidden = !hidden.size && !isolate; }
function pickAt(cx, cy) {
  const r = root.getBoundingClientRect();
  const ndc = new THREE.Vector2((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(meshes.filter(m => m.visible), false)[0];
  select(hit ? hit.object.userData.i : -1);
}

/* ───────── Oberfläche ───────── */
function buildUI() {
  root.innerHTML = `
  <canvas class="kcv"></canvas>
  <div class="klabels"></div>
  <div class="ktop">
    <div class="ksearch glass"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" placeholder="Körperteil suchen (deutsch oder lateinisch)" autocomplete="off" aria-label="Körperteil suchen"></div>
    <div class="kres glass" hidden></div>
    <div class="kgroups" role="group" aria-label="Schichten ein- und ausblenden">
      <button class="kg all" type="button" data-g="*">Alle</button>
      ${GROUPS.map(g => `<button class="kg" type="button" data-g="${g[0]}"><span class="kdot" style="background:${g[2]}"></span>${g[1]}</button>`).join('')}
    </div>
    <button class="chip kshow" type="button" hidden>Alle Teile wieder einblenden</button>
    <p class="kcredit">3D-Modell: BodyParts3D, © DBCLS, CC BY-SA 2.1 JP</p>
  </div>
  <div class="kinfo glass" hidden></div>
  <div class="kbottom glass">
    <div class="krow"><span class="kend">Ganz</span><input class="kslide" type="range" min="0" max="1000" value="0" aria-label="Körper zerlegen"><span class="kend">Zerlegt</span></div>
    <div class="krow">
      <div class="seg kstyle"><button type="button" data-v="farbe">Farbe</button><button type="button" data-v="blau">Blaupause</button></div>
      <button class="chip klab" type="button" aria-pressed="true">Namen</button>
      <button class="chip kreset" type="button" aria-label="Ansicht zurücksetzen">↺</button>
    </div>
  </div>
  <div class="kload"><div class="kprog"></div><span>Modell wird geladen …</span></div>`;
  const $ = s => root.querySelector(s);
  ui = { cv: $('.kcv'), labels: $('.klabels'), top: $('.ktop'), bottom: $('.kbottom'), info: $('.kinfo'), slide: $('.kslide'), style: $('.kstyle'),
    lab: $('.klab'), search: $('.ksearch input'), res: $('.kres'), groups: $('.kgroups'), showAll: $('.kshow'), load: $('.kload'), prog: $('.kprog') };
  syncGroups();
  ui.lab.setAttribute('aria-pressed', String(state.labels));

  ui.slide.addEventListener('input', () => { state.t = ui.slide.value / 1000; layout(); computeFit(); autoFit = true; hideLabels(); lastMove = performance.now(); });
  ui.style.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; state.style = b.dataset.v; save(); applyStyle(); labelsShown = false; });
  ui.lab.addEventListener('click', () => { state.labels = !state.labels; save(); ui.lab.setAttribute('aria-pressed', String(state.labels)); if (!state.labels) { ui.labels.classList.remove('on'); ui.labels.innerHTML = ''; } labelsShown = false; });
  $('.kreset').addEventListener('click', () => {
    hidden.clear(); isolate = null; select(-1); state.t = 0; ui.slide.value = 0; updateReset();
    camera.position.set(0, 900, 4000); controls.target.set(0, 900, 100); layout(); computeFit(); autoFit = true;
  });
  ui.showAll.addEventListener('click', () => { hidden.clear(); isolate = null; updateReset(); layout(); computeFit(); autoFit = true; });

  // Schichten: Tippen schaltet um, langes Drücken zeigt nur diese Schicht
  let lp = null, lpDone = false;
  ui.groups.addEventListener('pointerdown', e => {
    const b = e.target.closest('.kg'); if (!b || b.dataset.g === '*') return;
    lpDone = false; lp = setTimeout(() => { lpDone = true; for (const g of GROUPS) state.on[g[0]] = g[0] === b.dataset.g; afterGroups(); if (navigator.vibrate) navigator.vibrate(10); }, 520);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => ui.groups.addEventListener(ev, () => clearTimeout(lp)));
  ui.groups.addEventListener('scroll', () => clearTimeout(lp), { passive: true });
  ui.groups.addEventListener('click', e => {
    const b = e.target.closest('.kg'); if (!b) return;
    if (lpDone) { lpDone = false; return; }
    if (b.dataset.g === '*') { const all = GROUPS.every(g => state.on[g[0]]); for (const g of GROUPS) state.on[g[0]] = !all; if (all) state.on.knochen = true; }
    else state.on[b.dataset.g] = !state.on[b.dataset.g];
    afterGroups();
  });

  ui.info.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a || selected < 0) return;
    const i = selected;
    if (a === 'close') select(-1);
    else if (a === 'focus') select(i, true);
    else if (a === 'solo') { isolate = new Set([i]); updateReset(); layout(); select(i, true); }
    else if (a === 'hide') { hidden.add(i); select(-1); updateReset(); layout(); }
  });
  ui.labels.addEventListener('click', e => { const b = e.target.closest('.kl'); if (b) select(+b.dataset.i); });

  // Suche
  ui.search.addEventListener('input', () => {
    const q = norm(ui.search.value.trim());
    if (q.length < 2) { ui.res.hidden = true; return; }
    const words = q.split(/\s+/);
    const hits = parts.map((p, i) => ({ p, i })).filter(({ p }) => words.every(w => p.key.includes(w)))
      .sort((a, b) => (norm(a.p.d).startsWith(words[0]) ? 0 : 1) - (norm(b.p.d).startsWith(words[0]) ? 0 : 1) || a.p.d.length - b.p.d.length).slice(0, 40);
    ui.res.innerHTML = hits.length ? hits.map(({ p, i }) => `<button type="button" data-i="${i}"><span class="kdot" style="background:${grp(p.g).color}"></span><span><b>${esc(p.d)}${p.s ? ' <i>' + sideTxt(p.s) + '</i>' : ''}</b><small>${esc(p.l)}</small></span></button>`).join('') : '<p class="muted">Nichts gefunden.</p>';
    ui.res.hidden = false;
  });
  ui.search.addEventListener('keydown', e => { if (e.key === 'Escape') { ui.search.value = ''; ui.res.hidden = true; ui.search.blur(); } });
  ui.res.addEventListener('click', e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    const i = +b.dataset.i, p = parts[i];
    if (!state.on[p.g]) { state.on[p.g] = true; syncGroups(); save(); }
    hidden.delete(i); if (isolate && !isolate.has(i)) isolate = null;
    ui.res.hidden = true; ui.search.value = ''; ui.search.blur(); updateReset();
    layout(); select(i, true);
  });

  // Tippen aufs Modell wählt ein Teil aus (im Capture-Durchlauf, damit die Drehsteuerung nichts verschluckt)
  let down = null;
  const onDown = e => { if (e.target !== ui.cv) { return; } down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, moved: false }; ui.res.hidden = true; };
  const onMove = e => { if (down && e.pointerId === down.id && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) down.moved = true; };
  const onUp = e => {
    if (!down || e.pointerId !== down.id) { down = null; return; }
    const d = down; down = null;
    if (!d.moved && performance.now() - d.t < 600 && running) pickAt(d.x, d.y);
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', () => { down = null; }, true);
  // Zweiter Finger = Zoomen, kein Antippen
  ui.cv.addEventListener('touchstart', e => { if (e.touches.length > 1 && down) down.moved = true; }, { passive: true });
}
function syncGroups() {
  ui.groups.querySelectorAll('.kg').forEach(b => {
    const on = b.dataset.g === '*' ? GROUPS.every(g => state.on[g[0]]) : state.on[b.dataset.g];
    b.setAttribute('aria-pressed', String(!!on));
  });
}
function afterGroups() {
  syncGroups(); save();
  if (selected >= 0 && !state.on[parts[selected].g]) select(-1);
  layout(); computeFit(); autoFit = true; labelsShown = false;
}

/* ───────── Start ───────── */
let started = false;
export async function open(el) {
  root = el;
  if (!started) {
    started = true;
    buildUI();
    renderer = new THREE.WebGLRenderer({ canvas: ui.cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(30, 1, 20, 40000);
    camera.position.set(0, 900, 4000);
    controls = new OrbitControls(camera, ui.cv);
    controls.target.set(0, 900, 100);
    controls.enableDamping = true; controls.dampingFactor = .12; controls.rotateSpeed = .8;
    controls.minDistance = 120; controls.maxDistance = 16000; controls.screenSpacePanning = true;
    controls.addEventListener('start', () => { autoFit = false; hideLabels(); });
    raycaster = new THREE.Raycaster();
    new ResizeObserver(() => { resize(); if (parts.length) { layout(); computeFit(); autoFit = true; } labelsShown = false; }).observe(root);
    resize();
    try {
      await load();
      ui.load.hidden = true;
      applyStyle(); layout(); computeFit();
      camera.position.set(fit.target.x, fit.target.y, fit.target.z + fit.dist * 1.5); controls.target.copy(fit.target);
      autoFit = true;
    } catch (err) {
      ui.load.innerHTML = '<span>Das 3D-Modell konnte nicht geladen werden. Beim ersten Öffnen braucht die App einmal Internet.</span>';
      console.error(err);
    }
  }
  running = true; dirty = true; lastT = 0; resize(); requestAnimationFrame(loop);
}
export function pause() { running = false; }
