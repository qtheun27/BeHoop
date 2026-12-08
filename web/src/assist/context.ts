// Contexte envoyé à Assist avec la question : seulement des données que la personne voit déjà dans l'appli.
// Jeunes : prénom seulement (initiale du nom si deux joueurs ont le même prénom), jamais de date de naissance, de photo ni de contact.
import * as A from '../club/api';
import { loadClub, isPlayed } from '../lib/data';
import { addDays, today } from '../hoopcamp/engine';
import { teamSheets, teamRosterDoc, seasonByPlayer, pidOf } from '../club/teamStats';
import { reb, type RosterPlayer } from '../lib/stats';
import type { useClub } from '../club/ctx';

type Club = ReturnType<typeof useClub>;
const r1 = (v: number) => Math.round(v * 10) / 10;
const pct = (m: number, a: number) => (a ? `${Math.round((m / a) * 100)} %` : '–');

/** Prénoms (initiale du nom seulement pour départager deux prénoms identiques) */
function firstNames(ps: A.Player[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const p of ps) { const f = p.prenom.trim().toLowerCase(); count.set(f, (count.get(f) ?? 0) + 1); }
  return new Map(ps.map((p) => [p.id, (count.get(p.prenom.trim().toLowerCase()) ?? 0) > 1 && p.nom ? `${p.prenom.trim()} ${p.nom.trim()[0]}.` : p.prenom.trim()]));
}

async function nextGames(k: Club, teamIds: string[], n: number) {
  if (!k.club) return [];
  const games = await loadClub(k.club.id).then((d) => d.games).catch(() => []);
  const mine = games.filter((g) => !teamIds.length || teamIds.includes(String(g.h)) || teamIds.includes(String(g.a)));
  return [
    ...mine.filter((g) => g.d >= today() && g.hs == null).sort((a, b) => (a.d + a.t).localeCompare(b.d + b.t)).slice(0, n).map((g) => `à venir ${g.d} ${g.t} : ${g.hn} – ${g.an}`),
    ...mine.filter((g) => isPlayed(g) && g.d >= addDays(today(), -45)).sort((a, b) => b.d.localeCompare(a.d)).slice(0, n).map((g) => `joué ${g.d} : ${g.hn} ${g.hs} – ${g.as} ${g.an}`),
  ];
}

export async function clubContext(k: Club): Promise<string> {
  const club = k.club;
  if (!club) return '';
  const [users, inv, games] = await Promise.all([A.usersOf(k.me!.club_id).catch(() => []), A.invitationsOf(k.me!.club_id).catch(() => []), nextGames(k, [], 6)]);
  const n = (r: A.Role) => users.filter((u) => u.role === r).length;
  return [`Club : ${club.name}`,
    `Équipes (${club.teams.length}) : ${club.teams.map((tm) => (tm.name && tm.name !== tm.cat ? `${tm.cat} (${tm.name})` : tm.cat)).join(', ')}`,
    `Comptes dans l'Espace Club : ${n('coach')} coachs, ${n('player')} joueurs, ${n('parent')} parents, ${n('club_admin')} admins ; ${inv.filter((i) => i.status === 'pending').length} invitations en attente`,
    games.length ? `Matchs du club :\n${games.join('\n')}` : ''].filter(Boolean).join('\n');
}

