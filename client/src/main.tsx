import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { queryClient } from "./lib/queryClient";
import { initializeOfflineQueryCache } from "./lib/offlineQueryCache";

async function startApp() {
  // Restore cached data before rendering when IndexedDB is ready, but never
  // leave the whole app blank if a browser storage operation stalls.
  const cacheInitialization = initializeOfflineQueryCache(queryClient);
  await Promise.race([
    cacheInitialization,
    new Promise<void>((resolve) => setTimeout(resolve, 1200)),
  ]);
  createRoot(document.getElementById("root")!).render(<App />);
  void cacheInitialization.catch((error) => {
    console.warn("LENORY started without waiting for offline cache:", error);
  });
}

void startApp();
