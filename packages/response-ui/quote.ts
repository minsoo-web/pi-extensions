import { stripVTControlCharacters } from "node:util";
import type { Markdown } from "@earendil-works/pi-tui";
import { frameCode, type Display } from "./leaf.ts";

export function appendQuote(draft: string, text: string) {
	const separator = !draft || draft.endsWith("\n\n") ? "" : draft.endsWith("\n") ? "\n" : "\n\n";
	const block = text.trim().split(/\r?\n/).map(line => `> ${line}`).join("\n");
	return `${draft}${separator}${block}\n\n`;
}

// Pi 1.12 lays out one Markdown component per message, not per paragraph.
// Snapshot its block heights immediately after render: the caches are weak refs.
type Token = { type: string; raw: string; text?: string; lang?: string; tokens?: Token[] };
type Block = { lines: string[]; nextTokenType?: string; highlightedCode: Map<string, string[]> };
function codeSource(token: Token, original: string[] | undefined, start: number) {
	const source = token.text ?? "";
	if (!original) return { source, quote: token.raw };
	const raw = token.raw.split("\n").map((line, i) => {
		const candidate = original[start + i];
		return candidate?.replaceAll("\t", "   ") === line ? candidate : line;
	});
	const indent = " ".repeat(token.raw.indexOf("`"));
	const restored = source.split("\n").map((line, i) => {
		const candidate = raw[i + 1];
		if (candidate?.replaceAll("\t", "   ") === line) return candidate;
		if (candidate?.replaceAll("\t", "   ") === indent + line) return candidate.slice(indent.length);
		return line;
	});
	return { source: restored.join("\n"), quote: raw.join("\n") };
}

export type ResponseLayout = {
	lines: readonly string[];
	rows: string[];
	buttons: Map<number, { x: number; source: string }>;
};

export function layoutResponse(markdown: Markdown, lines: readonly string[], width: number, display: Display): ResponseLayout {
	const md = markdown as unknown as {
		cachedTokens?: WeakRef<{ tokens: Token[] }>;
		blocks?: WeakRef<Map<string, Block>>;
		paddingX: number;
		text: string;
		renderBlock(block: object, token: Token, next: string | undefined, width: number, inner: number): void;
		renderInlineTokens(tokens: Token[]): string;
	};
	const tokens = md.cachedTokens?.deref()?.tokens;
	const blocks = md.blocks?.deref();
	const rows: string[] = [];
	const output: string[] = [];
	const buttons: ResponseLayout["buttons"] = new Map();
	const fallback: ResponseLayout = { lines, rows: [], buttons: new Map() };
	if (!tokens || !blocks) return fallback;
	const inner = width - 2 * md.paddingX;
	let originalHeight = 0;
	// Pi expands tabs before lexing. Recover them only when the original lines
	// match this token, so Markdown transforms cannot select unrelated text.
	const original = md.text.includes("\t") ? md.text.split(/\r?\n/) : undefined;
	let sourceLine = 0;

	for (const [i, token] of tokens.entries()) {
		const start = sourceLine;
		if (original) sourceLine += token.raw.split("\n").length - 1;
		const next = tokens[i + 1]?.type;
		let block = blocks.get(token.raw);
		// Reference links disable block caching. Repeated raw blocks can also
		// have different trailing spacing depending on the following token.
		if (!block || block.nextTokenType !== next) {
			const fresh = { lines: [], nextTokenType: next, highlightedCode: new Map() };
			md.renderBlock(fresh, token, next, width, width - 2 * md.paddingX);
			block = fresh;
		}
		const text = token.type === "paragraph" && token.tokens
			? stripVTControlCharacters(md.renderInlineTokens(token.tokens))
			: token.raw;
		originalHeight += block.lines.length;
		const highlighted = token.type === "code" && /^ {0,3}`{3,}/.test(token.raw)
			? block.highlightedCode?.get(`${token.lang ?? ""}\0${token.text}`) : undefined;
		if (highlighted && inner >= 19) {
			const frame = frameCode(highlighted, token.text ?? "", token.lang ?? "", inner, display);
			const { source, quote } = codeSource(token, original, start);
			if (display.interactive) buttons.set(output.length, { x: md.paddingX + frame.buttonX, source });
			const left = " ".repeat(md.paddingX);
			const right = " ".repeat(width - md.paddingX - frame.width);
			for (const line of frame.lines) {
				output.push(left + line + right);
				rows.push(quote);
			}
			if (next && next !== "space") {
				output.push(" ".repeat(width));
				rows.push("");
			}
			continue;
		}
		for (const line of block.lines) {
			output.push(line);
			rows.push(stripVTControlCharacters(line).trim() ? text : "");
		}
	}
	return originalHeight === lines.length ? { lines: output, rows, buttons } : fallback;
}
