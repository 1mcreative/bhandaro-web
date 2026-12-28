import { isUnclear } from "../pending";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { allItems, api, ApiError, call } from "../api";
import type { components } from "../api-types";
import { UNITS } from "../units";
import { ErrorNote, Field, useUnit } from "./ui";
import { useToast } from "./Toast";

type Location = components["schemas"]["Location"];
/** Same shape as the server's own codes. Made here so that sending the form again cannot create the item twice. */
const newSku = () => "I-" + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
const QTY = /^\d{1,12}(\.\d{1,3})?$/;

/**
 * The very first screen: one short form that creates the item and its opening stock. If a step fails the form can be sent again
 * and carries on from where it stopped (nothing is created twice, and the stock change keeps one retry key).
 */
export default function FirstRun({ locations }: { locations: Location[] }) {
  const { t } = useTranslation();
  const unitLabel = useUnit();
  const toast = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("kg");
  const [qty, setQty] = useState("");
  const [place, setPlace] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const done = useRef<{ loc?: string; item?: components["schemas"]["Item"] }>({});
  const key = useRef(crypto.randomUUID());
  const sku = useRef(newSku());
  const [locked, setLocked] = useState({ item: false, qty: false }); // what may already be on the server must not be edited

  const qtyOk = qty === "" || (QTY.test(qty) && Number(qty) > 0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!qtyOk) return;
    setBusy(true);
    setError(null);
    try {
      done.current.loc ??= locations[0]?.id ?? (await call(api.POST("/locations", { body: { name: place.trim() || "Main store" } }))).id;
      done.current.item ??= await call(api.POST("/items", { body: { name: name.trim(), unit, sku: sku.current } })).catch(async (e) => {
        const mine = e instanceof ApiError && e.code === "SKU_TAKEN" ? (await allItems()).find((i) => i.sku === sku.current) : undefined;
        if (!mine) throw e;
        return mine; // an earlier try did create it; only the reply was lost
      });
      if (qty !== "") {
        await call(api.POST("/stock/movements", {
          params: { header: { "Idempotency-Key": key.current } },
          body: { itemId: done.current.item.id, locationId: done.current.loc, delta: Number(qty), reason: "RECEIVE" },
        }));
      }
      toast({ text: t("firstRun.added", { name: name.trim() }) });
      ["items", "locations", "levels", "movements", "low"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (err) {
      setError(err);
      setLocked({ item: !!done.current.item || isUnclear(err), qty: !!done.current.item && isUnclear(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card grid" onSubmit={submit}>
      <h2>{t("firstRun.title")}</h2>
      <p className="muted" style={{ gridColumn: "1 / -1", margin: 0 }}>{t("firstRun.intro")}</p>
      <Field label={t("firstRun.name")}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("firstRun.namePlaceholder")} required maxLength={200} readOnly={locked.item} autoFocus />
      </Field>
      <Field label={t("firstRun.unit")}>
        <select value={unit} disabled={locked.item} onChange={(e) => setUnit(e.target.value)}>{UNITS.map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}</select>
      </Field>
      <Field label={t("firstRun.quantity")}>
        <input type="number" inputMode="decimal" min="0" step="0.001" readOnly={locked.qty} value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      {locations.length === 0 && (
        <Field label={t("firstRun.place")}>
          <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder={t("firstRun.placePlaceholder")} maxLength={100} />
        </Field>
      )}
      <ErrorNote error={error} />
      <button type="submit" disabled={busy || !name.trim() || !qtyOk}>{busy ? t("common.saving") : t("firstRun.submit")}</button>
    </form>
  );
}
