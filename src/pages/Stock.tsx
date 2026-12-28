import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { allItems, api, call } from "../api";
import type { components } from "../api-types";
import { useAuth } from "../auth";
import FirstRun from "../components/FirstRun";
import QuickMove, { type Mode } from "../components/QuickMove";
import { useToast } from "../components/Toast";
import { ErrorNote, useDateTime, useNumber, useUnit } from "../components/ui";
import { errorMessage } from "../errors";
import { isUnclear, pendingMoves } from "../pending";

type Item = components["schemas"]["Item"];
type Movement = components["schemas"]["Movement"];

const MAX_CARDS = 200; // a long list is searched, not scrolled
const VERB: Record<Mode, string> = { SALE: "sold", RECEIVE: "received", WASTE: "wasted", ADJUST: "adjusted" };

export default function Stock() {
  const { t } = useTranslation();
  const { can } = useAuth();
  const num = useNumber();
  const unitLabel = useUnit();
  const dt = useDateTime();
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<{ itemId: string; mode: Mode } | null>(null);

  const items = useQuery({ queryKey: ["items"], queryFn: allItems });
  const locations = useQuery({ queryKey: ["locations"], queryFn: () => call(api.GET("/locations")) });
  const levels = useQuery({ queryKey: ["levels"], queryFn: () => call(api.GET("/stock")) });
  const low = useQuery({ queryKey: ["low"], queryFn: () => call(api.GET("/stock/low")) });
  const history = useQuery({ queryKey: ["movements"], queryFn: () => call(api.GET("/stock/movements", { params: { query: { limit: 50 } } })) });
  const write = can("inventory.write");

  const byItem = useMemo(() => {
    const m = new Map<string, { total: number; byLoc: Map<string, number> }>();
    for (const l of levels.data ?? []) {
      const e = m.get(l.itemId) ?? { total: 0, byLoc: new Map() };
      e.total += l.qty;
      e.byLoc.set(l.locationId, l.qty);
      m.set(l.itemId, e);
    }
    return m;
  }, [levels.data]);
  const status = useMemo(() => new Map((low.data ?? []).map((l) => [l.itemId, l.status])), [low.data]);
  const itemById = useMemo(() => new Map((items.data ?? []).map((i) => [i.id, i])), [items.data]);
  const locName = new Map((locations.data ?? []).map((l) => [l.id, l.name]));

  const needle = q.trim().toLowerCase();
  const sorted = useMemo(() => [...(items.data ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [items.data]);
  const shown = sorted.filter((i) => !needle || i.name.toLowerCase().includes(needle) || i.sku.toLowerCase().includes(needle) || (i.barcode ?? "").toLowerCase().includes(needle));
  const attention = needle ? [] : (low.data ?? []).map((l) => itemById.get(l.itemId)).filter((i): i is Item => !!i);
  const rest = attention.length ? shown.filter((i) => !status.has(i.id)) : shown; // each item is listed once

  const refresh = () => ["levels", "movements", "low"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));

  async function undo(id: string, key: string = crypto.randomUUID()) {
    try {
      await call(api.POST("/stock/movements/{id}/undo", { params: { path: { id }, header: { "Idempotency-Key": key } } }));
      toast({ text: t("stock.undone") });
    } catch (e) {
      // no clear answer: offer the same undo again, with the same key
      toast({ text: errorMessage(t, e), kind: "error", action: isUnclear(e) ? { label: t("stock.undo"), run: () => undo(id, key) } : undefined });
    } finally {
      refresh();
    }
  }

  function done(item: Item, mode: Mode, m: Movement, delta: number) {
    const e = byItem.get(item.id);
    const after = (e?.total ?? 0) - (e?.byLoc.get(m.locationId) ?? 0) + m.qtyAfter; // the other places plus the server's own figure
    toast({
      text: t(`stock.${VERB[mode]}`, { qty: num(mode === "ADJUST" ? delta : Math.abs(delta)), unit: unitLabel(item.unit), name: item.name, after: `${num(after)} ${unitLabel(item.unit)}` }),
      action: { label: t("stock.undo"), run: () => undo(m.movementId) },
    });
    setOpen((o) => (o?.itemId === item.id ? null : o)); // never close a panel opened for something else meanwhile
    refresh();
  }

  const card = (i: Item) => {
    const e = byItem.get(i.id);
    const s = status.get(i.id);
    const isOpen = open?.itemId === i.id;
    return (
      <li key={i.id} className="item-card">
        <div className="item-top">
          <div>
            <div className="item-name">{i.name}</div>
            <small className="muted">{i.sku}{e && e.byLoc.size > 1 ? " · " + [...e.byLoc].map(([l, v]) => `${locName.get(l) ?? ""} ${num(v)}`).join(" · ") : ""}</small>
          </div>
          <div className="item-qty">
            {num(e?.total ?? 0)} <small>{unitLabel(i.unit)}</small>
            {s === "OUT" && <span className="badge out">{t("stock.out")}</span>}
            {s === "LOW" && <span className="badge">{t("stock.low")}</span>}
          </div>
        </div>
        {write && !isOpen && pendingMoves.has(i.id) && <p className="note" role="status">{t("stock.unfinished")}</p>}
        {write && !isOpen && (
          <div className="item-actions">
            <button onClick={() => setOpen({ itemId: i.id, mode: "SALE" })}>{t("stock.sell")}</button>
            <button className="ghost" onClick={() => setOpen({ itemId: i.id, mode: "RECEIVE" })}>{t("stock.stockIn")}</button>
            <details>
              <summary>{t("stock.more")}</summary>
              <div className="item-actions">
                <button className="ghost" onClick={() => setOpen({ itemId: i.id, mode: "WASTE" })}>{t("stock.waste")}</button>
                <button className="ghost" onClick={() => setOpen({ itemId: i.id, mode: "ADJUST" })}>{t("stock.correct")}</button>
              </div>
            </details>
          </div>
        )}
        {isOpen && (
          <QuickMove item={i} locations={locations.data ?? []} byLoc={e?.byLoc ?? new Map()} mode={open!.mode}
            onClose={() => setOpen(null)} onDone={(m, d, mode) => done(i, mode, m, d)} onUnclear={refresh} />
        )}
      </li>
    );
  };

  const loaded = items.isSuccess && locations.isSuccess && levels.isSuccess; // never show 0 for a quantity we do not have
  const undone = new Set((history.data ?? []).map((h) => h.reversesMovementId).filter(Boolean));

  return (
    <>
      <h1>{t("stock.title")}</h1>
      <ErrorNote error={items.error ?? locations.error ?? levels.error ?? low.error ?? history.error} />
      {!loaded ? !(items.error ?? locations.error ?? levels.error) && <p>{t("common.loading")}</p> : items.data.length === 0 ? (
        write ? <FirstRun locations={locations.data ?? []} /> : <p className="muted">{t("common.empty")}</p>
      ) : (
        <>
          <div className="searchbar">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("stock.searchPlaceholder")} aria-label={t("common.search")} style={{ width: "100%" }} />
          </div>
          {attention.length > 0 && (
            <section className="card attention" aria-label={t("stock.needsAttention")}>
              <h2>{t("stock.needsAttention")} ({attention.length})</h2>
              <ul className="cards">{attention.map((i) => card(i))}</ul>
            </section>
          )}
          {shown.length === 0 ? <p className="muted">{t("stock.noResults")}</p> : <ul className="cards">{rest.slice(0, MAX_CARDS).map((i) => card(i))}</ul>}
          {rest.length > MAX_CARDS && <p className="muted">{t("common.showingSome", { n: num(MAX_CARDS), total: num(rest.length) })}</p>}
          <details className="card">
            <summary>{t("stock.historyToggle")}</summary>
            {history.data?.length ? (
              <div className="scroll"><table>
                <thead><tr><th>{t("stock.when")}</th><th>{t("stock.item")}</th><th>{t("stock.reason")}</th><th className="num">{t("stock.change")}</th></tr></thead>
                <tbody>{history.data.map((h) => (
                  <tr key={h.seq}>
                    <td>{dt(h.createdAt)}</td>
                    <td>{itemById.get(h.itemId)?.name ?? h.itemId}</td>
                    <td>{t(`stock.reasonShort.${h.reason}`)}{undone.has(h.movementId) ? ` (${t("stock.reversed")})` : ""}</td>
                    <td className="num">{h.delta > 0 ? "+" : ""}{num(h.delta)}</td>
                  </tr>))}
                </tbody>
              </table></div>
            ) : <p className="muted">{t("common.empty")}</p>}
          </details>
        </>
      )}
    </>
  );
}
