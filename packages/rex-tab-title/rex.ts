import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { Value } from "typebox/value";
import { summarize } from "./summarize.ts";

const Location = Type.Object({ block_id: Type.String(), window_id: Type.String({ minLength: 1 }) });

type Request = {
  pi: ExtensionAPI;
  block: string;
  model: string;
  prompt: string;
  signal: AbortSignal;
};

export async function renameTab({ pi, block, model, prompt, signal }: Request) {
  const options = { signal, timeout: 2500, maxBuffer: 64 * 1024 };
  const result = await pi.exec("rex", ["--autostart=false", "whoami", "--json"], options);
  if (result.code !== 0 || signal.aborted) return;
  const location: unknown = JSON.parse(result.stdout);
  if (!Value.Check(Location, location) || location.block_id !== block) return;

  const title = await summarize({ model, prompt, signal });
  if (!title || signal.aborted) return;
  await pi.exec("rex", ["--autostart=false", "window", "rename", "--", location.window_id, title], options);
}
