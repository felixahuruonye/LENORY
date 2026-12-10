/**
 * Cross-app return flow: Classroom → LENORY AI auth → back to Classroom.
 * Safe absolute targets: lenory-classroom.vercel.app, *.vercel.app, *.run.app
 * Safe relative targets: same-origin paths only.
 */

const STORAGE_KEY = "lenory_return_after_login";
const DEFAULT_CLASSROOM_LOGIN = "https://lenory-classroom.vercel.app/login";

export function captureClassroomReturnFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const from = params.get("from");
    const redirect = params.get("redirect") || params.get("next");

    let target: string | null = null;
    if (redirect && isSafeReturnUrl(redirect)) {
      target = redirect;
    } else if (from === "classroom") {
      target = DEFAULT_CLASSROOM_LOGIN;
    }

    if (target) {
      sessionStorage.setItem(STORAGE_KEY, target);
      return target;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function getSavedClassroomReturn(): string | null {
  try {
    const v = sessionStorage.getItem(STORAGE_KEY);
    if (v && isSafeReturnUrl(v)) return v;
  } catch {
    /* ignore */
  }
  return null;
}

export function clearClassroomReturn(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function isSafeReturnUrl(url: string): boolean {
  if (!url || url.length > 2048) return false;
  // Same-app relative path
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    // Only allow http for localhost
    if (u.protocol === "http:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") {
      return false;
    }
    if (u.hostname === "lenory-classroom.vercel.app") return true;
    if (u.hostname.endsWith(".vercel.app")) return true;
    if (u.hostname.endsWith(".run.app")) return true;
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
    return false;
  } catch {
    return false;
  }
}

/** After successful auth: external Classroom URL → full navigation; relative → SPA path. */
export function consumeReturnDestination(fallback = "/dashboard"): { type: "external" | "internal"; url: string } {
  const saved = getSavedClassroomReturn();
  if (saved && isSafeReturnUrl(saved)) {
    clearClassroomReturn();
    if (saved.startsWith("/")) return { type: "internal", url: saved };
    return { type: "external", url: saved };
  }
  return { type: "internal", url: fallback };
}

export function navigateAfterAuth(setLocation: (path: string) => void, fallback = "/dashboard"): void {
  const dest = consumeReturnDestination(fallback);
  if (dest.type === "external") {
    window.location.assign(dest.url);
    return;
  }
  setLocation(dest.url);
}

export { DEFAULT_CLASSROOM_LOGIN, STORAGE_KEY as CLASSROOM_RETURN_STORAGE_KEY };
