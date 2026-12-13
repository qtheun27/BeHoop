// Heure de Belgique (Europe/Brussels) : UTC+1 en hiver, UTC+2 en été, changement d'heure compris.
/** Instant (ms) d'une date et heure locales belges : « 2026-12-13 », « 15:00 » */
export function brusselsMs(date: string, time = '00:00'): number {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
  const naive = Date.UTC(y, mo - 1, d, h || 0, mi || 0);
  // décalage de Bruxelles à cet instant (deux passes pour la nuit du changement d'heure)
  const off = (ms: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms; };
  let t = naive - off(naive); t = naive - off(t);
  return t;
}
/** Moment d'un résultat : fin du match (début + 2 h), jamais dans le futur */
export const resultMs = (date: string, time: string | undefined, now = Date.now()) => Math.min(brusselsMs(date, time || '20:00') + 2 * 3600e3, now);
