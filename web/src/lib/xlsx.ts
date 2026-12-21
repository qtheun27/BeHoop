// Lecture d'un classeur Excel (.xlsx) ou d'un CSV dans le navigateur, sans bibliothèque : le fichier ne quitte pas l'appareil.
// .xlsx = archive zip de fichiers XML : on lit le répertoire central, on décompresse (DecompressionStream) les feuilles et les textes partagés.

export interface Sheet { name: string; rows: string[][] }

async function unzip(buf: ArrayBuffer): Promise<Map<string, () => Promise<string>>> {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Fichier illisible');
  const n = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true);
  const files = new Map<string, () => Promise<string>>(), dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true);
    const off = v.getUint32(p + 42, true), name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    files.set(name, async () => {
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), data = u8.slice(start, start + csize);
      if (method === 0) return dec.decode(data);
      if (method !== 8) throw new Error('Compression non prise en charge');
      const s = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return dec.decode(await new Response(s).arrayBuffer());
    });
  }
  return files;
}

const col = (ref: string) => { let c = 0; for (const ch of ref.replace(/\d+$/, '')) c = c * 26 + (ch.charCodeAt(0) - 64); return c - 1; };
const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const txt = (el: Element) => [...el.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('');

/** Toutes les feuilles d'un .xlsx (texte affiché ; les nombres restent bruts) */
export async function readXlsx(buf: ArrayBuffer): Promise<Sheet[]> {
  const z = await unzip(buf);
  const get = async (n: string) => { const f = z.get(n); return f ? xml(await f()) : null; };
  const shared = [...((await get('xl/sharedStrings.xml'))?.getElementsByTagName('si') ?? [])].map(txt);
  const wb = await get('xl/workbook.xml'), rels = await get('xl/_rels/workbook.xml.rels');
  if (!wb) throw new Error('Ce fichier n’est pas un classeur Excel');
  const target = new Map([...(rels?.getElementsByTagName('Relationship') ?? [])].map((r) => [r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '']));
  const out: Sheet[] = [];
  for (const s of [...wb.getElementsByTagName('sheet')]) {
    const rid = s.getAttribute('r:id') ?? s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '';
    let t = target.get(rid) ?? ''; if (!t) continue;
    t = t.startsWith('/') ? t.slice(1) : `xl/${t.replace(/^\.\//, '')}`;
    const doc = await get(t); if (!doc) continue;
    const rows: string[][] = [];
    for (const r of [...doc.getElementsByTagName('row')]) {
      const ri = Number(r.getAttribute('r') ?? rows.length + 1) - 1, line: string[] = [];
      for (const c of [...r.getElementsByTagName('c')]) {
        const ref = c.getAttribute('r'), ty = c.getAttribute('t'), vEl = c.getElementsByTagName('v')[0];
        const val = ty === 's' ? shared[Number(vEl?.textContent ?? -1)] ?? '' : ty === 'inlineStr' ? txt(c) : vEl?.textContent ?? '';
        line[ref ? col(ref) : line.length] = val;
      }
      rows[ri] = Array.from(line, (x) => x ?? '');
    }
    out.push({ name: s.getAttribute('name') ?? `Feuille ${out.length + 1}`, rows: Array.from(rows, (x) => x ?? []) });
  }
  return out;
}

/** CSV (séparateur « ; » ou « , ») */
export function readCsv(text: string): string[][] {
  const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) >= (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
