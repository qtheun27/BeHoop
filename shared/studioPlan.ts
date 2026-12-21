// Import d'un plan de montage depuis un tableur (cellules collées ou fichier .xlsx lu dans l'appli).
// Deux formes reconnues :
//  - un plan par vidéo : colonnes « Temps | match ou texte | 39'19-39'24 », sous un titre « Vidéo 1 "…" » (plusieurs vidéos côte à côte possibles) ;
//  - un tableau de passages : une ligne par joueur (ou « Équipe »), une colonne par match, des cellules « 39'19-39'24 ».
// Rien n'est envoyé : l'analyse se fait sur l'appareil, seuls les blocs choisis rejoignent le montage.
import { parseRange, CARD_MIN, CARD_MAX, type SfxId } from './studio';

export type PlanItem =
  | { kind: 'clip'; match: string; s: number; e: number }
  | { kind: 'text'; t: string; d: number; sfx?: SfxId }
  | { kind: 'note'; t: string };
export interface Plan { title: string; items: PlanItem[] }
export interface GridRow { name: string; clips: { match: string; s: number; e: number }[] }
/** matches : les matchs dans l'ordre des colonnes */
export interface Grid { matches: string[]; rows: GridRow[] }

/** Cellules collées depuis Excel / Google Sheets (tabulations, cellules entre guillemets si elles contiennent un retour à la ligne) */
export function parsePaste(text: string): string[][] {
  const src = text.replace(/\r\n?/g, '\n'), rows: string[][] = [];
  let row: string[] = [], i = 0;
  const plain = () => { const m = /^[^\t\n]*/.exec(src.slice(i))![0]; i += m.length; return m; };
  for (;;) {
    let cell: string;
    if (src[i] === '"') {
      // Champ entre guillemets seulement s'il se ferme juste avant une tabulation, un retour à la ligne ou la fin
      let j = i + 1, v = '', ok = false;
      while (j < src.length) {
        if (src[j] === '"') { if (src[j + 1] === '"') { v += '"'; j += 2; continue; } ok = j + 1 >= src.length || src[j + 1] === '\t' || src[j + 1] === '\n'; j++; break; }
        v += src[j++];
      }
      if (ok) { cell = v; i = j; } else cell = plain();
    } else cell = plain();
    row.push(cell.trim());
    if (i >= src.length) { rows.push(row); break; }
    if (src[i] === '\t') { i++; continue; }
    rows.push(row); row = []; i++;
    if (i >= src.length) break;
  }
  while (rows.length && rows[rows.length - 1].every((c) => !c)) rows.pop();
  return rows;
}

