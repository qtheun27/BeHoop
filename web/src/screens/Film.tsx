// Filmer autonome (bêta, super admin) : le téléphone, fixe sur un pied au milieu de la ligne de côté, filme tout le
// terrain en haute définition ; BeHoop découpe en direct le cadre qui suit le jeu (lib/autocam.ts) et enregistre la
// vidéo cadrée dans le téléphone. Rien n'est envoyé sur nos serveurs.
// Étapes : 1. caméra (résolution la plus haute, objectif le plus large possible) ; 2. coins du terrain ; 3. tournage.
// Mode « Simulation » : un match simulé (lib/autocamSim.ts) remplace la caméra, pour régler et vérifier sans salle.
import { useEffect, useRef, useState } from 'react';
import MultiCamTest from './MultiCamTest';
import { Screen } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';
import { AutoCam, SW, SH, lumOf, QUALITY, type Pt, type Quality } from '../lib/autocam';
import { MatchSim, SIM_ZONE, coverage } from '../lib/autocamSim';
import { MIN_SRC_W, outWidthFor } from '../lib/filmSupport';

type Zoomable = MediaTrackCapabilities & { zoom?: { min: number; max: number; step?: number } };
type Step = 'cadre' | 'zone' | 'auto';
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* */ } } };

function pickMime() {
  const c = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return c.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) ?? '';
}
/** Coins touchés → polygone dans l'ordre (autour du centre) */
function orderPoly(p: Pt[]): Pt[] {
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length;
  return [...p].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
}

