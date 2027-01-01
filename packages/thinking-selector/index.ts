import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { type ExtensionAPI, SettingsManager, ThinkingSelectorComponent } from "@earendil-works/pi-coding-agent";

type Choice = { level: ReturnType<ExtensionAPI["getThinkingLevel"]>; persist: boolean };

export default function thinkingSelector(pi: ExtensionAPI) {
  // Disable the built-in app.thinking.cycle in keybindings.json to free Shift+Tab.
  pi.registerShortcut("shift+tab", {
    description: "Toggle thinking between medium and high",
    handler(ctx) {
      const levels = ctx.model && getSupportedThinkingLevels(ctx.model);
      if (!levels?.includes("medium") || !levels.includes("high")) {
        ctx.ui.notify("This toggle requires both medium and high thinking levels.", "warning");
        return;
      }
      pi.setThinkingLevel(pi.getThinkingLevel() === "medium" ? "high" : "medium");
    },
  });

  pi.registerShortcut("ctrl+shift+l", {
    description: "Select thinking level",
    async handler(ctx) {
      if (!ctx.model) {
        ctx.ui.notify("Select a model first (Ctrl+L).", "warning");
        return;
      }

      const levels = getSupportedThinkingLevels(ctx.model);
      const settings = SettingsManager.create(ctx.cwd, undefined, { projectTrusted: ctx.isProjectTrusted() });
      // Inline custom dialogs reset the draft and move the cursor to its end.
      const choice = await ctx.ui.custom<Choice | undefined>(
        (_tui, _theme, _keys, done) =>
          new ThinkingSelectorComponent(
            pi.getThinkingLevel(),
            levels,
            (level) => done({ level, persist: false }),
            () => done(undefined),
            (level) => done({ level, persist: true }),
            settings.getDefaultThinkingLevel() ?? "medium",
          ),
        { overlay: true, overlayOptions: { anchor: "bottom-center", width: "100%" } },
      );
      if (!choice) return;

      pi.setThinkingLevel(choice.level);
      if (choice.persist) {
        settings.setDefaultThinkingLevel(choice.level);
        await settings.flush();
        const failure = settings.drainErrors().find(({ scope }) => scope === "global");
        if (failure) {
          ctx.ui.notify(`Could not save default thinking level: ${failure.error.message}`, "error");
          return;
        }
      }
      ctx.ui.notify(`${choice.persist ? "Default thinking level" : "Thinking level"}: ${pi.getThinkingLevel()}`, "info");
    },
  });
}
