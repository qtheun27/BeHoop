// Affiches animées du Studio : données (occasion, équipes, dates, textes) et règles. Le dessin est dans posterDraw.ts
// (même code dans l'aperçu et dans la vidéo finale). Sans accès au navigateur : lu aussi par le serveur.

/** Styles : at = instant du 1er impact (s), pour caler le bruitage ; two : fait d'abord pour deux équipes */
export const POSTER_STYLES = [
  { id: 'encre', label: 'Encre', at: 1.0 }, { id: 'duel', label: 'Duel', at: 0.3 }, { id: 'papier', label: 'Papier', at: 0.1 },
  { id: 'arene', label: 'Aréna', at: 0.6 }, { id: 'parquet', label: 'Parquet', at: 0.6 }, { id: 'neon', label: 'Néon', at: 0.3 },
  { id: 'ardoise', label: 'Tableau du coach', at: 0.4 }, { id: 'college', label: 'College', at: 0.5 }, { id: 'retro', label: 'Rétro', at: 0.4 },
  { id: 'led', label: 'Marquoir', at: 0.2 }, { id: 'comics', label: 'Comics', at: 0.3 }, { id: 'or', label: 'Or', at: 0.8 },
  { id: 'fete', label: 'Fête', at: 0.4 }, { id: 'epure', label: 'Épuré', at: 0.3 },
] as const;
export type PosterStyle = (typeof POSTER_STYLES)[number]['id'];

/** Effets d'apparition (à partir de l'instant a) et mouvement qui continue ensuite */
export const TEXT_FX = [
  { id: 'slam', label: 'Impact' }, { id: 'rise', label: 'Lettres qui montent' }, { id: 'drop', label: 'Lettres qui tombent' }, { id: 'type', label: 'Machine à écrire' },
  { id: 'words', label: 'Mot par mot' }, { id: 'cross', label: 'Lignes croisées' }, { id: 'left', label: 'Glisse vers la droite' }, { id: 'right', label: 'Glisse vers la gauche' },
  { id: 'up', label: 'Monte' }, { id: 'pop', label: 'Rebond' }, { id: 'wave', label: 'Vague de lettres' }, { id: 'spin', label: 'Lettres qui tournent' }, { id: 'wipe', label: 'Coup de pinceau' },
  { id: 'split', label: 'Ouverture' }, { id: 'focus', label: 'Mise au point' }, { id: 'zoom', label: 'Zoom cinéma' }, { id: 'glitch', label: 'Glitch' }, { id: 'flick', label: 'Néon qui s’allume' },
  { id: 'stamp', label: 'Tampon' }, { id: 'shake', label: 'Tremblement' }, { id: 'roll', label: 'Texte qui défile' }, { id: 'fade', label: 'Fondu' },
] as const;
export type TextFx = (typeof TEXT_FX)[number]['id'];

/** Animation plus rapide sur une affiche courte : tout est en place vers 60 % de la durée */
export const posterSpeed = (d: number) => Math.max(1, 3 / Math.max(0.8, d * 0.62));
/** Instant du premier impact dans une affiche de d secondes (bruitage calé dessus) */
export const posterHit = (s: PosterStyle, d: number) => POSTER_STYLES.find((x) => x.id === s)!.at / posterSpeed(d);

