import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ask } from "@tauri-apps/plugin-dialog";
import { ArchiveX, ChevronLeft, Copy, Highlighter, ChevronRight, ExternalLink, Film, Hash, Home, KeyRound, Tags as TagsIcon, Inbox, Library, RefreshCw, Search, Settings as SettingsIcon, Trash2, X } from "lucide-react";
import { errorText, Keys, showToast, Toaster } from "aervorn-ui";
import { checkForUpdates, updatesEnabled, useUpdater } from "./updater";
import { SettingsScreen } from "./SettingsScreen";
import { UpdateDialog } from "./UpdateDialog";
import { LinksScreen } from "./LinksScreen";
import { DuplicatesScreen } from "./DuplicatesScreen";
import { AboutDialog } from "./AboutDialog";
import { ReaderScreen } from "./ReaderScreen";
import { HomeScreen } from "./HomeScreen";
import { FoldersNav, FolderGlyph } from "./FoldersNav";
import { SitesScreen } from "./SitesScreen";
import { TrashCard } from "./TrashCard";
import { ModeSwitch } from "./ModeSwitch";
import { FilterMenu } from "./FilterMenu";
import { activeCount, applyFilters, NO_FILTERS, type Filters } from "./filters";
import { DisplayMenu, parseDisplay, DEFAULT_DISPLAY, type DisplayOptions } from "./DisplayMenu";
import { ExportMenu } from "./ExportMenu";
import { ThemeToggle } from "./ThemeToggle";
import { SortSwitch, type SortDir, type SortKey } from "./SortSwitch";
import { TagsScreen } from "./TagsScreen";
import { archiveLink, deleteArchives, downloadVideo, emptyTrash, getSetting, importFiles, isVideoSite, openLink, openUrl, setRead, setSetting, useFolders, useDuplicates, useLinks, useTags, useVideoTool, type Link, type ViewMode } from "./links";

type Screen = "home" | "inbox" | "library" | "trash" | "settings" | "tagmanager" | "sitemanager" | "duplicates" | `folder:${number}` | `tag:${number}`;

