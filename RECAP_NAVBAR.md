# Récap — branche `backend-feature-navbar`

Branche temporaire pour alléger la barre du bas. **Partie de `backend-feature-leaderboard`** (`3abe77d`), parce qu'elle réorganise les onglets Amis et Classement.

**Ordre de merge :** `backend-feature-friends` → `backend-feature-leaderboard` → `backend-feature-navbar`, dans `backend`.

> Ce fichier est mis à jour à chaque modification de la branche. Il peut être supprimé avant le merge.

## Pour tester la branche

```bash
npm run test:stores
npx expo start      # puis recharger l'appli (r dans le terminal Metro)
```

| Scénario | Étapes | Résultat attendu |
|----------|--------|------------------|
| Barre du bas | Ouvrir l'appli | 5 onglets : Amis · Classement · **Run** (rond, au milieu) · Profil · Settings. L'appli s'ouvre sur Run |
| Bouton Run | Changer d'onglet puis revenir sur Run | Rond vert quand Run est actif, gris sinon ; pas de texte sous le rond |
| Historique | Onglet Profil → faire défiler | Compte, stats, puis « Historique » avec tous les runs |
| Créer un parcours | Profil → appuyer sur un run | « Créer un parcours à partir de ce run ? » comme avant |
| Hors-ligne | Couper le backend → courir → Stop → Profil | Run avec « En attente d'envoi » ; relancer le backend, rouvrir Profil → badge disparu |
| Affronter / Courir ce parcours | Depuis la page d'un ami ou un classement | Ramène bien sur l'onglet Run |

## Changements

- **Onglet Historique supprimé** (`src/screens/HistoryScreen.js`). Son contenu est en bas du **Profil**, qui devient une liste qui défile (compte et stats en en-tête).
- Le Profil recharge les runs à chaque ouverture (`reloadRuns`), donc **c'est lui qui envoie la file hors-ligne**, comme le faisait l'Historique. L'écran Run et la fin de course l'envoient toujours aussi.
- Une ligne de run affiche maintenant « 1,22 km · 1:56 » au lieu de deux lignes.
- **Barre du bas** (`App.js`) : Amis · Classement · Run · Profil · Settings. Run est au milieu, en rond (vert quand actif), sans libellé, et reste l'onglet d'ouverture (`initialRouteName`).
- Textes qui renvoyaient à « l'Historique » : « l'historique, dans Profil ».

## Fichiers touchés

| Fichier | Changement |
|---------|------------|
| `App.js` | ordre des onglets, bouton Run rond au milieu, `initialRouteName="Run"`, plus d'onglet Historique |
| `src/screens/ProfileScreen.js` | historique des runs intégré (FlatList), rechargement au focus, appui = créer un parcours |
| `src/screens/HistoryScreen.js` | supprimé |
| `src/components/CourseDraftModal.js`, `src/screens/SettingsScreen.js` | texte « historique (Profil) » |

## Tests effectués

- ✅ `npm run test:stores` : tous passent.
- ✅ `npx expo export --platform android` : l'appli compile.
- ⏳ **Pas encore testé sur téléphone** : vérifier surtout que le rond Run n'est pas coupé dans la barre (Android et iOS).

## Limites connues / à faire

- Settings reste un onglet. On pourrait le mettre derrière une roue dentée dans le Profil pour n'avoir que 4 onglets, mais alors Run ne serait plus au milieu (il faudrait 2 onglets de chaque côté).
- L'historique n'a pas de pagination : tous les runs sont chargés, comme avant.

## Historique des modifs

- **2026-12-16 :** création de la branche ; historique dans le Profil, bouton Run au milieu de la barre.
