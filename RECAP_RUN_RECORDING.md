# Récap — branche `feature/run-recording`

Branche temporaire pour fiabiliser l'enregistrement des runs. Partie de `backend` (`44a933b`), à merger dans `backend` une fois terminée.

> Ce fichier est mis à jour à chaque modification de la branche. Il peut être supprimé avant le merge.

## Pour tester la branche

### Tests automatiques (sans téléphone ni backend)

```bash
npm run test:stores
```

Ce script charge les vrais `runStore.js`, `storage.js` et `authStore.js`, avec AsyncStorage en mémoire, un faux serveur qu'on peut couper et un faux compte connecté. Il couvre 20 scénarios :
- runs : file hors-ligne, renvoi sans doublon, changement de compte, 400, récupération après crash (Reprendre / Enregistrer / Supprimer) ;
- auth : session gardée au redémarrage, démarrage sans backend, token rejeté, déconnexion ;
- GPS simulé : bascule réel/simulé, déplacement au joystick, vitesse x20, téléportation.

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
npm run db:migrate   # ⚠️ une fois : ajoute runs.client_id sur une DB existante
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
3. **Start**, puis déplace-toi avec le joystick (haut = nord). **« Vitesse x1 / x5 / x20 »** change la vitesse : x1 ≈ 11 km/h à fond, x20 pour traverser vite un parcours.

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

## Fichiers touchés

| Fichier | Changement |
|---------|------------|
| `src/backend/init.sql` | colonne `client_id` + index unique (idempotent) |
| `src/backend/server.js` | `publicRun()` camelCase, validation `clientId`, insert idempotent |
| `package.json` / `package-lock.json` | scripts `db:migrate` et `test:stores`, dépendance `expo-constants`, dépendances alignées sur SDK 58 |
| `app.json` | plugin `expo-status-bar` |
| `src/utils/id.js` | nouveau : générateur d'UUID v4 |
| `src/services/storage.js` | file d'attente (`loadPendingRuns`, `addPendingRun`…) et snapshot (`saveActiveRun`, `loadActiveRun`, `clearActiveRun`) |
| `src/services/api.js` | URL du backend déduite de l'hôte Metro en dev, log de l'URL utilisée |
| `src/stores/runStore.js` | `syncPendingRuns`, `loadRuns`, `clientId` par course, snapshot dans le timer, `saveRecoveredRun`, `resumeRecoveredRun`, `discardRecoveredRun`, fix `get().reloadRuns()`, runs en attente liés au compte (`userId`) |
| `src/screens/RunScreen.js` | alerte « Course interrompue », pause branchée, fix `buildGhostFromPrefabAsync`, joystick de test |
| `src/components/RunControls.js` | boutons Pause / Reprendre + Stop |
| `src/services/mockLocation.js` | nouveau : GPS simulé (dev) |
| `src/services/location.js` | renvoie la position simulée quand le GPS simulé est actif |
| `src/components/DevJoystick.js` | nouveau : joystick de test (dev) |
| `src/components/MapRun.js` | point violet pour la position simulée, `children` pour les overlays |
| `src/screens/SettingsScreen.js` | option « Parcours de test (départ ici) », en dev uniquement |
| `src/screens/HistoryScreen.js` | badge « En attente d'envoi » |
| `src/stores/authStore.js` | session sauvegardée (token + profil), démarrage hors-ligne, déconnexion seulement si le token est rejeté |
| `scripts/test-stores.js` | nouveau : tests runs + auth + GPS simulé (`npm run test:stores`) |

## Tests effectués

- ✅ Backend sur la vraie DB : 1er `POST` en 201 ; renvoi du même `clientId` en 200 avec le même id ; `clientId` invalide en 400 ; sans `clientId`, deux 201 ; `GET /runs` en camelCase. L'utilisateur de test a été supprimé.
- ✅ Les UUID générés passent la validation serveur (10 000 tirages, tous uniques).
- ✅ `npm run test:stores` : 20/20 scénarios passent. Les 3 tests liés aux bugs d'auth échouent bien avec l'ancien `authStore.js`.
- ✅ `npx expo export` : l'app compile entièrement avec Metro (Android avant l'alignement des deps, iOS après, avec Node 22).
- ⏳ **Pas encore testé sur téléphone** : suivre le tableau « Scénarios à tester » plus haut.

## Limites connues / à faire

- Après `npm install` avec npm 10, le `package-lock.json` gagne des entrées de peer deps optionnelles. C'est sans effet, mais ça fera du bruit dans le diff si ton coéquipier utilise une autre version de npm.
- Étape suivante possible : enrichir le modèle (`status`, `ghost_type`, `ghost_ref`, `completed`) pour les classements par parcours.

## Historique des modifs

- **2026-11-25 :** création de la branche, correction des 3 bugs, file d'attente hors-ligne idempotente, sauvegarde anti-crash de la course en cours.
- **2026-11-25 :** pause branchée dans l'UI, fix `buildGhostFromPrefabAsync`, runs en attente liés au compte, URL backend automatique sur téléphone, parcours de test en dev, tests du store (`npm run test:runs`), guide de test Expo.
- **2026-11-25 :** session conservée au redémarrage, démarrage hors-ligne avec le profil en cache, tests auth ; `test:runs` renommé `test:stores`.
- **2026-11-25 :** dépendances alignées sur Expo SDK 58 (React Native 0.88.1) pour corriger le « version mismatch » dans Expo Go.
- **2026-11-25 :** joystick de test (GPS simulé, dev uniquement) avec vitesse et « Aller au départ ».
