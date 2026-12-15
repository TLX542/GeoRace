# Récap — branche `backend-feature-leaderboard`

Branche temporaire pour les classements. **Partie de `backend-feature-friends`** (`bd793da`), parce qu'elle en dépend : filtre « Amis », parcours visibles par les amis du créateur, `creatorName`.

**Ordre de merge :** `backend-feature-friends` → `backend`, puis `backend-feature-leaderboard` → `backend`, sans conflit. Merger seulement cette branche marche aussi, puisqu'elle contient déjà friends.

> Ce fichier est mis à jour à chaque modification de la branche. Il peut être supprimé avant le merge, comme `RECAP_FRIENDS.md`.

## Pour tester la branche

### Tests automatiques

```bash
npm run test:stores   # 45 scénarios, dont « Courir ce parcours » depuis le classement
```

### Sur l'appli Expo

Mêmes prérequis que `RECAP_RUN_RECORDING.md`. La migration ajoute un index :

```bash
npm run db:migrate
npm run backend:start   # à relancer : nouvelles routes
npx expo start          # puis recharger l'appli (r dans le terminal Metro)
```

**Données de la DB locale** (voir `RECAP_FRIENDS.md`) : « Parcours du 25/11/2026 » appartient à `ami_test`, ami de `schustdev`. Son classement actuel :

| Rang | Joueur | Temps |
|------|--------|-------|
| 1 | `schustdev` | 0:28 ⚠️ |
| 2 | `ami_test` | 1:56 |

⚠️ Le 0:28 pour 1,2 km (≈ 148 km/h) est un run de test au joystick du 25/11, d'avant la règle « rester sur le tracé ». Il compte, parce qu'il n'y a pas encore d'anticheat (voir Limites).

**Scénarios à tester :**

