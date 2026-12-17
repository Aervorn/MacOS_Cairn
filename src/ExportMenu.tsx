import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Download, FileText, Printer } from "lucide-react";
import { showToast } from "aervorn-ui";
import { exportMarkdown, exportPdf } from "./exportArticle";
import type { Link } from "./links";

/** Menu « Exporter » de la lecture d'un article : Markdown ou PDF. */
export function ExportMenu({ link }: { link: Link }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  const run = async (job: () => Promise<unknown>, done?: string) => {
    setOpen(false);
    try {
      const ok = await job();
      if (done && ok !== false) showToast(done);
    } catch {
      showToast(t("export.failed"));
    }
  };
  return (
    <div className="display-menu" ref={root}>
      <button className="button" disabled={!link.archived || !!link.fileKind} title={link.archived ? undefined : t("export.needArchive")} onClick={() => setOpen(!open)}>
        <Download size={14} strokeWidth={1.75} />
        {t("export.title")}
      </button>
      {open && (
        <div className="display-panel export-panel">
          <button className="export-item" onClick={() => void run(() => exportMarkdown(link), t("export.saved"))}>
            <FileText size={14} strokeWidth={1.75} />
            {t("export.markdown")}
          </button>
          <button className="export-item" onClick={() => void run(() => exportPdf(link), t("export.saved"))}>
            <Printer size={14} strokeWidth={1.75} />
            {t("export.pdf")}
          </button>
        </div>
      )}
    </div>
  );
}
