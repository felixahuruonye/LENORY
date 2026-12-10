/**
 * Classroom code execution via Judge0 CE (or RapidAPI Judge0).
 */
const LANGUAGE_IDS: Record<string, number> = {
  python: 71,
  java: 62,
  c: 50,
  cpp: 54,
  javascript: 63,
  typescript: 74,
  sql: 82,
  bash: 46,
};

export type ExecuteResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
  executionMs: number;
  runtimeLabel: string;
};

function normalizeLanguage(raw: string | undefined): string {
  const l = String(raw || "python").trim().toLowerCase();
  if (l === "js") return "javascript";
  if (l === "ts") return "typescript";
  if (l === "c++" || l === "cplusplus") return "cpp";
  if (l === "py" || l === "python3") return "python";
  if (l === "sh" || l === "shell") return "bash";
  return l;
}

function pickSourceFromTerminalCommand(
  command: string | undefined,
  files: Array<{ path?: string; name?: string; content?: string; language?: string }> | undefined,
  fallbackCode: string,
  language: string
): { code: string; language: string } {
  let lang = language;
  const cmd = String(command || "").trim();

  if (cmd) {
    if (/^python3?\b/i.test(cmd)) lang = "python";
    else if (/^javac?\b/i.test(cmd) || /^java\b/i.test(cmd)) lang = "java";
    else if (/^g\+\+|clang\+\+/i.test(cmd)) lang = "cpp";
    else if (/^gcc\b|clang\b/i.test(cmd)) lang = "c";
    else if (/^node\b/i.test(cmd)) lang = "javascript";
    else if (/^ts-node\b|tsx\b/i.test(cmd)) lang = "typescript";
    else if (/^bash\b|sh\b/i.test(cmd)) lang = "bash";
  }

  if (Array.isArray(files) && files.length > 0) {
    const extMap: Record<string, string[]> = {
      python: [".py"],
      java: [".java"],
      c: [".c"],
      cpp: [".cpp", ".cc", ".cxx"],
      javascript: [".js", ".mjs", ".cjs"],
      typescript: [".ts", ".tsx"],
      sql: [".sql"],
      bash: [".sh"],
    };
    const exts = extMap[lang] || [];
    const match =
      files.find((f) => {
        const name = f.path || f.name || "";
        return exts.some((e) => name.toLowerCase().endsWith(e));
      }) ||
      files.find((f) => normalizeLanguage(f.language) === lang) ||
      files[0];
    if (match?.content != null) {
      return { code: String(match.content), language: lang };
    }
  }

  return { code: fallbackCode, language: lang };
}

export async function executeClassroomCode(input: {
  mode?: string;
  command?: string;
  language?: string;
  code?: string;
  fileName?: string;
  files?: Array<{ path?: string; name?: string; content?: string; language?: string }>;
  stdin?: string;
}): Promise<ExecuteResult> {
  let language = normalizeLanguage(input.language);
  let code = typeof input.code === "string" ? input.code : "";

  if (input.mode === "terminal" || input.command) {
    const picked = pickSourceFromTerminalCommand(input.command, input.files, code, language);
    code = picked.code;
    language = picked.language;
  }

  if (!code || !code.trim()) {
    const err: any = new Error("No source code provided to execute");
    err.status = 400;
    throw err;
  }

  const languageId = LANGUAGE_IDS[language];
  if (!languageId) {
    const err: any = new Error(
      `Unsupported language "${language}". Supported: ${Object.keys(LANGUAGE_IDS).join(", ")}`
    );
    err.status = 400;
    throw err;
  }

  const baseUrl = (process.env.JUDGE0_API_URL || "https://ce.judge0.com").replace(/\/+$/, "");
  const url = `${baseUrl}/submissions?base64_encoded=false&wait=true`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (process.env.JUDGE0_API_KEY) {
    headers["X-RapidAPI-Key"] = process.env.JUDGE0_API_KEY;
    headers["X-RapidAPI-Host"] = process.env.JUDGE0_API_HOST || "judge0-ce.p.rapidapi.com";
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        language_id: languageId,
        source_code: code,
        stdin: typeof input.stdin === "string" ? input.stdin : "",
      }),
      signal: AbortSignal.timeout(25_000),
    });
  } catch (e: any) {
    return {
      stdout: "",
      stderr: `Judge0 request failed: ${e?.message || e}`,
      exitCode: 1,
      executionMs: 0,
      runtimeLabel: `Judge0 (${language})`,
    };
  }

  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    return {
      stdout: "",
      stderr: data?.message || data?.error || text || `Judge0 HTTP ${res.status}`,
      exitCode: 1,
      executionMs: 0,
      runtimeLabel: `Judge0 (${language})`,
    };
  }

  return {
    stdout: data?.stdout || "",
    stderr: data?.compile_output || data?.stderr || data?.message || "",
    exitCode: data?.status?.id === 3 ? 0 : 1,
    executionMs: Math.round((Number(data?.time) || 0) * 1000),
    runtimeLabel: `Judge0 (${language})`,
  };
}
