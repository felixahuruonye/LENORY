import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { queryClient } from "./lib/queryClient";
import { initializeOfflineQueryCache } from "./lib/offlineQueryCache";

async function startApp() {
  // Restore this signed-in user's previously cached query data before pages mount.
  await initializeOfflineQueryCache(queryClient);
  createRoot(document.getElementById("root")!).render(<App />);
}

void startApp();
