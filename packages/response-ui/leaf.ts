import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Monokai } from "./monokai.ts";

export const copyLabel = " Copy";
export const copiedLabel = "✓ Copied";

export type Display = {
	terminal: Pick<typeof import("@earendil-works/pi-tui"), "visibleWidth" | "truncateToWidth" | "wrapTextWithAnsi">;
	theme: Theme;
	monokai?: Monokai;
	interactive: boolean;
};

// Material Icon Theme colors paired with terminal-safe, single-cell Nerd Font glyphs.
const icons = new Map<string, [string, string]>();
function icon(names: string, glyph: string, rgb: string) {
	for (const name of names.split(" ")) icons.set(name, [glyph, rgb]);
}
icon("ts typescript mts cts", "", "2;136;209");
icon("js javascript mjs cjs", "", "255;213;79");
icon("jsx tsx react", "", "77;208;225");
icon("py python python3", "", "253;216;53");
icon("go golang", "", "0;172;193");
icon("rs rust", "", "255;112;67");
icon("sh bash shell shellscript zsh fish console terminal", "", "255;112;67");
icon("json jsonc json5", "", "255;202;40");
icon("yaml yml", "", "239;83;80");
icon("md markdown mdx", "", "66;165;245");
icon("html xml", "", "239;83;80");
icon("css scss", "", "66;165;245");
icon("java", "", "239;83;80");
icon("kotlin kt", "", "171;71;188");
icon("swift", "", "255;112;67");
icon("c", "", "66;165;245");
icon("cpp c++", "", "66;165;245");
icon("cs c# csharp", "󰌛", "126;87;194");
icon("sql sqlite postgres mysql", "", "255;202;40");
icon("rb ruby", "", "239;83;80");
icon("php", "", "126;87;194");
icon("lua", "", "66;165;245");
icon("diff patch", "", "255;112;67");
icon("docker dockerfile", "", "66;165;245");

// Pi reuses highlighted line arrays for unchanged Markdown blocks across
// streaming updates and resizes. Keep their TextMate results just as long.
const styled = new WeakMap<string[], string[]>();

const fg = (rgb: string) => `\x1b[38;2;${rgb}m`;
const paint = (rgb: string, text: string) => `${fg(rgb)}${text}\x1b[39m`;

export function frameCode(cached: string[], code: string, language: string, available: number, display: Display) {
	const { terminal: { visibleWidth, truncateToWidth, wrapTextWithAnsi }, theme, interactive } = display;
	const lang = language.split(/\s+/)[0] || "text";
	const key = lang.toLowerCase();
	const background = display.monokai?.background ?? "";
	let highlighted = cached;
	if (display.monokai) {
		highlighted = styled.get(cached) ?? display.monokai.highlight(code, key);
		styled.set(cached, highlighted);
	}
	const [glyph, rgb] = icons.get(key) ?? ["󰈙", "66;165;245"];
	const border = (text: string) => theme.name === "dark" ? paint("88;102;132", text) : theme.fg("dim", text);
	const digits = String(highlighted.length).length;
	let longest = 0;
	for (const line of highlighted) longest = Math.max(longest, visibleWidth(line));
	const width = Math.min(available, Math.max(46, longest + digits + 5));
	const inner = width - digits - 5;
	const button = interactive ? ` ${theme.fg("muted", copyLabel)} ` : "";
	const prefix = border("┌─ ") + paint(rgb, glyph) + " ";
	const label = truncateToWidth(lang, width - visibleWidth(prefix + button) - 4, "…");
	const start = prefix + theme.fg("muted", label) + " ";
	const header = start + border("─".repeat(width - visibleWidth(start + button) - 1)) + button + border("┐");
	const lines = [header];
	for (const [i, line] of highlighted.entries()) {
		for (const [j, part] of wrapTextWithAnsi(line, inner).entries()) {
			const number = (j === 0 ? String(i + 1) : "").padStart(digits);
			const body = truncateToWidth(part, inner, "", true).replaceAll("\x1b[0m", "\x1b[0m" + background);
			lines.push(border(`│${number}│`) + background + " " + body + " \x1b[0m" + border("│"));
		}
	}
	lines.push(border(`└${"─".repeat(digits)}┴${"─".repeat(inner + 2)}┘`));
	return { lines, width, buttonX: width - visibleWidth(button) };
}