/** Occasions : champs utiles, idées de titres (en français, traduites par l'appli) et style proposé */
export type PosterField = 'cat' | 'over' | 'title' | 'sub' | 'dates' | 'hr' | 'pl' | 'rows' | 'note';
export const POSTER_KINDS = [
  { id: 'match', label: 'Match', icon: 'ball', style: 'encre', teams: 2, fields: ['cat', 'over', 'title', 'dates', 'hr', 'pl', 'note'], ideas: ['Jour de match', 'Demi-finale', 'Finale', 'Quart de finale', 'Derby', 'Match au sommet', 'Tous au match'] },
  { id: 'result', label: 'Score final', icon: 'trophy', style: 'led', teams: 2, fields: ['cat', 'over', 'title', 'dates', 'note'], ideas: ['Score final', 'Victoire', 'Qualifiés', 'En finale', 'On ne lâche rien'] },
  { id: 'week', label: 'Programme', icon: 'calendar', style: 'papier', teams: 1, fields: ['over', 'title', 'dates', 'rows', 'pl', 'note'], ideas: ['Week-end à domicile', 'Programme du week-end', 'Tous à la salle'] },
  { id: 'tournoi', label: 'Tournoi', icon: 'trophy', style: 'comics', teams: 1, fields: ['cat', 'over', 'title', 'sub', 'dates', 'hr', 'pl', 'rows', 'note'], ideas: ['Tournoi de Pâques', 'Tournoi 3x3', 'Tournoi des jeunes', 'Tournoi de fin de saison', 'Tournoi de Noël'] },
  { id: 'fete', label: 'Fête du club', icon: 'sparkles', style: 'fete', teams: 1, fields: ['over', 'title', 'sub', 'dates', 'hr', 'pl', 'rows', 'note'], ideas: ['Souper du club', 'Fête du club', 'Barbecue', 'Souper spaghetti', 'Anniversaire du club', 'Soirée quiz', 'Fête de fin de saison'] },
  { id: 'stage', label: 'Stage', icon: 'youth', style: 'ardoise', teams: 1, fields: ['cat', 'over', 'title', 'sub', 'dates', 'hr', 'pl', 'note'], ideas: ['Stage de Pâques', 'Stage d’été', 'Stage de Toussaint', 'Stage de Carnaval', 'Stage de Noël'] },
  { id: 'recrue', label: 'Recrutement', icon: 'users', style: 'epure', teams: 1, fields: ['cat', 'over', 'title', 'sub', 'dates', 'hr', 'pl', 'note'], ideas: ['Rejoins-nous', 'Viens essayer', 'On recrute', 'Portes ouvertes', 'Cherche coach'] },
  { id: 'champion', label: 'Champions', icon: 'star', style: 'or', teams: 1, fields: ['cat', 'over', 'title', 'sub', 'dates', 'note'], ideas: ['Champions', 'Vainqueurs de la coupe', 'Montée', 'Finalistes', 'Quelle saison'] },
  { id: 'merci', label: 'Merci', icon: 'comment', style: 'retro', teams: 1, fields: ['over', 'title', 'sub', 'note'], ideas: ['Merci', 'Merci aux bénévoles', 'Merci aux supporters', 'Merci coach', 'Merci à nos sponsors'] },
  { id: 'libre', label: 'Titre libre', icon: 'text', style: 'arene', teams: 1, fields: ['cat', 'over', 'title', 'sub', 'note'], ideas: ['Notre saison', 'Best of', 'La remontada', 'Le film du match'] },
] as const satisfies readonly { id: string; label: string; icon: string; style: PosterStyle; teams: 1 | 2; fields: readonly PosterField[]; ideas: readonly string[] }[];
export type PosterKind = (typeof POSTER_KINDS)[number]['id'];

/** Match unique (absent), match aller ou retour d'une double confrontation, ou les deux matchs sur la même affiche */
export type PosterLeg = 'aller' | 'retour' | 'deux';
/** Équipe ou club : nom, logo BeHoop (/logos/…), couleur */
export interface PosterTeam { n: string; l?: string }
/** Match retour (affiche des deux matchs) : date (AAAA-MM-JJ), heure, lieu */
export interface PosterGame { dt?: string; hr?: string; pl?: string }
/** Textes dont la taille se règle : 0 = taille du style, de -2 (plus petit) à 4 (plus grand) */
export const POSTER_SIZES = ['title', 'note', 'sub', 'cat', 'over', 'info', 'mark'] as const;
export type PosterSize = (typeof POSTER_SIZES)[number];
export const SIZE_MIN = -2, SIZE_MAX = 4;
export const sizeOf = (p: { z?: Partial<Record<PosterSize, number>> }, k: PosterSize) => 1.26 ** (p.z?.[k] ?? 0);
export interface PosterData {
  s: PosterStyle; o: PosterKind; /** langue des mots posés par BeHoop (dates, aller/retour) */ lg?: 'fr' | 'nl' | 'en';
  h?: PosterTeam; a?: PosterTeam; /** couleurs de l'affiche */ c1: string; c2: string;
  cat?: string; over?: string; title?: string; sub?: string; note?: string;
  dt?: string; dt2?: string; hr?: string; pl?: string; /** score final, ou score de l'aller s'il est joué (leg « retour » ou « deux »), dans l'ordre des équipes affichées */ sc?: [number, number];
  leg?: PosterLeg; /** leg « deux » : le match retour */ g2?: PosterGame;
  rows?: { a: string; b: string }[];
  /** tailles choisies */ z?: Partial<Record<PosterSize, number>>;
  /** QR code « ajouter au calendrier » dessiné sur l'affiche */ qr?: boolean; /** match choisi dans BeHoop : identifiants des deux équipes */ ti?: [number, number];
}
export const POSTER_ROWS = 6;
export const LOGO_PATH = /^\/logos\/([\w-]+\/)?[\w-]+\.(webp|png|svg)$/;

