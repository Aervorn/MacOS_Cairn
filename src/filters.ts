import { isLocal, type Link } from "./links";

export type DateFilter = "any" | "today" | "week" | "month" | "year";
export type ContentType = "web" | "video" | "image" | "document" | "audio";
export type Tri = "any" | "yes" | "no";
export type Origin = "any" | "web" | "local";
export type Health = "any" | "dead";

export interface Filters {
  date: DateFilter;
  types: ContentType[];
  read: Tri;
  archived: Tri;
  /** Adresse web ou fichier ajouté depuis le Mac */
  origin: Origin;
  /** Liens morts uniquement */
  health: Health;
}

export const NO_FILTERS: Filters = { date: "any", types: [], read: "any", archived: "any", origin: "any", health: "any" };
export const CONTENT_TYPES: ContentType[] = ["web", "video", "image", "document", "audio"];

const ext = (path: string) => path.match(/\.([a-z0-9]{2,5})$/i)?.[1]?.toLowerCase() ?? "";
const VIDEO_HOSTS = ["youtube.com", "youtu.be", "vimeo.com", "dailymotion.com", "twitch.tv", "tiktok.com", "peertube"];
const AUDIO_HOSTS = ["spotify.com", "soundcloud.com", "podcasts.apple.com", "deezer.com", "bandcamp.com"];
const IMAGE_HOSTS = ["imgur.com", "i.redd.it", "flickr.com", "unsplash.com"];

/** Type de contenu, déduit de l'adresse du lien */
export function contentType(link: Link): ContentType {
  let host = link.domain.toLowerCase();
  let path = "";
  try {
    const u = new URL(link.url);
    host = u.hostname.toLowerCase();
    path = u.pathname;
  } catch {
    /* adresse inhabituelle : on se base sur le domaine */
  }
  const e = ext(path);
  const on = (hosts: string[]) => hosts.some((h) => host === h || host.endsWith(`.${h}`) || host.includes(h));
  if (["mp4", "mov", "webm", "mkv", "avi", "m4v"].includes(e) || on(VIDEO_HOSTS)) return "video";
  if (["jpg", "jpeg", "png", "gif", "webp", "svg", "avif", "heic"].includes(e) || on(IMAGE_HOSTS)) return "image";
  if (["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "epub", "txt", "md"].includes(e) || host === "docs.google.com") return "document";
  if (["mp3", "m4a", "flac", "wav", "ogg"].includes(e) || on(AUDIO_HOSTS)) return "audio";
  return "web";
}

export const activeCount = (f: Filters) => (f.date !== "any" ? 1 : 0) + (f.types.length > 0 ? 1 : 0) + (f.read !== "any" ? 1 : 0) + (f.archived !== "any" ? 1 : 0) + (f.origin !== "any" ? 1 : 0) + (f.health !== "any" ? 1 : 0);

export function applyFilters(links: Link[], f: Filters): Link[] {
  if (activeCount(f) === 0) return links;
  const now = Date.now() / 1000;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const since: Record<DateFilter, number> = {
    any: 0,
    today: start.getTime() / 1000,
    week: now - 7 * 86400,
    month: now - 30 * 86400,
    year: now - 365 * 86400,
  };
  return links.filter((l) => {
    if (l.addedAt < since[f.date]) return false;
    if (f.types.length > 0 && !f.types.includes(contentType(l))) return false;
    if (f.read === "yes" && !l.read) return false;
    if (f.read === "no" && l.read) return false;
    if (f.archived === "yes" && !l.archived) return false;
    if (f.archived === "no" && l.archived) return false;
    if (f.origin === "web" && isLocal(l)) return false;
    if (f.origin === "local" && !isLocal(l)) return false;
    if (f.health === "dead" && !l.deadReason) return false;
    return true;
  });
}
