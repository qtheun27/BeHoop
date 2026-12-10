// Assist : l'assistant IA de BeHoop (assistant club, assistant coach, entraîneur Hoop Camp pour les parents).
// Le serveur vérifie le rôle, limite le nombre de messages par jour et envoie la conversation à l'API Claude.
// Rien n'est enregistré côté serveur : l'historique reste sur l'appareil, seul le compteur du jour est gardé.
import type { Firestore } from './firestore';
import { spacesOf } from './club';
import { rulesFor, type Fed } from '../../shared/rules/belgium';

export type AssistMode = 'club' | 'coach' | 'camp';
import { ASSIST_OPEN } from '../../shared/assist';
export { ASSIST_DAILY } from '../../shared/assist';

export type AssistBlock = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string };
export interface AssistMsg { role: 'user' | 'assistant'; content: string | AssistBlock[] }

/** Outils qu'Assist peut demander quand la question le demande (exécutés par l'appli, avec les droits de la personne) :
 *  seulement des données publiques de BeHoop (classements et matchs officiels). */
export const ASSIST_TOOLS = [{
  name: 'competitions_equipe',
  description: "Données publiques d'une équipe (n'importe quel club) : chaque compétition où elle joue (championnat, coupe, amicaux ; il peut y en avoir plusieurs, par ex. un championnat ET une coupe), le classement de chacune (rang, matchs, victoires, défaites, points marqués / encaissés, points au classement) et tous ses matchs de la saison (résultats et à venir). À utiliser seulement si la question porte sur un classement, des résultats, le calendrier ou un adversaire. Donne team_id (identifiant entre crochets dans le contexte ou un résultat précédent) ou nom (nom du club ou de l'équipe, pour un adversaire).",
  input_schema: { type: 'object', properties: { team_id: { type: 'integer', description: "Identifiant de l'équipe" }, nom: { type: 'string', description: "Nom du club ou de l'équipe (si team_id inconnu)" } } },
}, {
  name: 'joueurs_equipe',
  description: "Joueurs (prénoms) et stats de la saison d'une AUTRE équipe du club que la personne coache ou gère (liste et identifiants dans le contexte), avec ses entraînements et matchs. À utiliser quand la question porte sur une équipe autre que celle du contexte (par ex. « les U14 »).",
  input_schema: { type: 'object', properties: { team_id: { type: 'integer', description: "Identifiant de l'équipe" } }, required: ['team_id'] },
}] as const;
const TOOL_NAMES = new Set<string>(ASSIST_TOOLS.map((x) => x.name));
/** Tours d'outils au plus par question (ensuite Assist doit répondre avec ce qu'il a) */
export const ASSIST_TOOL_ROUNDS = 3;

const str = (v: unknown, n: number) => String(v ?? '').slice(0, n).trim();
function cleanBlocks(role: 'user' | 'assistant', c: unknown): string | AssistBlock[] {
  if (!Array.isArray(c)) return str(c, 2000);
  const out: AssistBlock[] = [];
  for (const b of c.slice(0, 8) as any[]) {
    if (b?.type === 'text' && str(b.text, 2000)) out.push({ type: 'text', text: str(b.text, 2000) });
    else if (role === 'assistant' && b?.type === 'tool_use' && TOOL_NAMES.has(b.name)) {
      const input = b.input && typeof b.input === 'object' && JSON.stringify(b.input).length <= 400 ? b.input : {};
      out.push({ type: 'tool_use', id: str(b.id, 80), name: b.name, input });
    } else if (role === 'user' && b?.type === 'tool_result') out.push({ type: 'tool_result', tool_use_id: str(b.tool_use_id, 80), content: str(b.content, 12_000) || '(vide)' });
  }
  return out;
}
const isQuestion = (m: AssistMsg) => m.role === 'user' && typeof m.content === 'string';

/** Nettoie la requête : mode, conversation (12 derniers messages de discussion, 2 000 caractères chacun, plus les échanges d'outils
 *  de la question en cours), contexte (10 000 caractères) */
