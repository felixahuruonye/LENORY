/**
 * High-level browser session lifecycle for LENORY ACTIONS.
 * Cost controls → runtime create → task attach → live view → close/settle.
 */
import { getRuntimeProviderName } from "./browserRuntime";
import { browserbaseRuntime } from "./browserbaseRuntime";
import {
  reserveBrowserUsage,
  trackSessionOpen,
  settleBrowserUsage,
  loadCostLimits,
} from "./costControl";
import { attachBrowserSession, updateTaskStatus, appendEvent, getActionTask, setWorkflowState } from "./taskService";

export async function getActiveRuntime() {
  const name = getRuntimeProviderName();
  if (name === "browserbase") {
    if (!(await browserbaseRuntime.isAvailable())) {
      throw new Error(
        "LENORY Secure Automation Engine is not configured yet. Please contact the platform administrator."
      );
    }
    return browserbaseRuntime;
  }
  throw new Error(
    "LENORY Secure Automation Engine is unavailable in this environment."
  );
}

export async function openBrowserSessionForTask(input: {
  userId: string;
  taskId: string;
  viewport?: { width: number; height: number };
  keepAlive?: boolean;
}): Promise<
  | { ok: true; sessionId: string; provider: string; reservationId: string }
  | { ok: false; reason: string }
> {
  const reserved = await reserveBrowserUsage({ userId: input.userId, taskId: input.taskId });
  if (!reserved.ok) return reserved;

  let runtime: any = null;
  let handle: any = null;
  try {
    runtime = await getActiveRuntime();
    handle = await runtime.createSession({
      userId: input.userId,
      taskId: input.taskId,
      viewport: input.viewport,
      keepAlive: input.keepAlive !== false,
    });
    await attachBrowserSession(input.taskId, input.userId, {
      provider: handle.provider,
      browserSessionId: handle.sessionId,
      workflowState: {
        reservationId: reserved.reservation.reservationId,
        reservedMinutes: reserved.reservation.reservedMinutes,
        openedAt: handle.createdAt,
        cleanupPending: false,
      },
    });
    trackSessionOpen(input.userId, handle.sessionId);
    await appendEvent(input.taskId, input.userId, "browser_session", "LENORY secure browser session opened.");
    return {
      ok: true,
      sessionId: handle.sessionId,
      provider: handle.provider,
      reservationId: reserved.reservation.reservationId,
    };
  } catch (error: any) {
    const reason = String(error?.message || "LENORY could not create a secure browser session. Please retry shortly.").slice(0, 260);
    await appendEvent(input.taskId, input.userId, "browser_session_error", reason).catch(() => {});
    if (handle?.sessionId && runtime) {
      try { await runtime.closeSession(handle.sessionId, input.userId); } catch {}
      try { const { trackSessionClose } = await import("./costControl"); trackSessionClose(input.userId, handle.sessionId, input.taskId); } catch {}
    } else {
      try { const { trackSessionClose } = await import("./costControl"); trackSessionClose(input.userId, "", input.taskId); } catch {}
    }
    try {
      const { releaseReservation } = await import("./costControl");
      releaseReservation(reserved.reservation.reservationId);
    } catch {}
    return { ok: false, reason };
  }
}

export const TERMINAL_TASK_STATUSES = ["completed", "failed", "cancelled", "timed_out"] as const;

/** Error carrying an HTTP status and a stable machine-readable code for the preview. */
export class LiveViewError extends Error {
  constructor(message: string, readonly statusCode: number, readonly code: string, readonly taskStatus?: string) {
    super(message);
  }
}

export async function liveViewForTask(taskId: string, userId: string) {
  const task = await getActionTask(taskId, userId);
  if (!task) throw new LiveViewError("Browser task not found.", 404, "TASK_NOT_FOUND");
  if (!task.browserSessionId) {
    throw new LiveViewError(
      "This task has no browser session yet. It may still be starting.",
      409,
      "NO_SESSION",
      task.status,
    );
  }
  if (task.workflowState?.closedAt || (TERMINAL_TASK_STATUSES as readonly string[]).includes(task.status)) {
    throw new LiveViewError(
      `This browser task has ${task.workflowState?.closedAt ? "closed" : task.status}. Start a new browser task to get a live preview.`,
      409,
      "SESSION_ENDED",
      task.status,
    );
  }
  let runtime;
  try {
    runtime = await getActiveRuntime();
  } catch (error: any) {
    throw new LiveViewError(error?.message || "Browser service is unavailable.", 503, "RUNTIME_UNAVAILABLE", task.status);
  }
  try {
    const view = await runtime.getLiveView(task.browserSessionId, userId);
    return { ...view, taskStatus: task.status, pageUrl: task.workflowState?.pageUrl || null };
  } catch (error: any) {
    // Provider 404 means the remote session is gone; anything else is treated as transient.
    const gone = error?.statusCode === 404;
    throw new LiveViewError(
      gone ? "The remote browser session has ended." : (error?.message || "Browser preview is temporarily unavailable."),
      gone ? 409 : 502,
      gone ? "SESSION_ENDED" : "PROVIDER_ERROR",
      task.status,
    );
  }
}

