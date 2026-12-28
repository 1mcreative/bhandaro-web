import { ApiError } from "./api";

/** A stock change that was sent but not clearly answered: the server may or may not have applied it. */
export type PendingMove = { key: string; mode: string; locationId: string; qty: string; unit: string; expiresOn: string; batchNo: string; batchId: string };

/**
 * One per item, kept above the pages so that leaving the Stock page does not lose it. Sending it again uses the same key, so it
 * cannot be counted twice. It goes away when the server decides (success or a 4xx) or the user discards it.
 * shortcut: memory only, lost on a page reload (which also signs the user out); store it if sessions ever survive a reload.
 */
export const pendingMoves = new Map<string, PendingMove>();

let owner: string | null = null;
/** Someone else signed in: their changes are not the previous person's. */
export function claimPending(userId: string) {
  if (owner !== userId) pendingMoves.clear();
  owner = userId;
}

/** No clear answer: no network, a timeout, or a server fault. Anything else means the server decided and applied nothing. */
export const isUnclear = (e: unknown) => !(e instanceof ApiError) || e.status < 400 || e.status >= 500 || e.status === 408 || e.status === 429;
