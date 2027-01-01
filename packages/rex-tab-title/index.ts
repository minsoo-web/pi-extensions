import { type ExtensionAPI, parseSkillBlock } from "@earendil-works/pi-coding-agent";
import { renameTab } from "./rex.ts";

export default function rexTabTitle(pi: ExtensionAPI) {
  const block = process.env.REX_BLOCK;
  if (!block) return;

  let eligible = false;
  let pending: string | undefined;
  const controller = new AbortController();

  pi.on("session_start", (event, ctx) => {
    eligible = ctx.mode === "tui" && event.reason !== "resume" && event.reason !== "fork"
      && !ctx.sessionManager.getEntries().some(e => e.type === "message" && e.message.role === "user");
  });
  pi.on("session_shutdown", () => controller.abort());

  // Capture text before skill/template expansion, but ignore intercepted inputs.
  pi.on("input", (event) => {
    if (!eligible) return;
    pending = event.source === "interactive" ? event.text.trim() : undefined;
  });

  pi.on("before_agent_start", (event, ctx) => {
    if (!eligible || pending === undefined || event.messageType !== "user") return;
    eligible = false;
    const skill = parseSkillBlock(pending);
    const prompt = skill ? skill.userMessage : pending.replace(/^\/skill:\S+\s*/, "");
    pending = undefined;
    if (!prompt || !ctx.model) return;
    const model = `${ctx.model.provider}/${ctx.model.id}`;
    // Tab names are best-effort: never delay or fail the main prompt.
    void renameTab({ pi, block, model, prompt, signal: controller.signal }).catch(() => {});
  });
}
