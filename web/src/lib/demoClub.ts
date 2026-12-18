// Club fictif (une équipe seniors, aucun enfant) pour l'examen Google Play (accès complet à l'Espace Club sans données réelles).
// Seul le compte de test en est membre : ops/demo-club.ts écrit users/{uid}.club_id = DEMO_CLUB.
// Il n'est jamais dans app-data/index.json : absent d'Explorer, d'Arena, des recherches et des suivis.
// Identifiants négatifs : jamais un identifiant AWBB / VBL, et jamais relié à une Équipe BeHoop publique
// (le serveur ne crée des liens d'équipe que pour des identifiants positifs).
import type { Club, Game } from './data';

export const DEMO_CLUB = '-1';
export const DEMO_TEAM = '-11';
export const isDemoClub = (id: unknown) => String(id) === DEMO_CLUB;
export const demoClub: Club = {
  id: -1, name: 'BC Démo BeHoop', short: 'BC Démo', province: '', logo: null, c1: '#f97316', c2: '#0b0f17', city: '', venue: null,
  teams: [{ id: -11, name: 'P3 Messieurs', cat: 'P3', ag: 'seniors' }],
};
/** Pas de calendrier officiel : les matchs du club de démo sont des matchs amicaux (extraGames) */
export const demoClubData = (): { club: Club; games: Game[] } => ({ club: demoClub, games: [] });
