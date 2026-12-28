import { Component } from "obsidian";
import * as L from "leaflet";
import type QolPlugin from "../main";
import { paintSticker } from "../stickers/picker";
import type { Coordinates, MapLocation } from "./model";

export class MapCanvas extends Component {
	readonly map: L.Map;
	private markers: L.LayerGroup;
	private selected?: L.Marker;
	private tiles?: L.TileLayer;
	private secret = "";
	private status: HTMLElement;
	private observer: ResizeObserver;
	private disposed = false;

	constructor(private plugin: QolPlugin, private root: HTMLElement, height?: number) {
		super();
		this.status = root.createDiv({ cls: "qol-map-status", attr: { role: "status" } });
		const element = root.createDiv({ cls: "qol-map-canvas" });
		if (height) element.style.height = height + "px";
		this.map = L.map(element, { zoomControl: true, scrollWheelZoom: false, maxZoom: 19 }).setView([20, 0], 2);
		this.markers = L.layerGroup().addTo(this.map);
		this.observer = new ResizeObserver(() => { if (!this.disposed) this.map.invalidateSize({ pan: true, animate: false }); });
		this.observer.observe(element);
		this.refreshTiles();
	}

	refreshTiles(): void {
		const settings = this.plugin.settings.maps;
		const key = settings.secret ? this.plugin.app.secretStorage.getSecret(settings.secret)?.trim() || "" : "";
		if (key === this.secret && this.tiles) return;
		this.secret = key;
		this.tiles?.remove();
		this.tiles = undefined;
		this.status.setText(key ? "" : "Select a Carto API key in Quality of Life → Maps settings.");
		if (!key) return;
		this.tiles = L.tileLayer("https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=" + encodeURIComponent(key), {
			maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
		}).addTo(this.map);
		this.tiles.on("tileload", () => this.status.setText(""));
		this.tiles.on("tileerror", () => this.status.setText("Map tiles could not load. Check the Carto key and your connection."));
	}

	private icon(location: MapLocation, focused: boolean): L.DivIcon {
		const element = this.root.ownerDocument.createElement("span");
		element.className = "qol-map-pin" + (focused ? " is-focused" : "");
		const shape = this.root.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "svg");
		shape.setAttribute("viewBox", "0 0 30 38");
		shape.setAttribute("class", "qol-map-pin-shape");
		shape.setAttribute("aria-hidden", "true");
		const path = this.root.ownerDocument.createElementNS(shape.namespaceURI, "path");
		path.setAttribute("d", "M15 37C12 32 1 24 1 15a14 14 0 1 1 28 0C29 24 18 32 15 37Z");
		shape.appendChild(path);
		element.appendChild(shape);
		const sticker = element.createSpan({ cls: "qol-map-pin-sticker" });
		if (!paintSticker(sticker, location.sticker)) sticker.createSpan({ cls: "qol-map-pin-dot" });
		return L.divIcon({ html: element, className: "qol-map-marker", iconSize: [30, 38], iconAnchor: [15, 37] });
	}

	show(points: MapLocation[], current: MapLocation[], fit = false): void {
		this.refreshTiles();
		this.markers.clearLayers();
		const focus = new Set(current.map(p => p.path + ":" + p.coordinates.join(",")));
		const groups = new Map<string, MapLocation[]>();
		for (const point of points) {
			const key = point.coordinates.join(",");
			const group = groups.get(key) ?? [];
			if (!group.some(p => p.path === point.path && p.line === point.line)) group.push(point);
			groups.set(key, group);
		}
		for (const group of groups.values()) {
			const focused = group.find(p => focus.has(p.path + ":" + p.coordinates.join(",")));
			const point = focused ?? group[0];
			const marker = L.marker(point.coordinates, { icon: this.icon(point, !!focused), keyboard: true }).addTo(this.markers);
			const label = this.root.ownerDocument.createElement("span");
			label.textContent = group.map(p => p.label).join(" · ");
			marker.bindTooltip(label);
			if (group.length === 1) marker.on("click", () => { void this.open(point); });
			else {
				const list = this.root.ownerDocument.createElement("div");
				for (const item of group) list.createEl("button", { text: item.label, cls: "qol-map-overlap" }).addEventListener("click", () => { void this.open(item); });
				marker.bindPopup(list);
			}
		}
		if (fit) this.fit(points);
	}

	private async open(point: MapLocation): Promise<void> {
		if (point.path) await this.plugin.app.workspace.openLinkText(point.path, "", false, { eState: { line: point.line ?? 0 } });
	}

	fit(points: MapLocation[]): void {
		if (!points.length) return;
		this.map.fitBounds(points.map(p => p.coordinates), { padding: [25, 25], maxZoom: 12 });
	}

	select(point: MapLocation, onMove: (coordinates: Coordinates) => void): void {
		this.selected?.remove();
		this.selected = L.marker(point.coordinates, { icon: this.icon(point, true), draggable: true }).addTo(this.map);
		this.selected.on("dragend", () => { const p = this.selected!.getLatLng().wrap(); onMove([p.lat, p.lng]); });
		this.map.off("click");
		this.map.on("click", (event: L.LeafletMouseEvent) => {
			const point = event.latlng.wrap();
			this.selected!.setLatLng(point);
			onMove([point.lat, point.lng]);
		});
		this.map.setView(point.coordinates, 14);
	}

	clearSelection(): void { this.selected?.remove(); this.selected = undefined; this.map.off("click"); }
	focus(point: MapLocation): void {
		this.clearSelection();
		this.selected = L.marker(point.coordinates, { icon: this.icon(point, true) }).addTo(this.map);
		this.map.setView(point.coordinates, 14);
	}

	viewport(): { center: Coordinates; zoom: number } {
		const point = this.map.getCenter().wrap();
		return { center: [point.lat, point.lng], zoom: this.map.getZoom() };
	}
	onunload(): void { this.disposed = true; this.observer.disconnect(); this.map.remove(); this.secret = ""; }
}
