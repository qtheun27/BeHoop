import { describe, it, expect, vi } from 'vitest';
import { classify, pageImage, clubMatcher, isBasketNews, clubTagger, compTagger, isSpam, cleanImg, frameAllowed, sameStory, sameTopic, parseFeed, offTopic, langOf } from '../news';
import { detectLang } from '../news-lang';
describe('classement des actualités', () => {
  it.each([
    ['Droomaffiche voor Basket Willebroek: tweedeklasser krijgt in beker bezoek', 'belgique'],
    ['Belgian Cats komen op 12 november opnieuw in actie na het WK', 'international'],
    ['BNXT League : Louvain impose ses vues à Courtrai', 'belgique'],
    ['Pourquoi vous ne devez pas rater les Finales WNBA', 'nba'],
    ['Les Knicks sacrifient Bruce Brown pour garder James Wiseman', 'nba'],
    ['EuroBasket 2027 : la Belgique connaît ses adversaires', 'international'],
  ])('%s → %s', (t, c) => expect(classify(t, 'auto', 'Sporza')).toBe(c));
});

describe("image d'aperçu des articles", () => {
  it('lit og:image, quel que soit l’ordre des attributs', () => {
    expect(pageImage('<meta content="/img/a.jpg" property="og:image">', 'https://site.be/art/1')).toBe('https://site.be/img/a.jpg');
    expect(pageImage('<meta name="twitter:image" content="https://cdn.be/b.jpg?w=1&amp;h=2"/>', 'https://site.be')).toBe('https://cdn.be/b.jpg?w=1&h=2');
  });
  it('ignore les logos génériques du site', () => {
    expect(pageImage('<meta property="og:image" content="https://site.be/logoSeo.svg">', 'https://site.be')).toBeNull();
    expect(pageImage('<meta property="og:image" content="https://site.be/1638_sudinfo_opengraph.png">', 'https://site.be')).toBeNull();
  });
});

describe('actus régionales : uniquement le basket', () => {
  const hit = clubMatcher([{ name: 'Okapi Aalst', short: 'Okapi Aalst' }, { name: 'BC Pelt', short: 'Pelt' }]);
  const n = (title: string) => ({ title, excerpt: '', url: 'https://news.google.com/x' });
  it.each([
    ['Basket | Les U18 d’Orp Jauche font sensation', true],
    ['Okapi Aalst wint met 79-94 tegen Kangoeroes Mechelen', true],
    ['Noorderhart in Pelt investeert 26,7 miljoen euro', false],
    ['FOOT - P2B : Mesvin sort vainqueur du derby', false],
    ['Jeremy Sperolini, l’entraîneur de Luttre en P2A qui boxe pour souffler : « évacuer la pression du basket »', false],
    ['Bonne nouvelle pour Vincent Kompany et le Bayern Munich : le Ballon d’or Harry Kane prolongé', false],
    ['"Ils se moquent de moi au basket" : comment réagir face au harcèlement ?', false],
    ['Ligue des Champions de basket - Anvers tombe en Finlande', true],
  ])('%s → %s', (t, ok) => expect(isBasketNews(n(t), hit)).toBe(ok));
});

describe('clubs cités par une actu', () => {
  const clubs = [
    { id: 1, name: 'Mons Basketball', short: 'Mons Basketball' }, { id: 2, name: 'CityX Mons', short: 'CityX Mons' },
    { id: 3, name: 'BC Mons Capitale', short: 'BC Mons Capitale' }, { id: 4, name: 'Wibac BBC Sint-Eloois-Winkel', short: 'Wibac BBC Sint-Eloois-Winkel' },
    { id: 5, name: 'Partena Professional Okapi Aalst', short: 'Okapi Aalst', teams: [{ id: 20000000557 }] },
    { id: 6, name: 'Partena Professional DBC Okapi Aalst', short: 'DBC Okapi Aalst', teams: [{ id: 1 }] },
  ];
  const tag = clubTagger(clubs);
  it.each([
    ['Le BC Mons-Capitale sort la copie parfaite à Haneffe', [3]],
    ['Mons Basket-ball est sur la bonne voie face à Estaimpuis', [1]],
    ['Du mieux pour CityX Mons face au champion', [2]],
    ['Antwerp wint in Mons: “Maar er is nog veel werk aan de winkel”', []],
    ['ZZ Leiden smeert Okapi Aalst eerste nederlaag aan', [5]],
  ])('%s → %j', (t, ids) => expect(tag(t as string).sort()).toEqual(ids));
});

