import { Component, MarkdownRenderChild, MarkdownRenderer, Notice, setIcon } from "obsidian";
import type { App, MarkdownPostProcessorContext } from "obsidian";
import type { Quote, QuoteIndex } from "./index";
import { parseQuoteConfig, quoteSource, selectQuotes, updateQuoteBlock } from "./model";

export class QuoteBlock extends MarkdownRenderChild {
	private closed = false;
	private revision = 0;
	private rendering?: Component;
	private saving = false;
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
			}
			if (!selected.length) root.createDiv({ cls: "qol-quote-empty", text: config.quote
				? "Pinned quote not found. The note must have type: quote and a [!quote] callout."
				: "No matching quote notes with a [!quote] callout." });
			if (revision !== this.revision) return;
			if (config.count === 1 && (selected.length || config.quote)) {
				const button = (root.querySelector<HTMLElement>(".callout") ?? root).createEl("button", {
					cls: "qol-quote-pin clickable-icon", attr: { type: "button", "aria-label": config.quote ? "Unpin quote" : "Pin quote", "aria-pressed": String(!!config.quote), title: config.quote ? "Unpin quote" : "Pin quote" },
				});
				setIcon(button, config.quote ? "pin-off" : "pin");
				button.addEventListener("click", event => { event.preventDefault(); event.stopPropagation(); void this.pin(config.quote ? undefined : selected[0], button); });
			}
		} catch (error) { root.empty(); root.createDiv({ cls: "qol-quote-empty", text: error instanceof Error ? error.message : "Could not show quote." }); }
		if (revision === this.revision && !this.closed) this.containerEl.replaceChildren(root);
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
