// PDoc · Körper: 3D-Explosionsmodell des Menschen.
// Modell: Z-Anatomy (CC BY-SA 4.0) auf Basis von BodyParts3D (© DBCLS, CC BY-SA 2.1 JP); Niere und Haut aus BodyParts3D.
// Für die App vereinfacht, mit klinischen, deutschen und lateinischen Namen versehen.
// Darstellung: wenige Zeichenaufrufe (ein Gitter je Farbe); Verschiebung und Sichtbarkeit je Teil stehen in einer Textur,
// Antippen und Beschriftung lesen einen Farbcode-Puffer (jede Teilnummer als Farbe).
import * as THREE from './three.module.js';
import { OrbitControls } from './OrbitControls.js';

const GROUPS = [
  // id, Name, Farbe, Schicht beim Zerlegen, Streuung innerhalb der Schicht
  ['haut', 'Haut', '#e3b496', 0, 0],
  ['muskeln', 'Muskeln', '#c2524b', 1, .22],
  ['baender', 'Sehnen & Bänder', '#d9cfa6', 1, .22],
  ['knochen', 'Knochen & Zähne', '#ece5d6', 2, .26],
  ['knorpel', 'Knorpel & Bandscheiben', '#8fd0df', 2, .26],
  ['arterien', 'Arterien', '#e23b3b', 3, .14],
  ['venen', 'Venen', '#4573e6', 3, .14],
  ['lymphe', 'Lymphsystem', '#86c98a', 3, .14],
  ['gehirn', 'Gehirn & Rückenmark', '#eaa5b6', 4, .3],
  ['nerven', 'Nerven', '#f3d23c', 4, .08],
  ['sinne', 'Auge & Tränenwege', '#86d6c6', 4, .5],
  ['herz', 'Herz', '#c4343f', 5, .7],
  ['lunge', 'Lunge', '#e6a3ae', 5, .5],
  ['atemwege', 'Atemwege', '#9cc5f2', 5, .5],
  ['verdauung', 'Verdauung', '#cf9a58', 5, .55],
  ['urogenital', 'Harn- & Geschlechtsorgane', '#d9a44c', 5, .55],
  ['druesen', 'Drüsen & Milz', '#9e7fd0', 5, .55],
];
const LAYERS = ['Haut', 'Muskeln', 'Skelett', 'Gefäße', 'Nervensystem', 'Organe'];
// Organe in eigenen Farben, damit man sie auseinanderhält (sonst Farbe der Gruppe)
const ORGAN_COLORS = [
  [/segment of liver|^liver$/i, '#9a4436'], [/gallbladder|cystic duct|hepatic duct|bile duct|biliary/i, '#5aa36a'],
  [/^stomach$/i, '#d98a7e'], [/oesophagus|esophagus|pharynx/i, '#cf8574'], [/pancrea/i, '#e7c779'], [/duodenum/i, '#e0a35e'], [/jejunum|ileum|ileal/i, '#e3ad72'],
  [/colon|appendix|rectum|taenia|caecum|cecum|anal canal/i, '#c98f55'], [/mesentery|mesocolon|mesoappendix/i, '#e8d3a6'], [/tongue/i, '#d77a7a'], [/gingiva/i, '#e59a9a'],
  [/parotid|submandibular|sublingual/i, '#e6b9a0'], [/kidney|renal/i, '#a5463c'], [/ureter|urinary bladder|urethra/i, '#e3b65c'], [/testis|epididymis/i, '#c99ab3'],
  [/prostate|seminal|deferens|ejaculatory/i, '#c48aa0'], [/spleen/i, '#7c3550'], [/suprarenal|adrenal/i, '#e4a23a'], [/thymus/i, '#b6a0d6'],
  [/^sclera$|segment of eyeball/i, '#f1ece2'], [/^cornea$|^iris$/i, '#557a99'], [/^lens$|vitreous|anterior chamber/i, '#d6e6ee'], [/^retina$/i, '#d9776a'],
  [/orbicularis oculi/i, '#c2524b'], [/tarsus$/i, '#e6d2b6'], [/chorda tympani/i, '#f3d23c'], [/choroid plexus/i, '#eaa5b6'],
  [/thyroid gland|parathyroid/i, '#c46b8a'], [/hypophysis|pineal/i, '#d79bb6'], [/tonsil/i, '#d98aa3'], [/trachea|bronch/i, '#a9cdf3'], [/epiglottis|laryn|nasal cavity/i, '#8fd0df'],
];
const partColor = p => { for (const [re, c] of ORGAN_COLORS) if (re.test(p.e)) return c; return grp(p.g).color; };
const G = Object.fromEntries(GROUPS.map(([id, name, color, col, spread]) => [id, { id, name, color, col, spread }]));
const grp = id => G[id] || G.knochen;
const RECON = { Kidney: 'Niere aus BodyParts3D (die Z-Anatomy-Niere hat eine nicht freie Lizenz).', Skin: 'Haut aus BodyParts3D, an das Skelett dieses Modells angepasst und nach den Körperregionen von Z-Anatomy aufgeteilt.',
  'Spinal cord': 'Als Strang im Wirbelkanal nachgebildet (Maße nach Lehrbuch); die Vorlage ließ sich ohne Blender nicht übernehmen.' };
const SPACING = 700;           // Abstand der Schichten in mm
const ROW_H = 2250;            // Abstand der Reihen auf schmalen Bildschirmen
const KEY = 'pdoc.body';

let root, ui = {}, renderer, scene, camera, controls;
let parts = [], buckets = [], ghostGroup, pickMat, ghost = false;
let offTex, offData, partVis, pickRT = null, pickBuf = null, pickW = 0, pickH = 0, pickFresh = false;
const TEXW = 256;
const U = { off: { value: null }, texW: { value: TEXW }, sel: { value: -1 }, clip: { value: new THREE.Vector4(0, 0, 1, 1e6) }, clipOn: { value: 0 }, pulse: { value: 0 } };   // gemeinsame Uniforms aller Materialien
const defOn = Object.fromEntries(GROUPS.map(g => [g[0], true]));
let state = { on: { ...defOn }, t: 0, style: 'farbe', labels: true };
let hidden = new Set(), isolate = null, selected = -1, focusCol = null;
let dirty = true, running = false, autoFit = true, lastMove = 0, labelsShown = false;
let fitMode = { type: 'all' };
// Schnittebene: Achse (frontal / quer / seitlich) und Lage (0…1 über den Körper)
const cut = { on: false, ax: 'z', v: { z: .5, y: .62, x: .5 } };
let anat = null, cutFrame = null;                // anatomische Ausdehnung des ganzen Körpers (für den Schnitt-Regler)
const fit = { target: new THREE.Vector3(), dist: 2500, dir: null };
const colBox = {};             // Bildschirm-unabhängige Box je Schicht (für Beschriftung und Fokus)

try {
  const s = JSON.parse(localStorage.getItem(KEY) || '{}');
  if (s.style) state.style = s.style;
  if (typeof s.labels === 'boolean') state.labels = s.labels;
  if (s.on) for (const g of GROUPS) if (typeof s.on[g[0]] === 'boolean') state.on[g[0]] = s.on[g[0]];
} catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ on: state.on, style: state.style, labels: state.labels })); } catch (e) {} };
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sideTxt = s => s === 'l' ? 'links' : s === 'r' ? 'rechts' : '';
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// zweite Zeile: deutscher Name, wenn der klinische Name anders lautet, sonst Latein
const sub = p => norm(p.d) !== norm(p.k) ? p.d : p.l !== p.k ? p.l : '';

