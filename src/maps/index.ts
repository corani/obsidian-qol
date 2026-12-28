import { Component, TFile } from "obsidian";
import type { App } from "obsidian";
import { readNote } from "../crosspoint/model";
import { coordinates, geoLinks, locationLinks } from "./model";
import type { MapLocation } from "./model";

interface Entry { points: MapLocation[]; links: string[] }

export class LocationIndex extends Component {
	private entries = new Map<string, Entry>();
	private revisions = new Map<string, number>();
	private listeners = new Set<() => void>();
	private stopped = false;
	private notification?: ReturnType<typeof setTimeout>;
	ready: Promise<void> = Promise.resolve();
	constructor(private app: App) { super(); }

	onload(): void {
		this.registerEvent(this.app.metadataCache.on("changed", file => { void this.update(file); }));
		this.registerEvent(this.app.vault.on("delete", file => this.drop(file.path)));
		this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
			this.drop(oldPath);
			if (file instanceof TFile) void this.update(file);
		}));
		this.ready = this.scan();
	}

	private async scan(): Promise<void> {
		const files = this.app.vault.getMarkdownFiles();
		for (let i = 0; i < files.length && !this.stopped; i += 32) await Promise.all(files.slice(i, i + 32).map(file => this.update(file)));
	}

	private drop(path: string): void {
		this.revisions.set(path, (this.revisions.get(path) ?? 0) + 1);
		this.entries.delete(path);
		this.notify();
	}

	private async update(file: TFile): Promise<void> {
		if (file.extension !== "md" || this.stopped) return;
		const path = file.path;
		const revision = (this.revisions.get(path) ?? 0) + 1;
		this.revisions.set(path, revision);
		try {
			const content = await this.app.vault.cachedRead(file);
			const { properties } = readNote(content);
			const point = coordinates(properties.location);
			const points = point ? [{ label: file.basename, coordinates: point, path, sticker: properties.sticker }] : [];
			const inline = geoLinks(content).map(item => ({ ...item, path, sticker: properties.sticker }));
			if (this.stopped || this.revisions.get(path) !== revision) return;
			this.entries.set(path, { points: [...points, ...inline], links: locationLinks(properties.location) });
			this.notify();
		} catch {
			if (!this.stopped && this.revisions.get(path) === revision) { this.entries.delete(path); this.notify(); }
		}
	}

	forFile(path: string, visited = new Set<string>()): MapLocation[] {
		if (visited.has(path)) return [];
		visited.add(path);
		const entry = this.entries.get(path);
		if (!entry) return [];
		const result = [...entry.points];
		for (const link of entry.links) {
			const target = this.app.metadataCache.getFirstLinkpathDest(link, path);
			if (target) result.push(...this.forFile(target.path, visited));
		}
		return result;
	}

	all(): MapLocation[] { return [...this.entries.values()].flatMap(entry => entry.points); }
	subscribe(callback: () => void): () => void { this.listeners.add(callback); return () => this.listeners.delete(callback); }
	private notify(): void {
		if (this.notification) clearTimeout(this.notification);
		this.notification = setTimeout(() => { this.listeners.forEach(callback => callback()); }, 120);
	}
	onunload(): void { this.stopped = true; if (this.notification) clearTimeout(this.notification); this.listeners.clear(); this.entries.clear(); }
}
