<p align="center">
  <img src="Design/Cairn-icon.svg" width="128" alt="Cairn icon" />
</p>

<h1 align="center">Cairn</h1>

<p align="center">
  <a href="https://github.com/Aervorn/MacOS_Cairn/releases/latest"><img src="https://img.shields.io/github/v/release/Aervorn/MacOS_Cairn?label=version&color=5A46F5" alt="Latest version" /></a>
  <img src="https://img.shields.io/badge/macOS-14%2B-1C1B33?logo=apple&logoColor=white" alt="macOS 14+" />
  <img src="https://img.shields.io/badge/Apple%20Silicon%20%26%20Intel-universal-2E9BFF" alt="Universal app" />
  <img src="https://img.shields.io/badge/data-100%25%20local-12A594" alt="100% local" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2DD4BF" alt="MIT License" /></a>
</p>

<p align="center">
  🇬🇧 English · <a href="README.fr.md">🇫🇷 Français</a>
</p>

---

Cairn is a link manager for macOS, in the spirit of Raindrop.io, but **entirely local**: no account, no server, no subscription.

Save a web page, a PDF, an image or a video; sort them into folders and tags; and keep a **readable copy** of each page inside the app, so you can still read it once the site has changed or disappeared. Everything stays on your Mac.

Cairn is a [Tauri](https://tauri.app) app (Rust core, React interface), available in English and French, with a light, dark or automatic appearance.

> [!NOTE]
> **Built with the help of AI.** Cairn is a personal project I built with [Claude](https://claude.ai), Anthropic's AI assistant: my skills alone wouldn't have been enough to code it entirely by myself. I decided what the app should do, made the design choices and tested every version; Claude wrote a large part of the code. Just being upfront about it.

## 📸 Screenshots

<p align="center">
  <img src="docs/home_en.png" width="800" alt="Cairn home screen" />
</p>

| **Your links** | **Reading an archived page** |
|:---:|:---:|
| <img src="docs/links_en.png" width="400" alt="List of links" /> | <img src="docs/reader_en.png" width="400" alt="Archived article with highlights" /> |
| **PDF with highlights** | **Settings** |
| <img src="docs/pdf_en.png" width="400" alt="PDF with highlights" /> | <img src="docs/settings_en.png" width="400" alt="Settings" /> |

## ✨ Features

### 🔗 Save anything

- **Paste an address** (⌘V anywhere in the window, or ⌘N to type it): Cairn fetches the title, the icon and a cover image. A link that's already saved is pointed out instead of being added twice; a link that was in the trash comes back.
- **Files**: a link to a PDF, an image, a video or an audio file is downloaded and kept in Cairn. You can also **drag files from the Finder** into the window.
- **Videos**: with [yt-dlp](https://github.com/yt-dlp/yt-dlp) installed, a button downloads YouTube, Vimeo or Dailymotion videos, in the quality of your choice (ffmpeg is needed above 720p). Settings show whether the tools are installed and the command to install them.
- **Quick capture**: a global shortcut (⇧⌘L by default) saves the address copied in the clipboard, from any app, and confirms with a notification.
- **From the browser**: an extension for Chrome, Opera, Vivaldi, Brave, Edge and Arc (toolbar button, ⌥⇧S, right-click on a link), or a **“+ Cairn” bookmark** that works in every browser, Safari included.
- **Import** from Raindrop (HTML or CSV) or from a browser's bookmarks; **export** as HTML bookmarks or CSV.
- **Limitations:** the extension is installed by hand (“Load unpacked”, developer mode), it isn't on the Chrome Web Store. The bookmark and the extension need the installed app (the `cairn://` address doesn't work in development builds).

### 📚 Archive a readable copy

- Cairn keeps a **clean, readable version** of each page (text and images, without menus or ads), searchable and readable offline. Archiving can run automatically or only when you ask.
- Pages that need JavaScript are loaded in a hidden browser before being archived. A page with no archive can be opened **live inside Cairn**, with a built-in ad blocker.
- **Export** an archived article as Markdown or PDF; delete an archive without deleting the link.
- **Signed-in sites**: sign in once to a site inside Cairn (**Manage sites**) to archive its members-only pages. Each site gets its own cookie space, separate from the rest of the app; Cairn never sees your password. Pages of a signed-in site also open live with its session.
- **Reddit**: posts are archived with their text, images and comments (nested by reply level), without ads or suggestions.
- **Limitations:** a site you're not signed in to is archived as it shows itself to a visitor. For Reddit, only the comments already shown on the page are kept (not those behind “More replies”). Some sites (such as Reddit) translate their pages according to your language; a setting asks for the original version.

### 🖍️ Highlights and annotations

Select text in an archived article or a PDF to **highlight** it in one of four colors and **add an annotation**. The **Highlights** panel lists the passages, with their page for a PDF; a click takes you there. Annotations are searchable, and exports include the highlights (`==text==` in Markdown).

- **Limitations:** a PDF passage must fit on one page, and scanned PDFs (no text) can't be highlighted. Highlights stay in Cairn: the PDF file itself isn't changed. If a page is archived again and its text has changed, a passage may not be found anymore; it then shows as “passage not found”.

### 🗂️ Organize

- **Folders** and subfolders with an icon (symbol, emoji or image, SVG and ICNS included); a folder only shows its own links, not those of its subfolders; **tags** with colors, a **note** on each link, and drag and drop to move links.
- **Inbox**, **All links**, **Trash** (emptied automatically after a delay you choose, set from the Trash itself, with an “Empty Trash” button), and a **Home** screen with what's left to read, recent links and statistics.
- Four layouts (list, cards, mosaic, titles), display options, sorting, **multiple selection** (⌘A, ⌘-click, ⇧-click) with a bar to move, tag, archive or delete several links at once.

### 🔍 Search and filters

- **Full-text search** in titles, addresses, tags, notes, annotations, archived pages and **the text of PDFs**, accents ignored.
- **Filters** by date, content type, origin (web or local file), read or not, archived or not, and **dead links**.

### 🩺 Dead links and duplicates

- Cairn checks your links (on demand, and once a week in the background) and flags **dead links** with the reason: page not found, site gone, connection refused or no response. A link is only declared dead after failing twice, several days apart; an “access denied” or a server error doesn't count.
- **Duplicates**: links pointing to the same page (mobile or AMP version, same page after a redirect, same title on the same site) are grouped. Keep the one you prefer: the others go to the trash, and their tags carry over.

### 🎨 Appearance and settings

Automatic, light or dark appearance, interface in **French or English** (or the system language), interface font, reading width. Settings also cover archiving, file size limit, video tools, ad blocker, quick capture, browser button and extension, import and export, iCloud backup (with **restore**), updates and a danger zone to reset data.

## 🧩 Compatibility

**macOS 14 (Sonoma) or later**, on Apple Silicon and Intel Macs. Browser extension: Chromium browsers (Chrome, Opera, Vivaldi, Brave, Edge, Arc).

## 🔐 Required permissions

All optional: **notifications**, for quick capture; **iCloud Drive**, if you turn on backups (macOS asks once); and, the first time you use the “+ Cairn” bookmark, your browser asks whether it may open Cairn.

## 🔒 Privacy

Cairn collects nothing and sends nothing about you. There is no account, no analytics and no tracking. The only network requests go to the pages you save (to fetch their title, image and readable version, and to check that they still exist), to the sites you sign in to inside Cairn, and to GitHub to check for a new version. The browser extension talks to Cairn through a small server that only accepts connections from your own Mac. Everything is stored on your Mac:

- links, folders, tags, notes, archives and settings: `~/Library/Application Support/io.github.aervorn.cairn/cairn.db`;
- saved files (PDFs, images, videos) and their thumbnails: `~/Library/Application Support/io.github.aervorn.cairn/files`;
- files set aside when you restore a backup older than they are: `~/Library/Application Support/io.github.aervorn.cairn/files-aside`;
- backups (if turned on): `iCloud Drive/Cairn/Sauvegardes`, in your own iCloud;
- cookies of signed-in sites: kept by macOS (WebKit) on your Mac, in a separate space for each site, erased when you sign out or remove the site.

## 📥 Installation

1. Download `Cairn-x.y.z.dmg` from the [latest release](https://github.com/Aervorn/MacOS_Cairn/releases/latest).
2. Open it and drag **Cairn** onto the **Applications** folder.
3. Launch Cairn from your Applications folder.

> [!WARNING]
> **Cairn isn't notarized by Apple.** It's signed with the author's own certificate, not with a paid Apple Developer account, so macOS blocks it the first time it's opened. This is expected; you only need to allow it once:
>
> 1. Open Cairn: macOS says it can't verify it. Click **Done**.
> 2. Open **System Settings › Privacy & Security** and scroll down to the **Security** section.
> 3. Next to the message about Cairn, click **Open Anyway**, then confirm with your password.
>
> If you prefer the Terminal: `xattr -dr com.apple.quarantine /Applications/Cairn.app`
>
> You can check that the download is genuine by comparing its SHA-256 checksum (`shasum -a 256 Cairn-x.y.z.dmg`) with the one given in the release notes.

### Browser extension

1. In Cairn, open **Settings › Browser extension** and click **Show folder**.
2. Open your browser's extensions page (`chrome://extensions`, `opera://extensions` or `vivaldi:extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.

## 🔄 Updating

Cairn checks for a new version each time it opens, then every 24 hours. When there is one, the **Updates** row at the bottom of the sidebar says so; no window opens on its own. Click it to read what's new, then **Install and restart**: progress shows in the same place, and Cairn restarts when it's done. Anything you're typing is saved first; if an archive or a video download is in progress, Cairn waits: click **Restart Cairn** once it's done.

- **Check right away**: **Cairn › Check for Updates…** in the menu bar, or **Settings › Updates › Check now**.
- **Turn off automatic checks**: uncheck **Check for updates automatically** in **Settings › Updates**.

Nothing is installed without your consent. Updates are signed, and Cairn refuses any file that wasn't signed by the author.

## 📝 Changelog

### 0.2.1
- **Updates**: progress shown in the sidebar, clear messages when something fails, a new check every 24 hours, and a setting to turn off automatic checks. Before restarting, Cairn saves what you're typing and waits for an archive or a video download to finish.
- **Restoring a backup**: PDFs, images and videos saved since that backup are no longer deleted. They are set aside and come back if you restore the previous state.
- **Archiving a file again**: the previous copy is kept if the download fails; progress and the reason for a failure are shown.
- **Addresses**: two pages of the same site that only differ after `#/` or `#!` are saved separately; addresses without a dot, like `http://nas:5000`, are accepted.
- **macOS 14.0 to 14.4**: colors display correctly.
- Fixes: the window no longer freezes during a backup; Cairn comes back to the front after restarting; notifications follow the Mac's main language; stronger protection against the content of archived pages.

### 0.2.0
- **Signed-in sites**: sign in once to a site (Reddit…) to archive its members-only pages; sign out or remove a site from the new **Manage sites** screen.
- **Reddit archives**: the post, its images and its comments, without ads, avatars or suggestions.
- **Restore an iCloud backup** from Settings (the current state is backed up first, then Cairn restarts).
- **Language**: French, English or system, in Settings › General; notifications follow the chosen language.
- **Folders**: a folder only lists its own links; SVG and ICNS images as folder icons; colored actions on hover.
- **Trash**: automatic emptying and “Empty Trash” in a card at the top of the Trash.
- Tags in several columns; Import / Export grouped in Settings; simplified right-click menu.
- Fixes: the live page no longer covers dialogs; creating a folder keeps the open article; selecting a title being renamed no longer opens the link; a hidden archiving window no longer appears on screen; “Archive” button on links without an archive; ⌘V without an address shows a message.

### 0.1.0
- First version: save links, files and videos; readable archives; folders, tags and notes; full-text search and filters; highlights and annotations in articles and PDFs; dead links and duplicates; quick capture, browser extension and bookmark; import and export; iCloud backup.

## 📄 License

Cairn is released under the [MIT License](LICENSE).

Third-party components keep their own licenses, notably [pdf.js](https://github.com/mozilla/pdf.js) (Apache 2.0) for the PDF viewer and [Lucide](https://lucide.dev) (ISC) for the icons.
