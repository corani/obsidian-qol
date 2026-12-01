import { App, Component, MarkdownRenderChild, MarkdownPostProcessorContext, MarkdownRenderer } from "obsidian";
import { parseBlockConfig, ParseError } from "./parser";
import { resolveDayFiles, resolveWeekFiles, resolveAnchorDate } from "./resolver";
import { resolveReviewTree, ReviewNode } from "./review";
import { extractSection } from "./extractor";
import type { OneLineSettings } from "../settings";

function formatDate(stem: string): string {
	const [year, month, day] = stem.split("-").map(Number);
	return new Date(year, month - 1, day).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export class OneLineBlock extends MarkdownRenderChild {
	private openGroups = new Map<string, boolean>();
	private revision = 0;
	private rendering: Component | undefined;

	constructor(
		private app: App,
		private settings: OneLineSettings,
		private source: string,
		el: HTMLElement,
		private ctx: MarkdownPostProcessorContext
	) {
		super(el);
	}

	async onload() {
		// Entries can contain note embeds or other Markdown that invokes processors again.
		if (this.containerEl.closest(".ol-block__entry-body")) return;
		const refresh = () => this.render();
		this.registerEvent(this.app.vault.on("modify", refresh));
		this.registerEvent(this.app.vault.on("create", refresh));
		this.registerEvent(this.app.vault.on("delete", refresh));
		this.registerEvent(this.app.vault.on("rename", refresh));
		await this.render();
	}

	onunload() {
		this.revision++;
	}

	private async render() {
		const el = this.containerEl;
		const revision = ++this.revision;
		if (this.rendering) this.removeChild(this.rendering);
		const rendering = this.addChild(new Component());
		this.rendering = rendering;
		for (const group of el.querySelectorAll<HTMLDetailsElement>("details.ol-block__group")) {
			this.openGroups.set(group.dataset.group!, group.open);
		}
		const root = el.ownerDocument.createElement("div");

		let config;
		try {
			config = parseBlockConfig(this.source);
		} catch (e) {
			el.empty();
			this.renderError(el, e instanceof ParseError ? e.message : String(e));
			return;
		}

		const anchor = resolveAnchorDate(this.app, this.ctx.sourcePath, config);
		if (anchor === null) {
			el.empty();
			this.renderError(el, "Cannot determine date for this note. Add a `date` property to the block or to the note's frontmatter.");
			return;
		}

		const review = config.period === "month" || config.period === "year";
		const title = config.title ?? (review
			? anchor.toLocaleDateString("en-GB", config.period === "month" ? { month: "long", year: "numeric" } : { year: "numeric" })
			: config.period === "week" ? this.settings.defaultWeekTitle : this.settings.defaultDayTitle);
		const section = config.section ?? this.settings.defaultSection;
		let entries: ReviewNode[];
		if (review) {
			entries = await resolveReviewTree(this.app, this.settings, this.ctx.sourcePath, config);
		} else {
			const resolve = config.period === "week" ? resolveWeekFiles : resolveDayFiles;
			entries = (await Promise.all(resolve(this.app, this.settings, this.ctx.sourcePath, config).map(async file => ({
				kind: "day" as const, key: file.path, title: formatDate(file.name.replace(/\.md$/, "")), file, children: [],
				lines: extractSection(await this.app.vault.cachedRead(file), section),
			})))).filter(entry => entry.lines.length > 0);
		}
		if (revision !== this.revision) return;

		const block = root.createDiv({ cls: "ol-block" });
		if (config.showTitle ?? this.settings.showTitle) {
			block.createDiv({ cls: "ol-block__header" }).createSpan({ cls: "ol-block__title", text: title });
		}
		if (review && entries.length) {
			const controls = block.createDiv({ cls: "ol-block__controls" });
			for (const [text, open] of [["Expand all", true], ["Collapse all", false]] as const) {
				const button = controls.createEl("button", { text, attr: { type: "button" } });
				button.onclick = () => {
					for (const group of block.querySelectorAll<HTMLDetailsElement>("details.ol-block__group")) group.open = open;
				};
			}
		}
		const content = block.createDiv({ cls: "ol-block__content" });
		for (const entry of entries) await this.renderNode(entry, content, revision, rendering);
		if (!entries.length) content.createDiv({ cls: "ol-block__empty", text: "No entries found." });
		if (revision === this.revision) el.replaceChildren(...root.childNodes);
	}

	private async renderNode(node: ReviewNode, parent: HTMLElement, revision: number, rendering: Component): Promise<void> {
		if (revision !== this.revision) return;
		let heading: HTMLElement;
		let body: HTMLElement;
		let children: HTMLElement | undefined;
		if (node.kind === "day") {
			const entry = parent.createDiv({ cls: "ol-block__entry" });
			heading = entry;
			body = entry;
		} else {
			const details = parent.createEl("details", { cls: "ol-block__group" });
			details.dataset.group = node.key;
			details.open = this.openGroups.get(node.key) ?? false;
			const summary = details.createEl("summary");
			heading = summary.createSpan({ cls: "ol-block__group-title" });
			body = summary;
			children = details.createDiv({ cls: "ol-block__group-body" });
		}
		if (node.file) {
			const link = heading.createEl("a", { cls: "ol-block__entry-date internal-link", text: node.title });
			link.setAttribute("href", node.file.path);
			link.setAttribute("data-href", node.file.path);
			link.setAttribute("target", "_blank");
			link.setAttribute("rel", "noopener");
		} else {
			heading.createSpan({ text: node.title });
		}
		if (node.kind !== "day") {
			const unit = node.kind === "month" ? "week" : "day";
			heading.createSpan({ cls: "ol-block__group-count", text: " (" + node.children.length + " " + unit + (node.children.length === 1 ? "" : "s") + ")" });
		}
		if (node.lines.length && node.file) {
			await MarkdownRenderer.render(this.app, node.lines.join("\n"), body.createDiv({ cls: "ol-block__entry-body" }), node.file.path, rendering);
		} else {
			body.createSpan({ cls: "ol-block__summary-missing", text: "No summary yet." });
		}
		if (children) {
			for (const child of node.children) await this.renderNode(child, children, revision, rendering);
			if (!node.children.length) children.createDiv({ cls: "ol-block__empty", text: node.kind === "month" ? "No weekly entries found." : "No daily entries found." });
		}
	}

	private renderError(el: HTMLElement, message: string) {
		const block = el.createDiv({ cls: "ol-block ol-block--error" });
		block.createDiv({ cls: "ol-block__header" })
			.createSpan({ cls: "ol-block__title", text: "One Line" });
		block.createDiv({ cls: "ol-block__content" })
			.createDiv({ cls: "ol-block__error", text: message });
	}
}
