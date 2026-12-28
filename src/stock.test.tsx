import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setSession } from "./api";
import "./i18n";
import i18n from "./i18n";
import Stock from "./pages/Stock";
import { ToastProvider } from "./components/Toast";
import { pendingMoves } from "./pending";

vi.mock("./auth", () => ({ useAuth: () => ({ can: () => true, me: { role: "OWNER" } }) }));

const ITEM = { id: "11111111-1111-1111-1111-111111111111", sku: "R1", name: "Rice", unit: "kg", barcode: null, lowStockThreshold: 5, version: 1 };
const LOC = { id: "22222222-2222-2222-2222-222222222222", name: "Main", timezone: "UTC", version: 1 };

type Posted = { key: string | null; body: any };
let posts: Posted[];
let lowRows: unknown[];
let batchRows: unknown[];
let altUnits: unknown[];
let moveResponses: Array<() => Response | Promise<Response>>;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  posts = [];
  pendingMoves.clear();
  lowRows = [];
  batchRows = [];
  altUnits = [];
  i18n.changeLanguage("en");
  setSession({ access: "a", refresh: "r" });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init); // refresh() calls fetch(url, init)
    const url = new URL(req.url);
    if (url.pathname.endsWith("/auth/refresh")) return json({ accessToken: "a2", refreshToken: "r2", expiresIn: 600 });
    if (url.pathname.endsWith("/me")) return json({ id: "u", tenantId: "t", role: "OWNER", permissions: ["inventory.read", "inventory.write", "users.manage"] });
    if (url.pathname.endsWith("/items")) return json([{ ...ITEM, altUnits }]);
    if (url.pathname.endsWith("/stock") && req.method === "GET") return json([{ itemId: ITEM.id, locationId: LOC.id, qty: 5 }]);
    if (url.pathname.endsWith("/stock/low")) return json(lowRows);
    if (/\/stock\/(expiring|batches)$/.test(url.pathname)) return json(batchRows);
    if (url.pathname.endsWith("/locations")) return json([LOC]);
    if (url.pathname.endsWith("/stock/movements") && req.method === "POST") {
      posts.push({ key: req.headers.get("Idempotency-Key"), body: await req.json() });
      return moveResponses.shift()!();
    }
    return json([]);
  });
});

async function renderStock() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider><Stock /></ToastProvider></QueryClientProvider>);
}

/** One location, so the form shows only the quantity: open the panel for Rice and type a quantity. */
async function open(user: ReturnType<typeof userEvent.setup>, button: string, qty?: string) {
  await user.click(await screen.findByRole("button", { name: button }));
  if (qty !== undefined) {
    const input = screen.getByLabelText("How many?", { selector: "input" });
    await user.clear(input);
    await user.type(input, qty);
  }
}
const confirmButton = (name: RegExp | string) => screen.getByRole("button", { name });

const MOVED = { movementId: "m", itemId: ITEM.id, locationId: LOC.id, delta: -2, qtyAfter: 3, reason: "SALE" };

test("a sale sends a negative delta; a retry after a network error reuses the same Idempotency-Key", async () => {
  moveResponses = [() => { throw new TypeError("network down"); }, () => json(MOVED)];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");

  await user.click(confirmButton("Sell 2 kg"));
  expect(await screen.findByText(/may not have been saved/)).toBeInTheDocument();
  await user.click(confirmButton("Try again"));
  expect(await screen.findByText(/Sold 2 kg of Rice/)).toBeInTheDocument();

  expect(posts).toHaveLength(2);
  expect(posts[0].body).toMatchObject({ itemId: ITEM.id, locationId: LOC.id, delta: -2, reason: "SALE" });
  expect(posts[1].key).toBe(posts[0].key);
  expect(posts[0].key).toBeTruthy();
});

test("quantity starts at 1, so one sale is two taps", async () => {
  moveResponses = [() => json({ ...MOVED, delta: -1 })];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell");
  await user.click(confirmButton("Sell 1 kg"));
  await screen.findByText(/Sold 1 kg of Rice/);
  expect(posts[0].body.delta).toBe(-1);
});

test("a new change after a success is sent with a fresh key", async () => {
  moveResponses = [() => json(MOVED), () => json(MOVED)];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  await screen.findByText(/Sold 2 kg/);
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1].key).not.toBe(posts[0].key);
});

