// Test (super admin) : le navigateur peut-il faire tourner deux objectifs arrière en même temps ?
// On ouvre chaque paire de caméras arrière, puis on vérifie que les deux images avancent vraiment.
import { useState } from 'react';
import { t } from '../lib/i18n';

type Row = { name: string; ok: boolean; detail: string };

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

async function open(id: string, w: number) {
  return navigator.mediaDevices.getUserMedia({ audio: false, video: { deviceId: { exact: id }, width: { ideal: w }, height: { ideal: Math.round(w * 9 / 16) } } });
}

const stopAll = (ss: (MediaStream | null)[]) => ss.forEach((s) => s?.getTracks().forEach((tr) => tr.stop()));

export default function MultiCamTest() {
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');

  async function run() {
    setBusy(true); setErr(''); setRows([]);
    try {
      stopAll([await navigator.mediaDevices.getUserMedia({ video: true })]); // autorisation → noms des caméras
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const rear: MediaDeviceInfo[] = [];
      for (const d of devs) {
        let s: MediaStream | null = null;
        try {
          s = await open(d.deviceId, 1280);
          const fm = s.getVideoTracks()[0]?.getSettings().facingMode;
          if (fm !== 'user') rear.push(d);
        } catch { /* objectif non ouvrable seul */ } finally { stopAll([s]); }
      }
      if (rear.length < 2) { setErr(t('Moins de deux caméras arrière détectées.')); return; }
      const out: Row[] = [];
      for (let i = 0; i < rear.length; i++) for (let j = i + 1; j < rear.length; j++) {
        const a = rear[i], b = rear[j];
        const name = `${a.label || 'A'} + ${b.label || 'B'}`;
        let sa: MediaStream | null = null, sb: MediaStream | null = null;
        const vids: HTMLVideoElement[] = [];
        try {
          sa = await open(a.deviceId, 3840);
          sb = await open(b.deviceId, 1920);
          for (const s of [sa, sb]) { const v = mkVideo(s); vids.push(v); await v.play().catch(() => {}); }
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
      setBusy(false);
    }
  }

  return (
    <div className="card sp">
      <b>{t('Test : plusieurs objectifs en même temps')}</b>
      <p className="muted" style={{ fontSize: 13, margin: '6px 0 8px' }}>{t('Essaie d’ouvrir deux caméras arrière ensemble et vérifie que les deux images tournent. Environ 5 secondes par paire.')}</p>
      <button className="btn secondary" disabled={busy} onClick={run}>{busy ? t('Test en cours…') : t('Lancer le test')}</button>
      {err && <p style={{ color: '#d64545', margin: '8px 0 0' }}>{err}</p>}
      {rows && rows.length > 0 && <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
        {rows.map((r) => <li key={r.name}><b style={{ color: r.ok ? '#2e9e5b' : '#d64545' }}>{r.ok ? t('Possible') : t('Impossible')}</b> · {r.name} <span className="muted">({r.detail})</span></li>)}
      </ul>}
    </div>
  );
}
