import { MarkdownView, Modal, Notice } from "obsidian";
import type { Editor, TFile } from "obsidian";
import type QolPlugin from "../main";
import { MapCanvas } from "./canvas";
import { createPlace, saveNote } from "./actions";
import { geoLink, mapBlock } from "./model";
import type { Coordinates, MapConfig, MapLocation } from "./model";

export class MapSearchModal extends Modal {
	private canvas?: MapCanvas;
	private query!: HTMLInputElement;
	private title!: HTMLInputElement;
	private results!: HTMLElement;
	private status!: HTMLElement;
	private coordinatesEl!: HTMLElement;
	private replace!: HTMLInputElement;
	private actions!: HTMLElement;
	private selected?: MapLocation;
	private original = "";
	private from = 0;
	private to = 0;
	private editor?: Editor;
	private show: MapConfig["query"] = "$filename$";
	private closed = false;
	private saving = false;
	private generation = 0;
	private initialized = false;

	constructor(private plugin: QolPlugin, private file: TFile | null, private release: () => void) { super(plugin.app); }

	onOpen(): void {
		this.modalEl.addClass("qol-map-search");
		this.titleEl.setText("Find a place");
		const form = this.contentEl.createEl("form", { cls: "qol-map-search-form" });
		this.query = form.createEl("input", { type: "search", attr: { placeholder: "Place name, address, or latitude, longitude", "aria-label": "Search places" } });
		form.createEl("button", { text: "Search", attr: { type: "submit" } });
		form.addEventListener("submit", event => { event.preventDefault(); void this.search(); });
		this.status = this.contentEl.createDiv({ cls: "qol-map-search-status", attr: { role: "status", "aria-live": "polite" } });
		const columns = this.contentEl.createDiv({ cls: "qol-map-search-columns" });
		this.results = columns.createDiv({ cls: "qol-map-results", attr: { "aria-label": "Search results" } });
		const preview = columns.createDiv({ cls: "qol-map-preview" });
		this.canvas = new MapCanvas(this.plugin, preview, 360);
		this.canvas.load();
		this.coordinatesEl = this.contentEl.createDiv({ cls: "qol-map-coordinates" });
		this.contentEl.createEl("p", { text: "Drag the marker or click the map to adjust the location." });
		const name = this.contentEl.createEl("label", { text: "Place name", cls: "qol-map-field" });
		this.title = name.createEl("input", { type: "text" });
		const showLabel = this.contentEl.createEl("label", { text: "Inline map locations", cls: "qol-map-field" });
		const show = showLabel.createEl("select");
		show.createEl("option", { value: "$filename$", text: "Current note" });
		show.createEl("option", { value: "", text: "All locations" });
		show.addEventListener("change", () => { this.show = show.value as MapConfig["query"]; });
		const replaceLabel = this.contentEl.createEl("label", { cls: "qol-map-replace" });
		this.replace = replaceLabel.createEl("input", { type: "checkbox" });
		replaceLabel.createSpan({ text: "Update note location when inserting a map" });
		this.actions = this.contentEl.createDiv({ cls: "qol-map-actions" });
		for (const [label, action] of [["Set note location", "set"], ["Create place", "create"], ["Insert geo link", "link"], ["Copy coordinates", "copy"], ["Insert inline map", "map"]] as const) {
			const button = this.actions.createEl("button", { text: label });
			button.dataset.action = action;
			button.addEventListener("click", () => { void this.commit(action); });
		}
		const attribution = this.contentEl.createEl("small");
		attribution.createEl("a", { text: "Search: © OpenStreetMap contributors", href: "https://www.openstreetmap.org/copyright" });
		this.enableActions();
		void this.initialize(replaceLabel).catch(error => { if (!this.closed) this.status.setText(error.message); });
	}

	private async initialize(replaceLabel: HTMLElement): Promise<void> {
		if (this.file) {
			const view = this.app.workspace.getActiveViewOfType(MarkdownView);
			if (view?.file === this.file && view.getMode() === "source") {
				this.editor = view.editor;
				this.original = this.editor.getValue();
				this.from = this.editor.posToOffset(this.editor.getCursor("from"));
				this.to = this.editor.posToOffset(this.editor.getCursor("to"));
			} else { this.original = await this.app.vault.read(this.file); this.from = this.to = this.original.length; }
			const hasLocation = this.app.metadataCache.getFileCache(this.file)?.frontmatter?.location != null;
			if (hasLocation) {
				replaceLabel.querySelector("span")!.textContent = "Replace existing location when inserting a map";
				this.actions.querySelector('[data-action="set"]')!.textContent = "Replace note location";
			}
		} else this.replace.disabled = true;
		await this.plugin.maps.index.ready;
		if (this.closed) return;
		this.initialized = true;
		const locations = this.file ? this.plugin.maps.index.forFile(this.file.path) : [];
		if (locations.length) {
			this.list(locations, []);
			this.query.value = locations[0].label;
			this.status.setText("Current note locations. Search to find another place.");
		} else this.status.setText("Enter a place name or coordinates and press Search.");
		this.enableActions();
		this.query.focus();
	}

