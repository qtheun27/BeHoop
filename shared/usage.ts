// Coûts et limites des services utilisés par BeHoop : seuils, tarifs et calcul des niveaux d'alerte.
// Partagé par le relevé (ops/usage.ts, qui envoie les alertes) et la console admin (affichage).
// Tarifs et quotas vérifiés sur les pages officielles en décembre 2026 (à revoir si un fournisseur change ses prix) :
//  • Cloudflare R2 : 10 Go-mois, 1 M d'opérations classe A et 10 M classe B gratuits par mois ; au-delà 0,015 $/Go-mois,
//    4,50 $/M (A), 0,36 $/M (B) ; sortie gratuite.  • Workers gratuit : 100 000 requêtes/jour (au-delà : erreur 1027, rien facturé).
//  • Firestore, formule Spark : 50 000 lectures, 20 000 écritures, 20 000 suppressions par jour (au-delà : refusé, rien facturé).
//  • IA : coût compté à chaque appel (score, feuilles de stats, Assist) selon le modèle choisi ; ancien calcul au prix Haiku 5.5.

/** Relevé enregistré dans config/usage (une valeur absente = non mesurée) */
export interface UsageSnapshot {
  at: number;
  r2?: { bytes: number; objects: number; byPrefix: Record<string, number> } | null;
  cf?: { storageBytes: number | null; classA: number; classB: number; workersToday: number; workersMax: number } | null;
  cfError?: string | null;
  firestore?: { reads: number; writes: number; deletes: number; readsToday: number; writesToday: number; deletesToday: number } | null;
  firestoreError?: string | null;
  /** costUsd : coût calculé à chaque appel selon le modèle choisi ; pricedIn / pricedOut : jetons déjà comptés dedans */
  ai?: { month: string; calls: number; errors: number; inputTokens: number; outputTokens: number; costUsd?: number; pricedIn?: number; pricedOut?: number } | null;
  github?: { private: boolean } | null;
  alerts?: string[];
}

export type UsageKind = 'bytes' | 'count' | 'usd';
export interface UsageItem {
  key: string;
  label: string;
  value: number | null;
  limit: number;
  kind: UsageKind;
  period: 'mois' | 'jour';
  /** true : au-delà, c'est facturé ; false : au-delà, le service est bloqué (rien n'est facturé) */
  billed: boolean;
  /** Coût estimé du mois au-delà du gratuit (dollars), pour les postes facturés */
  costUsd: number | null;
  ratio: number | null;
  level: 'ok' | 'warn' | 'over' | 'unknown';
}

export const GB = 1e9;
export const WARN = 0.8;
export const R2_FREE = { bytes: 10 * GB, classA: 1e6, classB: 1e7 };
export const R2_PRICE = { gbMonth: 0.015, classA: 4.5 / 1e6, classB: 0.36 / 1e6 };
export const WORKERS_FREE_DAY = 100_000;
export const FIRESTORE_SPARK_DAY = { reads: 50_000, writes: 20_000, deletes: 20_000 };
export const HAIKU_PRICE = { input: 0.10 / 1e6, output: 0.50 / 1e6 };

/** Opérations R2 de classe A (facturées 4,50 $/M) ; les autres sont de classe B ou gratuites (suppressions) */
const CLASS_A = ['listbuckets', 'putbucket', 'listobjects', 'putobject', 'copyobject', 'completemultipartupload', 'createmultipartupload',
  'lifecyclestoragetiertransition', 'listmultipartuploads', 'uploadpart', 'uploadpartcopy', 'listparts', 'putbucketencryption', 'putbucketcors',
  'putbucketlifecycleconfiguration'];
const FREE_OPS = ['deleteobject', 'deletebucket', 'abortmultipartupload', 'deleteobjects'];
export function r2OpClass(actionType: string): 'A' | 'B' | 'free' {
  const a = actionType.toLowerCase().replace(/[^a-z]/g, '');
  return CLASS_A.includes(a) ? 'A' : FREE_OPS.includes(a) ? 'free' : 'B';
}

