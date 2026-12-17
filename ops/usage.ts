// Relevé des coûts et limites (usage.yml, 4 fois par jour, ou « Actualiser » dans la console admin) → config/usage.
// Sources : liste du bucket R2 (taille par dossier), statistiques Cloudflare (si un jeton « Account Analytics : Read » a été
// rangé depuis la console admin), métriques Firestore (Cloud Monitoring, si le compte de service y a accès), compteur des
// appels IA tenu par le Worker, visibilité du dépôt GitHub. Alerte push au super admin quand un poste approche sa limite.
// Dépôt public : ce script n'écrit dans le journal que des totaux, jamais de noms de fichiers ni d'identifiants.
import { getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { AwsClient } from 'aws4fetch';
import { admin, hasFirebase, notifyUsers } from './lib/admin';
import { usageItems, alertKeys, r2OpClass, type UsageSnapshot } from '../shared/usage';

const SUPER_ADMIN_EMAIL = 'q.theuninck@gmail.com';
if (!hasFirebase()) { console.log('ℹ️  Pas de compte de service Firebase : rien à faire.'); process.exit(0); }
const { db } = admin();
const env = process.env;
const now = new Date();
const short = (e: unknown) => String((e as Error)?.message ?? e).replace(/[\r\n]+/g, ' ').slice(0, 200);

/** Taille du bucket R2 par dossier de premier niveau (rushes, videos, photos…) */
async function r2Sizes(): Promise<UsageSnapshot['r2']> {
  if (!env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_ACCOUNT_ID || !env.R2_BUCKET) return null;
  const c = new AwsClient({ accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY, service: 's3', region: 'auto' });
  const base = `https://${env.R2_ACCOUNT_ID}.${env.R2_JURISDICTION ?? 'eu'}.r2.cloudflarestorage.com/${env.R2_BUCKET}`;
  const byPrefix: Record<string, number> = {}; let bytes = 0, objects = 0, token = '';
  do {
    const r = await c.fetch(`${base}?list-type=2&max-keys=1000${token ? `&continuation-token=${encodeURIComponent(token)}` : ''}`);
    if (!r.ok) throw new Error(`liste R2 → ${r.status}`);
    const x = await r.text();
    for (const m of x.matchAll(/<Contents>(.*?)<\/Contents>/gs)) {
      const key = /<Key>([^<]*)<\/Key>/.exec(m[1])?.[1] ?? '', size = Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1] ?? 0);
      const top = key.split('/')[0] || '(racine)';
      byPrefix[top] = (byPrefix[top] ?? 0) + size; bytes += size; objects++;
    }
    token = /<NextContinuationToken>([^<]+)</.exec(x)?.[1] ?? '';
  } while (token);
  return { bytes, objects, byPrefix };
}

/** Statistiques Cloudflare (GraphQL Analytics) : stockage R2, opérations R2 du mois, requêtes Workers par jour (UTC).
 *  BeHoop seul : le bucket R2 de BeHoop et le Worker behoop-media (le compte Cloudflare peut servir à d'autres applis). */
