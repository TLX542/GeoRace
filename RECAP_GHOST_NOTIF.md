# Récap — branche `backend-feature-ghost-notif`

Branche temporaire pour prévenir un joueur quand un ami bat son fantôme. **Partie de `backend-feature-navbar`** (`e195f24`).

**Ordre de merge :** `backend-feature-friends` → `backend-feature-leaderboard` → `backend-feature-navbar` → `backend-feature-ghost-notif`, dans `backend`.

> Ce fichier est mis à jour à chaque modification de la branche. Il peut être supprimé avant le merge.

## Pour tester la branche

### Tests automatiques

```bash
npm run test:stores   # 47 scénarios, dont 2 pour les notifications
```

### Sur l'appli Expo

La migration ajoute une colonne, et il y a de nouvelles routes :

```bash
npm run db:migrate
npm run backend:start   # à relancer
npx expo start          # puis recharger l'appli (r dans le terminal Metro)
```

**Avec un seul téléphone**, on joue l'ami en se connectant avec son compte :

| Scénario | Étapes | Résultat attendu |
|----------|--------|------------------|
| Battre un fantôme | Se connecter en `ami_test` (`ami@georace.dev` / `password123`) → Classement → « Parcours de test » (créé par schustdev) → Courir ce parcours → GPS simulé → Aller au départ → Start → arriver **plus vite que l'enregistrement** | Côté ami : « 🏆 Tu as battu schustdev ! » |
| La notification | Se déconnecter → se connecter en `schustdev` | Badge sur l'onglet Amis ; dans Amis, section **« Activité »** en haut : initiale de l'ami, « ami_test a battu ton fantôme », « « Parcours de test » · 1:32 contre 1:45 · date », bordure verte (non lue) |
| Lue | Quitter l'onglet Amis puis y revenir | Badge disparu, plus de bordure verte |
| Revanche | Appuyer sur « Revanche » | Retour sur l'écran Run avec le parcours sélectionné |
| Page d'un ami | Amis → appuyer sur un ami → faire défiler | Barre « ‹ Amis » toujours visible en haut, elle ferme la page (le retour Android aussi) |
| Pas de notif | Course plus lente que le fantôme, perdue, non validée ou à plus de 65 km/h | Rien |
| Retour au premier plan | Laisser l'appli en arrière-plan pendant que l'ami court (2e téléphone ou émulateur), puis la rouvrir | Le badge apparaît sans relancer l'appli |

## 1. Règle : quand y a-t-il une notification ?

Quand **un autre joueur** finit **un de tes parcours** avec :
- une course qui **compte au classement** (même règle `VALID_RACE` : résultats présents, pas perdue, pas « non validée », ≤ 65 km/h) ;
- un temps **strictement meilleur que ton fantôme**, c'est-à-dire l'enregistrement du parcours (`courses.duration_ms`). Battre ton meilleur run sans battre l'enregistrement ne compte pas (même logique que le fantôme en course).

Chaque course qui bat le fantôme donne une notification : si un ami le bat trois fois, il y en a trois. Seul un ami du créateur peut lier une course à son parcours, donc en pratique ce sont toujours des amis.

## 2. Backend

Pas de table de notifications : elles sont **calculées à partir des runs**. Une seule colonne en plus : `users.notifications_seen_at` (par défaut la date de la migration, donc les anciennes courses ne sont pas « nouvelles »).

| Route | Rôle |
|-------|------|
| `GET /notifications` | 30 dernières, les plus récentes d'abord : `{ notifications: [{ id (run), type: 'ghost_beaten', createdAt, unread, user {id, username}, course {id, name}, durationMs, ghostMs }], unread }` |
| `POST /notifications/seen` | Corps `{ until }` : marque comme lu jusqu'à cette date (204). Sans `until` : jusqu'à maintenant. Une date plus ancienne ne fait jamais revenir en arrière (`GREATEST`). 400 si la date est invalide |

`createdAt` est coupé à la milliseconde (`date_trunc`), sinon la date renvoyée par l'appli (en ms) resterait plus petite que celle de la DB (en µs) et la notification resterait non lue.

## 3. Appli

