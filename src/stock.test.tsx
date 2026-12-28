import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setSession } from "./api";
import "./i18n";
import i18n from "./i18n";
import Stock from "./pages/Stock";
import { ToastProvider } from "./components/Toast";

vi.mock("./auth", () => ({ useAuth: () => ({ can: () => true, me: { role: "OWNER" } }) }));

const ITEM = { id: "11111111-1111-1111-1111-111111111111", sku: "R1", name: "Rice", unit: "kg", barcode: null, lowStockThreshold: 5, version: 1 };
const LOC = { id: "22222222-2222-2222-2222-222222222222", name: "Main", timezone: "UTC", version: 1 };

type Posted = { key: string | null; body: any };
let posts: Posted[];
let lowRows: unknown[];
let moveResponses: Array<() => Response | Promise<Response>>;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  posts = [];
  lowRows = [];
  i18n.changeLanguage("en");
  setSession({ access: "a", refresh: "r" });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init); // refresh() calls fetch(url, init)
    const url = new URL(req.url);
    if (url.pathname.endsWith("/auth/refresh")) return json({ accessToken: "a2", refreshToken: "r2", expiresIn: 600 });
    if (url.pathname.endsWith("/me")) return json({ id: "u", tenantId: "t", role: "OWNER", permissions: ["inventory.read", "inventory.write", "users.manage"] });
    if (url.pathname.endsWith("/items")) return json([ITEM]);
    if (url.pathname.endsWith("/stock") && req.method === "GET") return json([{ itemId: ITEM.id, locationId: LOC.id, qty: 5 }]);
    if (url.pathname.endsWith("/stock/low")) return json(lowRows);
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
  render(<QueryClientProvider client={qc}><ToastProvider><Stock /></ToastProvider></QueryClientProvider>);
  return qc;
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
  expect(await screen.findByText("Your change was NOT saved. It is safe to try again: it will not be counted twice.")).toBeInTheDocument();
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
  await user.click(confirmButton("Correct by 3 kg"));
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

test("after a timeout, closing and reopening the panel for the same change still retries with the SAME key; a 4xx drops the key", async () => {
  moveResponses = [
    () => { throw new TypeError("network down"); },
    () => json({ code: "STOCK_INSUFFICIENT", params: { available: 0, requested: 2 } }, 409),
    () => json(MOVED),
  ];
  const user = userEvent.setup();
  await renderStock();
  await open(user, "Sell", "2");
  await user.click(confirmButton("Sell 2 kg")); // 1: timeout, may have been applied
  await screen.findByText(/NOT saved/);
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await open(user, "Sell", "2"); // reopened: the same change
  await user.click(confirmButton("Sell 2 kg")); // 2: must reuse the key; server answers 409
  await waitFor(() => expect(posts).toHaveLength(2));
  await screen.findByRole("alert");
  await user.click(confirmButton("Sell 2 kg")); // 3: definite 4xx dropped the key: new attempt
  await waitFor(() => expect(posts).toHaveLength(3));
  expect(posts[1].key).toBe(posts[0].key);
  expect(posts[2].key).not.toBe(posts[0].key);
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
