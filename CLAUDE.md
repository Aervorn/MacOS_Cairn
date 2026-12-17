# Nouvelle app Aervorn

Ce dépôt est le modèle des apps macOS Aervorn (Tauri 2 + React/TypeScript). Une nouvelle app part de ce squelette : on ne repart pas de zéro.

## À lire avant de toucher à l'interface

Le langage visuel est dans le paquet **`aervorn-ui`** (dépôt public `Aervorn/aervorn-ui`). Lis d'abord :
- `DESIGN.md` : les règles (barre latérale, mises à jour, erreurs, À propos, Réglages, boutons).
- `README.md` : le contenu du paquet et son utilisation.

Si le paquet est déjà installé : `node_modules/aervorn-ui/DESIGN.md`. Sinon : https://github.com/Aervorn/aervorn-ui. En cas de doute entre le texte et le code, le code de `aervorn-ui` fait foi.

## Règles à ne pas enfreindre

- **Couleurs, rayons, tailles de texte, ombres : toujours une variable** de `tokens.css` (`var(--accent)`, `var(--radius-m)`, `var(--text-s)`…). Jamais de `#fff`, `12px` ou `rgba()` dans le CSS de l'app, sauf dans son propre `src/styles/tokens.css`.
- Chaque couleur est écrite `light-dark(clair, sombre)`.
- Les composants communs viennent d'`aervorn-ui` (`Keys`, `Toaster`, `showToast`, `errorText`, `UpdateNotes`). On ne les recopie pas dans l'app.
- Une variable ou une couleur qui n'existe que dans cette app reste dans le `tokens.css` de l'app, pas dans `aervorn-ui`.
- Jamais de `String(e)` affiché tel quel : passer par `errorText`.
- Textes de l'interface en français et en anglais (`src/locales/fr.json` et `en.json`).

## Ce que toute nouvelle app doit avoir

- **Réglages** : ⌘ , ouvre l'écran de réglages (déjà câblé dans `src/App.tsx` du modèle).
- **Apparence** : clair, sombre et automatique.
- **Langues** : interface en français et en anglais.
- **Mises à jour intégrées** : le modèle fournit `updater.ts` et `UpdateDialog.tsx` ; comportement décrit dans `DESIGN.md`.
- **Identifiant** : `io.github.aervorn.<app>` dans `tauri.conf.json` (comme Flux, Navloom et Cairn), à fixer avant la première version : le changer ensuite déplace le dossier des données de l'app.
- **Signature** : le DMG est signé avec le certificat local « Aervorn Code Signing », ajouté uniquement par `src-tauri/tauri.release.conf.json` (une compilation ordinaire n'en a pas besoin). Modèle du script de publication : `scripts/make-dmg.sh` de Cairn (app Tauri seule) ; ceux de Flux et Navloom gèrent en plus Sparkle, pour leur ancienne version Swift. Les mises à jour sont signées avec la clé **commune** à mes apps, `~/.tauri/flux-updater.key` : sa clé publique est déjà dans `tauri.conf.json`, il n'y a rien à générer.
- **Icône d'application personnalisée**, qui fonctionne en mode clair et en mode sombre. Une fois dessinée, ajoute-la au dépôt https://github.com/Aervorn/Trilium_Color-Icon-Packs (en local : `/Users/yohan/Developer/Trilium_Color-Icon-Packs/`) pour qu'elle soit publiée avec le prochain paquet.
- **README** : deux fichiers, `README.md` en **anglais** (par défaut) et `README.fr.md` en français. Modèle de structure : https://github.com/Aervorn/MacOS_Flux (`README.md`).
  - Un emoji au début de chaque titre de chapitre.
  - Des admonitions (`> [!NOTE]`, `> [!WARNING]`…) pour mettre en évidence les informations importantes.
  - Des badges GitHub juste sous le titre principal.
  - L'icône de l'app au niveau du titre principal ; sans icône propre, une bannière dans le style de `Trilium_Color-Icon-Packs`.
  - Chapitres habituels : captures d'écran, fonctionnalités, compatibilité, permissions, confidentialité, installation, mises à jour, changelog.
- **Après la publication d'une version** : mets à jour le site https://aervorn.github.io/ (dépôt `Aervorn/aervorn.github.io`, fiche de l'app dans `src/data/<app>.ts`, captures dans `src/assets/apps/`).

## Vérifier

```
pnpm install
pnpm lint:css   # stylelint : doit finir à 0 avertissement
pnpm build      # TypeScript + build
```

Ne pas considérer le travail fini tant que `lint:css` n'est pas propre.

## Modifier `aervorn-ui` lui-même

Ça se fait dans son dépôt, pas ici : change le paquet, monte la version (tag `v0.x.y`), puis mets à jour la dépendance dans chaque app et relance `pnpm lint:css`.
