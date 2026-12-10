// Assist : carte d'accès + discussion avec l'assistant IA (club, coach, Hoop Camp parent), et conseils tout faits pour les enfants.
// L'historique reste sur l'appareil (localStorage) ; le serveur vérifie le rôle et limite le nombre de messages par jour.
import { useEffect, useRef, useState } from 'react';
import { Sheet } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t, lang } from '../lib/i18n';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { ASSIST_OPEN } from '../../../shared/assist';
import type { Pose } from './Mascot';
import { Mascot3D, preload3D } from './Mascot3D';
import { runAssistTool } from './context';
import type { useClub } from '../club/ctx';
type ClubK = ReturnType<typeof useClub>;

export type AssistMode = 'club' | 'coach' | 'camp';
const POSE: Record<AssistMode, Pose> = { club: 'ballon', coach: 'tablette', camp: 'sifflet' };
interface Msg { role: 'user' | 'assistant'; content: string }
interface ToolUse { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
type Block = { type: 'text'; text: string } | ToolUse;

/** Visible pour tous les rôles concernés une fois ouvert ; avant, seulement pour le super admin */
export function useAssistOn() { const s = useSession(); return ASSIST_OPEN || s.isAdmin; }

const roleName = (m: AssistMode) => (m === 'club' ? t('Assistant club') : m === 'coach' ? t('Assistant coach') : t('Entraîneur Hoop Camp'));
const hello = (m: AssistMode) => (m === 'club' ? t('Salut ! Je suis Assist. Je t’aide à gérer ton club : équipes, communication, organisation.')
  : m === 'coach' ? t('Salut coach ! Je suis Assist. On prépare un entraînement, on regarde les stats ou le prochain match ?')
  : t('Salut ! Je suis Assist, l’entraîneur Hoop Camp. Je t’aide à accompagner ton enfant dans ses progrès.'));
const ideas = (m: AssistMode) => (m === 'club'
  ? [t('Rédige une annonce pour les parents'), t('Comment organiser les bénévoles du week-end ?'), t('Quels sont nos prochains matchs ?')]
  : m === 'coach'
    ? [t('Prépare un entraînement de 90 minutes'), t('Qui progresse le plus cette saison ?'), t('Quelles sont les règles de ma catégorie ?')]
    : [t('Quels exercices faire à la maison ?'), t('Comment le motiver sans le mettre sous pression ?'), t('Quelles sont les règles de sa catégorie ?')]);

export function AssistCard({ mode, teamId, pid, sub, context, club }: { mode: AssistMode; teamId?: string; pid?: string; sub?: string; context: () => Promise<string>; club?: ClubK }) {
  const on = useAssistOn();
  const [open, setOpen] = useState(false);
  if (!on) return null;
  return (
    <>
      <button className="assist-card" onPointerDown={preload3D} onClick={() => setOpen(true)}>
        <Mascot3D mode={mode} pose={POSE[mode]} mini paused={open} />
        <span className="grow"><b>Assist · {roleName(mode)}</b><small>{sub ?? t('Pose-moi une question, je t’aide.')}</small></span>
        <span className="chev">›</span>
      </button>
      {open && <AssistChat mode={mode} teamId={teamId} pid={pid} context={context} club={club} onClose={() => setOpen(false)} />}
    </>
  );
}

function AssistChat({ mode, teamId, pid, context, club, onClose }: { mode: AssistMode; teamId?: string; pid?: string; context: () => Promise<string>; club?: ClubK; onClose: () => void }) {
  const s = useSession();
  // Historique commun à toutes les pages du club (assistant club et coach), par compte ; Hoop Camp : un par enfant
  const key = mode === 'camp' ? `assist-camp-${pid}-${s.user?.uid ?? ''}` : `assist-staff-${club?.club?.id ?? 'x'}-${s.user?.uid ?? ''}`;
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? localStorage.getItem(`assist-${mode}-${teamId ?? pid ?? 'club'}`) ?? '[]'); } catch { return []; }
  });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ctx = useRef<Promise<string> | null>(null);
  const list = useRef<HTMLDivElement>(null);
  if (!ctx.current) ctx.current = context().catch((e) => { console.error('Assist : contexte', e); return ''; });
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify(msgs.slice(-30))); } catch { /* */ } list.current?.scrollTo({ top: 1e6, behavior: 'smooth' }); }, [msgs, busy, key]);

  const send = async (q: string) => {
    q = q.trim();
    if (!q || busy) return;
    const next = [...msgs, { role: 'user' as const, content: q }];
    setMsgs(next); setText(''); setErr(''); setBusy(true);
    try {
      // Assist peut demander des données publiques (classements, matchs) : l'appli les lit avec les droits de la personne et les renvoie
      let conv: unknown[] = next.slice(-12);
      const context = await ctx.current;
      for (let i = 0; ; i++) {
        const r = await api<{ text?: string; content?: Block[] }>('/assist/chat', { mode, teamId, pid, lang: lang(), context, messages: conv });
        if (r.text != null) { setMsgs([...next, { role: 'assistant', content: r.text }]); break; }
        const calls = (r.content ?? []).filter((b): b is ToolUse => b.type === 'tool_use');
        if (!calls.length || i >= 3) throw new Error('Pas de réponse');
        const results = await Promise.all(calls.map(async (b) => ({ type: 'tool_result', tool_use_id: b.id, content: await runAssistTool(b.name, b.input, teamId, club) })));
        conv = [...conv, { role: 'assistant', content: r.content }, { role: 'user', content: results }];
      }
    } catch (e) {
      const m = String((e as Error)?.message ?? '');
      setErr(/Limite/.test(m) ? t('Tu as atteint la limite de messages pour aujourd’hui. À demain !') : t('Assist ne répond pas pour l’instant. Réessaie dans un moment.'));
    } finally { setBusy(false); }
  };

  return (
    <Sheet title={`Assist · ${roleName(mode)}`} onClose={onClose}>
      <div className="assist-chat">
        <div className="assist-hero">
          <Mascot3D mode={mode} pose={POSE[mode]} talking={busy} />
          <div className="bubble"><span className="bubble-txt">{hello(mode)}</span></div>
        </div>
        <div className="assist-list" ref={list} onTouchStart={(e) => e.stopPropagation()} onTouchMove={(e) => e.stopPropagation()} onTouchEnd={(e) => e.stopPropagation()}>
          {msgs.map((m, i) => <div key={i} className={`bubble${m.role === 'user' ? ' me' : ''}`}><span className="bubble-txt">{m.content}</span></div>)}
          {busy && <div className="bubble"><span className="assist-dots"><span /><span /><span /></span></div>}
          {err && <p className="hint">{err}</p>}
        </div>
        {!msgs.length && <div className="chips wrap">{ideas(mode).map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}</div>}
        <div className="assist-send">
          <textarea className="field" rows={1} maxLength={2000} placeholder={t('Écris ta question…')} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(text); } }} />
          <button className="btn volt" disabled={busy || !text.trim()} onClick={() => send(text)} aria-label={t('Envoyer')}><Ico n="chevRight" /></button>
        </div>
        {s.isAdmin && <details className="hint" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && seen === null) void ctx.current!.then((x) => setSeen(x || '(vide)')); }}>
          <summary>{t('Ce qu’Assist sait (visible seulement par le super admin)')}</summary><pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{seen ?? '…'}</pre></details>}
        <div className="assist-foot">
          <span>{t('Assist est une IA : elle peut se tromper, vérifie les infos importantes. Ta question et les données utiles de l’appli sont envoyées à Anthropic pour répondre ; la discussion reste sur cet appareil.')}</span>
          {msgs.length > 0 && <button onClick={() => { setMsgs([]); setErr(''); }}>{t('Effacer')}</button>}
        </div>
      </div>
    </Sheet>
  );
}

/** Pour les enfants : pas de discussion, seulement un conseil tout fait (un par jour) */
const ASSIST_TIPS = [
  'Dribble 2 minutes de la main gauche, puis 2 minutes de la main droite. Regarde devant toi, pas le ballon !',
  'Avant de tirer, plie bien les genoux : la force vient des jambes.',
  'Un bon coéquipier encourage les autres, surtout après une erreur.',
  'Bois de l’eau avant, pendant et après le sport.',
  'Fais 10 lancers francs avec la même routine à chaque fois : la régularité, ça s’entraîne.',
  'En défense, reste bas sur tes jambes et garde les bras actifs.',
  'Après l’effort, prends le temps de t’étirer doucement.',
  'Rate, recommence, réussis : c’est comme ça que tous les champions ont appris.',
];
export function AssistTip() {
  const on = useAssistOn();
  if (!on) return null;
  const tip = ASSIST_TIPS[Math.floor(Date.now() / 86_400_000) % ASSIST_TIPS.length]!;
  return (
    <div className="assist-card assist-tip">
      <Mascot3D mode="camp" pose="sifflet" mini />
      <span className="grow"><b>{t('Le conseil d’Assist')}</b><small>{t(tip)}</small></span>
    </div>
  );
}