const CF_WORKER = 'behoop-media';
async function cloudflare(token: string): Promise<NonNullable<UsageSnapshot['cf']>> {
  const day = (n: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - n)).toISOString();
  const workers = Array.from({ length: 8 }, (_, i) =>
    `w${i}: workersInvocationsAdaptive(limit: 10000, filter: { scriptName: "${CF_WORKER}", datetime_geq: "${day(i)}", datetime_leq: "${i ? day(i - 1) : now.toISOString()}" }) { sum { requests } }`).join('\n');
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const query = `query($a: string!) { viewer { accounts(filter: { accountTag: $a }) {
    ops: r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: "${monthStart}", datetime_leq: "${now.toISOString()}" }) { sum { requests } dimensions { actionType bucketName } }
    storage: r2StorageAdaptiveGroups(limit: 100, filter: { datetime_geq: "${day(2)}", datetime_leq: "${now.toISOString()}" }, orderBy: [datetime_DESC]) { max { payloadSize metadataSize } dimensions { datetime bucketName } }
    ${workers}
  } } }`;
  const r = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { a: env.R2_ACCOUNT_ID } }) });
  const d = (await r.json().catch(() => null)) as any;
  if (!r.ok || d?.errors?.length) throw new Error(`Cloudflare ${r.status} ${d?.errors?.map((e: any) => e.message).join(' ; ') ?? ''}`);
  const acc = d?.data?.viewer?.accounts?.[0];
  if (!acc) throw new Error('Cloudflare : compte introuvable pour ce jeton');
  // Bucket BeHoop seul. Un bucket en juridiction (UE) peut être nommé autrement dans les statistiques (préfixe) : on
  // accepte le nom exact, sinon un nom qui se termine par « /nom » ou « :nom ».
  const bk = String(env.R2_BUCKET ?? '');
  const names = [...new Set([...(acc.ops ?? []), ...(acc.storage ?? [])].map((g: any) => String(g.dimensions?.bucketName ?? '')))];
  const mine = names.includes(bk) ? bk : names.find((n) => n.endsWith(`/${bk}`) || n.endsWith(`:${bk}`)) ?? null;
  console.log(`Cloudflare : bucket BeHoop ${mine == null ? 'introuvable dans les statistiques' : mine === bk ? 'trouvé' : 'trouvé (nom préfixé)'} (${names.length} bucket(s) actifs)`);
  if (mine == null) console.log(`  contient le nom : ${names.some((n) => n.includes(bk)) ? 'oui' : 'non'} ; longueurs : ${names.map((n) => n.length).join(', ')} / ${bk.length}`);
  if (mine == null) throw new Error('bucket BeHoop absent des statistiques Cloudflare');
  acc.ops = (acc.ops ?? []).filter((g: any) => g.dimensions?.bucketName === mine);
  acc.storage = (acc.storage ?? []).filter((g: any) => g.dimensions?.bucketName === mine);
  let classA = 0, classB = 0;
  for (const g of acc.ops ?? []) { const c = r2OpClass(String(g.dimensions?.actionType ?? '')); if (c === 'A') classA += g.sum.requests; else if (c === 'B') classB += g.sum.requests; }
  const seen = new Set<string>(); let storageBytes: number | null = null;
  for (const g of acc.storage ?? []) {
    const b = String(g.dimensions?.bucketName ?? ''); if (seen.has(b)) continue; seen.add(b);
    storageBytes = (storageBytes ?? 0) + (g.max?.payloadSize ?? 0) + (g.max?.metadataSize ?? 0);
  }
  const w = (i: number) => ((acc[`w${i}`] ?? []) as any[]).reduce((n, g) => n + (g.sum?.requests ?? 0), 0);
  return { storageBytes, classA, classB, workersToday: w(0), workersMax: Math.max(...[1, 2, 3, 4, 5, 6, 7].map(w)) };
}

/** Minuit à Los Angeles (les quotas gratuits de Firestore se remettent à zéro à minuit, heure du Pacifique) */
function pacificMidnight(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(d).map((x) => [x.type, Number(x.value)]));
  return new Date(d.getTime() - (((p.hour % 24) * 60 + p.minute) * 60 + p.second) * 1000 - d.getMilliseconds());
}

/** Lectures/écritures/suppressions Firestore : pic des 7 derniers jours complets et journée en cours (Cloud Monitoring) */
async function firestoreOps(): Promise<NonNullable<UsageSnapshot['firestore']>> {
  const tk = await getApp().options.credential!.getAccessToken();
  const project = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT!).project_id;
  const mid = pacificMidnight(now);
  const series = async (metric: string, start: Date, end: Date, periodS: number) => {
    const q = new URLSearchParams({ filter: `metric.type="firestore.googleapis.com/document/${metric}"`, 'interval.startTime': start.toISOString(), 'interval.endTime': end.toISOString(),
      'aggregation.alignmentPeriod': `${periodS}s`, 'aggregation.perSeriesAligner': 'ALIGN_SUM', 'aggregation.crossSeriesReducer': 'REDUCE_SUM' });
    const r = await fetch(`https://monitoring.googleapis.com/v3/projects/${project}/timeSeries?${q}`, { headers: { Authorization: `Bearer ${tk.access_token}` } });
    const d = (await r.json().catch(() => null)) as any;
    if (!r.ok) throw new Error(`Cloud Monitoring ${r.status} ${d?.error?.status ?? ''} ${String(d?.error?.message ?? '').replace(/#?\d{6,}/g, '…').slice(0, 160)}`);
    return ((d?.timeSeries?.[0]?.points ?? []) as any[]).map((p) => Number(p.value?.int64Value ?? 0));
  };
  const peak = async (m: string) => Math.max(0, ...(await series(m, new Date(mid.getTime() - 7 * 864e5), mid, 86400)));
  const today = async (m: string) => (await series(m, mid, now, Math.max(60, Math.ceil((now.getTime() - mid.getTime()) / 1000)))).reduce((a, b) => a + b, 0);
  const [reads, writes, deletes, readsToday, writesToday, deletesToday] = await Promise.all([peak('read_count'), peak('write_count'), peak('delete_count'),
    today('read_count'), today('write_count'), today('delete_count')]);
  return { reads, writes, deletes, readsToday, writesToday, deletesToday };
}