const SLOT = /^\d{1,3}\s*['’"]?\s*(?:[-–à]\s*)?\d{0,3}\s*['’"]?$/;
const isSlot = (c: string) => SLOT.test(c) && !/^\d+$/.test(c.trim()) || /^temps$/i.test(c.trim());
/** Plusieurs passages dans une cellule : séparés par un retour à la ligne, « ; » ou « / » */
export function ranges(c: string): [number, number][] | null {
  const parts = c.split(/\s*[\n;/|]\s*|\s{2,}/).filter(Boolean);
  if (!parts.length) return null;
  const out: [number, number][] = [];
  for (const p of parts) { if (!/['’:]/.test(p)) return null; const r = parseRange(p); if (!r) return null; out.push(r); }
  return out;
}
const slotLen = (c: string) => { const m = /(\d+)\D+(\d+)/.exec(c); return m ? Number(m[2]) - Number(m[1]) : NaN; };

/** Texte entre guillemets (le dernier ouvert) ; les phrases passent chacune sur leur ligne */
export function quoted(c: string): string | null {
  const open = Math.max(c.lastIndexOf('«'), c.lastIndexOf('“'), (c.match(/"/g)?.length ?? 0) >= 1 ? c.indexOf('"') : -1);
  if (open < 0) return null;
  let t = c.slice(open + 1).replace(/[»”"]\s*[.!]?\s*$/, '').replace(/[»”"]/g, '').trim();
  if (!t) return null;
  if (t.length > 16) t = t.replace(/([.!?])\s+(?=\S)/g, '$1\n');
  return t.slice(0, 120);
}
const SFX_WORDS: [RegExp, SfxId][] = [[/ballon|rebond|dribble/i, 'ballon'], [/sifflet|siffle/i, 'sifflet'], [/buzzer|sir[eè]ne/i, 'buzzer'], [/applaudi|clapping|public|supporters/i, 'applaudissements'],
  [/tambour/i, 'tambour'], [/c(œ|oe)ur/i, 'coeur'], [/chrono|tic-?tac/i, 'chrono'], [/filet|swish/i, 'filet'], [/cloche/i, 'cloche']];
const sfxOf = (c: string) => SFX_WORDS.find(([re]) => re.test(c))?.[1];

function planFrom(rows: string[][], c0: number, c1: number, title: string): Plan {
  const items: PlanItem[] = []; let last = '';
  for (const r of rows) {
    const cells = r.slice(c0, c1).map((x) => (x ?? '').trim()).filter(Boolean);
    if (!cells.length) continue;
    const slot = cells.find(isSlot) ?? '';
    const rest = cells.filter((x) => !isSlot(x));
    if (!rest.length) continue;
    const rg = rest.map((x) => ranges(x));
    const texts = rest.filter((_, i) => !rg[i]);
    if (rg.some(Boolean)) {
      const match = texts[0] ?? last; if (texts[0]) last = texts[0];
      for (const x of rg) for (const [s, e] of x ?? []) items.push({ kind: 'clip', match, s, e });
      continue;
    }
    const t = texts.join(' ');
    const q = quoted(t);
    const len = slotLen(slot);
    if (q) items.push({ kind: 'text', t: q, d: Math.min(CARD_MAX, Math.max(CARD_MIN, Number.isFinite(len) && len > 0 ? len : 3)), ...(sfxOf(t) ? { sfx: sfxOf(t) } : {}) });
    else items.push({ kind: 'note', t: t.slice(0, 200) });
  }
  return { title, items };
}

/** Repère les plans et le tableau de passages d'une feuille */
export function analyse(raw: string[][]): { plans: Plan[]; grid: Grid | null } {
  const rows = raw.map((r) => r.map((c) => String(c ?? '').trim()));
  const VID = /^vid[ée]o\s*\d+/i;
  let h = rows.findIndex((r) => r.some((c) => VID.test(c)));
  const plans: Plan[] = [];
  if (h >= 0) {
    const starts = rows[h].flatMap((c, i) => (VID.test(c) ? [i] : []));
    const width = Math.max(...rows.map((r) => r.length));
    starts.forEach((c0, k) => {
      const cell = rows[h][c0];
      const title = (/[«"“]\s*([^»"”]+?)\s*[»"”]/.exec(cell)?.[1] ?? cell.replace(VID, '').replace(/[\s:–-]+/, ' ').trim()).slice(0, 80);
      const p = planFrom(rows.slice(h + 1), c0, starts[k + 1] ?? width, title);
      if (p.items.length) plans.push(p);
    });
  } else {
    // Sans titre « Vidéo 1 » : un plan si des lignes commencent par un créneau de temps (0-5', 5'-10'…)
    const first = rows.findIndex((r) => { const cs = r.filter(Boolean); return cs.length >= 2 && isSlot(cs[0]) && !/^temps$/i.test(cs[0]); });
    if (first >= 0) { const p = planFrom(rows.slice(first), 0, Math.max(...rows.map((r) => r.length)), ''); if (p.items.length) plans.push(p); h = first; }
  }
  // Tableau de passages au-dessus du plan (ou toute la feuille)
  const zone = rows.slice(0, h >= 0 ? h : rows.length);
  let grid: Grid | null = null;
  const hr = zone.findIndex((r, i) => r.filter(Boolean).length >= 2 && r.every((c) => !c || !ranges(c)) && zone.slice(i + 1).some((x) => x.slice(1).some((c) => c && ranges(c))));
  if (hr >= 0) {
    const head = zone[hr], matchAt = (col: number) => { for (let c = col; c >= 1; c--) if (head[c]) return head[c]; return ''; };
    const out: GridRow[] = [];
    for (const r of zone.slice(hr + 1)) {
      const name = r[0]; if (!name || ranges(name)) continue;
      const clips = r.slice(1).flatMap((c, j) => (c ? (ranges(c) ?? []).map(([s, e]) => ({ match: matchAt(j + 1), s, e })) : [])).filter((x) => x.match);
      if (clips.length) out.push({ name: name.slice(0, 60), clips });
    }
    const matches = [...new Set(head.slice(1).filter(Boolean))];
    if (out.length) grid = { matches, rows: out };
  }
  return { plans, grid };
}

/** Rapprochement d'un nom de match (« CB Royale-Fraternité B ») avec une vidéo (équipes, titre) : meilleur score unique, sinon rien */
const STOP = new Set(['les', 'des', 'the', 'club', 'basket', 'rbc', 'vs', 'contre', 'match', 'sur', 'mont', 'saint', 'royal']);
export const normName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const toks = (s: string) => normName(s).split(' ').filter((w) => w.length >= 3 && !STOP.has(w));
export function guessVideo(name: string, videos: { id: string; label: string }[]): string | null {
  const n = toks(name); if (!n.length) return null;
  const sc = videos.map((v) => { const vt = new Set(normName(v.label).split(' ')); return { id: v.id, s: n.filter((w) => vt.has(w)).length }; }).sort((a, b) => b.s - a.s);
  return sc[0] && sc[0].s > 0 && (!sc[1] || sc[1].s < sc[0].s) ? sc[0].id : null;
}
