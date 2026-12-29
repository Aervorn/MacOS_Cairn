<p align="center">
  <img src="Design/Cairn-icon.svg" width="128" alt="Icône de Cairn" />
</p>

<h1 align="center">Cairn</h1>

<p align="center">
  <a href="https://github.com/Aervorn/MacOS_Cairn/releases/latest"><img src="https://img.shields.io/github/v/release/Aervorn/MacOS_Cairn?label=version&color=5A46F5" alt="Dernière version" /></a>
  <img src="https://img.shields.io/badge/macOS-14%2B-1C1B33?logo=apple&logoColor=white" alt="macOS 14+" />
  <img src="https://img.shields.io/badge/Apple%20Silicon%20%26%20Intel-universelle-2E9BFF" alt="App universelle" />
  <img src="https://img.shields.io/badge/donn%C3%A9es-100%25%20locales-12A594" alt="100 % local" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-2DD4BF" alt="Licence MIT" /></a>
</p>

<p align="center">
  <a href="README.md">🇬🇧 English</a> · 🇫🇷 Français
</p>

---

Cairn est un gestionnaire de liens pour macOS, dans l'esprit de Raindrop.io, mais **entièrement local** : pas de compte, pas de serveur, pas d'abonnement.

Enregistre une page web, un PDF, une image ou une vidéo ; range-les dans des dossiers et des tags ; et garde une **copie lisible** de chaque page dans l'app, pour pouvoir la relire même quand le site a changé ou disparu. Tout reste sur ton Mac.

