// Assist en 3D (three.js) : modèle texturé + squelette, animations Mixamo pré-calculées dans le .glb,
// visage par shape keys (Blender) : bouche (jawOpen, mouthO, mouthE, smile, sad), sourcils, paupières (lidOpen*).
// Chargé à la demande (import dynamique).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import glbUrl from './img/assist3d.glb?url';

export type Mode3D = 'club' | 'coach' | 'camp';
export interface Mascot3D { setTalking(b: boolean): void; setMode(m: Mode3D): void; poke(): void; play(n: string): void; pause(b: boolean): void; dispose(): void }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const ramp = (t: number, a: number, b: number) => ease((t - a) / (b - a));
const win = (t: number, a: number, b: number, c: number, d: number) => Math.min(ramp(t, a, b), 1 - ramp(t, c, d));
const back = (x: number) => { if (x <= 0) return 0; if (x >= 1) return 1; const s = 1.4; x -= 1; return x * x * ((s + 1) * x + s) + 1; };

interface Asset { root: THREE.Group; whistle: THREE.Object3D; clips: Record<string, THREE.AnimationClip>; face: (n: string, w: number) => void; blink: (b: number) => void }
interface Src { scene: THREE.Group; clips: Record<string, THREE.AnimationClip> }
let assetP: Promise<Src> | null = null;

// le modèle est téléchargé une fois ; chaque Assist affiché (carte, discussion) en reçoit une copie avec son propre squelette
function load(): Promise<Src> {
  if (!assetP) assetP = (async () => {
    const gl = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(glbUrl);
    const clips: Record<string, THREE.AnimationClip> = {};
    for (const c of gl.animations) { c.tracks = c.tracks.filter((t) => !t.name.startsWith('whistle')); clips[c.name] = c; }
    return { scene: gl.scene, clips };
  })().catch((e) => { assetP = null; throw e; });
  return assetP;
}

async function instance(): Promise<Asset> {
    const src = await load();
    const root = new THREE.Group(); const copy = skClone(src.scene) as THREE.Group; [...copy.children].forEach((o) => root.add(o));
    const whistle = root.getObjectByName('whistle')!;
    root.traverse((o) => { o.frustumCulled = false; });
    const meshes: THREE.Mesh[] = []; root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.morphTargetDictionary) meshes.push(m); });
    const face = (name: string, w: number) => { for (const m of meshes) { const i = m.morphTargetDictionary![name]; if (i !== undefined) m.morphTargetInfluences![i] = w; } };
    // paupières : forme de base = fermée ; lidOpen25..100 = ouverture (b = fermeture 0..1)
    const LS: [number, string | null][] = [[1, null], [0.75, 'lidOpen25'], [0.5, 'lidOpen50'], [0.25, 'lidOpen75'], [0, 'lidOpen100']];
    const blink = (b: number) => { b = Math.min(1, Math.max(0, b));
      for (const [, n] of LS) if (n) face(n, 0);
      for (let k = 1; k < LS.length; k++) if (b >= LS[k][0]) { const f = (LS[k - 1][0] - b) / (LS[k - 1][0] - LS[k][0]); const a = LS[k - 1][1], c = LS[k][1]; if (a) face(a, 1 - f); if (c) face(c, f); break; } };
    blink(0);
    return { root, whistle, clips: src.clips, face, blink };
}

/** Préchargement (modèle + animations), sans affichage */
export function preload() { load().catch(() => {}); }