export async function coachContext(k: Club, teamId: string): Promise<string> {
  const tm = k.team(teamId);
  const [players, sheets, roster, trs, games] = await Promise.all([
    A.playersOfTeam(teamId).catch(() => [] as A.Player[]), teamSheets(teamId).catch(() => []), teamRosterDoc(teamId).catch(() => null),
    A.trainingsOf([teamId], today()).catch(() => [] as A.Training[]), nextGames(k, [teamId], 4)]);
  const names = firstNames(players);
  const lines = [`Équipe : ${tm?.cat ?? teamId}${tm?.name && tm.name !== tm.cat ? ` (${tm.name})` : ''}${k.club ? `, club ${k.club.name}` : ''}`,
    `Joueurs (${players.length}) : ${players.map((p) => names.get(p.id)).join(', ') || 'aucun'}`];
  if (roster && sheets.length) {
    try {
      // Tous les joueurs des feuilles : fiche de l'équipe, surclassé (fiche d'une autre équipe) ou nom seulement sur la feuille.
      // Nom envoyé : le prénom de la fiche, sinon le premier mot du nom écrit sur la feuille.
      const keyOf = (p: RosterPlayer) => pidOf(p, roster) ?? (p.name ? `feuille:${p.name.trim().toLowerCase()}` : undefined);
      const sheetName = new Map<string, string>();
      for (const sh of sheets) for (const p of sh.roster) { const k2 = keyOf(p); if (k2 && p.name) sheetName.set(k2, p.name.trim().split(/\s+/)[0]!); }
      const season = seasonByPlayer(sheets, roster, keyOf);
      const rows = [...season.values()].filter((x) => x.gp > 0).sort((a, b) => b.tot.pts - a.tot.pts);
      lines.push(`Stats de la saison (${sheets.length} feuilles de match ; moyennes par match ; « surclassé » = joueur d'une autre équipe du club) :`);
      for (const x of rows) {
        const g = x.gp, t = x.tot, sh = x.sh, who = names.get(x.pid) ?? `${sheetName.get(x.pid) ?? '?'}${x.pid.startsWith('feuille:') ? '' : ' (surclassé)'}`;
        lines.push(`- ${who} : ${g} matchs, ${r1(t.pts / g)} pts, ${r1(reb(t) / g)} rebonds, ${r1(t.pd / g)} passes, ${r1(t.in / g)} interceptions, ${r1(t.bp / g)} pertes, ${r1(t.f / g)} fautes`
          + `${x.minGp ? `, ${r1(x.min / x.minGp)} min` : ''}${x.effGp ? `, efficacité ${r1(x.eff / x.effGp)}` : ''} ; tirs à 2 ${sh.m2}/${sh.a2} (${pct(sh.m2, sh.a2)}), à 3 ${sh.m3}/${sh.a3} (${pct(sh.m3, sh.a3)}), LF ${sh.m1}/${sh.a1} (${pct(sh.m1, sh.a1)})`
          + ` ; 3 derniers matchs : ${x.games.slice(-3).map((m) => `${m.date ?? ''}${m.opp ? ` vs ${m.opp}` : ''} ${m.line.pts} pts`).join(', ')}`);
      }
    } catch (e) { console.error('Assist : stats', e); lines.push('Stats de la saison : non disponibles pour le moment.'); }
  } else lines.push('Pas encore de feuille de stats pour cette équipe.');
  if (trs.length) lines.push(`Prochains entraînements : ${trs.slice(0, 4).map((x) => `${x.date}${x.start_time ? ` ${x.start_time}` : ''}`).join(', ')}`);
  if (games.length) lines.push(`Matchs :\n${games.join('\n')}`);
  return lines.join('\n');
}

export async function campContext(p: A.Player, team?: string, club?: string): Promise<string> {
  const days = await A.daysSince(p.id, addDays(today(), -28)).catch(() => []);
  const done = days.filter((d) => d.items.some((i) => d.checks?.[i.ex]));
  const ex = days.reduce((n, d) => n + d.items.filter((i) => d.checks?.[i.ex]).length, 0);
  const progs = [...new Set(days.map((d) => d.program).filter(Boolean))];
  return [`Enfant : ${p.prenom.trim()}${team ? `, équipe ${team}` : ''}${club ? `, club ${club}` : ''}`,
    `Hoop Camp (4 dernières semaines) : ${done.length} séances faites, ${ex} exercices cochés${done.length ? `, dernière séance le ${done.map((d) => d.date).sort().pop()}` : ''}${progs.length ? ` ; programmes : ${progs.join(', ')}` : ''}`].join('\n');
}