Cairn est une app [Tauri](https://tauri.app) (cœur en Rust, interface en React), disponible en français et en anglais, avec une apparence claire, sombre ou automatique.

> [!NOTE]
> **Créée avec l'aide de l'IA.** Cairn est un projet personnel que j'ai réalisé avec [Claude](https://claude.ai), l'assistant IA d'Anthropic : mes compétences seules n'auraient pas suffi à la coder entièrement moi-même. J'ai décidé de ce que l'app devait faire, fait les choix de design et testé chaque version ; Claude a écrit une grande partie du code. Autant le dire franchement.

## 📸 Captures d'écran

<p align="center">
  <img src="docs/home_fr.png" width="800" alt="Écran d'accueil de Cairn" />
</p>

| **Tes liens** | **Lecture d'une page archivée** |
|:---:|:---:|
| <img src="docs/links_fr.png" width="400" alt="Liste des liens" /> | <img src="docs/reader_fr.png" width="400" alt="Article archivé avec des surlignages" /> |
| **PDF surligné** | **Réglages** |
| <img src="docs/pdf_fr.png" width="400" alt="PDF avec des surlignages" /> | <img src="docs/settings_fr.png" width="400" alt="Réglages" /> |

## ✨ Fonctionnalités

### 🔗 Tout enregistrer

- **Colle une adresse** (⌘V n'importe où dans la fenêtre, ou ⌘N pour la saisir) : Cairn récupère le titre, l'icône et une image de couverture. Un lien déjà enregistré est signalé au lieu d'être ajouté deux fois ; un lien qui était dans la corbeille en ressort.
- **Fichiers** : un lien vers un PDF, une image, une vidéo ou un fichier audio est téléchargé et conservé dans Cairn. Tu peux aussi **glisser des fichiers depuis le Finder** dans la fenêtre.
- **Vidéos** : avec [yt-dlp](https://github.com/yt-dlp/yt-dlp) installé, un bouton télécharge les vidéos YouTube, Vimeo ou Dailymotion, dans la qualité de ton choix (ffmpeg est nécessaire au-delà de 720p). Les réglages indiquent si les outils sont installés et la commande pour les installer.
- **Capture rapide** : un raccourci global (⇧⌘L par défaut) enregistre l'adresse copiée dans le presse-papiers, depuis n'importe quelle app, et confirme par une notification.
- **Depuis le navigateur** : une extension pour Chrome, Opera, Vivaldi, Brave, Edge et Arc (bouton dans la barre d'outils, ⌥⇧S, clic droit sur un lien), ou un **favori « + Cairn »** qui fonctionne dans tous les navigateurs, Safari compris.
- **Import** depuis Raindrop (HTML ou CSV) ou depuis les favoris d'un navigateur ; **export** en signets HTML ou en CSV.
- **Limites :** l'extension s'installe à la main (« Charger l'extension non empaquetée », mode développeur), elle n'est pas sur le Chrome Web Store. Le favori et l'extension ont besoin de l'app installée (l'adresse `cairn://` ne fonctionne pas avec une version de développement).

### 📚 Archiver une copie lisible

- Cairn garde une **version propre et lisible** de chaque page (texte et images, sans menus ni publicités), cherchable et consultable hors connexion. L'archivage peut être automatique ou seulement à la demande.
- Les pages qui ont besoin de JavaScript sont chargées dans un navigateur caché avant d'être archivées. Une page sans archive peut s'ouvrir **en direct dans Cairn**, avec un bloqueur de publicités intégré.
- **Exporte** un article archivé en Markdown ou en PDF ; supprime une archive sans supprimer le lien.
- **Sites connectés** : connecte-toi une fois à un site dans Cairn (**Gérer les sites**) pour archiver ses pages réservées aux membres. Chaque site a son propre espace de cookies, séparé du reste de l'app ; Cairn ne voit jamais ton mot de passe. Les pages d'un site connecté s'ouvrent aussi en direct avec sa session.
- **Reddit** : les posts sont archivés avec leur texte, leurs images et leurs commentaires (imbriqués selon les réponses), sans publicités ni suggestions.
- **Limites :** un site auquel tu n'es pas connecté est archivé tel qu'il se montre à un visiteur. Pour Reddit, seuls les commentaires déjà affichés dans la page sont gardés (pas ceux derrière « Plus de réponses »). Certains sites (comme Reddit) traduisent leurs pages selon ta langue ; un réglage demande la version d'origine.

### 🖍️ Surlignages et annotations

Sélectionne du texte dans un article archivé ou un PDF pour le **surligner** dans l'une des quatre couleurs et **ajouter une annotation**. Le panneau **Surlignages** liste les passages, avec leur page pour un PDF ; un clic t'y emmène. Les annotations sont cherchables, et les exports reprennent les surlignages (`==texte==` en Markdown).

- **Limites :** un passage de PDF doit tenir sur une seule page, et les PDF scannés (sans texte) ne peuvent pas être surlignés. Les surlignages restent dans Cairn : le fichier PDF n'est pas modifié. Si une page est archivée à nouveau et que son texte a changé, un passage peut ne plus être retrouvé ; il apparaît alors comme « passage introuvable ».

### 🗂️ Ranger

- **Dossiers** et sous-dossiers avec une icône (symbole, emoji ou image, SVG et ICNS compris) ; un dossier n'affiche que ses propres liens, pas ceux de ses sous-dossiers ; **tags** en couleur, une **note** sur chaque lien, et glisser-déposer pour déplacer les liens.
- **Boîte de réception**, **Tous les liens**, **Corbeille** (vidée automatiquement après le délai de ton choix, réglé depuis la Corbeille elle-même, avec un bouton « Vider la corbeille »), et un écran d'**Accueil** avec ce qui reste à lire, les liens récents et des statistiques.
- Quatre affichages (liste, cartes, mosaïque, titres), des options d'affichage, le tri, la **sélection multiple** (⌘A, ⌘-clic, ⇧-clic) avec une barre pour déplacer, taguer, archiver ou supprimer plusieurs liens d'un coup.

### 🔍 Recherche et filtres

- **Recherche plein texte** dans les titres, les adresses, les tags, les notes, les annotations, les pages archivées et **le texte des PDF**, sans tenir compte des accents.
- **Filtres** par date, type de contenu, origine (web ou fichier local), lu ou non, archivé ou non, et **liens morts**.

### 🩺 Liens morts et doublons

- Cairn vérifie tes liens (à la demande, et une fois par semaine en arrière-plan) et signale les **liens morts** avec la raison : page introuvable, site disparu, connexion refusée ou pas de réponse. Un lien n'est déclaré mort qu'après deux échecs, à plusieurs jours d'intervalle ; un « accès refusé » ou une erreur du serveur ne compte pas.
- **Doublons** : les liens qui pointent vers la même page (version mobile ou AMP, même page après une redirection, même titre sur le même site) sont regroupés. Garde celui que tu préfères : les autres vont à la corbeille, et leurs tags sont repris.

### 🎨 Apparence et réglages

Apparence automatique, claire ou sombre, interface en **français ou en anglais** (ou la langue du système), police de l'interface, largeur de lecture. Les réglages couvrent aussi l'archivage, la taille maximale des fichiers, les outils vidéo, le bloqueur de publicités, la capture rapide, le bouton et l'extension pour le navigateur, l'import et l'export, la sauvegarde iCloud (avec **restauration**), les mises à jour et une zone de danger pour réinitialiser les données.

## 🧩 Compatibilité

**macOS 14 (Sonoma) ou plus récent**, sur les Mac Apple Silicon et Intel. Extension de navigateur : navigateurs Chromium (Chrome, Opera, Vivaldi, Brave, Edge, Arc).

## 🔐 Autorisations nécessaires

Toutes facultatives : les **notifications**, pour la capture rapide ; **iCloud Drive**, si tu actives les sauvegardes (macOS demande une fois) ; et, la première fois que tu utilises le favori « + Cairn », ton navigateur demande s'il peut ouvrir Cairn.

## 🔒 Confidentialité

Cairn ne collecte rien et n'envoie rien te concernant. Pas de compte, pas de statistiques d'usage, pas de pistage. Les seules requêtes réseau vont aux pages que tu enregistres (pour récupérer leur titre, leur image et leur version lisible, et pour vérifier qu'elles existent toujours), aux sites auxquels tu te connectes dans Cairn, et à GitHub pour vérifier s'il existe une nouvelle version. L'extension de navigateur communique avec Cairn par un petit serveur qui n'accepte que les connexions venant de ton propre Mac. Tout est stocké sur ton Mac :

- liens, dossiers, tags, notes, archives et réglages : `~/Library/Application Support/io.github.aervorn.cairn/cairn.db` ;
- fichiers enregistrés (PDF, images, vidéos) et leurs miniatures : `~/Library/Application Support/io.github.aervorn.cairn/files` ;
- fichiers mis de côté quand tu restaures une sauvegarde plus ancienne qu'eux : `~/Library/Application Support/io.github.aervorn.cairn/files-aside` ;
- sauvegardes (si activées) : `iCloud Drive/Cairn/Sauvegardes`, dans ton propre iCloud ;
- cookies des sites connectés : gardés par macOS (WebKit) sur ton Mac, dans un espace séparé pour chaque site, effacés quand tu te déconnectes ou supprimes le site.

## 📥 Installation

1. Télécharge `Cairn-x.y.z.dmg` depuis la [dernière version](https://github.com/Aervorn/MacOS_Cairn/releases/latest).
2. Ouvre-le et fais glisser **Cairn** sur le dossier **Applications**.
3. Lance Cairn depuis ton dossier Applications.

> [!WARNING]
> **Cairn n'est pas notarisée par Apple.** Elle est signée avec le certificat de l'auteur, pas avec un compte Apple Developer payant : macOS la bloque donc à la première ouverture. C'est normal, il suffit de l'autoriser une fois :
>
> 1. Ouvre Cairn : macOS indique qu'il ne peut pas la vérifier. Clique sur **Terminé**.
> 2. Ouvre **Réglages Système › Confidentialité et sécurité** et descends jusqu'à la section **Sécurité**.
> 3. À côté du message concernant Cairn, clique sur **Ouvrir quand même**, puis confirme avec ton mot de passe.
>
> Si tu préfères le Terminal : `xattr -dr com.apple.quarantine /Applications/Cairn.app`
>
> Tu peux vérifier que le téléchargement est authentique en comparant son empreinte SHA-256 (`shasum -a 256 Cairn-x.y.z.dmg`) avec celle donnée dans les notes de version.

### Extension de navigateur

1. Dans Cairn, ouvre **Réglages › Extension de navigateur** et clique sur **Afficher le dossier**.
2. Ouvre la page des extensions de ton navigateur (`chrome://extensions`, `opera://extensions` ou `vivaldi:extensions`) et active le **Mode développeur**.
3. Clique sur **Charger l'extension non empaquetée** et choisis le dossier `extension`.

## 🔄 Mises à jour

Cairn cherche une nouvelle version à chaque lancement, puis toutes les 24 heures. Quand il y en a une, la ligne **Mises à jour** en bas de la barre latérale l'indique ; aucune fenêtre ne s'ouvre toute seule. Clique dessus pour lire les nouveautés, puis sur **Installer et relancer** : la progression s'affiche au même endroit, et Cairn redémarre à la fin. Ta saisie en cours est enregistrée avant ; si un archivage ou un téléchargement de vidéo est en cours, Cairn attend : clique sur **Relancer Cairn** quand il est terminé.

- **Chercher tout de suite** : menu **Cairn › Rechercher les mises à jour…**, ou **Réglages › Mises à jour › Rechercher maintenant**.
- **Couper la recherche automatique** : décoche **Rechercher automatiquement les mises à jour** dans **Réglages › Mises à jour**.

Rien ne s'installe sans ton accord. Les mises à jour sont signées, et Cairn refuse tout fichier qui n'a pas été signé par l'auteur.

## 📝 Historique des versions

### 0.2.1
- **Mises à jour** : progression visible dans la barre latérale, messages clairs en cas d'échec, nouvelle recherche toutes les 24 heures, et réglage pour couper la recherche automatique. Avant de redémarrer, Cairn enregistre ta saisie en cours et attend la fin d'un archivage ou d'un téléchargement de vidéo.
- **Restauration d'une sauvegarde** : les PDF, images et vidéos enregistrés depuis cette sauvegarde ne sont plus supprimés. Ils sont mis de côté et reviennent si tu restaures l'état d'avant.
- **Archiver à nouveau un fichier** : l'ancienne copie est conservée si le téléchargement échoue ; la progression et la cause d'un échec s'affichent.
- **Adresses** : deux pages d'un même site qui ne diffèrent qu'après `#/` ou `#!` sont enregistrées séparément ; les adresses sans point, comme `http://nas:5000`, sont acceptées.
- **macOS 14.0 à 14.4** : les couleurs s'affichent correctement.
- Corrections : la fenêtre ne se fige plus pendant une sauvegarde ; Cairn revient au premier plan après un redémarrage ; les notifications suivent la langue principale du Mac ; protection renforcée contre le contenu des pages archivées.

### 0.2.0
- **Sites connectés** : connecte-toi une fois à un site (Reddit…) pour archiver ses pages réservées aux membres ; déconnexion ou suppression depuis le nouvel écran **Gérer les sites**.
- **Archives Reddit** : le post, ses images et ses commentaires, sans publicités, avatars ni suggestions.
- **Restauration d'une sauvegarde iCloud** depuis les Réglages (l'état actuel est d'abord sauvegardé, puis Cairn redémarre).
- **Langue** : français, anglais ou système, dans Réglages › Général ; les notifications suivent la langue choisie.
- **Dossiers** : un dossier ne liste que ses propres liens ; images SVG et ICNS comme icônes de dossier ; actions en couleur au survol.
- **Corbeille** : vidage automatique et « Vider la corbeille » dans une carte en haut de la Corbeille.
- Tags sur plusieurs colonnes ; Import / Export regroupés dans les Réglages ; menu du clic droit simplifié.
- Corrections : la page en direct ne passe plus devant les fenêtres de dialogue ; créer un dossier garde l'article ouvert ; sélectionner le titre en cours de renommage n'ouvre plus le lien ; une fenêtre d'archivage cachée n'apparaît plus à l'écran ; bouton « Archiver » sur les liens sans archive ; ⌘V sans adresse affiche un message.

### 0.1.0
- Première version : enregistrement de liens, de fichiers et de vidéos ; archives lisibles ; dossiers, tags et notes ; recherche plein texte et filtres ; surlignages et annotations dans les articles et les PDF ; liens morts et doublons ; capture rapide, extension et favori pour le navigateur ; import et export ; sauvegarde iCloud.

## 📄 Licence

Cairn est distribuée sous [licence MIT](LICENSE).

Les composants tiers gardent leur propre licence, notamment [pdf.js](https://github.com/mozilla/pdf.js) (Apache 2.0) pour la visionneuse PDF et [Lucide](https://lucide.dev) (ISC) pour les icônes.
