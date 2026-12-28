import "./landing.css";

// Free hosting sleeps when idle: start waking the server while the visitor reads.
fetch(`${import.meta.env.VITE_API_URL ?? "http://localhost:8080"}/actuator/health/liveness`).catch(() => {});

// Open the app in the language of this page.
document.querySelectorAll('a[href*="app/"]').forEach((a) =>
  a.addEventListener("click", () => {
    try {
      localStorage.setItem("lang", document.documentElement.lang);
    } catch {
      /* storage can be blocked */
    }
  }),
);
