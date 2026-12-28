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
import UnitPicker from "../components/UnitPicker";
import { UNITS } from "../units";

type Item = components["schemas"]["Item"];
type Draft = { sku: string; name: string; unit: string; barcode: string; low: string; category: string; alts: Alt[] };
type Alt = { id: number; unit: string; factor: string };
const EMPTY: Draft = { sku: "", name: "", unit: "pcs", barcode: "", low: "", category: "", alts: [] };
let nextAlt = 0; // a stable key per row, so removing one does not mix up the others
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
  const [form, setForm] = useState(0); // a new number starts the form afresh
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
        lowStockThreshold: draft.low === "" ? null : Number(draft.low), categoryId,
        altUnits: draft.alts.map((a) => ({ unit: a.unit.trim(), factor: Number(a.factor) })) };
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

  function cancel() { setEditing(null); setDraft(EMPTY); setNewCategory(""); setForm((n) => n + 1); }
  function edit(i: Item) {
    setEditing(i);
    setForm((n) => n + 1);
    setDraft({ sku: i.sku, name: i.name, unit: i.unit, barcode: i.barcode ?? "", low: i.lowStockThreshold == null ? "" : String(i.lowStockThreshold), category: i.categoryId ?? "",
      alts: (i.altUnits ?? []).map((a) => ({ id: nextAlt++, unit: a.unit, factor: String(a.factor) })) });
    window.scrollTo({ top: 0 });
  }
  const setAlt = (id: number, change: Partial<Alt>) => setDraft((d) => ({ ...d, alts: d.alts.map((a) => (a.id === id ? { ...a, ...change } : a)) }));
  const set = (k: Exclude<keyof Draft, "alts">) => (e: { target: { value: string } }) => {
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
        <form key={form} className="card grid" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
          <h2>{editing ? t("items.edit") : t("items.new")}</h2>
          <Field label={t("common.name")}><input value={draft.name} onChange={set("name")} required maxLength={200} /></Field>
          <Field label={t("items.unit")}>
            <UnitPicker label={t("items.unit")} value={draft.unit} onChange={(unit) => setDraft((d) => ({ ...d, unit }))} />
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
          <details style={{ gridColumn: "1 / -1" }} open={!!editing?.altUnits?.length}>
            <summary>{t("items.altUnits")}</summary>
            <div className="stack">
              <small className="muted">{t("items.altUnitsHint", { unit: unitLabel(draft.unit) })}</small>
              {draft.alts.map((a) => (
                <div className="row" key={a.id}>
                  <UnitPicker label={t("items.altUnitName")} value={a.unit} onChange={(unit) => setAlt(a.id, { unit })} />
                  <span aria-hidden="true">=</span>
                  <input type="number" min="0.000001" step="0.000001" inputMode="decimal" required style={{ width: 90 }} aria-label={t("items.altUnitFactor", { unit: unitLabel(draft.unit) })}
                    value={a.factor} onChange={(e) => setAlt(a.id, { factor: e.target.value })} />
                  <span>{unitLabel(draft.unit)}</span>
                  <button type="button" className="ghost" aria-label={t("items.altUnitRemove", { unit: unitLabel(a.unit) })} onClick={() => setDraft((d) => ({ ...d, alts: d.alts.filter((x) => x.id !== a.id) }))}>×</button>
                </div>
              ))}
              {draft.alts.length < 10 && <div className="row"><button type="button" className="ghost" onClick={() => setDraft((d) => ({ ...d, alts: [...d.alts, {
                id: nextAlt++, factor: "", unit: ["bag", "box", "packet", ...UNITS].find((u) => u !== d.unit && !d.alts.some((a) => a.unit === u)) ?? "" }] }))}>{t("items.altUnitAdd")}</button></div>}
            </div>
          </details>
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
                <small className="muted">{i.sku} · {unitLabel(i.unit)}{i.categoryId && catName.get(i.categoryId) ? ` · ${catName.get(i.categoryId)}` : ""}{i.lowStockThreshold != null ? ` · ${t("items.lowStock")}: ${num(i.lowStockThreshold)}` : ""}{(i.altUnits ?? []).map((a) => ` · 1 ${unitLabel(a.unit)} = ${num(a.factor, 6)} ${unitLabel(i.unit)}`)}</small>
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