describe('langue des actus', () => {
  it.each([
    ['Le BC Mons-Capitale sort la copie parfaite à Haneffe en Régionale 2 dames', 'fr'],
    ['Okapi Aalst wint met 79-94 tegen Kangoeroes Mechelen', 'nl'],
    ['KD fires back at Mat Ishbia for framing of Suns tenure', 'en'],
  ])('%s → %s', (t, l) => expect(detectLang(t)).toBe(l));
  it('sans mot courant : la langue du site', () => expect(detectLang('Antwerp Giants verpletteren Den Bosch: 86-125', 'https://www.hln.be/sport/x')).toBe('nl'));
});

describe('compétitions citées par une actu', () => {
  const tag = compTagger([{ id: 'bnxt', kw: ['bnxt'] }, { id: 'nba', kw: ['nba'] }, { id: 'beker-heren', kw: ['coupe de belgique', 'beker van belgië'] }, { id: 's1' }]);
  it.each([
    ['BNXT League : Louvain impose ses vues à Courtrai', ['bnxt']],
    ['Droomaffiche in de Beker van België voor Willebroek', ['beker-heren']],
    ['Wembanyama, la NBA à ses pieds', ['nba']],
    ['Le BC Hannut signe un mini-hold-up', []],
  ])('%s → %j', (t, ids) => expect(tag(t as string)).toEqual(ids));
});

describe('compTagger : compétitions au nom voisin', () => {
  const tag = compTagger([{ id: 'euroleague', kw: ['euroleague'], not: ['euroleague women'] }, { id: 'elw', kw: ['euroleague women'] }, { id: 'nba', kw: ['nba'], not: ['wnba'] }]);
  it('EuroLeague Women n’est pas l’EuroLeague', () => expect(tag('Castors Braine en EuroLeague Women')).toEqual(['elw']));
  it('les deux cités : les deux repérés', () => expect(tag('EuroLeague : le Real gagne ; en EuroLeague Women, Mechelen aussi')).toEqual(['euroleague', 'elw']));
  it('WNBA n’est pas la NBA', () => expect(tag('Finale WNBA : Atlanta égalise')).toEqual([]));
});

