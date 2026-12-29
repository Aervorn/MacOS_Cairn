import { useEffect, useRef } from "react";

/* Saisies en cours (note, annotation, titre) : enregistrées avant que Cairn se relance pour une mise à jour. */

const savers = new Set<() => Promise<void>>();

/** Déclare une saisie. `save` l'enregistre si elle a changé, et lève une erreur en cas d'échec. */
export function useDraft(save: () => Promise<void>) {
  const latest = useRef(save);
  latest.current = save;
  useEffect(() => {
    const saver = () => latest.current();
    savers.add(saver);
    return () => void savers.delete(saver);
  }, []);
}

export const saveDrafts = async () => {
  for (const save of [...savers]) await save();
};
