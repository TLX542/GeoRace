# Récap — `backend-fix-expo-doctor`

Correctif du CI : l'étape `npx expo-doctor` échouait sur toutes les PR vers `backend` (3 vérifications sur 20 en échec). Rien à voir avec les branches de fonctionnalités : la config de `backend` était déjà en cause, c'est la nouvelle version d'expo-doctor / du SDK 58 qui l'a révélé.

**À merger en premier** dans `backend`, avant `backend-feature-friends` → `leaderboard` → `navbar` → `ghost-notif`. Les PR suivantes repasseront le CI au vert sans rien changer.

> Ce fichier est mis à jour à chaque modification de la branche. Il peut être supprimé avant le merge.

## Ce qui a été corrigé

| Erreur expo-doctor | Correctif |
|---|---|
| `app.json` : propriété `splash` refusée | Déplacée dans le plugin `expo-splash-screen` (installé) |
| `android.config.googleMapsApiKey` refusé | Déplacé dans le plugin `react-native-maps` (`androidGoogleMapsApiKey`) |
| Dépendance manquante `expo-font` (requise par `@expo/vector-icons`) | Installée |
| Versions en retard sur le SDK | `npx expo install --fix` : expo 58.1.3, react-native 0.88.2, react-native-screens 4.31, expo-location 58.0.24, expo-status-bar 58.0.6 |
| expo-doctor récent exige Node ≥ 22.13 | CI (`ci.yml`, `eas-update.yml`) passé de Node 20 à 22 |

La clé Google Maps reste le texte de remplacement `YOUR_GOOGLE_MAPS_API_KEY`, comme avant.

## Tests effectués

- `npx expo-doctor@latest` : 20/20.
- `npm run test:stores` : tous les tests passent.
- `npx expo export --platform android` : le bundle se construit.
- En local, il faut Node 22 (`nvm use 22`) : Node 18 ne lance plus la CLI Expo 58.