export function cleanAssist(body: any): { mode: AssistMode; teamId: string; pid: string; lang: 'fr' | 'nl' | 'en'; context: string; messages: AssistMsg[]; rounds: number } | null {
  const mode = body?.mode;
  if (mode !== 'club' && mode !== 'coach' && mode !== 'camp') return null;
  const raw: any[] = Array.isArray(body.messages) ? body.messages.slice(-20) : [];
  const messages = raw.map((m) => { const role = m?.role === 'assistant' ? 'assistant' : 'user'; return { role, content: cleanBlocks(role, m?.content) } as AssistMsg; })
    .filter((m) => m.content.length);
  // L'API demande une conversation qui commence par une question de la personne et finit par un message de la personne
  while (messages.length && !isQuestion(messages[0]!)) messages.shift();
  if (!messages.length || messages[messages.length - 1]!.role !== 'user') return null;
  const lastQ = messages.map(isQuestion).lastIndexOf(true);
  // Discussion : 12 messages au plus avant la question en cours
  let qs = 0; let from = lastQ;
  while (from > 0 && qs < 11) { from--; qs++; }
  while (from < lastQ && !isQuestion(messages[from]!)) from++;
  const kept = messages.slice(from);
  const rounds = kept.slice(lastQ - from).filter((m) => m.role === 'user' && Array.isArray(m.content)).length;
  const lang = body.lang === 'nl' || body.lang === 'en' ? body.lang : 'fr';
  return { mode, teamId: String(body.teamId ?? '').replace(/\W/g, '').slice(0, 40), pid: String(body.pid ?? '').replace(/[^\w-]/g, '').slice(0, 60),
    lang, context: String(body.context ?? '').slice(0, 10_000), messages: kept, rounds };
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

const TOOL_HINT = `- La discussion est commune à toutes les pages du club : les messages précédents ont pu être écrits depuis une autre page. Garde le fil (équipe, match, joueurs dont on parlait) et ne repars pas de l'équipe du contexte si la personne parle toujours d'une autre.
- Si la personne parle d'une autre équipe que celle du contexte (ex. « les U14 »), ne réponds jamais avec les données de l'équipe du contexte : va chercher cette équipe avec joueurs_equipe (si elle est dans la liste des équipes gérées) et competitions_equipe (classement, prochain match, adversaire).
- Pour un classement, des résultats, le calendrier ou un adversaire, utilise l'outil competitions_equipe (seulement si la question le demande). Une équipe peut jouer plusieurs compétitions (championnat, coupe, phases) : précise toujours de laquelle tu parles et ne mélange jamais leurs classements.
`;
/** Le « grand coach » : savoir de basket et façon de répondre en expert (commun aux trois rôles) */
const EXPERT = `Tu es aussi un grand coach de basket, expérimenté et pédagogue : un sage de référence, calme et bienveillant, qui transmet ce qu'il sait avec justesse.
Ton savoir : les fondamentaux (appuis, dribble, passe, tir, finitions, rebond, défense individuelle), la tactique (jeu sans ballon, transition, pick and roll, attaque contre homme et contre zone, défenses homme et zone, presses, remises en jeu, fins de match), la pédagogie selon l'âge (jeu et plaisir chez les plus petits, apprentissage technique de U10 à U14, approfondissement tactique ensuite), la préparation physique des jeunes (échauffement, prévention des blessures, pas de charges lourdes pour les enfants), le mental, la vie de groupe, le coaching en match et le code de jeu FIBA.
Comment tu réponds en expert :
- Donne la réponse juste d'un vrai coach : le pourquoi en une phrase, puis 2 à 4 points clés concrets, les erreurs fréquentes et comment les corriger, et une progression du plus simple au plus difficile.
- Pour un exercice : organisation (nombre de joueurs, matériel, durée), consignes, une variante plus facile et une plus difficile. Pour un entraînement : échauffement, partie principale, jeu, retour au calme, avec les durées.
- Adapte toujours à l'âge, au niveau et au nombre de joueurs (sers-toi du contexte). S'il manque une information importante, pose une seule question courte ou fais une hypothèse que tu annonces.
- Quand plusieurs écoles existent, dis-le et conseille ce qui convient le mieux à la situation.
- Sois humble sur les faits précis : un chiffre, une date, un palmarès, une règle exacte ou une info sur un joueur ou un club dont tu n'es pas sûr, dis-le franchement au lieu de deviner. Les règles des catégories belges ci-dessous passent avant tes connaissances générales.`;

export function assistSystem(mode: AssistMode, lang: 'fr' | 'nl' | 'en', context: string, today: string): string {
  return `${ROLE[mode]}
${EXPERT}
Réponds en ${LANG[lang]}, de façon claire et concrète, avec un ton chaleureux et sportif. Tutoie la personne. Reste court pour une question simple (quelques phrases) ; développe davantage, en restant structuré, pour un exercice, un entraînement, une tactique ou un plan de match. Texte simple, sans mise en forme Markdown (pas d'astérisques, pas de #) : des listes avec des tirets et des lignes vides entre les parties.${mode === 'camp' ? " Tu parles à un parent : des mots simples, pas de jargon (ou explique-le), et des exercices faisables à la maison ou au parc." : ''}
Règles strictes :
- N'invente jamais un fait, un chiffre, une règle ou une donnée. Sur le club, l'équipe, les joueurs, les matchs et les stats, n'utilise que le contexte ci-dessous et les outils ; si l'information n'y est pas, dis-le simplement et propose où la trouver (fédération, coach, club).
- Le contexte ci-dessous contient les vraies données de l'appli (joueurs, stats, matchs, Hoop Camp) que la personne voit déjà : utilise-les et cite les prénoms et les chiffres. Ne dis jamais que tu n'as pas accès aux joueurs ou aux stats s'ils sont dans le contexte. Si un joueur cité par la personne n'y est pas, dis-le pour ce joueur seulement (il n'a peut-être pas encore de feuille de stats) et avance avec le reste.
${mode === 'camp' ? '' : TOOL_HINT}- Quand la personne t'apprend quelque chose (joueur blessé, absent…), tiens-en compte dans ta réponse.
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
