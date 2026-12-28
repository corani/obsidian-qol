import { Component, ItemView, MarkdownRenderChild, Notice, TFile } from "obsidian";
import type { WorkspaceLeaf } from "obsidian";
import type QolPlugin from "../main";
import { MapCanvas } from "./canvas";
import { LocationIndex } from "./index";
import { MapSearchModal } from "./modal";
import { coordinates, parseMapConfig } from "./model";
import type { MapConfig, MapLocation } from "./model";
import { PlaceSearch } from "./search";
import { geoLinkExtension } from "./editor";

const MAP_TYPE = "qol-map";

class MapPanel extends Component {
	readonly canvas: MapCanvas;
	private query: MapConfig["query"];
	private fitted = false;
	private path: string;
	private caption: HTMLElement;
	constructor(private manager: MapsManager, root: HTMLElement, private config: MapConfig, private source?: string) {
		super();
		this.path = source ?? manager.file?.path ?? "";
		this.query = config.query;
		root.addClass("qol-map");
		const toolbar = root.createDiv({ cls: "qol-map-toolbar" });
		const select = toolbar.createEl("select", { attr: { "aria-label": "Show locations" } });
		select.createEl("option", { value: "$filename$", text: "Current note" });
		select.createEl("option", { value: "", text: "All locations" });
		select.value = this.query;
		select.addEventListener("change", () => { this.query = select.value as MapConfig["query"]; this.fitted = true; this.refresh(); });
		toolbar.createEl("button", { text: "Fit" }).addEventListener("click", () => this.refresh(true));
		toolbar.createEl("button", { text: "Search" }).addEventListener("click", () => manager.openSearch(this.path));
		this.caption = root.createDiv({ cls: "qol-map-caption", attr: { role: "status" } });
		this.canvas = this.addChild(new MapCanvas(manager.plugin, root, source === undefined ? undefined : config.height));
		if (config.center) this.canvas.map.setView(config.center, config.zoom ?? 12);
		else if (config.zoom !== undefined) this.canvas.map.setZoom(config.zoom);
	}
	onload(): void {
		this.register(this.manager.track(this));
		this.register(this.manager.index.subscribe(() => this.refresh()));
		this.register(this.manager.subscribe(() => {
			const path = this.source ?? this.manager.file?.path ?? "";
			const changed = path !== this.path;
			this.path = path;
			if (changed) { this.fitted = false; this.canvas.clearSelection(); }
			this.refresh(changed && this.query !== "");
		}));
		this.refresh();
	}
	refresh(fit = false): void {
		const current = this.manager.index.forFile(this.path);
		const points = this.query === "" ? this.manager.index.all() : current;
		this.canvas.show(points, current);
		if (fit || !this.fitted && !this.config.center && points.length) {
			this.canvas.fit(points);
			if (!fit && this.config.zoom !== undefined) this.canvas.map.setZoom(this.config.zoom);
			this.fitted = points.length > 0;
		}
		this.caption.setText(points.length ? points.length + " locations" : "No locations in " + (this.query === "" ? "the vault" : "this note"));
	}
}

class MapBlock extends MarkdownRenderChild {
	constructor(private manager: MapsManager, element: HTMLElement, private source: string, private path: string) { super(element); }
	onload(): void {
		try { this.addChild(new MapPanel(this.manager, this.containerEl, parseMapConfig(this.source), this.path)); }
		catch (error) { this.containerEl.createDiv({ cls: "qol-map-status", text: error instanceof Error ? error.message : "Could not open map." }); }
	}
}

class MapView extends ItemView {
	private panel?: MapPanel;
	constructor(leaf: WorkspaceLeaf, private manager: MapsManager) { super(leaf); }
	getViewType(): string { return MAP_TYPE; }
	getDisplayText(): string { return "Map"; }
	getIcon(): string { return "map"; }
	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass("qol-map-sidebar");
		this.panel = this.addChild(new MapPanel(this.manager, this.contentEl, { query: "$filename$", height: 320 }));
	}
	focus(point: MapLocation): void {
		this.panel?.canvas.focus(point);
	}
	async onClose(): Promise<void> { if (this.panel) this.removeChild(this.panel); this.panel = undefined; }
}

export class MapsManager extends Component {
	readonly index: LocationIndex;
	readonly search = new PlaceSearch();
	file: TFile | null = null;
	private modal?: MapSearchModal;
	private panels = new Set<MapPanel>();
	private listeners = new Set<() => void>();
	constructor(readonly plugin: QolPlugin) { super(); this.index = this.addChild(new LocationIndex(plugin.app)); }
	onload(): void {
		const { app } = this.plugin;
		this.file = app.workspace.getActiveFile();
		this.plugin.registerView(MAP_TYPE, leaf => new MapView(leaf, this));
		this.plugin.registerEditorExtension(geoLinkExtension);
		this.plugin.registerMarkdownCodeBlockProcessor(MAP_TYPE, (source, element, context) => context.addChild(new MapBlock(this, element, source, context.sourcePath)));
		this.plugin.addCommand({ id: "maps-open", name: "Maps: Open map", callback: () => this.openMap() });
		this.plugin.addCommand({ id: "maps-search", name: "Maps: Search places", callback: () => this.openSearch() });
		this.registerEvent(app.workspace.on("file-open", file => { if (file?.extension === "md") { this.file = file; this.refresh(); } }));
		const attach = (doc: Document) => this.registerDomEvent(doc, "click", event => {
			const target = event.target as HTMLElement | null;
			const anchor = target?.closest?.('a[href^="geo:"], [data-href^="geo:"]');
			const point = coordinates(anchor?.getAttribute("href") ?? anchor?.getAttribute("data-href"));
			if (!point) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			void this.openMap({ label: anchor?.textContent || point.join(", "), coordinates: point });
		}, { capture: true });
		attach(document);
		this.registerEvent(app.workspace.on("window-open", (_window, win) => attach(win.document)));
	}
	subscribe(callback: () => void): () => void { this.listeners.add(callback); return () => this.listeners.delete(callback); }
	track(panel: MapPanel): () => void { this.panels.add(panel); return () => this.panels.delete(panel); }
	refresh(): void { this.listeners.forEach(callback => callback()); this.modal?.refreshTiles(); }
	openSearch(path = this.plugin.app.workspace.getActiveFile()?.path ?? this.file?.path): void {
		if (this.modal) return;
		this.modal = new MapSearchModal(this.plugin, path ? this.plugin.app.vault.getFileByPath(path) : null, () => { this.modal = undefined; });
		this.modal.open();
	}
	async openMap(point?: MapLocation): Promise<void> {
		try {
			const { workspace } = this.plugin.app;
			let leaf = workspace.getLeavesOfType(MAP_TYPE)[0];
			if (!leaf) {
				const right = workspace.getRightLeaf(false);
				if (!right) throw new Error("No sidebar is available.");
				leaf = right;
				await leaf.setViewState({ type: MAP_TYPE, active: true });
			}
			await workspace.revealLeaf(leaf);
			if (point && leaf.view instanceof MapView) leaf.view.focus(point);
		} catch { new Notice("Could not open the map sidebar."); }
	}
	onunload(): void {
		this.modal?.close();
		for (const panel of this.panels) panel.unload();
		this.search.dispose();
		this.plugin.app.workspace.getLeavesOfType(MAP_TYPE).forEach(leaf => leaf.detach());
		this.listeners.clear();
	}
}
