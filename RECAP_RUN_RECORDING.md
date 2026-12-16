# Récap — branche `feature/run-recording`

Branche temporaire pour fiabiliser l'enregistrement des runs. Partie de `backend` (`44a933b`), à merger dans `backend` une fois terminée.

> Ce fichier est mis à jour à chaque modification de la branche. Il peut être supprimé avant le merge.

## Pour tester la branche

### Tests automatiques (sans téléphone ni backend)

```bash
npm run test:stores
```

Ce script charge les vrais `runStore.js`, `storage.js` et `authStore.js`, avec AsyncStorage en mémoire, un faux serveur qu'on peut couper et un faux compte connecté. Il couvre 34 scénarios :
- runs : file hors-ligne, renvoi sans doublon, changement de compte, 400, récupération après crash (Reprendre / Enregistrer / Supprimer) ;
- auth : session gardée au redémarrage, démarrage sans backend, token rejeté, déconnexion ;
- GPS simulé : bascule réel/simulé, déplacement au joystick, vitesses en km/h, téléportation ;
- parcours : nettoyage et lissage du GPS, placement des checkpoints, recalage OSRM (limites du serveur, 429, serveur coupé), et un scénario complet : enregistrer une boucle au GPS simulé → créer le parcours → le courir, avec une course qui ne se termine qu'à l'arrivée ;
- règle « rester sur le tracé » : distance au tracé, sorties, validité, et trois courses : 25 m hors tracé pendant 150 m (finie mais non validée), plus de 30 m pendant plus de 5 s (perdue, avec décompte), plus de 30 m pendant 4 s puis retour (pas perdue).

### Sur l'appli Expo (téléphone)

**Prérequis :**
- **Node ≥ 22.13.** Expo SDK 58 ne marche pas avec Node 18. Node 22 est déjà installé via nvm, mais `nvm use 22` est bloqué par le `prefix` de `~/.npmrc`. Deux solutions :
  - `nvm use --delete-prefix v22.22.0` (retire le `prefix` de `~/.npmrc`) ;
  - ou, pour le terminal courant seulement : `export PATH=$HOME/.nvm/versions/node/v22.22.0/bin:$PATH`.
- **Expo Go** en version SDK 58 sur le téléphone, connecté au **même Wi-Fi** que le PC.
- **Pare-feu :** `ufw` est actif. Si l'app n'arrive pas à joindre le backend : `sudo ufw allow 3000/tcp` (et `8081/tcp` pour Metro si le QR code ne charge pas).

**Lancement (2 terminaux) :**

```bash
# Terminal 1 : DB + backend
npm run db:up
npm run db:migrate   # ⚠️ ajoute runs.client_id, runs.course_id et la table courses sur une DB existante
npm run backend:start

# Terminal 2 : app
npx expo start       # scanner le QR code avec Expo Go
```

Il n'y a plus d'IP à configurer : en dev, l'app déduit l'IP du PC depuis Metro (`expo-constants`). Au démarrage, les logs Metro affichent `[GeoRace] API: http://<ip-du-pc>:3000`. On peut toujours forcer l'URL avec `EXPO_PUBLIC_API_BASE_URL=http://...:3000 npx expo start`.

**Pour tester sans bouger : le joystick (GPS simulé, dev uniquement).** Sur l'écran Run, en bas à droite :
1. Appuie sur **« GPS simulé OFF »** pour passer en ON. Le point violet sur la carte est ta position simulée, et toute l'app l'utilise à la place du vrai GPS.
2. Choisis un parcours :
   - parcours de Nancy : appuie sur **« Aller au départ »** pour être téléporté au départ ;
   - Settings → « Parcours de test (départ ici) » : le ghost part de ta position simulée.
3. **Start**, puis déplace-toi avec le joystick (haut = nord). **« Vitesse … km/h »** fait défiler 6 / 12 / 20 / 40 km/h (vitesse avec le joystick à fond). On reste sous 43 km/h : au-delà, la création de parcours rejette les points comme des sauts GPS.

Le GPS simulé ne peut pas être activé ou désactivé pendant une course : la course reste sur la source (réelle ou simulée) choisie au départ.

**Scénarios à tester :**

