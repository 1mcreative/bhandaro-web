import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { allItems, api, call, downloadCsv } from "../api";
import type { components } from "../api-types";
import { useAuth } from "../auth";
import { ConfirmDialog } from "../components/Confirm";
import CsvImport from "../components/CsvImport";
import { useToast } from "../components/Toast";
import { ErrorNote, Field, useNumber, useUnit } from "../components/ui";
import { errorMessage } from "../errors";
import { UNITS } from "../units";

type Item = components["schemas"]["Item"];
type Draft = { sku: string; name: string; unit: string; barcode: string; low: string; category: string };
const EMPTY: Draft = { sku: "", name: "", unit: "pcs", barcode: "", low: "", category: "" };
const NEW_CATEGORY = "__new__";

export default function Items() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const num = useNumber();
  const unitLabel = useUnit();
  const toast = useToast();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Item | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [newCategory, setNewCategory] = useState("");
  const [custom, setCustom] = useState(false); // unit typed by hand
  const [asking, setAsking] = useState<Item | null>(null);
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: ["items"], queryFn: allItems });
  const cats = useQuery({ queryKey: ["categories"], queryFn: () => call(api.GET("/categories")) });
  const catName = new Map((cats.data ?? []).map((c) => [c.id, c.name]));

  const save = useMutation({
    mutationFn: async () => {
      let categoryId: string | null = draft.category || null;
      if (draft.category === NEW_CATEGORY) {
        const made = await call(api.POST("/categories", { body: { name: newCategory.trim() } }));
        categoryId = made.id;
        setDraft((d) => ({ ...d, category: made.id })); // if saving the item fails, the retry must not create it again
        await qc.invalidateQueries({ queryKey: ["categories"] });
      }
      const body = { sku: draft.sku.trim() || null, name: draft.name.trim(), unit: draft.unit.trim(), barcode: draft.barcode.trim() || null,
        lowStockThreshold: draft.low === "" ? null : Number(draft.low), categoryId };
      return editing
        ? call(api.PUT("/items/{id}", { params: { path: { id: editing.id } }, body }))
        : call(api.POST("/items", { body }));
    },
    onSuccess: (it) => {
      toast({ text: t("items.added", { name: it.name }) });
      cancel();
      qc.invalidateQueries({ queryKey: ["items"] });
      qc.invalidateQueries({ queryKey: ["categories"] });
    },
  });
  const remove = useMutation({
    mutationFn: (i: Item) => call(api.DELETE("/items/{id}", { params: { path: { id: i.id } } })).then(() => i),
    onSuccess: (i) => { toast({ text: t("items.deleted", { name: i.name }) }); qc.invalidateQueries({ queryKey: ["items"] }); },
  });

  function cancel() { setEditing(null); setDraft(EMPTY); setNewCategory(""); setCustom(false); }
  function edit(i: Item) {
    setEditing(i);
    setCustom(!(UNITS as readonly string[]).includes(i.unit));
    setDraft({ sku: i.sku, name: i.name, unit: i.unit, barcode: i.barcode ?? "", low: i.lowStockThreshold == null ? "" : String(i.lowStockThreshold), category: i.categoryId ?? "" });
    window.scrollTo({ top: 0 });
  }
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => {
    const v = e.target.value;
    setDraft((d) => ({ ...d, [k]: v })); // functional update: never overwrite a concurrent edit with a stale copy
  };
  const write = can("inventory.write");
  const needle = q.trim().toLowerCase();
  const shown = (list.data ?? []).filter((i) => !needle || i.name.toLowerCase().includes(needle) || i.sku.toLowerCase().includes(needle) || (i.barcode ?? "").toLowerCase().includes(needle));
  const fail = async (f: () => Promise<void>) => { try { await f(); } catch (e) { toast({ text: errorMessage(t, e), kind: "error" }); } };

  return (
    <>
      <h1>{t("items.title")}</h1>
      {write && (
        <form className="card grid" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
          <h2>{editing ? t("items.edit") : t("items.new")}</h2>
          <Field label={t("common.name")}><input value={draft.name} onChange={set("name")} required maxLength={200} /></Field>
          <Field label={t("items.unit")}>
            <select value={custom ? "__other__" : draft.unit} onChange={(e) => {
              if (e.target.value === "__other__") { setCustom(true); setDraft((d) => ({ ...d, unit: "" })); } else { setCustom(false); set("unit")(e); }
            }}>
              {UNITS.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
              <option value="__other__">{t("units.other")}</option>
            </select>
            {custom && <input aria-label={t("items.unit")} value={draft.unit} onChange={set("unit")} required maxLength={16} />}
          </Field>
          <Field label={t("items.category")}>
            <select value={draft.category} onChange={set("category")}>
              <option value="">{t("items.noCategory")}</option>
              {(cats.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={NEW_CATEGORY}>{t("items.newCategory")}</option>
            </select>
            {draft.category === NEW_CATEGORY && <input aria-label={t("items.newCategoryName")} placeholder={t("items.newCategoryName")} value={newCategory} onChange={(e) => setNewCategory(e.target.value)} required maxLength={100} />}
          </Field>
          <Field label={t("items.lowStock")} hint={t("items.lowStockHint")}>
            <input type="number" min="0" step="0.001" inputMode="decimal" value={draft.low} onChange={set("low")} />
          </Field>
          <details style={{ gridColumn: "1 / -1" }}>
            <summary>{t("items.moreDetails")}</summary>
            <div className="grid">
              <Field label={`${t("items.code")} (${t("common.optional")})`} hint={t("items.codeHint")}><input value={draft.sku} onChange={set("sku")} maxLength={64} /></Field>
              <Field label={t("items.barcode")}><input value={draft.barcode} onChange={set("barcode")} maxLength={64} /></Field>
            </div>
          </details>
          <ErrorNote error={save.error} />
          <div className="row">
            <button type="submit" disabled={save.isPending}>{save.isPending ? t("common.saving") : t("common.save")}</button>
            {editing && <button type="button" className="ghost" onClick={cancel}>{t("common.cancel")}</button>}
          </div>
        </form>
      )}
      {write && <CsvImport />}
      <div className="row">
        <button className="ghost" onClick={() => fail(() => downloadCsv("/export/items.csv", "items.csv"))}>{t("items.export")}</button>
        <button className="ghost" onClick={() => fail(() => downloadCsv("/export/movements.csv", "stock-history.csv"))}>{t("items.exportHistory")}</button>
      </div>
      <div className="searchbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("items.searchPlaceholder")} aria-label={t("common.search")} style={{ width: "100%" }} />
      </div>
      <ErrorNote error={list.error ?? remove.error} />
      {list.isPending ? <p>{t("common.loading")}</p> : shown.length === 0 ? <p className="muted">{t("common.empty")}</p> : (
        <ul className="cards">{shown.slice(0, 200).map((i) => (
          <li key={i.id} className="item-card">
            <div className="item-top">
              <div>
                <div className="item-name">{i.name}</div>
                <small className="muted">{i.sku} · {unitLabel(i.unit)}{i.categoryId && catName.get(i.categoryId) ? ` · ${catName.get(i.categoryId)}` : ""}{i.lowStockThreshold != null ? ` · ${t("items.lowStock")}: ${num(i.lowStockThreshold)}` : ""}</small>
              </div>
              {write && <div className="row">
                <button className="ghost" onClick={() => edit(i)}>{t("common.edit")}</button>
                <button className="ghost danger" onClick={() => setAsking(i)}>{t("common.delete")}</button>
              </div>}
            </div>
          </li>))}
        </ul>
      )}
      {shown.length > 200 && <p className="muted">{t("common.showingSome", { n: num(200), total: num(shown.length) })}</p>}
      {asking && (
        <ConfirmDialog title={t("common.confirmDelete", { name: asking.name })} confirmLabel={t("common.delete")} danger
          onConfirm={() => remove.mutate(asking)} onClose={() => setAsking(null)} />
      )}
    </>
  );
}
