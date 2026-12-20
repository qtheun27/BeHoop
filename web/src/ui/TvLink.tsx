// Profil : connecter une TV à son compte (code affiché sur behoop.be/tv), lister et déconnecter ses TV.
// Écran du club : proposé seulement aux responsables d'une équipe du club (vérifié aussi par le serveur).
import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { api } from '../lib/api';
import { loadIndex, type Club } from '../lib/data';
import { Sheet, useAsync, Skeleton } from './kit';
import { Ico } from './icons';
import { t } from '../lib/i18n';
import { haptic } from '../lib/util';

interface Device { id: string; mode: 'foyer' | 'club'; clubId: number | null; lastUsed: number }

/** Ligne du profil (avec le code reçu par le lien du QR code de la TV : #/profil?tv=ABC123) */
export function TvRow() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  useEffect(() => { const m = /[?&]tv=([A-Za-z0-9]{6})/.exec(location.hash); if (m) { setCode(m[1].toUpperCase()); setOpen(true); } }, []);
  return (
    <>
      <button className="row" onClick={() => setOpen(true)}><div className="grow">{t('BeHoop TV')}<div className="sub">{t('Regarde les vidéos de tes équipes sur ta télévision')}</div></div><span className="chev">›</span></button>
      {open && <TvSheet initial={code} onClose={() => { setOpen(false); if (/[?&]tv=/.test(location.hash)) history.replaceState(null, '', '#/profil'); }} />}
    </>
  );
}

function TvSheet({ initial, onClose }: { initial: string; onClose: () => void }) {
  const s = useSession();
  const list = useAsync(() => api<{ devices: Device[]; clubs: number[] }>('/tv/list', {}), []);
  const clubs = useAsync(async () => { const idx = await loadIndex(); return new Map(idx.clubs.map((c) => [c.id, c] as [number, Club])); }, []);
  const [code, setCode] = useState(initial);
  const [mode, setMode] = useState<'foyer' | 'club'>('foyer');
  const [clubId, setClubId] = useState(0);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const myClubs = list.data?.clubs ?? [];
  useEffect(() => { if (!clubId && myClubs.length) setClubId(myClubs[0]); }, [myClubs.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const clubName = (id: number | null) => (id && clubs.data?.get(id)?.name) || t('Club');
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const link = async () => {
    setBusy(true); setErr('');
    try {
      await api('/tv/link', { code: clean, mode, clubId: mode === 'club' ? clubId : undefined });
      haptic(); s.toast(t('TV connectée')); setCode(''); list.reload();
    } catch (e) { setErr(String((e as Error).message || t('Action impossible. Réessaie.'))); } finally { setBusy(false); }
  };
  const unlink = async (d: Device) => {
    if (!confirm(t('Déconnecter « {n} » ? Elle n’affichera plus rien de BeHoop.', { n: d.mode === 'club' ? clubName(d.clubId) : t('Ma TV') }))) return;
    try { await api('/tv/unlink', { id: d.id }); s.toast(t('TV déconnectée')); list.reload(); } catch { s.toast(t('Action impossible. Réessaie.')); }
  };
  const ago = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Sheet title={t('BeHoop TV')} onClose={onClose}>
      <ol className="kid-steps">
        <li>{t('Sur la télévision, ouvre behoop.be/tv dans le navigateur.')}</li>
        <li>{t('Tape ici le code affiché sur la TV (ou scanne son QR code).')}</li>
      </ol>
      <div className="form">
        <input className="field kid-input" value={code} maxLength={8} autoCapitalize="characters" autoComplete="off" inputMode="text" placeholder="ABC 123"
          onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label={t('Code de la TV')} />
        {myClubs.length > 0 && <div className="seg mt" role="tablist">
          <button role="tab" aria-selected={mode === 'foyer'} className={mode === 'foyer' ? 'on' : ''} onClick={() => setMode('foyer')}>{t('Ma TV')}</button>
          <button role="tab" aria-selected={mode === 'club'} className={mode === 'club' ? 'on' : ''} onClick={() => setMode('club')}>{t('Écran du club')}</button>
        </div>}
        {mode === 'club' && myClubs.length > 1 && <select className="field mt" value={clubId} onChange={(e) => setClubId(+e.target.value)} aria-label={t('Club')}>
          {myClubs.map((c) => <option key={c} value={c}>{clubName(c)}</option>)}</select>}
        <p className="group-foot" style={{ margin: '10px 0 0' }}>{mode === 'foyer'
          ? t('La TV voit ce que tu vois dans BeHoop, y compris les vidéos des équipes Jeunes dont tu es membre. Connecte-la seulement sur un écran que tu contrôles.')
          : t('Pour un écran visible de tous dans la salle : résultats, calendrier, classements et vidéos du club. Équipes Jeunes : seulement avec l’accord des parents confirmé pour la saison.')}</p>
        {err && <div className="err mt">{err}</div>}
        <button className="btn mt" disabled={busy || clean.length !== 6 || (mode === 'club' && !clubId)} onClick={link}><Ico n="check" />{t('Connecter la TV')}</button>
      </div>

      <div className="group-title mt">{t('Mes TV connectées')}</div>
      {!list.data ? <Skeleton h={56} n={1} /> : list.data.devices.length === 0 ? <p className="group-foot" style={{ marginTop: 0 }}>{t('Aucune TV connectée.')}</p> : (
        <div className="group">{list.data.devices.map((d) => (
          <div key={d.id} className="row"><div className="grow"><b>{d.mode === 'club' ? clubName(d.clubId) : t('Ma TV')}</b><div className="sub">{d.mode === 'club' ? t('Écran du club') : t('Connectée à ton compte')} · {t('Utilisée le {d}', { d: ago(d.lastUsed) })}</div></div>
            <button className="btn small ghost" style={{ color: 'var(--red)' }} onClick={() => unlink(d)}>{t('Déconnecter')}</button></div>))}</div>)}
      <p className="group-foot">{t('Sans navigateur sur la TV : partage l’écran de ton téléphone ou de ton ordinateur et ouvre behoop.be/tv. Une TV non utilisée pendant 90 jours est déconnectée automatiquement.')}</p>
    </Sheet>
  );
}
