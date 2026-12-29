import { Component, MarkdownRenderChild, MarkdownRenderer, Notice, setIcon } from "obsidian";
import type { App, MarkdownPostProcessorContext } from "obsidian";
import type { Quote, QuoteIndex } from "./index";
import { parseQuoteConfig, quoteSource, selectQuotes, updateQuoteBlock } from "./model";

export class QuoteBlock extends MarkdownRenderChild {
	private closed = false;
	private revision = 0;
	private rendering?: Component;
	private saving = false;
	private expanded = new Set<string>();
	constructor(private app: App, private index: QuoteIndex, private source: string, element: HTMLElement, private ctx: MarkdownPostProcessorContext) { super(element); }
	async onload(): Promise<void> {
		this.register(this.index.subscribe(() => { void this.render(); }));
		await this.index.ready;
		await this.render();
	}
	onunload(): void { this.closed = true; this.revision++; }
	private async render(): Promise<void> {
		if (this.closed || this.saving) return;
		const revision = ++this.revision;
		if (this.rendering) this.removeChild(this.rendering);
		const component = this.rendering = this.addChild(new Component());
		const root = this.containerEl.ownerDocument.createElement("div");
		root.className = "qol-quote";
		const measureQuotes: (() => void)[] = [];
		try {
			const config = parseQuoteConfig(this.source);
			const pinned = config.quote ? this.index.resolve(config.quote, this.ctx.sourcePath) : undefined;
			const selected = config.quote ? pinned ? [pinned] : []
				: selectQuotes(this.index.all(), this.ctx.sourcePath.split("/").pop() ?? "", config);
			for (const quote of selected) {
				const item = root.createDiv({ cls: "qol-quote-item" });
				await MarkdownRenderer.render(this.app, quote.markdown, item, quote.path, component);
				if (revision !== this.revision || this.closed) return;
				const title = item.querySelector<HTMLElement>(".callout-title-inner");
				if (title) {
					const contents = Array.from(title.childNodes);
					const link = title.createEl("a", {
						cls: "qol-quote-source internal-link",
						attr: { href: quote.path, "data-href": quote.path },
					});
					link.append(...contents);
				}
				const measure = this.makeCollapsible(item, quote.path, component);
				if (measure) measureQuotes.push(measure);
			}
			if (!selected.length) root.createDiv({ cls: "qol-quote-empty", text: config.quote
				? "Pinned quote not found. The note must have type: quote and a [!quote] callout."
				: "No matching quote notes with a [!quote] callout." });
			if (revision !== this.revision) return;
			if (config.count === 1 && (selected.length || config.quote)) {
				const button = (root.querySelector<HTMLElement>(".callout-title") ?? root).createEl("button", {
					cls: "qol-quote-pin clickable-icon", attr: { type: "button", "aria-label": config.quote ? "Unpin quote" : "Pin quote", "aria-pressed": String(!!config.quote), title: config.quote ? "Unpin quote" : "Pin quote" },
				});
				setIcon(button, config.quote ? "pin-off" : "pin");
				button.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); void this.pin(config.quote ? undefined : selected[0], button); });
			}
		} catch (error) { root.empty(); root.createDiv({ cls: "qol-quote-empty", text: error instanceof Error ? error.message : "Could not show quote." }); }
		if (revision === this.revision && !this.closed) {
			this.containerEl.replaceChildren(root);
			measureQuotes.forEach(measure => measure());
		}
	}
	private makeCollapsible(item: HTMLElement, path: string, component: Component): (() => void) | undefined {
		const callout = item.querySelector<HTMLElement>(".callout");
		const content = callout?.querySelector<HTMLElement>(".callout-content");
		if (!callout || !content) return;
		callout.classList.toggle("qol-quote-collapsed", !this.expanded.has(path));
		let expandable = false;
		const update = () => {
			const style = content.ownerDocument.defaultView!.getComputedStyle(content);
			const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
			expandable = content.scrollHeight > lineHeight * 5 + 1;
			callout.classList.toggle("qol-quote-expandable", expandable);
			callout.tabIndex = expandable ? 0 : -1;
			if (expandable) {
				const expanded = this.expanded.has(path);
				callout.setAttribute("role", "group");
				callout.setAttribute("aria-expanded", String(expanded));
				callout.setAttribute("aria-label", expanded ? "Quote, expanded. Press Enter to collapse." : "Quote, collapsed. Press Enter to expand.");
				callout.title = expanded ? "Click to collapse quote" : "Click to expand quote";
			} else {
				callout.removeAttribute("role");
				callout.removeAttribute("aria-expanded");
				callout.removeAttribute("aria-label");
				callout.removeAttribute("title");
			}
		};
		const toggle = () => {
			if (!expandable) return;
			if (this.expanded.has(path)) this.expanded.delete(path); else this.expanded.add(path);
			callout.classList.toggle("qol-quote-collapsed", !this.expanded.has(path));
			update();
		};
		callout.addEventListener("click", event => {
			const target = event.target as HTMLElement;
			if (target.closest("a, button, input, select, textarea, [role=button]") || callout.ownerDocument.getSelection()?.isCollapsed === false) return;
			toggle();
		});
		callout.addEventListener("keydown", event => {
			if (event.target === callout && (event.key === "Enter" || event.key === " ") && expandable) { event.preventDefault(); toggle(); }
		});
		const observer = new ResizeObserver(update);
		observer.observe(content);
		component.register(() => observer.disconnect());
		return update;
	}
	private async pin(quote: Quote | undefined, button: HTMLButtonElement): Promise<void> {
		if (this.saving || this.closed) return;
		this.saving = true;
		button.disabled = true;
		try {
			const file = this.app.vault.getFileByPath(this.ctx.sourcePath);
			const section = this.ctx.getSectionInfo(this.containerEl);
			if (!file || !section) throw new Error("Could not locate this quote block. Reopen the note before pinning.");
			if (quote && this.app.vault.getFileByPath(quote.path) !== quote.file) throw new Error("The quote note moved. Try pinning again.");
			await this.app.vault.process(file, content => updateQuoteBlock(content, this.source, section, quote?.path));
			this.source = quoteSource(this.source, quote?.path);
		} catch (error) { new Notice(error instanceof Error ? error.message : "Could not pin quote."); }
		finally { this.saving = false; button.disabled = false; if (!this.closed) await this.render(); }
	}
}