| Scénario | Étapes | Résultat attendu |
|----------|--------|------------------|
| Enregistrement normal | Start → attendre 15 s → Stop | Run dans l'Historique ; visible dans Adminer (http://localhost:8080, serveur `db`, user `georace`, mdp `georace-dev-password`) table `runs` |
| Checkpoints et fin de course | GPS simulé ON → parcours → Aller au départ → Start → suivre le tracé au joystick | Toast à chaque checkpoint, écran de résultats à la fin, run enregistré avec les `raceResults` |
| Pause | Start → Pause → attendre → Reprendre → Stop | Le temps n'avance pas pendant la pause |
| Hors-ligne | Ctrl+C sur le backend → Start → Stop → Historique | Run avec le badge « En attente d'envoi » |
| Resynchronisation | Relancer `npm run backend:start` → rouvrir l'Historique | Badge disparu, run présent une seule fois dans Adminer |
| Crash | Start → attendre **plus de 15 s** (5 s de décompte + 10 s pour le 1er snapshot) → fermer Expo Go depuis les apps récentes → rouvrir le projet | Alerte « Course interrompue » avec Supprimer / Enregistrer / Reprendre |
| Session | Se connecter → fermer Expo Go → rouvrir le projet | Toujours connecté, pas d'écran de login |
| Démarrage hors-ligne | Ctrl+C sur le backend → fermer Expo Go → rouvrir le projet | Toujours connecté, l'app s'ouvre ; les runs partent en attente |
| Créer un parcours | GPS simulé ON → « Créer un parcours » → Commencer → se déplacer au joystick (x5) en tournant → « Checkpoint » une ou deux fois → « Terminer » | Écran « Nouveau parcours » : tracé bleu recalé, départ vert, checkpoints violets (à la main) et orange (auto), arrivée noire → nom → « Créer le parcours » |
| Courir son parcours | Après la création (le parcours est sélectionné) → « Aller au départ » → Start → suivre le tracé | Les checkpoints s'enchaînent dans l'ordre ; la course ne se termine qu'à l'arrivée |
| Parcours depuis l'Historique | Historique → appuyer sur un run → « Créer un parcours » | Même écran « Nouveau parcours » |
| Mes parcours | Settings → « Mes parcours » | Liste des parcours ; appui = sélectionner, appui long = supprimer |
| Compte | Mettre un run en attente (hors-ligne) → se déconnecter → se connecter avec un autre compte → relancer le backend | Le 2e compte ne voit ni n'envoie le run du 1er |

`db:migrate` rejoue `src/backend/init.sql`, qui est idempotent. Ça ne casse rien sur une DB déjà à jour.

---

## 1. Bugs corrigés

| # | Bug | Effet avant | Correction |
|---|-----|-------------|------------|
| 1 | `reloadRuns()` appelé sans `get().` dans `finalizeRace` et `stopRun` | `ReferenceError` après la sauvegarde : l'écran de résultats ne s'affichait jamais et `stopRun` ne remettait pas l'état à zéro | `await get().reloadRuns()` |
| 2 | L'API renvoyait du snake_case (`started_at`, `duration_ms`…) alors que le front lit du camelCase | Historique en « Invalid Date », ghost « last run » sans `durationMs` | `publicRun()` dans `server.js` mappe les colonnes en camelCase sur toutes les routes `/runs` |
| 3 | Les runs sauvegardés hors-ligne n'étaient jamais renvoyés au serveur | Dès que le backend répondait, les runs locaux devenaient invisibles et étaient perdus | File d'attente synchronisée (voir 2.) |

## 2. Envoi fiable des runs (file d'attente hors-ligne)