/** mini : petite version des cartes (moins d'images par seconde, pas de salut à l'arrivée) */
export async function createMascot3D(canvas: HTMLCanvasElement, mode0: Mode3D, mini = false): Promise<Mascot3D> {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  try {
    const A = await instance();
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
    A.root.updateMatrixWorld(true); const mouthL = head.worldToLocal(V(0, 1.2, 0.315));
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
      if (n === curName && cur?.isRunning()) return; // même geste déjà en cours : pas de saut
      const a = act(n); a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once; a.enabled = true; a.setEffectiveWeight(1);
      if (cur && cur !== a) a.crossFadeFrom(cur, fade, false); a.play();
      cur = a; curName = n; oneShotEnd = once ? clock + A.clips[n].duration - fade : 0;
    };
    const idleAgain = () => { play(talking ? 'think' : 'idle', false); nextIdle = clock + 7 + Math.random() * 6; };
    const extra = () => (mode === 'camp' ? 'sifflet' : mode === 'coach' ? (Math.random() < 0.5 ? 'clap' : 'happy') : (Math.random() < 0.5 ? 'happy' : 'cheer'));
    if (mini) { play('idle', false, 0.01); nextIdle = 3 + Math.random() * 8; } else play('wave', true, 0.01);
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
      let jaw = 0, oo = 0, ee = 0, smile = 0.15, sad = 0, browUp = 0, frown = 0, blink = 0;
      if (curName === 'talk') { // syllabes : ouverture + alternance O / E
        jaw = Math.max(0, 0.4 + 0.55 * Math.sin(clock * 13) * Math.sin(clock * 3.1 + 1)); const v = Math.sin(clock * 4.3 + Math.sin(clock * 1.7));
        oo = Math.max(0, v) * 0.6; ee = Math.max(0, -v) * 0.6; browUp = 0.25 + 0.2 * Math.sin(clock * 2.3); smile = 0.2; }
      if (curName === 'think') { frown = 0.5; smile = 0; sad = 0.15; }
      if (curName === 'wave' || curName === 'cheer' || curName === 'happy' || curName === 'clap' || curName === 'dance') { smile = 0.7; browUp = 0.35; jaw = curName === 'cheer' ? 0.6 + 0.3 * Math.sin(clock * 7) : 0.15; ee = 0.3; }
      let k = 0;
      if (curName === 'sifflet') {
        const up = Math.min(back((t - 0.4) / 0.6), 1 - ramp(t, 3.0, 3.6)), blow = Math.min(1, win(t, 1.05, 1.15, 1.45, 1.55) + win(t, 1.7, 1.78, 2.35, 2.5)), pt = win(t, 2.4, 2.8, 4.4, 5.0);
        k = Math.min(1, up * 1.1); oo = 0.9 * up; jaw = 0.4 * pt; smile = 0.6 * pt; browUp = 0.4 * up + 0.5 * blow; blink = 0.45 * blow;
      }
      if (clock >= blinkAt) { blinkT = clock; blinkAt = clock + 2.2 + Math.random() * 3.5; }
      const x = (clock - blinkT) / 0.17; if (x >= 0 && x <= 1) blink = Math.max(blink, x < 0.4 ? Math.sin((x / 0.4) * Math.PI / 2) : Math.cos(((x - 0.4) / 0.6) * Math.PI / 2));
      A.face('jawOpen', jaw); A.face('mouthO', oo); A.face('mouthE', ee); A.face('smile', smile); A.face('sad', sad);
      for (const s of ['_L', '_R']) { A.face('browUp' + s, browUp); A.face('browFrown' + s, frown); }
      A.blink(blink);
      if (mode === 'camp') placeWhistle(k);
      r.render(scene, cam);
    };

    let raf = 0, last = performance.now(), visible = true, dead = false, paused = false;
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; }); io.observe(canvas);
    // 30 images/s maximum (24 en petit) : assez fluide, bien moins de batterie qu'à 60
    const gap = mini ? 40 : 31;
    const loop = (now: number) => { if (dead) return; raf = requestAnimationFrame(loop); if (now - last < gap) return; const dt = Math.min(0.1, (now - last) / 1000); last = now; if (visible && !paused && !document.hidden) tick(dt); };
    tick(0); raf = requestAnimationFrame(loop);

    return {
      setTalking(b) { if (b === talking) return; talking = b; if (b) play('think', false); else play('talk', true, 0.3); },
      setMode(m) { mode = m; A.whistle.visible = cord.visible = m === 'camp'; },
      play(n) { play(n, true, 0.3); },
      pause(b) { paused = b; },
      poke() { if (!talking) play(Math.random() < 0.4 ? 'dance' : extra(), true, 0.3); },
      dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); mixer.stopAllAction(); mixer.uncacheRoot(A.root);
        scene.remove(A.root); cord.geometry.dispose(); scene.environment?.dispose(); r.dispose(); r.forceContextLoss(); },
    };
  } catch (e) { r.dispose(); throw e; }
}
