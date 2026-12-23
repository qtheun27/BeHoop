// Actualités basket → app-data/news.json (lancé par update.yml après build-app-data, étape non bloquante).
// Droits d'auteur : on ne garde que le titre, une courte accroche (≤ 200 caractères), la source, l'image d'aperçu
// fournie par le flux et le lien vers l'article original. Jamais le texte complet.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { detectLang } from './news-lang';

export type Cat = 'belgique' | 'regional' | 'international' | 'nba';
export interface News { id: string; title: string; excerpt: string; url: string; source: string; image: string | null; date: string; cat: Cat; clubs?: number[];
  /** Affichage de ses pages dans un autre site (lecteur intégré) : true autorisé, false interdit, absent inconnu (site qui bloque les robots) */
  frame?: boolean;
  /** Dernière vérification que l'article existe toujours (lien mort : article retiré) */
  checked?: string;
  /** Compétitions citées (mots-clés de competitions.json : BNXT, NBA, Top Division…) */
  comps?: string[];
  /** Langue de l'article (voir news-lang.ts) */
  lang?: 'fr' | 'nl' | 'en';
  /** Langue du flux d'où il vient (le temps de la récupération, jamais publiée) */
  hint?: 'fr' | 'nl' | 'en' }
/** Langue d'un article (recalculée à chaque passage) ; lien Google pas encore résolu : le site est inconnu, on garde celle du flux */
export const langOf = (n: Pick<News, 'title' | 'excerpt' | 'url' | 'lang' | 'hint'>) => detectLang(`${n.title} ${n.excerpt}`, n.url, n.hint ?? (isGoogle(n.url) ? n.lang : undefined));

const GN = 'https://news.google.com/rss/search?';
const gq = (q: string, lang: 'fr' | 'nl' | 'en') => lang === 'en' ? `${GN}q=${q}+when:7d&hl=en-GB&gl=GB&ceid=GB:en` : `${GN}q=${q}+when:14d&hl=${lang}&gl=BE&ceid=BE:${lang}`;
const sites = (l: string[]) => `(${l.map((d) => `site:${d}`).join('+OR+')})`;
const isBasket = (l: string, t: string) => /basket/i.test(l + t);
/** Recherche Google large : le titre doit parler de basket */
const basketTitle = (_l: string, t: string) => !OTHER_SPORT.test(t) && /basket|euroleague|eurocup|fiba|belgian (cats|lions)|\bnba\b|wnba/i.test(t);
/** Recherche « NBA » sur un site : Google remonte aussi des pages qui ne citent la NBA que dans un menu → le titre doit parler de basket */
const nbaTitle = (_l: string, t: string) => !OTHER_SPORT.test(t) && (/basket|\bnba\b|wnba/i.test(t) || NBA.test(t.replace(/kortrijk spurs/gi, '')));
const FEEDS: { source: string; url: string; cat: Cat | 'auto'; keep?: (link: string, text: string) => boolean; google?: boolean; max?: number; check?: boolean }[] = [
  // Google Actualités (flux public) : basket belge, Belgian Cats et Lions, en français et en néerlandais — la source réelle est indiquée
  { source: 'Google Actualités', google: true, cat: 'belgique', url: `${GN}q=basket+(Belgique+OR+BNXT+OR+%22Belgian+Cats%22+OR+%22Belgian+Lions%22)&hl=fr&gl=BE&ceid=BE:fr` },
  { source: 'Google Actualités', google: true, cat: 'belgique', url: `${GN}q=basketbal+(BNXT+OR+%22Belgian+Cats%22+OR+%22Belgian+Lions%22+OR+Giants+OR+Oostende)&hl=nl&gl=BE&ceid=BE:nl` },
  // Basket provincial et régional : presse régionale et télés locales, Wallonie-Bruxelles et Flandre
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basket+${sites(['sudinfo.be', 'lavenir.net', 'dhnet.be'])}`, 'fr') },
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basket+${sites(['telemb.be', 'antennecentre.tv', 'notele.be', 'tvlux.be', 'rtc.be'])}`, 'fr') },
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basket+${sites(['canalzoom.be', 'matele.be', 'tvcom.be', 'bx1.be', 'canalc.be', 'vedia.be'])}`, 'fr') },
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basketbal+${sites(['hln.be', 'nieuwsblad.be', 'hbvl.be', 'gva.be', 'standaard.be', 'kw.be'])}`, 'nl') },
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basketbal+${sites(['tvl.be', 'focus-wtv.be', 'robtv.be', 'atv.be', 'avs.be', 'tvoost.be', 'ringtv.be', 'bruzz.be', 'rtv.be', 'lokaalnieuws.online'])}`, 'nl') },
  // Flux directs (avec image) — Mediahuis bloque la lecture de ses pages par les robots, mais pas ses flux RSS
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basket+${sites(['lameuse.be', 'lanouvellegazette.be', 'laprovince.be', 'nordeclair.be', 'lacapitale.be', 'awbb.be', 'rtbf.be'])}`, 'fr') },
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basket+(R1+OR+R2+OR+P1+OR+P2+OR+P3+OR+AWBB+OR+%22R%C3%A9gionale%22+OR+%22Provinciale%22)+${sites(['sudinfo.be', 'lavenir.net', 'dhnet.be', 'lameuse.be', 'lanouvellegazette.be', 'laprovince.be', 'nordeclair.be', 'lacapitale.be', 'telemb.be', 'matele.be', 'canalzoom.be', 'notele.be', 'tvlux.be', 'rtc.be', 'antennecentre.tv', 'awbb.be'])}`, 'fr') },
  // Équipes de jeunes (U12 à U21, écoles des jeunes) : la presse locale en parle aussi
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basket+(U12+OR+U14+OR+U16+OR+U18+OR+U21+OR+jeunes+OR+minimes+OR+cadets+OR+juniors+OR+%22%C3%A9cole+des+jeunes%22)+${sites(['sudinfo.be', 'lavenir.net', 'dhnet.be', 'lameuse.be', 'lanouvellegazette.be', 'laprovince.be', 'nordeclair.be', 'lacapitale.be', 'telemb.be', 'matele.be', 'canalzoom.be', 'notele.be', 'tvlux.be', 'rtc.be', 'antennecentre.tv', 'awbb.be'])}`, 'fr') },
  { source: 'Google Actualités', google: true, cat: 'regional', max: 100, check: true, url: gq(`basketbal+(U12+OR+U14+OR+U16+OR+U18+OR+U21+OR+jeugd+OR+jeugdploeg+OR+jeugdwerking)+${sites(['hln.be', 'nieuwsblad.be', 'hbvl.be', 'gva.be', 'kw.be', 'tvl.be', 'focus-wtv.be', 'tvoost.be', 'ringtv.be', 'atv.be'])}`, 'nl') },
  { source: 'Nieuwsblad', url: 'https://www.nieuwsblad.be/sport/zaalsporten/basketbal/rss', cat: 'regional', max: 50 },
  { source: 'HBVL', url: 'https://www.hbvl.be/sport/zaalsporten/basketbal/rss', cat: 'regional', max: 50 },
  { source: 'GVA', url: 'https://www.gva.be/sport/zaalsporten/basketbal/rss', cat: 'regional', max: 50 },
  { source: 'DH Les Sports+', url: 'https://www.dhnet.be/arc/outboundfeeds/rss/section/sports/basket/?outputType=xml', cat: 'auto' },
  { source: "L'Avenir", url: 'https://www.lavenir.net/arc/outboundfeeds/rss/section/sports/basket/?outputType=xml', cat: 'auto' },
  { source: "L'Avenir", url: 'https://www.lavenir.net/arc/outboundfeeds/rss/section/regions/?outputType=xml', cat: 'regional', keep: isBasket, check: true },
  { source: 'RTBF Sport', url: 'https://rss.rtbf.be/article/rss/highlight_rtbf_sport.xml', cat: 'auto', keep: isBasket },
  // Sporza : rubrique basket (NBA, BNXT, Cats, Lions… en néerlandais) + la une (filtrée)
  { source: 'Sporza', url: 'https://sporza.be/nl/categorie/zaalsport/basketbal.rss.xml', cat: 'auto' },
  { source: 'Sporza', url: 'https://sporza.be/nl.rss.xml', cat: 'auto', keep: isBasket },
  { source: 'BasketUSA', url: 'https://www.basketusa.com/feed/', cat: 'auto' },
  { source: 'Basketsession', url: 'https://www.basketsession.com/feed/', cat: 'auto' },
  { source: 'ESPN', url: 'https://www.espn.com/espn/rss/nba/news', cat: 'nba' },
  // En anglais : NBA, Europe, basket belge
  { source: 'Yahoo Sports', url: 'https://sports.yahoo.com/nba/rss/', cat: 'nba' },
  { source: 'CBS Sports', url: 'https://www.cbssports.com/rss/headlines/nba/', cat: 'nba' },
  { source: 'Eurohoops', url: 'https://www.eurohoops.net/en/feed/', cat: 'international' },
  { source: 'Sportando', url: 'https://www.sportando.basketball/en/feed/', cat: 'international' },
  { source: 'Google Actualités', google: true, cat: 'belgique', url: gq('basketball+(Belgium+OR+BNXT+OR+%22Belgian+Cats%22+OR+%22Belgian+Lions%22)', 'en') },
  { source: 'Google Actualités', google: true, cat: 'international', url: gq('EuroLeague+basketball', 'en') },
  // En néerlandais : NBA et international (le basket belge est déjà couvert par HLN, Nieuwsblad, Sporza…)
  { source: 'Google Actualités', google: true, cat: 'nba', keep: nbaTitle, url: gq('NBA+basketbal', 'nl') },
  { source: 'Google Actualités', google: true, cat: 'nba', keep: nbaTitle, url: gq(`NBA+${sites(['sporza.be', 'hln.be', 'nieuwsblad.be', 'gva.be', 'hbvl.be', 'standaard.be', 'vrt.be'])}`, 'nl') },
  // Presse des Pays-Bas (NOS, AD, Telegraaf…) : NBA, Euroleague et BNXT en néerlandais
  { source: 'Google Actualités', google: true, cat: 'nba', keep: nbaTitle, url: `${GN}q=NBA+basketbal+when:7d&hl=nl&gl=NL&ceid=NL:nl` },
  { source: 'Google Actualités', google: true, cat: 'international', keep: basketTitle, url: `${GN}q=basketbal+(Euroleague+OR+EuroCup+OR+FIBA+OR+WK+OR+EK)+when:7d&hl=nl&gl=NL&ceid=NL:nl` },
  { source: 'Google Actualités', google: true, cat: 'belgique', url: `${GN}q=BNXT+when:14d&hl=nl&gl=NL&ceid=NL:nl` },
  { source: 'Google Actualités', google: true, cat: 'international', url: gq('basketbal+(Euroleague+OR+EuroBasket+OR+FIBA+OR+%22Belgian+Cats%22)', 'nl') },
];
const INTER = /fiba|eurobasket|euroleague|euroligue|eurocup|belgian (cats|lions)|\bcats\b|\blions\b|mondial|coupe du monde|world cup|jeux olympiques|\bjo\b|équipe de france|bleus|bleues/i;
const NBA = /\bnba\b|wnba|lakers|celtics|warriors|knicks|bulls|spurs|wembanyama|lebron|curry|playoffs|draft|trail blazers|thunder|\bokc\b|nuggets|mavericks|timberwolves|toumani camara|ajay mitchell/i;
const BE = /bnxt|\bbelg|belgique|belgië|pro basketball league|top division|coupe de belgique|beker van belgi|\bawbb\b|basketbal vlaanderen/i;