describe('spam et images', () => {
  it('écarte les faux streams, paris et casinos ; garde les vraies actus', () => {
    expect(isSpam({ title: '【LIVESTREAMS】FREE]Olympiacos Piraeus vs FC Barcelona Live Free Euroleague Basketball', source: 'Universidad de Córdoba (UCO)', url: 'https://news.google.com/x' })).toBe(true);
    expect(isSpam({ title: 'HERE’S!* WAY TO WATCH Hapoel Tel Aviv vs Panathinaikos LIVE STREAMS', source: 'X', url: 'https://x.y' })).toBe(true);
    expect(isSpam({ title: 'NBA – Portland en Camara verliezen laatste oefenduel', source: 'Golden Palace News', url: 'https://www.goldenpalacenews.be/nl/x' })).toBe(true);
    expect(isSpam({ title: 'Brussels vs BC Oostende scores & predictions', source: 'Sofascore', url: 'https://www.sofascore.com/x' })).toBe(true);
    expect(isSpam({ title: 'Mons Basket-ball est sur la bonne voie !', source: 'Sudinfo', url: 'https://www.sudinfo.be/x' })).toBe(false);
    expect(isSpam({ title: 'Les Spurs vont reprendre sans Tobias Harris', source: 'BasketUSA', url: 'https://www.basketusa.com/x' })).toBe(false);
    // Paris sportifs : retirés ; « pari » au sens figuré : gardé
    const u = { source: 'BasketUSA', url: 'https://www.basketusa.com/x' };
    for (const title of ['Pronostics NBA du 21 octobre : nos paris pour la soirée', 'Lakers – Warriors : paris joueurs, état des blessures et pronostic',
      'Code promo Unibet BASKET110 : Detroit à 1,93 pour Pistons-Celtics', 'Comment parier sur le basket ?', 'MMBets: the Mavericks are interesting', 'Les pronos de la rédac'])
      expect(isSpam({ title, ...u })).toBe(true);
    expect(isSpam({ title: 'Antwerp Giants pakken tweede zege', source: 'Circus Daily', url: 'https://x.y' })).toBe(true);
    expect(isSpam({ title: 'LeBron James aux Sixers, un dernier pari pour un nouveau titre', ...u })).toBe(false);
    expect(isSpam({ title: 'Ryan Conwell, le dernier pari du Heat', ...u })).toBe(false);
  });
  it('liens d’image : entités décodées (même deux fois), https', () => {
    expect(cleanImg('https://www.dhnet.be/resizer/v2/A.jpg?auth=1&amp;amp;smart=true&amp;width=1200')).toBe('https://www.dhnet.be/resizer/v2/A.jpg?auth=1&smart=true&width=1200');
    expect(cleanImg('//cdn.x/y.jpg')).toBe('https://cdn.x/y.jpg');
    expect(cleanImg('https://secure.gravatar.com/avatar/fb02')).toBeNull();
    expect(cleanImg('javascript:alert(1)')).toBeNull();
  });
  it('image de la page : JSON-LD et première grande image si pas d’og:image', () => {
    expect(pageImage('<script type="application/ld+json">{"image":{"@type":"ImageObject","url":"https://a.b/photo.jpg"}}</script>', 'https://a.b/')).toBe('https://a.b/photo.jpg');
    expect(pageImage('<article><img src="/logo.png"><img src="/uploads/2026/match.jpg"></article>', 'https://a.b/n/1')).toBe('https://a.b/uploads/2026/match.jpg');
  });
  it('lecteur intégré : on respecte toujours l’interdiction d’affichage dans un cadre', () => {
    expect(frameAllowed(200, null, null)).toBe(true);
    expect(frameAllowed(200, 'SAMEORIGIN', null)).toBe(false);
    expect(frameAllowed(200, 'DENY', null)).toBe(false);
    expect(frameAllowed(200, null, "default-src 'self'; frame-ancestors 'self' *.cbssports.com")).toBe(false);
    expect(frameAllowed(200, null, "frame-ancestors *")).toBe(true);
    expect(frameAllowed(200, null, "upgrade-insecure-requests")).toBe(true);
    expect(frameAllowed(403, 'SAMEORIGIN', null)).toBe(false);
    expect(frameAllowed(403, null, null)).toBeNull(); // vérification impossible : l'appli essaie, le navigateur tranche
  });
});

describe('avatar du rédacteur', () => {
  it('pas une photo d’article', () => expect(cleanImg('https://www.basketsession.com/statics/uploads/2024/04/avatar.png')).toBeNull());
});

