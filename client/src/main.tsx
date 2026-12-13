import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { queryClient } from "./lib/queryClient";
import { initializeOfflineQueryCache } from "./lib/offlineQueryCache";

// The app shell must mount before any asynchronous auth or IndexedDB work.
// Otherwise a cold offline launch can remain a completely white page while
// Supabase restores its session or IndexedDB opens. The auth hook paints the
// same-device cached profile, and the cache initializer hydrates saved data
// in the background as soon as it is available.
const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("LENORY root element is missing");

createRoot(rootElement).render(<App />);

void initializeOfflineQueryCache(queryClient).catch((error) => {
  console.warn("LENORY offline cache initialization failed; app remains available:", error);
});
