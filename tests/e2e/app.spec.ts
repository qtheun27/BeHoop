import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import users from '../../ops/fixtures/demo-users.json' with { type: 'json' };

/** Écran d'ouverture retiré (il masque l'appli pendant au moins un tour d'animation, jusqu'à 7 s) : ce que l'utilisateur attend */
async function ready(page: Page) {
  await expect(page.locator('#bh-splash')).toHaveCount(0, { timeout: 15_000 });
}

async function login(page: Page, who: 'responsable' | 'parent' | 'visiteur' | 'joueur' | 'admin') {
  await page.goto('/app/#/profil');
  await page.getByRole('button', { name: 'Se connecter ou créer un compte' }).click();
  await page.getByRole('button', { name: 'Mot de passe' }).click();
  await page.getByLabel('E-mail').fill(users[who].email);
  await page.getByLabel('Mot de passe').fill(users[who].password);
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  // Après connexion depuis Profil : direction le fil
  await expect(page).toHaveURL(/#\/fil$/);
  await expect(page.getByRole('link', { name: 'Mon profil' })).toBeVisible();
}

test('sans compte : Explorer fonctionne et invite à créer un compte', async ({ page }) => {
  await page.goto('/app/#/explorer');
  await page.getByLabel('Rechercher', { exact: true }).fill('AMLL');
  await expect(page.getByRole('link', { name: /BC AMLL/ })).toBeVisible();
  await expect(page.locator('.tab-login')).toBeVisible(); // sans compte : la connexion est dans la barre d’onglets
  // Écran de départ sans compte : l'accueil, avec la connexion sur place
  await page.goto('/app/#/fil');
  await expect(page.getByRole('heading', { name: 'Du premier dribble au buzzer' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Entre sur le terrain' }).or(page.getByRole('button', { name: /Entrer/ }).first())).toBeVisible();
});

test('parent membre : carte de score, photos 🔒 et vidéo du match', async ({ page }) => {
  await login(page, 'parent');
  await page.goto('/app/#/fil');
  await expect(page.locator('.scorecard').first()).toContainText('94');
  await expect(page.getByText('Quelques photos du match de samedi')).toBeVisible();
  await expect(page.locator('.lock', { hasText: 'Équipe' }).first()).toBeVisible();
  // réaction optimiste
  const r = page.getByRole('button', { name: 'Réagir 🔥' }).first();
  await r.click();
  await expect(r).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/app/#/video/demo');
  await expect(page.getByRole('button', { name: /Q2/ })).toBeVisible(); // chapitres cliquables
});

test('commentaires : un compte commente une actu, le compteur suit', async ({ page }) => {
  await login(page, 'visiteur');
  await page.goto('/app/#/actus');
  await ready(page);
  const button = () => page.locator('article.card.news').first().getByRole('button', { name: 'Commentaires' });
  // Compteur de départ (l'actu peut déjà avoir des commentaires), lu une fois chargé : il doit augmenter de 1
  await expect(button()).toHaveAttribute('data-loaded', '1');
  const before = Number((await button().innerText()).replace(/\D/g, '') || 0);
  await button().click();
  const text = `Belle victoire ! ${Date.now()}`;
  await page.getByLabel('Ton commentaire…').fill(text);
  await page.getByRole('button', { name: 'Envoyer' }).click();
  await expect(page.getByText(text)).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(button()).toHaveAttribute('data-loaded', '1');
  await expect(button()).toContainText(String(before + 1));
});

test('visiteur non membre : ni photos 🔒 ni vidéo Jeunes', async ({ page }) => {
  await login(page, 'visiteur');
  await page.goto('/app/#/fil');
  await expect(page.locator('.scorecard').first()).toContainText('94');
  await expect(page.getByText('Quelques photos du match de samedi')).toHaveCount(0);
  await page.goto('/app/#/video/demo');
  await expect(page.getByText(/réservée aux membres/)).toBeVisible();
});

test('planche de rendu du match test', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/app/render/planche.html?demo=1&type=fin&t=8');
  await expect(page.getByText('Score final')).toBeVisible();
  await expect(page.getByText("Victoire de l'Union Mons Hainaut")).toBeVisible();
});

test.describe('langues', () => {
  test.use({ locale: 'nl-BE' });
  test('téléphone en néerlandais : appli en néerlandais, puis anglais depuis l’en-tête', async ({ page }) => {
    await page.goto('/app/#/fil');
    await expect(page.getByRole('heading', { name: 'Van de eerste dribbel tot de buzzer' })).toBeVisible();
    await page.getByLabel('Taal').selectOption('en');
    await expect(page.getByRole('heading', { name: 'From the first dribble to the buzzer' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'From the first dribble to the buzzer' })).toBeVisible(); // choix mémorisé
  });
});

test('Espace Club : le joueur coche, le coach valide', async ({ page }) => {
  await login(page, 'joueur');
  // Joueurs et parents : le Hoop Camp est dans le Vestiaire ; l'Espace Club est réservé aux coachs et admins
  await page.goto('/app/#/espace');
  await expect(page.getByText('L’Espace Club est réservé aux coachs et aux admins')).toBeVisible();
  await page.goto('/app/#/matchs');
  await page.locator('.tiles').getByRole('link', { name: /Hoop Camp/ }).click();
  await expect(page.getByText('Hoop Camp du jour')).toBeVisible();
  await page.getByText('Camp Vacances 1 semaine').first().click();
  const first = page.getByRole('button', { name: 'Cocher' }).first();
  await first.click();
  await expect(page.getByText('en attente de validation').first()).toBeVisible();
  // Le joueur ne voit aucun bouton de validation
  await expect(page.getByRole('button', { name: 'Maîtrisé' })).toHaveCount(0);
});

test('Espace Club : le coach voit l’assiduité et valide', async ({ page }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/espace/equipe/51656');
  await page.getByRole('tab', { name: 'Hoop Camp' }).click();
  await expect(page.getByText('Assiduité (4 dernières semaines)')).toBeVisible();
  await page.getByRole('link', { name: 'À valider' }).first().click();
  await expect(page.getByText('Validation du soir')).toBeVisible();
  await page.getByRole('button', { name: 'Maîtrisé' }).first().click();
  await expect(page.getByRole('button', { name: 'Maîtrisé', pressed: true }).first()).toBeVisible();
});

test('Espace Club : le coach prend les présences et ouvre la fiche d’un joueur', async ({ page }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/espace');
  // « À faire » attend plusieurs lectures (Hoop Camp, feuilles de stats, présences, demandes) : ~3 s en local, plus de 5 s sur un runner lent
  await expect(page.getByText('À faire')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('1 entraînement sans présences')).toBeVisible();
  await page.goto('/app/#/espace/agenda');
  await page.getByRole('button', { name: 'Voir les 3 dernières semaines' }).click();
  await page.getByRole('button', { name: 'Présences', exact: true }).click();
  await page.getByRole('button', { name: 'Tous présents' }).click();
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Présences enregistrées.')).toBeVisible();
  await expect(page.getByRole('button', { name: '✓ 2/2' })).toBeVisible();
  // Équipe › Joueurs → fiche joueur (présences comptées)
  await page.goto('/app/#/espace/equipe/51656');
  await page.getByRole('tab', { name: 'Joueurs' }).click();
  await page.locator('a[href^="#/espace/joueur/"]').first().click();
  await expect(page.getByText('Fiche joueur')).toBeVisible();
  await expect(page.getByText('1/1')).toBeVisible();
});

test('Espace Club : le coach importe plusieurs matchs d’un coup (lecture IA simulée)', async ({ page }) => {
  await page.route('**/api/stats-season', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ games: [
    { date: '', opp: '', players: [{ n: '4', first: 'Hugo', li: 'Dup', pts: 4, m2: 2 }, { n: '5', first: 'Hugo', li: 'Mar', pts: 3, m1: 1, m2: 1 }, { n: '6', first: 'Henri', pts: 0 }] }] }) }));
  await login(page, 'responsable');
  await page.goto('/app/#/espace/equipe/51656');
  await page.getByRole('tab', { name: 'Collectif' }).click();
  await page.getByRole('button', { name: /Importer plusieurs matchs/ }).click();
  await page.locator('.sheet input[type=file], [role=dialog] input[type=file]').first().setInputFiles({ name: 'saison.csv', mimeType: 'text/csv', buffer: Buffer.from('Match;Joueur;PTS\n1;Hugo D;4\n') });
  await expect(page.getByText('1 match trouvé dans le fichier', { exact: false })).toBeVisible();
  // Homonymes départagés par l'initiale du nom
  await page.getByText('Voir les lignes').click();
  await expect(page.getByText('#4 Hugo D. 4 · #5 Hugo M. 3 · #6 Henri 0')).toBeVisible();
  // Pas de date dans le fichier : le coach choisit le match du calendrier
  await page.getByLabel('Match du calendrier').selectOption({ index: 1 });
  const replace = page.getByText('la remplacer');
  if (await replace.isVisible()) await replace.click();
  await page.getByRole('button', { name: 'Importer 1 match' }).click();
  await expect(page.getByText('1 match importé')).toBeVisible();
  await page.getByRole('button', { name: 'Voir les stats' }).click();
  await expect(page.getByText(/feuilles? de stats/).first()).toBeVisible();
});

test('Espace Club : import de plusieurs fichiers (feuilles PDF) — un fichier illisible n’arrête pas les autres', async ({ page }) => {
  const bodies: any[] = [];
  await page.route('**/api/stats-season', (r) => {
    const b = r.request().postDataJSON(); bodies.push(b);
    return b.name === 'abime.pdf' ? r.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'Fichier illisible' }) })
      : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ games: [{ date: '', opp: '', players: [{ n: '4', first: 'Hugo', pts: 4, m2: 2 }] }] }) });
  });
  await login(page, 'responsable');
  await page.goto('/app/#/espace/equipe/51656');
  await page.getByRole('tab', { name: 'Collectif' }).click();
  await page.getByRole('button', { name: /Importer plusieurs matchs/ }).click();
  const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
  await page.locator('.sheet input[type=file], [role=dialog] input[type=file]').first().setInputFiles([pdf('feuille-1.pdf'), pdf('feuille-2.pdf'), pdf('abime.pdf')]);
  await expect(page.getByText('2 matchs trouvés dans le fichier', { exact: false })).toBeVisible();
  await expect(page.getByText('1 fichier non lu')).toBeVisible();
  await expect(page.getByText(/abime\.pdf : /)).toBeVisible();
  await expect(page.getByText('feuille-1.pdf')).toBeVisible();
  // Chaque fichier : notre équipe donnée (feuille officielle à deux équipes), compté comme envoi de plusieurs fichiers
  expect(bodies).toHaveLength(3);
  for (const b of bodies) { expect(b.batch).toBe(true); expect(b.team).toBeTruthy(); }
});

test('Espace Club : observations du coach sur un match, retrouvées sur la fiche du joueur', async ({ page }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/espace/equipe/51656');
  await page.getByRole('tab', { name: 'Matchs' }).click();
  await page.getByRole('button', { name: 'Observations' }).first().click();
  await page.getByLabel('Sur le match').fill('Bonne intensité en défense.');
  const firstPlayer = page.locator('.sheet label.lbl').nth(1);
  const name = (await firstPlayer.innerText()).trim().split('\n')[0];
  await firstPlayer.locator('textarea').fill('Boxer avant le rebond.');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Observations enregistrées.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Observations' }).first()).toContainText('✓');
  await page.getByRole('tab', { name: 'Joueurs' }).click();
  await page.locator('a[href^="#/espace/joueur/"]', { hasText: name.split(' ')[0] }).first().click();
  await expect(page.getByText('Observations du coach')).toBeVisible();
  await expect(page.getByText('Boxer avant le rebond.')).toBeVisible();
  // Observation libre, sans match : directement depuis la fiche
  await page.getByRole('button', { name: /Écrire une observation/ }).click();
  // Lien automatique : ce qui est le plus proche d'aujourd'hui est déjà choisi
  await expect(page.getByLabel('Lié à')).not.toHaveValue('');
  await page.getByRole('radio', { name: 'Entraînement' }).click();
  await expect(page.getByLabel('Lié à')).toHaveValue(/^t:/);
  await page.locator('.sheet textarea').fill('Très bon travail de pieds au tir.');
  await page.locator('.sheet').getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Observation enregistrée.')).toBeVisible();
  await expect(page.locator('.obs .note-row', { hasText: 'Très bon travail de pieds au tir.' })).toContainText('Entraînement ·');
});