/* ───────── Darstellung ───────── */
// Vertex-Shader: Verschiebung (rgb) und Zustand (a: 0 aus, 1 sichtbar, 2 durchsichtig) aus der Textur je Teil
const VERT = `
attribute float aPart; attribute float aAO;
uniform sampler2D uOff; uniform float uTexW; uniform float uPass; uniform float uSel; uniform vec4 uClip;
varying vec3 vN; varying vec3 vV; varying float vSel; varying float vId; varying float vAO; varying float vClip;
void main(){
  ivec2 tc = ivec2(int(mod(aPart, uTexW)), int(floor(aPart / uTexW)));
  vec4 o = texelFetch(uOff, tc, 0);
  bool isSel = abs(aPart - uSel) < 0.5;
  bool solid = (o.a > 0.5 && o.a < 1.5) || (isSel && o.a > 0.5);
  bool show = uPass > 0.5 && uPass < 1.5 ? (o.a > 1.5 && !isSel) : solid;
  if (!show) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vN = vec3(0.0); vV = vec3(0.0); vSel = 0.0; vId = 0.0; vAO = 1.0; vClip = -1.0; return; }
  vAO = aAO; vClip = dot(position, uClip.xyz) - uClip.w;     // Schnittebene in anatomischer Lage (auch beim Zerlegen)
  vec4 mv = modelViewMatrix * vec4(position + o.rgb, 1.0);
  vN = normalize(normalMatrix * normal); vV = -mv.xyz; vSel = isSel ? 1.0 : 0.0; vId = aPart;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform vec3 uColor; uniform float uMode; uniform float uAlpha; uniform float uClipOn; uniform float uPulse;
varying vec3 vN; varying vec3 vV; varying float vSel; varying float vAO; varying float vClip;
void main(){
  if (uClipOn > 0.5 && vClip > 0.0) discard;
  // Schnittfläche: durch den Schnitt sieht man die Innenseite – wie im CT als gefüllte Fläche zeichnen
  if (uClipOn > 0.5 && !gl_FrontFacing && uMode < 0.5) {
    float e = smoothstep(-2.5, 0.0, vClip);
    vec3 cc = uColor * (0.80 + 0.10 * vSel) + 0.05 - e * 0.12;
    gl_FragColor = vec4(mix(cc, vec3(0.45, 0.92, 1.0), vSel * 0.25), 1.0); return;
  }
  vec3 n = normalize(vN); if(!gl_FrontFacing) n = -n;
  float ao = 0.42 + 0.58 * vAO;
  vec3 v = normalize(vV);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  float rim = pow(1.0 - ndv, 2.4);
  vec3 cyan = vec3(0.50, 0.84, 1.0);
  float uSel = vSel;
  if (uMode < 0.5) {
    vec3 l1 = normalize(vec3(0.35, 0.75, 0.6)); vec3 l2 = normalize(vec3(-0.6, -0.2, 0.4));
    float hemi = 0.5 + 0.5 * n.y;
    float d = (0.36 + 0.14 * hemi) * ao + (0.50 * max(dot(n, l1), 0.0) + 0.16 * max(dot(n, l2), 0.0)) * (0.55 + 0.45 * ao);
    vec3 h = normalize(l1 + v); float sp = pow(max(dot(n, h), 0.0), 40.0) * 0.16 * ao;
    vec3 c = uColor * d + sp + cyan * rim * 0.28;
    c = mix(c, vec3(0.3, 0.9, 1.0), uSel * (0.18 + 0.5 * uPulse)) + uSel * (rim * 0.9 + 0.05 + 0.25 * uPulse) * vec3(0.4, 0.9, 1.0);
    gl_FragColor = vec4(c, 1.0);
  } else {
    vec3 c = mix(cyan, uColor, 0.25) * 0.85;
    float a = 0.006 + 0.3 * pow(rim, 1.7);              // sehr zart: über 2.500 Teile liegen übereinander
    c = mix(c, vec3(1.0), uSel * 0.5); a = mix(a, 0.3 + rim, uSel);
    gl_FragColor = vec4(c, a * uAlpha);
  }
}`;
// Farbcode-Puffer: Teilnummer + 1 als Farbe (rot = untere 8 Bit, grün = obere)
const PICK_FRAG = `
uniform float uClipOn; varying float vId; varying float vClip;
void main(){ if (uClipOn > 0.5 && vClip > 0.0) discard; float id = floor(vId + 0.5) + 1.0; gl_FragColor = vec4(mod(id, 256.0) / 255.0, floor(id / 256.0) / 255.0, 0.0, 1.0); }`;
function makeMat(color, pass) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: pass === 2 ? PICK_FRAG : FRAG, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color || '#ffffff').convertLinearToSRGB() }, uMode: { value: pass === 1 ? 1 : 0 }, uAlpha: { value: pass === 1 ? .11 : 1 },
      uPass: { value: pass }, uOff: U.off, uTexW: U.texW, uSel: U.sel, uClip: U.clip, uClipOn: U.clipOn, uPulse: U.pulse } });
}
function applyStyle() {
  const x = state.style === 'blau';
  for (const b of buckets) {
    const m = b.mat;
    m.uniforms.uMode.value = x ? 1 : 0;
    m.transparent = x; m.depthWrite = !x; m.blending = x ? THREE.AdditiveBlending : THREE.NormalBlending; m.needsUpdate = true;
  }
  root.classList.toggle('xray', x);
  if (x && ghost) ghost = false;
  applyMaterials();
  ui.styleBtn.setAttribute('aria-pressed', String(x));
  dirty = true; labelsShown = false;
}

