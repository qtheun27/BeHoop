// Dates Excel : stockées comme numéros de série (jours depuis le 30/12/1899) avec un format de date sur la cellule.
// Fonctions pures, testées dans excelDate.test.ts.

/** Formats de date Excel : intégrés (14-22, 27-36, 45-47, 50-58) ou personnalisés avec j / m / a (hors texte entre guillemets) */
export function isDateFormat(id: number, code?: string) {
  if ((id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)) return true;
  if (!code) return false;
  const c = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return /[dmyjaDMYJA]/.test(c) && !/^[0#.,%\s]*$/.test(c);
}
/** Numéro de série Excel → AAAA-MM-JJ (calendrier 1900, ou 1904 pour certains fichiers Mac) */
export function excelDate(serial: number, d1904 = false) {
  const ms = Math.round((serial + (d1904 ? 1462 : 0)) * 864e5) + Date.UTC(1899, 11, 30);
  return new Date(ms).toISOString().slice(0, 10);
}
