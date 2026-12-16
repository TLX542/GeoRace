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

**Données de la DB locale** (voir `RECAP_FRIENDS.md`) : « Parcours du 25/11/2026 » (1,22 km) appartient à `ami_test`, ami de `schustdev`. Voici les courses enregistrées dessus, avec la vitesse calculée sur les points GPS :

| Départ (heure FR) | Joueur | Temps | Vitesse moy. | Au classement |
|-------------------|--------|-------|--------------|---------------|
| 25/11 14:41 | `schustdev` | 0:28 | 147 km/h (joystick, ancien multiplicateur) | ❌ au-delà de 65 km/h |
| 25/11 14:43 | `schustdev` | 1:37 | 55 km/h (joystick) | ✅ meilleur temps de schustdev |
| 25/11 16:38 | `ami_test` | 1:56 | 37 km/h | ✅ |
| 15/12 12:35 | `schustdev` | 1:51 | 39 km/h | (pas son meilleur) |

Il y a aussi 1:57 de `schustdev` le 15/12 à 13:18 (37 km/h), qui n'est pas son meilleur temps.

Classement actuel : **1. schustdev 1:37, 2. ami_test 1:56.**

À savoir pour lire ce classement :
- **Le 1:56 d'`ami_test` est un run de `schustdev` qui lui a été transféré** (celui du 25/11 à 16:38, voir `RECAP_FRIENDS.md`). Rien n'est inversé entre les deux comptes.
- **Le fantôme et le classement n'ont pas le même temps.** En course, on affronte le créateur au rythme de l'enregistrement du parcours (`courses.duration_ms` : 1:45 pour `ami_test`). Le classement montre son meilleur run (1:56). Décision du 15/12 : on garde ce comportement pour l'instant.
- Le 1:37 de `schustdev` est un test au joystick, gardé volontairement.

**Scénarios à tester :**

| Scénario | Étapes | Résultat attendu |
|----------|--------|------------------|
| Liste des classements | Onglet 🏆 Classement | « Parcours du 25/11/2026 » (par ami_test, 2 joueurs, **#1** 1:37) et « Parcours de test » (par schustdev, 0 joueur, « Pas couru ») ; tirer vers le bas pour rafraîchir |
| Classement d'un parcours | Appuyer sur un parcours | Médailles 🥇🥈🥉, ta ligne en vert « (toi) », écart avec le premier (+0:19) |
| Vitesse max | GPS simulé à **60 km/h** (nouveau) → courir un parcours | Compte au classement (≤ 65 km/h de moyenne) |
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
- elle n'est **pas « non validée »** (`offRoute.valid` ≠ false). Les anciennes courses sans `offRoute` comptent ;
- elle ne va **pas plus vite que 65 km/h en moyenne** (`MAX_RACE_SPEED_KMH`), mesuré sur la **distance du parcours** (fixée par le serveur, que l'app ne peut pas modifier) divisée par la durée. Le joystick va jusqu'à 60 km/h, donc les tests au joystick comptent. C'est un premier morceau d'anticheat. Cette règle a sorti le run de test à 0:28 (147 km/h).

On garde **le meilleur temps de chaque joueur**. Les ex-aequo ont le même rang (`RANK()` : 1, 2, 2, 4).

La règle est la constante `VALID_RACE` dans `server.js`. À part la vitesse, elle fait confiance à ce que l'app envoie (`lost`, `offRoute`, durée) : la vérification du tracé côté serveur viendra avec l'anticheat.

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
- **GPS simulé : vitesse 60 km/h** ajoutée (6 / 12 / 20 / 40 / 60). Elle sert seulement à courir : au-delà de 43 km/h, la création d'un parcours jette les points comme des sauts GPS.
- **`selectCourseToRace(course)`** (`src/services/raceCourse.js`) : le code commun à « Affronter » (page d'un ami) et « Courir ce parcours ». Il refuse pendant une course, ajoute le parcours aux parcours d'amis s'il n'est pas à toi, choisit le ghost et rafraîchit la preview.

## Fichiers touchés

| Fichier | Changement |
|---------|------------|
| `src/backend/server.js` | `VALID_RACE` (dont `MAX_RACE_SPEED_KMH` = 65), `GET /leaderboards`, `GET /courses/:id/leaderboard` |
| `src/components/DevJoystick.js` | vitesse 60 km/h |
| `src/backend/init.sql` | index `runs_course_id_duration_ms_idx` |
| `src/services/api.js` | `getCourse`, `getLeaderboards`, `getCourseLeaderboard` |
| `src/services/raceCourse.js` | nouveau : `selectCourseToRace` |
| `src/components/FriendProfileModal.js` | « Affronter » utilise `selectCourseToRace` |
| `src/components/CourseLeaderboardModal.js` | nouveau : classement d'un parcours |
| `src/screens/LeaderboardScreen.js` | nouveau : onglet Classement |
| `App.js` | onglet Classement (icône trophée) |
| `scripts/test-stores.js` | mock `react-native` (`Alert`), test « Courir ce parcours » |

## Tests effectués

- ✅ Classements sur la vraie DB (4 comptes jetables, supprimés après) : **10/10**. Couvre :
  - le meilleur temps par joueur ;
  - les courses perdues, non validées, sans résultats ou à plus de 65 km/h ignorées, et celle à 64 km/h gardée ;
  - les ex-aequo au même rang (1, 1, 3) ;
  - `me` et `total` ;
  - le filtre amis ;
  - un scope invalide (400) et un non-ami du créateur (404) ;
  - `/leaderboards` avec rang et nombre de joueurs, un parcours jamais couru, un classement vide.
- ✅ Non-régression sur la vraie DB : page ami 10/10, amis 26/26.
- ✅ `npm run test:stores` : 45/45.
- ✅ `npx expo export --platform android` : l'appli compile.
- ⏳ **Pas encore testé sur téléphone.**

## Limites connues / à faire

- **Anticheat partiel :** seule la vitesse moyenne est vérifiée (≤ 65 km/h). Le serveur fait encore confiance à `lost`, à `offRoute.valid` et à la durée. Il faudra recalculer la règle « rester sur le tracé » à partir des `points`, et baisser la limite (≈ 25 km/h pour de la course à pied) quand on ne testera plus au joystick.
- Le 1:37 de `schustdev` (55 km/h au joystick) compte, puisqu'il est sous la limite.
- **Pas de rang dans l'écran de fin de course** (« Tu es 2e sur ce parcours ») : c'est la suite logique.
- **Pas de classement global** (distance totale, nombre de courses, ELO…) ni par type de course (sprint, marathon), qui sont prévus par les specs. Seulement des classements par parcours pour l'instant.
- **Pas de visibilité publique :** un parcours n'est classé qu'entre le créateur et ses amis. Il faudra `courses.visibility` (privé / amis / public) pour des classements ouverts à tous.
- **Pas de cache hors-ligne :** sans backend, l'onglet affiche une erreur.

## Historique des modifs

- **2026-12-15 :** branche repartie de `backend-feature-friends`. Classements par parcours (meilleur temps valide par joueur, Tous / Amis), onglet Classement, « Courir ce parcours », helper commun `selectCourseToRace`.
- **2026-12-15 :** vitesse 60 km/h sur le GPS simulé ; règle de vitesse max au classement (65 km/h de moyenne sur la distance du parcours), qui sort le run de test à 0:28.
- **2026-12-15 :** vérification du classement local : pas d'inversion entre `schustdev` et `ami_test` (explication ajoutée dans « Pour tester »). Aucun changement de code ni de données.
