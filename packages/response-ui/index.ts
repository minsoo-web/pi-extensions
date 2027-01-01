import { AssistantMessageComponent, copyToClipboard, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Container, Markdown, TuiAltScreen, compositeTuiLine, visibleWidth, type Component, type TUI } from "@earendil-works/pi-tui";
import * as terminal from "@earendil-works/pi-tui";
import { copyLabel, copiedLabel } from "./leaf.ts";
import { loadOneMonokai, type Monokai } from "./monokai.ts";
import { appendQuote, layoutResponse, type ResponseLayout } from "./quote.ts";

const label = "[인용]";
const size = visibleWidth(label);
const copyWidth = visibleWidth(copyLabel);
const copiedWidth = visibleWidth(copiedLabel);

function quote(ctx: ExtensionContext, text: string) {
	ctx.ui.setEditorText(appendQuote(ctx.ui.getEditorText(), text));
}

// Pi 1.12 exposes neither a built-in assistant renderer hook nor mouse-leave events.
// Scope reply rendering to this session; mouse tracking is fullscreen-only.
function install(tui: TUI, ctx: ExtensionContext, copy: typeof copyToClipboard, monokai?: Monokai) {
	const screen = TuiAltScreen.prototype as unknown as { handleViewportInput(data: string): unknown };
	const input = screen.handleViewportInput;
	const interactive = tui.mode === "fullscreen" && typeof input === "function";

	let active = true;
	let feedback: { target: Component; row: number; source: string } | undefined;
	let reset: ReturnType<typeof setTimeout> | undefined;
	async function copyBlock(target: Component, row: number, source: string) {
		try {
			await copy(source);
		} catch {
			if (active) ctx.ui.notify("클립보드에 복사하지 못했습니다.", "error");
			return;
		}
		if (!active) return;
		feedback = { target, row, source };
		clearTimeout(reset);
		reset = setTimeout(() => {
			feedback = undefined;
			tui.requestRender();
		}, 1500);
		tui.requestRender();
	}
	let hover: { target: Component; row: number } | undefined;
	const originals = new WeakMap<Component, Markdown>();
	const wrappers = new WeakMap<Markdown, Component>();
	const seen = new WeakSet<Container>();
	const containers = new Set<WeakRef<Container>>();

	function wrap(markdown: Markdown): Component {
		let previousLines: readonly string[] | undefined;
		let view: ResponseLayout | undefined;
		const target: Component = {
			invalidate: () => markdown.invalidate(),
			render(width) {
				if (!active || width < 24) {
					view = undefined;
					return markdown.render(width);
				}
				// Keep line breaks stable while moving the pointer across the transcript.
				const bodyWidth = interactive ? width - size - 1 : width;
				const lines = markdown.render(bodyWidth);
				if (!view || lines !== previousLines) {
					view = layoutResponse(markdown, lines, bodyWidth, { terminal, theme: ctx.ui.theme, monokai, interactive });
					previousLines = lines;
				}
				if (hover?.target !== target && feedback?.target !== target) return view.lines;
				const result = [...view.lines];
				if (feedback?.target === target) {
					const { row, source } = feedback;
					const button = view.buttons.get(row);
					if (button?.source === source) {
						const x = button.x + copyWidth - copiedWidth;
						result[row] = compositeTuiLine(result[row], ctx.ui.theme.fg("success", copiedLabel), x, copiedWidth, bodyWidth);
					}
				}
				if (hover?.target === target && view.rows[hover.row]) {
					const row = hover.row;
					result[row] = compositeTuiLine(result[row], ctx.ui.theme.fg("accent", label), bodyWidth, size, width);
				}
				return result;
			},
			handleMouse(event) {
				if (!active || !interactive || !view?.rows[event.y]) return;
				const button = view.buttons.get(event.y);
				if (button && event.button === "left" && event.x >= button.x && event.x < button.x + copyWidth) {
					if (event.type === "click") void copyBlock(target, event.y, button.source);
					return { handled: true };
				}
				if (event.type === "move") {
					hover = { target, row: event.y };
					return { handled: true, render: false };
				}
				if (event.button !== "left" || hover?.target !== target || hover.row !== event.y ||
					event.x < event.width - size - 1 || event.x >= event.width - 1) return;
				if (event.type === "click") {
					quote(ctx, view.rows[event.y]);
					hover = undefined;
				}
				return { handled: true };
			},
		};
		originals.set(target, markdown);
		wrappers.set(markdown, target);
		return target;
	}

	const proto = AssistantMessageComponent.prototype;
	const render = proto.render;
	proto.render = function (width) {
		// Thinking is nested in a MouseRegion. Only direct Markdown children are replies.
		const content = this.children[0];
		if (content instanceof Container) {
			if (!seen.has(content)) {
				seen.add(content);
				containers.add(new WeakRef(content));
			}
			for (const [i, child] of content.children.entries()) {
				if (child instanceof Markdown) content.children[i] = wrappers.get(child) ?? wrap(child);
			}
		}
		return render.call(this, width);
	};

	if (interactive) screen.handleViewportInput = function (data) {
		const previous = hover;
		// Fullscreen consumes SGR mouse reports before extension input listeners run.
		const report = /^\x1b\[<(\d+);/.exec(data);
		const button = Number(report?.[1]);
		const wheel = button & 64;
		const move = (button & 32) && (button & 3) === 3;
		if (wheel || move || data === "\x1b[O") hover = undefined;
		const result = input.call(this, data);
		if (previous?.target !== hover?.target || previous?.row !== hover?.row) tui.requestRender();
		return result;
	};

	return () => {
		active = false;
		clearTimeout(reset);
		feedback = undefined;
		hover = undefined;
		proto.render = render;
		if (interactive) screen.handleViewportInput = input;
		for (const ref of containers) {
			const content = ref.deref();
			if (!content) continue;
			for (const [i, child] of content.children.entries()) {
				const original = originals.get(child);
				if (original) content.children[i] = original;
			}
		}
		containers.clear();
	};
}

export default function (pi: ExtensionAPI) {
	registerResponseUI(pi, copyToClipboard);
}

export function registerResponseUI(pi: ExtensionAPI, copy: typeof copyToClipboard) {
	let dispose: (() => void) | undefined;
	pi.on("session_start", async (_, ctx) => {
		if (ctx.mode !== "tui") return;
		let monokai: Monokai | undefined;
		try {
			monokai = await loadOneMonokai();
		} catch (error) {
			ctx.ui.notify(`One Monokai를 불러오지 못해 Pi 기본 색상을 사용합니다: ${error}`, "warning");
		}
		ctx.ui.setWidget("response-ui", tui => {
			const uninstall = install(tui, ctx, copy, monokai);
			dispose = () => {
				uninstall();
				monokai?.dispose();
			};
			return { render: () => [], invalidate() {} };
		});
	});
	pi.on("session_shutdown", () => dispose?.());
	pi.registerCommand("quote", {
		description: "마지막 응답 블록 인용",
		handler: async (_, ctx) => {
			if (ctx.mode !== "tui") return;
			for (const entry of ctx.sessionManager.getBranch().reverse()) {
				if (entry.type !== "message" || entry.message.role !== "assistant") continue;
				for (const part of [...entry.message.content].reverse()) {
					if (part.type === "text" && part.text.trim()) return quote(ctx, part.text);
				}
			}
			ctx.ui.notify("인용할 응답이 없습니다.", "info");
		},
	});
}
