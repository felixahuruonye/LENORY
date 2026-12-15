/**
 * LENORY AI Secure Automation Engine
 *
 * Executes one bounded, user-authorized workflow in an isolated cloud browser.
 * Every session is closed in finally; task leases and the cleanup watchdog cover
 * process interruption. Secrets and remote debugging endpoints never leave server code.
 */
import { createActionTask, updateTaskStatus, appendEvent, listEvents, addArtifact } from "./taskService";
import { openBrowserSessionForTask, liveViewForTask, closeBrowserSessionForTask } from "./sessionManager";
import { runPageActions, type PageAction } from "./pageActions";
import { assertPublicHttpUrl } from "./security";
import { uploadEvidence } from "./evidenceService";

export type AutomationAction =
  | { op: "navigate"; url: string }
  | { op: "click" | "logout"; selector: string }
  | { op: "type" | "fill"; selector: string; value: string }
  | { op: "select"; selector: string; value: string }
  | { op: "wait"; ms?: number; selector?: string }
  | { op: "scroll"; direction?: "up" | "down"; amount?: number }
  | { op: "press"; key: string }
  | { op: "extract"; selector?: string; maxChars?: number }
  | { op: "screenshot"; fullPage?: boolean };

export interface AutomationProgress {
  taskId: string;
  status: "starting" | "preview_ready" | "running" | "completed" | "failed" | "cancelled";
  detail: string;
  liveViewUrl?: string;
}

export interface AutomationEngineInput {
  userId: string;
  sessionId?: string | null;
  description: string;
  actions: AutomationAction[];
  onProgress?: (progress: AutomationProgress) => void;
  isCancelled?: () => boolean;
}

export interface AutomationEngineResult {
  success: boolean;
  taskId: string;
  finalStatus: "completed" | "failed" | "cancelled";
  stepLogs: Array<{ status: string; detail: string | null; createdAt: string }>;
  screenshotUrls: string[];
  screenshots: Array<{ url: string; title: string; id: string; taskId: string; base64: string; mimeType: string; storeLocally: true }>;
  title?: string;
  url?: string;
  extractedText?: string;
  error?: string;
}

function cleanDescription(value: string): string {
  return String(value || "LENORY browser workflow")
    .replace(/(password|passcode|token|secret|api[_ -]?key|otp|verification code)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+\/-]+=*/gi, "[redacted authorization]")
    .replace(/https?:\/\/[^\s]+/gi, "[redacted URL]")
    .slice(0, 500);
}

function cleanError(error: unknown): string {
  return String((error as any)?.message || "The automation could not be completed.")
    .replace(/browserbase|playwright|chromium|cdp/gi, "LENORY browser service")
    .replace(/(api[_-]?key|token|secret|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/wss?:\/\/[^\s]+/gi, "[redacted browser connection]")
    .replace(/https?:\/\/[^\s]+/gi, "[redacted URL]")
    .slice(0, 240);
}

function normalizeActions(input: AutomationAction[]): PageAction[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 20) {
    throw new Error("Provide between 1 and 20 browser actions.");
  }
  return input.map((action): PageAction => {
    if (!action || typeof action !== "object") throw new Error("Invalid browser action.");
    switch (action.op) {
      case "navigate": {
        const url = String(action.url || "").trim();
        if (assertPublicHttpUrl(url)) throw new Error("This destination is not permitted.");
        return { op: "navigate", url };
      }
      case "click":
      case "logout": {
        const selector = String(action.selector || "").trim();
        if (!selector) throw new Error("A selector is required for this action.");
        if (action.op === "click" && /purchase|checkout|delete|remove|pay|send|publish|confirm|transfer|place-order/i.test(selector)) {
          throw new Error("This action needs your confirmation. Complete it yourself in the LENORY browser preview.");
        }
        return { op: "click", selector: selector.slice(0, 500) };
      }
      case "type":
      case "fill": {
        const selector = String(action.selector || "").trim();
        if (!selector) throw new Error("A selector is required for this action.");
        if (/password|passcode|otp|one.?time|verification|2fa|security.?code|secret|cvv|card.?number|pin/i.test(selector)) {
          throw new Error("For your security, enter passwords, verification codes and payment details yourself in the LENORY browser preview.");
        }
        return { op: "fill", selector: selector.slice(0, 500), value: String(action.value ?? "").slice(0, 4000) };
      }
      case "select":
        return { op: "select", selector: String(action.selector || "").slice(0, 500), value: String(action.value ?? "").slice(0, 1000) };
      case "wait":
        return { op: "wait", ms: Math.max(0, Math.min(Number(action.ms || 1000), 15000)), selector: action.selector?.slice(0, 500) };
      case "scroll":
        return { op: "scroll", direction: action.direction === "up" ? "up" : "down", amount: Math.max(100, Math.min(Number(action.amount || 600), 2000)) };
      case "press":
        if (!/^(Enter|Tab|Escape|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown|Backspace|Delete|[A-Za-z0-9]{1,20})$/.test(action.key)) {
          throw new Error("This keyboard action is not supported.");
        }
        return { op: "press", key: action.key };
      case "extract":
        return { op: "extract", selector: action.selector?.slice(0, 500), maxChars: Math.max(100, Math.min(Number(action.maxChars || 12000), 20000)) };
      case "screenshot":
        return { op: "screenshot", fullPage: !!action.fullPage };
      default:
        throw new Error("This browser action is not supported.");
    }
  });
}