const str = (x: unknown, n: number) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const hex = (x: unknown, d: string) => (typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) ? x.toLowerCase() : d);
const date = (x: unknown) => (typeof x === 'string' && /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x) ? x : undefined);
const hour = (x: unknown) => (typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : undefined);
const score = (x: unknown): [number, number] | undefined => (Array.isArray(x) && x.length === 2 && x.every((n) => Number.isInteger(n) && n >= 0 && n <= 250) ? [x[0], x[1]] : undefined);
const team = (x: any): PosterTeam | undefined => { const n = str(x?.n, 40); return n ? { n, ...(typeof x.l === 'string' && LOGO_PATH.test(x.l) ? { l: x.l } : {}) } : undefined; };
/** Sans les champs vides (Firestore refuse « undefined ») */
const tidy = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

/** Affiche reçue de l'appli : textes raccourcis, valeurs inconnues retirées ; null si l'affiche n'a rien à montrer */
export function cleanPoster(x: any): PosterData | null {
  const k = POSTER_KINDS.find((y) => y.id === x?.o); if (!k) return null;
  const g2 = x.g2 && typeof x.g2 === 'object' ? tidy({ dt: date(x.g2.dt), hr: hour(x.g2.hr), pl: str(x.g2.pl, 60) }) : undefined;
  const rows = (Array.isArray(x.rows) ? x.rows : []).slice(0, POSTER_ROWS).map((r: any) => ({ a: str(r?.a, 14), b: str(r?.b, 48) })).filter((r: { a: string; b: string }) => r.a || r.b);
  const two = k.teams === 2, leg = k.id === 'match' && ['aller', 'retour', 'deux'].includes(x.leg) ? (x.leg as PosterLeg) : undefined;
  const z = tidy(Object.fromEntries(POSTER_SIZES.map((q) => [q, Number.isInteger(x.z?.[q]) && x.z[q] !== 0 ? Math.min(SIZE_MAX, Math.max(SIZE_MIN, x.z[q])) : undefined])));
  const p: PosterData = tidy({
    s: POSTER_STYLES.find((y) => y.id === x.s)?.id ?? k.style, o: k.id, lg: x.lg === 'nl' || x.lg === 'en' ? x.lg : 'fr', h: team(x.h), a: two ? team(x.a) : undefined, c1: hex(x.c1, '#f26a1b'), c2: hex(x.c2, '#16264a'),
    cat: str(x.cat, 16), over: str(x.over, 48), title: str(x.title, 100), sub: str(x.sub, 60), note: str(x.note, 100), dt: date(x.dt), dt2: date(x.dt2), hr: hour(x.hr), pl: str(x.pl, 60),
    sc: k.id === 'result' ? score(x.sc) ?? [0, 0] : leg && leg !== 'aller' ? score(x.sc) : undefined, leg, g2: leg === 'deux' && g2 && Object.keys(g2).length ? g2 : undefined, rows: rows.length ? rows : undefined, z: Object.keys(z).length ? z : undefined,
    qr: x.qr === true || undefined, ti: k.id === 'match' && Array.isArray(x.ti) && x.ti.length === 2 && x.ti.every((n: unknown) => Number.isInteger(n) && (n as number) > 0) ? [x.ti[0], x.ti[1]] : undefined });
  return p.title || p.h || p.over || p.cat ? p : null;
}

