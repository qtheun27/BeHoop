// Avancement commun à plusieurs machines (render.yml, tâches « norm » et « parts ») : chacune note les secondes de vidéo déjà
// traitées, morceau en cours compris ; le total donne le pourcentage affiché. Sans cela, il restait figé jusqu'à la fin du
// premier morceau (8 minutes à 5 %).
import type { DocumentReference } from 'firebase-admin/firestore';

/** [secondes traitées, éléments terminés] de chaque machine, par rendu et étape (« 123_norm ») */
type Meters = Record<string, Record<string, [number, number]>>;
export interface Phase { phase: string; label: string; /** plage du pourcentage */ lo: number; hi: number; /** secondes de vidéo et nombre d'éléments, toutes machines confondues */ secs: number; count: number }
interface JobState { status?: string; progress?: number; meter?: Meters }

/** À écrire (fusionné) quand la machine k a traité s secondes et terminé n éléments : sa case seulement, et le pourcentage qui en
 *  découle (il ne recule pas). Pas de transaction : huit machines se bloqueraient entre elles */
export function meterState(cur: JobState | undefined, o: Phase, run: string, k: number, s: number, n: number) {
  const key = `${run}_${o.phase}`, mine: [number, number] = [Math.round(s), n], all = Object.values({ ...cur?.meter?.[key], [k]: mine } as Meters[string]);
  const secs = all.reduce((t, x) => t + x[0], 0), done = Math.min(o.count, all.reduce((t, x) => t + x[1], 0));
  const pct = Math.round(o.lo + Math.min(1, secs / Math.max(1, o.secs)) * (o.hi - o.lo));
  return { status: 'running', progress: Math.max(cur?.status === 'queued' ? 0 : Number(cur?.progress) || 0, pct), step: `${o.label} (${done}/${o.count})`, meter: { [key]: { [k]: mine } } as Meters };
}

/** Compteur d'une machine : part(secondes, fraction) pendant un élément, done(secondes) à la fin. Une écriture au plus toutes les
 *  `every` ms ; un échec d'écriture n'arrête jamais le montage */
export function meter(ref: DocumentReference, o: Phase, k: number, every = 12_000) {
  const run = process.env.GITHUB_RUN_ID ?? 'local';
  let base = 0, now = 0, n = 0, last = 0, q: Promise<unknown> = Promise.resolve(), busy = false;
  const write = () => { last = Date.now(); busy = true;
    return (q = q.then(() => ref.get()).then((x) => ref.set(meterState(x.data() as JobState | undefined, o, run, k, now, n), { merge: true })).catch(() => {}).finally(() => { busy = false; })); };
  return {
    start: write,
    // 97 % : il reste l'envoi du fichier
    part: (secs: number, f: number) => { now = Math.max(now, base + secs * 0.97 * Math.min(1, Math.max(0, f))); if (!busy && Date.now() - last >= every) void write(); },
    done: (secs: number) => { base += secs; now = base; n++; return write(); },
  };
}