export async function executeLenoryAutomation(input: AutomationEngineInput): Promise<AutomationEngineResult> {
  const actions = normalizeActions(input.actions);
  const task = await createActionTask({
    userId: input.userId,
    sessionId: input.sessionId,
    description: `LENORY browser workflow (${actions.length} actions)`,
    tool: "browser_execute_workflow",
    payload: { actionCount: actions.length },
    initialStatus: "running",
  });

  let sessionOpened = false;
  let finalStatus: AutomationEngineResult["finalStatus"] = "failed";
  let screenshots: AutomationEngineResult["screenshots"] = [];
  const screenshotUrls: string[] = [];
  let title: string | undefined;
  let url: string | undefined;
  let extractedText: string | undefined;
  let failure: string | undefined;
  let cancellationMonitor: ReturnType<typeof setInterval> | undefined;

  input.onProgress?.({ taskId: task.id, status: "starting", detail: "Preparing secure browser session." });
  try {
    const opened = await openBrowserSessionForTask({ userId: input.userId, taskId: task.id, viewport: { width: 1440, height: 900 }, keepAlive: false });
    if (!opened.ok) throw new Error(opened.reason);
    sessionOpened = true;
    cancellationMonitor = setInterval(() => {
      if (input.isCancelled?.()) {
        if (cancellationMonitor) clearInterval(cancellationMonitor);
        void closeBrowserSessionForTask(task.id, input.userId).catch(() => {});
      }
    }, 500);

    let liveViewUrl: string | undefined;
    try {
      liveViewUrl = (await liveViewForTask(task.id, input.userId)).liveViewUrl;
    } catch {
      // Screenshots and step logs remain available even if live preview is unsupported.
    }
    input.onProgress?.({
      taskId: task.id,
      status: "preview_ready",
      detail: "LENORY browser preview is ready.",
      liveViewUrl,
    });
    await updateTaskStatus(task.id, input.userId, "running");
    await appendEvent(task.id, input.userId, "running", "Secure browser workflow started.");
    input.onProgress?.({ taskId: task.id, status: "running", detail: "Executing requested browser steps." });

    const result = await runPageActions({
      userId: input.userId,
      taskId: task.id,
      actions,
      captureEveryStep: true,
      isCancelled: input.isCancelled,
    });
    title = result.title;
    url = result.url;
    extractedText = result.text;
    for (const shot of result.screenshots || []) {
      const uploaded = await uploadEvidence({
        userId: input.userId,
        taskId: task.id,
        buffer: Buffer.from(shot.base64, "base64"),
        mimeType: shot.mimeType,
        fileName: `step-${shot.step}-${Date.now()}.${shot.mimeType === "image/jpeg" ? "jpg" : "png"}`,
      });
      const screenshotUrl = uploaded?.url || `data:${shot.mimeType};base64,${shot.base64}`;
      screenshotUrls.push(screenshotUrl);
      if (uploaded?.path) {
        await addArtifact({
          taskId: task.id,
          userId: input.userId,
          kind: "screenshot",
          path: uploaded.path,
          publicUrl: uploaded.url,
          mimeType: shot.mimeType,
        });
      }
      screenshots.push({
        url: screenshotUrl,
        title: `LENORY step ${shot.step}: ${shot.action}`,
        id: `lenory_${task.id}_${shot.step}`,
        taskId: task.id,
        base64: shot.base64,
        mimeType: shot.mimeType,
        storeLocally: true,
      });
    }
    if (!result.success) {
      if (input.isCancelled?.()) {
        finalStatus = "cancelled";
        failure = "Automation cancelled by user.";
        await updateTaskStatus(task.id, input.userId, "cancelled", { error: failure });
      } else {
        throw new Error(result.error || result.summary || "Browser action failed.");
      }
    } else if (input.isCancelled?.()) {
      finalStatus = "cancelled";
      failure = "Automation cancelled by user.";
      await updateTaskStatus(task.id, input.userId, "cancelled", { error: failure });
    } else {
      finalStatus = "completed";
      await updateTaskStatus(task.id, input.userId, "completed", {
        result: { title, url, screenshotCount: screenshots.length },
      });
      await appendEvent(task.id, input.userId, "completed", "All requested browser steps completed.");
    }
  } catch (error) {
    failure = cleanError(error);
    finalStatus = input.isCancelled?.() ? "cancelled" : "failed";
    await appendEvent(task.id, input.userId, finalStatus, failure);
    await updateTaskStatus(task.id, input.userId, finalStatus, { error: failure });
  } finally {
    if (cancellationMonitor) clearInterval(cancellationMonitor);
    // Mandatory cloud-session release on success, failure and cancellation.
    if (sessionOpened) {
      try {
        await closeBrowserSessionForTask(task.id, input.userId);
      } catch {
        failure = "LENORY could not confirm browser session termination. Cleanup is being retried.";
        finalStatus = "failed";
        await updateTaskStatus(task.id, input.userId, "failed", { error: failure });
        await appendEvent(task.id, input.userId, "cleanup_pending", "Session release will be retried by the cleanup watchdog.");
      }
    }
    if (finalStatus === "completed") {
      input.onProgress?.({ taskId: task.id, status: "completed", detail: "Workflow completed and browser session closed." });
    } else {
      input.onProgress?.({ taskId: task.id, status: finalStatus, detail: finalStatus === "cancelled" ? "Workflow cancelled and browser session closed." : "Workflow failed; browser cleanup was requested." });
    }
  }

  const events = await listEvents(task.id, input.userId);
  return {
    success: finalStatus === "completed",
    taskId: task.id,
    finalStatus,
    stepLogs: events.map((event) => ({ status: event.status, detail: event.detail, createdAt: event.createdAt })),
    screenshotUrls,
    screenshots,
    title,
    url,
    extractedText,
    error: failure,
  };
}
