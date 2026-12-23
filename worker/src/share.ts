// Liens de partage (WhatsApp, Facebook…) : une petite page par vidéo de match ou Moment, avec le bon titre et la bonne
// affiche (balises Open Graph lues par les réseaux sociaux), puis redirection immédiate vers l'appli.
// Vie privée : contenus d'équipes Jeunes → affiche SANS PHOTO (équipes, logos, score), sinon l'image générale de BeHoop.
import type { Firestore } from './firestore';
import { allEvents, upcoming, videoDates } from '../../shared/calendar';
import { datesPage, type Lang } from './dates';
import { sharedThumb } from '../../shared/thumb';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function sharePage(fs: Firestore, bucket: R2Bucket, site: string, media: string, kind: 'v' | 'm' | 'b', id: string, team: string | null, lg: Lang = 'fr'): Promise<Response> {
  const card = async () => ((await bucket.head(`share/${kind}/${id}.jpg`).catch(() => null)) ? `${media}/s/img/${kind}/${id}.jpg` : null);
  const app = (h: string) => `${site}/app/#/${h}`;
  let title = 'BeHoop', desc = 'Tout le basket belge, gratuit.', image = `${site}/icons/og-image.jpg`, target = `${site}/app/`, vertical = false;
  if (/^[a-z0-9]{8,32}$/.test(id)) {
    if (kind === 'v') {
      const v = await fs.get<any>(`matchVideos/${id}`).catch(() => null);
      if (v && v.status !== 'deleted') {
        title = v.title ?? title; desc = 'Vidéo du match sur BeHoop';
        target = app(`video/${id}${team && /^\d+$/.test(team) ? `?e=${team}` : ''}`);
        image = v.visibility === 'public' && v.hls ? `${media}/s/img/v/${id}.jpg` : (await card()) ?? image;
      }
    } else if (kind === 'b') {
      // Best-of ou montage du Studio : sa miniature (Jeunes : seulement une image sans photo) ; montage privé : rien n'est montré
      const b = await fs.get<any>(`bestofs/${id}`).catch(() => null);
      if (b?.r2Key && b.visibility !== 'private') {
        // Une affiche annonce une date à venir : la page reste ouverte, avec « Ajouter au calendrier » et « Voir la vidéo »
        if (upcoming(allEvents(videoDates(b))).length) return datesPage(b, id, site, media, lg);
        title = b.title || 'Montage'; desc = b.text || 'Un montage sur BeHoop 🏀'; const k = sharedThumb(b);
        target = app(`bestof/${id}`); if (k) { image = `${media}/s/img/b/${id}.jpg?v=${Number(b.rev ?? 0)}${b.thumb === 'end' ? 'f' : 'd'}`; vertical = b.studio?.format !== 'h'; }
      } else target = app(`bestof/${id}`);
    } else {
      const m = await fs.get<any>(`moments/${id}`).catch(() => null);
      const v = m ? await fs.get<any>(`matchVideos/${m.matchVideoId}`).catch(() => null) : null;
      if (m && v) {
        title = m.title || `Moment · ${v.title}`; desc = m.text || 'Un Moment sur BeHoop 🏀';
        target = app(`video/${m.matchVideoId}/m-${id}`);
        if (m.visibility === 'public' && m.posterKey) { image = `${media}/s/img/m/${id}.jpg`; vertical = true; } else image = (await card()) ?? image;
      }
    }
  }
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta property="og:type" content="video.other"><meta property="og:site_name" content="BeHoop"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${esc(image)}">${vertical ? '' : '<meta property="og:image:width" content="1280"><meta property="og:image:height" content="720">'}
<meta name="twitter:card" content="summary_large_image"><meta http-equiv="refresh" content="0;url=${esc(target)}">
</head><body><script>location.replace(${JSON.stringify(target)})</script><a href="${esc(target)}">${esc(title)}</a></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
}

/** Affiche publique d'une vidéo / d'un Moment Seniors (jamais pour les équipes Jeunes) */
export async function shareImage(fs: Firestore, bucket: R2Bucket, kind: 'v' | 'm' | 'b', id: string): Promise<Response> {
  const none = () => new Response('Not found', { status: 404 });
  if (!/^[a-z0-9]{8,32}$/.test(id)) return none();
  let key: string | undefined;
  if (kind === 'v') {
    const v = await fs.get<any>(`matchVideos/${id}`).catch(() => null);
    if (!v || v.status === 'deleted') return none();
    // Jeunes : affiche sans photo uniquement ; Seniors : affiche du score final
    key = v.visibility === 'public' ? (v.hls?.affiches as string[] | undefined)?.find((k) => k.endsWith('/fin.jpg')) ?? v.hls?.posterKey : `share/v/${id}.jpg`;
  } else if (kind === 'b') {
    const b = await fs.get<any>(`bestofs/${id}`).catch(() => null);
    if (!b?.r2Key) return none();
    key = sharedThumb(b) ?? undefined;
  } else {
    const m = await fs.get<any>(`moments/${id}`).catch(() => null);
    if (!m) return none();
    key = m.visibility === 'public' ? m.posterKey : `share/m/${id}.jpg`;
  }
  const obj = key ? await bucket.get(key) : null;
  if (!obj) return none();
  return new Response(obj.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' } });
}
