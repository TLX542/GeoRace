# Récap — branche `feature/run-recording`

Branche temporaire pour fiabiliser l'enregistrement des runs. Partie de `backend` (`44a933b`), à merger dans `backend` une fois terminée.

> Ce fichier est mis à jour à chaque modification de la branche. Il peut être supprimé avant le merge.

## Pour tester la branche

```bash
npm run db:up        # Postgres + Adminer
npm run db:migrate   # ⚠️ à lancer une fois : ajoute la colonne runs.client_id sur une DB existante
npm run backend:start
npm start
```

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

## Fichiers touchés

| Fichier | Changement |
|---------|------------|
| `src/backend/init.sql` | colonne `client_id` + index unique (idempotent) |
| `src/backend/server.js` | `publicRun()` camelCase, validation `clientId`, insert idempotent |
| `package.json` | script `db:migrate` |
| `src/utils/id.js` | nouveau : générateur d'UUID v4 |
| `src/services/storage.js` | file d'attente (`loadPendingRuns`, `addPendingRun`…) et snapshot (`saveActiveRun`, `loadActiveRun`, `clearActiveRun`) |
| `src/stores/runStore.js` | `syncPendingRuns`, `loadRuns`, `clientId` par course, snapshot dans le timer, `saveRecoveredRun`, `resumeRecoveredRun`, `discardRecoveredRun`, fix `get().reloadRuns()` |
| `src/screens/RunScreen.js` | alerte « Course interrompue » |
| `src/screens/HistoryScreen.js` | badge « En attente d'envoi » |

## Tests effectués

- ✅ Backend sur la vraie DB : 1er `POST` en 201 ; renvoi du même `clientId` en 200 avec le même id ; `clientId` invalide en 400 ; sans `clientId`, deux 201 ; `GET /runs` en camelCase. L'utilisateur de test a été supprimé.
- ✅ Syntaxe de tous les fichiers vérifiée (parser Babel). Les UUID générés passent la validation serveur (10 000 tirages, tous uniques).
- ⏳ **Pas encore testé sur téléphone :** la file hors-ligne (couper le backend, finir une course, le relancer, ouvrir l'Historique) et la récupération après crash (lancer une course, tuer l'app après plus de 10 s, la relancer).

## Limites connues / à faire

- La file d'attente n'est pas liée à un utilisateur : si on se déconnecte et qu'un autre compte se connecte, ses runs en attente seraient envoyés sur le nouveau compte.
- `RunControls` ne reçoit ni `onPause` ni `onResume` : la pause n'est pas accessible depuis l'UI (bug préexistant).
- `RunScreen.js` appelle `buildGhostFromPrefixAsync` (faute de frappe, au lieu de `buildGhostFromPrefabAsync`) : la preview des parcours prefab ne suit jamais les routes (bug préexistant, l'erreur est masquée par le `catch`).
- Étape suivante possible : enrichir le modèle (`status`, `ghost_type`, `ghost_ref`, `completed`) pour les classements par parcours.

## Historique des modifs

- **2026-11-25 :** création de la branche, correction des 3 bugs, file d'attente hors-ligne idempotente, sauvegarde anti-crash de la course en cours.