describe('actus en double', () => {
  it('même média, titre retouché ou même photo', () => {
    expect(sameStory({ title: 'BASKET - Thierry Wilquin écarté après 37 ans : « Ce club n’est plus vraiment le mien »' }, { title: 'BASKET - Thierry Wilquin : « Ce club n’est plus vraiment le mien »' })).toBe(true);
    expect(sameStory({ title: 'Wilquin quitte Mons après 37 ans', image: 'https://x.be/a/still001.jpeg?itok=1' }, { title: 'Wilquin quitte Mons : « fin »', image: 'https://x.be/b/still001.jpeg?itok=2' })).toBe(true);
    expect(sameStory({ title: 'Charleroi voudra enchaîner en D1 de basket' }, { title: 'Charleroi en déplacement à Bruxelles en D1 de basket' })).toBe(false);
  });
  it('NBA / international : même info chez plusieurs médias ou deux fois avec la même photo', () => {
    const n = (title: string, source: string, image: string | null = null, cat: any = 'nba', date = '2026-12-10T08:00:00Z') => ({ title, source, image, cat, date });
    expect(sameTopic(n('Jalen Brunson élu sportif de l’année : Time couronne le héros des Knicks', 'Basketsession'), n('Jalen Brunson désigné sportif de l’année 2026 par « TIME »', 'BasketUSA'))).toBe(true);
    expect(sameTopic(n('Les Sacramento Kings s’intéresseraient à Julius Randle', 'Basketsession', 'https://b.com/u/RANDLE-1811-640x332.jpg'),
      n('Julius Randle bientôt transféré d’un cancre à un autre ?', 'Basketsession', 'https://b.com/u/RANDLE-1811.jpg'))).toBe(true);
    // deux résumés de matchs différents, le régional et des infos trop éloignées dans le temps restent séparés
    expect(sameTopic(n('Hapoel Jerusalem-Cedevita Ljubljana | Round 9 Highlights | EuroCup', 'Euroleague', null, 'international'), n('La Laguna Tenerife - London Lions | Round 9 Highlights | EuroCup', 'Euroleague', null, 'international'))).toBe(false);
    expect(sameTopic(n('Basket : Enghien s’est promené à Flénu-Frameries', 'Sudinfo', null, 'regional'), n('Basket : Enghien se rend à Flénu-Frameries', 'Sudinfo', null, 'regional'))).toBe(false);
    expect(sameTopic(n('Jalen Brunson élu sportif de l’année', 'A'), n('Jalen Brunson élu sportif de l’année', 'B', null, 'nba', '2026-12-05T08:00:00Z'))).toBe(false);
    expect(sameTopic(n('Les Lakers battent les Jazz', 'A'), n('Les Celtics battent les Spurs', 'B'))).toBe(false);
  });
  it('basket belge : doublons proches fusionnés, versions de langues différentes jamais', () => {
    const n = (title: string, source: string, date = '2026-12-09T18:00:00Z') => ({ title, source, image: null, cat: 'belgique' as const, date });
    expect(sameTopic(n('Axel Hervelle se confie sur le bon début de saison du Spirou Charleroi : « Nous avons encore une marge de progression de 25 à 30 % »', "L'Avenir"),
      n('Axel Hervelle s’exprime sur le début de saison encourageant du Spirou : « Nous avons encore une marge de progression de 25 à 30 % »', 'DH'))).toBe(true);
    expect(sameTopic({ ...n('Landstede Hammers troeft Donar opnieuw af', 'BNXT League'), lang: 'nl' }, { ...n('Landstede Hammers get the better of Donar once again', 'BNXT League'), lang: 'en' })).toBe(false);
    expect(sameTopic(n('Antwerp Giants moet met gehavende kern naar Leuven Bears: “Maar er is nog veel kwaliteit aanwezig”', 'Nieuwsblad'), n('Antwerp Giants verslikken zich in Leuven: 86-82', 'Sporza'))).toBe(false);
  });
  it('autres sujets écartés : foot, lycées du Wisconsin', () => {
    expect(offTopic('Amper 15 tot 18 jaar oud: zes tieners opgepakt voor ontvoeringsplan Real Madrid-ster Kylian Mbappé')).toBe(true);
    expect(offTopic('Griffin Knight Takes Lead for Cedar Grove-Belgium Basketball')).toBe(true);
    expect(offTopic('Real Madrid wint de Euroleague-topper tegen Fenerbahçe')).toBe(false);
  });
  it('Kortrijk Spurs reste du basket belge', () => {
    expect(classify('Kortrijk Spurs plaatst zich na 98-106 in cupthriller', 'auto', 'HBVL')).not.toBe('nba');
    expect(classify('Wembanyama loodst Spurs naar NBA Cup-finale', 'auto', 'Sporza')).toBe('nba');
  });
  it('flux Atom (Sporza)', () => {
    const xml = '<feed><entry><title type="text">Wembanyama loodst San Antonio naar NBA Cup-finale</title><id>x</id><published>2026-12-09T18:25:12.645Z</published><vrtns:nstag>basketbal|NBA</vrtns:nstag><link href="https://sporza.be/nl/2026/12/09/wemby~1/" rel="alternate" type="text/html"></link><link href="https://images.vrt.be/w/a.png" rel="enclosure" type="image/jpeg"></link></entry></feed>';
    vi.useFakeTimers({ now: new Date('2026-12-10T12:00:00Z') }); // les articles trop anciens sont écartés
    const [a] = parseFeed(xml, { source: 'Sporza', url: '', cat: 'auto' } as any); vi.useRealTimers();
    expect(a.url).toBe('https://sporza.be/nl/2026/12/09/wemby~1/');
    expect(a.image).toBe('https://images.vrt.be/w/a.png');
    expect(a.date).toBe('2026-12-09T18:25:12.645Z');
    expect(a.cat).toBe('nba');
  });
});