test("insufficient stock shows the translated message and offers to sell what is left, in English and Hindi", async () => {
  const err = () => json({ code: "STOCK_INSUFFICIENT", params: { available: 1, requested: 2 } }, 409);
  moveResponses = [err];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Not enough stock. Available: 1, needed: 2.");
  expect(screen.getByRole("button", { name: "Sell 1 kg instead" })).toBeInTheDocument();

  await i18n.changeLanguage("hi");
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("स्टॉक पर्याप्त नहीं है। उपलब्ध: 1, ज़रूरत: 2।"));
});

test("an expired access token is refreshed once and the same request (same key) is replayed", async () => {
  let first = true;
  moveResponses = [() => { if (first) { first = false; return json({ code: "UNAUTHENTICATED" }, 401); } return json(MOVED); }, () => json(MOVED)];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  expect(await screen.findByText(/Sold 2 kg/)).toBeInTheDocument();
  expect(posts[0].key).toBe(posts[1].key);
});

test("a correction keeps its sign: +3 and -3 are sent as typed", async () => {
  moveResponses = [() => json({ ...MOVED, delta: 3 }), () => json({ ...MOVED, delta: -3 })];
  const user = userEvent.setup();
  await renderStock();
  await user.click(await screen.findByText("More"));
  await open(user, "Correct", "3");
  await user.click(confirmButton("Correct by 3 kg"));
  await screen.findByText(/Corrected Rice/);
  await user.click(screen.getByText("More"));
  await open(user, "Correct", "-3");
  await user.click(confirmButton("Correct by -3 kg"));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts.map((p) => p.body.delta)).toEqual([3, -3]);
});

test("a negative quantity is refused for sold/received/wasted instead of silently flipping sign", async () => {
  moveResponses = [];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Stock in", "-5");
  expect(screen.getByRole("button", { name: /Add/ })).toBeDisabled();
  expect(posts).toHaveLength(0);
});

test("exponent and over-precise numbers are not sent", async () => {
  moveResponses = [];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "1.2345");
  expect(screen.getByRole("button", { name: /^Sell/, description: "" })).toBeDisabled();
});

const down = () => { throw new TypeError("network down"); };

test("an unanswered change stays locked: it survives leaving the page, is retried with the SAME key, and cannot be edited", async () => {
  moveResponses = [down, () => json({ code: "STOCK_INSUFFICIENT", params: { available: 0, requested: 2 } }, 409), () => json(MOVED)];
  const user = userEvent.setup();
  const { unmount } = await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg")); // 1: may have been applied
  await screen.findByText(/may not have been saved/);
  expect(screen.getByLabelText("How many?")).toHaveAttribute("readonly");
  expect(screen.getByRole("button", { name: "Fewer" })).toBeDisabled();
  unmount(); // goes to another page and comes back
  await renderStock();
  expect(await screen.findByText(/An earlier change/)).toBeInTheDocument();
  await open(user, "Stock in"); // whatever is opened, the unfinished sale comes first
  await user.click(confirmButton("Try again")); // 2: same key; the server says no
  await screen.findByRole("alert");
  await user.click(confirmButton("Sell 2 kg")); // 3: decided, so this is a new attempt
  await waitFor(() => expect(posts).toHaveLength(3));
  expect(posts[1].key).toBe(posts[0].key);
  expect(posts[1].body).toEqual(posts[0].body);
  expect(posts[2].key).not.toBe(posts[0].key);
});

test("a discarded change is forgotten, and the next one gets a new key", async () => {
  moveResponses = [down, () => json(MOVED)];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  await user.click(await screen.findByRole("button", { name: "Discard" }));
  await open(user, "Sell", "3");
  await user.click(confirmButton("Sell 3 kg"));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1].key).not.toBe(posts[0].key);
});

test("the panel cannot be closed while a change is being sent", async () => {
  let answer!: (r: Response) => void;
  moveResponses = [() => new Promise<Response>((ok) => { answer = ok; })];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  await waitFor(() => expect(posts).toHaveLength(1));
  answer(json(MOVED));
  expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();
});

test("a failed token refresh is not a verdict: the change keeps its key", async () => {
  moveResponses = [down, () => json({ code: "UNAUTHENTICATED" }, 401), () => json(MOVED)];
  const f = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).endsWith("/auth/refresh") ? json({}, 503) : f(input, init));
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  for (const n of [2, 3]) {
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(posts).toHaveLength(n));
  }
  expect(new Set(posts.map((p) => p.key)).size).toBe(1);
});