test('Convocation : le coach convoque, le joueur répond, le coach voit la réponse', async ({ page, browser }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/espace/agenda');
  const row = page.locator('.ag-row', { hasText: 'Entraînement' }).filter({ has: page.getByRole('button', { name: 'Convoquer' }) }).first();
  await row.getByRole('button', { name: 'Convoquer' }).click();
  // Entraînement : toute l'équipe cochée par défaut
  await expect(page.getByText('2 convoqués')).toBeVisible();
  await page.getByRole('button', { name: 'Envoyer la convocation' }).click();
  await expect(page.getByText('Convocation envoyée.')).toBeVisible();
  await expect(page.getByRole('button', { name: '✓ 2 convoqués' }).first()).toBeVisible();

  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await login(p2, 'joueur');
  await p2.goto('/app/#/equipes');
  await expect(p2.getByText('Convoqués : Léo, Noah')).toBeVisible();
  await p2.getByRole('radio', { name: 'Absent' }).click();
  await expect(p2.getByText('Réponse envoyée au coach.')).toBeVisible();
  await p2.getByPlaceholder(/Motif/).fill('Malade');
  await p2.getByRole('button', { name: 'Envoyer', exact: true }).click();
  await expect(p2.getByText('Réponse envoyée au coach.').first()).toBeVisible();
  await ctx.close();

  await page.reload();
  await page.getByRole('button', { name: '✓ 2 convoqués' }).first().click();
  await expect(page.getByText('✗ Absent · Malade')).toBeVisible();
  await expect(page.getByText('0 présents · 1 absents · 1 sans réponse')).toBeVisible();
});

test('Fiche joueur : le coach note l’identité et la validité du certificat ; rappel des certificats expirés', async ({ page }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/espace/equipe/51656');
  await page.getByRole('tab', { name: 'Joueurs' }).click();
  await expect(page.getByText('1 certificat médical expiré')).toBeVisible();
  await expect(page.getByText(/Certificat médical expiré le 31 janvier 2026/)).toBeVisible();
  await page.goto('/app/#/espace/joueur/leo');
  await expect(page.getByText('Certificat médical : pas renseigné')).toBeVisible();
  await page.getByText('Date de naissance : pas renseignée').click();
  await page.getByLabel('Date de naissance').fill('2013-04-02');
  await page.getByLabel('Lieu de naissance').fill('Liège');
  await page.getByLabel('Certificat médical valable jusqu’au').fill('2030-06-30');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Né(e) le 2 avril 2013 · à Liège')).toBeVisible();
  await expect(page.getByText('Certificat médical valable jusqu’au 30 juin 2030')).toBeVisible();
});

test('Stats Espace Club : Par match / Total change les cartes ; le coach règle les couleurs', async ({ page }) => {
  await login(page, 'responsable');
  await page.evaluate(() => { sessionStorage.setItem('espace-equipe-onglet', 'joueurs'); localStorage.setItem('behoop.statboard', 'cartes'); });
  await page.goto('/app/#/espace/equipe/51656'); await ready(page);
  const leo = page.locator('.pcard', { hasText: 'Léo' });
  await expect(leo.locator('.pc-kpis b').first()).toHaveText('12,3');
  await page.getByRole('button', { name: 'Total', exact: true }).click();
  await expect(leo.locator('.pc-kpis b').first()).toHaveText('37');
  await expect(leo.getByText('Totaux de la saison')).toBeVisible();
  // Fiche du joueur → un match : sa ligne est mise en avant, « Retour » ramène à la fiche
  await leo.click();
  await expect(page).toHaveURL(/#\/espace\/joueur\//);
  const fiche = page.url();
  await page.locator('a[href^="#/espace/stats/"]').first().click();
  await expect(page.locator('.stat-table tr.hl')).toContainText('Léo');
  await page.getByRole('button', { name: 'Retour' }).click();
  await expect(page).toHaveURL(fiche);
  await page.goBack(); await page.goBack();
  await page.goto('/app/#/espace/equipe/51656'); await ready(page);
  await page.getByRole('tab', { name: 'Collectif' }).click();
  await page.getByRole('button', { name: /Couleurs des jauges/ }).click();
  await page.getByLabel('Vert à partir de (%)').first().fill('110');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Enregistré.')).toBeVisible();
});

test('Stats BeHoop : le parent voit son enfant à part, et l’équipe sans noms', async ({ page }) => {
  await login(page, 'parent');
  await page.goto('/app/#/stats-saison/51656'); await ready(page);
  await expect(page.getByRole('tab', { name: 'Léo' })).toBeVisible();
  await expect(page.locator('.pcard', { hasText: 'Léo' }).locator('.pc-kpis b').first()).toHaveText('12,3');
  await expect(page.getByText('contre Mons')).toBeVisible();
  await page.getByRole('tab', { name: 'L’équipe' }).click();
  await expect(page.getByText('Pts / match')).toBeVisible();
  await expect(page.getByText('Noah')).toHaveCount(0);
});

test('Numéro : corrigé dans l’effectif d’une feuille et sur la fiche joueur', async ({ page }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/espace/stats/6357-465464'); await ready(page);
  await page.getByRole('tab', { name: 'Effectif' }).click();
  await page.getByRole('button', { name: 'Modifier Tom' }).click();
  await page.getByLabel('Numéro').first().fill('10');
  await page.getByRole('button', { name: 'OK' }).click();
  await expect(page.getByText('#10')).toBeVisible();
  await page.goto('/app/#/espace/joueur/leo');
  // Date de naissance remplie ou non (un autre test la remplit) : le bouton de la carte d'identité commence par son nom
  await page.getByRole('button', { name: /^Léo D\. / }).click();
  await page.getByLabel('Numéro de maillot').fill('5');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('#5 Léo D.')).toBeVisible();
});

test('Feuille de stats : corriger une action ancienne, avec confirmation', async ({ page }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/espace/stats/6357-465464'); await ready(page);
  await page.getByRole('button', { name: 'Modifier la feuille' }).click();
  await page.getByRole('tab', { name: 'Saisie' }).click();
  await page.getByRole('button', { name: 'Corriger une action plus ancienne' }).click();
  await page.locator('.chips .chip', { hasText: 'Léo' }).click();
  await page.locator('.form .group .row').last().click(); // la plus ancienne de Léo
  await page.getByLabel('Joueur').selectOption({ label: '#7 Noah' });
  await page.getByRole('button', { name: 'Corriger…' }).click();
  await expect(page.getByText('Avant')).toBeVisible();
  await page.getByRole('button', { name: 'Non, revenir' }).click();
  await page.getByRole('button', { name: 'Supprimer cette action…' }).click();
  await page.getByRole('button', { name: 'Oui, supprimer' }).click();
  await expect(page.getByText('Action supprimée.')).toBeVisible();
});

test('Club : l’admin peut donner une casquette de plus à un membre', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/app/#/espace/club');
  // Tableau de bord : chiffres et choses à faire
  await expect(page.locator('.dash-tiles')).toContainText('membres');
  await expect(page.getByText('À faire')).toBeVisible();
  await page.getByRole('tab', { name: 'Membres' }).click();
  // Une ligne par personne, filtres par rôle
  await page.getByRole('radio', { name: /^Coach/ }).click();
  await expect(page.locator('.row', { hasText: users.responsable.name }).first()).toContainText('Coach');
  await page.getByRole('radio', { name: /^Tous/ }).click();
  await page.getByPlaceholder(/Rechercher/).fill(users.responsable.name.split(' ')[0]);
  await page.getByRole('button', { name: new RegExp(users.responsable.name) }).first().click();
  await expect(page.getByText('Ajouter une casquette')).toBeVisible();
  // Chaque rôle se retire séparément (confirmation demandée ; ici on annule)
  page.once('dialog', (d) => { expect(d.message()).toContain('Retirer le rôle « Coach »'); d.dismiss(); });
  await page.getByRole('button', { name: 'Retirer le rôle Coach' }).click();
  await page.locator('.sheet').getByRole('button', { name: 'Admin du club', exact: true }).click();
  await expect(page.getByText(/Remplacer son rôle actuel \(Coach\)/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ajouter ce rôle' })).toBeEnabled();
});

test('Événement du club : l’admin publie pour tout le club, le parent le voit et répond', async ({ page, browser }) => {
  await login(page, 'admin');
  await page.goto('/app/#/espace/agenda');
  await page.getByRole('button', { name: 'Événement du club', exact: true }).click();
  const sh = page.locator('.sheet');
  await expect(sh.getByRole('button', { name: 'Tout le club' })).toHaveClass(/on/);
  await sh.getByPlaceholder(/Titre/).fill('Souper du club');
  const d = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  await sh.locator('input[type=date]').first().fill(d);
  await sh.getByPlaceholder(/Description/).fill('Boulettes sauce lapin');
  await sh.getByRole('button', { name: 'Ajouter un lien' }).click();
  await sh.getByPlaceholder('Texte du bouton').fill('Réserver');
  await sh.getByPlaceholder('https://…').fill('javascript:alert(1)');
  await expect(sh.getByText(/Adresse de lien invalide/)).toBeVisible();
  await sh.getByPlaceholder('https://…').fill('www.exemple.be/souper');
  await sh.getByText('Prévenir par notification').click(); // pas de serveur de notifications dans les tests
  await sh.getByRole('button', { name: 'Publier l’événement' }).click();
  await expect(page.locator('.ev-card', { hasText: 'Souper du club' })).toBeVisible();

  const p2 = await (await browser.newContext()).newPage();
  await login(p2, 'parent');
  await p2.goto('/app/#/matchs');
  await expect(p2.getByText('Événements du club')).toBeVisible();
  await p2.locator('.ev-card', { hasText: 'Souper du club' }).click();
  await expect(p2.getByText('Boulettes sauce lapin')).toBeVisible();
  await expect(p2.getByRole('link', { name: 'Réserver' })).toHaveAttribute('href', 'https://www.exemple.be/souper');
  await p2.getByRole('button', { name: 'Je viens', exact: true }).click();
  await expect(p2.getByText('Nombre de personnes')).toBeVisible();
  await p2.getByRole('button', { name: '+' }).click();

  await page.locator('.ev-card', { hasText: 'Souper du club' }).click();
  await expect(page.locator('.ev-tally .yes')).toContainText('2');
});

test('Cotisations : l’admin règle la saison et coche un paiement ; le parent voit le montant, l’IBAN et la communication', async ({ page, browser }) => {
  await login(page, 'admin');
  await page.goto('/app/#/espace/club');
  await page.getByRole('tab', { name: 'Cotisations' }).click();
  await page.getByLabel('IBAN du club').fill('BE68 5390 0754 7035');
  await expect(page.getByText('IBAN non valable')).toBeVisible();
  await page.getByLabel('IBAN du club').fill('BE68 5390 0754 7034');
  await page.getByLabel('Montant par joueur (€)').fill('150');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('.fee-sum')).toContainText('/ 450 €');
  await page.locator('.row', { hasText: 'Noah' }).first().click();
  await expect(page.locator('.fee-comm b')).toHaveText(/^\+\+\+\d{3}\/\d{4}\/\d{5}\+\+\+$/);
  await page.getByRole('button', { name: /Payé en entier/ }).click();
  await expect(page.locator('.fee-sum')).toContainText('150 € / 450 €');
  await expect(page.locator('.row', { hasText: 'Noah' }).first()).toContainText('Payé');

  const p2 = await (await browser.newContext()).newPage();
  await login(p2, 'parent');
  await p2.goto('/app/#/matchs');
  const card = p2.locator('.fee-card', { hasText: 'Léo' });
  // La carte attend le chargement des joueurs puis plusieurs lectures : plus de 5 s parfois sur les serveurs de test
  await expect(card).toContainText('150 €', { timeout: 15_000 });
  await expect(card).toContainText('BE68 5390 0754 7034');
  await expect(card).toContainText(/\+\+\+\d{3}\/\d{4}\/\d{5}\+\+\+/);
});

