/**
 * Run: npx tsx client/src/lib/chatSend.test.ts
 */
import { resolveOutgoingMessage, shouldDropPreviewUrl } from "./chatSend";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + detail}`);
  if (!ok) failures++;
}

const click = { type: "click", preventDefault() {} };
check("click event is not treated as the message", resolveOutgoingMessage(click, "hello") === "hello");
check("explicit string override is kept", resolveOutgoingMessage("continue", "hello") === "continue");
check("empty draft stays empty when there is no override", resolveOutgoingMessage(undefined, "") === "");

check("NO_SESSION does not erase a valid preview URL", shouldDropPreviewUrl(409, "NO_SESSION") === false);
check("provider 502 does not erase a valid preview URL", shouldDropPreviewUrl(502, "PROVIDER_ERROR") === false);
check("unknown task drops the preview", shouldDropPreviewUrl(404, "TASK_NOT_FOUND") === true);
check("ended session drops the preview", shouldDropPreviewUrl(409, "SESSION_ENDED") === true);

console.log(failures ? `\n${failures} FAILED` : "\nAll chat-send tests passed");
process.exit(failures ? 1 : 0);
