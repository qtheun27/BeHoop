// Dates annoncées par les affiches d'un montage : bouton « Ajouter au calendrier » (appli et page publique /q/{id}) et fichier .ics.
import { brusselsMs } from './brussels';
import { POSTER_KINDS, type PosterData } from './poster';
import { blockLen, timeline, type Block } from './studio';

/** n : nom ; d, d2 : premier et dernier jour ; h : heure de début ; p : lieu ; x : compétition */
export interface CalEvent { n: string; d: string; d2?: string; h?: string; p?: string; x?: string }
/** Affiche dans la vidéo : visible de at à to (s ; absents = instant inconnu), ses dates et ses équipes (calendrier complet de l'équipe) */
export interface PosterDates { at?: number; to?: number; ev: CalEvent[]; t?: { id: number; n: string }[] }

/** Adresse du QR code : la plus courte possible, pour un dessin simple à scanner */
export const QR_BASE = 'https://media.behoop.be/q/';
/** Occasions qui annoncent une date à venir (« Programme » : lignes de texte libre, pas de dates sûres) */
export const DATED = new Set<string>(['match', 'tournoi', 'fete', 'stage', 'recrue']);
const ev = (o: CalEvent): CalEvent => Object.fromEntries(Object.entries(o).filter(([, v]) => v)) as unknown as CalEvent;

/** Une ou deux dates par affiche ; rien n'est deviné : sans date, pas d'événement ; sans heure, toute la journée */
export function posterEvents(p: PosterData): CalEvent[] {
  const k = POSTER_KINDS.find((y) => y.id === p.o); if (!k || !DATED.has(p.o)) return [];
  if (p.o === 'match') {
    const vs = p.h && p.a ? `${p.h.n} – ${p.a.n}` : p.h?.n ?? p.a?.n ?? p.title ?? '', w = p.lg === 'nl' ? ['heen', 'terug'] : p.lg === 'en' ? ['1st leg', '2nd leg'] : ['aller', 'retour'];
    const name = (leg?: string) => { const l = [p.cat, leg].filter(Boolean).join(', '); return `${vs}${l ? ` (${l})` : ''}`; };
    const l = p.leg === 'deux' ? [{ n: name(w[0]), d: p.dt, h: p.hr, p: p.pl }, { n: name(w[1]), d: p.g2?.dt, h: p.g2?.hr, p: p.g2?.pl }] : [{ n: name(p.leg === 'aller' ? w[0] : p.leg === 'retour' ? w[1] : undefined), d: p.dt, h: p.hr, p: p.pl }];
    return vs ? l.filter((x) => x.d).map((x) => ev({ ...x, d: x.d!, x: p.over })) : [];
  }
  const n = [p.title, p.h?.n].filter(Boolean).join(' · ');
  return n && p.dt ? [ev({ n, d: p.dt, d2: p.dt2 && p.dt2 > p.dt ? p.dt2 : undefined, h: p.hr, p: p.pl, x: p.sub })] : [];
}

