import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { serverAwake } from "./api";
import "./i18n";
import Login from "./pages/Login";

vi.mock("./auth", () => ({ useAuth: () => ({ login: vi.fn(), register: vi.fn() }) }));
afterEach(() => { vi.useRealTimers(); location.hash = ""; });

test("a sleeping server is announced, and the form opens once it answers", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let up = false;
  vi.stubGlobal("fetch", async () => { if (!up) throw new TypeError("asleep"); return new Response("{}"); });
  render(<Login />);
  expect(screen.queryByRole("status")).toBeNull(); // no flash on a fast server
  await vi.advanceTimersByTimeAsync(3000);
  expect(screen.getByRole("status")).toHaveTextContent("The server is starting");
  expect(screen.getByRole("button", { name: "Log in" })).toBeDisabled();
  up = true;
  await vi.advanceTimersByTimeAsync(4000);
  await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  expect(screen.getByRole("button", { name: "Log in" })).toBeEnabled();
});

test("a server error does not count as awake, and leaving the page stops asking", async () => {
  const answers = [503, 503, 200];
  let asked = 0;
  vi.stubGlobal("fetch", async () => new Response("{}", { status: answers[asked++] }));
  await serverAwake(new AbortController().signal, 1);
  expect(asked).toBe(3);
  const stopped = new AbortController();
  stopped.abort();
  await serverAwake(stopped.signal, 1);
  expect(asked).toBe(3);
});

test("the product page's button opens the sign-up form directly", async () => {
  location.hash = "#/register";
  vi.stubGlobal("fetch", async () => new Response("{}"));
  render(<Login />);
  expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Already have an account/ }));
  expect(screen.getByRole("heading", { name: "Log in" })).toBeInTheDocument();
});
