import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { errorText, showToast } from "aervorn-ui";
import { setLinkNote, type Link } from "./links";

/** Note personnelle d'un lien, enregistrée quand on quitte le champ. */
export function NoteBox({ link }: { link: Link }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(link.note ?? "");

  useEffect(() => setDraft(link.note ?? ""), [link.id, link.note]);

  const save = async () => {
    if (draft.trim() === (link.note ?? "")) return;
    try {
      await setLinkNote(link.id, draft.trim() || null);
    } catch (e) {
      showToast(errorText(e));
    }
  };

  return (
    <textarea
      className="note-box"
      rows={Math.max(2, draft.split("\n").length)}
      value={draft}
      placeholder={t("note.placeholder")}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void save()}
    />
  );
}
