import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { TFunction } from "i18next";

export type Link = {
  id: number;
  url: string;
  title: string;
  renamed: boolean;
  domain: string;
  favicon: string | null;
  image: string | null;
  folderId: number | null;
  tags: string[];
  note: string | null;
  addedAt: number;
  inbox: boolean;
  archived: boolean;
  archiving: boolean;
  archiveError: string | null;
  read: boolean;
  /** Genre du fichier enregistré, si le lien est un fichier (PDF, image, vidéo, audio) */
  fileKind: "pdf" | "image" | "video" | "audio" | null;
  /** Nombre de passages surlignés dans l'article archivé */
  highlights: number;
  /** Raison pour laquelle le lien est mort (« http_404 », « dns »…), s'il l'est */
  deadReason: string | null;
};

export type View = "inbox" | "library" | "trash" | `folder:${number}` | `tag:${number}`;
export type Tag = { id: number; name: string; color: number | null; count: number };
export type Folder = { id: number; parentId: number | null; name: string; icon: string | null; count: number };
export type ViewMode = "list" | "cards" | "mosaic" | "titles";
/** Largeur de lecture d'un article archivé : valeur du réglage → largeur maximale en pixels (`null` : toute la largeur) */
export const READER_WIDTHS: Record<string, number | null> = { narrow: 720, medium: 960, wide: 1240, full: null };
export type Counts = { inbox: number; all: number; trash: number };
export type Archive = { title: string; byline: string | null; contentHtml: string; archivedAt: number };
export type FileInfo = { path: string; name: string; mime: string; size: number; kind: "pdf" | "image" | "video" | "audio" };
export type Storage = { dbBytes: number; textBytes: number; filesBytes: number; filesCount: number };
export const storageStats = () => invoke<Storage>("storage_stats");
export type ArchiveStatus = { archiving: boolean; error: string | null };
export type AddResult = { link: Link; duplicate: boolean; restored: boolean };

export const addLink = (url: string, folderId: number | null = null) => invoke<AddResult>("add_link", { url, folderId });
export const renameLink = (id: number, title: string | null) => invoke<void>("rename_link", { id, title });
export const setLinkNote = (id: number, note: string | null) => invoke<void>("set_link_note", { id, note });
export const setInbox = (id: number, inbox: boolean) => invoke<void>("set_inbox", { id, inbox });
export const deleteLink = (id: number) => invoke<void>("delete_link", { id });
export const restoreLink = (id: number) => invoke<void>("restore_link", { id });
export const purgeLink = (id: number) => invoke<void>("purge_link", { id });
export const emptyTrash = () => invoke<void>("empty_trash");
export const resetData = (scope: "archives" | "links" | "all") => invoke<void>("reset_data", { scope });
/** Version et emplacement de chaque outil s'il est installé, sinon null */
export type ToolInfo = { version: string; path: string };
export type VideoTool = { ytdlp: ToolInfo | null; ffmpeg: ToolInfo | null };
const NO_TOOL: VideoTool = { ytdlp: null, ffmpeg: null };
export const videoTool = () => invoke<VideoTool>("video_tool");
export const downloadVideo = (id: number) => invoke<void>("download_video", { id });
const VIDEO_SITES = ["youtube.com", "youtu.be", "vimeo.com", "dailymotion.com", "twitch.tv"];
/** Adresse d'un site de vidéo que yt-dlp sait télécharger */
export const isVideoSite = (url: string) => {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return VIDEO_SITES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
};
/** yt-dlp est-il installé ? (vérifié une fois, puis à la demande) */
let toolCache: Promise<VideoTool> | null = null;
export async function recheckVideoTool(): Promise<VideoTool> {
  toolCache = videoTool().catch(() => NO_TOOL);
  const tool = await toolCache;
  window.dispatchEvent(new Event("video-tool-changed"));
  return tool;
}
export function useVideoTool(): VideoTool {
  const [tool, setTool] = useState<VideoTool>(NO_TOOL);
  useEffect(() => {
    const load = () => {
      toolCache ??= videoTool().catch(() => NO_TOOL);
      void toolCache.then(setTool);
    };
    load();
    window.addEventListener("video-tool-changed", load);
    return () => window.removeEventListener("video-tool-changed", load);
  }, []);
  return tool;
}
export const getFile = (id: number) => invoke<FileInfo | null>("get_file", { id });
export const revealFile = (id: number) => invoke<void>("reveal_file", { id });
export const openFile = (id: number) => invoke<void>("open_file", { id });
export const getArchive = (id: number) => invoke<Archive | null>("get_archive", { id });
export const getSetting = (key: string) => invoke<string | null>("get_setting", { key });
export const setSetting = (key: string, value: string) => invoke<void>("set_setting", { key, value });
export const archiveStatus = (id: number) => invoke<ArchiveStatus>("archive_status", { id });
/** Un archivage ou un téléchargement de vidéo est-il en cours ? */
export const workInProgress = () => invoke<boolean>("work_in_progress");
/** Lance l'archivage ; l'événement `archive-started` prévient l'écran de lecture */
export const archiveLink = async (id: number) => {
  await invoke<void>("archive_link", { id });
  window.dispatchEvent(new CustomEvent("archive-started", { detail: id }));
};
export const setRead = (ids: number[], read: boolean) => invoke<void>("set_read", { ids, read });
export const archiveLinks = (ids: number[]) => invoke<void>("archive_links", { ids });
export const deleteArchives = (ids: number[]) => invoke<void>("delete_archives", { ids });
export const createFolder = (parentId: number | null, name: string, icon: string | null) =>
  invoke<Folder>("create_folder", { parentId, name, icon });