- **Badge de l'onglet Amis** = demandes reçues + notifications non lues.
- Chargées à la connexion, à l'ouverture de l'onglet Amis, et **quand l'appli revient au premier plan** (`AppState`).
- **Section « Activité »** en haut de l'onglet Amis (5 dernières), bordure verte pour les non lues, bouton **« Revanche »** (prend le parcours dans « Mes parcours » ou le télécharge, puis `selectCourseToRace`).
- Ouvrir l'onglet Amis marque les notifications comme lues **jusqu'à la plus récente affichée** : une notification qui arrive entre-temps reste non lue. Elles gardent leur bordure verte jusqu'au prochain chargement.
- `friendStore` : `notifications`, `unreadNotifications`, `loadNotifications`, `markNotificationsSeen` ; vidés à la déconnexion.

## 4. Correctifs (retours du test sur téléphone)

- **Page d'un ami impossible à quitter** : le bouton « Fermer » était tout en bas, après ses 20 dernières courses (on ne pouvait sortir qu'avec « Affronter »). Il est remplacé par une barre fixe en haut, **« ‹ Amis »**, qui tient compte de l'encoche (`useSafeAreaInsets`).
- **Section « Activité »** : l'emoji 👻 est remplacé par l'initiale de l'ami, comme dans le reste de l'onglet.

## Fichiers touchés

| Fichier | Changement |
|---------|------------|
| `src/backend/init.sql` | colonne `users.notifications_seen_at` |
| `src/backend/server.js` | `GET /notifications`, `POST /notifications/seen` |
| `src/services/api.js` | `getNotifications`, `markNotificationsSeen` |
| `src/stores/friendStore.js` | notifications, compteur de non lues, marquage comme lues |
| `src/screens/FriendsScreen.js` | section « Activité », bouton « Revanche », marquage à l'ouverture |
| `App.js` | badge = demandes + notifications, rechargement au retour au premier plan |
| `scripts/test-stores.js` | 2 tests notifications avec un faux backend |
| `src/components/FriendProfileModal.js` | barre « ‹ Amis » fixe en haut au lieu de « Fermer » en bas |

## Tests effectués

- ✅ Migration appliquée deux fois de suite sur la DB locale, sans erreur.
- ✅ API sur la vraie DB (serveur sur le port 3999, 3 comptes jetables) : **13/13**. Couvre : auth obligatoire, liste vide au départ, courses ignorées (plus lente, perdue, non validée, sans résultats, 360 km/h, run du créateur lui-même), notification d'un ami plus rapide avec son contenu, rien pour le coureur ni pour un inconnu, `seen` (400, 204, lue ensuite), une nouvelle seule non lue, pas de retour en arrière avec une date plus ancienne, `seen` sans date.
  - ⚠️ Les 3 comptes jetables (`na_llgsu`, `nb_llgsu`, `nc_llgsu`) sont **restés dans la DB locale** : leur suppression a été bloquée par les permissions de Claude Code.
- ✅ `npm run test:stores` : 47/47.
- ✅ `npx expo export --platform android` : l'appli compile.
- ✅ **Testé sur téléphone par Arthur** : la notification marche, le compte jetable apparaît bien au classement. Correctifs du §4 pas encore revus sur téléphone.

## Limites connues / à faire

- **Pas de notification push** : il faut ouvrir l'appli (ou la ramener au premier plan) pour voir le badge. Les vraies notifications push demandent `expo-notifications`, un build de dev (pas Expo Go) et un envoi côté serveur.
- Seulement « un ami a battu ton fantôme ». D'autres types possibles avec la même route : nouvelle demande d'ami, « tu as perdu ta 1re place au classement ».
- Pas de regroupement : 3 victoires du même ami = 3 lignes.
- L'ami ne sait pas que tu as pris ta revanche (pas de notification dans l'autre sens, puisque le fantôme reste celui du créateur).

## Historique des modifs

- **2026-12-16 :** création de la branche ; notification quand un ami bat ton fantôme, badge, section « Activité », bouton « Revanche ».
- **2026-12-16 :** retours du téléphone : barre « ‹ Amis » fixe sur la page d'un ami, initiale au lieu de l'emoji fantôme.
