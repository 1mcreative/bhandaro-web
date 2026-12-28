import { useState } from "react";
import { useTranslation } from "react-i18next";

/** Password field with a show/hide button (fewer typos on phones) and a counter against the 10-character minimum. */
export function PasswordInput({ id, value, onChange, autoComplete, min = 10 }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string; min?: number }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <>
      <div className="pw">
        <input id={id} type={shown ? "text" : "password"} autoComplete={autoComplete} value={value} onChange={(e) => onChange(e.target.value)} required minLength={min} maxLength={128} />
        <button type="button" className="ghost" onClick={() => setShown((s) => !s)} aria-pressed={shown}>{shown ? t("common.hidePassword") : t("common.showPassword")}</button>
      </div>
      {value.length > 0 && value.length < min && min > 1 && <small className="muted" aria-live="polite">{t("auth.passwordCount", { n: value.length })}</small>}
    </>
  );
}