export default function App() {
  const { t, i18n } = useTranslation();
  // Le menu de macOS et les notifications suivent la langue de l'interface
  useEffect(() => {
    void invoke("set_menu_language", { language: i18n.language }).catch(() => undefined);
  }, [i18n.language]);
  const [screen, setScreen] = useState<Screen>("home");
  const [version, setVersion] = useState("");
  const [aboutOpen, setAboutOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [reading, setReading] = useState<Link | null>(null);
  // ⌘A (menu Édition) : la liste de liens le prend pour sélectionner ses liens, sinon c'est la sélection de texte habituelle
  useEffect(() => {
    const un = listen("select-all", () => {
      const taken = !window.dispatchEvent(new CustomEvent("select-all-links", { cancelable: true }));
      if (!taken) document.execCommand("selectAll");
    });
    return () => {
      void un.then((f) => f());
    };
  }, []);
  const updater = useUpdater();
  const [mode, setMode] = useState<ViewMode>("cards");
  useEffect(() => {
    void getSetting("view_mode").then((v) => {
      if (v === "list" || v === "cards" || v === "mosaic" || v === "titles") setMode(v);
    });
  }, []);
  const changeMode = (next: ViewMode) => {
    setMode(next);
    void setSetting("view_mode", next);
  };
  const [display, setDisplay] = useState<DisplayOptions>(DEFAULT_DISPLAY);
  useEffect(() => {
    void getSetting("display_options").then((v) => setDisplay(parseDisplay(v)));
  }, []);
  const changeDisplay = (next: DisplayOptions) => {
    setDisplay(next);
    void setSetting("display_options", JSON.stringify(next));
  };
  const [sortKey, setSortKey] = useState<SortKey>("added");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  useEffect(() => {
    void getSetting("sort_key").then((v) => {
      if (v === "added" || v === "title" || v === "domain") setSortKey(v);
    });
    void getSetting("sort_dir").then((v) => {
      if (v === "asc" || v === "desc") setSortDir(v);
    });
  }, []);
  const changeSortKey = (next: SortKey) => {
    setSortKey(next);
    void setSetting("sort_key", next);
  };
  const changeSortDir = (next: SortDir) => {
    setSortDir(next);
    void setSetting("sort_dir", next);
  };
  const [emptyAsk, setEmptyAsk] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(true);
  useEffect(() => {
    void getSetting("tags_collapsed").then((v) => setTagsOpen(v !== "1"));
  }, []);
  const toggleTags = () => {
    setTagsOpen((open) => {
      void setSetting("tags_collapsed", open ? "1" : "0");
      return !open;
    });
  };
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  // Recherche dans toute la bibliothèque, quelle que soit la vue ouverte
  const [everywhere, setEverywhere] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  // La recherche part un instant après la dernière frappe
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 150);
    return () => clearTimeout(timer);
  }, [query]);
  // Écrans qui ne sont pas une liste de liens
  const special = screen === "settings" || screen === "tagmanager" || screen === "sitemanager" || screen === "duplicates";
  const { links: rawLinks, counts, reload: reloadLinks } = useLinks(special ? "inbox" : search.trim() && everywhere ? "library" : screen === "home" ? "library" : screen, search);
  // Pendant une recherche, l'ordre de pertinence prévaut ; sinon, tri choisi par l'utilisateur
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const video = useVideoTool();
  const links = useMemo(() => {
    let list = rawLinks;
    if (!search.trim()) {
      const sign = sortDir === "asc" ? 1 : -1;
      const text = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
      list = [...rawLinks].sort((a, b) => {
        const c = sortKey === "added" ? a.addedAt - b.addedAt : sortKey === "title" ? text(a.title, b.title) : text(a.domain, b.domain);
        return c === 0 ? b.id - a.id : c * sign;
      });
    }
    return applyFilters(list, filters);
  }, [rawLinks, sortKey, sortDir, search, filters]);
  // Accueil sans recherche : écran d'accueil ; avec une recherche, résultats dans toute la bibliothèque
  const isHome = screen === "home" && !search.trim();
  const { folders, loaded, reloadFolders } = useFolders();
  const { tags, loaded: tagsLoaded, reloadTags } = useTags();
  const reload = async () => {
    await Promise.all([reloadLinks(), reloadFolders(), reloadTags()]);
  };
  const folderId = screen.startsWith("folder:") ? Number(screen.slice(7)) : null;
  const tagId = screen.startsWith("tag:") ? Number(screen.slice(4)) : null;
  const tag = tagId === null ? null : (tags.find((x) => x.id === tagId) ?? null);
  const folder = folderId === null ? null : (folders.find((f) => f.id === folderId) ?? null);
  // Version à jour du lien ouvert (la copie prise à l'ouverture ne suit pas l'archivage)
  const current = reading ? (links.find((l) => l.id === reading.id) ?? reading) : null;

  // Le dossier ouvert n'existe plus (supprimé) : retour à la boîte de réception
  useEffect(() => {
    if (loaded && folderId !== null && !folder) setScreen("inbox");
    if (tagsLoaded && tagId !== null && !tag) setScreen("inbox");
  }, [loaded, folderId, folder, tagsLoaded, tagId, tag]);

  useEffect(() => {
    void getVersion().then(setVersion);
    // Menu de macOS : À propos, Réglages (⌘ ,), Rechercher les mises à jour
    const un = listen<string>("menu", ({ payload }) => {
      if (payload === "about") setAboutOpen(true);
      else if (payload === "check-updates") void checkForUpdates();
      else if (payload === "settings") {
        setReading(null);
        setScreen((s) => (s === "settings" ? "home" : "settings"));
      }
    });
    // Au lancement : seule la ligne de la barre latérale change, aucune fenêtre
    const timer = setTimeout(() => void checkForUpdates(true), 4000);
    return () => {
      clearTimeout(timer);
      void un.then((f) => f());
    };
  }, []);

  // ⌘, ouvre les réglages
  useEffect(() => {
    // ⌘ , passe par le menu de l'app (événement « menu »)
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === "f") {
        e.preventDefault();
        setReading(null);
        setScreen((s) => (s === "settings" || s === "tagmanager" || s === "sitemanager" ? "home" : s));
        setTimeout(() => searchInput.current?.focus(), 0);
      }
      if (e.key === "Escape") setReading(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Largeur de la barre latérale : glisser le bord pour la changer, double-clic pour revenir à la largeur d'origine
  const applyWidth = (w: number) => document.documentElement.style.setProperty("--sidebar-width", `${w}px`);
  useEffect(() => {
    void getSetting("sidebar_width").then((v) => {
      const n = Number(v);
      if (n >= 200 && n <= 420) applyWidth(n);
    });
  }, []);
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    document.body.classList.add("resizing");
    const clamp = (x: number) => Math.round(Math.min(420, Math.max(200, x)));
    const move = (ev: MouseEvent) => applyWidth(clamp(ev.clientX));
    const up = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("resizing");
      void setSetting("sidebar_width", String(clamp(ev.clientX)));
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // Ouverture d'un lien depuis l'accueil : même règle que dans les listes (lien non archivé : réglage « Dans Cairn / navigateur »)
  const openFromHome = async (link: Link) => {
    if (!link.read) void setRead([link.id], true).then(reloadLinks);
    if (!link.archived && (await getSetting("unarchived_click")) === "browser") {
      void openUrl(link.url);
      return;
    }
    setReading(link);
  };

  // Fichiers déposés depuis le Finder : une copie est ajoutée dans Cairn (dans le dossier ouvert, sinon dans la boîte de réception)
  const [dropping, setDropping] = useState(false);
  const dropFolder = useRef<number | null>(null);
  dropFolder.current = folderId;
  const reloadAll = useRef(reload);
  reloadAll.current = reload;
  useEffect(() => {
    let off = false;
    let un: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent((e) => {
        const p = e.payload;
        if (p.type === "enter") setDropping(p.paths.length > 0);
        else if (p.type === "leave") setDropping(false);
        else if (p.type === "drop") {
          setDropping(false);
          if (p.paths.length === 0) return;
          void importFiles(p.paths, dropFolder.current)
            .then((r) => {
              const parts = [
                r.added > 0 && t("drop.added", { count: r.added }),
                r.duplicates > 0 && t("drop.duplicates", { count: r.duplicates }),
                r.tooLarge > 0 && t("drop.tooLarge", { count: r.tooLarge }),
                r.unsupported > 0 && t("drop.unsupported", { count: r.unsupported }),
                r.failed > 0 && t("drop.failed", { count: r.failed }),
              ].filter(Boolean);
              showToast(parts.join(" · "));
              return reloadAll.current();
            })
            .catch((err) => showToast(errorText(err)));
        }
      })
      .then((f) => (off ? f() : (un = f)));
    return () => {
      off = true;
      un?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = (next: Screen) => {
    setReading(null);
    setQuery("");
    setEverywhere(false);
    setScreen(next);
  };

  // « Voir les liens morts » (réglages) : tous les liens, filtrés
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const show = () => {
      setFilters({ ...NO_FILTERS, health: "dead" });
      goRef.current("library");
    };
    window.addEventListener("show-dead-links", show);
    return () => window.removeEventListener("show-dead-links", show);
  }, []);
  const duplicates = useDuplicates();

  const available = updater.status === "available";
  const updateLabel = available
    ? t("update.row", { version: updater.version })
    : !updatesEnabled
      ? t("nav.version")
      : updater.status === "upToDate"
        ? t("update.upToDate", { name: t("app.name") })
        : t("update.rest");

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="titlebar-space" data-tauri-drag-region />
        <nav className="sidebar-list">
          <h2 className="label">{t("nav.links")}</h2>
          <button className={`nav${screen === "home" ? " selected" : ""}`} onClick={() => go("home")}>
            <Home size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.home")}</span>
          </button>
          <button className={`nav${screen === "inbox" ? " selected" : ""}`} onClick={() => go("inbox")}>
            <Inbox size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.inbox")}</span>
            {counts.inbox > 0 && <span className="count">{counts.inbox}</span>}
          </button>
          <button className={`nav${screen === "library" ? " selected" : ""}`} onClick={() => go("library")}>
            <Library size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.library")}</span>
            {counts.all > 0 && <span className="count">{counts.all}</span>}
          </button>
          <button className={`nav${screen === "trash" ? " selected" : ""}`} onClick={() => go("trash")}>
            <Trash2 size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.trash")}</span>
            {counts.trash > 0 && <span className="count">{counts.trash}</span>}
          </button>
          {(duplicates.length > 0 || screen === "duplicates") && (
            <button className={`nav${screen === "duplicates" ? " selected" : ""}`} onClick={() => go("duplicates")}>
              <Copy size={15} strokeWidth={1.75} />
              <span className="nav-label">{t("duplicates.title")}</span>
              {duplicates.length > 0 && <span className="count">{duplicates.length}</span>}
            </button>
          )}
          <FoldersNav
            folders={folders}
            selectedId={folderId}
            onSelect={(id) => go(`folder:${id}`)}
            onCreated={(id) => {
              // Pendant la lecture d'un lien, on reste sur le lien ; sinon on ouvre le nouveau dossier
              if (!reading) go(`folder:${id}`);
            }}
            onChanged={reload}
            onDeleted={(id) => {
              if (id === folderId) go("inbox");
            }}
          />
          {tags.length > 0 && (
            <>
              <div className="label-row">
                <h2 className="label">{t("nav.tags")}</h2>
                <button className={`nav-chevron${tagsOpen ? " open" : ""}`} onClick={toggleTags} aria-expanded={tagsOpen} title={tagsOpen ? t("nav.collapse") : t("nav.expand")}>
                  <ChevronRight size={12} strokeWidth={2} />
                </button>
              </div>
              {tagsOpen && tags.map((x) => (
                <button key={x.id} className={`nav${tagId === x.id ? " selected" : ""}`} onClick={() => go(`tag:${x.id}`)}>
                  <Hash className={x.color === null ? undefined : `pal-fg-${x.color}`} size={15} strokeWidth={1.75} />
                  <span className="nav-label">{x.name}</span>
                  <span className="count">{x.count}</span>
                </button>
              ))}
            </>
          )}
        </nav>
        <div className="sidebar-footer">
          <button className={`nav footer${screen === "sitemanager" ? " selected" : ""}`} onClick={() => go("sitemanager")}>
            <KeyRound size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.siteManager")}</span>
          </button>
          <button className={`nav footer${screen === "tagmanager" ? " selected" : ""}`} onClick={() => go("tagmanager")}>
            <TagsIcon size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.tagManager")}</span>
          </button>
          <button className={`nav footer${screen === "settings" ? " selected" : ""}`} onClick={() => go("settings")}>
            <SettingsIcon size={15} strokeWidth={1.75} />
            <span className="nav-label">{t("nav.settings")}</span>
            <Keys combo="⌘," />
          </button>
          <button
            className={`nav footer${available ? " update" : ""}`}
            disabled={!updatesEnabled}
            onClick={() => (available ? setDialog(true) : void checkForUpdates())}
          >
            {available ? <i className="update-dot" /> : <RefreshCw size={15} strokeWidth={1.75} />}
            <span className="nav-label">{updateLabel}</span>
            {!available && version && <span className="count">{version}</span>}
          </button>
          {/* La carte du bas est cliquable : elle montre les données de l'app dans le Finder */}
          <button className="app-card" title={t("nav.reveal")} onClick={() => void invoke("reveal_data_folder")}>
            <span className="monogram">{t("app.name").slice(0, 2)}</span>
            <span>
              <strong>{t("app.name")}</strong>
              <div className="muted">{t("app.links", { count: counts.all })}</div>
            </span>
          </button>
        </div>
        <div className="sidebar-resizer" onMouseDown={startResize} onDoubleClick={() => { applyWidth(250); void setSetting("sidebar_width", "250"); }} />
      </aside>
      <main className="main">
        <header className="header" data-tauri-drag-region>
          {current && screen !== "settings" && screen !== "tagmanager" && screen !== "sitemanager" ? (
            <>
              <button className="icon-button" title={t("reader.back")} onClick={() => setReading(null)}>
                <ChevronLeft size={16} strokeWidth={1.75} />
              </button>
              <h1 className="header-title" data-tauri-drag-region>{current.title}</h1>
              {video.ytdlp && isVideoSite(current.url) && !current.fileKind && (
                <button className="button" disabled={current.archiving} onClick={() => void downloadVideo(current.id).catch((e) => showToast(errorText(e)))}>
                  <Film size={14} strokeWidth={1.75} />
                  {t("video.download")}
                </button>
              )}
              <button className="button" onClick={() => void archiveLink(current.id)}>
                <RefreshCw size={14} strokeWidth={1.75} />
                {t(current.archived ? "reader.rearchive" : "links.archiveNow")}
              </button>
              {current.archived && (
                <button
                  className="button"
                  disabled={current.archiving}
                  onClick={() =>
                    void ask(t("archive.confirmText", { count: 1 }), { title: t("archive.confirmTitle"), kind: "warning" })
                      .then((ok) => (ok ? deleteArchives([current.id]) : undefined))
                      .catch((e) => showToast(errorText(e)))
                  }
                >
                  <ArchiveX size={14} strokeWidth={1.75} />
                  {t("archive.delete")}
                </button>
              )}
              {((current.archived && !current.fileKind) || current.fileKind === "pdf") && (
                <button className="button" title={t("highlights.title")} onClick={() => window.dispatchEvent(new Event("toggle-highlights"))}>
                  <Highlighter size={14} strokeWidth={1.75} />
                  {t("highlights.title")}
                  {current.highlights > 0 && <span className="hl-count">{current.highlights}</span>}
                </button>
              )}
              <ExportMenu link={current} />
              <button className="button" onClick={() => void openLink(current).catch((e) => showToast(errorText(e)))}>
                <ExternalLink size={14} strokeWidth={1.75} />
                {t("links.open")}
              </button>
            </>
          ) : (
            <h1 className="header-title" data-tauri-drag-region>
              {folder ? (
                <>
                  <FolderGlyph folder={folder} /> {folder.name} - {t("app.links", { count: links.length })}
                </>
              ) : tag ? (
                <>
                  # {tag.name} - {t("app.links", { count: links.length })}
                </>
              ) : screen === "settings" ? (
                t("settings.title")
              ) : screen === "sitemanager" ? (
                t("sites.title")
              ) : screen === "tagmanager" ? (
                t("tags.title")
              ) : screen === "duplicates" ? (
                t("duplicates.title")
              ) : screen === "home" ? (
                t("nav.home")
              ) : screen === "library" ? (
                t("nav.library")
              ) : screen === "trash" ? (
                `${t("nav.trash")} - ${t("app.links", { count: links.length })}`
              ) : (
                t("nav.inbox")
              )}
            </h1>
          )}
          {!current && !special && (
            <label className="search-box">
              <Search size={14} strokeWidth={1.75} />
              <input
                ref={searchInput}
                value={query}
                placeholder={t("search.placeholder")}
                spellCheck={false}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setQuery("");
                    e.currentTarget.blur();
                  }
                }}
              />
              {query && screen !== "library" && (
                <button
                  type="button"
                  className={`scope-chip${everywhere ? " on" : ""}`}
                  title={t("search.everywhereHint")}
                  onClick={() => setEverywhere((v) => !v)}
                >
                  {t("search.everywhere")}
                </button>
              )}
              {query && (
                <button type="button" className="icon-button" title={t("search.clear")} onClick={() => setQuery("")}>
                  <X size={13} strokeWidth={1.75} />
                </button>
              )}
            </label>
          )}
          {emptyAsk && (
            <div className="backdrop" onClick={() => setEmptyAsk(false)}>
              <div className="dialog" onClick={(e) => e.stopPropagation()}>
                <h3>{t("trash.emptyTitle")}</h3>
                <p>{t("trash.emptyText", { count: counts.trash })}</p>
                <div className="dialog-actions">
                  <button className="button" onClick={() => setEmptyAsk(false)}>
                    {t("links.cancel")}
                  </button>
                  <button
                    className="button danger"
                    onClick={() => {
                      setEmptyAsk(false);
                      void emptyTrash().then(reload);
                    }}
                  >
                    {t("trash.empty")}
                  </button>
                </div>
              </div>
            </div>
          )}
          {!current && !isHome && !special && <FilterMenu value={filters} onChange={setFilters} />}
          {!current && !isHome && !special && <DisplayMenu mode={mode} value={display} onChange={changeDisplay} />}
          {!current && !isHome && !special && (
            <SortSwitch sortKey={sortKey} dir={sortDir} onKey={changeSortKey} onDir={changeSortDir} />
          )}
          {!current && !isHome && !special && <ModeSwitch mode={mode} onChange={changeMode} />}
          <ThemeToggle />
        </header>
        <div className="content">
          {screen === "settings" ? (
            <SettingsScreen version={version} onOpenSites={() => go("sitemanager")} />
          ) : screen === "sitemanager" ? (
            <SitesScreen />
          ) : screen === "tagmanager" ? (
            <TagsScreen tags={tags} onChanged={reload} />
          ) : current ? (
            <ReaderScreen link={current} />
          ) : screen === "duplicates" ? (
            <DuplicatesScreen groups={duplicates} folders={folders} onOpen={setReading} />
          ) : isHome ? (
            <HomeScreen links={rawLinks} counts={counts} folders={folders} tags={tags} onOpen={(l) => void openFromHome(l)} onInbox={() => { setFilters({ ...NO_FILTERS, read: "no" }); go("inbox"); }} onLibrary={() => go("library")} onChange={reload} />
          ) : (
            <>
              {screen === "trash" && <TrashCard count={counts.trash} onEmpty={() => setEmptyAsk(true)} />}
              <LinksScreen display={display} mode={mode} view={screen === "home" ? "library" : screen} query={search.trim()} folders={folders} tags={tags} onOpenTag={(id) => go(`tag:${id}`)} links={links} filtered={activeCount(filters) > 0 && rawLinks.length > 0} onResetFilters={() => setFilters(NO_FILTERS)} onChange={reload} onRead={setReading} />
            </>
          )}
        </div>
      </main>
      {dialog && available && <UpdateDialog onClose={() => setDialog(false)} />}
      {aboutOpen && <AboutDialog version={version} onClose={() => setAboutOpen(false)} />}
      {dropping && (
        <div className="drop-overlay">
          <div>
            <strong>{t("drop.title")}</strong>
            <span>{t("drop.hint")}</span>
          </div>
        </div>
      )}
      <Toaster />
    </div>
  );
}
