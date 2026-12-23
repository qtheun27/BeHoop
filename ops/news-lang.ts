// Langue d'origine des actus (FR · NL · EN) : l'appli montre à chacun les articles écrits dans sa langue.
// Pas de traduction : chaque langue a ses propres sources (voir FEEDS dans news.ts).

export type Lang = 'fr' | 'nl' | 'en';
export const LANGS: Lang[] = ['fr', 'nl', 'en'];

// Mots courants propres à une seule des trois langues : ceux qui existent aussi dans une autre (« de », « en », « is », « over », « met », « on »…) trompent le tri
const w = (s: string) => new Set(s.split(' '));
const WORDS: Record<Lang, Set<string>> = {
  fr: w("le la les des du une un est pour avec dans sur et au aux qui que pas son sa ses face apres contre victoire victoires defaite defaites equipe equipes joueur joueurs match matchs saison jeunes entraineur sans plus tres nouveau nouvelle premier premiere encore toujours deja entre chez leur leurs cette ces ce il elle ils nous vous mais ou donc comme quand sont ete etre fait blesse gagne remporte bat battu s'impose prolonge transfert titre classement tirage coupe feminin feminine programme resultats selon soir nuit bilan recrue signe"),
  nl: w("het een van op voor niet zijn naar bij ook die dat wint winnen won tegen nog tot uit wordt werd geen maar als hun door te zich haar wil heeft hebben zege zeges nederlaag ploeg krijgt krijgen compleet samenvatting uitslagen uitslag hoogtepunten wedstrijd wedstrijden gerelateerde klopt kloppen verliest verlengt verlengen scoort speelt spelers speler basketbal seizoen eerste tweede derde na trekt keert terug leidt leiden blijft blijven nieuwe jaar opnieuw zonder waar deze coacht vertrekt tekent sluit gaat komt moet weer sterk amerikaanse belgische sporten wacht geopend deel aan namen"),
  en: w("the of and with to at by from that his her after against wins game games season as be are has have how why what who will their its into trade rumor rumors live scores highlights schedule roster report preview race past first ninth lead leads over players player beat beats steer thriller round breaks record records multiple boys girls year years more than discusses under former about could would won't says said out in on for is women's men's"),
};
/** Sites qui n'écrivent que dans une langue : elle fait foi, quel que soit le titre */
const ONE: Record<Lang, RegExp> = {
  nl: /(^|\.)((hln|nieuwsblad|hbvl|gva|standaard|sporza|tvl|robtv|focus-wtv|tvoost|ringtv|kw|atv|avs|rtv)\.be|lokaalnieuws\.online)$|\.nl$|^nl\./,
  fr: /(^|\.)((sudinfo|lameuse|lanouvellegazette|laprovince|nordeclair|lacapitale|lesoir|dhnet|lalibre|rtl|rtbf|telemb|matele|canalzoom|notele|tvlux|rtc|tvcom|canalc|vedia|qu4tre|telepro|awbb)\.be|lavenir\.net|antennecentre\.tv|(basketusa|basketsession)\.com)$|\.fr$/,
  en: /(^|\.)(espn|cbssports|eurohoops|basketnews|euroleaguebasketball|sportando|usab|footboom1)\.[a-z]+$|\.(co\.uk|com\.au|com\.ph)$|^sports\.yahoo\.com$/,
};
/** Langue d'un article : celle du site s'il n'en a qu'une, sinon ses mots courants (titre + accroche), sinon la langue du flux
 *  d'où il vient (hint). Rien de tout cela : français pour un site belge, anglais ailleurs — jamais « français » par défaut
 *  pour un site étranger. */
export function detectLang(text: string, url = '', hint?: Lang): Lang {
  let host = ''; try { host = new URL(url).hostname; } catch { /* pas d'adresse */ }
  if (/bnxtleague\.com$/.test(host)) { const l = /bnxtleague\.com\/(fr|nl|en)\//.exec(url)?.[1]; if (l) return l as Lang; }
  const one = LANGS.find((l) => ONE[l].test(host)); if (one) return one;
  const words = text.toLowerCase().replace(/’/g, "'").normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z']+/);
  // « s'impose », « l'équipe », « d'Anvers » : tournures françaises
  const score = (l: Lang) => words.filter((x) => WORDS[l].has(x) || (l === 'fr' && /^(l|d|qu|n|j|c)'[a-z]/.test(x))).length;
  const s = LANGS.map((l) => [l, score(l)] as const).sort((a, b) => b[1] - a[1]);
  if (s[0][1] > s[1][1]) return s[0][0];
  const tied = s.filter((x) => x[1] === s[0][1]).map((x) => x[0]);
  if (hint && tied.includes(hint)) return hint;
  const home: Lang = !host || /\.be$/.test(host) ? 'fr' : 'en';
  return tied.includes(home) ? home : tied[0];
}