/** Dates de tout le montage ; momentLen absent : instants donnés seulement si rien n'en dépend */
export function posterDates(items: Block[], momentLen?: (id: string) => number, endCard = true): PosterDates[] {
  const l = items.filter((b) => b.k !== 'note'), sure = !!momentLen || !l.some((b) => b.k === 'moment'), ml = momentLen ?? (() => 1), { starts } = timeline(l, ml, endCard);
  return l.flatMap((b, i) => { if (b.k !== 'poster') return []; const e = posterEvents(b.p); if (!e.length) return [];
    const t = b.p.o === 'match' && b.p.ti ? [b.p.h, b.p.a].flatMap((x, j) => (x ? [{ id: b.p.ti![j], n: x.n }] : [])) : [];
    return [{ ...(sure ? { at: starts[i], to: Math.round((starts[i] + blockLen(b, ml)) * 100) / 100 } : {}), ev: e, ...(t.length ? { t } : {}) }]; });
}
/** Dates de la vidéo en ligne : notées à sa création ; vidéo d'avant cette fonction : lues dans le montage, sauf s'il a changé depuis */
export function videoDates(b: { kind?: string; dates?: PosterDates[]; dirty?: boolean; r2Key?: string; studio?: { items?: unknown[]; endCard?: boolean } | null }): PosterDates[] {
  if (Array.isArray(b.dates) && b.r2Key) return b.dates;
  return b.kind !== 'studio' || (b.dirty && b.r2Key) || !Array.isArray(b.studio?.items) ? [] : posterDates(b.studio!.items as Block[], undefined, b.studio!.endCard !== false);
}
/** Toutes les dates, sans doublon (même match sur deux affiches) */
export const allEvents = (l: PosterDates[]) => [...new Map(l.flatMap((x) => x.ev).map((e) => [`${e.n}|${e.d}|${e.h ?? ''}`, e])).values()].sort((a, b) => `${a.d}${a.h ?? ''}`.localeCompare(`${b.d}${b.h ?? ''}`));
/** Jour de Belgique (AAAA-MM-JJ) */
export const brusselsDay = (now = Date.now()) => new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Brussels' }).format(new Date(now));
export const upcoming = (l: CalEvent[], now = Date.now()) => l.filter((e) => (e.d2 ?? e.d) >= brusselsDay(now));

const utc = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, '');
const next = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
/** Début et fin : heure connue = 2 h réservées (comme les calendriers d'équipe) ; sinon, ou sur plusieurs jours, des journées entières */
const span = (e: CalEvent): [string, string, boolean] => { if (e.h && !e.d2) { const s = brusselsMs(e.d, e.h); return [utc(s), utc(s + 2 * 3600e3), true]; } return [e.d.replace(/-/g, ''), next(e.d2 ?? e.d).replace(/-/g, ''), false]; };
const about = (e: CalEvent) => [e.d2 && e.h ? e.h : '', e.x].filter(Boolean).join(' · ');

const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
/** Lignes de 75 octets au plus (norme iCalendar), sans couper une lettre accentuée */
const fold = (l: string) => { const e = new TextEncoder(); let o = '', n = 0; for (const c of l) { const k = e.encode(c).length; if (n + k > 74) { o += '\r\n '; n = 1; } o += c; n += k; } return o; };
export function icsOf(id: string, l: CalEvent[], now = Date.now()): string {
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BeHoop//Affiche//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  l.forEach((e, i) => { const [a, z, timed] = span(e), x = about(e), k = timed ? '' : ';VALUE=DATE';
    out.push('BEGIN:VEVENT', `UID:affiche-${id}-${i}-${e.d}@behoop.be`, `DTSTAMP:${utc(now)}`, `DTSTART${k}:${a}`, `DTEND${k}:${z}`, `SUMMARY:${esc(e.n)}`, ...(e.p ? [`LOCATION:${esc(e.p)}`] : []), ...(x ? [`DESCRIPTION:${esc(x)}`] : []), 'END:VEVENT'); });
  return [...out, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
/** Secours quand le fichier ne s'ouvre pas (navigateur intégré d'un réseau social) : l'agenda en ligne, déjà rempli */
export const webCal = (e: CalEvent) => { const [a, z] = span(e), x = about(e); return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(e.n)}&dates=${a}/${z}${e.p ? `&location=${encodeURIComponent(e.p)}` : ''}${x ? `&details=${encodeURIComponent(x)}` : ''}`; };
/** « samedi 16 janvier 2027 · 15:00 » */
export const eventDay = (e: CalEvent, lg: string) => { const f = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(lg === 'en' ? 'en-GB' : lg === 'nl' ? 'nl-BE' : 'fr-BE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); return [e.d2 ? `${f(e.d)} – ${f(e.d2)}` : f(e.d), e.h].filter(Boolean).join(' · '); };
