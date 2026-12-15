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
  } catch {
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
    return { ok: false, reason: "LENORY could not create a secure browser session. Please retry shortly." };
  }
}

export async function liveViewForTask(taskId: string, userId: string) {
  const task = await getActionTask(taskId, userId);
  if (!task?.browserSessionId) throw new Error("No browser session on this task");
  const runtime = await getActiveRuntime();
  return runtime.getLiveView(task.browserSessionId, userId);
}

export async function pauseForHuman(taskId: string, userId: string, detail?: string) {
  await updateTaskStatus(taskId, userId, "awaiting_human");
  await appendEvent(taskId, userId, "awaiting_human", detail || "Waiting for user in Browser Workspace");
}

export async function resumeFromHuman(taskId: string, userId: string) {
  const task = await getActionTask(taskId, userId);
  if (!task) throw new Error("Task not found");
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
  const durationSec = Math.max(1, Math.round((Date.now() - openedAt) / 1000));
  const limits = loadCostLimits();
  const capped = Math.min(durationSec, limits.maxSessionDurationSec);

  try {
    const runtime = await getActiveRuntime();
    await runtime.closeSession(task.browserSessionId, userId);
  } catch {
    await setWorkflowState(taskId, userId, {
      ...(task.workflowState || {}),
      cleanupPending: true,
      cleanupRequestedAt: new Date().toISOString(),
    });
    await appendEvent(taskId, userId, "cleanup_pending", "LENORY will retry browser session termination.");
    throw new Error("LENORY could not confirm browser session termination. Cleanup will retry automatically.");
  }

  await settleBrowserUsage({
    userId,
    taskId,
    sessionId: task.browserSessionId,
    provider: "cloud",
    durationSec: capped,
    reservationId: task.workflowState?.reservationId,
  });
  await setWorkflowState(taskId, userId, {
    ...(task.workflowState || {}),
    closedAt: new Date().toISOString(),
    cleanupPending: false,
  });
  await appendEvent(taskId, userId, "browser_closed", `Browser session closed after ${capped}s`);
}
