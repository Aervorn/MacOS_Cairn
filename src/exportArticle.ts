import i18n from "i18next";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import type { Link } from "./links";
import { getArchive } from "./links";
import { highlightedHtml, listHighlights, type Highlight } from "./highlights";

/** Article avec ses passages surlignés, puis la liste des surlignages et de leurs annotations */
async function articleHtml(linkId: number, contentHtml: string): Promise<{ html: string; highlights: Highlight[] }> {
  const highlights = await listHighlights(linkId).catch(() => [] as Highlight[]);
  return { html: highlightedHtml(contentHtml, highlights), highlights };
}

/** Section « Surlignages » en HTML (pour le PDF) */
function highlightsSection(highlights: Highlight[]): string {
  if (highlights.length === 0) return "";
  const doc = document.implementation.createHTMLDocument("");
  const section = doc.createElement("section");
  section.className = "hl-section";
  const h2 = doc.createElement("h2");
  h2.textContent = i18n.t("highlights.title");
  section.append(h2);
  for (const h of highlights) {
    const quote = doc.createElement("blockquote");
    quote.textContent = h.text;
    section.append(quote);
    const note = doc.createElement("p");
    note.textContent = h.note ?? "";
    section.append(note);
  }
  return section.outerHTML;
}

/** Section « Surlignages » en Markdown */
function highlightsMarkdown(highlights: Highlight[]): string {
  if (highlights.length === 0) return "";
  const items = highlights.map((h) => {
    const quote = h.text.split("\n").map((l) => `> ${l}`).join("\n");
    return h.note ? `${quote}\n\n${h.note}` : quote;
  });
  return `\n## ${i18n.t("highlights.title")}\n\n${items.join("\n\n")}\n`;
}

/** Convertit le HTML d'un article archivé (déjà nettoyé) en Markdown. */
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (kids(doc.body) + "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function kids(el: Node): string {
  return Array.from(el.childNodes).map(convert).join("");
}

function listMd(el: HTMLElement): string {
  const ordered = el.tagName === "OL";
  let n = 1;
  return Array.from(el.children)
    .filter((li) => li.tagName === "LI")
    .map((li) => {
      const marker = ordered ? `${n++}. ` : "- ";
      const lines = kids(li).trim().replace(/\n{2,}/g, "\n").split("\n");
      return marker + lines.map((l, i) => (i === 0 ? l : " ".repeat(marker.length) + l)).join("\n");
    })
    .join("\n");
}

function tableMd(el: HTMLElement): string {
  const rows = Array.from(el.querySelectorAll("tr")).map((tr) =>
    Array.from(tr.children).map((c) => kids(c).replace(/\s+/g, " ").replace(/\|/g, "\\|").trim()),
  );
  if (rows.length === 0) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`;
  return "\n\n" + [line(rows[0]), line(Array(width).fill("---")), ...rows.slice(1).map(line)].join("\n") + "\n\n";
}

function convert(n: Node): string {
  if (n.nodeType === Node.TEXT_NODE) return (n.textContent ?? "").replace(/\s+/g, " ");
  if (!(n instanceof HTMLElement)) return "";
  const tag = n.tagName.toLowerCase();
  switch (tag) {
    case "script":
    case "style":
      return "";
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6":
      return `\n\n${"#".repeat(Number(tag[1]))} ${kids(n).trim()}\n\n`;
    case "p":
      return `\n\n${kids(n).trim()}\n\n`;
    case "br":
      return "  \n";
    case "hr":
      return "\n\n---\n\n";
    case "strong":
    case "b": {
      const s = kids(n).trim();
      return s ? `**${s}**` : "";
    }
    case "em":
    case "i": {
      const s = kids(n).trim();
      return s ? `*${s}*` : "";
    }
    case "code":
      return n.parentElement?.tagName === "PRE" ? (n.textContent ?? "") : `\`${n.textContent ?? ""}\``;
    case "pre":
      return `\n\n\`\`\`\n${(n.textContent ?? "").replace(/\n$/, "")}\n\`\`\`\n\n`;
    case "a": {
      const href = n.getAttribute("href");
      const s = kids(n).trim();
      return href && s ? `[${s}](${href})` : s;
    }
    case "img": {
      const src = n.getAttribute("src");
      return src ? `![${n.getAttribute("alt") ?? ""}](${src})` : "";
    }
    case "ul":
    case "ol":
      return `\n\n${listMd(n)}\n\n`;
    case "blockquote":
      return `\n\n${kids(n).trim().split("\n").map((l) => `> ${l}`).join("\n")}\n\n`;
    case "table":
      return tableMd(n);
    case "mark": {
      // Passage surligné : syntaxe ==…== (Obsidian, iA Writer, Typora…)
      const s = kids(n).trim();
      return s ? `==${s}==` : "";
    }
    default:
      return kids(n);
  }
}

