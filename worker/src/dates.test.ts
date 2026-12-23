import { describe, expect, it } from 'vitest';
import { pageLang, qrRoute } from './dates';
import { sharePage } from './share';
const ID = 'a'.repeat(16), P = { s: 'duel', o: 'match', c1: '#112233', c2: '#445566', h: { n: 'Lions' }, a: { n: 'Ti<gres' }, dt: '2999-01-16', hr: '15:00', pl: 'Salle A', ti: [7, 9] };
const fs = (b: object | null) => ({ get: async (p: string) => (p === `bestofs/${ID}` ? b : null) }) as never, S = 'https://behoop.be', M = 'https://media.behoop.be';
const doc = (x: object = {}, p: object = {}) => ({ kind: 'studio', r2Key: 'k', visibility: 'public', title: 'Mon montage', posterKey: 'p.jpg', studio: { items: [{ k: 'poster', p: { ...P, ...p }, d: 5 }] }, ...x });
const page = async (b: object | null, ics = false) => { const r = await qrRoute(fs(b), S, M, ID, ics, 'fr'); return { r, t: await r.text() }; };
describe('page des dates d’une affiche', () => {
  it('date, bouton, équipes ; rien n’est interprété comme du code', async () => { const { r, t } = await page(doc()); expect(r.status).toBe(200); expect(t).toContain('Lions – Ti&lt;gres'); expect(t).not.toContain('Ti<gres'); expect(t).toContain(`${M}/q/${ID}.ics`); expect(t).toContain('webcal://behoop.be/calendars/team-7.ics'); expect(t).toContain(`#/bestof/${ID}`); expect(t).not.toContain('http-equiv'); });
  it('fichier du calendrier ; date passée : la page, sans bouton', async () => { const { r, t } = await page(doc(), true); expect(r.headers.get('Content-Type')).toContain('text/calendar'); expect(t).toContain('DTSTART:29990116T140000Z'); const o = await page(doc({}, { dt: '2020-01-16' }), true); expect(o.t).toContain('Date passée'); expect(o.t).not.toContain('.ics"'.replace('.ics', `${ID}.ics`)); });
  it('Jeunes : aucune image avec photo ; privé : ni titre, ni image, ni lien vers la vidéo', async () => {
    const th = { start: 'a.jpg', end: 'b.jpg' }; expect((await page(doc({ visibility: 'team', thumbs: { ...th, plain: [] } }))).t).not.toContain('/s/img/');
    const { t } = await page(doc({ visibility: 'private', thumbs: { ...th, plain: ['start'] } })); expect(t).not.toContain('Mon montage'); expect(t).not.toContain('/s/img/'); expect(t).not.toContain('#/bestof/'); expect(t).toContain('Lions');
  });
  it('introuvable, ou langue du téléphone', async () => { expect((await page(null)).r.status).toBe(404); expect((await page(null, true)).r.status).toBe(404); expect([pageLang('nl-BE,nl;q=0.9'), pageLang('en-GB'), pageLang('de'), pageLang(null)]).toEqual(['nl', 'en', 'fr', 'fr']); });
  it('lien partagé : page ouverte si une date est à venir, sinon l’appli comme avant ; privé : rien', async () => {
    const go = async (b: object) => (await sharePage(fs(b), {} as never, S, M, 'b', ID, null)).text();
    expect(await go(doc())).toContain('Ajouter au calendrier'); expect(await go(doc({}, { dt: '2020-01-16' }))).toContain('http-equiv="refresh"'); const p = await go(doc({ visibility: 'private' })); expect(p).toContain('http-equiv="refresh"'); expect(p).not.toContain('Lions');
  });
});