const unxml = (s = '') => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/\s+/g, ' ').trim();
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cut = (s: string, n = 200) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(' ', n - 1) > 80 ? s.lastIndexOf(' ', n - 1) : n - 1) + '…');
const tag = (it: string, name: string) => new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(it)?.[1] ?? '';
/** Lien d'image propre : entités HTML décodées (parfois deux fois : « &amp;amp; » chez DH), https seulement */
export function cleanImg(u: string | null | undefined): string | null {
  if (!u) return null;
  let s = u.trim(), prev = '';
  while (s !== prev) { prev = s; s = s.replace(/&amp;/g, '&').replace(/&#38;/g, '&').replace(/&quot;/g, '"'); }
  if (s.startsWith('//')) s = `https:${s}`;
  // Photo de profil de l'auteur (Basketsession met l'avatar Gravatar du rédacteur en premier dans le flux) : pas une image d'article
  if (/gravatar\.com|\/avatars?(\/|\.(png|jpe?g|webp|gif)\b)|[-_]avatar\b/i.test(s)) return null;
  return /^https?:\/\//.test(s) ? s.replace(/^http:/, 'https:') : null;
}
/** Spam (faux « streams » gratuits relayés par Google Actualités), paris et casinos : jamais dans BeHoop */
export const SPAM = /live\s*-?\s*streams?|livestream|stream(?:ing)? (?:free|gratuit|online)|watch .{0,60}(?:free|online|live)|free online|how to watch|【|\+\+\[|TV!!|\b(?:betting|paris sportifs|odds)\b/i;
export const BLOCKED_SOURCES = /golden ?palace|casino|circus|\bbet|bwin|unibet|napoleon|winamax|betclic|ladbrokes|sofascore|365scores|universidad|starsporttv|footboom|flashscore/i;
/** Paris sportifs (interdits dans BeHoop : public jeune, légalité) : pronostics, cotes, codes promo, opérateurs.
 *  « pari » seul n'est pas visé (« un dernier pari pour un titre ») : il faut un contexte de jeu d'argent. */
export const BETTING = /\bpronos?(?:tics?)?\b|\bpronostiqu|\bparis? (?:joueurs?|sportifs?|du jour|combin|en direct)|\bnos paris\b|\bparier\b|\bcodes? (?:promo|bonus)|\bcotes? (?:boost|à \d)|à \d+[,.]\d{2} (?:pour|avec|chez)|\b(?:unibet|winamax|betclic|bwin|napoleon ?sports?|ladbrokes|betfirst|scooore|zebet|parions ?sport|draftkings|fanduel|betmgm|circus)\b|sportsbook|\b(?:mm)?bets?\b|\bbetting\b|\bodds\b|player props|\bparlay|moneyline|\bwedden|weddenschap|\bvoorspelling|\bgokken\b/i;
/** Fiches générées automatiquement par les médias (scores bruts) : déjà dans BeHoop, en mieux */
export const AUTO_RESULTS = /^r[ée]sultats et classements sportifs\b|^uitslagen en klassementen\b/i;
/** Pages qui ne sont pas des articles (relayées par Google Actualités) : scores en direct, fiches de matchs et de joueurs, effectifs, avis de décès */
export const NOT_ARTICLE = /\blive\b[^:]*: basketball scores|live basketbal updates|basketbal uitslagen en hoogtepunten|\bresults (?:&|and) fixtures|\broster$|\bobituary\b|tête-à-tête|\bvs?\.? .+(?:\d{2}\/\d{2}\/\d{4}$|\bprediction)|\bv .+ – round \d+, \d{4}|na żywo/i;
const listing = (n: { title: string; url: string }) => NOT_ARTICLE.test(n.title) || (/euroleaguebasketball\.net/.test(n.url) && n.title.trim().split(/\s+/).length <= 3);
export const isSpam = (n: Pick<News, 'title' | 'source' | 'url'> & { excerpt?: string }) => SPAM.test(n.title) || listing(n) || AUTO_RESULTS.test(n.title) || BETTING.test(n.title) || BETTING.test(n.excerpt ?? '')
  || BLOCKED_SOURCES.test(n.source) || /goldenpalace|casino|betting|paris-sportifs|pronostic|\/paris\/|\/live-stats\./i.test(n.url);

/** Le média accepte-t-il que ses articles s'affichent dans un cadre (iframe) sur un autre site ?
 *  false s'il l'interdit (X-Frame-Options, CSP frame-ancestors) : on respecte toujours sa protection (la contourner serait
 *  illégal, CJUE VG Bild-Kunst, 2021) et l'appli montre un aperçu. null si on ne peut pas le vérifier (site qui refuse
 *  les robots) : l'appli essaie le cadre, et c'est le navigateur qui applique la règle du média. */
export function frameAllowed(status: number, xfo: string | null, csp: string | null): boolean | null {
  // L'interdiction compte même sur une page d'erreur (Mediahuis renvoie X-Frame-Options avec son refus des robots)
  if (xfo && /deny|sameorigin/i.test(xfo)) return false;
  const fa = /frame-ancestors([^;]*)/i.exec(csp ?? '')?.[1]?.trim();
  if (fa && !fa.split(/\s+/).some((x) => x === '*' || x === 'https:' || /behoop\.be/.test(x))) return false;
  if (status < 200 || status >= 400) return null;
  return true;
}
async function frameCheck(items: News[]) {
  const hosts = new Map<string, boolean | null>();
  for (const n of items) {
    const h = (() => { try { return new URL(n.url).host; } catch { return ''; } })();
    if (!h || /news\.google\./.test(h)) { n.frame = false; continue; }
    if (!hosts.has(h)) {
      try {
        const r = await fetch(n.url, { headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(15_000) });
        hosts.set(h, frameAllowed(r.status, r.headers.get('x-frame-options'), r.headers.get('content-security-policy')));
        await r.body?.cancel();
      } catch { hosts.set(h, null); }
    }
    const v = hosts.get(h); if (v == null) delete n.frame; else n.frame = v;
  }
  const list = (v: boolean | null) => [...hosts].filter(([, x]) => x === v).map(([h]) => h).join(', ') || '—';
  console.log(`lecteur intégré — autorisé : ${list(true)}\n  interdit : ${list(false)}\n  inconnu (essai dans l'appli) : ${list(null)}`);
}

export function hashId(s: string) { let h = 0x811c9dc5; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); }

/** Classe un article : international > NBA > Belgique (le flux d'origine sert de repli). */
export function classify(text: string, fallback: Cat | 'auto', source: string): Cat {
  // « WK »/« EK » (Coupe du monde / Championnat d'Europe en néerlandais) : en majuscules et mot entier seulement
  if (INTER.test(text) || /\b(WK|EK)\b/.test(text)) return 'international';
  if (NBA.test(text.replace(/kortrijk spurs/gi, ''))) return 'nba'; // Kortrijk Spurs : club belge
  if (BE.test(text)) return 'belgique';
  if (fallback !== 'auto') return fallback;
  if (/\/(regions?|sportregio|sport-in-de-buurt)\//i.test(text)) return 'regional';
  return /BasketUSA|Basketsession|ESPN/.test(source) ? 'nba' : 'belgique';
}

export function parseFeed(xml: string, f: (typeof FEEDS)[number]): News[] {
  // RSS (<item>) ou Atom (<entry>, ex. Sporza : lien alternate, image en enclosure, thèmes dans vrtns:nstag)
  return [...xml.matchAll(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi)].map(([it]) => {
    const url = unxml(tag(it, 'link')) || (/<link[^>]+href="([^"]+)"[^>]*rel="alternate"/.exec(it)?.[1] ?? /<link(?![^>]*rel="enclosure")[^>]+href="([^"]+)"/.exec(it)?.[1] ?? '');
    const title = unxml(tag(it, 'title'));
    const excerpt = cut(unxml(tag(it, 'description') || tag(it, 'summary')));
    // Première vraie image de l'article parmi toutes celles du flux (on saute l'avatar de l'auteur)
    const image = [...it.matchAll(/<media:(?:content|thumbnail)[^>]+url="([^"]+)"/gi), ...it.matchAll(/<enclosure[^>]+url="([^"]+)"[^>]*type="image/gi), ...it.matchAll(/<link[^>]+href="([^"]+)"[^>]*rel="enclosure"[^>]*type="image/gi)].map((m) => cleanImg(m[1])).find(Boolean) ?? null;
    const date = new Date(unxml(tag(it, 'pubDate')) || unxml(tag(it, 'dc:date')) || unxml(tag(it, 'published')) || unxml(tag(it, 'updated')) || Date.now()).toISOString();
    const cats = [...it.matchAll(/<category[^>]*>([\s\S]*?)<\/category>|<vrtns:nstag[^>]*>([\s\S]*?)<\/vrtns:nstag>/gi)].map((m) => unxml(m[1] ?? m[2]).replace(/\|/g, ' ')).join(' ');
    // Google Actualités : « Titre - Média » → titre + vraie source ; pas d'accroche (le flux ne contient que des liens)
    const gsrc = f.google ? unxml(tag(it, 'source')) : '';
    const gtitle = f.google && gsrc ? title.replace(new RegExp(`\\s+-\\s+${gsrc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '') : title;
    return { url, title: gtitle, excerpt: f.google ? '' : excerpt, image, date, cats, src: gsrc };
  }).filter((x) => x.url && x.title && (!f.keep || f.keep(x.url, `${x.title} ${x.cats}`)))
    .filter((x) => Date.parse(x.date) > Date.now() - 21 * 864e5).slice(0, f.max ?? 40)
    .map((x) => ({ id: hashId(f.google ? `${x.src}|${x.title}` : x.url), title: x.title, excerpt: x.excerpt, url: x.url, source: x.src || f.source, image: x.image, date: x.date, ...(f.google ? { hint: /[?&]hl=(fr|nl|en)/.exec(f.url)?.[1] as News['hint'] } : {}),
      cat: classify(`${x.title} ${x.excerpt} ${x.cats} ${x.url}`, f.cat, f.source) }));
}

/** Actus de la BNXT League dans une langue (le site publie chaque article en français, néerlandais et anglais) */
async function bnxtNews(lang: 'fr' | 'nl' | 'en' = 'fr'): Promise<News[]> {
  const r = await fetch('https://bnxt.sportpress.info/api/v1/article/list?page=1', { headers: { 'X-Authorization': 'BWSyE7sgg9QAurh2JX9cpjzjGc652BWLuNUS', 'X-Localization': lang }, signal: AbortSignal.timeout(20_000) });
  const d = (await r.json()).data ?? [];
  return d.map((a: any) => ({ id: hashId(lang === 'fr' ? `bnxt-${a.id}` : `bnxt-${lang}-${a.id}`), title: a.title, excerpt: cut(unxml(a.lead ?? '')), url: `https://bnxtleague.com/${lang}/newsvideo/${a.slug}`, lang,
    source: 'BNXT League', image: a.cover_image?.thumbnails?.medium ?? a.cover_image?.public_url ?? null, date: new Date(a.publish_date ?? a.created_at).toISOString(), cat: 'belgique' as Cat }));
}

const UA = 'Mozilla/5.0 (compatible; BeHoopBot/1.0; +https://behoop.be)';
const isGoogle = (u: string) => /^https:\/\/news\.google\.com\//.test(u);

/** Lien Google Actualités → lien de l'article chez le média (même procédé que le bouton « Ouvrir » de Google). */
async function resolveGoogle(url: string): Promise<string | null> {
  const page = await (await fetch(url, { headers: { 'User-Agent': UA, Cookie: 'CONSENT=YES+' }, signal: AbortSignal.timeout(15_000) })).text();
  const at = (k: string) => new RegExp(`data-n-a-${k}="([^"]+)"`).exec(page)?.[1];
  const [id, ts, sg] = [at('id'), at('ts'), at('sg')];
  if (!id || !ts || !sg) return null;
  const inner = JSON.stringify(['garturlreq', [['X', 'X', ['X', 'X'], null, null, 1, 1, 'US:en', null, 1, null, null, null, null, null, 0, 1], 'X', 'X', 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, +ts, sg]);
  const r = await fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'User-Agent': UA },
    body: `f.req=${encodeURIComponent(JSON.stringify([[['Fbv4je', inner, null, 'generic']]]))}`, signal: AbortSignal.timeout(15_000),
  });
  return /\\"garturlres\\",\\"(https?:[^"\\]+)\\"/.exec(await r.text())?.[1] ?? null;
}

/** Page HTML via curl : plusieurs médias refusent le fetch de Node mais acceptent curl (présent sur les runners GitHub). */
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
/** Certains sites (Cloudflare…) refusent l'identifiant du robot : second essai comme un navigateur */
async function curl(url: string, accept = 'text/html') { return (await curl1(url, accept, UA)) ?? (await curl1(url, accept, BROWSER_UA)); }
function curl1(url: string, accept: string, ua: string): Promise<{ html: string; url: string } | null> {
  return new Promise((res) => execFile('curl', ['-sSL', '--compressed', '-m', '15', '-A', ua, '-H', `Accept: ${accept}`, '-H', 'Accept-Language: fr-BE,fr;q=0.9,nl;q=0.8,en;q=0.7', '-w', '\n%{http_code} %{url_effective}', url],
    { maxBuffer: 16 << 20 }, (err, out) => {
      const i = out?.lastIndexOf('\n') ?? -1;
      const [code, final] = i < 0 ? [] : out.slice(i + 1).split(' ');
      res(err || code !== '200' ? null : { html: out.slice(0, i), url: final });
    }));
}

/** Image d'aperçu de l'article (celle que le média affiche quand on partage le lien). */
export function pageImage(html: string, base: string): string | null {
  // On écarte les logos génériques des sites (image identique pour tous les articles), icônes et pixels
  const ok = (c?: string | null) => !!c && !/logo|_opengraph\.|placeholder|default[-_]?(?:image|share)|favicon|sprite|pixel|\.svg(\?|$)|\.gif(\?|$)|data:/i.test(c);
  const abs = (c: string) => { try { return cleanImg(new URL(cleanImg(c) ?? c, base).href); } catch { return null; } };
  for (const key of ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']) {
    for (const [m] of html.matchAll(/<meta\b[^>]*>/gi)) {
      if (!new RegExp(`(?:property|name|itemprop)=["']${key}["']`, 'i').test(m)) continue;
      const c = /content=["']([^"']+)["']/i.exec(m)?.[1];
      if (ok(c)) { const u = abs(c!); if (u) return u; }
    }
  }
  // Données structurées (JSON-LD) : "image": "…" | ["…"] | { "url": "…" }
  for (const [, j] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const m = /"image"\s*:\s*(?:\[\s*)?(?:\{[^}]*?"url"\s*:\s*)?"([^"]+)"/.exec(j);
    if (m && ok(m[1])) { const u = abs(m[1].replace(/\\\//g, '/')); if (u) return u; }
  }
  const link = /<link[^>]+rel=["']image_src["'][^>]*href=["']([^"']+)["']/i.exec(html)?.[1];
  if (ok(link)) { const u = abs(link!); if (u) return u; }
  // Première grande image de l'article
  const body = /<article\b[\s\S]*?<\/article>/i.exec(html)?.[0] ?? html;
  for (const [tagImg] of body.matchAll(/<img\b[^>]*>/gi)) {
    const src = /\b(?:data-src|src)=["']([^"']+)["']/i.exec(tagImg)?.[1];
    const w = Number(/\bwidth=["']?(\d+)/i.exec(tagImg)?.[1] ?? 0);
    if (ok(src) && (w >= 300 || /\/(?:uploads|images?|media|photos?|resizer)\//i.test(src!))) { const u = abs(src!); if (u) return u; }
  }
  return null;
}

/** Complète les articles sans image : vrai lien (Google), puis image d'aperçu de la page. */
async function enrich(items: News[]) {
  const todo = items.filter((n) => !n.image || isGoogle(n.url));
  let found = 0;
  const work = async (n: News) => {
    try {
      if (isGoogle(n.url)) n.url = (await resolveGoogle(n.url)) ?? n.url;
      // Pages Mediahuis protégées (403 pour les robots) : l'image vient de leurs flux RSS, inutile d'insister
      if (n.image || isGoogle(n.url) || /(nieuwsblad|hbvl|gva|standaard)\.be\//.test(n.url)) return;
      const page = await curl(n.url);
      if (page) { n.image = pageImage(page.html, page.url); if (n.image) found++; }
    } catch { /* site lent ou indisponible : la carte garde son visuel de repli */ }
  };
  for (let i = 0; i < todo.length; i += 6) await Promise.all(todo.slice(i, i + 6).map(work));
  console.log(`Images d'aperçu ajoutées : ${found}/${todo.length}`);
}

// Recherches régionales : Google renvoie aussi le foot, le tennis… de ces médias. On garde ce qui parle de basket
// ou cite un club de basket (nom propre à un seul club), sauf si l'article parle visiblement d'un autre sport.
const OTHER_SPORT = /voetbal|football|\bfoot\b|tennis|handbal|handball|volley|wielren|cyclis|hockey|rugby|atletiek|athl[ée]tisme|doelpunt|penalty|rode kaart|carton rouge|croky cup|jupiler|\bgoal|keeper|gardien de but|veldrit|gravel|motocross|judo|zwemmen|natation|\bbox(e|eur|ing)\b|\bmma\b|ballon d.or|bayern|kompany|diables rouges|rode duivels|premier league|bundesliga|mbapp[eé]|messi\b|ronaldo|haaland|courtois|snooker|ijshockey|hockey sur glace|baseball|honkbal|darts|tijdrit|wielerploeg|formule 1|lamine yamal|veldlo(op|pen)/i;
// Sujets qui ne parlent pas du jeu même si le mot « basket » y figure (conseils de société, émissions jeunesse…)
// Lycées américains d'une ville nommée « Belgium » (Wisconsin), remontés par la recherche « basketball Belgium »
const OFF_TOPIC = /harc[eè]lement|pesten\b|cedar grove|\(WI\)|wisconsin|maxpreps|sheboygan|ozaukee/i;
/** Le titre parle d'un autre sport ou d'un autre sujet (même avec « basket » dedans : l'entraîneur qui fait de la boxe) */
export const offTopic = (title: string) => OTHER_SPORT.test(title) || OFF_TOPIC.test(title);
const GENERIC = new Set('basket basketball basketbal basketbalclub ball bal club royal royale koninklijke kbbc rbc bbc union united sint saint academy dames heren blue black lions centre ville avenir racing sporting cercle etoile espoir jeunesse olympic team new asbl vzw les des the van den het'.split(' '));
export function clubMatcher(clubs: { name: string; short: string }[]) {
  // Noms de club d'au moins deux mots (« limburg united », « okapi aalst »), avec ou sans les mots génériques :
  // un nom de ville seul est trop ambigu (foot, faits divers…)
  const keys = new Set<string>();
  for (const c of clubs) for (const n of [c.name, c.short]) {
    const all = normalize(n).split(' ').filter((w) => w && !/^\d+$/.test(w));
    const own = all.filter((w) => !GENERIC.has(w));
    if (all.length >= 2 && all.join(' ').length >= 9) keys.add(all.join(' '));
    if (own.length >= 2 && own.join(' ').length >= 9) keys.add(own.join(' '));
  }
  const re = new RegExp(`\\b(${[...keys].join('|')})\\b`);
  return (text: string) => keys.size > 0 && re.test(normalize(text));
}
/**
 * Clubs cités par un article. Clés d'un club : morceaux de son nom (1 à n mots) qu'aucun autre club ne porte —
 * un mot seul doit faire 5 lettres et ne pas être générique (« basket », « royal »…), un nom de ville partagé
 * (« mons » : 3 clubs) ne compte donc pas seul. Si deux clés se chevauchent dans le texte, la plus longue gagne :
 * « BC Mons Capitale » ne compte pas pour CityX Mons ni pour Mons Basketball.
 */
// Mots de noms de club trop courants seuls dans un article (prénoms, « Europe Cup », « Belgian Cats », « Euroleague Women »…)
const SOLO_STOP = new Set('dynamo women ladies europe european belgian belgium pierre louis jean paul marie martin nicolas joseph georges michel andre jacques marc vincent hubert lambert laurent gilles ghislain amand servais remy roch thomas antoine charles francois henri julien pieter peter willem'.split(' '));
export function clubTagger(clubs: { id: number; name: string; short: string; teams?: { id: number }[] }[]) {
  const toks = (x: string) => normalize(x).split(' ').filter(Boolean);
  const owners = new Map<string, Set<number>>();
  const add = (k: string, id: number) => { if (!owners.has(k)) owners.set(k, new Set()); owners.get(k)!.add(id); };
  for (const c of clubs) for (const n of new Set([c.name, c.short])) {
    const w = toks(n);
    for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= w.length; j++) add(w.slice(i, j).join(' '), c.id);
  }
  const keys = new Map<string, number>();
  // Nom partagé par plusieurs clubs : il revient au seul d'entre eux qui joue en BNXT (« Okapi Aalst » = l'équipe pro), sinon à personne
  const pro = new Set(clubs.filter((c) => c.teams?.some((t) => t.id >= 2e10)).map((c) => c.id));
  for (const [k, ids] of owners) {
    if (ids.size > 1) { const p = [...ids].filter((i) => pro.has(i)); if (p.length !== 1) continue; ids.clear(); ids.add(p[0]); }
    const w = k.split(' ');
    const own = w.filter((x) => !GENERIC.has(x) && !/^\d+$/.test(x));
    if (!own.length) continue;
    if (w.length === 1 ? k.length >= 5 && !SOLO_STOP.has(k) : k.length >= 7) keys.set(k, [...ids][0]);
  }
  // Motif tolérant : espaces multiples, « basket-ball » = « basketball » ; un mot seul doit porter une majuscule
  // dans l'article (nom propre) : « Winkel » est un club, « aan de winkel » non.
  const pat = (k: string) => k.split(' ').map((w) => w.replace(/basketball/, 'basket\\s*ball')).join('\\s+');
  const list = [...keys.keys()].sort((a, b) => b.length - a.length).map((k) => ({
    id: keys.get(k)!, first: k.split(' ')[0].slice(0, 5),
    re: k.includes(' ') ? new RegExp(`\\b${pat(k)}\\b`, 'gi') : new RegExp(`\\b(${k[0].toUpperCase()}${k.slice(1)}|${k.toUpperCase()})\\b`, 'g'),
  }));
  return (text: string): number[] => {
    // Même longueur que le texte d'origine (accents retirés, ponctuation → espace) : positions comparables
    const orig = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]/g, ' ');
    const low = orig.toLowerCase();
    const hits: { s: number; e: number; id: number }[] = [];
    for (const { id, first, re } of list) {
      if (!low.includes(first)) continue;
      re.lastIndex = 0; let m;
      while ((m = re.exec(orig))) hits.push({ s: m.index, e: m.index + m[0].length, id });
    }
    const kept = hits.filter((h) => !hits.some((o) => o.id !== h.id && o.s <= h.s && o.e >= h.e && o.e - o.s > h.e - h.s));
    return [...new Set(kept.map((h) => h.id))];
  };
}

/** Compétitions citées par un article, d'après leurs mots-clés (mot entier, accents ignorés). */
export function compTagger(comps: { id: string; kw?: string[]; not?: string[] }[]) {
  const re = (ks: string[]) => new RegExp(`\\b(${ks.map((k) => normalize(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`);
  const list = comps.filter((c) => c.kw?.length).map((c) => ({ id: c.id, re: re(c.kw!), not: c.not?.length ? re(c.not) : null }));
  // « not » : l'actu parle d'une autre compétition au nom voisin (EuroLeague Women ≠ EuroLeague, WNBA ≠ NBA)
  return (text: string) => { const t = normalize(text); return list.filter((c) => c.re.test(t) && !(c.not && c.not.test(t) && !c.re.test(t.replace(c.not, ' ')))).map((c) => c.id); };
}

/** Deux actus du même média racontent la même chose : l'un des titres reprend presque tous les mots de l'autre (ou la même photo et la moitié des mots) */
export function sameStory(a: { title: string; image?: string | null }, b: { title: string; image?: string | null }) {
  const img = (x?: string | null) => (x ? x.split('?')[0].replace(/^.*\//, '') : '');
  const w = (t: string) => new Set(normalize(t).split(' ').filter((x) => x.length > 2));
  const [x, y] = [w(a.title), w(b.title)]; const small = x.size <= y.size ? x : y, big = small === x ? y : x;
  const share = small.size ? [...small].filter((k) => big.has(k)).length / small.size : 0;
  // Une même photo d'archive peut illustrer deux sujets différents : avec la photo, il faut aussi des mots en commun
  return (small.size >= 5 && share >= 0.85) || (!!img(a.image) && img(a.image) === img(b.image) && share >= 0.5);
}

/** Mots génériques qui ne désignent ni une personne ni une équipe précise */
const TOPIC_GENERIC = new Set('basket basketball coupe high school boys girls belgique belgian league ligue finale finales dames messieurs heren video voici revivez photos images club division regionale provinciale nba euroleague eurocup bnxt players player schedule awbb time draft trade free agency playoffs saison season match game'.split(' '));
/** Noms propres d'un titre (personnes, équipes, villes) : mots à majuscule hors premier mot */
export const titleNames = (t: string) => new Set(t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Za-z0-9]+/)
  .filter((x, i) => i > 0 && x.length >= 4 && /^[A-Z][a-z]/.test(x)).map((x) => x.toLowerCase()).filter((x) => !TOPIC_GENERIC.has(x)));
/** NBA, international et basket belge national (BNXT, Cats, Lions) : la même info reprise par plusieurs médias (ou deux fois par le même avec la même photo) à quelques heures d'écart.
 *  Pas pour le régional et la Belgique, où un avant-match et un compte rendu sur les mêmes équipes sont deux infos différentes. */
type TopicItem = Pick<News, 'title' | 'image' | 'source' | 'date' | 'cat'> & { url?: string; excerpt?: string; lang?: string };
export function sameTopic(a: TopicItem, b: TopicItem) {
  const CATS = ['nba', 'international', 'belgique'];
  if (!CATS.includes(a.cat) || !CATS.includes(b.cat)) return false;
  // Résumés et fiches de matchs (« Round 9 Highlights », « … 2027-01-08 10:15 | NextGen ») : un match différent à chaque fois
  const listing = (t: string) => /highlights|\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}|nextgen/i.test(t);
  if (listing(a.title) || listing(b.title)) return false;
  if (Math.abs(Date.parse(a.date) - Date.parse(b.date)) > 48 * 3600e3) return false;
  // Une version française et une version néerlandaise (BNXT, Sporza…) servent des lecteurs différents : jamais fusionnées
  const lg = (x: TopicItem) => x.lang ?? detectLang(`${x.title} ${x.excerpt ?? ''}`, x.url ?? '');
  if (lg(a) !== lg(b)) return false;
  const na = titleNames(a.title), common = [...titleNames(b.title)].filter((x) => na.has(x)).length;
  const img = (x?: string | null) => (x ? x.split('?')[0].replace(/^.*\//, '').replace(/-\d+x\d+(?=\.\w+$)/, '') : '');
  if (a.source === b.source && common >= 1 && !!img(a.image) && img(a.image) === img(b.image)) return true;
  const w = (t: string) => new Set(normalize(t).split(' ').filter((x) => x.length > 2));
  const [x, y] = [w(a.title), w(b.title)]; const small = x.size <= y.size ? x : y, big = small === x ? y : x;
  const share = small.size ? [...small].filter((k) => big.has(k)).length / small.size : 0;
  // Basket belge : beaucoup d'avant-matchs et de comptes rendus sur les mêmes équipes, il faut des titres vraiment proches
  if (a.cat === 'belgique' || b.cat === 'belgique') return small.size >= 4 && common >= 2 && share >= 0.65 && Math.abs(Date.parse(a.date) - Date.parse(b.date)) <= 24 * 3600e3;
  return small.size >= 4 && ((common >= 2 && share >= 0.5) || (common >= 1 && share >= 0.6));
}

export function isBasketNews(n: Pick<News, 'title' | 'excerpt' | 'url'>, clubHit: (t: string) => boolean) {
  const t = `${n.title} ${n.excerpt}`;
  if (offTopic(n.title)) return false;
  if (/basket/i.test(`${t} ${n.url}`)) return true;
  return !OTHER_SPORT.test(t) && clubHit(t);
}

// Vidéos des chaînes YouTube officielles : résumés, actions, shorts — pour « Photos & vidéos ».
// Source : flux RSS de la chaîne ; s'il est indisponible (YouTube le refuse parfois aux serveurs), la page « Vidéos » de la
// chaîne. Une chaîne en panne garde ses vidéos du passage précédent (la section ne se vide jamais d'un coup).
// Que du basket : chaînes de basket, ou filtre sur les chaînes multisports. Chaînes belges en français et néerlandais.
// Titres anglais : la version française et néerlandaise que YouTube fournit (titles), quand la chaîne en propose une.
export interface Video { id: string; title: string; channel: string; date: string; cat: Cat; short: boolean; titles?: { fr?: string; nl?: string }; lang?: 'fr' | 'nl' | 'en' }
type Channel = { name: string; id: string; cat: Cat; lang: 'fr' | 'nl' | 'en'; keep?: RegExp };
const CHANNELS: Channel[] = [
  { name: 'Basketball Belgium', id: 'UCHkZCYfrR4LCY_d3M1igE5Q', cat: 'belgique', lang: 'fr' },
  { name: 'BNXT League', id: 'UC4QmIGx2Wa5_hiwlzK7HLTQ', cat: 'belgique', lang: 'en' },
  { name: 'Basketbal Vlaanderen', id: 'UCx9g4A9fJ97hkj8-2cviMUQ', cat: 'belgique', lang: 'nl' },
  { name: 'Spirou Basket', id: 'UCLoelGtxqCywSd9cPPdLxfg', cat: 'belgique', lang: 'fr' },
  { name: 'Filou Oostende', id: 'UCvoQWlTPrrwOAePrWd7vKHA', cat: 'belgique', lang: 'nl' },
  { name: 'Okapi Aalst', id: 'UCnvaL3qPl7sDItyLMoO33NA', cat: 'belgique', lang: 'nl', keep: /highlight|samenvatting|résumé|best of|top \d/i },
  { name: 'TéléMB', id: 'UCLfAmmEOrv18FLu9QfT-dgA', cat: 'regional', lang: 'fr', keep: /basket/i },
  { name: 'EuroLeague', id: 'UCGr3nR_XH9r6E5b09ZJAT9w', cat: 'international', lang: 'en' },
  { name: 'NBA', id: 'UCWJ2lWNubArHWmf3FIHbfcQ', cat: 'nba', lang: 'en' },
];
export function parseYoutube(xml: string, c: Channel): Video[] {
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const g = (re: RegExp) => unxml(re.exec(e)?.[1] ?? '');
    return { id: g(/<yt:videoId>([^<]+)/), title: g(/<title>([^<]*)/), channel: c.name, date: g(/<published>([^<]+)/), cat: c.cat, short: /\/shorts\//.test(g(/<link rel="alternate" href="([^"]+)/)), desc: g(/<media:description>([^<]*)/) };
  }).filter((v) => v.id && (!c.keep || c.keep.test(`${v.title} ${v.desc}`))).map(({ desc: _, ...v }) => v);
}
/** « il y a 3 heures », « 3 hours ago », « 3 uur geleden » → âge en secondes */
const AGE: [RegExp, number][] = [[/sec|seconde/, 1], [/min/, 60], [/hour|heure|\buur|\bh\b/, 3600], [/day|jour|dag|\bj\b/, 86400], [/week|semaine|sem/, 604800], [/month|mois|maand/, 2592000], [/year|\ban|jaar/, 31536000]];
export function ageSeconds(label: string): number | null {
  const m = /(\d+)\s*([a-zA-Zéû]+)/.exec(label.replace(/ /g, ' ')); if (!m) return null;
  const u = AGE.find(([re]) => re.test(m[2].toLowerCase())); return u ? Number(m[1]) * u[1] : null;
}
/** Vidéos de la page « Vidéos » d'une chaîne (ytInitialData), titres dans la langue demandée */
export function parseChannelPage(html: string, c: Channel, now = Date.now()): Video[] {
  const j = /var ytInitialData = (\{[\s\S]*?\});<\/script>/.exec(html)?.[1]; if (!j) return [];
  const out: Video[] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    const lv = (o as Record<string, any>).lockupViewModel;
    if (lv?.contentId && lv.metadata?.lockupMetadataViewModel) {
      const md = lv.metadata.lockupMetadataViewModel;
      const parts = (md.metadata?.contentMetadataViewModel?.metadataRows ?? []).flatMap((r: any) => r.metadataParts ?? []);
      const age = parts.map((p: any) => ageSeconds(p.accessibilityLabel ?? p.text?.content ?? '')).find((x: number | null) => x != null) ?? null;
      if (age != null) out.push({ id: lv.contentId, title: String(md.title?.content ?? ''), channel: c.name, date: new Date(now - age * 1000).toISOString(), cat: c.cat, short: false });
    }
    Object.values(o).forEach(walk);
  };
  try { walk(JSON.parse(j)); } catch { return []; }
  return out.filter((v) => v.title && (!c.keep || c.keep.test(v.title)));
}
/** Shorts de l'onglet « Shorts » (sans date sur la page : voir youtube()) */
export function parseShortsPage(html: string): { id: string; title: string }[] {
  const j = /var ytInitialData = (\{[\s\S]*?\});<\/script>/.exec(html)?.[1]; if (!j) return [];
  const out: { id: string; title: string }[] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    const s = (o as Record<string, any>).shortsLockupViewModel;
    const id = s?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId, title = s?.overlayMetadata?.primaryText?.content;
    if (id && title) out.push({ id, title: String(title) });
    Object.values(o).forEach(walk);
  };
  try { walk(JSON.parse(j)); } catch { return []; }
  return out;
}
const page = async (c: Channel, hl: string, tab = 'videos') => (await curl(`https://www.youtube.com/channel/${c.id}/${tab}?hl=${hl}&persist_hl=1`))?.html ?? '';
async function channelVideos(c: Channel, prev: Map<string, Video>): Promise<Video[]> {
  try {
    const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${c.id}`, { signal: AbortSignal.timeout(15_000) });
    if (r.ok) { const v = parseYoutube(await r.text(), c); if (v.length) return v; } // le flux contient aussi les shorts
  } catch { /* flux indisponible : pages de la chaîne */ }
  const videos = parseChannelPage(await page(c, c.lang), c);
  // Shorts (format portrait) : l'onglet ne donne pas leur date → celle de leur première apparition ici (mise à jour toutes
  // les 2 h, donc à 2 h près) ; jamais vus : échelonnés selon leur ordre sur la chaîne (du plus récent au plus ancien)
  const now = Date.now();
  // Seulement pour une chaîne active (une vidéo cette semaine) : sinon de vieux shorts passeraient pour des nouveautés
  if (!videos.some((v) => Date.parse(v.date) > now - 7 * 864e5)) return videos;
  const shorts = parseShortsPage(await page(c, c.lang, 'shorts').catch(() => '')).filter((x) => !c.keep || c.keep.test(x.title)).slice(0, 12)
    .map((x, i): Video => ({ id: x.id, title: x.title, channel: c.name, cat: c.cat, short: true, date: prev.get(x.id)?.date ?? new Date(now - i * 2 * 3600e3).toISOString() }));
  return [...videos, ...shorts];
}
export async function youtube(prev: Video[]): Promise<Video[]> {
  const out: Video[] = [];
  for (const c of CHANNELS) {
    let v = await channelVideos(c, new Map(prev.map((x) => [x.id, x]))).catch(() => [] as Video[]);
    if (!v.length) { v = prev.filter((x) => x.channel === c.name); console.log(`YouTube ${c.name} : indisponible, ${v.length} vidéo(s) gardée(s)`); }
    else if (c.lang === 'en') {
      // Titres traduits par YouTube (quand la chaîne les fournit) ; jamais un titre tronqué
      for (const hl of ['fr', 'nl'] as const) {
        const tr = new Map(parseChannelPage(await page(c, hl).catch(() => ''), { ...c, keep: undefined }).map((x) => [x.id, x.title]));
        for (const x of v) { const t = tr.get(x.id); if (t && t !== x.title && !/(\.\.\.|…)$/.test(t)) x.titles = { ...x.titles, [hl]: t }; }
      }
    }
    for (const x of v) x.lang = c.lang; // langue de la chaîne : sous-titres dans la langue de l'appli quand elle diffère
    out.push(...v);
  }
  return out.filter((v) => Date.parse(v.date) > Date.now() - 21 * 864e5).sort((a, b) => b.date.localeCompare(a.date));
}

/** Statut d'une page (après redirections) : code HTTP et adresse finale ; null si le site ne répond pas */
function httpStatus(url: string): Promise<{ code: number; final: string } | null> {
  return new Promise((res) => execFile('curl', ['-sSL', '-o', '/dev/null', '-m', '12', '-A', BROWSER_UA, '-w', '%{http_code} %{url_effective}', url], (err, out) => {
    if (err && !out) return res(null);
    const [code, final] = String(out).trim().split(' '); res({ code: Number(code), final: final ?? url });
  }));
}
/** Article retiré par le média : page introuvable (404, 410), ou redirection vers l'accueil du site. Le lien d'une actu doit
 *  toujours mener à l'article. Vérifié une fois par jour par article ; un site qui ne répond pas ou refuse les robots (403)
 *  n'est pas un lien mort. */
export function isDead(url: string, st: { code: number; final: string }) {
  if (st.code === 404 || st.code === 410) return true;
  try { const a = new URL(url), b = new URL(st.final); return a.pathname.length > 1 && (b.pathname === '/' || /^\/(fr|nl|en)\/?$/.test(b.pathname)) && a.hostname.replace(/^www\./, '') === b.hostname.replace(/^www\./, ''); } catch { return false; }
}
async function dropDead(items: News[]): Promise<News[]> {
  const day = new Date().toISOString().slice(0, 10);
  const todo = items.filter((n) => n.checked !== day && !isGoogle(n.url));
  const dead = new Set<string>();
  const q = [...todo];
  await Promise.all(Array.from({ length: 12 }, async () => {
    for (let n = q.shift(); n; n = q.shift()) {
      const st = await httpStatus(n.url);
      if (st && isDead(n.url, st)) dead.add(n.id); else if (st) n.checked = day;
    }
  }));
  if (dead.size) console.log(`liens morts écartés : ${dead.size}`);
  return items.filter((n) => !dead.has(n.id));
}

export async function run(out = 'app-data/news.json') {
  const prevFile = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
  const prev: News[] = prevFile.items ?? [];
  const all: News[] = [];
  const indexClubs = existsSync('app-data/index.json') ? JSON.parse(readFileSync('app-data/index.json', 'utf8')).clubs : [];
  const clubHit = clubMatcher(indexClubs);
  for (const f of FEEDS) {
    try {
      // fetch d'abord ; curl en secours (Mediahuis refuse le fetch de Node, ESPN lui renvoie une page vide, curl passe)
      const r = await fetch(f.url, { signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/rss+xml, application/xml' } });
      const body = r.ok ? await r.text() : '';
      const xml = /<item\b/i.test(body) ? body : (await curl(f.url, 'application/rss+xml, application/xml'))?.html;
      if (!xml) throw new Error(`${r.status}`);
      let items = parseFeed(xml, f);
      if (f.check) items = items.filter((n) => isBasketNews(n, clubHit)); all.push(...items); console.log(`${f.source} : ${items.length}`);
    } catch (e) { console.error(`${f.source} indisponible (${(e as Error).message})`); }
  }
  for (const l of ['fr', 'nl', 'en'] as const) try { const b = await bnxtNews(l); all.push(...b); console.log(`BNXT League (${l}) : ${b.length}`); } catch (e) { console.error('BNXT indisponible', l, (e as Error).message); }
  // On garde aussi les articles récents déjà connus (si une source est momentanément en panne)
  const since = Date.now() - 21 * 864e5;
  const byId = new Map<string, News>();
  const known = new Map(prev.map((n) => [n.id, n]));
  for (const n of [...all, ...prev]) {
    if (byId.has(n.id) || Date.parse(n.date) <= since || isSpam(n)) continue;
    // Déjà traité lors d'un passage précédent : on réutilise le vrai lien et l'image trouvés
    const old = known.get(n.id);
    byId.set(n.id, old ? { ...n, url: isGoogle(old.url) ? n.url : old.url, image: n.image ?? cleanImg(old.image), ...(old.checked ? { checked: old.checked } : {}) } : n);
  }
  const CAP: Record<Cat, number> = { regional: 400, belgique: 250, international: 120, nba: 120 };
  const perCat: Record<string, number> = {};
  // Plafond par rubrique ET par langue : sinon les articles anglais et français, plus nombreux, prennent toutes les places du néerlandais
  const capKey = (n: News) => `${n.cat}/${langOf(n)}`;
  let items = [...byId.values()].sort((a, b) => b.date.localeCompare(a.date)).filter((n) => (perCat[capKey(n)] = (perCat[capKey(n)] ?? 0) + 1) <= CAP[n.cat]);
  for (const n of items) n.image = cleanImg(n.image); // avatar du rédacteur, etc. → retiré avant d'aller chercher la vraie photo
  await enrich(items);
  // Un même article arrive par plusieurs chemins (flux direct, Google, Nieuwsblad = GVA = HBVL…) : un seul exemplaire, de préférence avec image
  const seen = new Map<string, News>();
  for (const n of items) {
    const k = normalize(n.title);
    const o = seen.get(k) ?? seen.get(n.url);
    if (!o) { seen.set(k, n); seen.set(n.url, n); } else if (!o.image && n.image) o.image = n.image;
  }
  for (const n of items) n.lang = langOf(n); // recalculée aussi pour les articles déjà connus ; langue connue avant de chercher les doublons
  // Même article repris sous un titre légèrement changé par le même média (même image, ou presque les mêmes mots)
  const kept: News[] = [];
  for (const n of [...new Set(seen.values())]) if (!kept.some((o) => (o.source === n.source && o.lang === n.lang && sameStory(o, n)) || sameTopic(o, n))) kept.push(n); // jamais entre deux langues (BNXT publie chaque article en FR, NL et EN avec la même photo)
  items = kept.filter((n) => n.cat !== 'regional' || !/score'n'co/i.test(n.source) && /(\.be|lavenir\.net|antennecentre\.tv|news\.google\.com)$/.test((() => { try { return new URL(n.url).hostname; } catch { return ''; } })()));
  // Rubrique d'un autre sport dans l'adresse (ex. hbvl.be/sport/voetbal/…) ; lien Google jamais résolu et sans image
  items = items.filter((n) => (n.cat !== 'regional' && n.cat !== 'belgique') || !offTopic(n.title));
  items = items.filter((n) => !/\/(sport\/)?(voetbal|football|foot|tennis|wielrennen|cyclisme|hockey|volley(bal)?|handbal|handball|golf|atletiek|athletisme|rugby|formule-1|f1|motorsport|boxe|boksen)\//i.test(n.url) && !(isGoogle(n.url) && !n.image));
  for (const n of items) n.image = cleanImg(n.image);
  for (const n of items) n.lang = langOf(n); // BNXT : langue donnée par la source
  // Kortrijk Spurs est un club belge ; en néerlandais, une « actu NBA » doit vraiment parler de basket (y compris les articles gardés des passages précédents)
  for (const n of items) if (n.cat === 'nba' && /kortrijk spurs/i.test(n.title) && !NBA.test(n.title.replace(/kortrijk spurs/gi, ''))) n.cat = 'belgique';
  items = items.filter((n) => n.cat !== 'nba' || n.lang !== 'nl' || nbaTitle('', `${n.title} ${n.excerpt}`));
  // Recherche Google aux Pays-Bas : sans les médias belges de basket, le titre doit parler de basket (veldlopen, foot, programme TV…)
  items = items.filter((n) => n.cat !== 'international' || n.lang !== 'nl' || /Sporza|HLN|HBVL|Nieuwsblad|GVA|Standaard|Focus|BNXT|basket/i.test(n.source) || basketTitle('', `${n.title} ${n.excerpt}`));
  // « basketball Belgium » en anglais remonte aussi politique, foot et lycées américains : le titre doit parler de basket ET de la Belgique (ou d'un de ses clubs)
  items = items.filter((n) => n.cat !== 'belgique' || n.lang !== 'en' || n.source === 'BNXT League' || clubHit(n.title) || (basketTitle('', n.title) && BE.test(`${n.title} ${n.excerpt}`)));
  for (const n of items) delete n.hint;
  await frameCheck(items);
  items = await dropDead(items);
  // NBA et international : au plus 60 articles par langue, pour qu'une langue très active n'écrase pas les autres
  const perLang: Record<string, number> = {};
  items = items.filter((n) => n.cat === 'belgique' || n.cat === 'regional' || (perLang[`${n.cat}/${n.lang}`] = (perLang[`${n.cat}/${n.lang}`] ?? 0) + 1) <= 60);
  // Clubs cités (pour le fil de chaque club)
  const compsFile = 'app-data/competitions.json';
  if (existsSync(compsFile)) { const tagC = compTagger(JSON.parse(readFileSync(compsFile, 'utf8'))); for (const n of items) { const c = tagC(`${n.title} ${n.excerpt}`); if (c.length) n.comps = c; else delete n.comps; } }
  if (indexClubs.length) { const tag = clubTagger(indexClubs); for (const n of items) { const c = tag(`${n.title} ${n.excerpt}`); if (c.length) n.clubs = c; else delete n.clubs; } }
  mkdirSync(out.replace(/\/[^/]+$/, ''), { recursive: true });
  const videos = await youtube(prevFile.videos ?? []).catch((e) => { console.error('YouTube indisponible', (e as Error).message); return (prevFile.videos ?? []) as Video[]; });
  writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(), items, videos }));
  console.log(`vidéos : ${videos.length}`);
  console.log(`news.json : ${items.length} articles (${['belgique', 'regional', 'international', 'nba'].map((c) => `${c} ${items.filter((i) => i.cat === c).length}`).join(', ')})`);
}
if (import.meta.url === `file://${process.argv[1]}`) run().catch((e) => { console.error(e); process.exit(1); });
