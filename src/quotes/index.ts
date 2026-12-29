import { Component, getAllTags, TFile } from "obsidian";
import type { App } from "obsidian";
import { extractQuoteCallout, quoteAuthors } from "./model";
import type { QuoteCandidate } from "./model";

export interface Quote extends QuoteCandidate { file: TFile }

export class QuoteIndex extends Component {
	private entries = new Map<string, Quote>();
	private revisions = new Map<string, number>();
	private listeners = new Set<() => void>();
	private stopped = false;
	private timer?: ReturnType<typeof setTimeout>;
	ready: Promise<void> = Promise.resolve();
	constructor(private app: App) { super(); }
	onload(): void {
		this.registerEvent(this.app.metadataCache.on("changed", file => { void this.update(file); }));
		this.registerEvent(this.app.metadataCache.on("resolved", () => { this.ready = this.scan(); }));
		this.registerEvent(this.app.vault.on("delete", file => this.drop(file.path)));
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => { this.drop(oldPath); if (file instanceof TFile) void this.update(file); }));
		this.ready = this.scan();
	}
	private async scan(): Promise<void> {
		const files = this.app.vault.getMarkdownFiles().filter(file => this.app.metadataCache.getFileCache(file)?.frontmatter?.type === "quote");
		for (let i = 0; i < files.length && !this.stopped; i += 32) await Promise.all(files.slice(i, i + 32).map(file => this.update(file)));
	}
	private drop(path: string): void {
		this.revisions.set(path, (this.revisions.get(path) ?? 0) + 1);
		if (this.entries.delete(path)) this.notify();
	}
	private async update(file: TFile): Promise<void> {
		if (this.stopped) return;
		const cache = this.app.metadataCache.getFileCache(file);
		if (file.extension !== "md" || cache?.frontmatter?.type !== "quote") { this.drop(file.path); return; }
		const path = file.path;
		const revision = (this.revisions.get(path) ?? 0) + 1;
		this.revisions.set(path, revision);
		try {
			const markdown = extractQuoteCallout(await this.app.vault.cachedRead(file));
			if (this.stopped || this.revisions.get(path) !== revision) return;
			const tags = getAllTags(cache) ?? [];
			const authors = quoteAuthors(cache?.frontmatter?.author);
			const previous = this.entries.get(path);
			if (!markdown) { this.drop(path); return; }
			if (previous?.markdown === markdown && JSON.stringify(previous.tags) === JSON.stringify(tags) && JSON.stringify(previous.authors) === JSON.stringify(authors)) return;
			this.entries.set(path, { path, file, markdown, tags, authors });
			this.notify();
		} catch { if (!this.stopped && this.revisions.get(path) === revision) this.drop(path); }
	}
	all(): Quote[] { return [...this.entries.values()]; }
	resolve(name: string, source: string): Quote | undefined {
		const link = name.replace(/^\[\[|\]\]$/g, "").split("|")[0];
		const file = this.app.metadataCache.getFirstLinkpathDest(link, source);
		return file ? this.entries.get(file.path) : undefined;
	}
	subscribe(callback: () => void): () => void { this.listeners.add(callback); return () => this.listeners.delete(callback); }
	private notify(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = setTimeout(() => this.listeners.forEach(callback => callback()), 100);
	}
	onunload(): void { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.entries.clear(); this.listeners.clear(); }
}