| Scénario | Étapes | Résultat attendu |
|----------|--------|------------------|
| Liste des classements | Onglet 🏆 Classement | « Parcours du 25/11/2026 » (par ami_test, 2 joueurs, **#1** 0:28) et « Parcours de test » (par schustdev, 0 joueur, « Pas couru ») ; tirer vers le bas pour rafraîchir |
| Classement d'un parcours | Appuyer sur un parcours | Médailles 🥇🥈🥉, ta ligne en vert « (toi) », écart avec le premier (+1:28) |
| Filtre Amis | Onglet « Amis » en haut du classement | Seulement toi et tes amis |
| Classement vide | « Parcours de test » | « Personne n'a encore fini ce parcours. Sois le premier ! » |
| Courir depuis le classement | « Courir ce parcours » → GPS simulé → Aller au départ → Start → arrivée | Retour sur l'écran Run avec le parcours ; à la fin, le nouveau temps apparaît au classement |
| Course perdue | Courir un parcours en sortant de plus de 30 m du tracé | Le classement ne change pas |

---

## 1. Règle : quelles courses comptent

Une course compte dans le classement d'un parcours si :
- elle est **liée au parcours** (`runs.course_id`). Seules les courses finies ou perdues le sont : un Stop en pleine course n'enregistre pas de `courseId` ;
- elle a des **résultats** (`race_results` est un objet JSON) ;
- elle n'est **pas perdue** (`lost` ≠ true) ;
- elle n'est **pas « non validée »** (`offRoute.valid` ≠ false). Les anciennes courses sans `offRoute` comptent.

On garde **le meilleur temps de chaque joueur**. Les ex-aequo ont le même rang (`RANK()` : 1, 2, 2, 4).

La règle est la constante `VALID_RACE` dans `server.js`. Elle fait confiance à ce que l'app envoie : la vérification côté serveur viendra avec l'anticheat.

*Bug évité grâce aux tests :* quand l'app n'envoie pas de résultats, `race_results` vaut le JSON `null`, pas le `NULL` SQL. Un `IS NOT NULL` laissait donc passer un run sans résultats. On teste maintenant `jsonb_typeof(race_results) = 'object'`.

## 2. Backend

| Route | Rôle |
|-------|------|
| `GET /leaderboards` | Parcours que le joueur peut courir (les siens + ceux de ses amis), sans le tracé, avec `players` (joueurs classés), `myBestMs` et `myRank` (null si pas couru). Les plus récents d'abord |
| `GET /courses/:id/leaderboard?scope=all\|friends` | Classement d'un parcours : `course` (résumé sans tracé), `scope`, `total`, `entries` (50 premiers : `rank`, `userId`, `username`, `durationMs`, `runId`, `startedAt`, `isMe`) et `me` (ta ligne, même hors du top 50). `all` = tous ceux qui l'ont couru, `friends` = toi + tes amis. 404 si le parcours n'est pas visible (ni à toi ni à un ami), 400 si `scope` est invalide |

**DB :** index partiel `runs_course_id_duration_ms_idx` sur `(course_id, duration_ms) WHERE course_id IS NOT NULL`.

**Visibilité :** la même que pour les parcours, c'est-à-dire le créateur et ses amis. Un ami de ton ami ne voit pas ton parcours. « Tous » inclut donc des amis du créateur qui ne sont pas forcément les tiens.

## 3. Appli

- **Onglet 🏆 « Classement »** (`src/screens/LeaderboardScreen.js`), entre Amis et Profil :
  - liste des parcours avec créateur, distance et nombre de joueurs ;
  - ton rang (**#1**) et ton meilleur temps, ou « Pas couru » ;
  - rafraîchi à chaque ouverture de l'onglet, et en tirant vers le bas.
- **Classement d'un parcours** (`src/components/CourseLeaderboardModal.js`) :
  - onglets **Tous / Amis** ;
  - 🥇🥈🥉 puis numéros, ta ligne en vert « (toi) », écart avec le premier ;
  - ta ligne affichée après « … » si tu es hors du top 50 ;
  - un bouton **« Courir ce parcours »** : il prend le parcours dans « Mes parcours », ou le télécharge (`GET /courses/:id`) si c'est celui d'un ami, puis ramène sur l'écran Run.
- **`selectCourseToRace(course)`** (`src/services/raceCourse.js`) : le code commun à « Affronter » (page d'un ami) et « Courir ce parcours ». Il refuse pendant une course, ajoute le parcours aux parcours d'amis s'il n'est pas à toi, choisit le ghost et rafraîchit la preview.

## Fichiers touchés

| Fichier | Changement |
|---------|------------|
| `src/backend/server.js` | `VALID_RACE`, `GET /leaderboards`, `GET /courses/:id/leaderboard` |
| `src/backend/init.sql` | index `runs_course_id_duration_ms_idx` |
| `src/services/api.js` | `getCourse`, `getLeaderboards`, `getCourseLeaderboard` |
| `src/services/raceCourse.js` | nouveau : `selectCourseToRace` |
| `src/components/FriendProfileModal.js` | « Affronter » utilise `selectCourseToRace` |
| `src/components/CourseLeaderboardModal.js` | nouveau : classement d'un parcours |
| `src/screens/LeaderboardScreen.js` | nouveau : onglet Classement |
| `App.js` | onglet Classement (icône trophée) |
| `scripts/test-stores.js` | mock `react-native` (`Alert`), test « Courir ce parcours » |

## Tests effectués

- ✅ Classements sur la vraie DB (4 comptes jetables, supprimés après) : **9/9**. Couvre :
  - le meilleur temps par joueur ;
  - les courses perdues, non validées et sans résultats ignorées ;
  - les ex-aequo au même rang ;
  - `me` et `total` ;
  - le filtre amis ;
  - un scope invalide (400) et un non-ami du créateur (404) ;
  - `/leaderboards` avec rang et nombre de joueurs, un parcours jamais couru, un classement vide.
- ✅ Non-régression sur la vraie DB : page ami 10/10, amis 26/26.
- ✅ `npm run test:stores` : 45/45.
- ✅ `npx expo export --platform android` : l'appli compile.
- ⏳ **Pas encore testé sur téléphone.**

## Limites connues / à faire

- **Pas d'anticheat :** le serveur fait confiance à `lost` et `offRoute.valid`, et à la durée envoyée par l'app. Exemple réel : 0:28 pour 1,2 km au classement local. Il faudra au minimum un contrôle de vitesse max côté serveur, puis recalculer la règle « rester sur le tracé » à partir des `points`.
- **Pas de rang dans l'écran de fin de course** (« Tu es 2e sur ce parcours ») : c'est la suite logique.
- **Pas de classement global** (distance totale, nombre de courses, ELO…) ni par type de course (sprint, marathon), qui sont prévus par les specs. Seulement des classements par parcours pour l'instant.
- **Pas de visibilité publique :** un parcours n'est classé qu'entre le créateur et ses amis. Il faudra `courses.visibility` (privé / amis / public) pour des classements ouverts à tous.
- **Pas de cache hors-ligne :** sans backend, l'onglet affiche une erreur.

## Historique des modifs

- **2026-12-15 :** branche repartie de `backend-feature-friends`. Classements par parcours (meilleur temps valide par joueur, Tous / Amis), onglet Classement, « Courir ce parcours », helper commun `selectCourseToRace`.
