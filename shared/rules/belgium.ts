// Règles de jeu des catégories en Belgique, par fédération : base de connaissances BeHoop (constats, seuils, plus tard l'assistant IA).
// Uniquement des textes officiels de la saison 2026-2027 ; une règle non trouvée reste null (jamais devinée).
// Partout où une fédération ne précise rien, le code de jeu FIBA s'applique (AWBB : partie Compétitions 2026-2027 ; idem Basketbal Vlaanderen).
//
// Sources (lues le 8 décembre 2026) :
// - AWBB_U12  : AWBB, « Adaptations du code de jeu FIBA – catégorie U12 », 2026-2027 — awbb.be/wp-content/uploads/2026/06/Code-de-jeu-U12.pdf
// - AWBB_U14  : AWBB, « Adaptations du code de jeu FIBA – catégorie U14 », 2026-2027 — awbb.be/wp-content/uploads/2026/06/Code-de-jeu-U14.pdf
// - AWBB_MINI : AWBB, page « Formes de jeux du mini-basket » (U6-U10) — awbb.be/formes-de-jeux-du-mini-basket/ (page non datée, image de 2017 : à confirmer)
// - AWBB_PC   : AWBB, ROI partie Compétitions 2026-2027 (formes : U12 5c5, U9-U10 4c4, U6-U8 3&3 ; FIBA par défaut)
// - VBL_U8 / VBL_U10 / VBL_U12 / VBL_U14 : Basketbal Vlaanderen, « Spelregels U8 / U10 / U12 / U14 2026-2027 »
//   basketbal.vlaanderen/documenten/Minibasketbal/Spelregels-U…-2026-2027.pdf (U14 : tous les niveaux de Basketbal Vlaanderen ;
//   les équipes du tour final national reçoivent des règles propres « niveau 1A »)
// Championnat, coupe et niveaux (vérifié dans ces textes) :
// - VBL U14 : mêmes règles « à tous les niveaux de Basketbal Vlaanderen, championnat comme coupe » ; seul le tour final national
//   (« niveau 1A ») a des règles propres, envoyées aux équipes qualifiées (non publiées : inconnues ici).
// - AWBB U12 : prolongation seulement en Coupes AWBB et de Province ; 4×8 min sauf projet U12 interprovincial (4×10 min).
// - AWBB U14 : l'affiche 2026-2027 ne distingue pas provincial et régional. Le 2e tour national des jeunes (séries Gold) n'a pas
//   de code de jeu publié ici : pour ces matchs, ces règles ne sont pas garanties.
// Ces différences ne touchent pas aux règles utiles aux stats (écrans, tir à 3 points, zone, fautes d'équipe).
// - VBL_CLINIC : Basketbal Vlaanderen, « Clinic Screening » des arbitres, 19/03/2026 — basketbal.vlaanderen/documenten/Officials/Clinic-Screening.pdf :
//   « U16 en ouder : idem als bij seniors ; U14 nationaal : enkel on-ball screens ; U14 niet-nationaal : geen screens toegelaten – wel handoffs ».
// - AWBB_LUX  : Comité provincial AWBB Luxembourg, « 2627 Organisation championnats » — basketlux.be/news/2627-organisation-championnats/ :
//   ballon n° 7 seniors, U21, U18G, U16G ; n° 6 dès U16F (dames) ; n° 5 U14G, U14F, U12 ; ballon rouge AWBB en 4c4, jaune AWBB en 3&3 ;
//   tir à 3 points : oui sur grands panneaux et en U12, non sur les autres petits panneaux.
// - AWBB_AGE  : AWBB, AG 21/03/2026 doc. 13 « Catégories d'âge saison 2026-2027 » : U21G 2006-2008, U18G 2009-2010, U16 2011-2012,
//   U14 2013-2014, U19F 2008-2010, U12 2015-2016, U10 2017, U9 2018, U8 2019, U7 2020, U6 2021.
// - FIBA      : règles officielles FIBA (anneau 3,05 m ; ballon taille 7 hommes, taille 6 femmes ; 24 s ; zone permise)

