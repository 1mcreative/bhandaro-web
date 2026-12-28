import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CsvImport from "./components/CsvImport";
import "./i18n";

test.each([
  ["an older server that does not report ignored columns", {}, false],
  ["a server that does", { ignoredColumns: ["opening_stock"] }, true],
])("the preview works with %s", async (_name, extra, warns) => {
  const result = { dryRun: true, created: 1, updated: 0, openingStock: 0, categoriesCreated: 0, openingStockSkipped: 0, errors: [], ...extra };
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(result), { status: 200 }));
  render(<QueryClientProvider client={new QueryClient()}><CsvImport /></QueryClientProvider>);
  const file = new File([], "items.csv", { type: "text/csv" });
  file.text = async () => "name,opening_stock\nRice,5\n"; // jsdom has no Blob.text
  await userEvent.upload(document.querySelector<HTMLInputElement>("input[type=file]")!, file);
  expect(await screen.findByText("1 new, 0 updated")).toBeInTheDocument();
  expect(screen.queryByText(/not recognised.*opening_stock/) !== null).toBe(warns);
});
