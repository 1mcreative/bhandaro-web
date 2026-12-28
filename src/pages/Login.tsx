import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { serverAwake } from "../api";
import { useAuth } from "../auth";
import { PasswordInput } from "../components/PasswordInput";
import { ErrorNote, Field } from "../components/ui";
import { LANGUAGES, setLanguage } from "../i18n";

export default function Login() {
  const { t, i18n } = useTranslation();
  const { login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">(location.hash === "#/register" ? "register" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [business, setBusiness] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    const slow = setTimeout(() => setWaking(true), 2500);
    serverAwake(stop.signal).then(() => {
      clearTimeout(slow);
      if (!stop.signal.aborted) setWaking(false);
    });
    return () => {
      clearTimeout(slow);
      stop.abort();
    };
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") await login(email, password);
      else await register(business, email, password, i18n.language);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="narrow">
      <h1>{t("app.name")}</h1>
      <p className="muted">{t("app.tagline")}</p>
      <form onSubmit={submit} className="card stack">
        <h2>{mode === "login" ? t("auth.loginTitle") : t("auth.registerTitle")}</h2>
        {mode === "register" && (
          <Field label={t("auth.businessName")}>
            <input value={business} onChange={(e) => setBusiness(e.target.value)} required maxLength={100} />
          </Field>
        )}
        <Field label={t("auth.email")}>
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </Field>
        <Field label={t("auth.password")} htmlFor="login-password" hint={mode === "register" ? t("auth.passwordHint") : undefined}>
          <PasswordInput id="login-password" value={password} onChange={setPassword} autoComplete={mode === "login" ? "current-password" : "new-password"} min={mode === "register" ? 10 : 1} />
        </Field>
        <ErrorNote error={error} />
        {waking && <p className="note" role="status">{t("auth.waking")}</p>}
        <button type="submit" disabled={busy || waking}>{busy ? t("common.saving") : mode === "login" ? t("auth.signIn") : t("auth.createAccount")}</button>
        <button type="button" className="link" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(null); }}>
          {mode === "login" ? t("auth.noAccount") : t("auth.haveAccount")}
        </button>
        <p className="muted small">{t("auth.sessionNote")}</p>
      </form>
      <label className="inline">
        <span>{t("common.language")}</span>
        <select value={i18n.language} onChange={(e) => setLanguage(e.target.value)}>
          {Object.entries(LANGUAGES).map(([code, name]) => (<option key={code} value={code}>{name}</option>))}
        </select>
      </label>
    </main>
  );
}