export type Fed = 'AWBB' | 'VBL';
export interface CatRules {
  fed: Fed | null;
  /** forme de jeu */ format: '3c3' | '4c4' | '5c5';
  /** hauteur de l'anneau (m) */ rim: number;
  /** taille du ballon ; null si non précisé (ou selon garçons/filles, voir ballOf) */ ball: number | null;
  /** tir à 3 points compté 3 points */ threes: boolean | null;
  /** valeur d'un lancer franc réussi ; null si pas de lancer franc */ ftPts: number | null;
  /** règle des 24 secondes */ shotClock: boolean | null;
  /** écrans : tous / seulement sur le porteur du ballon / aucun */ screens: 'all' | 'ball' | 'none' | null;
  /** défense de zone permise */ zone: boolean | null;
  /** prise à 2 (trap) : oui / seulement en zone arrière / non */ traps: boolean | 'back' | null;
  /** fautes d'équipe (lancers francs dès la 5e faute d'équipe du quart-temps) */ teamFouls: boolean | null;
  /** source (clé de la liste ci-dessus) et saison du texte */ src: string; season: string;
}

const FIBA: Omit<CatRules, 'fed' | 'src' | 'season'> = { format: '5c5', rim: 3.05, ball: null, threes: true, ftPts: 1, shotClock: true, screens: 'all', zone: true, traps: true, teamFouls: true };
const S = '2026-2027';

/** Règles d'une catégorie d'âge (U12 → 12, seniors → 99). fed null : règles communes seulement. national : tour national des jeunes. */
export function rulesFor(fed: Fed | null, age: number | null, national = false): CatRules | null {
  if (age === null) return null;
  if (age >= 15) return { ...FIBA, fed, src: 'FIBA', season: S };
  if (fed === 'AWBB') {
    if (age >= 13) return { ...FIBA, fed, ball: 5, screens: 'ball', zone: false, traps: true, src: 'AWBB_U14', season: S };
    if (age >= 11) return { fed, format: '5c5', rim: 2.6, ball: 5, threes: true, ftPts: 1, shotClock: true, screens: 'none', zone: false, traps: 'back', teamFouls: true, src: 'AWBB_U12', season: S };
    if (age >= 9) return { fed, format: '4c4', rim: 2.6, ball: null, threes: false, ftPts: 2, shotClock: false, screens: 'none', zone: false, traps: false, teamFouls: false, src: 'AWBB_MINI', season: 'page non datée' };
    return { fed, format: '3c3', rim: 2.6, ball: null, threes: false, ftPts: null, shotClock: false, screens: null, zone: null, traps: null, teamFouls: null, src: 'AWBB_MINI', season: 'page non datée' };
  }
  if (fed === 'VBL') {
    if (age >= 13) return { ...FIBA, fed, ball: 5, screens: national ? 'ball' : 'none', zone: false, traps: false, src: national ? 'VBL_CLINIC' : 'VBL_U14', season: S };
    if (age >= 11) return { fed, format: '5c5', rim: 2.6, ball: 5, threes: false, ftPts: 1, shotClock: false, screens: 'none', zone: false, traps: null, teamFouls: true, src: 'VBL_U12', season: S };
    if (age >= 9) return { fed, format: '4c4', rim: 2.6, ball: 5, threes: false, ftPts: 1, shotClock: false, screens: 'none', zone: false, traps: null, teamFouls: false, src: 'VBL_U10', season: S };
    return { fed, format: '3c3', rim: 2.6, ball: 4, threes: false, ftPts: null, shotClock: false, screens: null, zone: false, traps: null, teamFouls: false, src: 'VBL_U8', season: S };
  }
  // Fédération inconnue : seul ce qui est commun aux deux
  if (age >= 13) return { ...FIBA, fed, ball: 5, screens: null, zone: false, traps: null, src: 'AWBB_U14+VBL_U14', season: S };
  return { fed, format: age >= 11 ? '5c5' : age >= 9 ? '4c4' : '3c3', rim: 2.6, ball: null, threes: null, ftPts: null, shotClock: null, screens: 'none', zone: false, traps: null, teamFouls: null, src: 'AWBB+VBL', season: S };
}
/** Taille du ballon : règle de la catégorie, sinon 7 garçons / 6 filles (FIBA ; AWBB_LUX : U16G n° 7, U16F n° 6) — pas pour le mini-basket AWBB (ballons rouge 4c4 / jaune 3&3) */
export const ballOf = (r: CatRules, f: boolean) => r.ball ?? (f ? 6 : 7);
