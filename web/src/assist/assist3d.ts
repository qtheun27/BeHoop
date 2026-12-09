// Assist en 3D (three.js) : modèle Meshy texturé + squelette, animations Mixamo pré-calculées dans le .glb,
// paupières (cibles de clignement dans le .glb), sourcils / mâchoire / sourire calculés ici au chargement
// (morph targets sur le maillage, sans toucher à la texture). Chargé à la demande (import dynamique).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import glbUrl from './img/assist3d.glb?url';

export type Mode3D = 'club' | 'coach' | 'camp';
export interface Mascot3D { setTalking(b: boolean): void; setMode(m: Mode3D): void; poke(): void; play(n: string): void; dispose(): void }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const ramp = (t: number, a: number, b: number) => ease((t - a) / (b - a));
const win = (t: number, a: number, b: number, c: number, d: number) => Math.min(ramp(t, a, b), 1 - ramp(t, c, d));
const back = (x: number) => { if (x <= 0) return 0; if (x >= 1) return 1; const s = 1.4; x -= 1; return x * x * ((s + 1) * x + s) + 1; };

interface Asset { root: THREE.Group; whistle: THREE.Object3D; clips: Record<string, THREE.AnimationClip>; face: (n: string, w: number) => void; blink: (b: number) => void }
let assetP: Promise<Asset> | null = null;

/** Morph targets du visage, calculés sur la pose de repos (déplacements monde -> espace du maillage, os compris) */
function buildFace(root: THREE.Object3D) {
  let mesh!: THREE.SkinnedMesh; root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh && !o.name.startsWith('lid')) mesh = o as THREE.SkinnedMesh; });
  root.updateMatrixWorld(true);
  const g = mesh.geometry, n = g.attributes.position.count;
  const W = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) { mesh.getVertexPosition(i, v); v.applyMatrix4(mesh.matrixWorld); W[i * 3] = v.x; W[i * 3 + 1] = v.y; W[i * 3 + 2] = v.z; }
  const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, sk = mesh.skeleton; sk.update();
  const BM = sk.boneMatrices!, m4 = new THREE.Matrix4(), acc = new THREE.Matrix4(), L = new THREE.Matrix4(), m3 = new THREE.Matrix3();
  const pre = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
  const skinInv = (i: number) => { acc.elements.fill(0);
    for (let k = 0; k < 4; k++) { const w = SW.getComponent(i, k); if (!w) continue; m4.fromArray(BM, SI.getComponent(i, k) * 16); for (let e = 0; e < 16; e++) acc.elements[e] += w * m4.elements[e]; }
    L.multiplyMatrices(pre, acc).multiply(mesh.bindMatrix); return m3.setFromMatrix4(L).invert(); };
  const names: string[] = [], arrs: Float32Array[] = [];
  const mk = (name: string, fn: (p: THREE.Vector3, d: THREE.Vector3) => boolean) => {
    const arr = new Float32Array(n * 3), p = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < n; i++) { p.fromArray(W, i * 3); if (p.z < 0.04 || p.y < 1.0) continue; d.set(0, 0, 0); if (!fn(p, d)) continue; d.applyMatrix3(skinInv(i)); arr[i * 3] = d.x; arr[i * 3 + 1] = d.y; arr[i * 3 + 2] = d.z; }
    names.push(name); arrs.push(arr);
  };
  const BROWS = [V(-0.1244, 1.4333, 0.3107), V(0.1251, 1.4347, 0.3102)], up = 0.016, rx = 0.075;
  const browW = (p: THREE.Vector3, b: THREE.Vector3) => { if (p.z < 0.15 || Math.abs(p.x - b.x) > rx * 1.4) return 0;
    const dx = Math.abs(p.x - b.x) / rx, dy = p.y - b.y; const wy = dy >= 0 ? 1 - sm(0, 0.07, dy) : 1 - sm(0, 0.03, -dy); return (1 - sm(0.55, 1.35, dx)) * wy; };
  // les sourcils glissent sur la surface (pas de composante normale) : normale approchée par la direction avant
  BROWS.forEach((b) => {
    mk('browUp', (p, d) => { const w = browW(p, b); if (!w) return false; d.set(0, up * w, 0); return true; });
    mk('browFrown', (p, d) => { const w = browW(p, b); if (!w) return false; const inner = sm(-0.06, 0.06, (b.x > 0 ? -1 : 1) * (p.x - b.x));
      d.set(-Math.sign(b.x) * 0.006 * w, -up * 0.5 * w * (0.35 + 0.65 * inner), 0); return true; });
  });
  const jawW = (p: THREE.Vector3) => (1 - sm(0.075, 0.165, Math.abs(p.x))) * sm(1.196, 1.178, p.y) * sm(1.03, 1.085, p.y) * sm(0.04, 0.13, p.z);
  mk('jaw', (p, d) => { const w = jawW(p); if (w < 1e-4) return false; const dy = p.y - 1.2, dz = p.z - 0.1, c = Math.cos(0.25 * w), s = Math.sin(0.25 * w);
    d.set(0, dy * c - dz * s - dy, dy * s + dz * c - dz); return true; });
  mk('smile', (p, d) => { if (p.z < 0.1) return false; let any = false;
    for (const sx of [-1, 1]) { const r2 = ((p.x - sx * 0.105) ** 2 + (p.y - 1.205) ** 2) / 0.045 ** 2; if (r2 > 4) continue; const w = Math.exp(-r2); d.x += sx * 0.009 * w; d.y += 0.007 * w; any = true; }
    return any; });
  // les deux sourcils partagent la même commande
  const merged: Record<string, Float32Array> = {};
  names.forEach((k, i) => { const a = merged[k]; if (a) for (let j = 0; j < a.length; j++) a[j] += arrs[i][j]; else merged[k] = arrs[i]; });
  const keys = Object.keys(merged);
  g.morphAttributes.position = keys.map((k) => new THREE.BufferAttribute(merged[k], 3)); g.morphTargetsRelative = true;
  mesh.updateMorphTargets(); const idx = Object.fromEntries(keys.map((k, i) => [k, i]));
  mesh.morphTargetDictionary = idx; mesh.morphTargetInfluences = keys.map(() => 0);
  return (name: string, w: number) => { if (name in idx) mesh.morphTargetInfluences![idx[name]] = w; };
}

