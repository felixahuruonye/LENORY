/**
 * Playwright actions against an existing Browserbase (or runtime) session.
 * Connects over CDP, performs one or more ops, disconnects without killing remote session.
 */
import { getActiveRuntime } from "./sessionManager";
import { getActionTask, appendEvent, setWorkflowState } from "./taskService";
import { assertPublicHttpUrlResolved, browserRequestDecision } from "./security";

export type PageAction =
  | { op: "navigate"; url: string }
  | { op: "click"; selector: string; timeoutMs?: number }
  | { op: "fill"; selector: string; value: string; timeoutMs?: number }
  | { op: "select"; selector: string; value: string; timeoutMs?: number }
  | { op: "scroll"; direction?: "up" | "down"; amount?: number }
  | { op: "wait"; ms?: number; selector?: string }
  | { op: "extract"; selector?: string; maxChars?: number }
  | { op: "screenshot"; fullPage?: boolean }
  | { op: "press"; key: string }
  | { op: "evaluate_text"; scriptNote?: string };

export interface PageActionResult {
  success: boolean;
  summary: string;
  error?: string;
  title?: string;
  url?: string;
  text?: string;
  /** PNG base64 without data: prefix — client stores in IndexedDB */
  screenshotBase64?: string;
  screenshots?: Array<{ base64: string; mimeType: string; step: number; action: string }>;
  mimeType?: string;
}

function safePageUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    parsed.username = "";
    parsed.password = "";
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return "";
  }
}

async function touchActivity(taskId: string, userId: string) {
  const task = await getActionTask(taskId, userId);
  const ws = { ...(task?.workflowState || {}), lastActivityAt: new Date().toISOString() };
  await setWorkflowState(taskId, userId, ws);
}

/**
 * Resolve brittle login selectors using semantic attributes as a fallback.
 * Passwords, OTPs, card data and security fields are never filled by automation.
 */
async function resolveSafeFillTarget(page: any, selector: string, timeoutMs: number) {
  const primary = page.locator(selector).first();
  try {
    await primary.waitFor({ state: "visible", timeout: Math.min(timeoutMs, 3500) });
    const safe = await primary.evaluate((el: HTMLElement) => {
      const input = el as HTMLInputElement;
      const meta = [
        input.type, input.name, input.id, input.autocomplete,
        input.placeholder, input.getAttribute("aria-label") || "",
      ].join(" ").toLowerCase();
      return {
        editable: !input.disabled && !input.readOnly &&
          (input.tagName === "TEXTAREA" || input.tagName === "INPUT" || input.isContentEditable),
        sensitive: /password|one-time-code|\botp\b|verification|security.?code|cvv|cvc|card.?number|credit.?card|payment|secret|token|pin/.test(meta),
      };
    });
    if (!safe.editable) throw new Error("The matched element is not an editable field.");
    if (safe.sensitive) throw new Error("For your security, enter passwords, verification codes and payment details yourself in the LENORY browser preview.");
    return primary;
  } catch (primaryError: any) {
    if (String(primaryError?.message || "").includes("For your security")) throw primaryError;
    // Some sites render their login controls after the initial document load.
    await page.locator("input:visible").first().waitFor({
      state: "visible",
      timeout: Math.min(timeoutMs, 8000),
    }).catch(() => {});

    const emailHint = /email|e-mail|mail|username|user.?name/i.test(selector);
    const emailCandidates = [
      'input[type="email"]:visible',
      'input[autocomplete="email"]:visible',
      'input[name*="email" i]:visible',
      'input[id*="email" i]:visible',
      'input[placeholder*="email" i]:visible',
      'input[aria-label*="email" i]:visible',
      'input[name*="user" i]:visible',
      'input[autocomplete="username"]:visible',
    ];
    const ordinaryCandidates = [
      'input:visible:not([type="hidden"]):not([type="password"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]):not([type="file"])',
      "textarea:visible",
      '[contenteditable="true"]:visible',
    ];
    const ordered = emailHint ? [...emailCandidates, ...ordinaryCandidates] : ordinaryCandidates;
    const seen = new Set<string>();
    const candidates: Array<{ locator: any; email: boolean }> = [];
    for (const candidateSelector of ordered) {
      const loc = page.locator(candidateSelector);
      const count = Math.min(await loc.count().catch(() => 0), 12);
      for (let i = 0; i < count; i++) {
        const item = loc.nth(i);
        const identity = await item.evaluate((el: HTMLElement) => {
          const input = el as HTMLInputElement;
          const meta = [
            input.type, input.name, input.id, input.autocomplete,
            input.placeholder, input.getAttribute("aria-label") || "",
          ].join(" ").toLowerCase();
          return {
            key: [el.tagName, input.type, input.name, input.id, input.placeholder].join("|"),
            safe: !input.disabled && !input.readOnly &&
              !/password|one-time-code|\botp\b|verification|security.?code|cvv|cvc|card.?number|credit.?card|payment|secret|token|pin/.test(meta),
            email: /email|e-mail|mail|username|user.?name/.test(meta),
          };
        }).catch(() => null);
        if (!identity || !identity.safe || seen.has(identity.key)) continue;
        seen.add(identity.key);
        candidates.push({ locator: item, email: identity.email });
      }
    }
    const semantic = emailHint ? candidates.filter((item) => item.email) : [];
    const matches = semantic.length ? semantic : candidates;
    if (matches.length === 1) return matches[0].locator;
    if (emailHint && matches.length > 1) {
      throw new Error("LENORY found multiple possible email/username fields and did not guess. Identify the field by its visible placeholder, name, or label.");
    }
    // Login widgets are often inside an iframe. Search those frames the same way.
    for (const frame of page.frames()) {
      if (frame === page.mainFrame()) continue;
      try {
        const frameEmail = frame.locator('input[type="email"]:visible, input[autocomplete="email"]:visible, input[name*="email" i]:visible, input[id*="email" i]:visible, input[placeholder*="email" i]:visible').first();
        if (await frameEmail.count().catch(() => 0)) {
          const visible = await frameEmail.isVisible().catch(() => false);
          if (visible && (emailHint || matches.length === 0)) return frameEmail;
        }
      } catch { /* frame may be detached */ }
    }
    throw new Error(
      'Could not find one unambiguous editable field for selector "' + selector.slice(0, 100) +
      '". The page may still be loading, the field may be inside a frame, or the selector may not match. Try a visible placeholder, name, or label.'
    );
  }
}