- **Idempotence côté serveur :** chaque run a un `clientId` (UUID généré par l'app). Nouvelle colonne `runs.client_id` avec un index unique `(user_id, client_id)`. `POST /runs` fait `ON CONFLICT DO NOTHING` : le premier envoi renvoie 201, un renvoi du même `clientId` renvoie 200 avec le run existant, sans doublon. Un `clientId` invalide renvoie 400. Le `clientId` reste optionnel pour la rétro-compatibilité.
- **File d'attente côté app :** si `POST /runs` échoue, le run est mis dans la file locale (`georace:runs`, la même clé qu'avant, donc les anciens runs locaux sont aussi envoyés).
- **Synchronisation :** à chaque `reloadRuns()` (ouverture de l'écran Run, focus sur l'Historique, fin de course), la file est envoyée.
  - Arrêt à la première erreur réseau ou d'auth, le reste est gardé pour la prochaine fois.
  - Un run rejeté en 400 est retiré de la file pour ne pas la bloquer.
  - Les vieux runs sans `clientId` en reçoivent un, sauvegardé avant l'envoi.
- **Historique :** il affiche les runs serveur et les runs en attente, triés par date. Les runs en attente portent le badge « En attente d'envoi ».

## 3. Sauvegarde de la course en cours (anti-crash)

- Pendant une course, un snapshot (points, distance, temps, checkpoints, ghost, `clientId`) est écrit dans AsyncStorage (`georace:activeRun`) **toutes les 10 s** et à chaque pause.
- Il est supprimé dès que la course est enregistrée (fin de course ou stop).
- Si l'app est tuée ou crashe, au relancement l'écran Run propose :
  - **Reprendre :** restaure la course et relance le GPS. Le temps passé app fermée compte comme une pause.
  - **Enregistrer :** sauvegarde la course telle qu'au dernier snapshot.
  - **Supprimer :** jette la course.
- Au pire, on perd les ~10 dernières secondes de points.

## 4. Autres corrections

| Bug | Correction |
|-----|------------|
| La pause n'était pas accessible dans l'UI (`RunControls` ne recevait ni `onPause` ni `onResume`) | Pendant une course, deux boutons : **Pause / Reprendre** et **Stop** |
| Faute de frappe `buildGhostFromPrefixAsync` dans `RunScreen.js` : la preview des parcours prefab ne suivait jamais les routes (erreur masquée par le `catch`) | `buildGhostFromPrefabAsync` |
| Les runs en attente n'étaient liés à aucun compte : après un changement de compte, ils partaient sur le nouveau | Chaque run en attente et chaque snapshot porte un `userId`. Seuls les runs du compte connecté sont affichés, envoyés ou proposés à la récupération. Ceux d'un autre compte restent dans la file jusqu'à sa reconnexion. Les vieux runs sans `userId` vont au premier compte qui synchronise. « Supprimer l'historique » ne supprime que les runs du compte connecté |
| Sur un vrai téléphone, l'app visait `10.0.2.2` (Android) ou `localhost` (iOS) et n'atteignait jamais le backend sans `EXPO_PUBLIC_API_BASE_URL` | En dev, l'IP du PC est déduite de l'hôte Metro (`expo-constants`) |

## 5. Corrections de l'auth

| Bug | Effet avant | Correction |
|-----|-------------|------------|
| `login()` et `register()` ne sauvegardaient pas le token | Il fallait se reconnecter à chaque ouverture de l'app | Le token **et** le profil sont sauvegardés dans AsyncStorage (`georace:auth_token`, `georace:auth_user`) à la connexion et à l'inscription, et effacés à la déconnexion |
| `loadMe()` supprimait le token sur n'importe quelle erreur, même réseau | Sans backend au lancement, retour à l'écran de connexion : le mode hors-ligne ne servait à rien au démarrage | La session n'est supprimée que si le serveur **rejette** le token (401/403/404). Sur une erreur réseau ou 5xx, l'app démarre avec le dernier profil connu. Les runs partent dans la file et sont envoyés au retour du backend |

Avec un token expiré (7 jours) pendant une période hors-ligne, l'envoi de la file renvoie 401 : les runs restent en attente. Au lancement suivant avec le backend joignable, `loadMe()` déconnecte, et les runs sont envoyés après la reconnexion du même compte.

## 6. Dépendances alignées sur Expo SDK 58

Expo Go plantait avec « React Native version mismatch » : JavaScript en 0.87.1, natif en 0.88.0. Le `package.json` fixait `react-native ~0.87.0`, alors que SDK 58 attend 0.88.1. Toutes les dépendances ont été alignées avec `npx expo install --fix`, et `npx expo install --check` répond maintenant « Dependencies are up to date ».