test("an undo without an answer can be tried again with the same key", async () => {
  moveResponses = [() => json(MOVED)];
  const keys: (string | null)[] = [];
  const f = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    if (!req.url.endsWith("/undo")) return f(req);
    keys.push(req.headers.get("Idempotency-Key"));
    return keys.length === 1 ? down() : json({ ...MOVED, delta: 2 });
  });
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() => expect(keys).toHaveLength(1));
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  expect(await screen.findByText("Undone.")).toBeInTheDocument();
  expect(keys[1]).toBe(keys[0]);
});

test("undo calls the undo endpoint for that movement", async () => {
  moveResponses = [() => json(MOVED)];
  let undone = "";
  const f = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    if (req.url.endsWith("/undo")) { undone = new URL(req.url).pathname; return json({ ...MOVED, delta: 2 }); }
    return f(req);
  });
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg"));
  await user.click(await screen.findByRole("button", { name: "Undo" }));
  await waitFor(() => expect(undone).toMatch(/\/stock\/movements\/m\/undo$/));
});

test("tapping the quantity label focuses the field and never changes the quantity", async () => {
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "4.5");
  await user.click(screen.getByText("How many?"));
  expect(screen.getByLabelText("How many?")).toHaveValue(4.5);
  expect(screen.getByLabelText("How many?")).toHaveFocus();
});

test("an item that needs attention is listed once, so its form opens once", async () => {
  lowRows = [{ itemId: ITEM.id, qty: 5, threshold: 5, status: "LOW" }];
  const user = userEvent.setup();
  await renderStock();
  await screen.findByText("Needs attention (1)");
  await open(user, "Sell");
  expect(screen.getAllByLabelText("How many?")).toHaveLength(1);
});

test("stock received in bags is sent as bags, with its expiry date, and shows what that makes", async () => {
  altUnits = [{ unit: "bag", factor: 25 }];
  moveResponses = [() => json({ ...MOVED, delta: 50, qtyAfter: 55, reason: "RECEIVE" })];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Stock in", "2");
  await user.selectOptions(screen.getByLabelText(/^Unit/), "bag");
  expect(screen.getByText("= 50 kg")).toBeInTheDocument();
  await user.click(screen.getByText("Expiry date or batch"));
  await user.type(screen.getByLabelText(/^Expiry date/), "2090-01-31");
  await user.click(confirmButton("Add 2 bags"));
  expect(await screen.findByText(/Added 2 bags of Rice. Now 55 kg/)).toBeInTheDocument();
  expect(posts[0].body).toMatchObject({ delta: 2, unit: "bag", expiresOn: "2090-01-31", reason: "RECEIVE" });
});

test("selling with expired stock on the shelf warns, lets you pick other stock, and still goes through", async () => {
  const b = { itemId: ITEM.id, itemName: "Rice", unit: "kg", locationId: LOC.id };
  batchRows = [{ ...b, batchId: "old", batchNo: null, expiresOn: "2020-01-05", qty: 2, expired: true }, { ...b, batchId: "new", batchNo: "N1", expiresOn: "2090-01-05", qty: 3, expired: false }];
  moveResponses = [() => json({ ...MOVED, expiredQty: 2 }), () => json(MOVED)];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  expect(await screen.findByText(/Past its date here: 2 kg/)).toBeInTheDocument();
  await user.click(confirmButton("Sell 2 kg"));
  expect(await screen.findByText(/Past its date: 2 kg/)).toBeInTheDocument();
  expect(posts[0].body.batchId).toBeNull();
  await open(user, "Sell", "2");
  await user.selectOptions(await screen.findByLabelText("Which stock?"), "new");
  expect(screen.queryByText(/Past its date here/)).not.toBeInTheDocument();
  await user.click(confirmButton("Sell 2 kg"));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1].body.batchId).toBe("new");
});

test("an expired batch can be thrown out whole from the expiring list", async () => {
  batchRows = [{ itemId: ITEM.id, itemName: "Rice", unit: "kg", locationId: LOC.id, batchId: "old", batchNo: null, expiresOn: "2020-01-05", qty: 2, expired: true }];
  moveResponses = [() => json({ ...MOVED, reason: "WASTE" })];
  const user = userEvent.setup();
  await renderStock();
  await user.click(await screen.findByRole("button", { name: "Throw out" }));
  expect(screen.getAllByLabelText("How many?")).toHaveLength(1);
  await user.click(confirmButton("Record 2 kg as wasted"));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0].body).toMatchObject({ delta: -2, reason: "WASTE", batchId: "old" });
});