/* ───────── Laden ───────── */
async function load() {
  const [meta, buf] = await Promise.all([
    fetch('koerper.json').then(r => { if (!r.ok) throw new Error('koerper.json'); return r.json(); }),
    fetchProgress('koerper.bin'),
  ]);
  // Hinweis zeigen, bevor das (synchrone) Aufbauen der Teile beginnt
  ui.load.querySelector('span').textContent = 'Modell wird aufgebaut …';
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
  const q = new Uint16Array(buf, 0, meta.posBytes / 2);
  const ix = new Uint16Array(buf, meta.posBytes, (meta.idxBytes || buf.byteLength - meta.posBytes) / 2);
  // Umgebungsverdeckung je Eckpunkt (beim Bauen berechnet): Falten und Nischen werden dunkler
  const aoAll = meta.aoBytes ? new Uint8Array(buf, meta.posBytes + meta.idxBytes, meta.aoBytes) : null;
  const [mx, my, mz] = meta.min, [sx, sy, sz] = meta.scale;
  const N = meta.parts.length;
  // Teile nach Farbe bündeln: je Farbe ein Gitter (deckend) und ein zweites Netz darauf (durchsichtig)
  const byColor = new Map();
  meta.parts.forEach((p, i) => {
    const col = partColor(p);
    const k = p.k || p.d;
    const P = { ...p, k, color: col, c: new THREE.Vector3(...p.c), n: new THREE.Vector3(...(p.n || p.c)), off: new THREE.Vector3(), col: grp(p.g).col,
      bmin: new THREE.Vector3(1e9, 1e9, 1e9), bmax: new THREE.Vector3(-1e9, -1e9, -1e9),
      key: norm(k + ' ' + p.d + ' ' + p.l + ' ' + p.e + (p.g === 'haut' ? ' haut cutis region' : '')), kk: norm(k), dk: norm(p.d) };
    parts.push(P);
    let b = byColor.get(col); if (!b) byColor.set(col, b = { color: col, list: [], nv: 0, ni: 0 });
    b.list.push(i); b.nv += p.v[1]; b.ni += p.i[1];
  });
  ghostGroup = new THREE.Group(); ghostGroup.renderOrder = 1;
  for (const b of byColor.values()) {
    const pos = new Float32Array(b.nv * 3), pid = new Float32Array(b.nv), idx = new Uint32Array(b.ni), ao = new Uint8Array(b.nv).fill(255);
    let vb = 0, ib = 0;
    for (const i of b.list) {
      const P = parts[i], [vo, vn] = P.v, [io, inum] = P.i;
      const lo = P.bmin, hi = P.bmax;
      for (let k = 0; k < vn; k++) {
        const a = (vo + k) * 3, o = (vb + k) * 3;
        const x = q[a] * sx + mx, y = q[a + 1] * sy + my, z = q[a + 2] * sz + mz;
        pos[o] = x; pos[o + 1] = y; pos[o + 2] = z; pid[vb + k] = i; if (aoAll) ao[vb + k] = aoAll[vo + k];
        if (x < lo.x) lo.x = x; if (y < lo.y) lo.y = y; if (z < lo.z) lo.z = z;
        if (x > hi.x) hi.x = x; if (y > hi.y) hi.y = y; if (z > hi.z) hi.z = z;
      }
      for (let k = 0; k < inum; k++) idx[ib + k] = ix[io + k] + vb;
      vb += vn; ib += inum;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPart', new THREE.BufferAttribute(pid, 1));
    geo.setAttribute('aAO', new THREE.BufferAttribute(ao, 1, true));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    // Haut besteht aus vielen Regionen: Normalen an den Nahtstellen angleichen, sonst sieht man Kanten
    if (b.list.every(i => parts[i].g === 'haut') && b.list.length > 3) smoothSeams(geo);
    const mat = makeMat(b.color, 0), gmat = makeMat(b.color, 1);
    gmat.transparent = true; gmat.depthWrite = false; gmat.blending = THREE.AdditiveBlending;
    const mesh = new THREE.Mesh(geo, mat), gmesh = new THREE.Mesh(geo, gmat);
    mesh.frustumCulled = gmesh.frustumCulled = false; gmesh.renderOrder = 1;
    scene.add(mesh); ghostGroup.add(gmesh);
    buckets.push({ color: b.color, geo, mat, gmat, mesh, gmesh, skin: b.list.every(i => parts[i].g === 'haut') });
    // zwischendurch Luft lassen: Safari muss Gesten jederzeit beantworten können (sonst zoomt es die ganze Seite)
    await new Promise(r => setTimeout(r, 0));
  }
  scene.add(ghostGroup);
  pickMat = makeMat(null, 2);
  // Textur mit Verschiebung und Zustand je Teil
  const TH = Math.ceil(N / TEXW);
  offData = new Float32Array(TEXW * TH * 4); partVis = new Uint8Array(N);
  offTex = new THREE.DataTexture(offData, TEXW, TH, THREE.RGBAFormat, THREE.FloatType);
  offTex.minFilter = offTex.magFilter = THREE.NearestFilter; offTex.needsUpdate = true;
  U.off.value = offTex;
  // Mittelpunkt jeder Schicht für das Auseinanderziehen innerhalb der Schicht
  const sums = {};
  parts.forEach(p => { (sums[p.col] ||= { v: new THREE.Vector3(), n: 0 }); sums[p.col].v.add(p.c); sums[p.col].n++; });
  parts.forEach(p => { const s = sums[p.col]; p.colCenter = s.v.clone().divideScalar(s.n); });
  anat = new THREE.Box3(); parts.forEach(p => { if (p.g !== 'haut' || !/hair/i.test(p.e)) { anat.expandByPoint(p.bmin); anat.expandByPoint(p.bmax); } });
}
function smoothSeams(geo) {
  const pos = geo.attributes.position.array, nor = geo.attributes.normal.array, acc = new Map();
  const key = k => Math.round(pos[k] * 20) + ',' + Math.round(pos[k + 1] * 20) + ',' + Math.round(pos[k + 2] * 20);
  for (let k = 0; k < pos.length; k += 3) {
    const id = key(k); let a = acc.get(id); if (!a) acc.set(id, a = [0, 0, 0]);
    a[0] += nor[k]; a[1] += nor[k + 1]; a[2] += nor[k + 2];
  }
  for (let k = 0; k < pos.length; k += 3) {
    const a = acc.get(key(k)), l = Math.hypot(a[0], a[1], a[2]) || 1;
    nor[k] = a[0] / l; nor[k + 1] = a[1] / l; nor[k + 2] = a[2] / l;
  }
  geo.attributes.normal.needsUpdate = true;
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
const activeCols = () => [...new Set(parts.filter((p, i) => visible(i)).map(p => p.col))].sort((a, b) => a - b);
const exploded = () => state.t > .3 && activeCols().length > 1;
function layout() {
  const cols = activeCols(), n = cols.length;
  const w = smooth(.66, 1, state.t);
  // Schmaler Bildschirm (Hochformat): Schichten in zwei Reihen statt in einer
  const rows = camera.aspect < .8 && n > 3 ? 2 : 1, per = Math.ceil(n / rows);
  const sx = SPACING * (1 + .55 * w), sy = ROW_H * (1 + .12 * w);
  const target = {};
  cols.forEach((c, ci) => {
    const row = Math.floor(ci / per), k = ci % per, inRow = row < rows - 1 ? per : n - per * (rows - 1);
    // Schichten gleiten nacheinander heraus: erst die Haut, dann die Muskeln …
    const u = smooth(ci * .065, ci * .065 + .36, state.t);
    target[c] = new THREE.Vector3((k - (inRow - 1) / 2) * sx * u, -(row - (rows - 1) / 2) * sy * u, 0);
  });
  const tmp = new THREE.Vector3();
  for (const c in colBox) delete colBox[c];
  const bb = new THREE.Box3();
  parts.forEach((p, i) => {
    const g = grp(p.g);
    partVis[i] = visible(i) ? 1 : 0;
    p.off.copy(target[p.col] || tmp.set(0, 0, 0));
    if (w > 0 && g.spread) p.off.addScaledVector(tmp.subVectors(p.c, p.colCenter), g.spread * w);
    offData[i * 4] = p.off.x; offData[i * 4 + 1] = p.off.y; offData[i * 4 + 2] = p.off.z;
    if (!partVis[i]) return;
    bb.min.copy(p.bmin).add(p.off); bb.max.copy(p.bmax).add(p.off);
    (colBox[p.col] ||= new THREE.Box3()).union(bb);          // Boxen je Schicht
  });
  if (focusCol != null && !colBox[focusCol]) setFocusCol(null, true);
  applyMaterials();
}
function computeFit() {
  const box = new THREE.Box3(), bb = new THREE.Box3();
  const only = fitMode.type === 'part' ? fitMode.v : null, col = fitMode.type === 'col' ? fitMode.v : null;
  parts.forEach((p, i) => {
    if (!partVis[i] || (only != null && i !== only) || (col != null && p.col !== col)) return;
    bb.min.copy(p.bmin).add(p.off); bb.max.copy(p.bmax).add(p.off); box.union(bb);
  });
  if (box.isEmpty()) return;
  if (fitMode.type === 'slab') { const d = U.clip.value.w; box.min.y = Math.max(box.min.y, d - 230); box.max.y = Math.min(box.max.y, d + 5); if (box.isEmpty()) return; }   // Querschnitt: die Scheibe füllt das Bild
  const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const r = root.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const { top, bottom } = safeArea(r.height);
  const usable = Math.max(.3, (bottom - top) / r.height);
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // Ausdehnung quer zur Blickrichtung (beim Drehen ändert sich, was „breit“ ist)
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const wx = Math.abs(right.x) * size.x + Math.abs(right.z) * size.z, depth = Math.abs(right.z) * size.x + Math.abs(right.x) * size.z;
  let dist = Math.max(size.y / 2 / (t * usable), wx / 2 / (t * camera.aspect * .92)) * 1.08 + depth * .5;
  if (only != null) dist = Math.max(dist * 1.6, 380);
  // Bildmitte so verschieben, dass das Modell zwischen den Bedienelementen sitzt
  const shift = ((r.height - bottom) - top) / 2 / r.height * 2 * t * dist;
  fit.target.copy(c).add(new THREE.Vector3(0, -shift, 0).applyQuaternion(camera.quaternion));
  fit.dist = Math.min(controls.maxDistance, Math.max(controls.minDistance, dist));
}
// Freier Bereich zwischen den Bedienelementen (in Pixeln ab Oberkante der Ansicht)
function safeArea(H) {
  const rt = root.getBoundingClientRect(), W = rt.width;
  // oben: Suche, Schichten; unten: was in der unteren Hälfte über die Breite liegt (Regler, Infokarte, Tab-Leiste)
  let top = ui.top.getBoundingClientRect().bottom - rt.top + 6;
  const rb = ui.bottom.getBoundingClientRect();
  if (rb.top - rt.top < H * .45) top = Math.max(top, rb.bottom - rt.top + 6);       // Querformat: Regler steht oben
  let bottom = H - 8;
  const lows = [rb, document.querySelector('.tabs > *')?.getBoundingClientRect()];
  if (!ui.info.hidden) { const ri = ui.info.getBoundingClientRect(); if (ri.left - rt.left < W * .5) lows.push(ri); }   // seitliche Karte (Querformat) zählt nicht
  for (const r of lows) if (r && r.height && r.top - rt.top > H * .45) bottom = Math.min(bottom, r.top - rt.top - 8);
  return { top, bottom: Math.max(top + 80, Math.min(H, bottom)) };
}
function refit() { computeFit(); autoFit = true; }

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
    const k = 1 - Math.exp(-dt * 8);
    const d = camera.position.distanceTo(controls.target);
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (fit.dir) { dir.lerp(fit.dir, k).normalize(); if (dir.angleTo(fit.dir) < .004) { fit.dir = null; computeFit(); } }   // sanft in die gewünschte Blickrichtung schwenken
    controls.target.lerp(fit.target, k);
    const nd = d + (fit.dist - d) * k;
    camera.position.copy(controls.target).addScaledVector(dir, nd);
    if (!fit.dir && controls.target.distanceTo(fit.target) < fit.dist * .002 && Math.abs(nd - fit.dist) < fit.dist * .004) autoFit = false;
    moved = true;
  }
  if (moved) { dirty = true; lastMove = now; hideLabels(); }
  // Quiz: gesuchtes Teil pulsiert
  const pu = quiz.on && selected >= 0 ? .5 + .5 * Math.sin(now / 160) : 0;
  if (pu !== U.pulse.value) { U.pulse.value = pu; dirty = true; }
  if (dirty) { renderer.render(scene, camera); dirty = false; pickFresh = false; }
  if (!labelsShown && now - lastMove > 140) updateLabels();
}