test('Messages : le coach publie une annonce aux parents de son équipe, le parent confirme ; discussion privée coach ↔ parent', async ({ page, browser }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/messages');
  await page.getByRole('button', { name: /Nouvelle annonce/ }).click();
  const sh = page.locator('.sheet');
  await sh.getByRole('button', { name: 'Joueurs', exact: true }).click(); // parents seulement
  await sh.getByPlaceholder('Titre').fill('Entraînement déplacé');
  await sh.getByPlaceholder(/Ton message/).fill('Jeudi à 18 h 30 au lieu de 18 h.');
  await sh.getByText('Demander une confirmation').click();
  await sh.getByText('Prévenir par notification').click(); // pas de serveur de notifications dans les tests
  await sh.getByRole('button', { name: 'Publier l’annonce' }).click();
  await expect(page.locator('.ann-card', { hasText: 'Entraînement déplacé' })).toBeVisible();

  const p2 = await (await browser.newContext()).newPage();
  await login(p2, 'parent');
  await p2.goto('/app/#/matchs');
  await p2.locator('.tiles').getByRole('link', { name: /Messages/ }).click();
  await p2.locator('.ann-card', { hasText: 'Entraînement déplacé' }).click();
  await expect(p2.getByText('Jeudi à 18 h 30')).toBeVisible();
  await p2.getByRole('button', { name: 'Bien reçu' }).click();
  await expect(p2.getByText(/Tu as confirmé/)).toBeVisible();
  // Le joueur (Noah) n'est pas visé : il ne la voit pas
  const p3 = await (await browser.newContext()).newPage();
  await login(p3, 'joueur');
  await p3.goto('/app/#/messages');
  await expect(p3.getByText('Aucune annonce')).toBeVisible();
  await expect(p3.getByRole('tab', { name: 'Discussions' })).toHaveCount(0);

  await page.locator('.ann-card', { hasText: 'Entraînement déplacé' }).click();
  await expect(page.locator('.ann-stats')).toContainText('1 a confirmé');

  // Discussion privée
  await p2.goto('/app/#/messages');
  await p2.getByRole('tab', { name: 'Discussions' }).click();
  await p2.locator('.disc-row').first().click();
  // Bandeau « politique mise à jour » : on le ferme (sinon il recouvre la zone d'écriture)
  const ok = p2.getByRole('button', { name: 'J’ai compris' }); if (await ok.isVisible()) await ok.click();
  await p2.getByPlaceholder(/Écris un message/).fill('Bonjour coach, Léo sera en retard jeudi.');
  await p2.getByRole('button', { name: 'Envoyer' }).click();
  await expect(p2.locator('.bubble.me')).toContainText('Léo sera en retard');
  await page.goto('/app/#/messages');
  await page.getByRole('tab', { name: 'Discussions' }).click();
  await expect(page.locator('.disc-row.un')).toContainText('Léo sera en retard');
  await page.locator('.disc-row').first().click();
  await expect(page.locator('.bubble')).toContainText('Léo sera en retard');
});

test('Vie du club : le coach demande des bénévoles, le parent s’inscrit ; l’admin publie un document et exporte', async ({ page, browser }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/club-vie');
  await page.getByRole('button', { name: /Demander des bénévoles/ }).click();
  const sh = page.locator('.sheet');
  await sh.getByRole('button', { name: 'Table de marque' }).click();
  await sh.getByRole('button', { name: 'Publier le créneau' }).click();
  await expect(page.locator('.slot-card', { hasText: 'Table de marque' })).toContainText('Encore 2 places');

  const p2 = await (await browser.newContext()).newPage();
  await login(p2, 'parent');
  await p2.goto('/app/#/matchs');
  await p2.locator('.tiles').getByRole('link', { name: /Vie du club/ }).click();
  await p2.locator('.slot-card', { hasText: 'Table de marque' }).getByRole('button', { name: /Je m’inscris/ }).click();
  await expect(p2.locator('.slot-card', { hasText: 'Table de marque' })).toContainText('Marie D.');

  const p3 = await (await browser.newContext()).newPage();
  await login(p3, 'admin');
  await p3.goto('/app/#/club-vie/docs');
  await p3.getByRole('button', { name: /Ajouter un document/ }).click();
  const s3 = p3.locator('.sheet');
  await s3.getByPlaceholder(/Titre/).fill('Règlement du club');
  await s3.getByPlaceholder('https://…').fill('https://example.org/roi.pdf');
  await s3.getByRole('button', { name: 'Ajouter', exact: true }).click();
  await expect(p3.getByText('Règlement du club')).toBeVisible();
  await p2.goto('/app/#/club-vie/docs');
  await expect(p2.getByText('Règlement du club')).toBeVisible();
  await expect(p2.getByRole('button', { name: /Ajouter un document/ })).toHaveCount(0);

  // Raccourci « Envoyer une annonce » depuis l'accueil de l'Espace Club
  await p3.goto('/app/#/espace');
  await p3.locator('.quick-acts').getByRole('link', { name: 'Nouvelle annonce' }).click();
  await expect(p3.locator('.sheet')).toContainText('Nouvelle annonce');
  await p3.goto('/app/#/espace/club');
  await p3.getByRole('tab', { name: 'Accueil' }).click();
  const dl = p3.waitForEvent('download');
  await p3.getByRole('button', { name: 'Membres', exact: true }).click();
  const f = await dl;
  expect(f.suggestedFilename()).toMatch(/^membres-.*\.csv$/);
});

test('Espace Club : tri des cartes, tableau dans Collectif et notes sur 100 (staff seulement)', async ({ page }) => {
  // Émulateur seulement : 30 joueurs de référence dans la catégorie (U14 garçons), comme si plusieurs clubs avaient des feuilles
  const { buildRefs } = await import('../../shared/rating');
  const { admin } = await import('../../ops/lib/admin');
  const list = Array.from({ length: 30 }, (_, i) => ({ pts: i / 2, reb: i / 5, pd: i / 10, in: i / 10, ct: i / 20, bp: 3 - i / 15, adr: 0.2 + i / 100 }));
  await admin().db.doc('ratingRefs/U14-G').set({ ...buildRefs(list), at: Date.now() });
  await login(page, 'responsable');
  await page.goto('/app/#/espace/equipe/51656'); await ready(page);
  await page.getByRole('tab', { name: 'Joueurs' }).click();
  // Pas de tableau dans Joueurs : des cartes, triables
  await expect(page.locator('.stat-table')).toHaveCount(0);
  await page.getByLabel('Trier par').selectOption('pts');
  const pts = await page.locator('.pcard .pc-kpis div:first-child b').allInnerTexts();
  expect(pts.map(Number)).toEqual([...pts.map(Number)].sort((a, b) => b - a));
  // Note sur 100 : à partir de 3 matchs avec feuille, comparée à la catégorie
  // (d'autres tests importent des matchs : on compte les joueurs à 3 matchs ou plus au moment du test)
  await page.locator('.pcard').first().waitFor();
  const mj = (await page.locator('.pcard .pc-head small').allInnerTexts()).map((x) => Number(x.match(/(\d+) MJ/)?.[1] ?? 0));
  const rated = mj.filter((g) => g >= 3).length;
  expect(rated).toBeGreaterThan(0);
  if (rated) await expect(page.locator('.pcard .ovr').first()).toBeVisible();
  if (rated) await expect(page.getByText(/parmi 30 joueurs de la même catégorie/).first()).toBeVisible();
  await page.getByRole('tab', { name: 'Collectif' }).click();
  await expect(page.locator('table.stat-table.k2')).toBeVisible();
  if (rated) await expect(page.locator('table.k2 td .ovr').first()).toBeVisible();
  if (rated) await expect(page.locator('table.k2 th', { hasText: 'Note' })).toBeVisible();
});

test('Notes sur 100 : jamais dans BeHoop (parent)', async ({ page }) => {
  await login(page, 'parent');
  await page.goto('/app/#/stats-saison/51656'); await ready(page);
  await expect(page.getByRole('tab', { name: 'Léo' })).toBeVisible();
  await expect(page.locator('.ovr')).toHaveCount(0);
  await page.getByRole('tab', { name: 'L’équipe' }).click();
  await expect(page.getByText('Pts / match')).toBeVisible();
  await expect(page.locator('.insights')).toHaveCount(0);
});