// ---- Mots et dates posés sur l'affiche, dans sa langue
const W = {
  fr: { d: ['DIM.', 'LUN.', 'MAR.', 'MER.', 'JEU.', 'VEN.', 'SAM.'], m: ['JANVIER', 'FÉVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOÛT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DÉCEMBRE'], aller: 'ALLER', retour: 'RETOUR', ma: 'MATCH ALLER', mr: 'MATCH RETOUR', to: 'AU', et: 'ET' },
  nl: { d: ['ZO', 'MA', 'DI', 'WO', 'DO', 'VR', 'ZA'], m: ['JANUARI', 'FEBRUARI', 'MAART', 'APRIL', 'MEI', 'JUNI', 'JULI', 'AUGUSTUS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DECEMBER'], aller: 'HEEN', retour: 'TERUG', ma: 'HEENWEDSTRIJD', mr: 'TERUGWEDSTRIJD', to: 'TOT', et: 'EN' },
  en: { d: ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'], m: ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'], aller: '1ST LEG', retour: '2ND LEG', ma: 'FIRST LEG', mr: 'SECOND LEG', to: 'TO', et: '&' },
};
const at = (x: string) => new Date(`${x}T12:00:00Z`);
/** « DIM. 3 JANVIER 2027 », « 3 AU 5 AVRIL 2027 », « 30 MARS AU 2 AVRIL 2027 » */
export function posterDate(a: string | undefined, b?: string, lg: 'fr' | 'nl' | 'en' = 'fr', short = false): string {
  if (!a) return ''; const w = W[lg], x = at(a), m = (d: Date) => w.m[d.getUTCMonth()], y = short ? '' : ` ${x.getUTCFullYear()}`;
  if (!b || b <= a) return `${w.d[x.getUTCDay()]} ${x.getUTCDate()} ${m(x)}${y}`;
  const z = at(b), to = z.getTime() - x.getTime() === 864e5 ? w.et : w.to, zy = short ? '' : ` ${z.getUTCFullYear()}`;
  return a.slice(0, 7) === b.slice(0, 7) ? `${x.getUTCDate()} ${to} ${z.getUTCDate()} ${m(z)}${zy}` : `${x.getUTCDate()} ${m(x)}${a.slice(0, 4) === b.slice(0, 4) ? '' : y} ${to} ${z.getUTCDate()} ${m(z)}${zy}`;
}
/** Ligne d'infos : k étiquette, a texte, b fort (heure ou score), p seconde ligne (lieu) */
export interface PosterRow { k?: string; a: string; b?: string; p?: string }
/** Ce qui figure sur l'affiche, selon l'occasion et le nombre de matchs */
export function posterContent(p: PosterData) {
  const lg = p.lg ?? 'fr', w = W[lg], duel = !!p.a && !!p.h && (p.o === 'match' || p.o === 'result'), kind = POSTER_KINDS.find((k) => k.id === p.o)!, has = (f: PosterField) => (kind.fields as readonly string[]).includes(f);
  const rows: PosterRow[] = []; let sub = has('sub') ? p.sub ?? '' : '', pl = has('pl') ? p.pl ?? '' : '';
  const sc = (x?: [number, number]) => (x ? `${x[0]} – ${x[1]}` : undefined);
  if (p.leg === 'deux') {
    rows.push({ k: w.aller, a: posterDate(p.dt, undefined, lg, true), b: sc(p.sc) ?? p.hr, p: p.pl }, { k: w.retour, a: posterDate(p.g2?.dt, undefined, lg, true), b: p.g2?.hr, p: p.g2?.pl });
    // Match pas encore fixé : sa ligne n'apparaît que lorsqu'elle a quelque chose à dire
    for (let i = rows.length - 1; i >= 0; i--) if (!rows[i].a && !rows[i].b && !rows[i].p) rows.splice(i, 1);
    pl = '';
  } else if (has('dates') || p.dt) {
    if (p.leg) sub = p.leg === 'aller' ? w.ma : w.mr;
    const d = has('dates') ? posterDate(p.dt, p.dt2, lg) : '', h = has('hr') ? p.hr : undefined; if (d || h) rows.push({ a: d, b: h });
    if (p.leg === 'retour' && p.sc) rows.push({ k: w.aller, a: `${p.h?.n ?? ''} ${p.sc[0]} – ${p.sc[1]} ${p.a?.n ?? ''}`.trim() });
  }
  const list: PosterRow[] = has('rows') ? (p.rows ?? []).map((r) => ({ k: r.a, a: r.b })) : [];
  return { duel, tag: has('cat') ? p.cat ?? '' : '', over: p.over ?? '', title: p.title ?? '', sub, rows, list, pl, note: p.note ?? '', score: p.o === 'result' ? p.sc ?? [0, 0] as [number, number] : null };
}

// ---- Couleurs
const ch = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mixHex = (a: string, b: string, k: number) => { const x = ch(a), y = ch(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`; };
export const lumHex = (h: string) => { const [r, g, b] = ch(h).map((v) => v / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const chroma = (h: string) => { const c = ch(h); return Math.max(...c) - Math.min(...c); };
/** Couleur d'un club pour une affiche : la plus vive des deux, jamais trop claire pour porter un texte blanc */
export const posterColor = (c?: { c1: string; c2: string } | null) => {
  const l = [c?.c1, c?.c2].filter((x): x is string => !!x && /^#[0-9a-f]{6}$/i.test(x)).sort((a, b) => chroma(b) - chroma(a)); let x = (l[0] ?? '#f26a1b').toLowerCase();
  for (let i = 0; i < 6 && lumHex(x) > 0.55; i++) x = mixHex(x, '#000000', 0.15); return x;
};
