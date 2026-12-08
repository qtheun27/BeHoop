// Fiche joueur › Constats : le coach partage les constats qu'il choisit aux PARENTS du joueur (discussion privée entre adultes,
// jamais avec l'enfant), ou prépare un Hoop Camp sur mesure (programme envoyé au joueur, relu par le coach avant l'envoi).
import { useMemo, useState } from 'react';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { Sheet } from '../ui/kit';
import * as A from './api';
import * as T from './talk';
import { short } from './myClubs';
import { SendSheet } from './Team';
import { campPlan, type Insight } from './insights';
import { exList, insightVars } from './InsightList';

const MARK = { fort: '✅', attention: '🎯', info: 'ℹ️' } as const;
export function insightText(x: Insight) {
  return t(x.note, insightVars(x));
}

/** Boutons sous les constats d'un joueur (staff qui peut modifier l'équipe) */
export function InsightActions({ pl, items, teamId, shared }: { pl: A.Player; items: Insight[]; teamId: string; /** thèmes de toute l'équipe */ shared?: Set<string> }) {
  const [open, setOpen] = useState<'share' | 'camp' | null>(null);
  const plan = useMemo(() => campPlan(items, shared), [items, shared]);
  if (!items.length) return null;
  return (
    <>
      <div className="hstack wrap" style={{ gap: 8, marginTop: -4, marginBottom: 12 }}>
        <button className="btn small" onClick={() => setOpen('share')}>{t('Partager aux parents')}</button>
        <button className="btn small ghost" onClick={() => setOpen('camp')}>{t('Hoop Camp sur mesure')}</button>
      </div>
      {open === 'share' && <ShareSheet pl={pl} items={items} shared={shared} onClose={() => setOpen(null)} />}
      {open === 'camp' && <SendSheet teamId={teamId} players={[pl]} onClose={() => setOpen(null)} onSent={() => setOpen(null)}
        init={{ who: [pl.id], goals: plan.goals, focus: plan.focus, title: t('Sur mesure pour {p}', { p: pl.prenom }) }} />}
    </>
  );
}

function ShareSheet({ pl, items, shared, onClose }: { pl: A.Player; items: Insight[]; shared?: Set<string>; onClose: () => void }) {
  const s = useSession();
  const me = s.user?.uid ?? '', name = short(s.profile?.displayName) || '—';
  const [on, setOn] = useState<boolean[]>(() => items.map(() => true));
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const draft = useMemo(() => {
    // Pour les parents : les constats choisis et, à la fin, les exercices Hoop Camp des points à travailler (pas les consignes de match)
    const sel = items.filter((_, i) => on[i]), ex = exList(campPlan(sel, shared).focus);
    const l = sel.map((x) => `${MARK[x.level]} ${insightText(x)}`);
    if (ex) l.push('', t('À travailler à la maison avec le Hoop Camp : {e}', { e: ex }));
    return `${t('Bonjour,')}\n\n${t('Voici quelques constats sur {p}, tirés des feuilles de stats de l’équipe :', { p: pl.prenom })}\n${l.join('\n')}\n\n${name}`;
  }, [items, on, pl.prenom, name, shared]);
  const text = edited ?? draft;
  const parents = pl.parent_uids.filter((u) => u && u !== me);
  const send = async () => {
    setBusy(true);
    try {
      // Discussion déjà ouverte avec exactement ces parents, sinon une nouvelle (vérifiée par le serveur)
      const want = [...new Set([me, ...parents])].sort().join();
      const discs = await new Promise<T.Disc[]>((ok) => { const off = T.watchDiscs(me, (l) => { ok(l); setTimeout(() => off(), 0); }); });
      const same = discs.find((d) => String(d.club_id) === pl.club_id && [...d.members].sort().join() === want);
      const id = same?.id ?? (await T.newDisc(pl.club_id, { uids: parents, ...(parents.length > 1 ? { title: t('Parents de {p}', { p: pl.prenom }) } : {}) }));
      await T.sendMsg(id, me, name, text);
      s.toast(t('Envoyé aux parents'));
      onClose();
      location.hash = `#/espace/messages/${id}`;
    } catch { s.toast(t('Envoi impossible.')); } finally { setBusy(false); }
  };
  return (
    <Sheet title={t('Partager aux parents')} onClose={onClose}>
      <div className="form">
        {!parents.length ? <p className="hint">{pl.parent_uids.includes(me) ? t('Tu es le seul parent relié à la fiche de {p} : le message te serait envoyé à toi-même. Relie l’autre parent pour pouvoir partager.', { p: pl.prenom }) : t('Aucun parent n’est relié à la fiche de {p} : invite d’abord un parent.', { p: pl.prenom })}</p> : <>
          <p className="hint" style={{ marginTop: 0 }}>{t('Message privé aux parents de {p} (jamais au joueur). Choisis les constats à partager, puis relis le message.', { p: pl.prenom })}</p>
          <div className="group">{items.map((x, i) => <label key={i} className="row toggle-line">
            <input type="checkbox" checked={on[i]} onChange={() => { setOn(on.map((v, j) => (j === i ? !v : v))); setEdited(null); }} />
            <span className="grow">{MARK[x.level]} {insightText(x)}</span></label>)}</div>
          <label className="lbl">{t('Message')}<textarea className="field" rows={9} maxLength={2000} value={text} onChange={(e) => setEdited(e.target.value)} /></label>
          <button className="btn volt" disabled={busy || !on.some(Boolean)} onClick={send}>{t('Envoyer aux parents')}</button>
        </>}
      </div>
    </Sheet>
  );
}