test('Constats tirés des stats : équipe, joueur et match (staff seulement)', async ({ page }) => {
  // Un autre test rouvre une feuille (« Modifier la feuille ») : les 3 feuilles de démo, terminées
  const { admin } = await import('../../ops/lib/admin');
  for (const g of [465464, 465552, 465476]) await admin().db.doc(`liveStats/${g}_51656`).update({ status: 'final' });
  await login(page, 'responsable');
  await page.goto('/app/#/espace/equipe/51656'); await ready(page);
  await page.getByRole('tab', { name: 'Collectif' }).click();
  await expect(page.locator('.insights', { hasText: 'Constats de l’équipe' }).locator('li').first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('tab', { name: 'Joueurs' }).click();
  await page.locator('.pcard', { hasText: 'Léo' }).click();
  await expect(page.locator('.insights li').first()).toBeVisible({ timeout: 15_000 });
  // Le coach peut partager aux parents (message relu avant l'envoi) ou préparer un Hoop Camp sur mesure
  await page.getByRole('button', { name: 'Partager aux parents' }).click();
  await expect(page.getByText('Message privé aux parents de Léo (jamais au joueur).', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Message')).toHaveValue(/Voici quelques constats sur Léo/);
  await page.getByRole('button', { name: 'Fermer' }).click();
  await page.getByRole('button', { name: 'Hoop Camp sur mesure' }).click();
  await expect(page.getByLabel('Nom affiché aux joueurs')).toHaveValue('Sur mesure pour Léo');
  await page.getByRole('button', { name: 'Fermer' }).click();
  await page.goto('/app/#/espace/stats/6357-465476'); await ready(page);
  await expect(page.locator('.insights', { hasText: 'Constats du match' }).locator('li').first()).toBeVisible({ timeout: 15_000 });
});

test('Surclassé : fiche dans une autre équipe du club, toujours dans les stats U14 avec la pastille de sa catégorie', async ({ page }) => {
  await login(page, 'responsable');
  await page.goto('/app/#/espace/equipe/51656'); await ready(page);
  await page.getByRole('tab', { name: 'Joueurs' }).click();
  // Le coach U14 ne lit pas la fiche U12 : « autre équipe ↑ » (le serveur, absent de l'émulateur, donne la catégorie exacte)
  await expect(page.locator('.pcard', { hasText: 'Sami' })).toContainText('↑');
  await page.getByRole('tab', { name: 'Collectif' }).click();
  await expect(page.locator('table.k2 tr', { hasText: 'Sami' })).toContainText('↑');
  // Le coach U14 ouvre sa carte : sa fiche de stats U14 (pas sa fiche U12, qu'il ne voit pas)
  await page.getByRole('tab', { name: 'Joueurs' }).click();
  await page.locator('.pcard', { hasText: 'Sami' }).click();
  await expect(page).toHaveURL(/espace\/joueur\/sami~51656/);
  await expect(page.getByRole('heading', { name: 'Sami' })).toBeVisible();
  await expect(page.getByText('Match par match')).toBeVisible();
  await expect(page.getByText('Fiche introuvable')).toHaveCount(0);
  await page.screenshot({ path: '/tmp/claude-0/-home-user-BeHoop/9894562f-0648-533c-8139-744e35084784/scratchpad/sami-u14.png', fullPage: true });
  // L'admin du club lit la fiche : la catégorie exacte
  await page.context().clearCookies();
  const p2 = await page.context().browser()!.newPage();
  await login(p2, 'admin');
  await p2.goto('/app/#/espace/equipe/51656'); await ready(p2);
  await p2.getByRole('tab', { name: 'Joueurs' }).click();
  await expect(p2.locator('.pcard', { hasText: 'Sami' })).toContainText('PU12HM A ↑');
  await p2.locator('.pcard', { hasText: 'Sami' }).click();
  await expect(p2.getByRole('link', { name: 'Fiche principale : PU12HM A' })).toBeVisible();
  await expect(p2.getByText('Match par match')).toBeVisible();
});

test('Jouer : le ballon ouvre Passe, Alley-oop et le Vestiaire ; le Vestiaire range les créations', async ({ page }) => {
  await login(page, 'parent');
  await page.goto('/app/#/fil');
  await page.getByRole('button', { name: 'Jouer' }).click();
  const menu = page.getByRole('dialog', { name: 'Jouer' });
  await expect(menu.getByRole('link', { name: /Passe/ })).toBeVisible();
  await expect(menu.getByRole('link', { name: /Alley-oop/ })).toBeVisible();
  await menu.getByRole('link', { name: /Vestiaire/ }).click();
  await expect(page).toHaveURL(/#\/vestiaire/);
  await expect(menu).toHaveCount(0);
  await page.getByRole('tab', { name: 'Mes créations' }).click();
  await expect(page.locator('.lib-actions').getByRole('link', { name: /Alley-oop/ })).toHaveAttribute('href', '#/montage/new');
  // Une Passe (message) publiée se retrouve dans « Mes créations »
  await page.locator('.lib-actions').getByRole('link', { name: /Passe/ }).click();
  await page.locator('#tg').selectOption({ index: 1 });
  await page.locator('#tx').fill('Bravo à toute l’équipe');
  await page.getByRole('button', { name: 'Publier', exact: true }).click();
  await expect(page.getByText('Publié !')).toBeVisible();
  await page.goto('/app/#/vestiaire');
  await page.getByRole('tab', { name: 'Mes créations' }).click();
  await expect(page.getByText('Bravo à toute l’équipe')).toBeVisible();
  // Ancien lien de notification : l'onglet équipe mène au tableau de bord Saison
  await page.goto('/app/#/equipes');
  await expect(page).toHaveURL(/#\/matchs$/);
  await expect(page.locator('.tiles').getByRole('link', { name: /Matchs/ })).toBeVisible();
});

test('studio : texte ajouté, dupliqué, annulé, enregistré ; ancien lien du best-of', async ({ page }) => {
  let saved: { title: string; items: { k: string; t?: string }[] } | null = null;
  await page.route(/\/api\/studio\/(sources|save)$/, (r) => {
    const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (r.request().url().endsWith('/save')) { saved = r.request().postDataJSON().studio; return r.fulfill({ json: { id: 'a'.repeat(16) }, headers }); }
    return r.fulfill({ json: { videos: [], moments: [], photos: [] }, headers });
  });
  await login(page, 'joueur');
  await page.goto('/app/#/studio');
  await page.locator('.sx-bar').getByRole('button', { name: 'Ajouter' }).click();
  await page.locator('.sx-pan').getByRole('button', { name: 'Écran de texte' }).click();
  await page.locator('.sx-pan textarea').fill('FINALE');
  await expect(page.locator('.sx-c')).toHaveCount(2); // texte et carte de fin
  await page.locator('.sx-pan').getByRole('button', { name: 'Dupliquer' }).click();
  await expect(page.locator('.sx-c')).toHaveCount(3);
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.locator('.sx-c')).toHaveCount(2);
  await expect.poll(() => saved?.items.map((b) => `${b.k}:${b.t}`)).toEqual(['text:FINALE']);
  await page.goto('/app/#/bestof/nouveau');
  await expect(page.locator('.sheet')).toContainText('Moment');
});

test('studio : affiche animée — match choisi, aller et retour, texte à effet, rien ne déborde', async ({ page }) => {
  let saved: { items: { k: string; fx?: string; p?: { o: string; s: string; leg?: string; h?: { n: string }; a?: { n: string }; dt?: string } }[] } | null = null;
  await page.route(/\/api\/studio\/(sources|save)$/, (r) => {
    const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (r.request().url().endsWith('/save')) { saved = r.request().postDataJSON().studio; return r.fulfill({ json: { id: 'a'.repeat(16) }, headers }); }
    return r.fulfill({ json: { videos: [], moments: [], photos: [] }, headers });
  });
  await login(page, 'joueur');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/#/studio');
  await page.locator('.sx-bar').getByRole('button', { name: 'Ajouter' }).click();
  const pan = page.locator('.sx-pan'); await pan.getByRole('button', { name: 'Affiche animée' }).click();
  await expect(page.locator('.sx-drawn > div > div').first()).toContainText('JOUR DE', { ignoreCase: true });
  await pan.getByRole('button', { name: 'Choisir le match' }).click();
  await page.locator('.sheet').getByRole('button', { name: 'Autre club' }).click();
  await page.getByPlaceholder('Nom ou ville du club').fill('stambruges'); await page.locator('.sheet .row').first().click();
  await page.locator('.sheet').getByRole('button', { name: 'Joués' }).click(); await page.locator('.sheet .row').first().click();
  await pan.getByRole('button', { name: 'Aller et retour' }).click(); await pan.locator('.sx-psts button', { hasText: 'Duel' }).click();
  await expect.poll(() => { const p = saved?.items[0]?.p; return p && [p.o, p.s, p.leg, !!p.h?.n && !!p.a?.n, !!p.dt]; }).toEqual(['match', 'duel', 'deux', true, true]);
  for (const [w, h] of [[360, 640], [820, 1180], [1280, 720]]) {
    await page.setViewportSize({ width: w, height: h });
    expect(await pan.evaluate((p) => p.scrollWidth - p.clientWidth), `${w} px`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 390, height: 844 }); await pan.locator('.sx-head').getByRole('button', { name: 'Fermer' }).click();
  await page.locator('.sx-bar').getByRole('button', { name: 'Ajouter' }).click(); await pan.getByRole('button', { name: 'Écran de texte' }).click();
  await pan.getByRole('button', { name: 'Lettres qui montent' }).click();
  await expect.poll(() => saved?.items[1]?.fx).toBe('rise');
  // Taille des textes : le titre agrandi est enregistré, et l'affiche redessinée ne déborde pas
  await page.locator('.sx-c').first().click(); await pan.getByRole('button', { name: 'Titre : plus grand' }).click(); await pan.getByRole('button', { name: 'Titre : plus grand' }).click();
  await expect.poll(() => (saved?.items[0].p as { z?: { title?: number } } | undefined)?.z?.title).toBe(2); await expect(pan.getByRole('button', { name: 'Remettre' })).toBeVisible();
});

test('studio : musique « Ça monte » — l’explosion du morceau tombe sur l’élément choisi', async ({ page }) => {
  let saved: { music?: { id: string; start: number } | null } | null = null;
  const peaks = Array.from({ length: 240 }, (_, i) => (i < 60 ? 25 : 90)); // 240 s, explose à 60 s
  await page.route(/\/api\/(studio\/(sources|save)|music|music\/wave)$/, (r) => {
    const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' }, u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (u.endsWith('/save')) { saved = r.request().postDataJSON().studio; return r.fulfill({ json: { id: 'a'.repeat(16) }, headers }); }
    if (u.endsWith('/wave')) return r.fulfill({ json: { peaks, dur: 240 }, headers });
    if (u.endsWith('/music')) return r.fulfill({ json: { available: true, tracks: [{ id: '1', title: 'Essai', artist: 'Artiste', duration: 240, audio: 'https://prod-1.storage.jamendo.com/x.mp3', image: null, license: 'CC BY 3.0', url: '', drop: 60, voice: false }] }, headers });
    return r.fulfill({ json: { videos: [], moments: [], photos: [] }, headers });
  });
  await page.route(/jamendo\.com/, (r) => r.abort());
  await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/app/#/studio');
  const pan = page.locator('.sx-pan'), add = async () => { await page.locator('.sx-bar').getByRole('button', { name: 'Ajouter' }).click(); await pan.getByRole('button', { name: 'Écran de texte' }).click(); await pan.locator('.sx-head').getByRole('button', { name: 'Fermer' }).click(); };
  await add(); await add(); await add();
  await page.locator('.sx-bar').getByRole('button', { name: 'Musique' }).click();
  await expect(pan.getByRole('button', { name: 'Ça monte' })).toBeVisible(); await expect(pan.getByRole('button', { name: 'Rock' })).toHaveCount(0);
  await pan.getByRole('button', { name: 'Choisir', exact: true }).click();
  await expect.poll(() => saved?.music?.start).toBeGreaterThan(50); const st = saved!.music!.start;
  // Un autre élément : la musique avance ou recule d'exactement l'écart entre les deux (3 s par écran, moins le fondu)
  const chips = pan.locator('.sx-hit .chip', { hasText: /^\d\. / }), other = (await chips.nth(0).getAttribute('class'))!.includes('on') ? 1 : 0; await chips.nth(other).click();
  await expect(chips.nth(other)).toHaveClass(/on/); await expect.poll(() => Math.abs((saved?.music?.start ?? st) - st)).toBeCloseTo(2.5, 1);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
});

test('alley-oop : l’écran « Vérifier » tient sur petit téléphone, tablette et grand écran', async ({ page }) => {
  await login(page, 'joueur');
  const id = 'abcdefabcdefabcd', side = (name: string, color: string) => ({ name, logo: '', color, awbbTeamId: 1 });
  const media = [1, 2, 3, 4].map((q) => ({ id: `m${q}`, r2Key: `x:${q}000:1`, kind: 'video', name: `v${q}.mov`, takenAt: 1e12 + q, duration: 60, quarter: q, order: q }));
  const scores = [[14, 11], [30, 26], [44, 41], [61, 58]];
  await page.evaluate(([k, d]) => localStorage.setItem(k, d), [`behoop.montage.${id}`, JSON.stringify({ id, gameId: 1, teamId: 1, youth: false, remember: false, step: 2, media,
    settings: { home: side('Royal Basket Exemple Namur', '#1f9d55'), away: side('Les Visiteurs du Nord', '#e8363d'), date: '2026-01-10', time: '15:00', venue: 'Salle', competition: 'U14', scores, title: 'A vs B', photos: { q1: [], q2: [], q3: [], fin: [] } } })]);
  await page.goto(`/app/#/montage/${id}`);
  for (const [w, h] of [[360, 640], [768, 1024], [1280, 720], [1920, 1080]]) {
    await page.setViewportSize({ width: w, height: h });
    await expect(page.locator('.mo-sc .stepper')).toHaveCount(8);
    await expect(page.getByRole('button', { name: 'Générer la vidéo' })).toBeInViewport({ ratio: 1 });
    // Rien ne dépasse de sa carte (boutons du score, date, heure)
    expect(await page.evaluate(() => [...document.querySelectorAll('.mo .group')].flatMap((g) => { const r = g.getBoundingClientRect(); return [...g.querySelectorAll('button,input')].filter((x) => { const b = x.getBoundingClientRect(); return b.width > 0 && (b.right > r.right + 1 || b.left < r.left - 1); }).map((x) => x.outerHTML.slice(0, 80)); })), `${w} px`).toEqual([]);
  }
  await page.locator('.mo-sc .stepper').first().getByRole('button', { name: 'Plus' }).click();
  await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).settings.scores[0][0], `behoop.montage.${id}`)).toBe(15);
});

test('studio : l’aperçu enchaîne avec ses transitions et la musique ne se coupe pas, avec les règles des téléphones', async ({ page }) => {
  // Un lecteur jamais lancé par un toucher est refusé, et un lecteur sonore qui démarre met les autres en pause
  await page.addInitScript(() => {
    const w = window as unknown as { cuts: number; refused: number }; w.cuts = 0; w.refused = 0; let on = false; const free = new WeakSet<HTMLMediaElement>(), all = new Set<HTMLMediaElement>(), p0 = HTMLMediaElement.prototype.play;
    for (const k of ['click', 'keydown', 'touchend']) window.addEventListener(k, (e) => { if (e.isTrusted) { on = true; setTimeout(() => { on = false; }, 0); } }, true);
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { all.add(this); if (on) free.add(this); if (!free.has(this)) { w.refused++; return Promise.reject(new DOMException('', 'NotAllowedError')); }
      if (!this.muted) all.forEach((o) => { if (o !== this && !o.muted && !o.paused) { o.pause(); w.cuts++; } }); return p0.call(this); };
  });
  const clip = readFileSync(new URL('./fixtures/passage.webm', import.meta.url)), rate = 8000, wav = Buffer.alloc(44 + rate * 2 * 40);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  await page.route(/jamendo\.com|test-passage|\/api\/(studio\/(sources|save)|music|music\/wave)$/, (r) => {
    const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type,range' }, u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (u.includes('jamendo')) return r.fulfill({ body: wav, contentType: 'audio/wav', headers });
    if (u.includes('test-passage')) { const q = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range ?? ''), a = q ? Number(q[1]) : 0, z = q?.[2] ? Number(q[2]) : clip.length - 1; return r.fulfill({ status: 206, body: clip.subarray(a, z + 1), contentType: 'video/webm', headers: { ...headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${z}/${clip.length}` } }); }
    if (u.endsWith('/save')) return r.fulfill({ json: { id: 'a'.repeat(16) }, headers });
    if (u.endsWith('/wave')) return r.fulfill({ json: { peaks: Array.from({ length: 40 }, () => 60), dur: 40 }, headers });
    if (u.endsWith('/music')) return r.fulfill({ json: { available: true, tracks: [{ id: '1', title: 'Essai', artist: 'Artiste', duration: 40, audio: 'https://prod-1.storage.jamendo.com/x.mp3', image: null, license: 'CC BY 3.0', url: '', voice: false }] }, headers });
    return r.fulfill({ json: { videos: [], photos: [], moments: ['Un', 'Deux', 'Trois'].map((title, i) => ({ id: String(i + 1).repeat(16), matchVideoId: 'x', title, poster: null, key: `test-passage-${i}.webm`, net: 2.5 })) }, headers });
  });
  page.setDefaultTimeout(8000); await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/app/#/studio');
  const pan = page.locator('.sx-pan'), bar = page.locator('.sx-bar');
  for (const n of ['Un', 'Deux', 'Trois']) { await bar.getByRole('button', { name: 'Ajouter' }).click(); await pan.getByRole('button', { name: 'Moment', exact: true }).click(); await page.getByText(n, { exact: true }).first().click(); await page.locator('.sheet').getByRole('button', { name: /Ajouter/ }).first().click(); await expect(page.locator('.sheet')).toHaveCount(0); await pan.or(bar).first().waitFor(); const x = pan.locator('.sx-head').getByRole('button', { name: 'Fermer' }); if (await x.count()) await x.click(); }
  await bar.getByRole('button', { name: 'Musique' }).click(); await pan.getByRole('button', { name: 'Choisir', exact: true }).click(); await expect(pan.getByRole('button', { name: 'Choisir', exact: true })).toHaveCount(0);
  await page.locator('.sx-c').first().click({ position: { x: 5, y: 20 } }); await page.locator('.sx-play.go').waitFor({ state: 'detached' });
  await page.evaluate(() => { const w = window as unknown as { log: { mix: boolean; mus: boolean; snd: number; run: number }[]; __stage: { state: { on: boolean } } }; w.log = [];
    (function f() { const v = [...document.querySelectorAll<HTMLVideoElement>('.sx-stage video')].map((e) => ({ e, c: getComputedStyle(e.parentElement!) })).filter((x) => x.c.visibility === 'visible' && x.e.style.visibility === 'visible');
      if (document.querySelector('.sx-play.go')) w.log.push({ mix: v.length === 2 && v.some((x) => Number(x.c.opacity) > 0.15 && Number(x.c.opacity) < 0.85 && x.e.currentTime > 0), mus: !!w.__stage?.state.on, snd: v.filter((x) => !x.e.muted).length, run: v.filter((x) => !x.e.paused).length }); requestAnimationFrame(f); })(); });
  await page.locator('.sx-play').click(); await page.waitForTimeout(7000);
  const r = await page.evaluate(() => { const w = window as unknown as { log: { mix: boolean; mus: boolean; snd: number; run: number }[]; cuts: number; refused: number }; let mixes = 0; w.log.forEach((x, i) => { if (x.mix && !w.log[i - 1]?.mix) mixes++; }); const from = w.log.findIndex((x) => x.mus); return { mixes, from, off: w.log.slice(Math.max(0, from)).filter((x) => !x.mus).length, two: w.log.filter((x) => x.snd > 1).length, cuts: w.cuts, n: w.log.length }; });
  expect(r.cuts).toBe(0); expect(r.two).toBe(0); expect(r.mixes).toBeGreaterThanOrEqual(2); expect(r.from).toBeGreaterThanOrEqual(0); expect(r.from).toBeLessThan(30); expect(r.off).toBe(0);
});
test('studio : musique sur mesure, écoute, explosion sur l’action choisie, refaite quand le montage change', async ({ page }) => {
  let saved: { music?: { id: string }; items: { hit?: number; d?: number }[] } | null = null;
  await page.route(/\/api\/(studio\/(sources|save)|music)$/, (r) => {
    const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' }, u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (u.endsWith('/save')) { saved = r.request().postDataJSON().studio; return r.fulfill({ json: { id: 'b'.repeat(16) }, headers }); }
    return r.fulfill({ json: u.endsWith('/music') ? { available: false, tracks: [] } : { videos: [], photos: [], moments: [] }, headers });
  });
  page.setDefaultTimeout(8000); await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/app/#/studio');
  const pan = page.locator('.sx-pan'), bar = page.locator('.sx-bar'), st = () => page.evaluate(() => (window as unknown as { __stage: { state: { on: boolean; pos: number | null } } }).__stage.state);
  for (let i = 0; i < 4; i++) { await bar.getByRole('button', { name: 'Ajouter' }).click(); await pan.getByRole('button', { name: 'Écran de texte' }).click(); await expect(page.locator('.sx-c')).toHaveCount(i + 2); await pan.locator('.sx-head').getByRole('button', { name: 'Fermer' }).click(); }
  await bar.getByRole('button', { name: 'Musique' }).click(); await expect(pan.locator('.sx-own .mus-row')).toHaveCount(5);
  await pan.locator('.sx-own').getByRole('button', { name: 'Écouter' }).nth(1).click(); await expect(pan.locator('.sx-own').getByRole('button', { name: 'Pause' })).toHaveCount(1);
  if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/own1.png` });
  await pan.getByRole('button', { name: 'Choisir Trap' }).click(); await expect(pan.locator('.mus-sel')).toContainText('Sur mesure pour ton montage');
  await pan.locator('.sx-hit .chip').filter({ hasText: /^4\./ }).click(); await expect.poll(() => saved?.items.map((x) => x.hit ?? null)).toEqual([null, null, null, 0]); expect(saved!.music!.id).toBe('bh-trap');
  await expect(page.locator('.sx-mu .sx-bars')).toHaveCount(1); if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/own2.png` });
  await pan.getByRole('button', { name: 'Caler les coupes' }).click(); await expect(page.getByText(/coupes? calées? sur le rythme/)).toBeVisible();
  // Lecture : la musique suit le montage, sans se couper
  await expect(pan.locator('.mus-sel').getByRole('button', { name: 'Pause' })).toHaveCount(1); await page.waitForTimeout(400); await expect(page.locator('.sx-play.go')).toHaveCount(0);
  await page.locator('.sx-play').click(); await expect(pan.locator('.mus-sel').getByRole('button', { name: 'Pause' })).toHaveCount(0); await expect.poll(async () => (await st()).on).toBe(true); const a = (await st()).pos!; await page.waitForTimeout(1500); expect((await st()).pos! - a).toBeGreaterThan(1.2);
});
test('studio : appli installée, la barre du bas est entière et au bord, page raccourcie par le système ou non', async ({ page, context }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { value: true }); Object.defineProperty(screen, 'width', { value: 430 }); Object.defineProperty(screen, 'height', { value: 932 }); });
  // Règles de l'appli installée appliquées telles quelles (le navigateur de test ne sait pas se dire « installé »)
  await page.route(/\.css(\?|$)/, async (r) => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()).replace(/\(display-mode: ?standalone\)( and \(pointer: ?coarse\))?/g, '(min-width: 1px)') }); });
  await page.route(/\/api\/studio\/(sources|save)$/, (r) => { const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' }; return r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers }) : r.fulfill({ json: { id: 'c'.repeat(16), videos: [], photos: [], moments: [] }, headers }); });
  const cdp = await context.newCDPSession(page); await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: 59, bottom: 34 } } as never);
  await page.setViewportSize({ width: 430, height: 873 }); await login(page, 'joueur'); await page.goto('/app/#/studio');
  for (const h of [873, 932, 873]) {
    await page.setViewportSize({ width: 430, height: h }); await page.waitForTimeout(700);
    const m = await page.evaluate(() => { const r = (q: string) => document.querySelector(q)!.getBoundingClientRect(), l = [...document.querySelectorAll('.sx-bar button span')].map((e) => e.getBoundingClientRect().bottom); return { bar: r('.sx-bar').bottom, txt: Math.max(...l), top: r('.sx-top').top }; });
    expect(m.bar, `${h}`).toBeCloseTo(h, 0); expect(m.txt).toBeLessThan(h - 2); expect(932 - m.txt).toBeGreaterThan(h === 932 ? 24 : 59); expect(h - m.txt).toBeLessThan(h === 932 ? 48 : 22); expect(m.top).toBeGreaterThanOrEqual(80);
    if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/bar${h}.png`, scale: 'css' });
  }
});
test('studio : morceau du catalogue qui explose tôt — l’explosion peut tomber sur n’importe quel passage', async ({ page }) => {
  // 60 s : calme, explose à 10 s, accalmie de 25 à 35 s, explose encore
  const rate = 8000, D = 60, wav = Buffer.alloc(44 + rate * 2 * D); wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < rate * D; i++) { const x = i / rate; wav.writeInt16LE(Math.round((x < 10 ? 0.1 : 0.7) * 32000 * Math.sin(x * 900) * Math.exp(-((x * 2) % 1) * 5)), 44 + i * 2); }
  let m: { start: number; loop?: [number, number] } | null = null;
  await page.route(/jamendo\.com|\/api\/(studio\/(sources|save)|music|music\/wave)$/, (r) => {
    const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type,range' }, u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (u.includes('jamendo')) return r.fulfill({ body: wav, contentType: 'audio/wav', headers });
    if (u.endsWith('/save')) { m = r.request().postDataJSON().studio.music; return r.fulfill({ json: { id: 'd'.repeat(16) }, headers }); }
    if (u.endsWith('/wave')) return r.fulfill({ json: { peaks: Array.from({ length: 240 }, (_, i) => (i < 40 || (i >= 100 && i < 140) ? 15 : 90)), dur: D }, headers });
    if (u.endsWith('/music')) return r.fulfill({ json: { available: true, tracks: [{ id: '1', title: 'Essai', artist: 'Artiste', duration: D, audio: 'https://prod-1.storage.jamendo.com/x.mp3', image: null, license: 'CC BY 3.0', url: '', voice: false }] }, headers });
    return r.fulfill({ json: { videos: [], moments: [], photos: [] }, headers });
  });
  page.setDefaultTimeout(8000); await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/app/#/studio'); const pan = page.locator('.sx-pan'), bar = page.locator('.sx-bar');
  for (let i = 0; i < 7; i++) { await bar.getByRole('button', { name: 'Ajouter' }).click(); await pan.getByRole('button', { name: 'Écran de texte' }).click(); await pan.locator('.sx-head').getByRole('button', { name: 'Fermer' }).click(); }
  await bar.getByRole('button', { name: 'Musique' }).click(); await pan.getByRole('button', { name: 'Choisir', exact: true }).click();
  const chips = pan.locator('.sx-hit .chip', { hasText: /^\d\. / }); await expect(chips).toHaveCount(6); await chips.nth(5).click(); // 7e écran, à 15 s
  await expect.poll(() => m?.loop?.length).toBe(2); expect(m!.start).toBeCloseTo(-5, 0); await expect(chips.nth(5)).toHaveClass(/on/);
  if (process.env.OWNSHOT) { await chips.nth(5).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.OWNSHOT}/hit.png` }); }
  // Le morceau tel quel : sa deuxième explosion (35 s) tombe au même instant ; puis retour au calme tout du long
  const seg = pan.locator('.seg'); await seg.getByRole('button', { name: 'Morceau tel quel' }).click(); await expect.poll(() => m?.start).toBeCloseTo(20, 0); expect(m!.loop).toBeUndefined();
  await seg.getByRole('button', { name: 'Calme' }).click(); await expect.poll(() => m?.loop?.length).toBe(2); expect(m!.start).toBeCloseTo(-5, 0);
  const st = () => page.evaluate(() => (window as unknown as { __stage: { state: { on: boolean; pos: number } } }).__stage.state);
  await page.locator('.sx-c').first().click({ position: { x: 5, y: 20 } }); await page.waitForTimeout(500); await page.locator('.sx-play').click(); await expect.poll(async () => (await st()).on).toBe(true); expect((await st()).pos).toBeLessThan(1);
  // Le morceau qui explose plus tard dans le montage redevient normal pour un passage du début
  await pan.locator('.sx-head').getByRole('button', { name: 'Fermer' }).click(); await bar.getByRole('button', { name: 'Musique' }).click(); await chips.nth(0).click(); await expect.poll(() => m?.loop).toBeUndefined(); expect(m!.start).toBeGreaterThan(5);
});
/** Document écrit directement dans l'émulateur (droits du serveur) */
const seedDoc = async (path: string, o: object) => { const v = (x: unknown): object => x === null ? { nullValue: null } : typeof x === 'string' ? { stringValue: x } : typeof x === 'boolean' ? { booleanValue: x } : typeof x === 'number' ? { doubleValue: x } : Array.isArray(x) ? { arrayValue: { values: x.map(v) } } : { mapValue: { fields: Object.fromEntries(Object.entries(x as object).map(([k, y]) => [k, v(y)])) } };
  const r = await fetch(`http://127.0.0.1:8080/v1/projects/demo-behoop/databases/(default)/documents/${path}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify((v(o) as { mapValue: object }).mapValue) }); if (!r.ok) throw new Error(await r.text()); };
const myUid = (page: Page) => page.evaluate(() => new Promise<string>((ok, no) => { const q = indexedDB.open('firebaseLocalStorageDb'); q.onerror = no; q.onsuccess = () => { const a = q.result.transaction('firebaseLocalStorage').objectStore('firebaseLocalStorage').getAll(); a.onsuccess = () => ok(a.result.map((x: { value?: { uid?: string } }) => x.value?.uid).find(Boolean) ?? ''); }; }));

test('studio : l’aperçu lit les matchs en 1080p, son cadrage suit l’image affichée, et s’allège si la connexion est lente', async ({ page }) => {
  // Téléphone qui lit le HLS sans aide : la vidéo d'essai répond à la place des listes
  await page.addInitScript(() => { const c = HTMLMediaElement.prototype.canPlayType; HTMLMediaElement.prototype.canPlayType = function (x: string) { return /mpegurl/.test(x) ? 'maybe' : c.call(this, x); };
    const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')!; Object.defineProperty(HTMLMediaElement.prototype, 'src', { ...d, set(x: string) { d.set!.call(this, x.replace(/\.m3u8$/, '.video')); } }); });
  const clip = readFileSync(new URL('./fixtures/passage.webm', import.meta.url)), asked: string[] = []; let hang = false;
  await page.route(/essai-match|\/api\/studio\/(sources|save)$/, (r) => {
    const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type,range' }, u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (u.includes('essai-match')) { asked.push(u.replace(/.*essai-match\//, '')); if (hang && u.includes('1080p')) return; const q = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range ?? ''), a = q ? Number(q[1]) : 0, z = q?.[2] ? Number(q[2]) : clip.length - 1; return r.fulfill({ status: 206, body: clip.subarray(a, z + 1), contentType: 'video/webm', headers: { ...headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${z}/${clip.length}` } }); }
    if (u.endsWith('/save')) return r.fulfill({ json: { id: 'e'.repeat(16) }, headers });
    return r.fulfill({ json: { videos: [{ id: 'matchessai', title: 'Essai', date: '2026-10-10', poster: null, master: 'essai-match/master.m3u8', look: true, duration: 4, home: 'A', away: 'B', chapters: [] }], photos: [], moments: [] }, headers });
  });
  page.setDefaultTimeout(8000); await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 });
  await seedDoc(`bestofs/${'e'.repeat(16)}`, { kind: 'studio', authorUid: await myUid(page), visibility: 'private', status: 'draft', title: 'Essai', studio: { title: 'Essai', format: 'v', endCard: false, matchSound: true, music: null, items: [{ k: 'clip', v: 'matchessai', s: 0, e: 3.8, fit: 'full', pos: 0.5, zf: 1.6, tr: 'cut', keys: [{ t: 0, pos: 0 }, { t: 1.8, pos: 1 }, { t: 3.6, pos: 0 }] }] } });
  await page.goto(`/app/#/studio/${'e'.repeat(16)}`); await page.locator('.sx-c').first().waitFor(); await expect.poll(() => asked.length).toBeGreaterThan(0);
  await page.waitForTimeout(800); await page.locator('.sx-play').click();
  // Le cadre ne bouge jamais entre deux images de la vidéo (15 par seconde ici, écran à 60)
  const r = await page.evaluate(() => new Promise<{ moves: number; between: number; frames: number }>((ok) => {
    const el = [...document.querySelectorAll<HTMLVideoElement>('.sx-stage video')].find((v) => !v.paused || v.currentSrc)!; let n = 0, seen = -1, last = '', moves = 0, between = 0; const t0 = performance.now();
    el.requestVideoFrameCallback(function f() { n++; el.requestVideoFrameCallback(f); });
    (function f() { const p = el.style.objectPosition; if (last && p !== last) { moves++; if (n === seen) between++; } if (p !== last) seen = n; last = p; if (performance.now() - t0 < 2500) requestAnimationFrame(f); else ok({ moves, between, frames: n }); })(); }));
  if (process.env.OWNSHOT) console.log('cadrage', r, asked[0]);
  expect(asked.every((x) => x.startsWith('1080p/index.video'))).toBe(true); expect(r.moves).toBeGreaterThan(8); expect(r.between).toBeLessThanOrEqual(1);
  // Connexion trop lente : au bout de quelques secondes, la qualité automatique prend le relais
  hang = true; asked.length = 0; await page.goto('/app/#/fil'); await page.goto(`/app/#/studio/${'e'.repeat(16)}`); await page.reload();
  await expect.poll(() => asked.some((x) => x.startsWith('master.video')), { timeout: 12_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLVideoElement>('.sx-stage video')].some((v) => v.readyState >= 2)), { timeout: 8000 }).toBe(true);
});

test('montage : miniature du début ou de la fin, au choix sur sa page', async ({ page }) => {
  const id = 'f'.repeat(16), img = readFileSync(new URL('../../icons/emblem-dark-128.webp', import.meta.url)); let sent: { thumb?: string } | null = null;
  await page.route(/essai-mini|\/api\/bestof\/update$/, (r) => { const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers }); if (r.request().url().includes('essai-mini')) return r.fulfill({ body: img, contentType: 'image/webp', headers }); sent = r.request().postDataJSON(); return r.fulfill({ json: { ok: true }, headers }); });
  await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 });
  await seedDoc(`bestofs/${id}`, { kind: 'studio', authorUid: await myUid(page), visibility: 'team', teamIdPrivate: 1, status: 'ready', title: 'Essai', r2Key: 'essai-mini/v.mp4', posterKey: 'essai-mini/a.jpg', duration: 12, thumbs: { start: 'essai-mini/a.jpg', end: 'essai-mini/z.jpg', plain: ['end'] }, files: { start: 'essai-mini/a.mp4', end: 'essai-mini/z.mp4' }, studio: { format: 'v', items: [] } });
  await page.goto(`/app/#/bestof/${id}`); const g = page.getByRole('radiogroup', { name: 'Miniature' });
  await expect(g.getByRole('radio', { name: 'Début' })).toBeChecked(); await expect(page.getByText('le lien partagé montre l’autre image')).toBeVisible();
  await g.getByRole('radio', { name: 'Fin' }).click(); await expect.poll(() => sent?.thumb).toBe('end'); await expect(g.getByRole('radio', { name: 'Fin' })).toBeChecked(); await expect(page.getByText('le lien partagé montre l’autre image')).toHaveCount(0);
  // Le fichier téléchargé suit le choix, et un nouveau choix demande un nouveau fichier
  const got: string[] = []; page.on('request', (r) => { if (/essai-mini\/[az]\.mp4/.test(r.url())) got.push(r.url().slice(-5)); });
  await page.getByRole('button', { name: 'Enregistrer dans Photos', exact: true }).click(); await expect(page.getByRole('button', { name: /Photos \/ YouTube/ })).toBeVisible(); expect(got.at(-1)).toBe('z.mp4');
  await g.getByRole('radio', { name: 'Début' }).click(); await page.getByRole('button', { name: 'Enregistrer dans Photos', exact: true }).click(); await expect.poll(() => got.at(-1)).toBe('a.mp4');
  if (process.env.OWNSHOT) { await g.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.OWNSHOT}/mini.png` }); }
});

test('montage : « Ajouter au calendrier » sur l’affiche et sous la vidéo ; QR code au choix dans le Studio', async ({ page }) => {
  const id = 'c'.repeat(16), clip = readFileSync(new URL('./fixtures/passage.webm', import.meta.url)); let saved: { items: { p?: { qr?: boolean; ti?: number[]; dt?: string } }[] } | null = null;
  await page.route(/essai-date|\/api\/studio\/(sources|save)$/, (r) => { const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type,range' }, u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    if (u.includes('essai-date')) { const q = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range ?? ''), a = q ? Number(q[1]) : 0, z = q?.[2] ? Number(q[2]) : clip.length - 1; return r.fulfill({ status: 206, body: clip.subarray(a, z + 1), contentType: 'video/webm', headers: { ...headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${z}/${clip.length}` } }); }
    if (u.endsWith('/save')) { saved = r.request().postDataJSON().studio; return r.fulfill({ json: { id }, headers }); } return r.fulfill({ json: { videos: [], photos: [], moments: [] }, headers }); });
  await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 });
  const ev = [{ n: 'Lions – Tigres (U14, aller)', d: '2099-01-16', h: '15:00', p: 'Salle A' }, { n: 'Lions – Tigres (U14, retour)', d: '2099-01-23' }], doc = { kind: 'studio', authorUid: await myUid(page), visibility: 'private', status: 'ready', title: 'Essai', r2Key: 'essai-date/v.mp4', duration: 4, studio: { format: 'v', items: [] }, dates: [{ at: 1, to: 2.5, ev }] };
  await seedDoc(`bestofs/${id}`, doc); await page.goto(`/app/#/bestof/${id}`); const over = page.locator('.bo-cal'), at = (x: number) => page.locator('.bo-vid video').evaluate((v: HTMLVideoElement, t) => { v.currentTime = t; }, x);
  await expect(page.locator('.bo-calb button')).toBeVisible(); await page.locator('.bo-vid video').evaluate((v: HTMLVideoElement) => new Promise((ok) => (v.readyState ? ok(0) : v.addEventListener('loadedmetadata', ok, { once: true }))));
  await at(0.5); await page.waitForTimeout(300); await expect(over).toHaveCount(0); await at(2); await expect(over).toBeVisible(); for (const w of [150, 180, 330]) { await page.locator('.bo-vid video').evaluate((v: HTMLVideoElement, x) => { v.style.width = `${x}px`; }, w); expect(await over.evaluate((o) => { const a = o.getBoundingClientRect(), b = o.firstElementChild!.getBoundingClientRect(); return b.left >= a.left && b.right <= a.right && b.height < 50; }), `${w} px`).toBe(true); } if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/cal1.png` }); await over.click();
  const sh = page.locator('.sheet'); await expect(sh.getByText('Lions – Tigres (U14, retour)')).toBeVisible(); await expect(sh.getByRole('link', { name: 'Ajouter les 2 dates' })).toHaveAttribute('href', new RegExp(`/q/${id}\\.ics$`));
  if (process.env.OWNSHOT) { await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.OWNSHOT}/cal2.png` }); } await sh.getByRole('button', { name: 'Fermer' }).click(); await at(3.2); await expect(over).toHaveCount(0);
  await seedDoc(`bestofs/${id}`, { ...doc, dates: [{ at: 1, to: 2.5, ev: [{ n: 'Passé', d: '2020-01-16' }] }] }); await expect(page.locator('.bo-calb')).toHaveCount(0);
  // Studio : éteint au départ, demande une date, puis dessiné sur l'affiche
  await page.goto('/app/#/studio'); const pan = page.locator('.sx-pan'); await page.locator('.sx-bar').getByRole('button', { name: 'Ajouter' }).click(); await pan.getByRole('button', { name: 'Affiche animée' }).click();
  const qr = pan.getByRole('checkbox', { name: /QR code/ }); await expect(qr).not.toBeChecked(); await expect(qr).toBeDisabled();
  await pan.getByRole('button', { name: 'Choisir le match' }).click(); await page.locator('.sheet').getByRole('button', { name: 'Autre club' }).click(); await page.getByPlaceholder('Nom ou ville du club').fill('stambruges'); await page.locator('.sheet .row').first().click();
  await page.locator('.sheet').getByRole('button', { name: 'Joués' }).click(); await page.locator('.sheet .row').first().click(); await expect(qr).toBeEnabled(); await expect(page.locator('.sx-drawn svg path[d^="M"][fill="#000"]')).toHaveCount(0);
  await qr.check(); await expect.poll(() => { const p = saved?.items[0]?.p; return [p?.qr, p?.ti?.length]; }).toEqual([true, 2]); await expect(page.locator('.sx-drawn svg path[d^="M"][fill="#000"]')).toHaveCount(1);
  expect(await pan.evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.OWNSHOT) { await qr.scrollIntoViewIfNeeded(); await page.waitForTimeout(1500); await page.screenshot({ path: `${process.env.OWNSHOT}/cal3.png` }); }
});

