// Studio : importer un plan de montage depuis Excel (fichier .xlsx / .csv ou cellules collées).
// L'analyse se fait sur l'appareil ; seuls les blocs choisis rejoignent le story-board.
import { useMemo, useState } from 'react';
import { Sheet } from '../ui/kit';
import { Ico } from '../ui/icons';
import { t, tn } from '../lib/i18n';
import { useSession } from '../lib/session';
import { readXlsx, readCsv, type Sheet as XSheet } from '../lib/xlsx';
import { parsePaste, analyse, guessVideo, normName, type PlanItem } from '../../../shared/studioPlan';
import { CLIP_MIN, CLIP_MAX, STUDIO_MAX_ITEMS, fmtTime, type Block } from '../../../shared/studio';
import { vName, type SrcVideo } from './studioLib';

const MEM = 'bh-studio-matchs';
const memGet = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(MEM) ?? '{}'); } catch { return {}; } };
const memSet = (m: Record<string, string>) => { try { localStorage.setItem(MEM, JSON.stringify({ ...memGet(), ...m })); } catch { /* sans stockage */ } };

export default function ImportSheet({ videos, hasItems, onClose, onImport }: { videos: SrcVideo[]; hasItems: boolean; onClose: () => void;
  onImport: (blocks: Block[], mode: 'append' | 'replace', title: string) => void }) {
  const s = useSession();
  const [paste, setPaste] = useState('');
  const [book, setBook] = useState<{ name: string; sheets: XSheet[] } | null>(null);
  const [si, setSi] = useState(0);
  const [reading, setReading] = useState(false);
  const rows = useMemo(() => (book ? book.sheets[si]?.rows ?? [] : paste.trim() ? parsePaste(paste) : []), [book, si, paste]);
  const found = useMemo(() => analyse(rows), [rows]);
  const opts = useMemo(() => [...found.plans.map((p, i) => ({ k: `p${i}`, plan: p, i })), ...(found.grid ? [{ k: 'grid', plan: null, i: -1 }] : [])], [found]);
  const [choice, setChoice] = useState<string | null>(null);
  const cur = opts.find((o) => o.k === choice) ?? opts[0];
  const [who, setWho] = useState<Set<number>>(new Set());
  const [map, setMap] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<'append' | 'replace'>('append');

  // Éléments à importer selon le choix
  const items: PlanItem[] = useMemo(() => {
    if (!cur) return [];
    if (cur.plan) return cur.plan.items;
    const g = found.grid!, order = new Map(g.matches.map((m, i) => [m, i]));
    return g.rows.filter((_, i) => who.has(i)).flatMap((r) => r.clips)
      .sort((a, b) => (order.get(a.match) ?? 99) - (order.get(b.match) ?? 99) || a.s - b.s)
      .filter((c, i, l) => !l.slice(0, i).some((x) => x.match === c.match && x.s === c.s && x.e === c.e))
      .map((c) => ({ kind: 'clip' as const, ...c }));
  }, [cur, who, found]);
  const names = [...new Set(items.flatMap((x) => (x.kind === 'clip' ? [x.match] : [])))];
  const vlist = useMemo(() => videos.map((v) => ({ id: v.id, label: `${v.home} ${v.away} ${v.title}` })), [videos]);
  const pickOf = (n: string) => map[n] ?? (() => { const m = memGet()[normName(n)]; return m && videos.some((v) => v.id === m) ? m : guessVideo(n, vlist) ?? ''; })();
  const missing = names.filter((n) => !pickOf(n));
  const blocks: Block[] = items.flatMap((x): Block[] => {
    if (x.kind === 'text') return [{ k: 'text', t: x.t, st: 'impact', bg: 'black', d: x.d, sfx: x.sfx ?? null }];
    if (x.kind === 'note') return [{ k: 'note', t: x.t }];
    const vid = pickOf(x.match); if (!vid || vid === '-') return [];
    const v = videos.find((y) => y.id === vid); if (!v || (v.duration && x.s >= v.duration)) return [];
    const e = Math.min(x.s + CLIP_MAX, Math.max(x.s + CLIP_MIN, x.e), v.duration || Infinity);
    return [{ k: 'clip', v: vid, s: x.s, e: Math.round(e * 10) / 10, fit: 'fit', pos: 0.5, snd: true }];
  });
  const outside = items.filter((x) => x.kind === 'clip' && (() => { const v = videos.find((y) => y.id === pickOf(x.match)); return v && v.duration && x.s >= v.duration; })()).length;
  const nClip = blocks.filter((b) => b.k === 'clip').length, nText = blocks.filter((b) => b.k === 'text').length, nNote = blocks.filter((b) => b.k === 'note').length;

  const open = async (f: File | undefined) => {
    if (!f) return;
    setReading(true);
    try {
      const sheets = /\.csv$/i.test(f.name) ? [{ name: f.name, rows: readCsv(await f.text()) }] : await readXlsx(await f.arrayBuffer());
      // Feuille proposée : la première qui contient un plan, sinon un tableau de passages
      const score = (x: XSheet): number => { const a = analyse(x.rows); return a.plans.length ? 2 : a.grid ? 1 : 0; };
      const best = sheets.map(score).reduce((b: number, sc, i, l) => (sc > l[b] ? i : b), 0);
      setBook({ name: f.name, sheets }); setSi(best); setChoice(null); setPaste('');
    } catch { s.toast(t('Fichier illisible : enregistre-le au format .xlsx, ou copie-colle les cellules.')); }
    finally { setReading(false); }
  };
  const go = () => {
    memSet(Object.fromEntries(names.filter((n) => pickOf(n) && pickOf(n) !== '-').map((n) => [normName(n), pickOf(n)])));
    onImport(blocks, hasItems ? mode : 'append', cur?.plan?.title ?? '');
  };

  return (
    <Sheet title={t('Importer un plan')} onClose={onClose}>
      <p className="muted" style={{ fontSize: 14, marginTop: 0 }}>{t('Ton tableau de montage devient un story-board : passages « 39\'19-39\'24 », textes entre guillemets, et repères « À compléter » pour le reste.')}</p>
      <label className={`btn secondary block${reading ? ' disabled' : ''}`}><Ico n="folder" />{reading ? t('Lecture…') : book ? book.name : t('Ouvrir le fichier Excel (.xlsx, .csv)')}
        <input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" hidden onChange={(e) => { open(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {book && book.sheets.length > 1 && <div className="chips st-sheets mt">{book.sheets.map((x, i) => (
        <button key={i} className={`chip${si === i ? ' on' : ''}`} onClick={() => { setSi(i); setChoice(null); }}>{x.name}</button>))}</div>}
      {!book && <label className="st-paste">{t('ou colle ici les cellules copiées')}
        <textarea className="field" rows={3} value={paste} onChange={(e) => { setPaste(e.target.value); setChoice(null); }} placeholder={"0-5'\t« UNE SAISON. UN GROUPE. »\n5'-10'\tNom du match\t39'19-39'24"} /></label>}
      {book && <button className="btn ghost small" onClick={() => setBook(null)}>{t('Coller des cellules à la place')}</button>}
      <p className="muted" style={{ fontSize: 12.5 }}><Ico n="lock" size={13} /> {t('Le fichier reste sur ton appareil : seuls les éléments importés rejoignent ton montage.')}</p>

      {rows.length > 0 && !opts.length && <div className="banner"><Ico n="alert" /><div>{t('Je ne trouve ni plan ni tableau de passages ici. Un plan : une colonne de temps, le nom du match et « 39\'19-39\'24 » ; un tableau : une ligne par joueur et une colonne par match.')}</div></div>}

      {opts.length > 0 && <>
        <div className="group-title mt">{t('Que veux-tu importer ?')}</div>
        <div className="group">{opts.map((o) => (
          <button key={o.k} className={`row st-opt${cur?.k === o.k ? ' on' : ''}`} aria-pressed={cur?.k === o.k} onClick={() => setChoice(o.k)}>
            <Ico n={o.plan ? 'film' : 'users'} />
            <div className="grow" style={{ minWidth: 0 }}>
              <span className="ellipsis" style={{ display: 'block' }}>{o.plan ? (o.plan.title ? `${t('Vidéo {n}', { n: o.i + 1 })} · ${o.plan.title}` : t('Vidéo {n}', { n: o.i + 1 })) : t('Passages par joueur')}</span>
              <div className="sub">{o.plan ? tn(o.plan.items.length, '{n} élément', '{n} éléments') : `${tn(found.grid!.rows.length, '{n} ligne', '{n} lignes')} · ${tn(found.grid!.matches.length, '{n} match', '{n} matchs')}`}</div>
            </div>
            <span className={`st-radio${cur?.k === o.k ? ' on' : ''}`} aria-hidden /></button>))}</div>
      </>}

      {cur && !cur.plan && found.grid && <>
        <div className="group-title mt">{t('Qui ?')} <button className="btn ghost small" onClick={() => setWho(who.size === found.grid!.rows.length ? new Set() : new Set(found.grid!.rows.map((_, i) => i)))}>{who.size === found.grid.rows.length ? t('Aucun') : t('Tous')}</button></div>
        <div className="chips st-who">{found.grid.rows.map((r, i) => (
          <button key={i} className={`chip${who.has(i) ? ' on' : ''}`} aria-pressed={who.has(i)} onClick={() => setWho((w) => { const n = new Set(w); n.has(i) ? n.delete(i) : n.add(i); return n; })}>
            {r.name}<span className="st-cnt">{r.clips.length}</span></button>))}</div>
        <p className="muted" style={{ fontSize: 13 }}>{t('Les passages sont rangés par match (dans l’ordre des colonnes), puis par moment du match. Les noms ne sont pas enregistrés.')}</p>
      </>}

      {names.length > 0 && <>
        <div className="group-title mt">{t('Associe chaque match à sa vidéo')}</div>
        {!videos.length && <p className="muted">{t('Aucune vidéo de match disponible : publie un Alley-oop, ou demande à l’auteur d’une vidéo de ton équipe d’ouvrir la création de Moments.')}</p>}
        <div className="group">{names.map((n) => {
          const cnt = items.filter((x) => x.kind === 'clip' && x.match === n).length;
          return (
            <label key={n} className="row st-maprow">
              <div className="grow" style={{ minWidth: 0 }}><span className="ellipsis" style={{ display: 'block' }}>{n}</span><div className="sub">{tn(cnt, '{n} passage', '{n} passages')}</div></div>
              <select className={`field st-sel${pickOf(n) ? '' : ' bad'}`} value={pickOf(n)} onChange={(e) => setMap((m) => ({ ...m, [n]: e.target.value }))}>
                <option value="">{t('Choisir la vidéo…')}</option>
                {videos.map((v) => <option key={v.id} value={v.id}>{vName(v)}{v.date ? ` · ${new Date(`${v.date}T12:00:00`).toLocaleDateString()}` : ''}</option>)}
                <option value="-">{t('Ignorer ces passages')}</option>
              </select>
            </label>); })}</div>
      </>}

      {cur && items.length > 0 && <>
        <div className="bo-sum">
          <div><Ico n="check" /> {[tn(nClip, '{n} passage', '{n} passages'), nText ? tn(nText, '{n} écran de texte', '{n} écrans de texte') : '', nNote ? tn(nNote, '{n} à compléter', '{n} à compléter') : ''].filter(Boolean).join(' · ')}</div>
          {blocks.length > STUDIO_MAX_ITEMS && <div className="bo-warn">{t('Un montage compte 40 éléments au maximum : seuls les premiers seront importés.')}</div>}
          {outside > 0 && <div className="bo-warn">{tn(outside, '{n} passage commence après la fin de sa vidéo : il est ignoré.', '{n} passages commencent après la fin de leur vidéo : ils sont ignorés.')}</div>}
          {blocks.slice(0, 3).some(() => true) && <div className="muted" style={{ fontSize: 13 }}>{blocks.slice(0, 4).map((b) => (b.k === 'clip' ? `${fmtTime(b.s)}-${fmtTime(b.e)}` : b.k === 'text' ? `« ${b.t.replace(/\n/g, ' ')} »` : b.k === 'note' ? `[${t('À compléter')}]` : '')).join(' → ')}{blocks.length > 4 ? ' → …' : ''}</div>}
        </div>
        {hasItems && <div className="seg mt">
          <button className={mode === 'append' ? 'on' : ''} onClick={() => setMode('append')}>{t('Ajouter à la suite')}</button>
          <button className={mode === 'replace' ? 'on' : ''} onClick={() => setMode('replace')}>{t('Remplacer le story-board')}</button></div>}
        <button className="btn volt block mt" disabled={!blocks.length || missing.length > 0} onClick={go}><Ico n="check" />
          {missing.length ? tn(missing.length, 'Associe encore {n} match', 'Associe encore {n} matchs') : tn(blocks.length, 'Importer {n} élément', 'Importer {n} éléments')}</button>
      </>}
    </Sheet>
  );
}
