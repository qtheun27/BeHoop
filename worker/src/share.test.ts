import { describe, expect, it } from 'vitest';
import { shareImage, sharePage } from './share';
const ID = 'a'.repeat(16), th = { start: 'moments/team-7/bestof/x-debut.jpg', end: 'moments/team-7/bestof/x-fin.jpg' };
const run = async (b: object | null) => { const asked: string[] = [], fs = { get: async (p: string) => (p === `bestofs/${ID}` ? b : null) } as never, bucket = { get: async (k: string) => { asked.push(k); return { body: 'x' }; }, head: async () => null } as never;
  const page = await (await sharePage(fs, bucket, 'https://behoop.be', 'https://media.behoop.be', 'b', ID, null)).text(), img = await shareImage(fs, bucket, 'b', ID); return { page, status: img.status, asked }; };
describe('lien partagé d’un montage', () => {
  it('Jeunes : titre et image sans photo', async () => {
    const r = await run({ r2Key: 'v', visibility: 'team', title: 'Un <rêve>', rev: 3, thumb: 'start', posterKey: th.start, thumbs: { ...th, plain: ['end'] } });
    expect(r.page).toContain('Un &lt;rêve&gt;'); expect(r.page).toContain(`https://media.behoop.be/s/img/b/${ID}.jpg?v=3d`); expect(r.page).toContain(`https://behoop.be/app/#/bestof/${ID}`); expect(r.asked).toEqual([th.end]);
  });
  it('Jeunes, que des images avec photo : image BeHoop, rien n’est servi', async () => {
    const r = await run({ r2Key: 'v', visibility: 'team', title: 'T', posterKey: th.start, thumbs: { ...th, plain: [] } }); expect(r.page).toContain('/icons/og-image.jpg'); expect(r.status).toBe(404); expect(r.asked).toEqual([]);
  });
  it('privé ou absent : ni titre ni image', async () => {
    const r = await run({ r2Key: 'v', visibility: 'private', title: 'Secret', posterKey: 'p', thumbs: { ...th, plain: ['start'] } }); expect(r.page).not.toContain('Secret'); expect(r.status).toBe(404); expect((await run(null)).status).toBe(404);
  });
});