test('studio : couper le son puis le remettre garde la musique calée ; dupliquer depuis la page de la vidéo', async ({ page }) => {
  type Sv = { title: string; mute?: string; music?: { id: string; mix?: number } | null; items: { hit?: number }[] }; const id = 'd'.repeat(16); let saved: Sv | null = null, copy: { from?: string; id?: string; studio: Sv } | null = null;
  await page.route(/essai-son|\/api\/studio\/(sources|save)$/, (r) => { const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' }, u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers }); if (u.includes('essai-son')) return r.fulfill({ status: 404, headers });
    if (u.endsWith('/save')) { const q = r.request().postDataJSON(); if (q.id) saved = q.studio; else copy = q; return r.fulfill({ json: { id }, headers }); } return r.fulfill({ json: { videos: [], photos: [], moments: [] }, headers }); });
  await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 });
  const T = (t: string, x = {}) => ({ k: 'text', t, st: 'impact', bg: 'black', d: 4, tr: 'cut', ...x }), studio = { title: 'Essai', format: 'v', endCard: true, matchSound: true, music: { id: 'bh-trap', start: 0, mix: 0.6 }, items: [T('UN'), T('DEUX', { hit: 1.2 }), T('TROIS')] };
  await seedDoc(`bestofs/${id}`, { kind: 'studio', authorUid: await myUid(page), visibility: 'private', status: 'ready', title: 'Essai', r2Key: 'essai-son/v.mp4', duration: 14, studio });
  await page.goto(`/app/#/studio/${id}`); await page.locator('.sx-bar').getByRole('button', { name: 'Musique' }).click(); const g = page.getByRole('radiogroup', { name: 'Son de la vidéo' }), lane = page.locator('.sx-mu');
  await expect(g.getByRole('radio', { name: 'Avec le son' })).toBeChecked(); const st = () => page.evaluate(() => (window as unknown as { __stage: { state: { on: boolean } } }).__stage.state.on);
  await page.locator('.sx-play').click(); await expect.poll(st, { timeout: 15_000 }).toBe(true);
  await g.getByRole('radio', { name: 'Sans aucun son' }).click(); await expect(lane).toContainText('Sans aucun son'); await expect.poll(st).toBe(false); await expect.poll(() => saved?.mute).toBe('all');
  expect(await page.locator('.sx-pan').evaluate((p) => p.scrollWidth - p.clientWidth)).toBeLessThanOrEqual(0); if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/son1.png` });
  await g.getByRole('radio', { name: 'Sans musique' }).click(); await expect(lane).toContainText('Musique coupée'); await expect.poll(() => saved?.mute).toBe('music'); expect(saved!.music).toMatchObject({ id: 'bh-trap', mix: 0.6 }); expect(saved!.items[1].hit).toBe(1.2);
  await g.getByRole('radio', { name: 'Avec le son' }).click(); await expect.poll(() => 'mute' in saved!).toBe(false); expect(saved!.music).toMatchObject({ id: 'bh-trap', mix: 0.6 }); expect(saved!.items[1].hit).toBe(1.2);
  if (!(await page.locator('.sx-play').getAttribute('aria-label'))?.includes('Pause')) await page.locator('.sx-play').click(); await expect.poll(st, { timeout: 15_000 }).toBe(true);
  await page.goto(`/app/#/bestof/${id}`); if (process.env.OWNSHOT) { await page.getByRole('button', { name: 'Dupliquer' }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.OWNSHOT}/son2.png` }); }
  await page.getByRole('button', { name: 'Dupliquer' }).click(); await expect.poll(() => copy?.from).toBe(id); expect(copy!.id).toBeUndefined(); expect(copy!.studio.title).toBe('Essai (copie)'); expect(copy!.studio.music?.id).toBe('bh-trap'); await expect(page).toHaveURL(new RegExp(`#/studio/${id}`));
});

