/**
 * Run: npx tsx server/actions/browserSessionRequest.test.ts
 */
import { buildBrowserSessionBody } from "./browserSessionRequest";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + detail}`);
  if (!ok) failures++;
}

const withKeep = buildBrowserSessionBody({ projectId: "p", keepAlive: true, viewport: { width: 1440, height: 900 } });
check("keepAlive is sent only when requested", withKeep.keepAlive === true);
check("viewport stays inside browserSettings", (withKeep.browserSettings as any)?.viewport?.width === 1440);

const fallback = buildBrowserSessionBody({ projectId: "p", keepAlive: false });
check("HTTP 400 retry omits keepAlive", !("keepAlive" in fallback));
check("fallback still has a viewport", (fallback.browserSettings as any)?.viewport?.width === 1280);

console.log(failures ? `\n${failures} FAILED` : "\nAll session-request tests passed");
process.exit(failures ? 1 : 0);