/**
 * Read the currently visible page from the user's persistent remote session.
 * Passwords, OTPs, payment values and security answers are never returned.
 */
/** Serialize CDP clients per remote session — concurrent connectOverCDP
 * calls steal Browserbase's live debugger WebSocket and white-out the preview. */
const cdpTails = new Map<string, Promise<unknown>>();
async function withCdpLock<T>(sessionId: string, work: () => Promise<T>): Promise<T> {
  const prev = cdpTails.get(sessionId) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  cdpTails.set(sessionId, prev.then(() => gate, () => gate));
  await prev.catch(() => {});
  try {
    return await work();
  } finally {
    release();
  }
}

const observationActivity = new Map<string, number>();

export async function observeBrowserPage(taskId: string, userId: string) {
  const task = await getActionTask(taskId, userId);
  if (!task) throw new Error("Browser task not found.");
  const browserSessionId = task.browserSessionId;
  if (!browserSessionId) throw new Error("This task has no active browser session.");
  if (["failed", "cancelled", "timed_out", "completed"].includes(task.status)) {
    throw new Error("This browser session is no longer active.");
  }

  return withCdpLock(browserSessionId, async () => {
  let browser: any = null;
  try {
    const runtime = await getActiveRuntime();
    const connectUrl = await runtime.getConnectUrl(browserSessionId);
    if (!connectUrl) throw new Error("The browser runtime did not provide a CDP connection URL.");
    const { chromium } = await import("playwright-core");
    browser = await chromium.connectOverCDP(connectUrl);
    const context = browser.contexts()[0] || (await browser.newContext());
    const pages = context.pages();
    const page = pages.find((candidate: any) => candidate.url() && candidate.url() !== "about:blank") || pages[0] || await context.newPage();
    const snapshot = await page.evaluate(() => {
      const isVisible = (el: Element) => {
        const node = el as HTMLElement;
        const style = window.getComputedStyle(node);
        const rect = node.getBoundingClientRect();
        return style.display !== "none" && style.visibility !== "hidden" &&
          rect.width > 0 && rect.height > 0;
      };
      const sensitivePattern = /password|one-time-code|\botp\b|verification|security.?code|cvv|cvc|card.?number|credit.?card|payment|secret|token|pin|routing.?number|bank.?account/i;
      const fields = Array.from(document.querySelectorAll("input,textarea,select,[contenteditable='true']"))
        .filter(isVisible)
        .slice(0, 40)
        .map((el) => {
          const input = el as HTMLInputElement;
          const meta = [
            input.type, input.name, input.id, input.autocomplete,
            input.placeholder, input.getAttribute("aria-label") || "",
            input.getAttribute("data-testid") || "",
          ].join(" ").toLowerCase();
          const sensitive = sensitivePattern.test(meta);
          return {
            type: input.type || el.tagName.toLowerCase(),
            name: input.name || "",
            id: input.id || "",
            placeholder: input.placeholder || "",
            label: input.getAttribute("aria-label") || "",
            sensitive,
            // Never expose the value of password, OTP, payment or security fields.
            value: sensitive ? undefined : String(input.value ?? input.textContent ?? "").slice(0, 500),
          };
        });
      return {
        url: location.href,
        title: document.title || "",
        text: (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 5000),
        fields,
        pageCount: window.frames.length,
      };
    });
    const safeUrl = safePageUrl(snapshot.url);
    const activityKey = `${userId}:${taskId}`;
    const now = Date.now();
    if (now - (observationActivity.get(activityKey) || 0) >= 30_000) {
      observationActivity.set(activityKey, now);
      await touchActivity(taskId, userId);
    }
    const signature = JSON.stringify({
      url: safeUrl,
      title: snapshot.title,
      text: snapshot.text,
      fields: snapshot.fields,
    });
    return {
      taskId,
      url: safeUrl,
      title: snapshot.title,
      text: snapshot.text,
      fields: snapshot.fields,
      fingerprint: signature.slice(0, 16000),
      observedAt: new Date().toISOString(),
    };
  } finally {
    // Disconnect this CDP client only. Do not close the user's Browserbase session.
    try { await browser?.close(); } catch {}
  }
  });
}