test('découpage : coupure réglée au dixième et revue sur place, quarts et exclusion gardés', async ({ page }) => {
  const id = 'recut0123456789a', clip = readFileSync(new URL('./fixtures/passage.webm', import.meta.url)); let sent: { media: { id: string; segs?: unknown }[] } | null = null;
  await page.route(/essai-coupe|\/api\/(montage\/source|render)$/, (r) => { const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type,range' }, u = r.request().url();
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers }); if (u.endsWith('/source')) return r.fulfill({ json: { url: 'https://media.behoop.be/essai-coupe.webm' }, headers }); if (u.endsWith('/render')) { sent = r.request().postDataJSON(); return r.fulfill({ json: { ok: true }, headers }); }
    const m = /bytes=(\d+)-(\d*)/.exec(r.request().headers().range ?? ''), a = Number(m?.[1] ?? 0), z = m?.[2] ? Number(m[2]) : clip.length - 1; return r.fulfill({ status: m ? 206 : 200, body: clip.subarray(a, z + 1), headers: { ...headers, 'content-type': 'video/webm', 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${a}-${z}/${clip.length}` } : {}) } }); });
  await login(page, 'joueur'); await page.setViewportSize({ width: 360, height: 700 });
  const tm = (name: string) => ({ name, color: '#2855a0' }), media = [{ id: 'v1', kind: 'video', name: 'match.webm', r2Key: 'rushes/x/v1.webm', quarter: 1, order: 0, takenAt: 0, duration: 4, segs: [{ start: 0, end: 2, quarter: 1 }, { start: 2, end: 4, quarter: 2 }] }];
  await seedDoc(`matchVideos/${id}`, { authorUid: await myUid(page), authorName: 'Test', teamIds: [], visibility: 'public', teamIdPrivate: null, status: 'ready', version: 1, media, settings: { title: 'Essai', date: '2026-12-20', home: tm('Rouges'), away: tm('Bleus'), scores: [{ home: 1, away: 2 }, { home: 3, away: 4 }, { home: 5, away: 6 }, { home: 7, away: 8 }] }, hls: { masterKey: 'essai-coupe.m3u8', chapters: [], duration: 4, posterKey: 'essai-coupe.jpg' } });
  await page.goto(`/app/#/video/${id}`); await page.getByRole('button', { name: 'Modifier le découpage' }).click(); await page.getByRole('button', { name: /match\.webm/ }).click();
  const sh = page.locator('.sheet'), v = sh.locator('video'), at = () => v.evaluate((e: HTMLVideoElement) => e.currentTime); await expect(sh.locator('.vc-h')).toContainText('Coupure à 0:02,0');
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.readyState)).toBeGreaterThan(0);
  await sh.getByRole('button', { name: 'Exclure', exact: true }).last().click();
  const n = sh.locator('.vc-n'); await n.getByRole('button', { name: '−0,1 s' }).click(); await n.getByRole('button', { name: '−0,1 s' }).click(); await expect(sh.locator('.vc-h')).toContainText('Coupure à 0:01,8'); await expect.poll(at).toBeCloseTo(1.8, 1);
  await n.getByRole('button', { name: '+1 s' }).click(); await expect(sh.locator('.vc-h')).toContainText('0:02,8'); await n.getByRole('button', { name: '−1 s' }).click();
  await sh.getByRole('button', { name: 'Revoir' }).click(); await expect(sh.locator('.vc-tag')).toHaveText('Morceau 1 · Q1');
  const box = async (l: string) => (await sh.locator(l).boundingBox())!; if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/cut1.png` });
  await expect(sh.locator('.vc-tag')).toHaveText('Morceau 2 · exclu', { timeout: 8000 }); expect((await box('.vc-v')).y).toBeLessThan((await box('.vc-n')).y);
  await expect(sh.locator('.vc-tag')).toHaveCount(0, { timeout: 8000 }); expect(await v.evaluate((e: HTMLVideoElement) => e.paused)).toBe(true); await expect.poll(at).toBeCloseTo(1.8, 1);
  expect(await sh.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); expect((await box('.vc-h b')).height).toBeLessThan(30); for (const b of await n.getByRole('button').all()) expect(await b.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.OWNSHOT) { await n.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.OWNSHOT}/cut2.png` }); await page.setViewportSize({ width: 1280, height: 800 }); await page.screenshot({ path: `${process.env.OWNSHOT}/cut3.png` }); }
  await sh.getByRole('button', { name: 'Valider le découpage' }).click(); await page.getByRole('button', { name: 'Refaire la vidéo' }).click();
  await expect.poll(() => sent?.media[0].segs).toEqual([{ start: 0, end: 1.8, quarter: 1 }, { start: 1.8, end: 4, quarter: 2, off: true }]);
});