/* ───────── Beschriftungen ───────── */
function hideLabels() { ui.labels.classList.remove('on'); labelsShown = false; }
const tanHalf = () => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
function project(v, W, H) { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, z: p.z, ndc: new THREE.Vector2(p.x, p.y) }; }
// Übersicht (zerlegt, weit weg): Namen der Schichten statt einzelner Teile
function overview(H, usableH) {
  if (focusCol != null || (ghost && selected >= 0) || !exploded()) return false;
  const pxPerMm = H / (2 * camera.position.distanceTo(controls.target) * tanHalf());
  return 1650 * pxPerMm < usableH * .8;
}
function updateLabels() {
  labelsShown = true;
  const r = root.getBoundingClientRect(), W = r.width, H = r.height;
  if (!W || !parts.length) return;
  const { top, bottom } = safeArea(H);
  const ov = overview(H, bottom - top);
  ui.root.classList.toggle('ov', ov);
  if (!state.labels || quiz.on) { ui.labels.innerHTML = ''; return; }
  if (ov) return layerCaptions(W, H, top, bottom);
  // Sichtbare Fläche je Teil aus dem Farbcode-Puffer (nur, was wirklich vorne zu sehen ist)
  const { buf, w: pw, h: ph } = pickBuffer();
  const N = parts.length, cnt = new Uint32Array(N), sxs = new Float32Array(N), sys = new Float32Array(N);
  const fx = W / pw, fy = H / ph;
  let minX = W, maxX = 0;
  for (let y = 0, o = 0; y < ph; y++) for (let x = 0; x < pw; x++, o += 4) {
    const id = buf[o] + buf[o + 1] * 256 - 1;
    if (id < 0 || id >= N) continue;
    cnt[id]++; sxs[id] += x; sys[id] += y;
    const X = (x + .5) * fx; if (X < minX) minX = X; if (X > maxX) maxX = X;
  }
  const cand = [];
  const cutA = cut.on ? cut.ax : null, cutD = U.clip.value.w;
  for (let i = 0; i < N; i++) {
    if (!cnt[i]) continue;
    if (focusCol != null && parts[i].col !== focusCol && i !== selected) continue;
    if (cutA && i !== selected && (parts[i].g === 'haut' || !(parts[i].bmin[cutA] <= cutD + 2 && parts[i].bmax[cutA] >= cutD - 2))) continue;   // Schnitt: nur geschnittene Strukturen (Haut ist dort nur ein Rand)
    const area = cnt[i] * fx * fy;                    // in CSS-Pixeln²
    if (area < 28 && i !== selected) continue;
    cand.push({ i, size: Math.sqrt(area), mx: sxs[i] / cnt[i], my: sys[i] / cnt[i] });
  }
  cand.sort((a, b) => b.size - a.size);
  // so viele Namen wie möglich: kompakte Schilder (≈ 34 px hoch) je Seite übereinander
  const maxN = Math.max(3, Math.min(W < 500 ? 14 : 20, Math.floor((bottom - top) / 36) * 2));
  // Ankerpunkt: sichtbares Pixel des Teils, das seiner Mitte am nächsten liegt
  const pool = cand.slice(0, 60), want = new Map(pool.map(c => [c.i, c]));
  for (const c of pool) { c.bd = 1e9; c.bx = c.mx; c.by = c.my; }
  for (let y = 0, o = 0; y < ph; y++) for (let x = 0; x < pw; x++, o += 4) {
    const id = buf[o] + buf[o + 1] * 256 - 1; const c = want.get(id);
    if (!c) continue;
    const d = (x - c.mx) ** 2 + (y - c.my) ** 2; if (d < c.bd) { c.bd = d; c.bx = x; c.by = y; }
  }
  const pick = [];
  const tryAdd = c => {
    if (pick.length >= maxN || pick.some(p => p.i === c.i)) return false;
    // dieselbe Struktur nur einmal beschriften (nicht links und rechts) – so passen mehr verschiedene Namen
    if (c.i !== selected && pick.some(p => parts[p.i].k === parts[c.i].k)) return false;
    const ax = (c.bx + .5) * fx, ay = H - (c.by + .5) * fy;
    if (ay < top + 4 || ay > bottom - 4 || ax < 6 || ax > W - 6) return false;
    if (pick.some(p => Math.hypot(p.x - ax, p.y - ay) < 26)) return false;
    pick.push({ ...c, x: ax, y: ay }); return true;
  };
  if (selected >= 0) { const c = pool.find(c => c.i === selected); if (c) tryAdd(c); }
  // Erst das größte sichtbare Teil jeder Gruppe, dann nach Größe auffüllen
  const seen = new Set();
  for (const c of pool) { const g = parts[c.i].g; if (seen.has(g)) continue; if (tryAdd(c)) seen.add(g); if (seen.size > 5) break; }
  for (const c of pool) { if (pick.length >= maxN) break; tryAdd(c); }
  if (!pick.length) { ui.labels.innerHTML = ''; return; }
  const dense = pick.length > 8; ui.labels.classList.toggle('dense', dense); const gap = dense ? 4 : 6;
  // Breite je Seite nach dem freien Platz neben der Figur (damit Namen die Figur möglichst nicht verdecken)
  const mid = (Math.max(0, minX) + Math.min(W, maxX)) / 2;
  const wL = Math.max(118, Math.min(210, W * .44, minX - 22)), wR = Math.max(118, Math.min(210, W * .44, W - maxX - 22));
  const Lx = Math.max(Math.min(minX - 10, mid - 40), wL + 8), Rx = Math.min(Math.max(maxX + 10, mid + 40), W - wR - 8);
  const sides = { L: pick.filter(p => p.x < mid), R: pick.filter(p => p.x >= mid) };
  // Seiten ausgleichen, falls alles auf einer Seite landet
  while (sides.L.length > sides.R.length + 2) { sides.L.sort((a, b) => b.x - a.x); sides.R.push(sides.L.shift()); }
  while (sides.R.length > sides.L.length + 2) { sides.R.sort((a, b) => a.x - b.x); sides.L.push(sides.R.shift()); }
  ui.labels.innerHTML = '<svg></svg>' + ['L', 'R'].map(s => sides[s].map(p => {
    const P = parts[p.i], s2 = sub(P);
    return `<button class="kl ${s}${p.i === selected ? ' sel' : ''}" type="button" data-i="${p.i}" style="${s === 'L' ? 'right:' + (W - Lx) : 'left:' + Rx}px;max-width:${s === 'L' ? wL : wR}px"><b>${esc(P.k)}${P.s ? ` <em>${P.s === 'l' ? 'li.' : 're.'}</em>` : ''}</b>${s2 ? `<span>${esc(s2)}</span>` : ''}</button>`;
  }).join('')).join('');
  const els = [...ui.labels.querySelectorAll('.kl')];
  const all = [...sides.L, ...sides.R];
  all.forEach((p, k) => { p.el = els[k]; p.h = els[k].offsetHeight; });
  const lines = [];
  for (const s of ['L', 'R']) {
    let arr = sides[s];
    // Nur so viele Namen, wie zwischen die Bedienelemente passen – die kleinsten Teile fallen weg
    const fits = () => arr.reduce((h, p) => h + p.h + gap, 0) <= bottom - top;
    while (arr.length && !fits()) { const k = arr.reduce((m, p, j) => p.i !== selected && (m < 0 || p.size < arr[m].size) ? j : m, -1); if (k < 0) break; arr[k].el.remove(); arr.splice(k, 1); }
    arr = arr.sort((a, b) => a.y - b.y);
    let prev = top;
    arr.forEach(p => { p.ly = Math.max(p.y - p.h / 2, prev); prev = p.ly + p.h + gap; });
    let over = prev - gap - bottom;
    for (let k = arr.length - 1; k >= 0 && over > 0; k--) {
      arr[k].ly -= over;
      over = k > 0 ? arr[k - 1].ly + arr[k - 1].h + gap - arr[k].ly : 0;
    }
    arr.forEach(p => {
      p.el.style.top = p.ly + 'px';
      const ly = p.ly + p.h / 2, ex = s === 'L' ? Lx : Rx, bx = ex + (s === 'L' ? 10 : -10);
      lines.push(`<path d="M${ex} ${ly}H${bx}L${p.x} ${p.y}"${p.i === selected ? ' class="sel"' : ''}/><circle cx="${p.x}" cy="${p.y}" r="2.8"${p.i === selected ? ' class="sel"' : ''}/>`);
    });
  }
  ui.labels.querySelector('svg').outerHTML = `<svg width="${W}" height="${H}">${lines.join('')}</svg>`;
  requestAnimationFrame(() => ui.labels.classList.add('on'));
}
function layerCaptions(W, H, top, bottom) {
  const out = [];
  if (state.t < .72) { ui.labels.innerHTML = ''; return; }   // erst, wenn alle Schichten angekommen sind
  // zu eng (z. B. Querformat): keine Namen, sonst überdecken sie die Figuren – Antippen holt die Schicht trotzdem heran
  const xs = Object.values(colBox).map(b => project(b.getCenter(new THREE.Vector3()), W, H)), cs = Object.values(colBox);
  for (let a = 0; a < cs.length; a++) for (let c = a + 1; c < cs.length; c++)
    if (Math.abs(xs[a].x - xs[c].x) < 84 && Math.abs(xs[a].y - xs[c].y) < 60) { ui.labels.innerHTML = ''; return; }
  if (bottom - top < 200) { ui.labels.innerHTML = ''; return; }
  // je Schicht: Mitte unter den Füßen; Schichten einer Reihe bekommen dieselbe Höhe
  const items = [];
  for (const c of Object.keys(colBox).map(Number).sort((a, b) => a - b)) {
    const b = colBox[c], ctr = b.getCenter(new THREE.Vector3());
    const lo = project(new THREE.Vector3(ctr.x, b.min.y, ctr.z), W, H), hi = project(new THREE.Vector3(ctr.x, b.max.y, ctr.z), W, H);
    if (lo.x < -20 || lo.x > W + 20) continue;
    items.push({ c, x: lo.x, feet: lo.y, head: hi.y });
  }
  for (const it of items) it.y = Math.max(...items.filter(o => Math.abs(o.head - it.head) < 60).map(o => o.feet)) + 8;
  ui.labels.innerHTML = items.map(it => `<button class="kcap" type="button" data-c="${it.c}" style="left:${it.x}px;top:${Math.max(top, Math.min(bottom - 26, it.y))}px">${LAYERS[it.c]}</button>`).join('');
  // berühren sich Namen nebeneinander, werden alle etwas kleiner
  const els = [...ui.labels.querySelectorAll('.kcap')], rs = els.map(e => e.getBoundingClientRect());
  let tight = false;
  for (let a = 0; a < rs.length; a++) for (let b = a + 1; b < rs.length; b++)
    if (Math.abs(rs[a].top - rs[b].top) < 10 && rs[a].left < rs[b].right + 4 && rs[b].left < rs[a].right + 4) tight = true;
  if (tight) ui.labels.classList.add('tight'); else ui.labels.classList.remove('tight');
  requestAnimationFrame(() => ui.labels.classList.add('on'));
}