function load(): Promise<Asset> {
  if (!assetP) assetP = (async () => {
    const gl = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(glbUrl);
    const root = new THREE.Group(); const objs = [...gl.scene.children]; objs.forEach((o) => root.add(o));
    const whistle = root.getObjectByName('whistle')!;
    root.traverse((o) => { o.frustumCulled = false; });
    const lids: THREE.Mesh[] = []; root.traverse((o) => { if (/^lid\d/.test(o.name) && (o as THREE.Mesh).isMesh) lids.push(o as THREE.Mesh); });
    const BS = [0.021, 0.25, 0.5, 0.75, 1];
    const blink = (b: number) => { b = Math.min(1, Math.max(BS[0], b));
      for (const m of lids) { const inf = m.morphTargetInfluences!; inf.fill(0);
        for (let k = 1; k < BS.length; k++) if (b <= BS[k]) { const f = (b - BS[k - 1]) / (BS[k] - BS[k - 1]); if (k > 1) inf[k - 2] = 1 - f; inf[k - 1] = f; break; } } };
    const face = buildFace(root);
    const clips: Record<string, THREE.AnimationClip> = {};
    for (const c of gl.animations) { c.tracks = c.tracks.filter((t) => !t.name.startsWith('whistle')); clips[c.name] = c; }
    return { root, whistle, clips, face, blink };
  })().catch((e) => { assetP = null; throw e; });
  return assetP;
}

