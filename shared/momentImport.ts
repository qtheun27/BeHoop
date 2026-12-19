/**
 * Import de temps pour créer plusieurs Moments d'un coup (« Créer plusieurs Moments »).
 * Une ligne = un Moment : un titre (facultatif) puis 1 à 6 passages « début-fin », copiés d'un tableur ou tapés.
 * Formats de temps acceptés : 44'12 · 44:12 · 44.12 · 44’12 · 1:02:03 (avec heures).
 */
export const IMPORT_MAX = 20;
const CLIP_MIN = 5, CLIP_MAX = 30, TOTAL_MAX = 60, PARTS_MAX = 6;

/** Erreur à traduire dans l'appli : k = texte français (clé i18n), p = valeurs à insérer */
export interface ImportError { k: string; p: Record<string, string | number> }
export interface ImportRow { line: number; title: string; clips: { start: number; end: number }[]; errors: ImportError[] }

const T = String.raw`(?:(\d{1,2})\s*[:h]\s*)?(\d{1,3})\s*[:'’′´.]\s*(\d{2})(?:\s*(?:''|"|”|″))?`;
const RANGE = new RegExp(`${T}\\s*[-–—]\\s*${T}`, 'g');
const sec = (h: string | undefined, m: string, s: string) => (Number(h ?? 0) * 3600) + Number(m) * 60 + Number(s);
const mmss = (x: number) => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;

/** Lit le texte collé. Les lignes sans aucun passage (en-têtes, lignes vides) sont ignorées. */
export function parseMomentImport(text: string, duration: number): { rows: ImportRow[]; ignored: number } {
  const rows: ImportRow[] = []; let ignored = 0;
  String(text ?? '').split(/\r?\n/).forEach((raw, i) => {
    const clips: { start: number; end: number }[] = []; const errors: ImportError[] = [];
    for (const m of raw.matchAll(RANGE)) {
      const start = sec(m[1], m[2], m[3]), end = sec(m[4], m[5], m[6]);
      if (Number(m[3]) > 59 || Number(m[6]) > 59) { errors.push({ k: 'Temps impossible : {x}', p: { x: m[0].trim() } }); continue; }
      clips.push({ start, end });
    }
    if (!clips.length && !errors.length) { if (raw.trim()) ignored++; return; }
    const title = raw.replace(RANGE, '\t').split(/[\t;|]+/).map((c) => c.trim()).find(Boolean)?.slice(0, 80) ?? '';
    if (clips.length > PARTS_MAX) errors.push({ k: '{n} passages : 6 au maximum par Moment', p: { n: clips.length } });
    for (const c of clips) {
      const len = c.end - c.start, r = `${mmss(c.start)}-${mmss(c.end)}`;
      if (len <= 0) errors.push({ k: '{r} : la fin doit venir après le début', p: { r } });
      else if (len < CLIP_MIN || len > CLIP_MAX) errors.push({ k: '{r} : {n} s (entre 5 et 30 s)', p: { r, n: len } });
      if (c.end > duration + 1) errors.push({ k: '{r} : après la fin de la vidéo ({d})', p: { r, d: mmss(duration) } });
    }
    const total = clips.reduce((a, c) => a + Math.max(0, c.end - c.start), 0);
    if (total > TOTAL_MAX) errors.push({ k: '{n} s au total : 60 s au maximum', p: { n: total } });
    rows.push({ line: i + 1, title, clips, errors });
  });
  return { rows, ignored };
}