test('studio : texte centré ligne par ligne, taille, alignement et position ; reprendre une affiche déjà faite', async ({ page }) => {
  type Sv = { items: { k: string; p?: { title?: string }; d?: number }[]; end?: { sz?: string; al?: string; va?: string; fx?: string } }; const id = 'e'.repeat(16); let saved: Sv | null = null;
  await page.route(/\/api\/studio\/(sources|save)$/, (r) => { const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers }); if (r.request().url().endsWith('/save')) { saved = r.request().postDataJSON().studio; return r.fulfill({ json: { id }, headers }); } return r.fulfill({ json: { videos: [], photos: [], moments: [] }, headers }); });
  await login(page, 'joueur'); await page.setViewportSize({ width: 390, height: 844 });
  const me = await myUid(page), doc = (title: string, items: unknown[], x = {}) => ({ kind: 'studio', authorUid: me, visibility: 'private', status: 'draft', title, studio: { title, format: 'v', endCard: true, items, ...x } }), poster = { k: 'poster', d: 4, tr: 'fade', p: { s: 'encre', o: 'match', title: 'Affiche reprise', c1: '#a50d26', c2: '#16264a', h: { n: 'Rouges' }, a: { n: 'Bleus' } } };
  await seedDoc(`bestofs/${'f'.repeat(16)}`, doc('Ancien montage', [poster]));
  await seedDoc(`bestofs/${id}`, doc('Essai', [{ k: 'text', t: 'UN', st: 'impact', bg: 'black', d: 2, tr: 'cut' }], { end: { t: 'Nos\njoueurs\nsont prêts', st: 'impact', bg: 'red', fx: 'slam' } }));
  await page.goto(`/app/#/studio/${id}`); await page.getByRole('button', { name: 'Carte de fin' }).first().click(); const pan = page.locator('.sx-pan'), g = (n: string) => pan.getByRole('group', { name: n, exact: true });
  // Centre et largeur de chaque ligne dans l'image (0 = milieu), une fois le texte posé ; l'encre penchée garde son centre
  const rows = () => page.evaluate(() => { const st = document.querySelector('.sx-stage .st-stage, .sx-stage')!, b = document.querySelector('.sx-drawn')?.getBoundingClientRect() ?? document.querySelector('.st-ptext')!.getBoundingClientRect(); void st;
    return [...document.querySelectorAll<HTMLElement>('.sx-drawn div, .st-ptext span')].filter((e) => /^(nos|joueurs|sont prêts)$/i.test(e.textContent ?? '') && !e.children.length).map((e) => { const r = document.createRange(); r.selectNodeContents(e); const q = r.getBoundingClientRect(); return { c: (q.left + q.width / 2 - b.left) / b.width - 0.5, /* sans l'élargissement dû à la pente de 7° */ w: (q.width - q.height * Math.tan((7 * Math.PI) / 180)) / b.width, l: (q.left - b.left) / b.width, h: q.height / b.height, y: (q.top - b.top) / b.height }; }); });
  const calm = async () => { let a = ''; await expect.poll(async () => { const z = JSON.stringify(await rows()), ok = z === a && z.length > 9; a = z; return ok; }, { intervals: [700], timeout: 15_000 }).toBe(true); return JSON.parse(a) as { c: number; w: number; l: number; h: number; y: number }[]; };
  for (const fx of ['Slam', 'Classique']) {
    await pan.locator('.sx-fxs').getByRole('button').nth(fx === 'Classique' ? 0 : 1).click(); await g('Taille du texte').getByRole('button', { name: 'Grand' }).click(); await g('Alignement').getByRole('button', { name: 'Centré' }).click(); await g('Position').getByRole('button', { name: 'Milieu' }).click();
    const a = await calm(); expect(a).toHaveLength(3); for (const x of a) expect(Math.abs(x.c)).toBeLessThan(0.012); if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/tx-${fx}.png` });
    await g('Alignement').getByRole('button', { name: 'Justifié' }).click(); const j = await calm(); expect(Math.max(...j.map((x) => x.w)) - Math.min(...j.map((x) => x.w))).toBeLessThan(0.05); expect(j[0].h).toBeGreaterThan(j[2].h * 1.4);
    await g('Alignement').getByRole('button', { name: 'À gauche' }).click(); const l = await calm(); expect(Math.max(...l.map((x) => x.l)) - Math.min(...l.map((x) => x.l))).toBeLessThan(0.02);
    await g('Taille du texte').getByRole('button', { name: 'Petit' }).click(); const p = await calm(); expect(p[2].w).toBeLessThan(l[2].w * 0.65); await g('Position').getByRole('button', { name: 'Bas' }).click(); const b = await calm(); expect(b[0].y).toBeGreaterThan(p[0].y + 0.03);
  }
  await expect.poll(() => saved?.end).toMatchObject({ sz: 's', al: 'l', va: 'b' }); expect(await pan.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.OWNSHOT) { await g('Taille du texte').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.OWNSHOT}/tx-pan.png` }); await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(800); await page.screenshot({ path: `${process.env.OWNSHOT}/tx-pc.png` }); await page.setViewportSize({ width: 390, height: 844 }); }
  // Affiche d'un autre montage : copiée dans celui-ci, l'originale ne change pas
  await pan.getByRole('button', { name: 'Fermer' }).click();
  await page.locator('.sx-bar').getByRole('button', { name: 'Ajouter' }).click(); await pan.getByRole('button', { name: 'Une de mes affiches' }).click(); const sh = page.locator('.sheet'); await expect(sh.locator('.sx-olds button')).toHaveCount(1); await expect(sh).toContainText('Ancien montage');
  await expect(sh.locator('.sx-drawn')).toContainText(/affiche\s*reprise/i); expect(await sh.locator('.sx-drawn').evaluate((e) => Math.max(...[...e.querySelectorAll('*')].filter((x) => !x.children.length && /^reprise$/i.test(x.parentElement!.textContent ?? '')).map((x) => parseFloat(getComputedStyle(x).fontSize))))).toBeGreaterThan(60); if (process.env.OWNSHOT) { await page.waitForTimeout(1200); await page.screenshot({ path: `${process.env.OWNSHOT}/tx-old.png` }); }
  await sh.locator('.sx-olds button').click(); await expect.poll(() => saved?.items.map((x) => x.p?.title ?? x.k)).toEqual(['text', 'Affiche reprise']); expect(saved!.items[1].d).toBe(4);
});

