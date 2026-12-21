import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type Toast = { id: number; text: string; kind: "ok" | "error"; action?: { label: string; run: () => void } };
type Show = (t: { text: string; kind?: "ok" | "error"; action?: Toast["action"]; ms?: number }) => void;

const Ctx = createContext<Show>(() => {});
export const useToast = () => useContext(Ctx);

/** Messages that appear at the bottom, announced to screen readers, with an optional action (Undo). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setItems((l) => l.filter((x) => x.id !== id));
  }, []);

  const show = useCallback<Show>(({ text, kind = "ok", action, ms }) => {
    const id = next.current++;
    setItems((l) => [...l.slice(-2), { id, text, kind, action }]);
    // errors stay a bit longer; an Undo stays long enough to be reached
    timers.current.set(id, window.setTimeout(() => dismiss(id), ms ?? (action ? 10000 : kind === "error" ? 8000 : 4000)));
  }, [dismiss]);

  useEffect(() => () => timers.current.forEach((h) => window.clearTimeout(h)), []);

  return (
    <Ctx.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((x) => (
          <div key={x.id} className={`toast ${x.kind}`}>
            <span>{x.text}</span>
            {x.action && <button className="ghost" onClick={() => { x.action!.run(); dismiss(x.id); }}>{x.action.label}</button>}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}