export async function createMascot3D(canvas: HTMLCanvasElement, mode0: Mode3D): Promise<Mascot3D> {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  try {
    const A = await load();
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); r.toneMapping = THREE.NeutralToneMapping; r.outputColorSpace = THREE.SRGBColorSpace; r.setClearColor(0, 0);
    const scene = new THREE.Scene(); const pm = new THREE.PMREMGenerator(r);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.5; pm.dispose();
    const key = new THREE.DirectionalLight(0xffffff, 2); key.position.set(-2, 3, 4); scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 1.2); rim.position.set(1, 2, -3); scene.add(rim);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.34, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.16, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.002; scene.add(shadow);
    scene.add(A.root);
    const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 20);
    const resize = () => { const w = canvas.clientWidth || 120, h = canvas.clientHeight || 160; r.setSize(w, h, false); cam.aspect = w / h;
      const a = 0.32, d = 4.9; cam.position.set(Math.sin(a) * d, 0.98, Math.cos(a) * d); cam.lookAt(0, 0.82, 0); cam.updateProjectionMatrix(); };
    resize(); const ro = new ResizeObserver(resize); ro.observe(canvas);

    // ---- sifflet + cordon (Hoop Camp) ----
    const head = A.root.getObjectByName('Head')!, neckB = A.root.getObjectByName('neck')!, spine = A.root.getObjectByName('Spine')!;
    A.root.updateMatrixWorld(true); const mouthL = head.worldToLocal(V(0, 1.185, 0.345));
    const cord = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: '#e5641d', roughness: 0.6 })); cord.frustumCulled = false; scene.add(cord);
    const wpos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()), q = new THREE.Quaternion();
    const placeWhistle = (k: number) => {
      const neck = wpos(neckB), sp = wpos(spine), hang = V(sp.x, sp.y - 0.06, sp.z + 0.15);
      const fwd = V(0, 0, 1).applyQuaternion(head.getWorldQuaternion(q)), inMouth = head.localToWorld(mouthL.clone()).addScaledVector(fwd, 0.035);
      A.whistle.position.copy(hang.lerp(inMouth, k)); A.whistle.lookAt(A.whistle.position.clone().add(k > 0.5 ? fwd.negate() : V(0, 1, -0.3)));
      A.whistle.updateMatrixWorld(true);
      const nl = neck.clone().add(V(-0.06, 0, 0.03)), nr = neck.clone().add(V(0.06, 0, 0.03)), tip = A.whistle.localToWorld(V(0, -0.024, -0.005));
      const mid = (u: THREE.Vector3, w: THREE.Vector3) => u.clone().lerp(w, 0.5).add(V(0, -0.02, 0.05));
      cord.geometry.dispose(); cord.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([nl.clone().add(V(0, 0.01, -0.06)), nl, mid(nl, tip), tip, mid(nr, tip), nr, nr.clone().add(V(0, 0.01, -0.06))]), 40, 0.004, 6);
    };

    // ---- animations ----
    const mixer = new THREE.AnimationMixer(A.root);
    const act = (n: string) => mixer.clipAction(A.clips[n]);
    let mode = mode0, talking = false, cur: THREE.AnimationAction | null = null, curName = '', oneShotEnd = 0, nextIdle = 0, clock = 0;
    const play = (n: string, once: boolean, fade = 0.4) => {
      if (!A.clips[n]) n = 'idle';
      const a = act(n); a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once; a.enabled = true; a.setEffectiveWeight(1);
      if (cur && cur !== a) a.crossFadeFrom(cur, fade, false); a.play();
      cur = a; curName = n; oneShotEnd = once ? clock + A.clips[n].duration - fade : 0;
    };
    const idleAgain = () => { play(talking ? 'think' : 'idle', false); nextIdle = clock + 7 + Math.random() * 6; };
    const extra = () => (mode === 'camp' ? 'sifflet' : mode === 'coach' ? (Math.random() < 0.5 ? 'clap' : 'happy') : (Math.random() < 0.5 ? 'happy' : 'cheer'));
    play('wave', true, 0.01);
    A.whistle.visible = cord.visible = mode === 'camp';
    let blinkAt = 1.5, blinkT = -1;

    const tick = (dt: number) => {
      clock += dt;
      if (oneShotEnd && clock >= oneShotEnd) { oneShotEnd = 0; idleAgain(); }
      if (!oneShotEnd && !talking && clock >= nextIdle && curName === 'idle') play(extra(), true);
      mixer.update(dt);
      A.root.updateMatrixWorld(true);
      const t = cur ? cur.time : 0;
      // visage
      let jaw = 0, smile = 0.15, browUp = 0, frown = 0, blink = 0;
      if (curName === 'talk') { jaw = Math.max(0, 0.25 + 0.35 * Math.sin(clock * 13) * Math.sin(clock * 3.1 + 1)); browUp = 0.25 + 0.2 * Math.sin(clock * 2.3); }
      if (curName === 'think') { frown = 0.45; smile = 0; }
      if (curName === 'wave' || curName === 'cheer' || curName === 'happy' || curName === 'clap' || curName === 'dance') { smile = 0.55; browUp = 0.35; }
      let k = 0;
      if (curName === 'sifflet') {
        const up = Math.min(back((t - 0.4) / 0.6), 1 - ramp(t, 3.0, 3.6)), blow = Math.min(1, win(t, 1.05, 1.15, 1.45, 1.55) + win(t, 1.7, 1.78, 2.35, 2.5)), pt = win(t, 2.4, 2.8, 4.4, 5.0);
        k = Math.min(1, up * 1.1); jaw = -0.3 * up + 0.5 * pt; smile = 0.5 * pt; browUp = 0.4 * up + 0.5 * blow; blink = 0.45 * blow;
      }
      if (clock >= blinkAt) { blinkT = clock; blinkAt = clock + 2.2 + Math.random() * 3.5; }
      const x = (clock - blinkT) / 0.17; if (x >= 0 && x <= 1) blink = Math.max(blink, x < 0.4 ? Math.sin((x / 0.4) * Math.PI / 2) : Math.cos(((x - 0.4) / 0.6) * Math.PI / 2));
      A.face('jaw', jaw); A.face('smile', smile); A.face('browUp', browUp); A.face('browFrown', frown); A.blink(blink);
      if (mode === 'camp') placeWhistle(k);
      r.render(scene, cam);
    };

    let raf = 0, last = performance.now(), visible = true, dead = false;
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; }); io.observe(canvas);
    // 30 images/s maximum : assez fluide, deux fois moins de batterie qu'à 60
    const loop = (now: number) => { if (dead) return; raf = requestAnimationFrame(loop); if (now - last < 31) return; const dt = Math.min(0.1, (now - last) / 1000); last = now; if (visible && !document.hidden) tick(dt); };
    tick(0); raf = requestAnimationFrame(loop);

    return {
      setTalking(b) { if (b === talking) return; talking = b; if (b) play('think', false); else play('talk', true, 0.3); },
      setMode(m) { mode = m; A.whistle.visible = cord.visible = m === 'camp'; },
      play(n) { play(n, true, 0.3); },
      poke() { if (!talking) play(Math.random() < 0.4 ? 'dance' : extra(), true, 0.3); },
      dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); mixer.stopAllAction(); mixer.uncacheRoot(A.root);
        scene.remove(A.root); cord.geometry.dispose(); scene.environment?.dispose(); r.dispose(); r.forceContextLoss(); },
    };
  } catch (e) { r.dispose(); throw e; }
}
