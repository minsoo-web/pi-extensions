import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { IGrammar, IRawTheme } from "vscode-textmate";

type ThemeFile = { include?: string; colors?: Record<string, string>; tokenColors?: IRawTheme["settings"] };
type Contribution = { language?: string; scopeName: string; path: string; injectTo?: string[] };

function readJson(path: string) {
	return JSON.parse(readFileSync(path, "utf8"));
}

function activeThemePath() {
	if (process.env.PI_ONE_MONOKAI_THEME) return process.env.PI_ONE_MONOKAI_THEME;
	const root = join(homedir(), ".vscode/extensions");
	const installed: { identifier: { id: string }; relativeLocation: string }[] = readJson(join(root, "extensions.json"));
	const theme = installed.find(entry => entry.identifier.id === "azemoh.one-monokai");
	if (!theme) throw new Error("One Monokai is not installed in VS Code");
	return join(root, theme.relativeLocation, "themes/OneMonokai-color-theme.json");
}

// One Monokai 1.3 inherits its TextMate rules and editor background from Classic.
function readTheme(path: string) {
	const seen = new Set<string>();
	const colors: Record<string, string> = {};
	const settings: IRawTheme["settings"] = [];
	function include(file: string) {
		if (seen.has(file)) throw new Error("Circular VS Code theme include");
		seen.add(file);
		const json: ThemeFile = readJson(file);
		if (json.include) include(resolve(dirname(file), json.include));
		Object.assign(colors, json.colors);
		settings.push(...json.tokenColors ?? []);
	}
	include(path);
	const foreground = colors["editor.foreground"] ?? "#D4D4D4"; // VS Code dark default
	const background = colors["editor.background"] ?? "#1E1E1E";
	settings.unshift({ settings: { foreground, background } });
	return { settings, foreground, background };
}

function grammarFiles() {
	const vscode = "/Applications/Visual Studio Code.app/Contents/Resources/app/extensions";
	const rscode = "/Applications/RSCode.app/Contents/Resources/app/extensions";
	const root = process.env.PI_VSCODE_EXTENSIONS ?? (existsSync(vscode) ? vscode : rscode);
	const files = new Map<string, string>();
	const languages = new Map<string, string>();
	const injections = new Map<string, string[]>();
	for (const folder of readdirSync(root)) {
		const manifest = join(root, folder, "package.json");
		if (!existsSync(manifest)) continue;
		const pkg: { contributes?: { grammars?: Contribution[] } } = readJson(manifest);
		for (const grammar of pkg.contributes?.grammars ?? []) {
			files.set(grammar.scopeName, join(root, folder, grammar.path));
			if (grammar.language) languages.set(grammar.language, grammar.scopeName);
			for (const scope of grammar.injectTo ?? []) {
				injections.set(scope, [...injections.get(scope) ?? [], grammar.scopeName]);
			}
		}
	}
	return { files, languages, injections };
}

const aliases = new Map<string, string>();
function alias(language: string, names: string) {
	for (const name of names.split(" ")) aliases.set(name, language);
}
alias("typescript", "ts mts cts");
alias("javascript", "js mjs cjs");
alias("typescriptreact", "tsx");
alias("javascriptreact", "jsx react");
alias("python", "py python3");
alias("go", "golang");
alias("rust", "rs");
alias("shellscript", "bash sh shell zsh fish console terminal");
alias("jsonc", "json5");
alias("yaml", "yml");
alias("markdown", "md mdx");
alias("cpp", "c++");
alias("csharp", "cs c#");
alias("sql", "sqlite postgres mysql");
alias("ruby", "rb");
alias("diff", "patch");
alias("dockerfile", "docker");
alias("powershell", "ps1 pwsh");

function rgb(hex: string, channel = 38) {
	const value = Number.parseInt(hex.slice(1, 7), 16);
	return `\x1b[${channel};2;${value >> 16};${value >> 8 & 255};${value & 255}m`;
}

export type Monokai = Awaited<ReturnType<typeof loadOneMonokai>>;

export async function loadOneMonokai() {
	const theme = readTheme(activeThemePath());
	const { files, languages, injections } = grammarFiles();
	// Resolve from this package even when Pi discovers it through a symlink.
	const local = createRequire(import.meta.url);
	const tm: typeof import("vscode-textmate") = local("vscode-textmate");
	const onig: typeof import("vscode-oniguruma") = local("vscode-oniguruma");
	const wasm = local.resolve("vscode-oniguruma/release/onig.wasm");
	await onig.loadWASM(readFileSync(wasm).buffer);
	const registry = new tm.Registry({
		theme: { settings: theme.settings },
		onigLib: Promise.resolve(onig),
		getInjections: scope => injections.get(scope),
		async loadGrammar(scope) {
			const path = files.get(scope);
			return path ? tm.parseRawGrammar(readFileSync(path, "utf8"), path) : null;
		},
	});
	const grammars = new Map<string, IGrammar>();
	await Promise.all([...languages].map(async ([language, scope]) => {
		const grammar = await registry.loadGrammar(scope);
		if (grammar) grammars.set(language, grammar);
	}));
	const colors = registry.getColorMap();
	const background = rgb(theme.background, 48);
	const foreground = rgb(theme.foreground);
	const styles = new Map<number, string>();
	function style(metadata: number) {
		const known = styles.get(metadata);
		if (known) return known;
		// vscode-textmate tokenizeLine2: font bits 11–14, foreground 15–23, background 24–31.
		const font = metadata >>> 11 & 15;
		const fg = colors[metadata >>> 15 & 511] ?? theme.foreground;
		const bg = colors[metadata >>> 24] ?? theme.background;
		// The frame supplies the editor background, including wrapped padding.
		let ansi = bg.toLowerCase() === theme.background.toLowerCase() ? "" : rgb(bg, 48);
		if (font & 1) ansi += "\x1b[3m";
		if (font & 2) ansi += "\x1b[1m";
		if (font & 4) ansi += "\x1b[4m";
		if (font & 8) ansi += "\x1b[9m";
		ansi += rgb(fg);
		styles.set(metadata, ansi);
		return ansi;
	}

	function highlight(code: string, lang: string) {
		const grammar = grammars.get(aliases.get(lang) ?? lang);
		let state = tm.INITIAL;
		return code.split("\n").map(line => {
			if (!grammar || line.length > 20000) return foreground + line;
			// A grammar compiles its expressions on first use. A short limit
			// here can leave the first line completely unstyled.
			const result = grammar.tokenizeLine2(line, state, 500);
			if (result.stoppedEarly) return foreground + line;
			state = result.ruleStack;
			let value = "";
			const tokens = result.tokens;
			for (let i = 0; i < tokens.length; i += 2) {
				value += style(tokens[i + 1]) + line.slice(tokens[i], tokens[i + 2]) + "\x1b[0m";
			}
			return value;
		});
	}
	return { background, highlight, dispose: () => registry.dispose() };
}