export const updateFolder = (id: number, name: string, icon: string | null) => invoke<void>("update_folder", { id, name, icon });
export const deleteFolder = (id: number) => invoke<void>("delete_folder", { id });
export const setLinkFolder = (id: number, folderId: number | null) => invoke<void>("set_link_folder", { id, folderId });
export const setLinkTags = (id: number, tags: string[]) => invoke<void>("set_link_tags", { id, tags });
export const createTag = (name: string, color: number | null) => invoke<Tag>("create_tag", { name, color });
export const updateTag = (id: number, name: string, color: number | null) => invoke<void>("update_tag", { id, name, color });
export const deleteTag = (id: number) => invoke<void>("delete_tag", { id });
/** Fichier ajouté depuis le Mac (et non une adresse web) */
export const isLocal = (link: Link) => link.url.startsWith("file:");
export const openUrl = (url: string) => invoke<void>("open_url", { url });
/** Ouvre un lien dans le navigateur ; un fichier ajouté depuis le Mac s'ouvre avec l'app macOS par défaut */
export const openLink = (link: Link) => (link.url.startsWith("file:") ? openFile(link.id) : openUrl(link.url));
export type ImportReport = { added: number; duplicates: number; unsupported: number; tooLarge: number; failed: number };
export const importFiles = (paths: string[], folderId: number | null) => invoke<ImportReport>("import_files", { paths, folderId });

/** Liste d'une vue et compteurs, rechargés à chaque changement (y compris l'arrivée du titre de la page). */
export function useLinks(view: View, query = "") {
  const [links, setLinks] = useState<Link[]>([]);
  const [counts, setCounts] = useState<Counts>({ inbox: 0, all: 0, trash: 0 });

  const reload = useCallback(async () => {
    const v = view === "library" ? "all" : view;
    const q = query.trim();
    const [l, c] = await Promise.all([
      q ? invoke<Link[]>("search_links", { query: q, view: v }) : invoke<Link[]>("list_links", { view: v }),
      invoke<Counts>("link_counts"),
    ]);
    setLinks(l);
    setCounts(c);
  }, [view, query]);

  useEffect(() => {
    void reload();
    const un = listen("links-changed", () => void reload());
    return () => {
      void un.then((f) => f());
    };
  }, [reload]);

  return { links, counts, reload };
}

/** Arborescence des dossiers, rechargée avec le reste (les compteurs changent quand un lien est rangé). */
export function useFolders() {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reloadFolders = useCallback(async () => {
    setFolders(await invoke<Folder[]>("list_folders"));
    setLoaded(true);
  }, []);

  useEffect(() => {
    void reloadFolders();
    const un = listen("links-changed", () => void reloadFolders());
    return () => {
      void un.then((f) => f());
    };
  }, [reloadFolders]);

  return { folders, loaded, reloadFolders };
}

/** Tags utilisés, avec leur nombre de liens. */
export function useTags() {
  const [tags, setTags] = useState<Tag[]>([]);
  const [loaded, setLoaded] = useState(false);

  const reloadTags = useCallback(async () => {
    setTags(await invoke<Tag[]>("list_tags"));
    setLoaded(true);
  }, []);

  useEffect(() => {
    void reloadTags();
    const un = listen("links-changed", () => void reloadTags());
    return () => {
      void un.then((f) => f());
    };
  }, [reloadTags]);

  return { tags, loaded, reloadTags };
}

/** Texte du presse-papiers ou d'un champ : une adresse web valable ? */
export function looksLikeUrl(text: string): boolean {
  const t = text.trim();
  if (!t || /\s/.test(t)) return false;
  // Avec http:// ou https://, un nom sans point convient aussi (http://nas:5000)
  return (/^https?:\/\//i.test(t) && URL.canParse(t)) || /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t);
}

/** Raison d'un archivage raté, d'après le code renvoyé par le Rust. */
export function archiveErrorText(t: TFunction, code: string): string {
  if (code.startsWith("http_")) return t("archiveError.http", { code: code.slice(5) });
  return t(`archiveError.${code}`, { defaultValue: t("archiveError.unreadable") });
}

// ---------- Liens morts et doublons ----------

export type CheckReport = { checked: number; dead: number; newDead: number };
export type CheckInfo = { running: boolean; last: number | null; dead: number };
export type DupGroup = { key: string; links: Link[] };

export const checkLinks = () => invoke<CheckReport>("check_links");
export const checkInfo = () => invoke<CheckInfo>("check_info");
export const findDuplicates = () => invoke<DupGroup[]>("find_duplicates");
export const keepDuplicate = (keep: number, others: number[]) => invoke<void>("keep_duplicate", { keep, others });
export const ignoreDuplicates = (key: string) => invoke<void>("ignore_duplicates", { key });

/** Explication d'un lien mort */
export const deadReasonText = (t: TFunction, reason: string) => t(`dead.reasons.${reason}`);

/** Groupes de doublons, tenus à jour */
export function useDuplicates() {
  const [groups, setGroups] = useState<DupGroup[]>([]);
  const reload = useCallback(async () => {
    try {
      setGroups(await findDuplicates());
    } catch {
      /* rien : la liste reste la précédente */
    }
  }, []);
  useEffect(() => {
    void reload();
    const un = listen("links-changed", () => void reload());
    return () => {
      void un.then((f) => f());
    };
  }, [reload]);
  return groups;
}
