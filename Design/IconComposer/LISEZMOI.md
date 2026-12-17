# Calques pour Icon Composer

Calques de l'icône de Cairn pour Icon Composer (macOS 26), générés par `make_layers.py`.
Tous sur le même canevas de 1024 × 1024, à pleine taille : ils se superposent sans réglage.
L'icône elle-même est `src-tauri/icons/AppIcon.icon` (à ouvrir dans Icon Composer pour l'ajuster).

| Fichier | Contenu | Dans l'icône |
|---|---|---|
| `1-fond.svg` | Dégradé presque blanc | Référence : fond d'Icon Composer en apparence claire (#FFFFFF → #E9ECFF) |
| `1-fond-sombre.svg` | Dégradé nuit | Référence : fond d'Icon Composer en apparence sombre (#262B45 → #11152A) |
| `2-galet-1.svg` | Galet du bas, violet | Groupe « Galet 1 » |
| `2-galet-2.svg` | Galet bleu | Groupe « Galet 2 » |
| `2-galet-3.svg` | Galet turquoise | Groupe « Galet 3 » |
| `2-galet-4.svg` | Galet du haut, jaune orangé | Groupe « Galet 4 », au premier plan |

Pas de coins arrondis, d'ombre ni de reflet : macOS les ajoute lui-même. Le fond change avec
l'apparence (clair / sombre) et macOS adapte aussi l'icône aux styles transparent et teinté.

`Design/Cairn-icon.svg` et `Design/Cairn-icon-dark.svg` sont l'icône complète, pour le README, le site
et la génération des PNG (`src-tauri/icon-source.png`, puis `pnpm tauri icon src-tauri/icon-source.png`).