| Paquet | Avant | Après |
|--------|-------|-------|
| `expo` | ~58.0.0 (58.0.23 installé) | ~58.0.26 |
| `react` | 19.2.3 | 19.3.0 |
| `react-native` | ~0.87.0 | 0.88.1 |
| `react-native-reanimated` | ~4.2.2 | 4.7.1 |
| `react-native-worklets` | ^0.7.4 | 0.13.0 |
| `react-native-screens` | ~4.24.0 | ~4.30.1 |
| `react-native-safe-area-context` | 5.7.0 | ~5.11.1 |
| `react-native-gesture-handler` | ^3.5.0 | ~3.3.0 (version attendue par SDK 58) |
| `@expo/vector-icons` | ^14.1.0 | ^15.0.2 |
| `expo-location` / `expo-status-bar` | ~58.0.0 | ~58.0.22 / ~58.0.5 |

`app.json` : Expo a ajouté le plugin `expo-status-bar` dans `plugins`.

⚠️ Après le merge, ton coéquipier doit refaire `npm install` (avec Node ≥ 22.13).

## 7. Joystick de test (GPS simulé)

Disponible uniquement en dev (`__DEV__`), absent des builds de production.

- `src/services/mockLocation.js` : position simulée, mise à jour toutes les 500 ms comme un vrai GPS. Gère le stick (-1..1), la vitesse (3 m/s × multiplicateur) et la téléportation.
- `src/services/location.js` : quand le GPS simulé est actif, toutes les fonctions renvoient la position simulée (permission, position actuelle, dernière position, suivi). Le store et les écrans n'ont donc pas eu besoin d'être modifiés.
- `src/components/DevJoystick.js` : bouton ON/OFF, joystick, vitesse, « Aller au départ ».
- `MapRun` affiche un point violet pour la position simulée et masque le point bleu du vrai GPS.

## 8. Création de parcours (courses)

Un joueur enregistre un tracé, qui devient une course qu'il peut ensuite courir contre son propre ghost. Les parcours sont **privés** : seul leur créateur les voit.

**Deux façons de créer un parcours :**
- **Écran Run → « Créer un parcours » :** on court le tracé. Le bouton **« Checkpoint »** pose un checkpoint à la position actuelle, et un bandeau rouge indique le nombre de checkpoints posés. **« Terminer »** ouvre l'écran « Nouveau parcours ». Le run est aussi enregistré comme un run normal.
- **Historique → appuyer sur un run → « Créer un parcours ».**

**Construction du parcours** (`src/services/course.js`) :
1. **Nettoyage :** retrait des points avec une précision GPS au-delà de 30 m (la précision est maintenant enregistrée sur chaque point, champ `acc`) et des sauts au-delà de 43 km/h. Un saut suivi de 3 points cohérents est accepté : c'est un vrai déplacement, par exemple après une pause.
2. **Lissage :** moyenne glissante sur ±5 s, qui supprime le zigzag du GPS. Sans ça, la distance était gonflée et le recalage faisait des allers-retours (914 m mesurés pour une rue de 494 m pendant les tests).
3. **Rééchantillonnage :** un point tous les 5 m.
4. **Recalage sur les chemins piétons** (OSRM map matching, `matchTrace` dans `routing.js`), pour que le parcours suive les rues au lieu de traverser les bâtiments à cause de la dérive GPS. On envoie un point tous les 20 m, et c'est la géométrie des rues renvoyée par OSRM qui remplace le tracé ; les temps sont interpolés le long des rues. Un paquet avec une confiance inférieure à 0,3 garde le tracé enregistré (le joueur était hors des chemins connus d'OSM). En cas d'échec complet (hors-ligne, serveur coupé), le tracé reste nettoyé et lissé, et l'écran le signale.
5. **Checkpoints :**
   - **Départ** = 1er point, **arrivée** = dernier point. Les checkpoints se franchissent dans l'ordre, donc **la course ne se termine qu'en passant l'arrivée**, y compris pour une boucle où départ et arrivée sont au même endroit.
   - **Posés à la main** : rattachés au tracé par leur horodatage, ce qui reste juste même si le tracé repasse au même endroit.
   - **Automatiques**, pour atteindre environ 1 checkpoint tous les 250 m : d'abord dans les virages de plus de 35° les plus marqués (angle mesuré sur 20 m de chaque côté), puis au milieu des plus longs segments si le parcours est trop droit.
   - Jamais deux checkpoints à moins de 60 m ; 50 checkpoints maximum.
