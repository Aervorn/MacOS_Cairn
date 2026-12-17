import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";

// Les appels à la vue web sont faits les uns après les autres, dans l'ordre
let chain: Promise<unknown> = Promise.resolve();
const enqueue = (task: () => Promise<unknown>) => {
  chain = chain.then(task, task).catch(() => undefined);
};

/** Page réelle du site, affichée dans la zone de lecture (vue web native posée sur cet emplacement). */
export function LiveView({ url }: { url: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const bounds = () => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    enqueue(() => invoke("live_open", { url, ...bounds() }));
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => enqueue(() => invoke("live_bounds", bounds())));
    };
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    window.addEventListener("resize", sync);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", sync);
      enqueue(() => invoke("live_close"));
    };
  }, [url]);

  return <div ref={ref} className="live-view" />;
}
