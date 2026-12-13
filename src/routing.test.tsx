import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HashRouter } from "react-router-dom";
import App from "./App";
import i18n from "./i18n";

vi.mock("./auth", () => ({ useAuth: () => ({ me: { role: "OWNER" }, can: () => true, logout: () => {} }) }));

test("an unknown address lands on Stock and the menu moves between pages", async () => {
  i18n.changeLanguage("en");
  vi.stubGlobal("fetch", async () => new Response("[]", { headers: { "Content-Type": "application/json" } }));
  location.hash = "#/nope";
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}><HashRouter><App /></HashRouter></QueryClientProvider>);

  expect(await screen.findByRole("heading", { level: 1, name: "Stock" })).toBeInTheDocument();
  expect(location.hash).toBe("#/stock");
  for (const page of ["Items", "Locations", "Users"]) {
    await user.click(screen.getByRole("link", { name: page }));
    expect(await screen.findByRole("heading", { level: 1, name: page })).toBeInTheDocument();
  }
});
