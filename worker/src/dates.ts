// Page publique des dates d'une affiche (QR code /q/{id}, et lien partagé d'un montage qui annonce un match) : sans compte, et fichier .ics.
// Vie privée : seulement ce que l'auteur a écrit sur l'affiche ; image d'une équipe Jeunes sans photo ; montage privé : les dates seules.
import type { Firestore } from './firestore';
import { sharedThumb } from '../../shared/thumb';
import { allEvents, eventDay, icsOf, upcoming, videoDates, webCal, type CalEvent, type PosterDates } from '../../shared/calendar';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const L = {
  fr: { add: 'Ajouter au calendrier', all: 'Ajouter les {n} dates', see: 'Voir la vidéo', app: 'Découvrir BeHoop', past: 'Date passée', gone: 'Ces dates ne sont plus disponibles.', help: 'Rien ne s’ouvre ? Ajoute depuis ton agenda en ligne :', team: 'Suivre tous les matchs, mis à jour tout seuls :', note: 'Si la date change, ton calendrier ne le saura pas : vérifie avant de partir.', desc: 'Ajoute la date à ton calendrier' },
  nl: { add: 'Zet in je agenda', all: 'Zet de {n} data in je agenda', see: 'Bekijk de video', app: 'Ontdek BeHoop', past: 'Voorbij', gone: 'Deze data zijn niet meer beschikbaar.', help: 'Opent er niets? Voeg toe via je online agenda:', team: 'Volg alle wedstrijden, automatisch bijgewerkt:', note: 'Als de datum verandert, weet je agenda dat niet: controleer voor je vertrekt.', desc: 'Zet de datum in je agenda' },
  en: { add: 'Add to calendar', all: 'Add the {n} dates', see: 'Watch the video', app: 'Discover BeHoop', past: 'Past date', gone: 'These dates are no longer available.', help: 'Nothing opens? Add it from your online calendar:', team: 'Follow every game, updated automatically:', note: 'If the date changes, your calendar will not know: check before you leave.', desc: 'Add the date to your calendar' },
};
export type Lang = keyof typeof L;
export const pageLang = (h: string | null): Lang => (/^\s*(nl|en)/i.exec(h ?? '')?.[1].toLowerCase() as Lang) ?? 'fr';

export function datesPage(b: any, id: string, site: string, media: string, lg: Lang): Response {
  const w = L[lg], dates: PosterDates[] = b ? videoDates(b) : [], ev = allEvents(dates), next = upcoming(ev), open = !!b?.r2Key && b.visibility !== 'private', k = open ? sharedThumb(b) : null;
  const title = (open && b.title) || ev[0]?.n || 'BeHoop', v = `${Number(b?.rev ?? 0)}${b?.thumb === 'end' ? 'f' : 'd'}`, img = k ? `${media}/s/img/b/${id}.jpg?v=${v}` : null, desc = ev.length ? ev.map((e) => `${e.n} · ${eventDay(e, lg)}`).join(' — ') : w.gone;
  const teams = [...new Map(dates.flatMap((d) => d.t ?? []).map((x) => [x.id, x])).values()], host = site.replace(/^https?:/, 'webcal:'), wide = b?.studio?.format === 'h';
  const row = (e: CalEvent) => `<li><b>${esc(e.n)}</b><span>${esc(eventDay(e, lg))}</span>${e.p ? `<span>${esc(e.p)}</span>` : ''}${e.x ? `<span>${esc(e.x)}</span>` : ''}${next.includes(e) ? '' : `<em>${w.past}</em>`}</li>`;
  const html = `<!doctype html><html lang="${lg}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<meta property="og:type" content="website"><meta property="og:site_name" content="BeHoop"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${esc(img ?? `${site}/icons/og-image.jpg`)}"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#0a0c12">
<style>*{box-sizing:border-box}body{margin:0;background:#0a0c12;color:#fff;font:16px/1.45 system-ui,sans-serif;-webkit-text-size-adjust:100%}main{max-width:460px;margin:0 auto;padding:20px 18px calc(28px + env(safe-area-inset-bottom))}.logo{display:block;font-weight:800;letter-spacing:.02em;color:#fff;text-decoration:none;margin-bottom:16px}.logo i{color:#f26a1b;font-style:normal}img{display:block;margin:0 auto 18px;border-radius:18px;max-width:100%;max-height:46vh}h1{font-size:24px;line-height:1.2;margin:0 0 14px;overflow-wrap:anywhere}ul{list-style:none;margin:0 0 16px;padding:0;display:grid;gap:10px}li{background:#171b26;border-radius:16px;padding:14px 16px;display:grid;gap:3px;overflow-wrap:anywhere}li span{color:#b8bfcc;font-size:15px}li span:first-of-type{color:#fff}em{font-style:normal;color:#ff9c66;font-size:14px}.b{display:block;text-align:center;padding:15px 18px;border-radius:26px;font-weight:700;text-decoration:none;color:#fff;background:#1f2533;margin:0 0 10px}.b.p{background:#f26a1b;color:#140800;font-size:17px}p{color:#9aa3b2;font-size:14px;margin:16px 0 8px}p a,.l a{color:#ff9c66}.l{margin:0;font-size:15px;line-height:2;overflow-wrap:anywhere}</style></head><body><main>
<a class="logo" href="${site}/app/">Be<i>Hoop</i></a>${img ? `<img src="${esc(img)}" alt="" ${wide ? 'width="1280" height="720" style="height:auto"' : ''}>` : ''}<h1>${esc(title)}</h1>
${ev.length ? `<ul>${ev.map(row).join('')}</ul>` : `<p>${w.gone}</p>`}
${next.length ? `<a class="b p" href="${media}/q/${id}.ics">${next.length > 1 ? w.all.replace('{n}', String(next.length)) : w.add}</a>` : ''}
<a class="b" href="${open ? `${site}/app/#/bestof/${id}` : `${site}/app/`}">${open ? w.see : w.app}</a>
${next.length ? `<p>${w.help}</p><div class="l">${next.map((e) => `<a href="${esc(webCal(e))}">${esc(e.n)}</a>`).join('<br>')}</div>` : ''}
${teams.length ? `<p>${w.team}</p><div class="l">${teams.map((x) => `<a href="${esc(host)}/calendars/team-${Number(x.id)}.ics">${esc(x.n)}</a>`).join('<br>')}</div>` : ''}
${next.length ? `<p>${w.note}</p>` : ''}</main></body></html>`;
  return new Response(html, { status: ev.length ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, max-age=60', Vary: 'Accept-Language' } });
}

/** /q/{id} : page ; /q/{id}.ics : les dates à venir, en une fois */
export async function qrRoute(fs: Firestore, site: string, media: string, id: string, ics: boolean, lg: Lang): Promise<Response> {
  const b = await fs.get<any>(`bestofs/${id}`).catch(() => null), l = ics && b ? upcoming(allEvents(videoDates(b))) : [];
  if (!ics || !l.length) return datesPage(b, id, site, media, lg);
  return new Response(icsOf(id, l), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="behoop.ics"', 'Cache-Control': 'private, max-age=60' } });
}
