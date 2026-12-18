// Rattrapage, à lancer une fois : vignettes 480 px (_t.jpg) des photos déjà en ligne (Passes et galeries de match).
// Journal public : seulement des totaux, jamais de nom de fichier ni d'identifiant.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { R2 } from './lib/admin';
import { makeThumb } from './lib/thumbs';

const r2 = new R2();
const keys = (await r2.list('photos/')).map((x) => x.key);
const have = new Set(keys.filter((k) => k.endsWith('_t.jpg')));
const todo = keys.filter((k) => k.endsWith('.jpg') && !k.endsWith('_t.jpg') && !have.has(k.replace(/\.jpg$/, '_t.jpg')));
console.log(`Photos : ${keys.length - have.size}, vignettes déjà faites : ${have.size}, à faire : ${todo.length}`);
const dir = mkdtempSync(join(tmpdir(), 'thumbs-'));
let ok = 0, ko = 0;
for (let i = 0; i < todo.length; i += 8) {
  const r = await Promise.all(todo.slice(i, i + 8).map((k, j) => makeThumb(r2, k, dir, j)));
  ok += r.filter(Boolean).length; ko += r.filter((x) => !x).length;
  if ((i / 8) % 10 === 0) console.log(`  ${Math.min(i + 8, todo.length)}/${todo.length}`);
}
rmSync(dir, { recursive: true, force: true });
console.log(`Terminé : ${ok} vignettes créées, ${ko} échecs`);
if (ko) process.exitCode = 1;
