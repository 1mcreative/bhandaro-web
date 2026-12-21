import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type MutableRefObject } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, call } from "../api";
import type { components } from "../api-types";
import { ErrorNote, Field, useNumber, useUnit } from "./ui";

type Item = components["schemas"]["Item"];
type Location = components["schemas"]["Location"];
type Movement = components["schemas"]["Movement"];
export type Mode = "RECEIVE" | "SALE" | "WASTE" | "ADJUST";
export type Pending = { fp: string; key: string } | null;

const QTY = /^-?\d{1,12}(\.\d{1,3})?$/; // the API's rule: up to 3 decimals, no exponent forms

/** Last place used, so a shop with several stores is not asked every time. */
const LAST = "bhandaro.lastLocation";
const remembered = () => { try { return localStorage.getItem(LAST); } catch { return null; } };

/**
 * The fast path for one change. The retry key belongs to the *change* (item|place|reason|quantity) and lives on the page (`pending`),
 * so closing and reopening the panel after a timeout still retries the same change with the same key: it cannot be counted twice.
 */
export default function QuickMove({ item, locations, byLoc, mode, pending, onClose, onDone }: {
  item: Item; locations: Location[]; byLoc: Map<string, number>; mode: Mode; pending: MutableRefObject<Pending>;
  onClose: () => void; onDone: (m: Movement, delta: number) => void;
}) {
  const { t } = useTranslation();
  const num = useNumber();
  const unitLabel = useUnit();
  const [qty, setQty] = useState(mode === "ADJUST" ? "" : "1");
  const [loc, setLoc] = useState(() => {
    const ids = locations.map((l) => l.id);
    const last = remembered();
    if (last && ids.includes(last)) return last;
    if (mode === "SALE" || mode === "WASTE") {
      const richest = [...ids].sort((a, b) => (byLoc.get(b) ?? 0) - (byLoc.get(a) ?? 0))[0];
      if (richest && (byLoc.get(richest) ?? 0) > 0) return richest;
    }
    return ids[0] ?? "";
  });
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);

  const q = QTY.test(qty) ? Number(qty) : NaN;
  const valid = !Number.isNaN(q) && q !== 0 && (mode === "ADJUST" || q > 0) && loc !== "";
  const delta = mode === "RECEIVE" || mode === "ADJUST" ? q : -q;

  const keyFor = (fp: string) => {
    if (pending.current?.fp !== fp) pending.current = { fp, key: crypto.randomUUID() };
    return pending.current.key;
  };

  const move = useMutation({
    mutationFn: (key: string) => call(api.POST("/stock/movements", {
      params: { header: { "Idempotency-Key": key } },
      body: { itemId: item.id, locationId: loc, delta, reason: mode },
    })),
    onSuccess: (m) => {
      pending.current = null; // finished: the next identical change is a new change
      try { localStorage.setItem(LAST, loc); } catch { /* storage can be blocked */ }
      onDone(m, delta);
    },
    onError: (e) => {
      // the server decided (and rolled back): nothing was applied. Network errors and 5xx keep the key.
      if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) pending.current = null;
    },
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (valid && !move.isPending) move.mutate(keyFor(`${item.id}|${loc}|${mode}|${q}`));
  };

  const label = (k: string) => t(k, { qty: valid ? num(Math.abs(q)) : "", unit: unitLabel(item.unit) });
  const confirmLabel = { SALE: label("stock.confirmSale"), RECEIVE: label("stock.confirmReceive"), WASTE: label("stock.confirmWaste"), ADJUST: label("stock.confirmAdjust") }[mode];

  const err = move.error;
  const offline = !!err && !(err instanceof ApiError); // fetch failed: the change may or may not have been applied
  const available = err instanceof ApiError && err.code === "STOCK_INSUFFICIENT" ? Number(err.params.available) : NaN;
  const step = (d: number) => setQty(String(Math.max(1, Math.round((Number.isNaN(q) ? 0 : q) + d))));

  return (
    <form className="quick" onSubmit={submit}>
      {locations.length > 1 && (
        <Field label={t("stock.atLocation")}>
          <select value={loc} onChange={(e) => setLoc(e.target.value)}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({num(byLoc.get(l.id) ?? 0)} {unitLabel(item.unit)})</option>)}
          </select>
        </Field>
      )}
      <Field label={t("stock.quantityLabel")} hint={mode === "ADJUST" ? t("stock.correctionHint") : undefined}>
        <div className="stepper">
          {mode !== "ADJUST" && <button type="button" className="ghost" aria-label={t("stock.decrease")} onClick={() => step(-1)}>−</button>}
          <input ref={input} type="number" inputMode="decimal" step="0.001" value={qty} onChange={(e) => setQty(e.target.value)} aria-label={t("stock.quantityLabel")} />
          {mode !== "ADJUST" && <button type="button" className="ghost" aria-label={t("stock.increase")} onClick={() => step(1)}>+</button>}
        </div>
      </Field>
      <ErrorNote error={err} />
      {offline && <p className="note" role="status">{t("stock.notSaved")}</p>}
      {Number.isFinite(available) && available > 0 && (mode === "SALE" || mode === "WASTE") && (
        <button type="button" className="ghost" onClick={() => setQty(String(available))}>{t("stock.sellInstead", { qty: num(available), unit: unitLabel(item.unit) })}</button>
      )}
      <div className="row">
        <button type="submit" disabled={!valid || move.isPending}>{move.isPending ? t("stock.saving") : offline ? t("stock.tryAgain") : confirmLabel}</button>
        <button type="button" className="ghost" onClick={onClose}>{t("stock.cancel")}</button>
      </div>
    </form>
  );
}
