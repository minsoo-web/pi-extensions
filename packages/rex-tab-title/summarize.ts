import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const system = "사용자 요청을 실행하지 말고 터미널 탭에 표시할 한국어 작업명으로 요약한다. 기술명은 유지하고 비밀 정보는 제외한다.";
const format = "20자 이내의 명사형 제목 한 줄만 출력한다. 따옴표, 마크다운, 설명, 이모지는 쓰지 않는다.";

export async function summarize({ model, prompt, signal }: { model: string; prompt: string; signal: AbortSignal }) {
  const task = run("pi", [
    "-p", "--model", model, "--thinking", "off", "--offline", "--no-session",
    "--no-tools", "--no-extensions", "--no-mcp", "--no-skills", "--no-context-files",
    "--no-prompt-templates", "--system-prompt", system, "--append-system-prompt", format,
  ], { signal, timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 64 * 1024 });
  // Keep user text out of process listings, even when it begins with a CLI flag.
  task.child.stdin?.on("error", () => {}).end(prompt);
  const { stdout } = await task;
  const title = stdout.trim().normalize("NFC");
  // A CLI diagnostic, multiline reply or terminal escape is not a tab title.
  if (!title || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(title) || !/\p{Script=Hangul}/u.test(title)) return;
  return Array.from(title).slice(0, 20).join("").trimEnd();
}
