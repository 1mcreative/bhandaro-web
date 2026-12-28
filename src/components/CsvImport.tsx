import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { importCsv, ApiError, type ImportResult } from "../api";
import { isUnclear } from "../pending";
import { ErrorNote } from "./ui";
import { useToast } from "./Toast";

/** The file whose import got no clear answer. Kept above the page, so sending the same file again cannot add its rows twice. */
let unanswered: { text: string; key: string } | null = null;

type RowError = { line: number; field: string; code: string };

/** Pick a CSV, see what would happen (dry run), then import. One bad row stops the whole file, so nothing is half-imported. */
export default function CsvImport() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const clear = () => { setText(null); setPreview(null); setRowErrors([]); setError(null); };
  const reset = () => { clear(); if (file.current) file.current.value = ""; };

  async function run(csv: string, dry: boolean) {
    setBusy(true); setError(null); setRowErrors([]);
    try {
      if (!dry && unanswered?.text !== csv) unanswered = { text: csv, key: crypto.randomUUID() };
      const r = await importCsv(csv, dry, unanswered?.key ?? "");
      if (dry) { setPreview(r); setRowErrors(r.errors as RowError[]); return; }
      toast({ text: t("items.importDone", { created: r.created, updated: r.updated }) });
      ["items", "levels", "movements", "low", "categories"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      unanswered = null;
      reset();
    } catch (e) {
      if (!dry && !isUnclear(e)) unanswered = null;
      if (e instanceof ApiError && e.code === "IMPORT_INVALID") setRowErrors((e.params.errors as RowError[]) ?? []);
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function pick(f: File | undefined) {
    clear(); // keeps the chosen file name on screen
    if (!f) return;
    const csv = await f.text(); // browsers decode as UTF-8; the server also strips an Excel BOM
    setText(csv);
    await run(csv, true);
  }

  return (
    <details className="card">
      <summary>{t("items.import")}</summary>
      <p className="muted">{t("items.importHint")}</p>
      <input ref={file} type="file" accept=".csv,text/csv" disabled={busy} onClick={(e) => { e.currentTarget.value = ""; /* picking the same, corrected file again must count as a change */ }} onChange={(e) => pick(e.target.files?.[0])} aria-label={t("items.import")} />
      {preview && rowErrors.length === 0 && (
        <div className="note ok" role="status" style={{ marginTop: 12 }}>
          <strong>{t("items.importPreviewTitle")}</strong>
          <div>{t("items.importSummary", { created: preview.created, updated: preview.updated })}</div>
          {preview.openingStock > 0 && <div>{t("items.importOpening", { n: preview.openingStock })}</div>}
          {preview.categoriesCreated > 0 && <div>{t("items.importCategories", { n: preview.categoriesCreated })}</div>}
          {preview.openingStockSkipped > 0 && <div>{t("items.importSkipped", { n: preview.openingStockSkipped })}</div>}
        </div>
      )}
      {!!preview?.ignoredColumns?.length && ( /* missing when the server is older than this page */
        <p className="note error" role="alert" style={{ marginTop: 12 }}>{t("items.importIgnored", { columns: preview.ignoredColumns.join(", ") })}</p>
      )}
      {rowErrors.length > 0 && (
        <div className="note error" style={{ marginTop: 12 }}>
          <strong>{t("items.importProblems")}</strong>
          <ul>{rowErrors.slice(0, 50).map((r, i) => (
            <li key={i}>{t("items.line", { line: r.line })}: {t(`import.rowErrors.${r.code}`, { field: r.field, defaultValue: r.code })}</li>
          ))}</ul>
        </div>
      )}
      {rowErrors.length === 0 && <ErrorNote error={error} />}
      {text !== null && preview && rowErrors.length === 0 && (
        <div className="row" style={{ marginTop: 12 }}>
          <button disabled={busy} onClick={() => run(text, false)}>{busy ? t("common.saving") : t("items.importConfirm")}</button>
          <button className="ghost" onClick={reset}>{t("common.cancel")}</button>
        </div>
      )}
    </details>
  );
}