/** Coût du mois : coûts calculés par appel (selon le modèle), et au prix Haiku les jetons d'avant ce calcul */
export const aiCostUsd = (ai: { inputTokens: number; outputTokens: number; costUsd?: number; pricedIn?: number; pricedOut?: number }) =>
  (ai.costUsd ?? 0) + Math.max(0, ai.inputTokens - (ai.pricedIn ?? 0)) * HAIKU_PRICE.input + Math.max(0, ai.outputTokens - (ai.pricedOut ?? 0)) * HAIKU_PRICE.output;

function item(key: string, label: string, value: number | null | undefined, limit: number, kind: UsageKind, period: 'mois' | 'jour', billed: boolean, costUsd: number | null = null): UsageItem {
  const v = value == null || !Number.isFinite(value) ? null : value;
  const ratio = v == null || !limit ? null : v / limit;
  return { key, label, value: v, limit, kind, period, billed, costUsd, ratio, level: ratio == null ? 'unknown' : ratio >= 1 ? 'over' : ratio >= WARN ? 'warn' : 'ok' };
}

/** Postes suivis, dans l'ordre d'affichage */
export function usageItems(s: UsageSnapshot | null, aiBudgetUsd: number): UsageItem[] {
  const storage = s?.cf?.storageBytes ?? s?.r2?.bytes ?? null;
  const over = (v: number | null | undefined, free: number, price: number) => (v == null ? null : Math.max(0, v - free) * price);
  const ai = s?.ai ? aiCostUsd(s.ai) : null;
  return [
    item('r2Storage', 'Stockage des vidéos et photos (R2)', storage, R2_FREE.bytes, 'bytes', 'mois', true, over(storage, R2_FREE.bytes, R2_PRICE.gbMonth / GB)),
    item('r2ClassA', 'Envois et listes de fichiers (R2, classe A)', s?.cf?.classA, R2_FREE.classA, 'count', 'mois', true, over(s?.cf?.classA, R2_FREE.classA, R2_PRICE.classA)),
    item('r2ClassB', 'Lectures de fichiers (R2, classe B)', s?.cf?.classB, R2_FREE.classB, 'count', 'mois', true, over(s?.cf?.classB, R2_FREE.classB, R2_PRICE.classB)),
    item('workers', 'Requêtes du serveur media.behoop.be (pic sur 7 jours)', s?.cf ? Math.max(s.cf.workersMax, s.cf.workersToday) : null, WORKERS_FREE_DAY, 'count', 'jour', false),
    item('fsReads', 'Lectures Firestore (pic sur 7 jours)', s?.firestore ? Math.max(s.firestore.reads, s.firestore.readsToday) : null, FIRESTORE_SPARK_DAY.reads, 'count', 'jour', false),
    item('fsWrites', 'Écritures Firestore (pic sur 7 jours)', s?.firestore ? Math.max(s.firestore.writes, s.firestore.writesToday) : null, FIRESTORE_SPARK_DAY.writes, 'count', 'jour', false),
    item('fsDeletes', 'Suppressions Firestore (pic sur 7 jours)', s?.firestore ? Math.max(s.firestore.deletes, s.firestore.deletesToday) : null, FIRESTORE_SPARK_DAY.deletes, 'count', 'jour', false),
    item('ai', 'IA : score, feuilles de stats et Assist (budget du mois)', ai, aiBudgetUsd, 'usd', 'mois', true, ai),
  ];
}

/** Clés d'alerte à signaler (niveau « proche » ou « dépassé »), avec la période pour ne prévenir qu'une fois :
 *  par mois pour les postes mensuels, par semaine pour les pics journaliers (mesurés sur 7 jours glissants). */
export function alertKeys(items: UsageItem[], now = new Date()): string[] {
  const month = now.toISOString().slice(0, 7), week = `s${Math.floor(now.getTime() / (7 * 864e5))}`;
  return items.filter((i) => i.level === 'warn' || i.level === 'over').map((i) => `${i.key}:${i.level}:${i.period === 'mois' ? month : week}`);
}