export default function Film() {
  const video = useRef<HTMLVideoElement>(null);
  const simCv = useRef<HTMLCanvasElement>(null);
  const out = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [src, setSrc] = useState<'camera' | 'sim' | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState<{ w: number; h: number; fps: number } | null>(null);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [camId, setCamId] = useState<string>(() => store.get('film.cam') ?? '');
  const [zoomCap, setZoomCap] = useState<{ min: number; max: number; step: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [step, setStep] = useState<Step>('cadre');
  const [pts, setPts] = useState<Pt[]>([]);
  const [zone, setZone] = useState<Pt[] | null>(null);
  const [quality, setQuality] = useState<Quality>(() => (store.get('film.quality') as Quality) || 'equilibre');
  const [stats, setStats] = useState<{ up: number; fps: number; cov: number | null }>({ up: 1, fps: 0, cov: null });
  const [slow, setSlow] = useState(false);
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [sec, setSec] = useState(0), [bytes, setBytes] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const chunks = useRef<Blob[]>([]);
  const lock = useRef<{ release: () => Promise<void> } | null>(null);
  const sim = useRef<MatchSim | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, w: 0, h: 0 }); // emplacement de l'image à l'écran (pour toucher les coins)
  const srcSize = () => (src === 'sim' ? { w: simCv.current?.width ?? 0, h: simCv.current?.height ?? 0 } : { w: video.current?.videoWidth ?? 0, h: video.current?.videoHeight ?? 0 });
  const lowRes = !!info && Math.max(info.w, info.h) < MIN_SRC_W;

  /* ---------- Caméra ---------- */
  const openCamera = async (deviceId = camId) => {
    setErr(''); stream?.getTracks().forEach((x) => x.stop());
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } },
      });
      const tr = s.getVideoTracks()[0], st = tr.getSettings();
      setInfo({ w: st.width ?? 0, h: st.height ?? 0, fps: Math.round(st.frameRate ?? 0) });
      const cap = (tr.getCapabilities?.() ?? {}) as Zoomable;
      const zc = cap.zoom && cap.zoom.max > cap.zoom.min ? { min: cap.zoom.min, max: cap.zoom.max, step: cap.zoom.step ?? 0.1 } : null;
      setZoomCap(zc);
      // Objectif le plus large possible : plus de terrain dans l'image (le recadrage fait ensuite le « zoom »)
      if (zc) { await tr.applyConstraints({ advanced: [{ zoom: zc.min } as MediaTrackConstraintSet] }).catch(() => {}); setZoom(zc.min); }
      setStream(s); setSrc('camera'); setStep('cadre');
      // Liste des caméras arrière (noms donnés par l'appareil), une fois la permission accordée
      const devs = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
      setCams(devs);
      if (st.deviceId) { setCamId(st.deviceId); store.set('film.cam', st.deviceId); }
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
    } catch (e) { setErr(String((e as Error)?.message ?? e)); }
  };
  const openSim = () => { stream?.getTracks().forEach((x) => x.stop()); setStream(null); setInfo({ w: 2560, h: 1440, fps: 30 }); sim.current = new MatchSim(Date.now() % 1000); setSrc('sim'); setStep('cadre'); };
  useEffect(() => () => { stream?.getTracks().forEach((x) => x.stop()); }, [stream]);
  const applyZoom = async (z: number) => {
    setZoom(z); setZone(null); setPts([]); // le terrain ne tombe plus au même endroit : coins à refaire
    try { await stream?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }); } catch { /* zoom non pris en charge */ }
  };

  // Emplacement de l'image à l'écran (affichage « contain ») : pour convertir un toucher en position dans l'image
  useEffect(() => {
    if (!src) return;
    const upd = () => {
      const { w, h } = srcSize(), el = box.current; if (!el || !w || !h) return;
      const W = el.clientWidth, H = el.clientHeight, k = Math.min(W / w, H / h);
      setView({ x: (W - w * k) / 2, y: (H - h * k) / 2, w: w * k, h: h * k });
    };
    upd(); const i = setInterval(upd, 500); addEventListener('resize', upd);
    return () => { clearInterval(i); removeEventListener('resize', upd); };
  }, [src, info]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Boucle : simulation, détection, cadrage, aperçu ---------- */
  useEffect(() => {
    if (!src) return;
    const sv = simCv.current!, sctx = sv.getContext('2d')!;
    if (src === 'sim') { sv.width = 2560; sv.height = 1440; }
    const small = document.createElement('canvas'); small.width = SW; small.height = SH;
    const smc = small.getContext('2d', { willReadFrequently: true })!;
    const o = out.current!, oc = o.getContext('2d')!, mc = mini.current!.getContext('2d')!;
    let cam: AutoCam | null = null, key = '', raf = 0, last = performance.now(), lastDet = 0, frames = 0, fpsT = last, covSum = 0, covN = 0, slowFor = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (src === 'sim' && sim.current) { sim.current.step(dt); sim.current.draw(sctx, sv.width, sv.height); }
      const el: CanvasImageSource = src === 'sim' ? sv : video.current!;
      const { w, h } = srcSize(); if (!w || !h) return;
      if (step !== 'auto') return;
      const outW = slow ? 1280 : outWidthFor(Math.max(w, h)), outH = Math.round((outW * 9) / 16);
      const k = `${w}x${h}|${outW}|${quality}|${JSON.stringify(zone)}`;
      if (k !== key) { key = k; cam = new AutoCam({ srcW: w, srcH: h, outW, quality, zone }); o.width = outW; o.height = outH; }
      if (now - lastDet > 100) { smc.drawImage(el, 0, 0, SW, SH); cam!.detect(lumOf(smc.getImageData(0, 0, SW, SH).data), lastDet ? (now - lastDet) / 1000 : 0.1); lastDet = now; }
      const r = cam!.step(dt);
      oc.drawImage(el, r.x * w, r.y * h, r.w * w, r.h * h, 0, 0, outW, outH);
      // Vue d'ensemble : l'image entière, le terrain et le cadre choisi
      const mw = mc.canvas.width, mh = mc.canvas.height;
      mc.drawImage(el, 0, 0, mw, mh);
      if (zone) { mc.strokeStyle = 'rgba(255,255,255,.7)'; mc.lineWidth = 1; mc.beginPath(); zone.forEach(([x, y], i) => (i ? mc.lineTo(x * mw, y * mh) : mc.moveTo(x * mw, y * mh))); mc.closePath(); mc.stroke(); }
      mc.strokeStyle = '#ff7a1a'; mc.lineWidth = 2; mc.strokeRect(r.x * mw, r.y * mh, r.w * mw, r.h * mh);
      if (src === 'sim' && sim.current) { covSum += coverage(sim.current, r); covN++; }
      frames++;
      if (now - fpsT > 1000) {
        const fps = (frames * 1000) / (now - fpsT); frames = 0; fpsT = now;
        // Appareil trop lent (moins de 20 images/s pendant 3 s) : vidéo produite en 720p
        slowFor = fps < 20 ? slowFor + 1 : 0; if (slowFor >= 3 && !slow) setSlow(true);
        setStats({ up: cam!.upscale(), fps: Math.round(fps), cov: covN ? covSum / covN : null }); covSum = 0; covN = 0;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [src, step, zone, quality, slow]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!rec) return; const i = setInterval(() => setSec((x) => x + 1), 1000); return () => clearInterval(i); }, [rec]);

  /* ---------- Coins du terrain ---------- */
  const tap = (e: React.PointerEvent) => {
    if (step !== 'zone') return;
    const r = box.current!.getBoundingClientRect();
    const x = (e.clientX - r.left - view.x) / view.w, y = (e.clientY - r.top - view.y) / view.h;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const p = [...pts, [x, y] as Pt];
    if (p.length < 4) { setPts(p); return; }
    const z = orderPoly(p); setPts([]); setZone(z); store.set(`film.zone.${camId}.${zoom}`, JSON.stringify(z)); setStep('auto');
  };
  const startZone = () => {
    if (src === 'sim') { setZone(SIM_ZONE); setStep('auto'); return; }
    setPts([]); setZone(null); setStep('zone');
  };
  const reuse = () => { const s = store.get(`film.zone.${camId}.${zoom}`); if (s) { setZone(JSON.parse(s)); setStep('auto'); } };

  /* ---------- Enregistrement (vidéo cadrée) ---------- */
  const record = async () => {
    const mime = pickMime();
    const vt = (out.current as HTMLCanvasElement & { captureStream: (f?: number) => MediaStream }).captureStream(30).getVideoTracks();
    const src2 = new MediaStream([...vt, ...(stream?.getAudioTracks() ?? [])]);
    const r = new MediaRecorder(src2, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: (out.current?.width ?? 1920) >= 1920 ? 10e6 : 6e6 });
    chunks.current = []; setBytes(0); setSec(0); setFile(null);
    r.ondataavailable = (e) => { if (e.data.size) { chunks.current.push(e.data); setBytes((b) => b + e.data.size); } };
    r.onstop = () => {
      const type = r.mimeType || mime || 'video/mp4', ext = type.includes('webm') ? 'webm' : 'mp4';
      setFile(new File(chunks.current, `behoop-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`, { type }));
      lock.current?.release().catch(() => {}); lock.current = null;
    };
    r.start(1000); setRec(r);
    try { lock.current = await (navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* pas de verrou d'écran */ }
  };
  const stop = () => { rec?.stop(); setRec(null); };
  const save = async () => {
    if (!file) return;
    const n = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (n.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: file.name }); return; } catch { /* annulé */ } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  };
  const close = () => { if (rec) stop(); stream?.getTracks().forEach((x) => x.stop()); setStream(null); setSrc(null); setStep('cadre'); setZone(null); setPts([]); setSlow(false); };
  const mb = (b: number) => `${(b / 1e6).toFixed(0)} Mo`;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const sharp = Math.round(Math.min(1, 1 / stats.up) * 100);
  const hasSaved = !!store.get(`film.zone.${camId}.${zoom}`);

  return (
    <Screen title={t('Filmer autonome')} back="publier">
      <div className="card sp">
        <div className="hstack" style={{ gap: 8 }}><b>{t('Comment ça marche')}</b><span className="pill">{t('bêta')}</span></div>
        <ol className="muted" style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 14 }}>
          <li>{t('Téléphone à l’horizontale sur un pied, au milieu de la ligne de côté, en hauteur si possible. Il ne bouge plus.')}</li>
          <li>{t('Cadre tout le terrain : BeHoop choisit l’objectif le plus large ; règle le zoom pour que le terrain remplisse l’image.')}</li>
          <li>{t('Touche les 4 coins du terrain : le public, le banc et les terrains voisins sont ignorés.')}</li>
          <li>{t('BeHoop suit le jeu en découpant l’image, sans jamais agrandir les pixels au-delà de la qualité choisie. La vidéo cadrée est enregistrée dans le téléphone.')}</li>
        </ol>
      </div>
      <div className="card sp">
        <b>{t('Qualité du zoom')}</b>
        <div className="hstack mt" style={{ gap: 6, flexWrap: 'wrap' }}>
          {(['max', 'equilibre', 'serre'] as const).map((q) => <button key={q} className={`chip${quality === q ? ' on' : ''}`} onClick={() => { setQuality(q); store.set('film.quality', q); }}>{t({ max: 'Netteté maximale', equilibre: 'Équilibrée', serre: 'Plus serrée' }[q])}</button>)}
        </div>
        <p className="muted" style={{ fontSize: 13, margin: '6px 0 0' }}>{{
          max: t('Le cadre ne zoome que tant que l’image reste parfaitement nette (pixels réels de la caméra).'),
          equilibre: t('Zoome un peu plus, avec une perte de netteté à peine visible (pixels agrandis jusqu’à ×{k}).', { k: String(QUALITY.equilibre).replace('.', ',') }),
          serre: t('Suit l’action de plus près ; l’image est un peu moins nette (pixels agrandis jusqu’à ×{k}).', { k: String(QUALITY.serre).replace('.', ',') }),
        }[quality]}</p>
      </div>
      <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" onClick={() => openCamera()}><Ico n="video" />{t('Ouvrir la caméra')}</button>
        <button className="btn secondary" onClick={openSim}>{t('Simulation (sans caméra)')}</button>
      </div>
      {err && <div className="card sp" style={{ color: '#d64545' }}>{t('Caméra indisponible : {e}', { e: err })}</div>}
      {!src && <MultiCamTest />}

      <div className="film-full" style={{ display: src ? 'block' : 'none' }}>
        <div ref={box} className="film-stage" onPointerDown={tap}>
          <video ref={video} playsInline muted style={{ display: src === 'camera' ? 'block' : 'none', opacity: step === 'auto' ? 0 : 1 }} />
          <canvas ref={simCv} style={{ display: src === 'sim' && step !== 'auto' ? 'block' : 'none' }} />
          <canvas ref={out} style={{ display: step === 'auto' ? 'block' : 'none' }} />
          {step === 'zone' && <svg className="film-zone" style={{ left: view.x, top: view.y, width: view.w, height: view.h }} viewBox="0 0 1 1" preserveAspectRatio="none">
            {pts.length > 1 && <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#ff7a1a" strokeWidth={0.004} />}
            {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={0.012} fill="#ff7a1a" />)}
          </svg>}
        </div>
        <canvas ref={mini} width={240} height={135} className="film-mini" style={{ display: step === 'auto' ? 'block' : 'none' }} />
        <div className="film-top">
          <button className="film-btn" onClick={close} aria-label={t('Fermer')}><Ico n="close" /></button>
          {rec ? <span className="pill live">● {mmss(sec)} · {mb(bytes)}</span>
            : info && <span className="film-chip">{src === 'sim' ? t('Simulation') : `${info.w} × ${info.h} · ${info.fps} i/s`}</span>}
          {step === 'auto' && <span className="film-chip">{t('Netteté {n} %', { n: sharp })}{stats.cov != null ? ` · ${t('Joueurs dans le cadre {n} %', { n: Math.round(stats.cov * 100) })}` : ''}</span>}
        </div>
        {step === 'zone' && <div className="film-help">{t('Touche les 4 coins du terrain ({n}/4).', { n: pts.length })}</div>}
        {lowRes && <div className="film-help">{t('Caméra limitée à {w} × {h} : pas assez de détails pour recadrer. Essaie un autre objectif ou un autre appareil.', { w: info!.w, h: info!.h })}</div>}
        {slow && step === 'auto' && <div className="film-help">{t('Appareil un peu lent : vidéo produite en 720p.')}</div>}
        {step === 'auto' && <button className={`film-rec-btn${rec ? ' on' : ''}`} onClick={rec ? stop : record} aria-label={rec ? t('Arrêter') : t('Démarrer l’enregistrement')}><span /></button>}
        <div className="film-bottom">
          {step === 'cadre' && !lowRes && <>
            <button className="film-btn on" onClick={startZone}>{src === 'sim' ? t('Lancer le suivi') : t('Terrain cadré : toucher les coins')}</button>
            {src === 'camera' && hasSaved && <button className="film-btn" onClick={reuse}>{t('Reprendre les coins enregistrés')}</button>}
          </>}
          {step === 'cadre' && src === 'camera' && cams.length > 1 && <select className="film-btn" value={camId} onChange={(e) => { setCamId(e.target.value); store.set('film.cam', e.target.value); openCamera(e.target.value); }} aria-label={t('Objectif')}>
            {cams.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || t('Caméra {n}', { n: i + 1 })}</option>)}
          </select>}
          {step === 'cadre' && zoomCap && <label className="film-zoom"><span>{zoom.toFixed(1)}×</span>
            <input type="range" min={zoomCap.min} max={Math.min(zoomCap.max, 3)} step={zoomCap.step} value={zoom} onChange={(e) => applyZoom(+e.target.value)} /></label>}
          {step === 'zone' && <button className="film-btn" onClick={() => { setPts([]); setStep('cadre'); }}>{t('Annuler')}</button>}
          {step === 'auto' && !rec && <button className="film-btn" onClick={() => { setStep('cadre'); }}>{t('Recadrer le terrain')}</button>}
        </div>
        {file && !rec && <div className="film-done">
          <div>{t('Vidéo prête : {d}, {s}', { d: mmss(sec), s: mb(file.size) })}</div>
          <button className="btn small" onClick={save}>{t('Enregistrer sur le téléphone / partager')}</button>
          <button className="film-btn" onClick={() => setFile(null)} aria-label={t('Fermer')}><Ico n="close" /></button>
        </div>}
      </div>
    </Screen>
  );
}