/* ───────── Auswahl ───────── */
function applyMaterials() {
  if (!offData) return;
  const gh = ghost && selected >= 0, dimCols = focusCol != null && state.style !== 'blau';
  // Fokus auf ein Teil oder eine Schicht: der Rest nur als zarte Umrisse
  for (let i = 0; i < parts.length; i++) {
    let st = partVis[i] ? 1 : 0;
    if (st && i !== selected && (gh || (dimCols && parts[i].col !== focusCol))) st = 2;
    offData[i * 4 + 3] = st;
  }
  U.sel.value = selected; offTex.needsUpdate = true; dirty = true; pickFresh = false;
}
function select(i, focus) {
  const was = ghost;
  selected = i;
  // Fokus: gewähltes Teil farbig, der Rest wird durchsichtig – so sieht man auch innere Organe
  ghost = i >= 0 && !!focus && state.style !== 'blau';
  applyMaterials();
  if (i >= 0) {
    const p = parts[i], g = grp(p.g), s2 = sub(p);
    const de = norm(p.d) !== norm(p.k) ? p.d : '', la = p.l && !norm(p.k).includes(norm(p.l)) && !norm(de).includes(norm(p.l)) ? p.l : '';
    const note = RECON[p.e] || (p.g === 'haut' && !/hair/i.test(p.e) ? RECON.Skin : '');
    ui.info.innerHTML = `
      <div class="ki-head"><span class="kdot" style="background:${p.color}"></span><span class="ki-g">${esc(g.name)}${p.s ? ' · ' + sideTxt(p.s) : ''}</span>
        <button class="ki-x" type="button" aria-label="Schließen" data-a="close">✕</button></div>
      <h3>${esc(p.k)}</h3>
      ${de ? `<p class="ki-de">${esc(de)}</p>` : ''}
      <p class="ki-la">${la ? `<i>${esc(la)}</i> · ` : ''}<span class="ki-en">engl. ${esc(p.e)}</span></p>
      ${note ? `<p class="ki-note">${esc(note)}</p>` : ''}
      <div class="ki-act"><button type="button" data-a="focus" aria-pressed="${ghost}">${ghost ? 'Fokus aus' : 'Fokus'}</button><button type="button" data-a="solo">Nur das zeigen</button><button type="button" data-a="hide">Ausblenden</button></div>`;
    const fresh = ui.info.hidden; ui.info.hidden = false;
    if (fresh) { ui.info.classList.remove('pop'); void ui.info.offsetWidth; ui.info.classList.add('pop'); }
    if (focus) { fitMode = { type: 'part', v: i }; refit(); }
    else if (was || fitMode.type === 'part') { fitMode = focusCol != null ? { type: 'col', v: focusCol } : { type: 'all' }; refit(); }
    else ensureVisible(i);
  } else {
    ui.info.hidden = true;
    if (was || fitMode.type === 'part') { fitMode = focusCol != null ? { type: 'col', v: focusCol } : { type: 'all' }; refit(); }
  }
  labelsShown = false; dirty = true;
}
// Gewähltes Teil nicht hinter der Infokarte verstecken: Ansicht sanft nach oben schieben
function ensureVisible(i) {
  const r = root.getBoundingClientRect(), { top, bottom } = safeArea(r.height), p = parts[i];
  const s = project(p.n.clone().add(p.off), r.width, r.height);
  const want = Math.min(Math.max(s.y, top + 30), bottom - 40);
  if (Math.abs(want - s.y) < 4 && s.x > 0 && s.x < r.width) return;
  const dist = camera.position.distanceTo(controls.target), mmPerPx = 2 * dist * tanHalf() / r.height;
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion), right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const dx = s.x < 20 || s.x > r.width - 20 ? (s.x - r.width / 2) * mmPerPx : 0;
  fit.target.copy(controls.target).addScaledVector(up, (s.y - want) * mmPerPx * -1).addScaledVector(right, dx);
  fit.dist = dist; autoFit = true;
}
function setFocusCol(c, quiet) {
  focusCol = c;
  ui.back.hidden = c == null;
  if (c != null) ui.back.querySelector('span').textContent = LAYERS[c];
  applyMaterials();
  if (quiet) return;
  fitMode = c == null ? { type: 'all' } : { type: 'col', v: c };
  refit(); labelsShown = false;
}
/* ───────── Quiz: „Finde …“ ───────── */
const quiz = { on: false, n: 0, ok: 0, total: 10, target: -1, busy: false, used: new Set(), timer: 0 };
function quizStart() {
  select(-1); quiz.on = true; quiz.n = 0; quiz.ok = 0; quiz.used.clear(); quiz.busy = false;
  ui.quizB.setAttribute('aria-pressed', 'true'); ui.quiz.hidden = false; root.classList.add('quizzing');
  ui.labels.innerHTML = ''; labelsShown = true;
  quizNext();
  requestAnimationFrame(() => { computeFit(); autoFit = true; });   // Platz für die Quizkarte
}
function quizStop() {
  clearTimeout(quiz.timer); quiz.on = false; quiz.target = -1; flash(-1);
  ui.quizB.setAttribute('aria-pressed', 'false'); ui.quiz.hidden = true; root.classList.remove('quizzing');
  labelsShown = false; dirty = true; refit();
}
// Was ist gerade gut zu sehen? Aus dem Farbcode-Puffer: Teile mit genug sichtbarer Fläche
function quizPool() {
  const { buf, w, h } = pickBuffer(), r = root.getBoundingClientRect(), { top, bottom } = safeArea(r.height);
  const cnt = new Map(), y0 = Math.floor((1 - bottom / r.height) * h), y1 = Math.ceil((1 - top / r.height) * h);
  for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = 0, o = y * w * 4; x < w; x++, o += 4) {
    const id = buf[o] + buf[o + 1] * 256 - 1; if (id >= 0) cnt.set(id, (cnt.get(id) || 0) + 1);
  }
  const min = Math.max(40, w * h * .0012);
  return [...cnt].filter(([i, c]) => c >= min && !/hair/i.test(parts[i].e) && !quiz.used.has(parts[i].k)).map(([i, c]) => ({ i, c }));
}
function quizNext(right, skipped) {
  clearTimeout(quiz.timer); flash(-1);
  if (skipped) quiz.n++;
  if (quiz.n >= quiz.total) return quizEnd();
  const pool = quizPool();
  if (!pool.length) { ui.quiz.innerHTML = `<p class="kq-q">Hier gibt es gerade nichts mehr zu finden – dreh das Modell oder blende andere Schichten ein.</p><div class="kq-act"><button type="button" data-q="stop">Beenden</button></div>`; return; }
  // gewichtet: größere Teile häufiger, aber nicht nur die größten
  const tot = pool.reduce((a, p) => a + Math.sqrt(p.c), 0); let r = Math.random() * tot, pick = pool[0];
  for (const p of pool) { r -= Math.sqrt(p.c); if (r <= 0) { pick = p; break; } }
  quiz.target = pick.i; quiz.used.add(parts[pick.i].k); quiz.busy = false;
  const P = parts[pick.i], s2 = sub(P);
  ui.quiz.innerHTML = `<div class="kq-top"><span class="kq-n">${quiz.n + 1} / ${quiz.total}</span><span class="kq-s">✓ ${quiz.ok}</span></div>
    <p class="kq-q">Tippe auf <b>${esc(P.k)}${P.s ? ` <em>${P.s === 'l' ? 'li.' : 're.'}</em>` : ''}</b>${s2 ? `<small>${esc(s2)}</small>` : ''}</p>
    <div class="kq-act"><button type="button" data-q="skip">Weiß ich nicht</button><button type="button" data-q="stop">Beenden</button></div>`;
  ui.quiz.classList.remove('good', 'bad');
}
function quizAnswer(i) {
  if (quiz.busy || quiz.target < 0) return;
  const T = parts[quiz.target], P = parts[i];
  // Seite zählt nur, wenn das Teil nicht mittig liegt (Nabelregion links/rechts wäre pingelig)
  const right = P.k === T.k && (!T.s || P.s === T.s || Math.abs(T.c.x) < 45);
  quiz.busy = true; quiz.n++;
  if (right) quiz.ok++;
  flash(quiz.target);
  ui.quiz.classList.toggle('good', right); ui.quiz.classList.toggle('bad', !right);
  const msg = right ? `<b>Richtig!</b> ${esc(T.k)}` : `Das war <b>${esc(P.k)}${P.s ? ' ' + (P.s === 'l' ? 'li.' : 're.') : ''}</b> – gesucht ist das leuchtende Teil.`;
  ui.quiz.querySelector('.kq-q').innerHTML = msg;
  ui.quiz.querySelector('.kq-s').textContent = '✓ ' + quiz.ok;
  if (navigator.vibrate) navigator.vibrate(right ? 12 : [20, 40, 20]);
  quiz.timer = setTimeout(() => quizNext(), right ? 1100 : 2200);
}
// „Weiß ich nicht“: kurz zeigen, wo es liegt, dann weiter
function quizSkip() {
  if (quiz.busy || quiz.target < 0) return;
  quiz.busy = true; quiz.n++; flash(quiz.target);
  ui.quiz.classList.remove('good'); ui.quiz.classList.add('bad');
  ui.quiz.querySelector('.kq-q').innerHTML = `Hier leuchtet <b>${esc(parts[quiz.target].k)}</b>.`;
  quiz.timer = setTimeout(() => quizNext(), 1900);
}
function quizEnd() {
  flash(-1); quiz.target = -1;
  const q = quiz.ok / quiz.total, word = q === 1 ? 'Perfekt!' : q >= .8 ? 'Sehr gut!' : q >= .5 ? 'Gut gemacht!' : 'Weiter üben!';
  ui.quiz.classList.remove('good', 'bad');
  ui.quiz.innerHTML = `<p class="kq-q"><b>${word}</b> ${quiz.ok} von ${quiz.total} richtig.</p><div class="kq-act"><button type="button" data-q="again">Noch einmal</button><button type="button" data-q="stop">Fertig</button></div>`;
}
// Teil kurz hervorheben, ohne Infokarte
function flash(i) { selected = i; applyMaterials(); dirty = true; }

