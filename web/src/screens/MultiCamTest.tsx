// Test (super admin) : le navigateur peut-il faire tourner deux objectifs arrière en même temps ?
// On ouvre chaque paire de caméras arrière, puis on vérifie que les deux images avancent vraiment.
import { useState } from 'react';
import { t } from '../lib/i18n';

type Row = { name: string; ok: boolean; detail: string };

const stopAll = (ss: (MediaStream | null)[]) => ss.forEach((s) => s?.getTracks().forEach((tr) => tr.stop()));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mkVideo(s: MediaStream) {
  const v = document.createElement('video');
  v.playsInline = true; v.muted = true; v.srcObject = s;
  Object.assign(v.style, { position: 'fixed', left: '0', top: '0', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' });
  document.body.appendChild(v);
  return v;
}

function size(s: MediaStream) {
  const st = s.getVideoTracks()[0]?.getSettings();
  return st?.width && st?.height ? `${Math.max(st.width, st.height)} × ${Math.min(st.width, st.height)}` : '?';
}

// Une caméra qui ne répond pas ne doit pas bloquer le test : abandon après `ms`, et flux arrêté s'il arrive en retard.
function within<T>(p: Promise<T>, ms: number, onLate?: (v: T) => void): Promise<T> {
  let done = false;
  return new Promise<T>((res, rej) => {
    const to = setTimeout(() => { done = true; rej(new Error('Timeout')); }, ms);
    p.then((v) => { if (done) onLate?.(v); else { clearTimeout(to); res(v); } }, (e) => { if (!done) { clearTimeout(to); rej(e); } });
  });
}

async function open(id: string, w: number) {
  return within(navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: id }, width: { ideal: w }, height: { ideal: Math.round(w * 9 / 16) } } }), 6000, (st) => stopAll([st]));
}


export default function MultiCamTest() {
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const [prog, setProg] = useState('');

  async function run() {
    setBusy(true); setErr(''); setRows([]); setProg(t('Accès à la caméra…'));
    try {
      stopAll([await within(navigator.mediaDevices.getUserMedia({ video: true }), 20000, (st) => stopAll([st]))]); // autorisation → noms des caméras
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const rear: MediaDeviceInfo[] = [];
      for (const [k, d] of devs.entries()) {
        setProg(t('Repérage des caméras {i}/{n}…', { i: k + 1, n: devs.length }));
        let s: MediaStream | null = null;
        try {
          s = await open(d.deviceId, 1280);
          const fm = s.getVideoTracks()[0]?.getSettings().facingMode;
          if (fm !== 'user') rear.push(d);
        } catch { /* objectif non ouvrable seul */ } finally { stopAll([s]); }
      }
      if (rear.length < 2) { setErr(t('Moins de deux caméras arrière détectées.')); return; }
      const out: Row[] = [];
      const total = rear.length * (rear.length - 1) / 2;
      for (let i = 0; i < rear.length; i++) for (let j = i + 1; j < rear.length; j++) {
        const a = rear[i], b = rear[j];
        const name = `${a.label || 'A'} + ${b.label || 'B'}`;
        let sa: MediaStream | null = null, sb: MediaStream | null = null;
        const vids: HTMLVideoElement[] = [];
        setProg(t('Paire {i}/{n} : {name}', { i: out.length + 1, n: total, name }));
        try {
          sa = await open(a.deviceId, 3840);
          sb = await open(b.deviceId, 1920);
          for (const s of [sa, sb]) { const v = mkVideo(s); vids.push(v); await within(v.play(), 3000).catch(() => {}); }
          await wait(1200);
          const t0 = vids.map((v) => v.currentTime);
          await wait(800);
          const live = [sa, sb].map((s) => { const tr = s.getVideoTracks()[0]; return tr?.readyState === 'live' && !tr.muted; });
          const moving = vids.map((v, k) => v.currentTime > t0[k]);
          const ok = live.every(Boolean) && moving.every(Boolean);
          out.push({ name, ok, detail: ok ? `${size(sa)} + ${size(sb)}` : t('une des deux images s’arrête') });
        } catch (e) {
          out.push({ name, ok: false, detail: (e as Error).name || t('refusé') });
        } finally {
          stopAll([sa, sb]); vids.forEach((v) => v.remove());
        }
        setRows([...out]);
        await wait(300);
      }
    } catch (e) {
      setErr((e as Error).message || String(e));
    } finally {
      setBusy(false); setProg('');
    }
  }

  return (
    <div className="card sp">
      <b>{t('Test : plusieurs objectifs en même temps')}</b>
      <p className="muted" style={{ fontSize: 13, margin: '6px 0 8px' }}>{t('Essaie d’ouvrir deux caméras arrière ensemble et vérifie que les deux images tournent. Environ 5 secondes par paire.')}</p>
      <button className="btn secondary" disabled={busy} onClick={run}>{busy ? t('Test en cours…') : t('Lancer le test')}</button>
      {prog && <p className="muted" style={{ margin: '8px 0 0' }}>{prog}</p>}
      {err && <p style={{ color: '#d64545', margin: '8px 0 0' }}>{err}</p>}
      {rows && rows.length > 0 && <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
        {rows.map((r) => <li key={r.name}><b style={{ color: r.ok ? '#2e9e5b' : '#d64545' }}>{r.ok ? t('Possible') : t('Impossible')}</b> · {r.name} <span className="muted">({r.detail})</span></li>)}
      </ul>}
    </div>
  );
}