test('studio : vignettes déplacées à la souris et au doigt, annulables ; chaque transition montre son effet', async ({ page }) => {
  type Sv = { items: { t: string; tr?: string }[] }; const id = '9'.repeat(16); let saved: Sv | null = null;
  await page.route(/\/api\/studio\/(sources|save)$/, (r) => { const headers = { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization,content-type' };
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers }); if (r.request().url().endsWith('/save')) { saved = r.request().postDataJSON().studio; return r.fulfill({ json: { id }, headers }); } return r.fulfill({ json: { videos: [], photos: [], moments: [] }, headers }); });
  await login(page, 'joueur'); await page.setViewportSize({ width: 1280, height: 800 });
  const names = ['UN', 'DEUX', 'TROIS', 'QUATRE', 'CINQ', 'SIX'], bg = ['black', 'orange', 'blue', 'red', 'green', 'white'], ds = [2, 6, 2, 3, 2, 8];
  await seedDoc(`bestofs/${id}`, { kind: 'studio', authorUid: await myUid(page), visibility: 'private', status: 'draft', title: 'Ordre', studio: { title: 'Ordre', format: 'v', endCard: true, items: names.map((x, i) => ({ k: 'text', t: x, st: 'clean', bg: bg[i], d: ds[i], tr: 'cut' })) } });
  await page.goto(`/app/#/studio/${id}`); const tile = (n: string) => page.locator('.sx-cw', { has: page.locator('em', { hasText: new RegExp(`^${n}$`) }) }), pan = page.locator('.sx-pan');
  const order = () => page.locator('.sx-cw').evaluateAll((l) => l.map((e) => ({ x: (e as HTMLElement).offsetLeft, t: e.querySelector('em')?.textContent ?? 'FIN' })).sort((a, b) => a.x - b.x).map((x) => x.t).join(' ')), mid = async (n: string) => { const b = (await tile(n).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + 18, w: b.width, l: b.x }; };
  await tile('SIX').waitFor(); expect(await order()).toBe('UN DEUX TROIS QUATRE CINQ SIX FIN'); await page.waitForTimeout(400);
  // Souris : UN glissé après TROIS, les voisines s'écartent pendant le geste ; un simple clic choisit toujours l'élément
  const a = await mid('UN'), c = await mid('TROIS'); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 20, a.y); await page.mouse.move(c.l + c.w - 4, a.y, { steps: 8 }); await expect(tile('UN')).toHaveClass(/sx-lift/); await page.waitForTimeout(300); if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/mv-pc.png` });
  expect((await tile('DEUX').boundingBox())!.x, 'la frise reste en place').toBeLessThan(a.l + 6); expect((await tile('DEUX').boundingBox())!.y + 18).toBeCloseTo(a.y, 0); await page.mouse.up(); expect(await order()).toBe('DEUX TROIS UN QUATRE CINQ SIX FIN'); await expect(page.locator('.sx-cw.on')).toHaveCount(0); await expect.poll(() => saved?.items.map((x) => x.t).join(' ')).toBe('DEUX TROIS UN QUATRE CINQ SIX');
  await page.keyboard.press('Control+z'); expect(await order()).toBe('UN DEUX TROIS QUATRE CINQ SIX FIN');
  // Échap : rien ne change ; la carte de fin reste la dernière
  const s = await mid('SIX'); await page.mouse.move(s.x, s.y); await page.mouse.down(); await page.mouse.move(40, s.y, { steps: 6 }); await page.keyboard.press('Escape'); await page.mouse.up(); expect(await order()).toBe('UN DEUX TROIS QUATRE CINQ SIX FIN');
  const d = await mid('DEUX'); await page.mouse.move(d.x, d.y); await page.mouse.down(); await page.mouse.move(1270, d.y, { steps: 10 }); await page.waitForTimeout(300); await page.mouse.up(); expect(await order()).toBe('UN TROIS QUATRE CINQ SIX DEUX FIN'); await page.keyboard.press('Control+z');
  // Transitions : l'effet dessiné sur l'image est le sien, pas un simple fondu
  await page.locator('.sx-cw').first().locator('.sx-t').click(); await expect(pan.locator('.st-trt')).toHaveCount(19); if (process.env.OWNSHOT) { await pan.locator('.st-anim').last().scrollIntoViewIfNeeded(); for (let i = 0; i < 3; i++) { await page.waitForTimeout(330); await page.screenshot({ path: `${process.env.OWNSHOT}/mv-tr${i}.png` }); } }
  const seen = () => page.evaluate(() => new Promise<string>((ok) => { const all = new Set<string>(), t0 = performance.now(); (function f() { document.querySelectorAll<HTMLElement>('.sx-stage .st-layer').forEach((e) => { const q = e.style; if (q.maskImage) all.add(q.maskImage.slice(0, 15)); if (q.maskPosition) all.add(`case ${q.maskPosition}`); if (q.transform) all.add(q.transform.split('(')[0]); if (q.filter) all.add('filtre'); }); if (performance.now() - t0 < 3000) requestAnimationFrame(f); else ok([...all].join('|')); })(); }));
  for (const [n, re] of [['Pixels', /url\("data.*case.*case.*case/], ['Écrasement', /scaleY/], ['Radar', /conic-gradient/], ['Flou', /filtre/], ['Rideau', /linear-gradient/]] as const) { await pan.getByRole('button', { name: n, exact: true }).click(); expect(await seen(), n).toMatch(re); }
  // Après la transition, plus aucune trace sur les images
  expect(await page.locator('.sx-stage .st-layer').evaluateAll((l) => l.map((e) => { const q = (e as HTMLElement).style; return q.maskImage + q.transform + q.filter + q.clipPath + q.opacity; }).join(''))).toBe('');
  // Doigt : un appui long soulève la vignette, un glissement court fait seulement défiler la frise
  await page.setViewportSize({ width: 390, height: 844 }); await pan.getByRole('button', { name: 'Fermer' }).click(); await page.locator('.sx-sc').evaluate((e) => { e.scrollLeft = 0; }); await page.waitForTimeout(400);
  const cdp = await page.context().newCDPSession(page), touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }), before = await order();
  const g = await mid('DEUX'); await touch('touchStart', g.x + 40, g.y); for (let i = 1; i < 8; i++) { await touch('touchMove', g.x + 40 - i * 12, g.y); await page.waitForTimeout(16); } await touch('touchEnd'); await page.waitForTimeout(400); expect(await order()).toBe(before); expect(await page.locator('.sx-sc').evaluate((e) => e.scrollLeft)).toBeGreaterThan(30);
  await page.locator('.sx-sc').evaluate((e) => { e.scrollLeft = 0; }); await page.waitForTimeout(200); const u = await mid('UN'), v = await mid('DEUX'); await touch('touchStart', u.x, u.y); await page.waitForTimeout(450); await expect(tile('UN')).toHaveClass(/sx-lift/); for (let i = 1; i <= 10; i++) { await touch('touchMove', u.x + ((v.x + 20 - u.x) * i) / 10, u.y); await page.waitForTimeout(16); }
  await page.waitForTimeout(250); if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/mv-tel.png` }); await touch('touchEnd'); await page.waitForTimeout(150); expect(await order()).toBe('DEUX UN TROIS QUATRE CINQ SIX FIN'); await expect.poll(() => saved?.items.map((x) => x.t).join(' ')).toBe('DEUX UN TROIS QUATRE CINQ SIX'); await expect(page.locator('.sx-cw.on')).toHaveCount(0);
});

test('ordinateur : « Télécharger la vidéo » enregistre le fichier, sans menu de partage', async ({ browser }) => {
  const cx = await browser.newContext({ baseURL: 'http://localhost:5174', locale: 'fr-BE', viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', isMobile: false, hasTouch: false }), page = await cx.newPage(), id = '8'.repeat(16);
  // Comme un vrai ordinateur : il accepte le partage de fichiers, mais ne sait rien y enregistrer
  await page.addInitScript(() => { const w = window as unknown as { shared: number }; w.shared = 0; Object.defineProperty(navigator, 'canShare', { value: () => true }); Object.defineProperty(navigator, 'share', { value: async () => { w.shared++; } }); });
  await page.route(/essai-dl\//, (r) => r.fulfill({ body: readFileSync(new URL('./fixtures/passage.webm', import.meta.url)), contentType: 'video/mp4', headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' } }));
  await login(page, 'joueur'); await page.setViewportSize({ width: 1280, height: 800 }); await seedDoc(`bestofs/${id}`, { kind: 'studio', authorUid: await myUid(page), visibility: 'private', status: 'ready', title: 'Été à télécharger', r2Key: 'essai-dl/v.mp4', duration: 4, studio: { format: 'v', items: [] } });
  await page.goto(`/app/#/bestof/${id}`); const b = page.getByRole('button', { name: 'Télécharger la vidéo', exact: true }); await b.waitFor(); await expect(page.getByText('Enregistrer dans Photos')).toHaveCount(0);
  const [d] = await Promise.all([page.waitForEvent('download'), b.click()]); expect(d.suggestedFilename()).toBe('Ete a telecharger.mp4'); expect(readFileSync((await d.path())!).length).toBe(readFileSync(new URL('./fixtures/passage.webm', import.meta.url)).length);
  await expect(page.getByText('Vidéo enregistrée dans Téléchargements.')).toBeVisible(); expect(await page.evaluate(() => (window as unknown as { shared: number }).shared)).toBe(0); if (process.env.OWNSHOT) await page.screenshot({ path: `${process.env.OWNSHOT}/dl-pc.png` }); await expect(b).toBeEnabled(); await cx.close();
});
