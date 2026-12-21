import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorMessage } from "../errors";
import { intlLocale } from "../i18n";

export function ErrorNote({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return error ? <p role="alert" className="note error">{errorMessage(t, error)}</p> : null;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

export function useNumber() {
  const { i18n } = useTranslation();
  return (n: number | null | undefined) => (n == null ? "" : new Intl.NumberFormat(intlLocale(i18n.language), { maximumFractionDigits: 3 }).format(n));
}

export function useDateTime() {
  const { i18n } = useTranslation();
  return (iso: string) => new Date(iso).toLocaleString(intlLocale(i18n.language), { dateStyle: "short", timeStyle: "short" });
}

/** Unit label in the user's language; unknown (free-text) units are shown as typed. */
export function useUnit() {
  const { t } = useTranslation();
  return (u: string) => t(`units.${u}`, { defaultValue: u });
}
