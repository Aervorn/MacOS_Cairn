import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Tags, Trash2 } from "lucide-react";
import { errorText } from "aervorn-ui";
import { createTag, deleteTag, updateTag, type Tag } from "./links";
import { Swatches } from "./Swatches";

type Editing = { tag: Tag | null };

/** Gestionnaire de tags : créer, renommer, colorer et supprimer. */
export function TagsScreen({ tags, onChanged }: { tags: Tag[]; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [toDelete, setToDelete] = useState<Tag | null>(null);

  const start = (tag: Tag | null) => {
    setEditing({ tag });
    setName(tag?.name ?? "");
    setColor(tag?.color ?? null);
    setError("");
  };

  const save = async () => {
    if (!editing) return;
    try {
      if (editing.tag) await updateTag(editing.tag.id, name, color);
      else await createTag(name, color);
      setEditing(null);
      await onChanged();
    } catch (e) {
      const code = errorText(e);
      setError(code === "exists" ? t("tags.exists") : code === "empty_name" ? t("folders.emptyName") : code);
    }
  };

  const remove = async (tag: Tag) => {
    setToDelete(null);
    try {
      await deleteTag(tag.id);
      await onChanged();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="tag-manager">
      <div className="tag-manager-head">
        <p className="setting-hint">{t("tags.hint")}</p>
        <button className="button primary" onClick={() => start(null)}>
          <Plus size={14} strokeWidth={1.75} />
          {t("tags.new")}
        </button>
      </div>

      {tags.length === 0 ? (
        <div className="empty">
          <Tags size={28} strokeWidth={1.5} />
          <strong>{t("tags.empty")}</strong>
          <span>{t("tags.emptyHint")}</span>
        </div>
      ) : (
        <ul className="tag-list">
          {tags.map((x) => (
            <li key={x.id} className="tag-row">
              <span className={`chip tag${x.color === null ? "" : ` pal-bg-${x.color}`}`}>#{x.name}</span>
              <span className="tag-count">{t("tags.links", { count: x.count })}</span>
              <div className="tag-actions">
                <button className="icon-button" title={t("tags.edit")} onClick={() => start(x)}>
                  <Pencil size={14} strokeWidth={1.75} />
                </button>
                <button className="icon-button" title={t("tags.delete")} onClick={() => setToDelete(x)}>
                  <Trash2 size={14} strokeWidth={1.75} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <div className="backdrop" onClick={() => setEditing(null)}>
          <form
            className="dialog"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <h3>{editing.tag ? t("tags.edit") : t("tags.new")}</h3>
            <label className="field">
              <span>{t("folders.name")}</span>
              <input className="text-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="field">
              <span>{t("tags.color")}</span>
              <Swatches value={color} onChange={setColor} />
            </div>
            <div className="field">
              <span>{t("tags.preview")}</span>
              <span className={`chip tag preview${color === null ? "" : ` pal-bg-${color}`}`}>#{name.trim().replace(/^#+/, "") || t("tags.sample")}</span>
            </div>
            {error && <p className="error-text">{error}</p>}
            <div className="dialog-actions">
              <button className="button" type="button" onClick={() => setEditing(null)}>
                {t("links.cancel")}
              </button>
              <button className="button primary" type="submit" disabled={!name.trim()}>
                {t("folders.save")}
              </button>
            </div>
          </form>
        </div>
      )}

      {toDelete && (
        <div className="backdrop" onClick={() => setToDelete(null)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h3>{t("tags.deleteTitle")}</h3>
            <p>{t("tags.deleteText", { name: toDelete.name, count: toDelete.count })}</p>
            <div className="dialog-actions">
              <button className="button" onClick={() => setToDelete(null)}>
                {t("links.cancel")}
              </button>
              <button className="button danger" onClick={() => void remove(toDelete)}>
                {t("links.delete")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
