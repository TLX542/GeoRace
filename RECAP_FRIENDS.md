# Récap — branche `backend-feature-friends`

Branche temporaire pour le système d'amis. Partie de `backend` (`3d0088e`), à merger dans `backend` une fois terminée. Le leaderboard se fait en parallèle sur `backend-feature-leaderboard`.

> Ce fichier est mis à jour à chaque modification de la branche. Il peut être supprimé avant le merge.

## Pour tester la branche

### Tests automatiques

```bash
npm run test:stores
```

42 scénarios, dont 8 pour les amis : recherche (2 caractères minimum, par pseudo ou par code ami), demande envoyée, acceptation, demandes croisées qui deviennent une amitié directe, retrait, erreurs serveur remontées à l'écran, hors-ligne et déconnexion.

### Sur l'appli Expo

Mêmes prérequis que `RECAP_RUN_RECORDING.md` (Node ≥ 22.13, Expo Go SDK 58, même Wi-Fi). **Il faut relancer la migration**, qui ajoute la table `friendships`, le pseudo unique et le code ami :

```bash
npm run db:migrate
npm run backend:start
npx expo start
```

**Compte de test déjà créé dans la DB locale**, ami avec `schustdev` :

| Pseudo | Email | Mot de passe | Code ami |
|--------|-------|--------------|----------|
| `ami_test` | `ami@georace.dev` | `password123` | `DK3A-BM42` |

Il a une copie de ton run du 25/11 sur « Parcours du 25/11/2026 » (`course_id` gardé, 1 min 56 s, 1,2 km), ce qui donne une donnée pour le leaderboard.

**Scénarios à tester :**

| Scénario | Étapes | Résultat attendu |
|----------|--------|------------------|
| Liste d'amis | Se connecter en `schustdev` → onglet Amis | `ami_test` dans « Mes amis » |
| Code ami | Onglet Amis → carte « Mon code ami » → Partager | Feuille de partage avec « Ajoute-moi sur GeoRace ! Mon code ami : XXXX-XXXX » ; code aussi visible dans Profil |
| Ajouter par code | Créer un 3e compte → onglet Amis → taper `vwvv-j7tn` (code de `schustdev`) → Ajouter | Le joueur apparaît dans la recherche ; demande dans « Demandes envoyées » |
| Ajouter par pseudo | Taper les 2 premières lettres d'un pseudo → Ajouter | Idem |
| Badge | Se reconnecter en `schustdev` | Badge « 1 » sur l'onglet Amis, demande dans « Demandes reçues » |
| Accepter / Refuser / Annuler | Boutons sur les demandes | Les listes se mettent à jour des deux côtés |
| Retirer un ami | Appui long sur un ami → Retirer | Disparaît des deux côtés |
| Demandes croisées | A demande B, puis B cherche A et appuie sur « Accepter » (ou l'ajoute) | Amis directement |
| Pseudo pris | S'inscrire avec `SchustDev` | « Username is already taken » |

---

## 1. DB (`src/backend/init.sql`)

Le fichier reste idempotent : `db:migrate` peut être rejoué sans risque.

- **Pseudo unique, insensible à la casse** : index `users_username_lower_idx` sur `lower(username)`. Il sert aussi à la recherche par début de pseudo (`text_pattern_ops`). Avant de créer l'index, la migration renomme les doublons éventuels (pseudo + `_` + 4 premiers caractères de l'id). Il n'y en avait aucun dans la DB locale.
- **Table `friendships`** : une seule ligne par paire de joueurs, quel que soit le sens.
  - `requester_id`, `addressee_id` (FK `users`, `ON DELETE CASCADE`), `status` `pending` | `accepted`, `created_at`, `accepted_at`.
  - Clé primaire `(requester_id, addressee_id)`, `CHECK` contre l'auto-amitié, et index unique sur `(LEAST, GREATEST)` qui empêche d'avoir A→B et B→A en même temps.
  - Refuser, annuler ou retirer un ami **supprime** la ligne. On ne garde pas d'historique des refus : un joueur refusé peut redemander.
- **Code ami** (`users.friend_code`) : 8 caractères, majuscules et chiffres, **sans les caractères ambigus** `0/O` et `1/I`. Ça fait 32 symboles, donc un octet aléatoire `% 32` reste uniforme, et environ 10¹² codes possibles.
  - Il est généré par la DB, avec la fonction `gen_friend_code()` (pgcrypto) comme valeur par défaut. Les comptes existants en ont reçu un pendant la migration.
  - Index unique `users_friend_code_idx`. En cas de collision (très improbable), l'inscription réessaie jusqu'à 3 fois.
  - Stocké sans tiret (`DK3ABM42`), affiché `DK3A-BM42`.

```
users ── friend_code UNIQUE, lower(username) UNIQUE
  ▲ ▲
  │ └── addressee_id ┐
  └──── requester_id ┴── friendships (status pending|accepted, created_at, accepted_at)
```

## 2. Routes (`src/backend/server.js`)

Toutes demandent un token. L'email des autres joueurs n'est jamais renvoyé : on n'expose que `{ id, username, since }`.

