// Fichiers de stats faits en dehors de BeHoop → ce que l'IA peut lire : image (JPEG), PDF (tel quel) ou texte.
// Tableurs (.xlsx, .ods), Word (.docx) : archives zip de XML, converties en texte tabulé dans le navigateur
// (décompression native DecompressionStream, sans bibliothèque). CSV / TSV / TXT : lus tels quels.

import { excelDate, isDateFormat } from '../../../shared/excelDate';

export type Payload = { kind: 'image' | 'pdf'; type: string; data: string; name: string } | { kind: 'text'; type: 'text/plain'; data: string; name: string };

const MAX_TEXT = 150_000, MAX_PDF = 10_000_000;

export class FileError extends Error {}

async function inflate(raw: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** Fichiers d'une archive zip (répertoire central), décompressés à la demande */
export async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, string>> {
  const u8 = new Uint8Array(buf), dv = new DataView(buf), out = new Map<string, string>();
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65_557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new FileError('zip');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let i = 0; i < n && p + 46 <= u8.length; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!want(name) || csize > 30_000_000) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = u8.subarray(start, start + csize);
    out.set(name, dec.decode(method === 0 ? data : method === 8 ? await inflate(data) : new Uint8Array()));
  }
  return out;
}

const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const byTag = (el: Element | Document, tag: string) => Array.from(el.getElementsByTagNameNS('*', tag));
const colIndex = (ref: string) => { let c = 0; for (const ch of ref.replace(/\d+/g, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };

/** Excel : chaque feuille en lignes de valeurs séparées par des tabulations. Les dates (stockées comme des nombres) sont écrites
 *  en AAAA-MM-JJ : sinon l'IA doit convertir elle-même le numéro de série et peut se tromper de plusieurs semaines. */
async function xlsxText(buf: ArrayBuffer) {
  const f = await unzip(buf, (n) => n === 'xl/sharedStrings.xml' || n === 'xl/styles.xml' || n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  // Noms des feuilles (« Matchs », « Stats par match »…) : aident à comprendre le fichier
  const names = new Map<string, string>();
  try {
    const rel = new Map(byTag(xml(f.get('xl/_rels/workbook.xml.rels') ?? '<r/>'), 'Relationship').map((r) => [r.getAttribute('Id') ?? '', (r.getAttribute('Target') ?? '').replace(/^\/?(xl\/)?/, 'xl/')]));
    for (const sh of byTag(xml(f.get('xl/workbook.xml') ?? '<w/>'), 'sheet')) {
      const id = sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? sh.getAttribute('r:id') ?? '';
      if (rel.get(id)) names.set(rel.get(id)!, (sh.getAttribute('name') ?? '').slice(0, 60));
    }
  } catch { /* noms facultatifs */ }
  // Styles de cellule qui sont des dates
  const dateStyle = new Set<number>();
  let d1904 = false;
  try {
    const st = xml(f.get('xl/styles.xml') ?? '<s/>');
    const custom = new Map(byTag(st, 'numFmt').map((n) => [Number(n.getAttribute('numFmtId')), n.getAttribute('formatCode') ?? '']));
    const xfs = byTag(st, 'cellXfs')[0];
    if (xfs) byTag(xfs, 'xf').forEach((x, i) => { const id = Number(x.getAttribute('numFmtId') ?? 0); if (isDateFormat(id, custom.get(id))) dateStyle.add(i); });
    d1904 = /date1904="(1|true)"/.test(f.get('xl/workbook.xml') ?? '');
  } catch { /* sans styles : nombres tels quels */ }
  const shared = f.has('xl/sharedStrings.xml') ? byTag(xml(f.get('xl/sharedStrings.xml')!), 'si').map((si) => byTag(si, 't').map((t) => t.textContent ?? '').join('')) : [];
  const sheets = [...f.keys()].filter((k) => k.startsWith('xl/worksheets/')).sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  return sheets.map((k, i) => `## Feuille ${i + 1}${names.get(k) ? ` « ${names.get(k)} »` : ''}\n` + byTag(xml(f.get(k)!), 'row').map((row) => {
    const cells: string[] = [];
    for (const c of byTag(row, 'c')) {
      const t = c.getAttribute('t'), v = byTag(c, 'v')[0]?.textContent ?? '';
      const num = (!t || t === 'n') && v !== '' && Number.isFinite(Number(v));
      const val = t === 's' ? shared[Number(v)] ?? '' : t === 'inlineStr' ? byTag(c, 't').map((x) => x.textContent).join('')
        : t === 'd' ? v.slice(0, 10) : num && dateStyle.has(Number(c.getAttribute('s') ?? -1)) && Number(v) > 0 && Number(v) < 2958466 ? excelDate(Number(v), d1904) : v;
      cells[c.getAttribute('r') ? colIndex(c.getAttribute('r')!) : cells.length] = val.replace(/\s+/g, ' ').trim();
    }
    return Array.from(cells, (x) => x ?? '').join('\t');
  }).filter((l) => l.replace(/\t/g, '').trim()).join('\n')).join('\n\n');
}

/** LibreOffice / Google (ODS) */
async function odsText(buf: ArrayBuffer) {
  const doc = xml((await unzip(buf, (n) => n === 'content.xml')).get('content.xml') ?? '');
  return byTag(doc, 'table').map((tb, i) => `## Feuille ${i + 1}\n` + byTag(tb, 'table-row').map((row) => {
    const cells: string[] = [];
    for (const c of byTag(row, 'table-cell')) {
      const rep = Math.min(Number(c.getAttribute('table:number-columns-repeated') ?? c.getAttributeNS('*', 'number-columns-repeated') ?? 1) || 1, 50);
      const v = byTag(c, 'p').map((p) => p.textContent).join(' ').trim();
      for (let k = 0; k < rep; k++) cells.push(v);
    }
    while (cells.length && !cells[cells.length - 1]) cells.pop();
    return cells.join('\t');
  }).filter((l) => l.trim()).join('\n')).join('\n\n');
}

/** Word : paragraphes ; tableaux ligne par ligne, cellules séparées par des tabulations */
async function docxText(buf: ArrayBuffer) {
  const doc = xml((await unzip(buf, (n) => n === 'word/document.xml')).get('word/document.xml') ?? '');
  const body = byTag(doc, 'body')[0];
  if (!body) return '';
  const txt = (el: Element) => byTag(el, 't').map((t) => t.textContent).join('');
  return Array.from(body.children).map((el) => el.localName === 'tbl'
    ? byTag(el, 'tr').map((tr) => byTag(tr, 'tc').map((tc) => txt(tc).trim()).join('\t')).join('\n')
    : txt(el)).filter((l) => l.trim()).join('\n');
}

const b64 = async (blob: Blob) => { const s = await new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = ko; r.readAsDataURL(blob); }); return s.slice(s.indexOf(',') + 1); };

/** Photo → JPEG d'au plus 2400 px de côté (lisible, léger à envoyer) */
async function photo(f: File) {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(f); } catch { throw new FileError('image'); }
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  return c.toDataURL('image/jpeg', 0.85).split(',')[1];
}