6. Un parcours de moins de 100 m est refusé.

**Courir un parcours :** le parcours créé est sélectionné automatiquement (on peut le changer dans Settings → « Mes parcours »). Le ghost est le créateur lui-même, à son rythme d'enregistrement. Chaque checkpoint garde le temps du ghost à ce point (`t`), ce qui donne des écarts justes même sur une boucle. Le run est lié au parcours (`runs.course_id`), ce qui servira pour de futurs classements.

**Backend :** table `courses` (privée), routes `POST/GET /courses`, `GET/DELETE /courses/:id`, et colonne `runs.course_id` (seulement si le parcours appartient au joueur ; remise à null si le parcours est supprimé).

**Le serveur OSRM public a des limites strictes**, découvertes pendant les tests :
- **10 points maximum par requête** (`TooBig` au-delà) ;
- **une requête à la fois** (429 sinon) ;
- un **blocage temporaire de l'IP** si on le sollicite trop.

Le recalage est donc séquentiel (~6 requêtes par km, quelques secondes), avec une nouvelle tentative sur 429 et un abandon après 3 échecs d'affilée.

## 9. Carte qui suit le joueur

- Le **bouton ⊙** (en bas à gauche de la carte) **active ou coupe le suivi**. Il est **bleu quand le suivi est actif**, et le suivi est actif par défaut. Faire glisser la carte le coupe.
- **En course** (décompte compris), y compris pendant l'enregistrement d'un parcours, la carte zoome à ~200 m de large. Le suivi se réactive automatiquement au Start.
- **Hors course**, le suivi est plus large (~800 m). La position vient d'un GPS plus économe (précision normale, toutes les 2 s, actif seulement quand le suivi est activé). Avec le joystick, c'est la position simulée.
- Après le zoom initial, la carte garde le niveau de zoom que tu choisis. Suivi coupé : en changeant de parcours, la carte montre son départ.
- L'état du suivi vit dans `RunScreen`, ce qui lui permet de survivre au rechargement de la carte quand on change de parcours.

*Correctif :* le zoom ne s'appliquait jamais. Deux animations partaient dans le même rendu, « zoomer » puis « recentrer en gardant le zoom actuel », et la seconde annulait la première. Il n'y a plus qu'une seule animation par mouvement de caméra.

## 10. Règle de course : rester sur le tracé

Pendant une course, l'app mesure à chaque point GPS la distance au **tracé** du parcours (aux segments, pas seulement aux checkpoints) :
- **Au-delà de 20 m** : bandeau rouge « Hors parcours · N m ». Jusqu'à 20 m, la dérive GPS en ville est tolérée.
- **Course non validée** si une sortie dépasse **100 m parcourus d'affilée** (raccourci), ou si le total parcouru hors tracé dépasse **15 %** du parcours.
- L'écran de résultats affiche « ⚠️ Course non validée » avec les distances. Le résumé est enregistré dans `raceResults.offRoute` (`totalM`, `maxStretchM`, `valid`), et il est conservé en cas de crash ou de reprise.
- Les seuils sont dans `src/services/offRoute.js`.

**Perdu :** contre un ghost, rester à **plus de 30 m** du tracé pendant **plus de 5 s** fait perdre la course.
- Le bandeau passe au rouge avec un **décompte 5…1**. Le temps est celui du chrono : les pauses ne comptent pas et remettent le décompte à zéro.
- À 0, la course s'arrête et l'écran de fin affiche **« 💀 Perdu ! »** avec les checkpoints atteints.
- Le run est enregistré avec `raceResults.lost = true` et `lostReason = 'off_route'`.
- La défaite se déclenche même si le GPS ne renvoie plus de position : le chrono la vérifie chaque seconde.

**Vérifié côté app seulement pour l'instant.** Le contrôle côté serveur (recalculer à partir des `points` envoyés au lieu de faire confiance à `valid`) fera partie de l'anticheat.

