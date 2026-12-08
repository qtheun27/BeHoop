// Assist : l'assistant IA de BeHoop (assistant club, assistant coach, entraîneur Hoop Camp pour les parents).
// Le serveur vérifie le rôle, limite le nombre de messages par jour et envoie la conversation à l'API Claude.
// Rien n'est enregistré côté serveur : l'historique reste sur l'appareil, seul le compteur du jour est gardé.
import type { Firestore } from './firestore';
import { spacesOf } from './club';
import { rulesFor, type Fed } from '../../shared/rules/belgium';

export type AssistMode = 'club' | 'coach' | 'camp';
import { ASSIST_OPEN } from '../../shared/assist';
export { ASSIST_DAILY } from '../../shared/assist';

export interface AssistMsg { role: 'user' | 'assistant'; content: string }

/** Nettoie la requête : mode, conversation (12 derniers messages, 2 000 caractères chacun), contexte (10 000 caractères) */
export function cleanAssist(body: any): { mode: AssistMode; teamId: string; pid: string; lang: 'fr' | 'nl' | 'en'; context: string; messages: AssistMsg[] } | null {
  const mode = body?.mode;
  if (mode !== 'club' && mode !== 'coach' && mode !== 'camp') return null;
  const raw: any[] = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
  const messages = raw.map((m) => ({ role: m?.role === 'assistant' ? 'assistant' : 'user', content: String(m?.content ?? '').slice(0, 2000).trim() }) as AssistMsg).filter((m) => m.content);
  // L'API demande une conversation qui commence et finit par un message de la personne
  while (messages.length && messages[0]!.role !== 'user') messages.shift();
  if (!messages.length || messages[messages.length - 1]!.role !== 'user') return null;
  const lang = body.lang === 'nl' || body.lang === 'en' ? body.lang : 'fr';
  return { mode, teamId: String(body.teamId ?? '').replace(/\W/g, '').slice(0, 40), pid: String(body.pid ?? '').replace(/[^\w-]/g, '').slice(0, 60),
    lang, context: String(body.context ?? '').slice(0, 10_000), messages };
}

/** La personne a-t-elle le rôle demandé ? club : admin d'un club ; coach : coach (ou admin du club) de l'équipe ; camp : parent de l'enfant */
export async function assistAllowed(fs: Firestore, uid: string, isAdmin: boolean, mode: AssistMode, teamId: string, pid: string): Promise<boolean> {
  if (isAdmin) return true;
  if (!ASSIST_OPEN) return false;
  const me = await fs.get<any>(`users/${uid}`);
  if (!me) return false;
  const sp = Object.values<any>(spacesOf(me));
  const adminOf = new Set([...sp.filter((s) => s.role === 'club_admin').map((s) => String(s.club_id)), ...(me.admin_club_ids ?? []).map(String)]);
  if (mode === 'club') return adminOf.size > 0;
  if (mode === 'coach') {
    if (!teamId) return false;
    if (sp.some((s) => s.role === 'coach' && (s.team_ids ?? []).map(String).includes(teamId)) || (me.coach_team_ids ?? []).map(String).includes(teamId)) return true;
    const tm = await fs.get<any>(`teams/${teamId}`);
    return !!tm?.club_id && adminOf.has(String(tm.club_id));
  }
  if (!pid) return false;
  const p = await fs.get<any>(`players/${pid}`);
  return !!p && (p.parent_uids ?? []).includes(uid);
}

