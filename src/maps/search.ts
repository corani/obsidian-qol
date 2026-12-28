import { requestUrl } from "obsidian";
import { coordinates } from "./model";
import type { MapLocation } from "./model";

export class PlaceSearch {
	private cache = new Map<string, MapLocation[]>();
	private queue: Promise<unknown> = Promise.resolve();
	private lastRequest = 0;
	private stopped = false;

	search(query: string): Promise<MapLocation[]> {
		const text = query.trim();
		if (!text) return Promise.resolve([]);
		const point = coordinates(text);
		if (point) return Promise.resolve([{ label: point.join(", "), coordinates: point }]);
		const key = text.toLocaleLowerCase();
		const run = async (): Promise<MapLocation[]> => {
			if (this.stopped) return [];
			const cached = this.cache.get(key);
			if (cached) return cached;
			const delay = Math.max(0, 1100 - (Date.now() - this.lastRequest));
			if (delay) await new Promise(resolve => setTimeout(resolve, delay));
			if (this.stopped) return [];
			this.lastRequest = Date.now();
			let response;
			try {
				response = await requestUrl({
					url: "https://nominatim.openstreetmap.org/search?" + new URLSearchParams({ q: text, format: "jsonv2", limit: "40", addressdetails: "1" }),
					headers: { "User-Agent": "Obsidian-QOL/1.0 (https://github.com/corani/obsidian-qol)", "Accept": "application/json" },
					throw: false,
				});
			} catch { throw new Error("Place search could not connect. Check your connection and try again."); }
			if (response.status !== 200) throw new Error(response.status === 429 ? "Place search is busy. Please try again later." : "Place search failed (HTTP " + response.status + ").");
			if (!Array.isArray(response.json)) throw new Error("Place search returned an invalid response.");
			const results: MapLocation[] = [];
			for (const item of response.json) {
				if (!item || typeof item !== "object") continue;
				const point = coordinates([item.lat, item.lon]);
				if (point && typeof item.display_name === "string") results.push({ label: item.display_name, coordinates: point });
			}
			if (this.cache.size >= 100) this.cache.delete(this.cache.keys().next().value!);
			this.cache.set(key, results);
			return results;
		};
		const result = this.queue.then(run);
		this.queue = result.catch(() => {});
		return result;
	}
	dispose(): void { this.stopped = true; this.cache.clear(); }
}