export const ACCEPT = 'image/*,.pdf,.xlsx,.xlsm,.ods,.csv,.tsv,.txt,.docx,application/pdf,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Fichier choisi → contenu à envoyer à la lecture. FileError('format' | 'size' | 'empty' | 'image' | 'zip') si impossible. */
export async function toPayload(f: File): Promise<Payload> {
  const name = f.name.slice(0, 80), ext = (f.name.split('.').pop() ?? '').toLowerCase();
  if (f.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif', 'bmp'].includes(ext)) return { kind: 'image', type: 'image/jpeg', data: await photo(f), name };
  if (f.type === 'application/pdf' || ext === 'pdf') {
    if (f.size > MAX_PDF) throw new FileError('size');
    return { kind: 'pdf', type: 'application/pdf', data: await b64(f), name };
  }
  let text: string;
  if (ext === 'xlsx' || ext === 'xlsm') text = await xlsxText(await f.arrayBuffer());
  else if (ext === 'ods') text = await odsText(await f.arrayBuffer());
  else if (ext === 'docx') text = await docxText(await f.arrayBuffer());
  else if (['csv', 'tsv', 'txt'].includes(ext) || f.type.startsWith('text/')) text = await f.text();
  else throw new FileError('format');
  text = text.trim();
  if (!text) throw new FileError('empty');
  return { kind: 'text', type: 'text/plain', data: text.slice(0, MAX_TEXT), name };
}