export async function runPageActions(input: {
  userId: string;
  taskId: string;
  actions: PageAction[];
  captureEveryStep?: boolean;
  isCancelled?: () => boolean;
}): Promise<PageActionResult> {
  const task = await getActionTask(input.taskId, input.userId);
  if (!task) return { success: false, summary: "Task not found", error: "not_found" };
  const browserSessionId = task.browserSessionId;
  if (!browserSessionId) {
    return {
      success: false,
      summary: "No browser session on this task. Call browser_open_session first.",
      error: "no_session",
    };
  }
  if (["failed", "cancelled", "timed_out", "completed"].includes(task.status)) {
    return { success: false, summary: `Task status is ${task.status}`, error: "bad_status" };
  }

  return withCdpLock(browserSessionId, async () => {
  let browser: any = null;
  const screenshots: Array<{ base64: string; mimeType: string; step: number; action: string }> = [];
  try {
    const runtime = await getActiveRuntime();
    const connectUrl = await runtime.getConnectUrl(browserSessionId);
    if (!connectUrl) throw new Error("The browser runtime did not provide a CDP connection URL.");
    const { chromium } = await import("playwright-core");
    browser = await chromium.connectOverCDP(connectUrl);
    const context = browser.contexts()[0] || (await browser.newContext());
    const page = context.pages()[0] || (await context.newPage());
    page.setDefaultTimeout(25000);
    await page.route("**/*", async (route: any) => {
      const decision = await browserRequestDecision(route.request().url(), String(route.request().resourceType?.() || route.request().resourceType || ""));
      if (decision === "block") {
        await route.abort("blockedbyclient").catch(() => {});
        return;
      }
      await route.continue().catch(() => {});
    });

    let lastText = "";
    let screenshotBase64: string | undefined;
    let screenshotMimeType: string | undefined;
    const notes: string[] = [];
    const capture = async (step: number, actionName: string) => {
      if (screenshots.length >= 12) return;
      const sensitiveFields = page.locator('input[type="password"], input[autocomplete*="one-time-code" i], input[autocomplete*="cc-" i], input[name*="secret" i], input[name*="token" i]');
      const buf = await page.screenshot({ type: "jpeg", quality: 68, fullPage: false, timeout: 15000, mask: [sensitiveFields] }).catch(() => null);
      if (!buf || buf.length > 750_000) return;
      const base64 = Buffer.from(buf).toString("base64");
      screenshotBase64 = base64;
      screenshotMimeType = "image/jpeg";
      screenshots.push({ base64, mimeType: "image/jpeg", step, action: actionName });
      await appendEvent(input.taskId, input.userId, "screenshot", `Step ${step} evidence captured`);
    };

    for (let actionIndex = 0; actionIndex < input.actions.length; actionIndex++) {
      if (input.isCancelled?.()) throw new Error("Automation cancelled by user.");
      const action = input.actions[actionIndex];
      const op = action.op;
      if (op === "navigate") {
        const block = await assertPublicHttpUrlResolved(action.url);
        if (block) throw new Error(block);
        await page.goto(action.url, { waitUntil: "domcontentloaded", timeout: 45000 });
        const redirectedBlock = await assertPublicHttpUrlResolved(page.url());
        if (redirectedBlock) throw new Error("Navigation stopped because the destination is not permitted.");
        notes.push("navigated");
        await appendEvent(input.taskId, input.userId, "navigate", "Page navigation completed");
        const landed = safePageUrl(page.url());
        if (landed) {
          const current = await getActionTask(input.taskId, input.userId);
          await setWorkflowState(input.taskId, input.userId, { ...(current?.workflowState || {}), pageUrl: landed, lastActivityAt: new Date().toISOString() });
        }
      } else if (op === "click") {
        await page.locator(action.selector).first().click({ timeout: action.timeoutMs || 20000 });
        notes.push("clicked");
        await appendEvent(input.taskId, input.userId, "click", "Page element clicked");
      } else if (op === "fill") {
        const loc = await resolveSafeFillTarget(page, action.selector, action.timeoutMs || 20000);
        await loc.fill(String(action.value ?? ""), { timeout: action.timeoutMs || 20000 });
        notes.push("filled");
        await appendEvent(input.taskId, input.userId, "fill", "Form field updated");
      } else if (op === "select") {
        await page.locator(action.selector).first().selectOption(String(action.value), {
          timeout: action.timeoutMs || 20000,
        });
        notes.push("selected");
        await appendEvent(input.taskId, input.userId, "select", "Dropdown selection updated");
      } else if (op === "scroll") {
        const amount = action.amount || 600;
        const dy = (action.direction || "down") === "up" ? -amount : amount;
        await page.mouse.wheel(0, dy);
        notes.push(`scroll:${action.direction || "down"}`);
        await appendEvent(input.taskId, input.userId, "scroll", `Scrolled ${action.direction || "down"}`);
      } else if (op === "wait") {
        if (action.selector) {
          await page.locator(action.selector).first().waitFor({ state: "visible", timeout: action.ms || 20000 });
        } else {
          await page.waitForTimeout(Math.min(action.ms || 1000, 15000));
        }
        notes.push("wait");
        await appendEvent(input.taskId, input.userId, "wait", "Wait condition completed");
      } else if (op === "press") {
        if (String(action.key).toLowerCase() === "enter") {
          const activeForm = await page.evaluate(() => {
            const active: any = document.activeElement;
            const form: any = active?.closest?.("form");
            return String(form?.action || "") + " " + String(active?.getAttribute?.("aria-label") || "");
          });
          if (/(checkout|payment|purchase|transfer|delete|publish|place-order)/i.test(activeForm)) {
            throw new Error("This action requires you to confirm it manually in the LENORY browser workspace.");
          }
        }
        await page.keyboard.press(action.key);
        notes.push(`press:${action.key}`);
        await appendEvent(input.taskId, input.userId, "press", "Keyboard action completed");
      } else if (op === "extract") {
        if (action.selector) {
          lastText = (await page.locator(action.selector).first().innerText({ timeout: 15000 }).catch(() => "")) || "";
        } else {
          lastText = await page.evaluate(() => {
            const body = document.body;
            return body ? (body.innerText || "").slice(0, 50000) : "";
          });
        }
        const max = action.maxChars || 12000;
        if (lastText.length > max) lastText = lastText.slice(0, max) + "\n…[truncated]";
        notes.push(`extract:${lastText.length}chars`);
        await appendEvent(input.taskId, input.userId, "extract", `${lastText.length} chars`);
      } else if (op === "screenshot") {
        const buf = await page.screenshot({
          type: "jpeg",
          quality: 75,
          fullPage: !!action.fullPage,
          timeout: 30000,
          mask: [page.locator('input[type="password"], input[autocomplete*="one-time-code" i], input[autocomplete*="cc-" i], input[name*="secret" i], input[name*="token" i]')],
        });
        if (buf.length <= 2_500_000 && screenshots.length < 12) {
          screenshotBase64 = Buffer.from(buf).toString("base64");
          screenshotMimeType = "image/jpeg";
          screenshots.push({ base64: screenshotBase64, mimeType: "image/jpeg", step: actionIndex + 1, action: "screenshot" });
        } else {
          screenshotBase64 = undefined;
          screenshotMimeType = undefined;
        }
        notes.push("screenshot");
        await appendEvent(input.taskId, input.userId, "screenshot", "Screenshot captured");
      }
      if (input.captureEveryStep && op !== "screenshot") {
        await capture(actionIndex + 1, op);
      }
    }

    const title = await page.title().catch(() => "");
    const url = safePageUrl(page.url());
    await touchActivity(input.taskId, input.userId);

    // Disconnect CDP client only — remote Browserbase session stays alive when keepAlive
    await browser.close().catch(() => {});
    browser = null;

    return {
      success: true,
      summary: notes.join(" · ") || "ok",
      title,
      url,
      text: lastText || undefined,
      screenshotBase64,
      screenshots,
      mimeType: screenshotMimeType,
    };
  } catch (e: any) {
    try {
      if (browser) await browser.close();
    } catch {}
    const rawMessage = String(e?.message || "Automation failed.");
    const msg = rawMessage
      .replace(/browserbase|playwright|chromium|cdp/gi, "LENORY browser service")
      .replace(/(api[_-]?key|token|secret|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
      .slice(0, 240);
    await appendEvent(input.taskId, input.userId, "action_error", msg);
    return { success: false, summary: msg, error: msg, screenshots };
  }
  });
}
