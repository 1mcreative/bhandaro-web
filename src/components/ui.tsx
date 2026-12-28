import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorMessage } from "../errors";
import { intlLocale } from "../i18n";

export function ErrorNote({ error }: { error: unknown }) {
  const { t } = useTranslation();
  return error ? <p role="alert" className="note error">{errorMessage(t, error)}</p> : null;
}

/** Pass `htmlFor` when the control has buttons beside the input: a wrapping label would click the first button when tapped. */
export function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: ReactNode }) {
  if (htmlFor) return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <small className="muted">{hint}</small>}
    </div>
  );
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
  return (n: number | null | undefined, decimals = 3) => (n == null ? "" : new Intl.NumberFormat(intlLocale(i18n.language), { maximumFractionDigits: decimals }).format(n));
}

export function useDateTime() {
  const { i18n } = useTranslation();
  return (iso: string) => new Date(iso).toLocaleString(intlLocale(i18n.language), { dateStyle: "short", timeStyle: "short" });
}

/** A plain calendar date such as an expiry ("2027-01-31"): shown as that day whatever the timezone. */
export function useDay() {
  const { i18n } = useTranslation();
  return (d: string) => new Date(d).toLocaleDateString(intlLocale(i18n.language), { dateStyle: "medium", timeZone: "UTC" });
}

/** Unit label in the user's language; unknown (free-text) units are shown as typed. */
export function useUnit() {
  const { t } = useTranslation();
  return (u: string) => t(`units.${u}`, { defaultValue: u });
}
