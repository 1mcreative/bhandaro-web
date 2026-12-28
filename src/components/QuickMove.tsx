import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { api, ApiError, call } from "../api";
import type { components } from "../api-types";
import { isUnclear, pendingMoves } from "../pending";
import { ErrorNote, Field, useDay, useNumber, useUnit } from "./ui";

type Item = components["schemas"]["Item"];
type Location = components["schemas"]["Location"];
type Movement = components["schemas"]["Movement"];
type Batch = components["schemas"]["Batch"];
export type Mode = "RECEIVE" | "SALE" | "WASTE" | "ADJUST";

const QTY = /^-?\d{1,12}(\.\d{1,3})?$/; // the API's rule: up to 3 decimals, no exponent forms

/** Last place used, so a shop with several stores is not asked every time. */
const LAST = "bhandaro.lastLocation";
const remembered = () => { try { return localStorage.getItem(LAST); } catch { return null; } };

/**
 * The fast path for one change. If the server gives no clear answer the change is locked (see pending.ts): it can be sent again with the
 * same key or discarded, but not edited, because an edited copy would be a second change on top of one that may have gone through.
 */
export default function QuickMove({ item, locations, byLoc, mode: asked, from, onClose, onDone, onUnclear }: {
  item: Item; locations: Location[]; byLoc: Map<string, number>; mode: Mode; from?: Batch;
  onClose: () => void; onDone: (m: Movement, delta: number, mode: Mode, unit: string) => void; onUnclear: () => void;
}) {
  const { t } = useTranslation();
  const num = useNumber();
  const unitLabel = useUnit();
  const day = useDay();
  const [held, setHeld] = useState(() => pendingMoves.get(item.id));
  const [mode] = useState<Mode>((held?.mode as Mode | undefined) ?? asked); // fixed while open: it must not flip when the held change is settled
  const [qty, setQty] = useState(held?.qty ?? (from ? String(from.qty) : mode === "ADJUST" ? "" : "1"));
  const [unit, setUnit] = useState(held?.unit ?? item.unit);
  const [expiresOn, setExpiresOn] = useState(held?.expiresOn ?? "");
  const [batchNo, setBatchNo] = useState(held?.batchNo ?? "");
  const [batchId, setBatchId] = useState(held?.batchId ?? from?.batchId ?? "");
  const [loc, setLoc] = useState(() => {
    if (held) return held.locationId;
    if (from) return from.locationId;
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

  const goingOut = delta < 0;
  const factor = item.altUnits?.find((a) => a.unit === unit)?.factor ?? 1;
  const batches = useQuery({ queryKey: ["batches", item.id], enabled: mode !== "RECEIVE", queryFn: () => call(api.GET("/stock/batches", { params: { query: { itemId: item.id } } })) });
  const here = (batches.data ?? []).filter((b) => b.locationId === loc);
  const chosen = here.filter((b) => !batchId || b.batchId === batchId);
  const expiredHere = chosen.filter((b) => b.expired).reduce((sum, b) => sum + b.qty, 0);
  const batchName = (b: Batch) => [b.expiresOn && t(b.expired ? "stock.expiredShort" : "stock.expiresShort", { date: day(b.expiresOn) }), b.batchNo && t("stock.batchLabel", { no: b.batchNo })].filter(Boolean).join(" · ");

  const move = useMutation({
    mutationFn: (key: string) => call(api.POST("/stock/movements", {
      params: { header: { "Idempotency-Key": key } },
      body: { itemId: item.id, locationId: loc, delta, reason: mode, unit: unit === item.unit ? null : unit,
        ...(goingOut ? { batchId: batchId || null } : { expiresOn: expiresOn || null, batchNo: batchNo.trim() || null }) },
    })),
    onSuccess: (m) => {
      pendingMoves.delete(item.id);
      try { localStorage.setItem(LAST, loc); } catch { /* storage can be blocked */ }
      onDone(m, delta, mode, unit);
    },
    onError: (e) => {
      if (!isUnclear(e)) pendingMoves.delete(item.id);
      setHeld(pendingMoves.get(item.id));
      if (isUnclear(e)) onUnclear();
    },
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || move.isPending) return;
    const p = pendingMoves.get(item.id) ?? { key: crypto.randomUUID(), mode, locationId: loc, qty, unit, expiresOn, batchNo, batchId };
    pendingMoves.set(item.id, p);
    move.mutate(p.key);
  };
  const discard = () => { pendingMoves.delete(item.id); onUnclear(); onClose(); };

  const label = (k: string) => t(k, { qty: valid ? num(mode === "ADJUST" ? q : Math.abs(q)) : "", unit: unitLabel(unit) });
  const confirmLabel = { SALE: label("stock.confirmSale"), RECEIVE: label("stock.confirmReceive"), WASTE: label("stock.confirmWaste"), ADJUST: label("stock.confirmAdjust") }[mode];

  const err = move.error;
  const locked = !!held || move.isPending;
  const available = err instanceof ApiError && ["STOCK_INSUFFICIENT", "BATCH_INSUFFICIENT"].includes(err.code) ? Number(err.params.available) : NaN;
  const step = (d: number) => setQty(String(Math.max(1, Math.round((Number.isNaN(q) ? 0 : q) + d))));

  return (
    <form className="quick" onSubmit={submit}>
      {locations.length > 1 && (
        <Field label={t("stock.atLocation")}>
          <select value={loc} disabled={locked} onChange={(e) => { setLoc(e.target.value); setBatchId(""); }}>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({num(byLoc.get(l.id) ?? 0)} {unitLabel(item.unit)})</option>)}
          </select>
        </Field>
      )}
      <Field label={t("stock.quantityLabel")} htmlFor="move-qty" hint={mode === "ADJUST" ? t("stock.correctionHint") : undefined}>
        <div className="stepper">
          {mode !== "ADJUST" && <button type="button" className="ghost" disabled={locked} aria-label={t("stock.decrease")} onClick={() => step(-1)}>−</button>}
          <input id="move-qty" ref={input} type="number" inputMode="decimal" step="0.001" readOnly={locked} value={qty} onChange={(e) => setQty(e.target.value)} />
          {mode !== "ADJUST" && <button type="button" className="ghost" disabled={locked} aria-label={t("stock.increase")} onClick={() => step(1)}>+</button>}
        </div>
      </Field>
      {!!item.altUnits?.length && (
        <Field label={t("stock.unitLabel")} hint={unit !== item.unit && valid ? t("stock.equals", { qty: num(q * factor), unit: unitLabel(item.unit) }) : undefined}>
          <select value={unit} disabled={locked} onChange={(e) => setUnit(e.target.value)}>
            {[item.unit, ...item.altUnits.map((a) => a.unit)].map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
          </select>
        </Field>
      )}
      {mode === "RECEIVE" && (
        <details open={!!(expiresOn || batchNo)}>
          <summary>{t("stock.batchDetails")}</summary>
          <div className="grid">
            <Field label={t("stock.expiresOn")} hint={expiresOn && expiresOn < new Date().toLocaleDateString("en-CA") ? t("stock.pastDate") : undefined}>
              <input type="date" min="2000-01-01" max="2100-12-31" readOnly={locked} value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
            </Field>
            <Field label={`${t("stock.batchNo")} (${t("common.optional")})`}><input value={batchNo} readOnly={locked} maxLength={64} onChange={(e) => setBatchNo(e.target.value)} /></Field>
          </div>
        </details>
      )}
      {goingOut && here.length > 0 && (
        <Field label={t("stock.whichStock")}>
          <select value={batchId} disabled={locked} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">{t("stock.oldestFirst")}</option>
            {here.map((b) => <option key={b.batchId} value={b.batchId}>{t("stock.batchOption", { name: batchName(b), qty: num(b.qty), unit: unitLabel(item.unit) })}</option>)}
          </select>
        </Field>
      )}
      {mode === "SALE" && expiredHere > 0 && <p className="note error" role="status">{t("stock.expiredWarning", { qty: num(expiredHere), unit: unitLabel(item.unit) })}</p>}
      <ErrorNote error={err} />
      {held && <p className="note" role="status">{confirmLabel}: {t("stock.notSaved")}</p>}
      {Number.isFinite(available) && available > 0 && mode === "SALE" && (
        <button type="button" className="ghost" onClick={() => { setUnit(item.unit); setQty(String(available)); }}>{t("stock.sellInstead", { qty: num(available), unit: unitLabel(item.unit) })}</button>
      )}
      <div className="row">
        <button type="submit" disabled={!valid || move.isPending}>{move.isPending ? t("stock.saving") : held ? t("stock.tryAgain") : confirmLabel}</button>
        {held && !move.isPending && <button type="button" className="ghost" onClick={discard}>{t("stock.discard")}</button>}
        <button type="button" className="ghost" disabled={move.isPending} onClick={onClose}>{t("stock.cancel")}</button>
      </div>
    </form>
  );
}