const yn = (v: boolean | null) => (v === null ? 'non précisé' : v ? 'oui' : 'non');
/** Règles de jeu des catégories (textes officiels 2026-2027, voir shared/rules/belgium.ts) */
export function rulesText(): string {
  const cats: [string, number][] = [['U8', 8], ['U10', 10], ['U12', 12], ['U14', 14], ['U16 et plus', 16]];
  const lines: string[] = [];
  for (const fed of ['AWBB', 'VBL'] as Fed[])
    for (const [lbl, age] of cats) {
      const r = rulesFor(fed, age)!;
      lines.push(`${fed} ${lbl} : ${r.format}, anneau ${r.rim} m, ballon ${r.ball ?? 'non précisé'}, 3 points ${yn(r.threes)}, lancer franc ${r.ftPts === null ? 'pas de lancer franc' : `${r.ftPts} pt`}, 24 s ${yn(r.shotClock)}, écrans ${r.screens === 'all' ? 'tous' : r.screens === 'ball' ? 'seulement sur le porteur' : r.screens === 'none' ? 'interdits' : 'non précisé'}, zone ${yn(r.zone)}, prise à 2 ${r.traps === 'back' ? 'seulement en zone arrière' : yn(r.traps as boolean | null)}, fautes d'équipe ${yn(r.teamFouls)} (source ${r.src}, ${r.season})`);
    }
  return lines.join('\n');
}

const ROLE: Record<AssistMode, string> = {
  club: "Tu es « Assist », l'assistant club de BeHoop. Tu aides l'admin d'un club de basket belge : organisation, équipes, communication avec les parents et les coachs, bénévoles, utilisation de BeHoop.",
  coach: "Tu es « Assist », l'assistant coach de BeHoop. Tu aides un coach de basket belge : préparer les entraînements (exercices adaptés à l'âge), lire les stats de son équipe, préparer un match, gérer les temps de jeu, motiver les joueurs.",
  camp: "Tu es « Assist », l'entraîneur Hoop Camp de BeHoop. Tu parles à un PARENT d'un enfant qui joue au basket : tu l'aides à accompagner son enfant (exercices à la maison, motivation, Hoop Camp, règles de sa catégorie), avec bienveillance.",
};
const LANG = { fr: 'français', nl: 'néerlandais (Belgique)', en: 'anglais' };

export function assistSystem(mode: AssistMode, lang: 'fr' | 'nl' | 'en', context: string, today: string): string {
  return `${ROLE[mode]}
Réponds en ${LANG[lang]}, de façon courte et concrète (quelques phrases ou une petite liste), avec un ton chaleureux et sportif. Tutoie la personne.
Règles strictes :
- N'invente jamais un fait, un chiffre, une règle ou une donnée. Si l'information n'est pas dans le contexte ci-dessous ou dans les règles de jeu ci-dessous, dis-le simplement et propose où la trouver (fédération, coach, club).
- Le contexte ci-dessous contient les vraies données de l'appli (joueurs, stats, matchs, Hoop Camp) que la personne voit déjà : utilise-les et cite les prénoms et les chiffres. Ne dis jamais que tu n'as pas accès aux joueurs ou aux stats s'ils sont dans le contexte. Si un joueur cité par la personne n'y est pas, dis-le pour ce joueur seulement (il n'a peut-être pas encore de feuille de stats) et avance avec le reste.
- Quand la personne t'apprend quelque chose (joueur blessé, absent…), tiens-en compte dans ta réponse.
- Les joueurs sont des jeunes : reste positif, jamais de moquerie ni de jugement sur un enfant, pas de comparaison blessante. Priorité au plaisir, à la progression et à la sécurité.
- Pas de conseil médical : en cas de douleur ou de blessure, conseille d'arrêter et de voir un médecin.
- Ne demande jamais de données personnelles (nom de famille, adresse, téléphone, photo, santé).
- Tu ne peux rien modifier dans l'appli : explique où le faire dans BeHoop si besoin.
- Si on te demande autre chose que le basket, le club ou BeHoop, ramène gentiment la discussion au basket.
Date du jour : ${today}.

Règles de jeu des catégories en Belgique (textes officiels ; ailleurs, le code FIBA s'applique) :
${rulesText()}

Contexte fourni par l'appli (données que la personne peut voir) :
${context || '(aucun)'}`;
}
