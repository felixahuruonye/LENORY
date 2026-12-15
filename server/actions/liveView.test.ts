/**
 * Live-view / preview attachment regression tests (no network, in-memory task store).
 * Run: npx tsx server/actions/liveView.test.ts
 */
import { createActionTask, attachBrowserSession, updateTaskStatus } from "./taskService";
import { liveViewForTask, findActiveBrowserTask, LiveViewError } from "./sessionManager";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + detail}`);
  if (!ok) failures++;
}
async function code(fn: () => Promise<unknown>) {
  try { await fn(); return { status: 200, code: "OK" }; }
  catch (e: any) { return { status: e instanceof LiveViewError ? e.statusCode : -1, code: e?.code ?? e?.message }; }
}

(async () => {
  const user = "user-a", other = "user-b", convo = "convo-1";

  const unknown = await code(() => liveViewForTask("does-not-exist", user));
  check("unknown task -> 404 TASK_NOT_FOUND", unknown.status === 404 && unknown.code === "TASK_NOT_FOUND", JSON.stringify(unknown));

  const t = await createActionTask({ userId: user, sessionId: convo, description: "t", tool: "browser_open_session", payload: {}, initialStatus: "running" });
  const noSession = await code(() => liveViewForTask(t.id, user));
  check("a starting browser task is attachable before its session exists", (await findActiveBrowserTask(user, convo))?.id === t.id);
  check("task without session -> 409 NO_SESSION (not a generic 400)", noSession.status === 409 && noSession.code === "NO_SESSION", JSON.stringify(noSession));

  await attachBrowserSession(t.id, user, { provider: "browserbase", browserSessionId: "sess-1", workflowState: {} });
  const active = await findActiveBrowserTask(user, convo);
  check("active task found for the right user + conversation", active?.id === t.id, String(active?.id));
  check("other conversation does not get this task", (await findActiveBrowserTask(user, "convo-2")) === null);
  check("other user does not get this task", (await findActiveBrowserTask(other, convo)) === null);
  const crossUser = await code(() => liveViewForTask(t.id, other));
  check("another user's task is invisible (404)", crossUser.status === 404, JSON.stringify(crossUser));

  await updateTaskStatus(t.id, user, "completed");
  const ended = await code(() => liveViewForTask(t.id, user));
  check("completed task -> 409 SESSION_ENDED, not a dead 'live' preview", ended.status === 409 && ended.code === "SESSION_ENDED", JSON.stringify(ended));
  check("completed task is no longer 'active'", (await findActiveBrowserTask(user, convo)) === null);

  console.log(failures ? `\n${failures} FAILED` : "\nAll live-view tests passed");
  process.exit(failures ? 1 : 0);
})();