const fileName = (title: string) => title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "article";

/** Enregistre l'article archivé en Markdown, à l'endroit choisi par l'utilisateur. Renvoie false si l'utilisateur annule. */
export async function exportMarkdown(link: Link): Promise<boolean> {
  const archive = await getArchive(link.id);
  if (!archive) throw new Error("none");
  const t = i18n.t.bind(i18n);
  const date = new Date(archive.archivedAt * 1000).toLocaleDateString(i18n.language, { day: "numeric", month: "long", year: "numeric" });
  const meta = [`> ${t("export.source")} : ${link.url}`, archive.byline ? `> ${t("export.author")} : ${archive.byline}` : "", `> ${t("export.archivedOn", { date })}`]
    .filter(Boolean)
    .join("  \n");
  const { html, highlights } = await articleHtml(link.id, archive.contentHtml);
  const contents = `# ${archive.title || link.title}\n\n${meta}\n\n${htmlToMarkdown(html)}${highlightsMarkdown(highlights)}`;
  const path = await save({ defaultPath: `${fileName(link.title)}.md`, filters: [{ name: "Markdown", extensions: ["md"] }] });
  if (!path) return false;
  await invoke("save_text_file", { path, contents });
  return true;
}

/** Enregistre l'article archivé en PDF (A4) à l'endroit choisi. Renvoie false si l'utilisateur annule ou si on est passé par l'impression. */
export async function exportPdf(link: Link): Promise<boolean> {
  const path = await save({ defaultPath: `${fileName(link.title)}.pdf`, filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (!path) return false;
  try {
    const archive = await getArchive(link.id);
    const content = archive ? await articleHtml(link.id, archive.contentHtml).then((a) => a.html + highlightsSection(a.highlights)) : null;
    await invoke("export_pdf", { id: link.id, title: link.title, url: link.url, path, content });
    return true;
  } catch (e) {
    console.error("[cairn] export PDF direct impossible, passage par l'impression :", e);
    await printPdf(link);
    return false;
  }
}

/** Secours : ouvre la fenêtre d'impression de macOS avec l'article seul (« PDF » → « Enregistrer au format PDF »). */
async function printPdf(link: Link): Promise<void> {
  const archive = await getArchive(link.id);
  if (!archive) throw new Error("none");
  document.getElementById("print-root")?.remove();
  const root = document.createElement("div");
  root.id = "print-root";
  const title = document.createElement("h1");
  title.textContent = archive.title || link.title;
  const meta = document.createElement("p");
  meta.className = "print-meta";
  meta.textContent = [link.url, archive.byline].filter(Boolean).join(" · ");
  const body = document.createElement("div");
  body.className = "reader-body";
  const { html, highlights } = await articleHtml(link.id, archive.contentHtml);
  body.innerHTML = html + highlightsSection(highlights); // HTML déjà nettoyé à l'archivage
  root.append(title, meta, body);
  document.body.appendChild(root);
  // macOS propose le titre de la page comme nom du PDF : on y met celui du lien, puis on le rétablit après l'impression
  const previous = document.title;
  document.title = fileName(link.title);
  const restore = () => {
    document.title = previous;
    window.removeEventListener("afterprint", restore);
  };
  window.addEventListener("afterprint", restore);
  window.setTimeout(restore, 10 * 60 * 1000);
  await invoke("print_page");
}