| Route | Rôle | Réponses |
|-------|------|----------|
| `GET /users/search?q=` | Joueurs dont le pseudo **commence par** `q` (insensible à la casse, `%` et `_` échappés) **ou** dont le code ami est `q` (tirets, espaces, `#` et casse ignorés). Le code exact passe en premier. 20 résultats max, sans soi-même. Chaque joueur a sa `relation` : `none` / `friend` / `incoming` / `outgoing` | 200, 400 si `q` < 2 ou > 50 caractères |
| `GET /friends` | `{ friends, incoming, outgoing }`, triés par pseudo. `since` = date d'acceptation (amis) ou d'envoi (demandes) | 200 |
| `POST /friends/requests` | Corps `{ username }` ou `{ friendCode }`. Si l'autre a déjà fait une demande, on devient amis directement | 201 `relation: 'outgoing'`, 200 `relation: 'friend'`, 400 (soi-même, code invalide), 404 (inconnu), 409 (`Already friends`, `Friend request already sent`) |
| `POST /friends/requests/:userId/accept` | Accepte la demande envoyée par `userId` | 200, 404 |
| `DELETE /friends/:userId` | Retire un ami, refuse une demande reçue ou annule une demande envoyée | 204, 404 |

Autres changements :
- `/auth/register`, `/auth/login` et `/me` renvoient `friendCode`.
- L'inscription avec un pseudo déjà pris renvoie `409 Username is already taken`.

Si les deux joueurs s'envoient une demande au même moment, l'insert perdant tombe sur l'index de paire, retente l'acceptation et devient une amitié.

## 3. Appli

- **Onglet « Amis »** (`src/screens/FriendsScreen.js`), entre Historique et Profil :
  - carte **« Mon code ami »** avec un bouton **Partager** (partage natif) ;
  - **recherche** « Pseudo ou code ami », déclenchée 300 ms après la dernière touche, avec Ajouter / Accepter / « Envoyée » / « Ami » selon la relation ;
  - **Demandes reçues** (Accepter / Refuser) et **Demandes envoyées** (Annuler) ;
  - **Mes amis**, avec « Amis depuis le … » et appui long pour retirer (avec confirmation).
  - Les erreurs du serveur sont traduites en français (joueur introuvable, déjà amis…), et « Serveur injoignable » s'affiche hors-ligne.
- **Badge** sur l'onglet avec le nombre de demandes reçues. Les amis sont chargés à la connexion et à chaque ouverture de l'onglet, et vidés à la déconnexion (un autre compte ne voit pas ceux du précédent).
- **Profil** : affiche le code ami.
- `src/stores/friendStore.js` : `loadFriends`, `search`, `sendRequest`, `accept`, `remove`, `reset`. Hors-ligne, il garde les listes déjà chargées.
- `App.js` : les icônes des onglets passent par une table `TAB_ICONS` au lieu de ternaires imbriqués.

## Fichiers touchés

| Fichier | Changement |
|---------|------------|
| `src/backend/init.sql` | pseudo unique, table `friendships`, `gen_friend_code()` et `users.friend_code` |
| `src/backend/server.js` | `publicFriend`, `normalizeFriendCode`, `friendCode` dans `publicUser`, 409 sur pseudo pris, routes `/users/search` et `/friends*` |
| `src/services/api.js` | `searchUsers`, `getFriends`, `sendFriendRequest`, `acceptFriendRequest`, `removeFriend` |
| `src/stores/friendStore.js` | nouveau : store des amis |
| `src/screens/FriendsScreen.js` | nouveau : onglet Amis |
| `src/utils/friendCode.js` | nouveau : `formatFriendCode` (`DK3ABM42` → `DK3A-BM42`) |
| `src/screens/ProfileScreen.js` | code ami |
| `App.js` | onglet Amis, badge, chargement / remise à zéro selon le compte, `TAB_ICONS` |
| `scripts/test-stores.js` | 8 tests amis avec un faux backend |

## Tests effectués

- ✅ Migration appliquée deux fois de suite sur la DB locale, sans erreur.
- ✅ API sur la vraie DB (serveur sur le port 3999, 3 comptes jetables) : **26/26**. Ça couvre le pseudo unique, la recherche (sans soi, sans email, `%` échappé, par code avec tiret et minuscules), les demandes (201, doublon 409, soi-même 400, inconnu 404), l'acceptation (seul le destinataire peut accepter), « déjà amis » 409, les demandes croisées, le retrait des deux côtés, le refus, l'UUID invalide, l'auth obligatoire et les codes amis. Les comptes jetables ont été supprimés.
  - Bug trouvé et corrigé pendant ces tests : une fois amis, refaire une demande depuis l'autre compte disait « demande déjà envoyée » au lieu de « déjà amis ».
- ✅ `npm run test:stores` : 42/42.
- ✅ `npx expo export --platform android` : l'appli compile.
- ⏳ **Pas encore testé sur téléphone.**

## Limites connues / à faire

- **Pas de notification push** pour une nouvelle demande : le badge se met à jour à la connexion et à l'ouverture de l'onglet Amis.
- **Pas de cache hors-ligne** : sans backend au lancement, la liste d'amis est vide (comme « Mes parcours »).
- **Pas de blocage** d'un joueur : un joueur refusé peut redemander. À ajouter si le spam devient un problème (statut `blocked`).
- **Le code ami ne peut pas être régénéré** : c'est possible plus tard avec un `UPDATE users SET friend_code = gen_friend_code()`.
- **Les parcours restent privés** : un ami ne peut pas encore courir ton parcours. Ce sera `courses.visibility`, sur la branche leaderboard.
- Le run copié pour `ami_test` est identique au tien (même temps) : égalité au leaderboard.

## Historique des modifs

- **2026-12-15 :** création de la branche ; pseudo unique, table `friendships`, routes amis, onglet Amis avec badge ; code ami (génération en DB, recherche et ajout par code, partage) ; compte de test `ami_test` dans la DB locale.
