import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, Check, Folder as FolderIcon, Highlighter, StickyNote, Tag as TagIcon } from "lucide-react";
import { errorText, showToast } from "aervorn-ui";
import { ignoreDuplicates, keepDuplicate, type DupGroup, type Folder, type Link } from "./links";

/** Lien suggéré : celui qui porte le plus d'informations (archive, surlignages, tags, note, dossier), sinon le plus ancien */
function suggested(links: Link[]): number {
  const score = (l: Link) => (l.archived ? 4 : 0) + l.highlights * 3 + l.tags.length + (l.note ? 2 : 0) + (l.folderId !== null ? 1 : 0);
  return [...links].sort((a, b) => score(b) - score(a) || a.addedAt - b.addedAt)[0].id;
}

export function DuplicatesScreen({ groups, folders, onOpen }: { groups: DupGroup[]; folders: Folder[]; onOpen: (link: Link) => void }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const date = (s: number) => new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short", year: "numeric" }).format(new Date(s * 1000));
  const folderName = (id: number | null) => folders.find((f) => f.id === id)?.name;

  const keep = async (g: DupGroup, id: number) => {
    setBusy(g.key);
    try {
      await keepDuplicate(
        id,
        g.links.map((l) => l.id).filter((x) => x !== id),
      );
      showToast(t("duplicates.kept", { count: g.links.length - 1 }));
    } catch (e) {
      showToast(errorText(e));
    }
    setBusy(null);
  };

  const ignore = async (g: DupGroup) => {
    setBusy(g.key);
    try {
      await ignoreDuplicates(g.key);
    } catch (e) {
      showToast(errorText(e));
    }
    setBusy(null);
  };

  if (groups.length === 0) {
    return (
      <div className="reader-empty">
        <strong>{t("duplicates.none")}</strong>
        <span>{t("duplicates.noneHint")}</span>
      </div>
    );
  }

  return (
    <div className="dup-screen">
      <p className="dup-intro">{t("duplicates.intro")}</p>
      {groups.map((g) => {
        const best = suggested(g.links);
        return (
          <section key={g.key} className="dup-group">
            <div className="dup-head">
              <strong>{t("duplicates.group", { count: g.links.length })}</strong>
              <button className="button" disabled={busy === g.key} onClick={() => void ignore(g)}>
                {t("duplicates.ignore")}
              </button>
            </div>
            <ul>
              {g.links.map((l) => (
                <li key={l.id} className="dup-row">
                  <button className="dup-main" onClick={() => onOpen(l)}>
                    <span className="dup-title">
                      {l.title}
                      {l.id === best && <span className="chip status success">{t("duplicates.suggested")}</span>}
                    </span>
                    <span className="dup-url">{l.url}</span>
                    <span className="dup-meta">
                      <span>{t("duplicates.added", { date: date(l.addedAt) })}</span>
                      {folderName(l.folderId) && (
                        <span>
                          <FolderIcon size={12} strokeWidth={1.75} /> {folderName(l.folderId)}
                        </span>
                      )}
                      {l.tags.length > 0 && (
                        <span>
                          <TagIcon size={12} strokeWidth={1.75} /> {l.tags.join(", ")}
                        </span>
                      )}
                      {l.note && (
                        <span>
                          <StickyNote size={12} strokeWidth={1.75} /> {t("duplicates.note")}
                        </span>
                      )}
                      {l.archived && (
                        <span>
                          <Archive size={12} strokeWidth={1.75} /> {t("links.archived")}
                        </span>
                      )}
                      {l.highlights > 0 && (
                        <span>
                          <Highlighter size={12} strokeWidth={1.75} /> {l.highlights}
                        </span>
                      )}
                    </span>
                  </button>
                  <button className={`button${l.id === best ? " primary" : ""}`} disabled={busy === g.key} onClick={() => void keep(g, l.id)}>
                    <Check size={14} strokeWidth={1.75} />
                    {t("duplicates.keep")}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
