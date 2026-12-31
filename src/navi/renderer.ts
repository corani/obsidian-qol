import { MarkdownRenderChild, setIcon } from "obsidian";
import type { App, MarkdownPostProcessorContext } from "obsidian";
import { parseNaviConfig, resolveNavi } from "./model";
import type { NaviLink } from "./model";

export class NaviBlock extends MarkdownRenderChild {
	private expanded = new Set<string>();
	private signature = "";
	private timer?: ReturnType<typeof setTimeout>;
	constructor(private app: App, private source: string, el: HTMLElement, private ctx: MarkdownPostProcessorContext) { super(el); }
	onload(): void {
		this.render();
		const refresh = () => {
			if (this.timer) clearTimeout(this.timer);
			this.timer = setTimeout(() => this.render(), 100);
		};
		this.registerEvent(this.app.metadataCache.on("changed", refresh));
		this.registerEvent(this.app.metadataCache.on("resolved", refresh));
		this.registerEvent(this.app.vault.on("rename", refresh));
		this.registerEvent(this.app.vault.on("delete", refresh));
		this.register(() => { if (this.timer) clearTimeout(this.timer); });
	}
	private render(): void {
		try {
			const { weather, ...data } = resolveNavi(this.app, this.ctx.sourcePath, parseNaviConfig(this.source));
			const signature = JSON.stringify({ weather, ...data });
			if (signature === this.signature) return;
			this.signature = signature;
			this.containerEl.empty();
			if (!weather && !Object.values(data).some(links => links.length)) return;
			const nav = this.containerEl.createEl("nav", { cls: "qol-navi", attr: { "aria-label": "Note navigation" } });
			if (weather) nav.createDiv({ cls: "qol-navi-weather", attr: {
				"data-weather": weather, role: "img", "aria-label": weather === "neutral" ? "Weather unspecified" : "Weather: " + weather.replace(/-/g, " "),
			} });
			if (data.previous.length || data.up.length || data.next.length) {
				const row = nav.createDiv({ cls: "qol-navi-main" });
				for (const key of ["previous", "up", "next"] as const) {
					if (!data[key].length) continue;
					const group = row.createDiv({ cls: `qol-navi-${key}`, attr: { role: "group", "aria-label": key } });
					for (const link of data[key]) this.link(group, link);
				}
			}
			for (const [key, label] of [["related", "Related"], ["children", "Children"]] as const) {
				if (!data[key].length) continue;
				const section = nav.createDiv({ cls: `qol-navi-section qol-navi-${key}` });
				const summary = section.createEl("button", { cls: "qol-navi-label", attr: { type: "button", "aria-expanded": String(this.expanded.has(key)) } });
				setIcon(summary.createSpan({ cls: "qol-navi-chevron", attr: { "aria-hidden": "true" } }), "chevron-right");
				summary.createSpan({ text: `${label} (${data[key].length})` });
				const list = this.list(section, data[key]);
				list.hidden = !this.expanded.has(key);
				summary.addEventListener("click", () => {
					if (this.expanded.has(key)) this.expanded.delete(key); else this.expanded.add(key);
					list.hidden = !this.expanded.has(key);
					summary.setAttribute("aria-expanded", String(this.expanded.has(key)));
				});
				summary.addEventListener("keydown", event => {
					if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.stopPropagation(); summary.click(); }
				});
			}
		} catch (error) {
			this.signature = "";
			this.containerEl.empty();
			this.containerEl.createDiv({ cls: "qol-navi-error", text: error instanceof Error ? error.message : "Could not show navigation." });
		}
	}
	private list(parent: HTMLElement, links: NaviLink[]): HTMLUListElement {
		const list = parent.createEl("ul", { cls: "qol-navi-list" });
		for (const link of links) this.link(list.createEl("li"), link);
		return list;
	}
	private link(parent: HTMLElement, link: NaviLink): void {
		const a = parent.createEl("a", { cls: `internal-link${link.missing ? " is-unresolved" : ""}`, attr: { href: link.href, "data-href": link.href } });
		a.createSpan({ text: link.title });
		const open = (event: MouseEvent) => {
			if (event.button !== 0 && event.button !== 1) return;
			event.preventDefault();
			event.stopPropagation();
			void this.app.workspace.openLinkText(link.href, this.ctx.sourcePath, event.button === 1 || event.ctrlKey || event.metaKey);
		};
		a.addEventListener("click", open);
		a.addEventListener("auxclick", open);
	}
}