/** Newest non-terminal browser task for this user (optionally for one conversation). */
const ACTIVE_BROWSER_STATUSES = ["queued", "starting", "running", "awaiting_human", "awaiting_approval"] as const;

export async function findActiveBrowserTask(userId: string, conversationId?: string | null) {
  const { listUserTasks } = await import("./taskService");
  const tasks = await listUserTasks(userId, 40);
  return tasks.find((t) =>
    (ACTIVE_BROWSER_STATUSES as readonly string[]).includes(t.status) &&
    !t.workflowState?.closedAt &&
    (!conversationId || t.sessionId === conversationId) &&
    (!!t.browserSessionId || /browser/i.test(String(t.tool || "")))
  ) || null;
}

export async function pauseForHuman(taskId: string, userId: string, detail?: string) {
  await updateTaskStatus(taskId, userId, "awaiting_human");
  await appendEvent(taskId, userId, "awaiting_human", detail || "Waiting for user in Browser Workspace");
}

export async function resumeFromHuman(taskId: string, userId: string) {
  const task = await getActionTask(taskId, userId);
  if (!task) throw new Error("Task not found");
  // Automatic page-change continuation can arrive after a user has already
  // resumed the task. Treat that as an idempotent success.
  if (task.status === "running") return task;
  if (task.status !== "awaiting_human" && task.status !== "awaiting_approval") {
    throw new Error(`Task is not waiting for human (status=${task.status})`);
  }
  await updateTaskStatus(taskId, userId, "running");
  await appendEvent(taskId, userId, "resumed", "User returned control to LENORY");
  return task;
}

export async function closeBrowserSessionForTask(taskId: string, userId: string) {
  const task = await getActionTask(taskId, userId);
  if (!task?.browserSessionId || task.workflowState?.closedAt) return;
  const openedAt = task.workflowState?.openedAt ? Date.parse(task.workflowState.openedAt) : Date.now();
  const elapsed = Date.now() - openedAt;
  const durationSec = Math.max(1, Math.round((Number.isFinite(elapsed) ? elapsed : 0) / 1000));
  const limits = loadCostLimits();
  const reservedSeconds = Number(task.workflowState?.reservedMinutes || 0) * 60;
  const sessionCap = reservedSeconds > 0
    ? Math.min(limits.maxSessionDurationSec, reservedSeconds)
    : limits.maxSessionDurationSec;
  const capped = Math.min(durationSec, sessionCap);
  const closingState = {
    ...(task.workflowState || {}),
    cleanupPending: true,
    closingAt: new Date().toISOString(),
  };

  // Mark the lease pending before the remote call so a process crash is recoverable.
  await setWorkflowState(taskId, userId, closingState).catch(() => {});
  try {
    const runtime = await getActiveRuntime();
    await runtime.closeSession(task.browserSessionId, userId);
  } catch {
    await setWorkflowState(taskId, userId, {
      ...closingState,
      cleanupRequestedAt: new Date().toISOString(),
    }).catch(() => {});
    await appendEvent(taskId, userId, "cleanup_pending", "LENORY will retry browser session termination.");
    throw new Error("LENORY could not confirm browser session termination. Cleanup will retry automatically.");
  }

  try {
    await settleBrowserUsage({
      userId,
      taskId,
      sessionId: task.browserSessionId,
      provider: "cloud",
      durationSec: capped,
      reservationId: task.workflowState?.reservationId,
    });
  } catch {
    await setWorkflowState(taskId, userId, {
      ...closingState,
      usageSettlementPending: true,
      cleanupRequestedAt: new Date().toISOString(),
    }).catch(() => {});
    await appendEvent(taskId, userId, "usage_pending", "LENORY will retry usage settlement and capacity release.");
    throw new Error("LENORY could not finalize browser usage accounting. Cleanup will retry automatically.");
  }

  await setWorkflowState(taskId, userId, {
    ...closingState,
    closedAt: new Date().toISOString(),
    cleanupPending: false,
    usageSettlementPending: false,
  });
  await appendEvent(taskId, userId, "browser_closed", `Browser session closed after ${capped}s`);
}