describe('langue des actus : un site étranger ne finit jamais dans le fil français', () => {
  const l = (t: string, u: string, h?: 'fr' | 'nl' | 'en') => detectLang(t, u, h);
  it('titres sans mot courant (vus dans le fil français le 23/12/2026)', () => {
    expect(l("Las Vegas krijgt NBA-team, kwartet Amerikaanse sporten in 'Sin City' compleet", 'https://nos.nl/artikel/1')).toBe('nl');
    expect(l('Besiktas Fuzul - Fenerbahçe Tarfin Live - EuroLeague: Basketball Scores & Highlights - 22/12/2026', 'https://www.tntsports.co.uk/x')).toBe('en');
    expect(l('Lakers Wembanyama', 'https://example.com/a')).toBe('en'); expect(l('Lakers Wembanyama', 'https://example.com/a', 'nl')).toBe('nl');
    expect(l('Checking in on over 30 former Iowa State basketball players competing overseas', 'https://sports.yahoo.com/a')).toBe('en');
  });
  it('le français reste le français', () => {
    for (const [t, u] of [["L’ASVEL n’y arrive toujours pas en Euroleague et c’est déprimant", 'https://www.basketsession.com/a'], ['BASKET (P2B) : Quaregnon - Colfontaine 76-91', 'https://www.telemb.be/a'], ['Basket : Mons', 'https://media-local.be/a'], ["Spirou Charleroi s'impose à Courtrai", 'https://example.com/a'], ['Round 3 : résumé', 'https://bnxtleague.com/fr/newsvideo/a']]) expect(l(t, u), t).toBe('fr');
  });
  it('article déjà connu et mal classé : corrigé au passage suivant', () => { expect(langOf({ title: 'Devastating Utah Jazz trade rumor', excerpt: '', url: 'https://sports.yahoo.com/a', lang: 'fr' })).toBe('en'); });
  it('scores en direct, fiches et effectifs ne sont pas des articles', () => {
    const x = (title: string, url = 'https://x.com/a') => isSpam({ title, source: 'X', url });
    expect(x('Besiktas - Club Deportivo Baskonia Live - EuroLeague: Basketball Scores & Highlights - 15/01/2027')).toBe(true); expect(x('UCAM Murcia 2016–17 roster')).toBe(true); expect(x('Greensboro Swarm vs San Diego Clippers 19/12/2026')).toBe(true); expect(x('Andrei Szabo', 'https://www.euroleaguebasketball.net/a')).toBe(true);
    expect(x('Kennedy, Schumacher steer Lietkabelis past Balkan in thriller')).toBe(false); expect(x('Programme du soir | Pour fêter ses 20 ans, Cooper Flagg s’invite chez les Warriors')).toBe(false);
  });
});
