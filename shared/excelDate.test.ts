import { expect, it } from 'vitest';
// Dates Excel : numéro de série → AAAA-MM-JJ (le fichier du coach avait 46355 = 29/11/2026)
import { excelDate, isDateFormat } from './excelDate';
it('x', () => { expect(excelDate(46355)).toBe('2026-11-29'); expect(excelDate(46327)).toBe('2026-11-01'); expect(isDateFormat(14)).toBe(true); expect(isDateFormat(164, '0.0')).toBe(false); expect(isDateFormat(165, 'dd/mm/yyyy')).toBe(true); expect(isDateFormat(9)).toBe(false); });
