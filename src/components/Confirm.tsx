import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** A themed, keyboard-friendly dialog (Escape closes, focus moves in and back), replacing the browser's window.confirm. */
export function Dialog({ title, children, onClose, actions }: { title: string; children: ReactNode; onClose: () => void; actions: ReactNode }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("input, select, button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus(); };
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title} ref={box}>
        <h2>{title}</h2>
        {children}
        <div className="row end">{actions}<button className="ghost" onClick={onClose}>{t("common.close")}</button></div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, text, confirmLabel, danger, onConfirm, onClose }: {
  title: string; text?: string; confirmLabel: string; danger?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Dialog title={title} onClose={onClose} actions={<button className={danger ? "danger-fill" : ""} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</button>}>
      {text && <p>{text}</p>}
    </Dialog>
  );
}