	private async search(): Promise<void> {
		if (!this.initialized || this.saving) return;
		const generation = ++this.generation;
		const query = this.query.value.trim();
		if (!query) return;
		const local = this.plugin.maps.index.all().filter(p => p.label.toLocaleLowerCase().includes(query.toLocaleLowerCase())).slice(0, 40);
		this.list([], []);
		this.status.setText("Searching…");
		try {
			const results = await this.plugin.maps.search.search(query);
			if (this.closed || generation !== this.generation || this.saving) return;
			this.list(local, results);
			this.status.setText((local.length + results.length) + " matches" + (results.length === 40 ? " (maximum 40 external results; refine your search for more)" : ""));
		} catch (error) { if (!this.closed && generation === this.generation) { this.list(local, []); this.status.setText(error instanceof Error ? error.message : "Search failed."); } }
	}

	private list(local: MapLocation[], external: MapLocation[]): void {
		this.results.empty();
		this.selected = undefined;
		this.canvas?.clearSelection();
		this.updateCoordinates();
		for (const [label, items] of [["Your notes", local], ["OpenStreetMap", external]] as const) {
			if (!items.length) continue;
			this.results.createEl("h4", { text: label });
			for (const item of items) {
				const button = this.results.createEl("button", { text: item.label, cls: "qol-map-result", attr: { "aria-pressed": "false" } });
				button.addEventListener("click", () => {
					if (this.saving) return;
					for (const el of Array.from(this.results.querySelectorAll("button"))) el.setAttribute("aria-pressed", String(el === button));
					this.selected = { ...item, coordinates: [...item.coordinates] };
					this.title.value = item.label.split(",")[0];
					this.canvas!.select(item, point => { if (this.selected) { this.selected.coordinates = point; this.updateCoordinates(); } });
					this.updateCoordinates();
					this.enableActions();
				});
			}
		}
		this.results.querySelector("button")?.click();
		this.enableActions();
	}

	private updateCoordinates(): void { this.coordinatesEl.setText(this.selected?.coordinates.map(v => v.toFixed(7)).join(", ") ?? ""); }
	private enableActions(): void {
		for (const button of Array.from(this.actions.querySelectorAll("button"))) {
			button.disabled = this.saving || !this.initialized || !this.selected || (!this.file && !["create", "copy"].includes(button.dataset.action!));
		}
	}

	private async commit(action: string): Promise<void> {
		if (!this.selected || this.saving || !this.initialized) return;
		this.saving = true;
		this.generation++;
		this.enableActions();
		try {
			const point: Coordinates = this.selected.coordinates.map(v => +v.toFixed(7)) as Coordinates;
			const label = this.title.value.trim() || this.selected.label;
			if (action === "copy") await navigator.clipboard.writeText(point.join(", "));
			else if (action === "create") {
				const file = await createPlace(this.plugin, label, point);
				await this.app.workspace.openLinkText(file.path, "", false);
			} else {
				if (!this.file) throw new Error("Open a note first.");
				if (this.editor && this.editor.getValue() !== this.original) throw new Error("The note changed. Reopen search before saving.");
				const viewport = this.canvas!.viewport();
				const text = action === "map" ? "\n\n" + mapBlock(viewport.center, viewport.zoom, this.show) + "\n\n"
					: action === "link" ? geoLink(label, point) : "";
				await saveNote(this.plugin, this.file, this.original, action === "set" || action === "map" && this.replace.checked ? point : undefined,
					text ? { text, from: this.from, to: this.to } : undefined);
			}
			new Notice(action === "copy" ? "Coordinates copied." : "Place saved.");
			this.close();
		} catch (error) { this.status.setText(error instanceof Error ? error.message : "Could not save this place."); }
		finally { this.saving = false; this.enableActions(); }
	}

	refreshTiles(): void { this.canvas?.refreshTiles(); }
	onClose(): void { this.closed = true; this.generation++; this.canvas?.unload(); this.contentEl.empty(); this.release(); }
}
