import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { queryClient } from "./lib/queryClient";
import { initializeOfflineQueryCache } from "./lib/offlineQueryCache";

async function startApp() {
  // Restore the signed-in user's durable IndexedDB records before mounting
  // route queries. Cloud warm-up is started in the background by the cache
  // initializer, so waiting here only covers local restoration/auth bootstrap.
  try {
    await initializeOfflineQueryCache(queryClient);
  } catch (error) {
    console.warn("LENORY started without a complete offline cache restore:", error);
  }
  createRoot(document.getElementById("root")!).render(<App />);
}

void startApp();