## Fichiers touchés

| Fichier | Changement |
|---------|------------|
| `src/backend/init.sql` | colonne `client_id` + index unique, table `courses`, colonne `runs.course_id` (idempotent) |
| `src/backend/server.js` | `publicRun()` camelCase, validation `clientId`, insert idempotent, routes `/courses`, `courseId` sur les runs |
| `package.json` / `package-lock.json` | scripts `db:migrate` et `test:stores`, dépendance `expo-constants`, dépendances alignées sur SDK 58 |
| `app.json` | plugin `expo-status-bar` |
| `src/utils/id.js` | nouveau : générateur d'UUID v4 |
| `src/services/storage.js` | file d'attente (`loadPendingRuns`, `addPendingRun`…) et snapshot (`saveActiveRun`, `loadActiveRun`, `clearActiveRun`) |
| `src/services/api.js` | URL du backend déduite de l'hôte Metro en dev, log de l'URL utilisée, appels `/courses` |
| `src/stores/runStore.js` | `syncPendingRuns`, `loadRuns`, `clientId` par course, snapshot dans le timer, `saveRecoveredRun`, `resumeRecoveredRun`, `discardRecoveredRun`, fix `get().reloadRuns()`, runs en attente liés au compte (`userId`), enregistrement de parcours (`startRun({recordCourse})`, `dropCourseCheckpoint`, `courseDraftSource`), course sur un parcours (`course:<id>`, `ghostT`, `courseId`), précision GPS `acc` sur les points |
| `src/screens/RunScreen.js` | alerte « Course interrompue », pause branchée, fix `buildGhostFromPrefabAsync`, joystick de test, « Créer un parcours », preview des parcours |
| `src/components/RunControls.js` | boutons Pause / Reprendre + Stop, « Créer un parcours », « Checkpoint », « Terminer », bandeau d'enregistrement |
| `src/services/mockLocation.js` | nouveau : GPS simulé (dev), vitesse en km/h |
| `src/services/location.js` | renvoie la position simulée quand le GPS simulé est actif ; suivi GPS léger hors course (`precise: false`) |
| `src/components/DevJoystick.js` | nouveau : joystick de test (dev), vitesses 6/12/20/40 km/h |
| `src/components/MapRun.js` | point violet pour la position simulée, `children` pour les overlays, tracé rouge pendant l'enregistrement d'un parcours, suivi du joueur (`racing`, `following`, bouton ⊙) |
| `src/services/course.js` | nouveau : nettoyage, lissage, rééchantillonnage, checkpoints, construction d'un parcours |
| `src/services/offRoute.js` | nouveau : règle « rester à 20 m du tracé » (distance, sorties, validité), défaite à 30 m pendant 5 s |
| `src/components/OffRouteBanner.js` | nouveau : bandeau « Hors parcours » (orange) et décompte avant défaite (rouge) |
| `src/components/ResultsModal.js` | avertissement « Course non validée », écran « Perdu ! » |
| `src/services/routing.js` | recalage OSRM `matchTrace` (paquets de 10, séquentiel, 429, abandon) |
| `src/stores/courseStore.js` | nouveau : parcours du joueur (chargement, création, suppression) |
| `src/components/CourseDraftModal.js` | nouveau : écran « Nouveau parcours » (carte, légende, nom, création) |
| `App.js` | monte `CourseDraftModal` une seule fois pour toute l'app |
| `src/screens/SettingsScreen.js` | option « Parcours de test (départ ici) » (dev), section « Mes parcours » (sélection, suppression), page scrollable |
| `src/screens/HistoryScreen.js` | badge « En attente d'envoi », appui sur un run → « Créer un parcours » |
| `src/stores/authStore.js` | session sauvegardée (token + profil), démarrage hors-ligne, déconnexion seulement si le token est rejeté |
| `scripts/test-stores.js` | nouveau : tests runs + auth + GPS simulé + parcours (`npm run test:stores`) |

## Tests effectués

