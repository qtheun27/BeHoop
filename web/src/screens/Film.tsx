// Tournage dans l'appli (TEST) : caméra arrière en plus haute définition possible, enregistrement local, partage du fichier.
// « Aperçu recadré » : montre ce que donnerait un recadrage sur une moitié de terrain (suivi automatique fait plus tard côté serveur).
import { useEffect, useRef, useState } from 'react';
import { Screen } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t } from '../lib/i18n';

type Zoomable = MediaTrackCapabilities & { zoom?: { min: number; max: number; step?: number } };

function pickMime() {
  const c = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return c.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) ?? '';
}

export default function Film() {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState<{ w: number; h: number; fps: number } | null>(null);
  const [zoomCap, setZoomCap] = useState<{ min: number; max: number; step: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [crop, setCrop] = useState(false);
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [sec, setSec] = useState(0), [bytes, setBytes] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const chunks = useRef<Blob[]>([]);
  const lock = useRef<{ release: () => Promise<void> } | null>(null);

  const start = async (hd: '4k' | '1080') => {
    setErr(''); stream?.getTracks().forEach((x) => x.stop());
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: hd === '4k' ? 3840 : 1920 }, height: { ideal: hd === '4k' ? 2160 : 1080 }, frameRate: { ideal: 30 } },
      });
      setStream(s);
      const tr = s.getVideoTracks()[0], st = tr.getSettings();
      setInfo({ w: st.width ?? 0, h: st.height ?? 0, fps: Math.round(st.frameRate ?? 0) });
      const cap = (tr.getCapabilities?.() ?? {}) as Zoomable;
      setZoomCap(cap.zoom ? { min: cap.zoom.min, max: cap.zoom.max, step: cap.zoom.step ?? 0.1 } : null);
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => {}); }
    } catch (e) { setErr(String((e as Error)?.message ?? e)); }
  };
  useEffect(() => () => { stream?.getTracks().forEach((x) => x.stop()); }, [stream]);
  useEffect(() => { if (!rec) return; const i = setInterval(() => setSec((x) => x + 1), 1000); return () => clearInterval(i); }, [rec]);

  const applyZoom = async (z: number) => {
    setZoom(z);
    const tr = stream?.getVideoTracks()[0];
    try { await tr?.applyConstraints({ advanced: [{ zoom: z } as MediaTrackConstraintSet] }); } catch { /* zoom non pris en charge */ }
  };
  const record = async () => {
    if (!stream) return;
    const mime = pickMime(), px = (info?.w ?? 1920) * (info?.h ?? 1080);
    const r = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: px > 3e6 ? 30e6 : 12e6 });
    chunks.current = []; setBytes(0); setSec(0); setFile(null);
    r.ondataavailable = (e) => { if (e.data.size) { chunks.current.push(e.data); setBytes((b) => b + e.data.size); } };
    r.onstop = () => {
      const type = r.mimeType || mime || 'video/mp4';
      const ext = type.includes('webm') ? 'webm' : 'mp4';
      setFile(new File(chunks.current, `behoop-test-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`, { type }));
      lock.current?.release().catch(() => {}); lock.current = null;
    };
    r.start(1000); setRec(r);
    try { lock.current = await (navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* écran : pas de verrou */ }
  };
  const stop = () => { rec?.stop(); setRec(null); };
  const save = async () => {
    if (!file) return;
    const n = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
    if (n.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: file.name }); return; } catch { /* annulé */ } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  };
  const mb = (b: number) => `${(b / 1e6).toFixed(0)} Mo`;
  const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  return (
    <Screen title={t('Filmer (test)')} back="publier">
      <div className="card sp muted" style={{ fontSize: 14 }}>{t('Test : téléphone à l’horizontale sur le pied, au milieu du terrain, vue large. Fais des essais de 2 à 3 minutes : la vidéo est gardée en mémoire jusqu’à l’enregistrement.')}</div>
      {!stream && <div className="hstack"><button className="btn" onClick={() => start('4k')}><Ico n="video" />{t('Caméra 4K')}</button><button className="btn secondary" onClick={() => start('1080')}>{t('Caméra 1080p')}</button></div>}
      {err && <div className="card sp" style={{ color: '#d64545' }}>{t('Caméra indisponible : {e}', { e: err })}</div>}
      <div className="film-view" style={{ display: stream ? 'block' : 'none' }}>
        <video ref={video} playsInline muted style={crop ? { transform: 'scale(2)', transformOrigin: '50% 50%' } : undefined} />
        {rec && <span className="pill live film-rec">● {mmss(sec)} · {mb(bytes)}</span>}
      </div>
      {stream && info && (
        <>
          <div className="card sp" style={{ fontSize: 14 }}>
            <div>{t('Définition obtenue : {w} × {h} · {fps} images/s', { w: info.w, h: info.h, fps: info.fps })}</div>
            <div className="muted">{info.w >= 3000 ? t('4K : un recadrage sur une moitié de terrain garde environ la qualité Full HD.') : t('Moins que la 4K : un recadrage sur une moitié de terrain sera nettement moins net.')}</div>
          </div>
          <div className="hstack">
            <button className={`btn small ${crop ? '' : 'secondary'}`} onClick={() => setCrop(!crop)}>{crop ? t('Vue complète') : t('Aperçu recadré ×2')}</button>
            {zoomCap && zoomCap.max > zoomCap.min && <label className="hstack" style={{ flex: 1 }}><span className="muted" style={{ fontSize: 13 }}>{t('Zoom')} {zoom.toFixed(1)}×</span>
              <input type="range" min={zoomCap.min} max={Math.min(zoomCap.max, 4)} step={zoomCap.step} value={zoom} onChange={(e) => applyZoom(+e.target.value)} style={{ flex: 1 }} /></label>}
          </div>
          {!rec ? <button className="btn" onClick={record} disabled={!!file && false}>● {t('Démarrer l’enregistrement')}</button> : <button className="btn secondary" onClick={stop}>■ {t('Arrêter')}</button>}
          {file && !rec && <div className="card sp">
            <div>{t('Vidéo prête : {d}, {s}', { d: mmss(sec), s: mb(file.size) })}</div>
            <button className="btn mt" onClick={save}>{t('Enregistrer sur le téléphone / partager')}</button>
          </div>}
        </>
      )}
    </Screen>
  );
}
