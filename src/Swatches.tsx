import { useTranslation } from "react-i18next";

export const PALETTE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** Rangée de pastilles pour choisir une couleur de la palette (ou aucune). */
export function Swatches({ value, onChange }: { value: number | null; onChange: (color: number | null) => void }) {
  const { t } = useTranslation();
  return (
    <div className="swatches" role="radiogroup" aria-label={t("colors.label")}>
      <button type="button" role="radio" aria-checked={value === null} className={`swatch none${value === null ? " on" : ""}`} title={t("colors.none")} onClick={() => onChange(null)} />
      {PALETTE.map((i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} className={`swatch s-${i}${value === i ? " on" : ""}`} title={t(`colors.c${i}`)} onClick={() => onChange(i)} />
      ))}
    </div>
  );
}