async function githubPrivate(): Promise<boolean | null> {
  const repo = env.GITHUB_REPOSITORY; if (!repo) return null;
  const r = await fetch(`https://api.github.com/repos/${repo}`, { headers: { Accept: 'application/vnd.github+json', ...(env.GITHUB_TOKEN ? { Authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) } });
  return r.ok ? !!((await r.json()) as any).private : null;
}

const snap: UsageSnapshot = { at: now.getTime() };
const [cfDoc, settings, prev, aiDoc] = await Promise.all(['config/cloudflare', 'config/usageSettings', 'config/usage', `usage/anthropic-${now.toISOString().slice(0, 7)}`]
  .map(async (p) => (await db.doc(p).get()).data() ?? null));
await Promise.all([
  r2Sizes().then((x) => { snap.r2 = x; }).catch((e) => { snap.r2 = null; console.warn('R2 :', short(e)); }),
  cfDoc?.token ? cloudflare(cfDoc.token).then((x) => { snap.cf = x; }).catch((e) => { snap.cf = null; snap.cfError = short(e); }) : Promise.resolve(),
  firestoreOps().then((x) => { snap.firestore = x; }).catch((e) => { snap.firestore = null; snap.firestoreError = short(e); }),
  githubPrivate().then((p) => { snap.github = p == null ? null : { private: p }; }).catch(() => { snap.github = null; }),
]);
snap.ai = { month: now.toISOString().slice(0, 7), calls: aiDoc?.calls ?? 0, errors: aiDoc?.errors ?? 0, inputTokens: aiDoc?.inputTokens ?? 0, outputTokens: aiDoc?.outputTokens ?? 0,
  costUsd: (aiDoc?.costMicro ?? 0) / 1e6, pricedIn: aiDoc?.pricedIn ?? 0, pricedOut: aiDoc?.pricedOut ?? 0 };

const items = usageItems(snap, settings?.aiBudgetUsd ?? 5);
const keys = alertKeys(items, now);
if (snap.github?.private) keys.push(`github:private:${now.toISOString().slice(0, 7)}`);
snap.alerts = keys;
const notified: Record<string, number> = prev?.notified ?? {};
const fresh = keys.filter((k) => !notified[k]);
await db.doc('config/usage').set({ ...snap, notified: Object.fromEntries([...Object.entries(notified).filter(([, t]) => now.getTime() - t < 62 * 864e5), ...fresh.map((k) => [k, now.getTime()])]) });

if (fresh.length) {
  const labels = fresh.map((k) => {
    const [key, level] = k.split(':');
    if (key === 'github') return 'dépôt GitHub devenu privé (minutes de calcul limitées)';
    const it = items.find((i) => i.key === key)!;
    return `${it.label} : ${level === 'over' ? 'limite dépassée' : `${Math.round((it.ratio ?? 0) * 100)} %`}`;
  });
  const uid = await getAuth().getUserByEmail(SUPER_ADMIN_EMAIL).then((u) => u.uid).catch(() => null);
  const t = (s: string) => ({ fr: s, nl: s, en: s });
  const sent = uid ? await notifyUsers([uid], { title: t('BeHoop : une limite approche'), body: t(labels.join(' · ')), url: '/app/#/moderation?tab=costs' }, 'admin', null) : 0;
  console.log(`${fresh.length} nouvelle(s) alerte(s), notification ${sent ? 'envoyée' : 'non envoyée (pas d’appareil abonné)'}`);
}
if (snap.firestoreError) console.log(`Firestore : ${snap.firestoreError}`);
console.log(`Relevé enregistré : R2 ${snap.r2 ? 'ok' : '—'}, Cloudflare ${snap.cf ? 'ok' : cfDoc?.token ? 'erreur' : 'pas de jeton'}, Firestore ${snap.firestore ? 'ok' : 'non mesuré'}, ${keys.length} alerte(s) en cours`);
