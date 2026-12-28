import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./auth";
import { ToastProvider } from "./components/Toast";
import "./i18n";
import "./styles.css";

const client = new QueryClient({
  // "always": when offline, fail at once so the user sees it. The default would hold a sale back and send it later, unasked.
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: "always" }, mutations: { networkMode: "always" } },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <ToastProvider>
      <AuthProvider>
        {/* HashRouter: GitHub Pages is static, so no server-side route fallback */}
        <HashRouter>
          <App />
        </HashRouter>
      </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