- ✅ Backend sur la vraie DB : 1er `POST` en 201 ; renvoi du même `clientId` en 200 avec le même id ; `clientId` invalide en 400 ; sans `clientId`, deux 201 ; `GET /runs` en camelCase. L'utilisateur de test a été supprimé.
- ✅ Les UUID générés passent la validation serveur (10 000 tirages, tous uniques).
- ✅ `npm run test:stores` : 34/34 scénarios passent.
- ✅ Routes `/courses` testées sur la vraie DB : création, validation (nom, au moins 2 checkpoints), isolation entre comptes (404 pour un autre compte), `courseId` d'un run ignoré si le parcours appartient à un autre compte, remis à null à la suppression du parcours. Utilisateurs de test supprimés.
- ✅ Recalage sur le vrai serveur OSRM, tracé de la rue autour d'Epitech Nancy avec ±8 m de bruit : paquets acceptés avec une confiance de 0,85 à 0,98. Écart à la rue p50 de 1,6 m → 1,1 m, longueur 462 m pour 494 m réels (contre 1 226 m sans lissage). Validation interrompue quand le serveur a bloqué mon IP : **à revérifier sur téléphone**. Les 3 tests liés aux bugs d'auth échouent bien avec l'ancien `authStore.js`.
- ✅ `npx expo export` : l'app compile entièrement avec Metro (Android avant l'alignement des deps, iOS après, avec Node 22).
- ⏳ **Pas encore testé sur téléphone** : suivre le tableau « Scénarios à tester » plus haut.

## Limites connues / à faire

- Après `npm install` avec npm 10, le `package-lock.json` gagne des entrées de peer deps optionnelles. C'est sans effet, mais ça fera du bruit dans le diff si ton coéquipier utilise une autre version de npm.
- **Serveur OSRM public** (`routing.openstreetmap.de`) : il est limité (10 points par requête, 1 requête à la fois) et peut bloquer une IP qui le sollicite trop. Il convient pour le dev, pas pour la production. Il faudra héberger notre propre OSRM : image Docker `osrm/osrm-backend` + profil `foot` + extrait OSM de la Lorraine, ce qui supprime aussi ces limites.
- **Les parcours ne sont pas en cache hors-ligne :** sans backend au lancement, « Mes parcours » est vide et on ne peut pas courir un parcours créé. Les parcours prefab restent disponibles.
- **Les checkpoints ne sont pas modifiables après la création** (ni déplacer, ni supprimer). Pour l'instant, il faut recréer le parcours.
- Classements par parcours possibles grâce à `runs.course_id`. Il faudra n'y compter que les courses validées (`raceResults.offRoute.valid`), revérifiées côté serveur.

## Historique des modifs

- **2026-11-25 :** création de la branche, correction des 3 bugs, file d'attente hors-ligne idempotente, sauvegarde anti-crash de la course en cours.
- **2026-11-25 :** pause branchée dans l'UI, fix `buildGhostFromPrefabAsync`, runs en attente liés au compte, URL backend automatique sur téléphone, parcours de test en dev, tests du store (`npm run test:runs`), guide de test Expo.
- **2026-11-25 :** session conservée au redémarrage, démarrage hors-ligne avec le profil en cache, tests auth ; `test:runs` renommé `test:stores`.
- **2026-11-25 :** dépendances alignées sur Expo SDK 58 (React Native 0.88.1) pour corriger le « version mismatch » dans Expo Go.
- **2026-11-25 :** joystick de test (GPS simulé, dev uniquement) avec vitesse et « Aller au départ ».
- **2026-11-25 :** création de parcours (enregistrement avec checkpoints manuels et automatiques, arrivée obligatoire, nettoyage et lissage du GPS, recalage sur les chemins via OSRM), « Mes parcours », course sur un parcours, table `courses`.
- **2026-11-25 :** la carte zoome sur le coureur et le suit pendant une course (pause en faisant glisser, ⊙ pour reprendre).
- **2026-11-25 :** correctif du zoom de suivi (deux animations qui s'annulaient) ; règle « rester à 20 m du tracé » avec bandeau et course non validée.
- **2026-11-25 :** suivi de la carte hors course (bouton ⊙ pour l'activer ou le couper, zoom plus large) ; vitesses du joystick en km/h ; défaite si on reste à plus de 30 m du tracé pendant plus de 5 s (décompte + écran « Perdu ! »).
