import { useMemo, useState } from 'react';
import { Embed, parseEmbed } from '../ui/Embed';
import { useSession } from '../lib/session';
import * as D from '../lib/db';
import { teamIndex, teamLabel } from '../lib/data';
import { Screen, Sheet, Empty, useAsync } from '../ui/kit';
import { compressImage, ACCEPT } from '../lib/media';
import { uploadSmall, uploadThumb } from '../lib/upload';
import { libraryAdded } from '../lib/library';
import { USE_EMULATOR } from '../lib/config';
import { haptic } from '../lib/util';
import { useClubs, NoImageNotice } from './Explore';
import { t } from '../lib/i18n';
import { Ico } from '../ui/icons';
import { filmSupport } from '../lib/filmSupport';

export function Publish() {
  const s = useSession();
  // Filmer autonome : bouton seulement si l'appareil convient (caméra, enregistrement, puissance)
  const film = useAsync(() => (s.isAdmin ? filmSupport() : Promise.resolve({ ok: false })), [s.isAdmin]);
  const [open, setOpen] = useState(() => new URLSearchParams(location.hash.split('?')[1] ?? '').get('photo') === '1');
  if (!s.user) return <Screen title={t('Jouer')}><Empty ill="ball" title={t('Publie pour ton équipe')} text={t('Photos, messages et vidéos de match montées automatiquement.')} action={<button className="btn" onClick={() => s.requireAuth()}>{t('Se connecter')}</button>} /></Screen>;
  return (
    <Screen title={t('Jouer')}>
      <button className="card" style={{ width: '100%', textAlign: 'left', padding: 20 }} onClick={() => setOpen(true)}>
        <div className="ill-tile sm" aria-hidden><Ico n="pass" /></div><div style={{ fontWeight: 700, fontSize: 20, marginTop: 6 }}>{t('Passe')} · {t('Photo / message')}</div>
        <div className="muted">{t('Partage un moment ou une info avec une équipe ou un club.')}</div></button>
      <a className="card" style={{ display: 'block', padding: 20, color: 'inherit', background: '#0a0c12', position: 'relative', overflow: 'hidden' }} href="#/montage/new">
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(115deg,transparent 0 62%,#8a1e36 62% 70%,transparent 70% 72%,#3d8fdb 72% 75%,transparent 75%)', opacity: .8 }} />
        <div style={{ position: 'relative', color: '#fff' }}><div className="ill-tile sm on-dark" aria-hidden><Ico n="alleyoop" /></div><div style={{ fontFamily: 'Anton', fontSize: 30, textTransform: 'uppercase', marginTop: 6 }}>{t('Alley-oop')}</div><div style={{ fontWeight: 700 }}>{t('Montage de match')}</div>
          <div style={{ opacity: .75 }}>{t('Envoie tes vidéos et photos : BeHoop monte la vidéo avec les planches animées.')}</div></div></a>
      {s.isAdmin && film.data?.ok && <a className="card" style={{ display: 'block', padding: 20, color: 'inherit' }} href="#/filmer">
        <div className="ill-tile sm" aria-hidden><Ico n="shoot" /></div><div style={{ fontWeight: 700, fontSize: 20, marginTop: 6 }}>{t('Shoot')} · {t('Filmer autonome')}</div>
        <div className="muted">{t('Le téléphone filme tout le terrain sur un pied ; BeHoop suit le jeu tout seul (bêta).')}</div></a>}
      <a className="row-card inbox-link" href="#/vestiaire"><Ico n="locker" /><span className="grow"><b>{t('Vestiaire')}</b><small>{t('Tes vidéos, photos et créations')}</small></span><span className="chev">›</span></a>
      {open && <Composer onClose={() => setOpen(false)} />}
    </Screen>
  );
}

function Composer({ onClose }: { onClose: () => void }) {
  const s = useSession();
  const clubs = useClubs();
  const idx = useAsync(teamIndex, []);
  const [target, setTarget] = useState<{ kind: 'team' | 'club'; id: number } | null>(null);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const emb = link.trim() ? parseEmbed(link) : null;
  const [files, setFiles] = useState<File[]>([]);
  const [pledge, setPledge] = useState(false);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const options = useMemo(() => {
    const o: { kind: 'team' | 'club'; id: number; label: string; ag?: string }[] = [];
    s.followedTeams.forEach((t) => { const e = idx.data?.get(t); if (e) o.push({ kind: 'team', id: t, label: `${e.club.short} · ${teamLabel(e.team)}`, ag: e.team.ag }); });
    s.followedClubs.forEach((c) => { const cl = clubs.find((x) => x.id === c); if (cl) o.push({ kind: 'club', id: c, label: `${cl.name} (${t('club')})` }); });
    return o.sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  }, [s.followedTeams, s.followedClubs, idx.data, clubs]);
  const sel = options.find((o) => target && o.kind === target.kind && o.id === target.id);
  const youth = !!files.length && sel?.kind === 'team' && sel.ag !== 'seniors';
  const member = sel?.kind === 'team' && s.privateTeams.includes(sel.id);
  const blocked = youth && !member;
  const publish = async () => {
    if (!sel || !s.user || !s.profile) return;
    setErr(t('')); setBusy(t('Préparation…'));
    try {
      const id = D.newPostId();
      const photos: { key: string }[] = [];
      for (const [i, f] of files.entries()) {
        setBusy(t('Envoi de la photo {i}/{n}…', { i: i + 1, n: files.length }));
        const blob = await compressImage(f, 2048);
        let key: string;
        try { key = await uploadSmall('photo', blob, { postId: id, n: i, teamId: sel.kind === 'team' ? sel.id : null, clubId: sel.kind === 'club' ? sel.id : null }); }
        catch (e) { if (!USE_EMULATOR) throw e; key = await new Promise<string>(async (r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsDataURL(await compressImage(f, 480, .6)); }); }
        photos.push({ key });
        // Vignette pour la galerie : facultative (la galerie retombe sur la photo entière si elle manque)
        if (key.startsWith('photos/')) await uploadThumb(await compressImage(f, 480, .72), { postId: id, n: i, teamId: sel.kind === 'team' ? sel.id : null }).catch(() => {});
      }
      const e = sel.kind === 'team' ? idx.data!.get(sel.id)! : null;
      await D.createPost(id, {
        type: files.length ? 'photo' : 'message', authorUid: s.user.uid, authorName: s.profile.displayName,
        clubId: e ? e.club.id : sel.id, teamIds: e ? [sel.id] : [], targets: e ? [`t:${sel.id}`, `c:${e.club.id}`] : [`c:${sel.id}`],
        visibility: youth ? 'team' : 'public', teamIdPrivate: youth ? sel.id : null,
        payload: { text: text.trim(), photos, teamLabel: sel.label, ...(emb ? { embed: link.trim() } : {}) },
      });
      libraryAdded(s.user.uid, id);
      haptic(20); s.toast(t('Publié !')); onClose(); location.hash = '/fil';
    } catch { setErr(t('La publication a échoué. Vérifie ta connexion et réessaie.')); } finally { setBusy(t('')); }
  };
  return (
    <Sheet title={t('Nouvelle publication')} onClose={onClose} right={<button className="btn small" disabled={!sel || (!text.trim() && !files.length && !emb) || (!!link.trim() && !emb) || !!busy || blocked || (youth && !pledge) || (sel.kind === 'club' && files.length > 0)} onClick={publish}>{t('Publier')}</button>}>
      <label className="label" htmlFor="tg">{t('Pour')}</label>
      <select id="tg" className="field" value={target ? `${target.kind}:${target.id}` : ''} onChange={(e) => { const [k, v] = e.target.value.split(':'); setTarget(v ? { kind: k as 'team', id: +v } : null); }}>
        <option value="">{t('Choisir une équipe ou un club…')}</option>{options.map((o) => <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>{o.label}</option>)}</select>
      {!options.length && <p className="muted" style={{ fontSize: 14 }}>{t('Suis d\'abord une équipe ou un club depuis Explorer.')}</p>}
      <label className="label" htmlFor="tx">{t('Message')}</label>
      <textarea id="tx" className="field" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Quel match !')} />
      <div className="muted" style={{ fontSize: 12, textAlign: 'right' }}>{text.length}/500</div>
      <label className="label" htmlFor="lk">{t('Lien Instagram, TikTok ou YouTube (facultatif)')}</label>
      <input id="lk" className="field" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.instagram.com/reel/…" />
      {link.trim() && !emb && <div className="err">{t('Lien non reconnu : colle le lien complet d’un post Instagram, d’une vidéo TikTok ou YouTube.')}</div>}
      {emb && <div className="mt"><Embed e={emb} /></div>}
      <label className="btn secondary mt"><Ico n="image" />{t('Ajouter des photos')} ({files.length}/10)
        <input type="file" accept={ACCEPT.replace(/\.(mov|mp4|m4v),?|video\/\*,?/g, '')} multiple hidden onChange={(e) => setFiles([...files, ...Array.from(e.target.files ?? [])].slice(0, 10))} /></label>
      {files.length > 0 && <div className="grid3 mt">{files.map((f, i) => <button key={i} className="thumb" style={{ backgroundImage: `url(${URL.createObjectURL(f)})` }} onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={t('Retirer la photo')}><span className="badge"><Ico n="close" /></span></button>)}</div>}
      {sel?.kind === 'club' && files.length > 0 && <div className="err mt">{t('Les photos doivent être liées à une équipe (pas à un club entier).')}</div>}
      {youth && <>
        <div className="banner mt"><Ico n="lock" /><div style={{ fontSize: 14 }}>{t('Équipe Jeunes : ces photos ne seront visibles que par les membres de l\'Équipe.')}</div></div>
        {sel?.kind === 'team' && <NoImageNotice teamId={sel.id} />}
        {blocked ? <div className="err">{t('Tu dois être membre de l\'Équipe pour publier des photos de jeunes. Demande à la rejoindre depuis sa page.')}</div>
          : <label className="check"><input type="checkbox" checked={pledge} onChange={(e) => setPledge(e.target.checked)} />{t('Je publie pour les membres de l’équipe et je retirerai ce contenu si un parent le demande.')}</label>}
      </>}
      {busy && <p className="muted center">{busy}</p>}
      {err && <div className="err mt">{err}</div>}
    </Sheet>
  );
}