/* ───────── Schnittebene ───────── */
const AXN = { z: new THREE.Vector3(0, 0, 1), y: new THREE.Vector3(0, 1, 0), x: new THREE.Vector3(1, 0, 0) };
// Blickrichtung je Schnitt: frontal von vorn, quer schräg von oben, sagittal von links (die rechte Hälfte bleibt stehen)
const AXVIEW = { z: new THREE.Vector3(0, .12, 1), y: new THREE.Vector3(0, 2.1, .75), x: new THREE.Vector3(1, .1, .05) };
function applyCut() {
  if (!anat) return;
  const a = cut.ax, lo = anat.min[a], hi = anat.max[a];
  const d = lo + (hi - lo) * (.02 + .96 * cut.v[a]);
  U.clip.value.set(AXN[a].x, AXN[a].y, AXN[a].z, d);
  U.clipOn.value = cut.on ? 1 : 0;
  // leuchtender Rahmen in der Schnittebene (wie die Öffnung eines CT-Geräts)
  if (!cutFrame) {
    cutFrame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uAsp: { value: new THREE.Vector2(1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec2 uAsp; varying vec2 vUv;
        void main(){ vec2 e = min(vUv, 1.0 - vUv) * uAsp; float m = min(e.x, e.y);
          float edge = smoothstep(9.0, 0.0, m) * 0.55 + smoothstep(2.5, 0.0, m) * 0.6;
          vec2 c = step(vec2(60.0), uAsp * min(vUv, 1.0 - vUv)); float corner = (1.0 - c.x * c.y) * smoothstep(5.0, 0.0, m) * 0.6;
          float a = edge * 0.5 + corner; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.45, 0.85, 1.0) * a, a); }` }));
    cutFrame.renderOrder = 3; cutFrame.frustumCulled = false; scene.add(cutFrame);
  }
  const sz = anat.getSize(new THREE.Vector3()), ct = anat.getCenter(new THREE.Vector3()), pad = 60;
  cutFrame.rotation.set(0, 0, 0); cutFrame.position.copy(ct);
  if (a === 'z') { cutFrame.scale.set(sz.x + pad, sz.y + pad, 1); cutFrame.position.z = d; }
  if (a === 'y') { cutFrame.scale.set(sz.x + pad, sz.z + pad, 1); cutFrame.rotation.x = -Math.PI / 2; cutFrame.position.y = d; }
  if (a === 'x') { cutFrame.scale.set(sz.z + pad, sz.y + pad, 1); cutFrame.rotation.y = Math.PI / 2; cutFrame.position.x = d; }
  cutFrame.material.uniforms.uAsp.value.set(cutFrame.scale.x, cutFrame.scale.y);
  cutFrame.visible = cut.on && state.t < .05;
  dirty = true; pickFresh = false; labelsShown = false;
}
function setCut(on, quiet) {
  cut.on = on;
  ui.cutB.setAttribute('aria-pressed', String(on));
  ui.exp.hidden = on; ui.cutUI.hidden = !on;
  ui.axes.querySelectorAll('[data-ax]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.ax === cut.ax)));
  ui.cslide.value = Math.round(cut.v[cut.ax] * 1000);
  root.classList.toggle('cutting', on);
  applyCut();
  if (on && !quiet) {
    // zusammensetzen, damit der Schnitt durch den ganzen Körper geht, und in die passende Richtung schwenken
    if (state.t > 0) { state.t = 0; ui.slide.value = 0; setFocusCol(null, true); layout(); }
    if (state.style === 'blau') { state.style = 'farbe'; save(); applyStyle(); }
    fitMode = { type: cut.ax === 'y' ? 'slab' : 'all' }; fit.dir = AXVIEW[cut.ax].clone().normalize(); computeFit(); autoFit = true;
    if (navigator.vibrate) navigator.vibrate(8);
  }
  if (!on && fitMode.type === 'slab') { fitMode = { type: 'all' }; fit.dir = AXVIEW.z.clone().normalize(); computeFit(); autoFit = true; }
  hideLabels(); lastMove = performance.now();
}
function updateReset() { ui.showAll.hidden = !hidden.size && !isolate; }
function hitAt(cx, cy) {
  const r = root.getBoundingClientRect();
  const { buf, w, h } = pickBuffer();
  const x = Math.floor((cx - r.left) / r.width * w), y = Math.floor((1 - (cy - r.top) / r.height) * h);
  // kleine Umgebung (Finger sind ungenau): das häufigste Teil im 5×5-Feld
  const votes = new Map();
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const o = (Y * w + X) * 4, id = buf[o] + buf[o + 1] * 256 - 1;
    if (id >= 0) votes.set(id, (votes.get(id) || 0) + (dx === 0 && dy === 0 ? 3 : 1));
  }
  let best = -1, bv = 0; for (const [id, v] of votes) if (v > bv) { bv = v; best = id; }
  return best;
}
// Farbcode-Puffer in halber Auflösung rendern und auslesen (nur neu, wenn sich etwas geändert hat)
function pickBuffer() {
  const r = root.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width / 2)), h = Math.max(1, Math.round(r.height / 2));
  if (!pickRT || pickW !== w || pickH !== h) {
    if (pickRT) pickRT.dispose();
    pickRT = new THREE.WebGLRenderTarget(w, h); pickBuf = new Uint8Array(w * h * 4); pickW = w; pickH = h; pickFresh = false;
  }
  if (!pickFresh) {
    camera.updateMatrixWorld();
    // Blaupause: die durchsichtige Haut nicht treffen, sonst landet jeder Tipp und jede Beschriftung auf ihr
    const skipSkin = state.style === 'blau' && parts.some((p, i) => partVis[i] && p.g !== 'haut');
    if (skipSkin) for (const b of buckets) if (b.skin) b.mesh.visible = false;
    const fv = cutFrame ? cutFrame.visible : false; if (cutFrame) cutFrame.visible = false;
    ghostGroup.visible = false; scene.overrideMaterial = pickMat;
    renderer.setRenderTarget(pickRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera);
    renderer.setRenderTarget(null); scene.overrideMaterial = null; ghostGroup.visible = true;
    if (skipSkin) for (const b of buckets) if (b.skin) b.mesh.visible = true;
    if (cutFrame) cutFrame.visible = fv;
    renderer.readRenderTargetPixels(pickRT, 0, 0, w, h, pickBuf);
    pickFresh = true;
  }
  return { buf: pickBuf, w, h };
}
// Schicht unter dem Finger (Übersicht): Bildschirm-Rechteck jeder Schicht, etwas großzügiger
function colAt(cx, cy) {
  const r = root.getBoundingClientRect(), x = cx - r.left, y = cy - r.top;
  let best = null, bd = 1e9;
  for (const c in colBox) {
    const b = colBox[c]; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let k = 0; k < 8; k++) {
      const s = project(new THREE.Vector3(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z), r.width, r.height);
      x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); y0 = Math.min(y0, s.y); y1 = Math.max(y1, s.y);
    }
    const dx = Math.max(x0 - x, 0, x - x1), dy = Math.max(y0 - y, 0, y - y1), d = Math.hypot(dx, dy);
    if (d < 14 && d < bd) { bd = d; best = +c; }
  }
  return best;
}
let lastTap = { t: 0, i: -1 };
function labelAt(cx, cy) {
  if (!ui.labels.classList.contains('on')) return null;
  for (const el of ui.labels.querySelectorAll('.kl, .kcap')) {
    const r = el.getBoundingClientRect();
    if (cx >= r.left - 4 && cx <= r.right + 4 && cy >= r.top - 4 && cy <= r.bottom + 4) return el;
  }
  return null;
}
function tapAt(cx, cy) {
  if (quiz.on) { const i = hitAt(cx, cy); if (i >= 0) quizAnswer(i); return; }
  const lab = labelAt(cx, cy);
  if (lab) {
    if (lab.classList.contains('kcap')) { select(-1); setFocusCol(+lab.dataset.c); }
    else select(+lab.dataset.i, ghost && selected >= 0);
    return;
  }
  const i = hitAt(cx, cy);
  const r = root.getBoundingClientRect(), { top, bottom } = safeArea(r.height);
  if (overview(r.height, bottom - top)) {          // Übersicht: Antippen holt die Schicht heran
    const c = i >= 0 ? parts[i].col : colAt(cx, cy);
    if (c != null) { select(-1); setFocusCol(c); }
    return;
  }
  const now = performance.now();
  const dbl = i >= 0 && i === lastTap.i && now - lastTap.t < 380;
  lastTap = { t: now, i };
  if (dbl) select(i, true);                         // Doppeltippen = Fokus
  else if (i >= 0) select(i, ghost && selected >= 0);
  else select(-1);
}

/* ───────── Oberfläche ───────── */
const ICON = {
  names: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h10M4 12h7M4 17h10"/><circle cx="18" cy="12" r="2.2"/><path d="M11 12h4.8"/></svg>',
  xray: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M3.5 9.2h17M3.5 14.8h17M9.2 3.5v17M14.8 3.5v17" stroke-width="1.2" opacity=".75"/></svg>',
  quiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>',
  cut: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.5c3 0 5 2.6 5 6.2 0 2.6-.8 4.2-.8 6.8 0 3.2-1.6 6-4.2 6s-4.2-2.8-4.2-6c0-2.6-.8-4.2-.8-6.8C7 5.1 9 2.5 12 2.5Z" opacity=".55"/><path d="M3 12.5h18" stroke-width="2.4"/><path d="M5 9.5l-2 3 2 3M19 9.5l2 3-2 3" stroke-width="1.6"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4v5h5"/></svg>',
};
function buildUI() {
  root.innerHTML = `
  <canvas class="kcv"></canvas>
  <div class="klabels"></div>
  <div class="ktop">
    <div class="krow1">
      <div class="ksearch glass"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input type="search" placeholder="Suchen, z. B. Femur" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Körperteil suchen"></div>
      <button class="kicon glass klab" type="button" aria-label="Namen anzeigen">${ICON.names}</button>
      <button class="kicon glass kxray" type="button" aria-label="Blaupause (Röntgenansicht)">${ICON.xray}</button>
      <button class="kicon glass kreset" type="button" aria-label="Ansicht zurücksetzen">${ICON.reset}</button>
    </div>
    <div class="kres glass" hidden></div>
    <div class="kgroups" role="group" aria-label="Schichten ein- und ausblenden">
      <button class="kg all" type="button" data-g="*">Alle</button>
      ${GROUPS.map(g => `<button class="kg" type="button" data-g="${g[0]}"><span class="kdot" style="background:${g[2]}"></span>${g[1]}</button>`).join('')}
    </div>
    <div class="krow2">
      <button class="chip kback" type="button" hidden>‹ Alle Schichten · <span></span></button>
      <button class="chip kshow" type="button" hidden>Ausgeblendete Teile zeigen</button>
    </div>
    <div class="kquiz glass" hidden aria-live="polite"></div>
    <p class="kcredit">3D: Z-Anatomy · BodyParts3D (DBCLS) · CC BY-SA</p>
  </div>
  <div class="kinfo glass" hidden></div>
  <div class="kbottom glass">
    <button class="kcutb" type="button" aria-pressed="false" aria-label="Schnittebene (Querschnitt)">${ICON.cut}</button>
    <button class="kcutb kquizb" type="button" aria-pressed="false" aria-label="Quiz: Körperteile finden">${ICON.quiz}</button>
    <div class="kexp"><span class="kend">Ganz</span><input class="kslide" type="range" min="0" max="1000" value="0" aria-label="Körper zerlegen"><span class="kend">Zerlegt</span></div>
    <div class="kcut" hidden><div class="kaxes" role="group" aria-label="Schnittrichtung"><button type="button" data-ax="z" aria-pressed="true">Frontal</button><button type="button" data-ax="y" aria-pressed="false">Quer</button><button type="button" data-ax="x" aria-pressed="false">Sagittal</button></div>
      <input class="kcslide" type="range" min="0" max="1000" value="500" aria-label="Schnittebene verschieben"></div>
  </div>
  <div class="kload"><div class="kprog"></div><span>Modell wird geladen …</span></div>`;
  const $ = s => root.querySelector(s);
  ui = { root, cv: $('.kcv'), labels: $('.klabels'), top: $('.ktop'), bottom: $('.kbottom'), info: $('.kinfo'), slide: $('.kslide'), styleBtn: $('.kxray'),
    lab: $('.klab'), cutB: $('.kcutb:not(.kquizb)'), quizB: $('.kquizb'), quiz: $('.kquiz'), exp: $('.kexp'), cutUI: $('.kcut'), cslide: $('.kcslide'), axes: $('.kaxes'), search: $('.ksearch input'), res: $('.kres'), groups: $('.kgroups'), showAll: $('.kshow'), back: $('.kback'), load: $('.kload'), prog: $('.kprog') };
  syncGroups();
  ui.lab.setAttribute('aria-pressed', String(state.labels));

  ui.slide.addEventListener('input', () => {
    state.t = ui.slide.value / 1000;
    if (focusCol != null) setFocusCol(null, true);
    if (fitMode.type !== 'part' || !ghost) fitMode = { type: 'all' };
    layout(); refit(); hideLabels(); lastMove = performance.now(); if (cutFrame) cutFrame.visible = cut.on && state.t < .05;
  });
  ui.cutB.addEventListener('click', () => setCut(!cut.on));
  ui.quizB.addEventListener('click', () => quiz.on ? quizStop() : quizStart());
  ui.quiz.addEventListener('click', e => { const a = e.target.closest('[data-q]')?.dataset.q; if (a === 'skip') quizSkip(); else if (a === 'stop') quizStop(); else if (a === 'again') quizStart(); });
  ui.axes.addEventListener('click', e => { const b = e.target.closest('[data-ax]'); if (b) { cut.ax = b.dataset.ax; setCut(true); } });
  ui.cslide.addEventListener('input', () => { cut.v[cut.ax] = ui.cslide.value / 1000; applyCut(); if (fitMode.type === 'slab') { computeFit(); autoFit = true; } hideLabels(); lastMove = performance.now(); });
  ui.styleBtn.addEventListener('click', () => { state.style = state.style === 'blau' ? 'farbe' : 'blau'; save(); applyStyle(); });
  ui.lab.addEventListener('click', () => { state.labels = !state.labels; save(); ui.lab.setAttribute('aria-pressed', String(state.labels)); if (!state.labels) { ui.labels.classList.remove('on'); ui.labels.innerHTML = ''; } labelsShown = false; });
  $('.kreset').addEventListener('click', () => {
    hidden.clear(); isolate = null; select(-1); state.t = 0; ui.slide.value = 0; updateReset(); setFocusCol(null, true); if (cut.on) setCut(false, true); if (quiz.on) quizStop();
    camera.position.set(0, 900, 4000); controls.target.set(0, 900, 100); fitMode = { type: 'all' }; layout(); refit();
  });
  // Zurück in den vorherigen Zusammenhang: Fokus-Teil, sonst die gewählte Schicht, sonst alles
  const contextFit = () => ghost && selected >= 0 ? { type: 'part', v: selected } : focusCol != null ? { type: 'col', v: focusCol } : { type: 'all' };
  ui.showAll.addEventListener('click', () => { hidden.clear(); isolate = null; updateReset(); fitMode = contextFit(); layout(); refit(); });
  ui.back.addEventListener('click', () => { select(-1); setFocusCol(null); });

  // Schichten: Tippen schaltet um, langes Drücken zeigt nur diese Schicht
  let lp = null, lpDone = false;
  ui.groups.addEventListener('pointerdown', e => {
    const b = e.target.closest('.kg'); if (!b || b.dataset.g === '*') return;
    lpDone = false; lp = setTimeout(() => { lpDone = true; for (const g of GROUPS) state.on[g[0]] = g[0] === b.dataset.g; afterGroups(); if (navigator.vibrate) navigator.vibrate(10); }, 520);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => ui.groups.addEventListener(ev, () => clearTimeout(lp)));
  ui.groups.addEventListener('scroll', () => clearTimeout(lp), { passive: true });
  ui.groups.addEventListener('contextmenu', e => e.preventDefault());
  ui.groups.addEventListener('click', e => {
    const b = e.target.closest('.kg'); if (!b) return;
    if (lpDone) { lpDone = false; return; }
    if (b.dataset.g === '*') { const all = GROUPS.every(g => state.on[g[0]]); for (const g of GROUPS) state.on[g[0]] = !all; if (all) state.on.knochen = true; }
    else state.on[b.dataset.g] = !state.on[b.dataset.g];
    if (!GROUPS.some(g => state.on[g[0]])) state.on[b.dataset.g === '*' ? 'knochen' : b.dataset.g] = true;   // nie alles leer
    afterGroups();
  });

  ui.info.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a || selected < 0) return;
    const i = selected;
    if (a === 'close') select(-1);
    else if (a === 'focus') select(i, !ghost);
    else if (a === 'solo') { isolate = new Set([i]); updateReset(); layout(); select(i, true); }
    else if (a === 'hide') { hidden.add(i); select(-1); updateReset(); layout(); refit(); }
  });
  // Seiten-Zoom und -Verschieben von Safari im Körper-Tab unterbinden (Gesten gehören dem Modell)
  document.addEventListener('gesturestart', e => { if (running) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturechange', e => { if (running) e.preventDefault(); }, { passive: false });
  root.addEventListener('touchmove', e => { if (!e.target.closest('.kres, .kgroups, input')) e.preventDefault(); }, { passive: false });

  // Suche: klinischer, deutscher, lateinischer und englischer Name
  ui.search.addEventListener('input', () => {
    const q = norm(ui.search.value.trim());
    if (q.length < 2) { ui.res.hidden = true; return; }
    const words = q.split(/\s+/);
    const score = p => (p.kk.startsWith(q) ? 0 : p.dk.startsWith(q) ? 1 : (' ' + p.key).includes(' ' + words[0]) ? 2 : 3);
    const seen = new Set();
    let pool = parts.map((p, i) => ({ p, i })).filter(({ p }) => words.every(w => p.key.includes(w)));
    // nichts gefunden: Tippfehler verzeihen (je Wort ein bis zwei vertauschte, fehlende oder falsche Buchstaben)
    if (!pool.length) pool = parts.map((p, i) => ({ p, i })).filter(({ p }) => words.every(w => w.length < 4 ? p.key.includes(w) : (p.toks ||= p.key.split(/[^a-z0-9]+/)).some(t => near(t, w, w.length > 7 ? 2 : 1))));
    const hits = pool
      .sort((a, b) => score(a.p) - score(b.p) || a.p.k.length - b.p.k.length || a.p.k.localeCompare(b.p.k, 'de'))
      .filter(({ p }) => { const k = p.k + '|' + p.d + '|' + p.s; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 40);
    ui.res.innerHTML = hits.length ? hits.map(({ p, i }) => { const s2 = sub(p); return `<button type="button" data-i="${i}"><span class="kdot" style="background:${p.color}"></span><span><b>${esc(p.k)}${p.s ? ' <i>' + sideTxt(p.s) + '</i>' : ''}</b>${s2 ? `<small>${esc(s2)}</small>` : ''}</span></button>`; }).join('') : '<p class="muted">Nichts gefunden.</p>';
    ui.res.hidden = false; ui.res.scrollTop = 0;
  });
  ui.search.addEventListener('keydown', e => {
    if (e.key === 'Escape') { ui.search.value = ''; ui.res.hidden = true; ui.search.blur(); }
    if (e.key === 'Enter') { const b = ui.res.querySelector('button[data-i]'); if (b) b.click(); }
  });
  ui.res.addEventListener('click', e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    const i = +b.dataset.i, p = parts[i];
    if (!state.on[p.g]) { state.on[p.g] = true; syncGroups(); save(); }
    hidden.delete(i); if (isolate && !isolate.has(i)) isolate = null;
    ui.res.hidden = true; ui.search.value = ''; ui.search.blur(); updateReset();
    setFocusCol(null, true); layout(); select(i, true);
  });

  // Tippen aufs Modell (im Capture-Durchlauf, damit die Drehsteuerung nichts verschluckt)
  let down = null;
  const onDown = e => {
    if (e.target !== ui.cv) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, moved: false };
    if (!ui.res.hidden) { ui.res.hidden = true; ui.search.blur(); }
  };
  const onMove = e => { if (down && e.pointerId === down.id && !down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) { down.moved = true; autoFit = false; hideLabels(); } };
  const onUp = e => {
    if (!down || e.pointerId !== down.id) { down = null; return; }
    const d = down; down = null;
    if (!d.moved && performance.now() - d.t < 600 && running) tapAt(d.x, d.y);
  };
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', () => { down = null; }, true);
  // Zweiter Finger = Zoomen, kein Antippen
  ui.cv.addEventListener('touchstart', e => { if (e.touches.length > 1) { if (down) down.moved = true; autoFit = false; } }, { passive: true });
  ui.cv.addEventListener('contextmenu', e => e.preventDefault());
}
// Ähnlichkeit zweier Wörter: Anfang des Worts darf um k Buchstaben abweichen (Levenshtein, früh abbrechen)
function near(t, w, k) {
  if (Math.abs(t.length - w.length) > k && t.length < w.length) return false;
  const a = t.slice(0, w.length + k), m = a.length, n = w.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let best = prev[n];
  for (let i = 1; i <= m; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= n; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === w[j - 1] ? 0 : 1)); rowMin = Math.min(rowMin, cur[j]); }
    best = Math.min(best, cur[n]); if (rowMin > k) return false; prev = cur;
  }
  return best <= k;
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
  if (fitMode.type === 'part' && !ghost) fitMode = { type: 'all' };
  layout(); if (focusCol == null && fitMode.type === 'col') fitMode = { type: 'all' };
  refit(); labelsShown = false;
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
    ui.cv.addEventListener('webglcontextlost', e => { e.preventDefault(); running = false; }, false);
    ui.cv.addEventListener('webglcontextrestored', () => {
      if (offTex) offTex.needsUpdate = true;
      pickRT = null; pickFresh = false; dirty = true;
      if (!document.getElementById('v-koerper')?.hidden) { running = true; lastT = 0; requestAnimationFrame(loop); }
    }, false);
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(30, 1, 20, 40000);
    camera.position.set(0, 900, 4000);
    controls = new OrbitControls(camera, ui.cv);
    controls.target.set(0, 900, 100);
    controls.enableDamping = true; controls.dampingFactor = .12; controls.rotateSpeed = .8; controls.zoomSpeed = 1.1;
    controls.minDistance = 90; controls.maxDistance = 16000; controls.screenSpacePanning = true; controls.zoomToCursor = true;   // dorthin zoomen, wo die Finger sind
    // Kamerafahrt nur abbrechen, wenn wirklich gedreht/gezoomt wird – ein kurzes Antippen soll sie nicht stoppen
    ui.cv.addEventListener('wheel', () => { autoFit = false; }, { passive: true });
    let ro = 0;
    // Beim Ausblenden (anderer Tab) hat die Ansicht die Größe 0 – dann nichts neu berechnen, sonst wird die Kamera ungültig
    new ResizeObserver(() => { cancelAnimationFrame(ro); ro = requestAnimationFrame(() => { const r = root.getBoundingClientRect(); if (!r.width || !r.height) return; resize(); if (parts.length) { layout(); refit(); } labelsShown = false; }); }).observe(root);
    resize();
    try {
      await load();
      applyStyle(); layout(); computeFit();
      // Auftritt: die Figur schwenkt aus einer schrägen Ansicht nach vorn ins Bild
      const d0 = new THREE.Vector3(-.85, .32, .75).normalize();
      camera.position.copy(fit.target).addScaledVector(d0, fit.dist * 1.7); controls.target.copy(fit.target);
      fit.dir = new THREE.Vector3(0, 0, 1);
      controls.update(); renderer.render(scene, camera);      // erstes Bild (Shader, Puffer) noch unter der Ladeanzeige
      ui.load.hidden = true;
      autoFit = true;
    } catch (err) {
      ui.load.innerHTML = '<span>Das 3D-Modell konnte nicht geladen werden. Beim ersten Öffnen braucht die App einmal Internet.</span>';
      console.error(err);
    }
  }
  running = true; dirty = true; lastT = 0; labelsShown = false; resize();
  // Kamera reparieren, falls sie ungültig geworden ist, und Ansicht neu einpassen
  if (parts.length) {
    if (!Number.isFinite(camera.position.x + camera.position.y + camera.position.z + controls.target.x + controls.target.y + controls.target.z)) { camera.position.set(0, 900, 4000); controls.target.set(0, 900, 100); }
    layout(); refit();
  }
  requestAnimationFrame(loop);
}
export function pause() { running = false; }
