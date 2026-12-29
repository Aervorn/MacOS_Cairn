import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, CalendarDays, Highlighter, Download, ExternalLink, FileText, Film, FolderInput, Globe, HardDrive, Image as ImageIcon, Music, Inbox, Pencil, Plus, RotateCcw, StickyNote, Tag as TagIcon, Trash2, Undo2, X } from "lucide-react";
import { errorText, showToast } from "aervorn-ui";
import { FolderGlyph } from "./FoldersNav";
import { BulkBar } from "./BulkBar";
import type { DisplayOptions } from "./DisplayMenu";
import { useDraft } from "./drafts";
import {
  addLink,
  archiveErrorText,
  archiveLink,
  downloadVideo,
  getSetting,
  isLocal,
  isVideoSite,
  deleteLink,
  looksLikeUrl,
  openLink,
  openUrl,
  renameLink,
  setInbox,
  setLinkFolder,
  purgeLink,
  restoreLink,
  setLinkNote,
  setLinkTags,
  setRead,
  deadReasonText,
  useVideoTool,
  type Folder,
  type Link,
  type Tag,
  type View,
  type ViewMode,
} from "./links";

/** Boîte de réception et bibliothèque : ajout d'une adresse, liste, renommage, tri, suppression. */
export function LinksScreen({
  display,
  mode,
  view,
  query,
  folders,
  tags,
  onOpenTag,
  links,
  filtered,
  onResetFilters,
  onChange,
  onRead: onReadRaw,
}: {
  display: DisplayOptions;
  mode: ViewMode;
  view: View;
  query: string;
  folders: Folder[];
  tags: Tag[];
  onOpenTag: (id: number) => void;
  links: Link[];
  /** Des filtres sont actifs et masquent tous les liens de la vue */
  filtered: boolean;
  onResetFilters: () => void;
  onChange: () => Promise<void>;
  onRead: (link: Link) => void;
}) {
  const { t, i18n } = useTranslation();
  // Ouvrir un lien (dans Cairn ou dans le navigateur) le marque comme lu
  const markRead = (link: Link) => {
    if (!link.read && view !== "trash") void setRead([link.id], true).then(() => onChange());
  };
  const onRead = (link: Link) => {
    markRead(link);
    onReadRaw(link);
  };
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");
  const [toDelete, setToDelete] = useState<Link | null>(null);
  const inTrash = view === "trash";
  // Réglage : où s'ouvre un lien non archivé (« reader » ou « browser »)
  const [openUnarchived, setOpenUnarchived] = useState("reader");
  useEffect(() => {
    void getSetting("unarchived_click").then((v) => setOpenUnarchived(v === "browser" ? "browser" : "reader"), () => undefined);
  }, []);
  const [toMove, setToMove] = useState<Link | null>(null);
  const [toTag, setToTag] = useState<Link | null>(null);
  const [toNote, setToNote] = useState<Link | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  // Note ouverte dans sa fenêtre, titre en cours de renommage
  useDraft(async () => {
    if (toNote && noteDraft.trim() !== (toNote.note ?? "")) await setLinkNote(toNote.id, noteDraft.trim() || null);
    const renamed = links.find((l) => l.id === editing);
    if (renamed && editValue.trim() !== renamed.title) await renameLink(renamed.id, editValue.trim() || null);
  });
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [highlight, setHighlight] = useState<number | null>(null);
  // Sélection multiple : ⌘-clic ajoute ou retire un lien, ⇧-clic sélectionne une plage, ⌘A sélectionne tout, Échap annule
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const anchor = useRef<number | null>(null);
  useEffect(() => setSelected(new Set()), [view, query]);
  useEffect(() => {
    const ids = new Set(links.map((l) => l.id));
    setSelected((cur) => {
      const next = new Set([...cur].filter((id) => ids.has(id)));
      return next.size === cur.size ? cur : next;
    });
  }, [links]);
  useEffect(() => {
    // ⌘A : sélectionne tous les liens affichés (sauf dans un champ de saisie ou si une fenêtre est ouverte)
    const onSelectAll = (e: Event) => {
      const active = document.activeElement as HTMLElement | null;
      if ((active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) || document.querySelector(".backdrop, .updates-backdrop")) return;
      e.preventDefault();
      setSelected(new Set(links.map((l) => l.id)));
    };
    // Un clic dans le vide (ni sur un lien, ni sur la barre d'actions, un bouton ou un champ) annule la sélection
    const onClickEmpty = (e: MouseEvent) => {
      if (selected.size === 0) return;
      const el = e.target as HTMLElement | null;
      if (!el || !el.closest(".content") || el.closest(".link-row, .card, .bulk-bar, .backdrop, .updates-backdrop, button, input, textarea, a, form")) return;
      setSelected(new Set());
    };
    window.addEventListener("select-all-links", onSelectAll);
    window.addEventListener("click", onClickEmpty);
    return () => {
      window.removeEventListener("select-all-links", onSelectAll);
      window.removeEventListener("click", onClickEmpty);
    };
  });
  const input = useRef<HTMLInputElement>(null);
  // Mosaïque : les colonnes sont construites ici (et non par le moteur de colonnes CSS, qui fait disparaître les tuiles au survol)
  const mosaic = useRef<HTMLDivElement>(null);
  const [columnCount, setColumnCount] = useState(3);
  useEffect(() => {
    const el = mosaic.current;
    if (!el) return;
    const update = () => setColumnCount(Math.max(1, Math.floor((el.clientWidth + 16) / ((240 * display.size) / 100 + 16))));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mode, links.length === 0, display.size]);

  const fail = (e: unknown) => setError(errorText(e) === "invalid" ? t("links.invalid") : errorText(e));

  const submit = async (raw: string) => {
    setError("");
    try {
      // Dans un dossier, le lien est ajouté directement dans ce dossier
      const res = await addLink(raw, view.startsWith("folder:") ? Number(view.slice(7)) : null);
      setDraft("");
      if (res.duplicate) {
        showToast(t(res.restored ? "links.restoredFromTrash" : "links.duplicate"));
        setHighlight(res.link.id);
        window.setTimeout(() => setHighlight(null), 2500);
      } else {
        showToast(t("links.added"));
      }
      await onChange();
    } catch (e) {
      fail(e);
    }
  };

  // ⌘V hors d'un champ : si le presse-papiers contient une adresse, on l'ajoute ; ⌘N place le curseur dans le champ
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      if (document.querySelector(".backdrop, .updates-backdrop")) return;
      const text = e.clipboardData?.getData("text") ?? "";
      e.preventDefault();
      if (looksLikeUrl(text)) void submit(text);
      else showToast(t("links.noUrlInClipboard"));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.key === "n") {
        e.preventDefault();
        input.current?.focus();
      }
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (e.key === "Escape" && !typing && selected.size > 0) setSelected(new Set());
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("paste", onPaste);
      window.removeEventListener("keydown", onKey);
    };
  });

  const date = (ts: number) =>
    new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", year: "numeric" }).format(new Date(ts * 1000));

  const video = useVideoTool();

  const run = async (action: Promise<void>) => {
    try {
      await action;
      await onChange();
    } catch (e) {
      fail(e);
    }
  };

  const folderOf = (link: Link) => (link.folderId === null ? null : (folders.find((f) => f.id === link.folderId) ?? null));

  // Liste des dossiers à plat, dans l'ordre de l'arborescence, avec leur profondeur
  const flat = (parentId: number | null, depth: number): { folder: Folder; depth: number }[] =>
    folders.filter((f) => f.parentId === parentId).flatMap((f) => [{ folder: f, depth }, ...flat(f.id, depth + 1)]);

  const openTags = (link: Link) => {
    setToTag(link);
    setDraftTags(link.tags);
    setTagInput("");
  };
  // Ajoute les tags saisis (séparés par une virgule), sans doublon
  const addTags = (raw: string) => {
    const incoming = raw.split(",").map((x) => x.trim().replace(/^#+/, "").trim()).filter(Boolean);
    setDraftTags((cur) => {
      const next = [...cur];
      for (const name of incoming) if (!next.some((x) => x.toLowerCase() === name.toLowerCase())) next.push(name);
      return next;
    });
    setTagInput("");
  };
  const saveTags = async () => {
    if (!toTag) return;
    const link = toTag;
    // Ce qui est encore dans le champ compte aussi
    const pending = tagInput.split(",").map((x) => x.trim().replace(/^#+/, "").trim()).filter(Boolean);
    const all = [...draftTags];
    for (const name of pending) if (!all.some((x) => x.toLowerCase() === name.toLowerCase())) all.push(name);
    setToTag(null);
    await run(setLinkTags(link.id, all));
  };

  const commitRename = async (link: Link) => {
    const value = editValue.trim();
    setEditing(null);
    // Vide : on revient au titre de la page
    if (value === link.title) return;
    await run(renameLink(link.id, value === "" ? null : value));
  };

  // Teinte de repli d'une carte sans image : toujours la même pour un même site
  const tileOf = (domain: string) => [...domain].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 8;

  // Icône du site ; à défaut (ou si elle ne charge pas) : icône du type de fichier, sinon initiale du site
  const KIND_ICON = { pdf: FileText, image: ImageIcon, video: Film, audio: Music } as const;
  const faviconNode = (link: Link) => {
    const Glyph = link.fileKind ? KIND_ICON[link.fileKind] : null;
    return (
      <span className={`favicon${link.favicon ? "" : " no-icon"}`}>
        {link.favicon ? <img src={link.favicon} alt="" onError={(e) => e.currentTarget.parentElement?.classList.add("no-icon")} /> : null}
        <span className="fallback">{Glyph ? <Glyph strokeWidth={1.75} /> : link.domain.slice(0, 1).toUpperCase()}</span>
      </span>
    );
  };

  const progressNode = (link: Link) =>
    link.archiving ? (
      <div className="progress" role="progressbar" aria-busy="true" aria-label={t("reader.archiving")}>
        <span />
      </div>
    ) : null;

  const renameInput = (link: Link) => (
    <input
      className="rename-input"
      autoFocus
      value={editValue}
      onChange={(e) => setEditValue(e.target.value)}
      onBlur={() => void commitRename(link)}
      onKeyDown={(e) => {
        if (e.key === "Enter") void commitRename(link);
        if (e.key === "Escape") setEditing(null);
      }}
    />
  );

  const titleNode = (link: Link, className: string) =>
    editing === link.id ? (
      renameInput(link)
    ) : (
      <button className={className} title={t("links.read")} onClick={() => onRead(link)}>
        {link.title}
      </button>
    );

  const tagChips = (link: Link) =>
    link.tags.map((name) => {
      const known = tags.find((x) => x.name.toLowerCase() === name.toLowerCase());
      return (
        <button key={name} className={`chip tag${known && known.color !== null ? ` pal-bg-${known.color}` : ""}`} disabled={!known} onClick={() => known && onOpenTag(known.id)}>
          #{name}
        </button>
      );
    });

  const folderChip = (link: Link) => {
    const f = folderOf(link);
    return f ? (
      <span className="chip info folder" title={f.name}>
        <FolderGlyph folder={f} />
        <span>{f.name}</span>
      </span>
    ) : null;
  };

  const sourceChip = (link: Link) => (
    <span className={`chip info ${isLocal(link) ? "src-local" : "src-web"}`} title={isLocal(link) ? link.title : link.url}>
      {isLocal(link) ? <HardDrive size={11} /> : <Globe size={11} />}
      <span>{isLocal(link) ? t("links.localFile") : link.domain}</span>
    </span>
  );

  const dateChip = (link: Link) => (
    <span className="chip info">
      <CalendarDays size={11} />
      <span>{date(link.addedAt)}</span>
    </span>
  );

  const statusChips = (link: Link) => (
    <>
      {link.renamed && <span className="chip">{t("links.renamed")}</span>}
      {link.highlights > 0 && (
        <span className="chip hl-chip" title={t("highlights.count", { count: link.highlights })}>
          <Highlighter size={12} strokeWidth={1.75} />
          {link.highlights}
        </span>
      )}
      {link.archived && (
        <span className="chip status success has-tip" data-tip={t("links.archivedTip")}>
          {t("links.archived")}
        </span>
      )}
      {link.deadReason && (
        <span className="chip status danger has-tip" data-tip={t("dead.tip", { reason: deadReasonText(t, link.deadReason) })}>
          {t("dead.chip")}
        </span>
      )}
      {!link.archived && !link.archiving && link.archiveError && (
        <span className="chip status warning" title={archiveErrorText(t, link.archiveError)}>
          {t("links.notArchived")}
        </span>
      )}
    </>
  );

  const actionButtons = (link: Link) =>
    inTrash ? (
      <div className="link-actions">
        <button
          className="icon-button act-inbox"
          title={t("links.restore")}
          onClick={() => void run(restoreLink(link.id)).then(() => showToast(t("links.restored")))}
        >
          <RotateCcw size={15} strokeWidth={1.75} />
        </button>
        <button className="icon-button act-delete" title={t("links.deleteForever")} onClick={() => setToDelete(link)}>
          <Trash2 size={15} strokeWidth={1.75} />
        </button>
      </div>
    ) : (
    <div className="link-actions">
      {!link.archived && !link.archiving && (
        video.ytdlp && isVideoSite(link.url) ? (
          <button className="icon-button act-archive" title={t("video.download")} onClick={() => void run(downloadVideo(link.id))}>
            <Film size={15} strokeWidth={1.75} />
          </button>
        ) : (
          <button className="icon-button act-archive" title={t("links.archiveNow")} onClick={() => void run(archiveLink(link.id))}>
            <Download size={15} strokeWidth={1.75} />
          </button>
        )
      )}
      <button className="icon-button act-open" title={t("links.open")} onClick={() => {
          markRead(link);
          void run(openLink(link));
        }}>
        <ExternalLink size={15} strokeWidth={1.75} />
      </button>
      <button
        className="icon-button act-rename"
        title={t("links.rename")}
        onClick={() => {
          setEditing(link.id);
          setEditValue(link.title);
        }}
      >
        <Pencil size={15} strokeWidth={1.75} />
      </button>
      <button
        className="icon-button act-note"
        title={t("note.edit")}
        onClick={() => {
          setToNote(link);
          setNoteDraft(link.note ?? "");
        }}
      >
        <StickyNote size={15} strokeWidth={1.75} />
      </button>
      <button className="icon-button act-tags" title={t("links.editTags")} onClick={() => openTags(link)}>
        <TagIcon size={15} strokeWidth={1.75} />
      </button>
      <button className="icon-button act-move" title={t("links.moveTo")} onClick={() => setToMove(link)}>
        <FolderInput size={15} strokeWidth={1.75} />
      </button>
      <button
        className="icon-button act-inbox"
        title={link.inbox ? t("links.sort") : t("links.backToInbox")}
        onClick={() => void run(setInbox(link.id, !link.inbox))}
      >
        {link.inbox ? <Archive size={15} strokeWidth={1.75} /> : <Undo2 size={15} strokeWidth={1.75} />}
      </button>
      <button
        className="icon-button act-delete"
        title={t("links.delete")}
        onClick={() => void run(deleteLink(link.id)).then(() => showToast(t("links.trashed")))}
      >
        <Trash2 size={15} strokeWidth={1.75} />
      </button>
    </div>
  );

  // Image de couverture, ou à défaut une tuile colorée avec l'icône du site
  const coverNode = (link: Link) => (
    <div className={`cover tile-${tileOf(link.domain)}${link.image ? "" : " no-image"}`}>
      <span className="cover-fallback">{faviconNode(link)}</span>
      {link.image && (
        <img className="cover-img" src={link.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
      )}
      <button className="cover-hit" aria-label={link.title} onClick={(e) => clickLink(link, e)} />
      {progressNode(link)}
    </div>
  );

  // Un clic n'importe où sur le lien l'ouvre, sauf sur un bouton, un champ ou un tag (qui ont leur propre action)
  // Glisser-déposer d'un lien sur un dossier de la barre latérale (souris, sans API HTML5 de glisser-déposer)
  const dragged = useRef(false);
  // Clic commencé dans un champ (par exemple en sélectionnant le titre à renommer) : relâché hors du champ,
  // il ne doit pas ouvrir le lien
  const pressedInField = useRef(false);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      pressedInField.current = e.target instanceof Element && e.target.closest("input, textarea") !== null;
    };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, []);
  const startDrag = (link: Link) => (e: React.PointerEvent) => {
    if (inTrash || e.button !== 0 || (e.target as HTMLElement).closest("button, input, textarea, a")) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    // Glisser un lien sélectionné emmène toute la sélection
    const group = selected.has(link.id) && selected.size > 1 ? [...selected] : [link.id];
    let ghost: HTMLDivElement | null = null;
    let over: HTMLElement | null = null;
    const pick = (ev: PointerEvent) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-folder-id]") ?? null;
    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        ghost = document.createElement("div");
        ghost.className = "drag-ghost";
        ghost.textContent = group.length > 1 ? t("bulk.selected", { count: group.length }) : link.title;
        document.body.appendChild(ghost);
        document.body.classList.add("dragging");
      }
      ghost.style.transform = `translate(${ev.clientX + 14}px, ${ev.clientY + 14}px)`;
      const target = pick(ev);
      if (target !== over) {
        over?.classList.remove("drop-target");
        target?.classList.add("drop-target");
        over = target;
      }
    };
    const stop = (ev: PointerEvent, drop: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (!ghost) return;
      ghost.remove();
      document.body.classList.remove("dragging");
      over?.classList.remove("drop-target");
      dragged.current = true;
      window.setTimeout(() => (dragged.current = false), 60);
      const target = drop ? pick(ev) : null;
      if (target) {
        const id = Number(target.dataset.folderId);
        const name = folders.find((f) => f.id === id)?.name ?? "";
        void run(Promise.all(group.map((gid) => setLinkFolder(gid, id))).then(() => undefined)).then(() => {
          setSelected(new Set());
          showToast(t("links.movedToast", { name }));
        });
      }
    };
    const up = (ev: PointerEvent) => stop(ev, true);
    const cancel = (ev: PointerEvent) => stop(ev, false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  const toggleSelect = (link: Link) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(link.id)) next.delete(link.id);
      else next.add(link.id);
      return next;
    });
    anchor.current = link.id;
  };
  const selectRange = (link: Link) => {
    const from = links.findIndex((l) => l.id === anchor.current);
    const to = links.findIndex((l) => l.id === link.id);
    if (from < 0 || to < 0) return toggleSelect(link);
    const [a, b] = from < to ? [from, to] : [to, from];
    setSelected((cur) => new Set([...cur, ...links.slice(a, b + 1).map((l) => l.id)]));
  };

  const openOnClick = (link: Link) => (e: React.MouseEvent) => {
    if (dragged.current || pressedInField.current || (e.target as HTMLElement).closest("button, input, textarea, a")) return;
    clickLink(link, e);
  };

  const clickLink = (link: Link, e: React.MouseEvent) => {
    if (dragged.current) return;
    if (e.shiftKey && anchor.current !== null) return selectRange(link);
    if (e.metaKey || e.ctrlKey || selected.size > 0) return toggleSelect(link);
    // Lien non archivé : selon le réglage, il s'ouvre dans le navigateur plutôt que dans le lecteur
    if (!link.archived && !inTrash && openUnarchived === "browser") {
      markRead(link);
      void openUrl(link.url);
      return;
    }
    onRead(link);
  };

  const itemClass = (link: Link, base: string) => `${base}${highlight === link.id ? " highlight" : ""}${selected.has(link.id) ? " selected" : ""}`;

  const renderItem = (link: Link) => {
    if (mode === "cards") {
      return (
        <li key={link.id} className={itemClass(link, "card")} onClick={openOnClick(link)} onPointerDown={startDrag(link)}>
          {coverNode(link)}
          {actionButtons(link)}
          <div className="card-body">
            <div className={`card-domain ${isLocal(link) ? "src-local" : "src-web"}`}>
              {faviconNode(link)}
              <span>{isLocal(link) ? t("links.localFile") : link.domain}</span>
            </div>
            {titleNode(link, "card-title")}
            {link.note && (
              <p className="note-preview">
                <span>{link.note}</span>
              </p>
            )}
            <div className="card-foot">
              <span className="card-date">{date(link.addedAt)}</span>
              {folderChip(link)}
              {tagChips(link)}
              {statusChips(link)}
            </div>
          </div>
        </li>
      );
    }
    if (mode === "mosaic") {
      return (
        <li key={link.id} className={itemClass(link, "card mosaic-tile")} onClick={openOnClick(link)} onPointerDown={startDrag(link)}>
          {coverNode(link)}
          {actionButtons(link)}
          <div className="mosaic-text">
            <div className={`card-domain ${isLocal(link) ? "src-local" : "src-web"}`}>
              {faviconNode(link)}
              <span>{isLocal(link) ? t("links.localFile") : link.domain}</span>
            </div>
            {editing === link.id ? renameInput(link) : <span className="mosaic-title">{link.title}</span>}
            <div className="card-foot">{tagChips(link)}</div>
          </div>
        </li>
      );
    }
    if (mode === "titles") {
      return (
        <li key={link.id} className={itemClass(link, "link-row titles")} onClick={openOnClick(link)} onPointerDown={startDrag(link)}>
          {faviconNode(link)}
          <div className="link-text">
            {titleNode(link, "link-title")}
            <div className="link-meta">
              {link.archiving && <span className="chip">{t("reader.archiving")}</span>}
              {link.deadReason && (
                <span className="chip danger" title={t("dead.tip", { reason: deadReasonText(t, link.deadReason) })}>
                  {t("dead.chip")}
                </span>
              )}
              {!link.archived && !link.archiving && link.archiveError && (
                <span className="chip warning" title={archiveErrorText(t, link.archiveError)}>
                  {t("links.notArchived")}
                </span>
              )}
              <span className="col col-folder">{folderChip(link)}</span>
              <span className="col col-tags">{tagChips(link)}</span>
              <span className="col col-source">{sourceChip(link)}</span>
              <span className="col col-date">{dateChip(link)}</span>
            </div>
          </div>
          {actionButtons(link)}
        </li>
      );
    }
    return (
      <li key={link.id} className={itemClass(link, "link-row")} onClick={openOnClick(link)} onPointerDown={startDrag(link)}>
        <div className={`thumb tile-${tileOf(link.domain)}`}>
          {link.image ? (
            <img src={link.image} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
          ) : (
            faviconNode(link)
          )}
        </div>
        <div className="link-text">
          {titleNode(link, "link-title")}
          {link.note && (
              <p className="note-preview">
                <span>{link.note}</span>
              </p>
            )}
          <div className="link-meta">
            <div className="meta-left">
              {sourceChip(link)}
              {dateChip(link)}
              {folderChip(link)}
            </div>
            <div className="meta-center">{tagChips(link)}</div>
            <div className="meta-right">{statusChips(link)}</div>
          </div>
          {progressNode(link)}
        </div>
        {actionButtons(link)}
      </li>
    );
  };

  return (
    <div
      className={`links wide${display.illustration ? "" : " hide-illu"}${display.note ? "" : " hide-note"}${display.tags ? "" : " hide-tags"}${display.info ? "" : " hide-info"}`}
      style={{ "--illu": display.size / 100 } as React.CSSProperties}
    >
      {!inTrash && (
      <form
        className="add-bar"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) void submit(draft);
        }}
      >
        <Plus size={15} strokeWidth={1.75} />
        <input
          ref={input}
          value={draft}
          placeholder={t("links.placeholder")}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          autoCapitalize="off"
        />
        <button className="button primary" type="submit" disabled={!draft.trim()}>
          {t("links.add")}
        </button>
      </form>
      )}
      {error && <p className="error-text">{error}</p>}

      {links.length === 0 ? (
        <div className="empty">
          <Inbox size={28} strokeWidth={1.5} />
          <strong>
            {filtered
              ? t("filters.none")
              : query
              ? t("search.none", { query })
              : view === "trash"
                ? t("links.emptyTrash")
                : view === "inbox"
                ? t("links.emptyInbox")
                : view === "library"
                  ? t("links.emptyLibrary")
                  : view.startsWith("tag:")
                    ? t("links.emptyTag")
                    : t("links.emptyFolder")}
          </strong>
          {filtered ? (
            <button className="button" onClick={onResetFilters}>
              {t("filters.reset")}
            </button>
          ) : (
            <span>{query ? t("search.noneHint") : inTrash ? t("links.emptyTrashHint") : t("links.emptyHint")}</span>
          )}
        </div>
      ) : (
        mode === "mosaic" ? (
          <div ref={mosaic} className="link-grid mosaic">
            {Array.from({ length: columnCount }, (_, c) => (
              <ul key={c} className="mosaic-col">
                {links.filter((_, i) => i % columnCount === c).map(renderItem)}
              </ul>
            ))}
          </div>
        ) : (
          <ul className={mode === "cards" ? "link-grid cards" : "link-list"}>{links.map(renderItem)}</ul>
        )
      )}

      {toNote && (
        <div className="backdrop" onClick={() => setToNote(null)}>
          <form
            className="dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const id = toNote.id;
              setToNote(null);
              void run(setLinkNote(id, noteDraft.trim() || null));
            }}
          >
            <h3>{t("note.title")}</h3>
            <textarea className="note-box" autoFocus rows={5} value={noteDraft} placeholder={t("note.placeholder")} onChange={(e) => setNoteDraft(e.target.value)} />
            <div className="dialog-actions">
              <button className="button" type="button" onClick={() => setToNote(null)}>
                {t("links.cancel")}
              </button>
              <button className="button primary" type="submit">
                {t("folders.save")}
              </button>
            </div>
          </form>
        </div>
      )}

      {toTag && (
        <div className="backdrop" onClick={() => setToTag(null)}>
          <form
            className="dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void saveTags();
            }}
          >
            <h3>{t("links.tagsTitle")}</h3>
            <div className="tag-editor">
              {draftTags.map((name) => (
                <span key={name} className="chip tag">
                  #{name}
                  <button type="button" aria-label={t("links.removeTag")} onClick={() => setDraftTags((cur) => cur.filter((x) => x !== name))}>
                    <X size={11} strokeWidth={2} />
                  </button>
                </span>
              ))}
              <input
                autoFocus
                value={tagInput}
                placeholder={t("links.tagPlaceholder")}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v.includes(",")) addTags(v);
                  else setTagInput(v);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && tagInput.trim()) {
                    e.preventDefault();
                    addTags(tagInput);
                  }
                  if (e.key === "Backspace" && !tagInput) setDraftTags((cur) => cur.slice(0, -1));
                }}
              />
            </div>
            {tags.filter((x) => !draftTags.some((d) => d.toLowerCase() === x.name.toLowerCase())).length > 0 && (
              <div className="tag-suggestions">
                {tags
                  .filter((x) => !draftTags.some((d) => d.toLowerCase() === x.name.toLowerCase()))
                  .map((x) => (
                    <button key={x.id} type="button" className="chip tag" onClick={() => addTags(x.name)}>
                      #{x.name}
                    </button>
                  ))}
              </div>
            )}
            <div className="dialog-actions">
              <button className="button" type="button" onClick={() => setToTag(null)}>
                {t("links.cancel")}
              </button>
              <button className="button primary" type="submit">
                {t("folders.save")}
              </button>
            </div>
          </form>
        </div>
      )}

      {toMove && (
        <div className="backdrop" onClick={() => setToMove(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("links.moveTitle")}</h3>
            <div className="folder-picker">
              <button
                className={`picker-row${toMove.folderId === null ? " selected" : ""}`}
                onClick={() => {
                  const id = toMove.id;
                  setToMove(null);
                  void run(setLinkFolder(id, null));
                }}
              >
                {t("links.noFolder")}
              </button>
              {flat(null, 0).map(({ folder, depth }) => (
                <button
                  key={folder.id}
                  className={`picker-row${toMove.folderId === folder.id ? " selected" : ""}`}
                  style={{ paddingLeft: 10 + depth * 16 }}
                  onClick={() => {
                    const id = toMove.id;
                    setToMove(null);
                    void run(setLinkFolder(id, folder.id));
                  }}
                >
                  <FolderGlyph folder={folder} /> {folder.name}
                </button>
              ))}
            </div>
            {folders.length === 0 && <p className="setting-hint">{t("links.noFolderYet")}</p>}
            <div className="dialog-actions">
              <button className="button" onClick={() => setToMove(null)}>
                {t("links.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {toDelete && (
        <div className="backdrop" onClick={() => setToDelete(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("links.deleteTitle")}</h3>
            <p>{t("links.deleteText", { title: toDelete.title })}</p>
            <div className="dialog-actions">
              <button className="button" onClick={() => setToDelete(null)}>
                {t("links.cancel")}
              </button>
              <button
                className="button danger"
                onClick={() => {
                  const id = toDelete.id;
                  setToDelete(null);
                  void run(purgeLink(id));
                }}
              >
                {t("links.delete")}
              </button>
            </div>
          </div>
        </div>
      )}

      {selected.size > 0 && (
        <BulkBar
          selected={links.filter((l) => selected.has(l.id))}
          total={links.length}
          inTrash={inTrash}
          folders={folders}
          tags={tags}
          onClear={() => setSelected(new Set())}
          onSelectAll={() => setSelected(new Set(links.map((l) => l.id)))}
          onChanged={onChange}
        />
      )}
    </div>
  );
}
