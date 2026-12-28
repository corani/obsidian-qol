import { parseYaml, stringifyYaml } from "obsidian";

export type Coordinates = [number, number];
export interface MapSettings { secret: string; folder: string; template: string }
export const DEFAULT_MAP_SETTINGS: MapSettings = { secret: "", folder: "Places", template: "templates/QOL-Place.md" };
export interface MapConfig { center?: Coordinates; zoom?: number; height: number; query: "" | "$filename$" }
export interface MapLocation { label: string; coordinates: Coordinates; path?: string; line?: number; sticker?: unknown }
export const FENCE = String.fromCharCode(96).repeat(3);

export function coordinates(value: unknown): Coordinates | null {
	const parts = typeof value === "string" ? value.trim().replace(/^geo:/, "").split(",") : value;
	if (!Array.isArray(parts) || parts.length !== 2 || parts.some(v => typeof v !== "number" && (typeof v !== "string" || !/^-?\d+(?:\.\d+)?$/.test(v.trim())))) return null;
	const [lat, lng] = parts.map(Number);
	return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
}

export function locationLinks(value: unknown): string[] {
	return (Array.isArray(value) ? value : [value]).flatMap(v => {
		const match = typeof v === "string" ? /^\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]$/.exec(v.trim()) : null;
		return match ? [match[1]] : [];
	});
}

export function geoLinks(content: string): MapLocation[] {
	const result: MapLocation[] = [];
	let fence = "";
	let frontmatter = content.startsWith("---\n") || content.startsWith("---\r\n");
	let comment = false;
	for (const [line, raw] of content.split(/\r?\n/).entries()) {
		if (frontmatter) { if (line > 0 && raw === "---") frontmatter = false; continue; }
		const marker = /^\s*([~]{3,}|[\x60]{3,})/.exec(raw)?.[1];
		if (marker) { if (!fence) fence = marker; else if (marker[0] === fence[0] && marker.length >= fence.length) fence = ""; continue; }
		if (fence) continue;
		const visible = raw.replace(/<!--.*?-->/g, "");
		if (comment) { comment = !visible.includes("-->"); continue; }
		if (visible.includes("<!--")) { comment = true; continue; }
		const text = visible.replace(/[\x60]+[^\x60]*[\x60]+/g, "");
		const links = /\[([^\]\n]*)\]\(geo:([^\s)]+)\)/g;
		let match: RegExpExecArray | null;
		while ((match = links.exec(text))) {
			const point = coordinates(match[2]);
			if (point) result.push({ label: match[1] || point.join(", "), coordinates: point, line });
		}
	}
	return result;
}

export function parseMapConfig(source: string): MapConfig {
	const value = parseYaml(source) ?? {};
	if (typeof value !== "object" || Array.isArray(value)) throw new Error("Map options must be YAML properties.");
	for (const key of Object.keys(value)) if (!["center", "zoom", "height", "query"].includes(key)) throw new Error("Unknown map option: " + key);
	const center = value.center === undefined ? undefined : coordinates(value.center);
	if (center === null) throw new Error("Map center must be [latitude, longitude].");
	if (value.zoom !== undefined && (!Number.isInteger(value.zoom) || value.zoom < 0 || value.zoom > 19)) throw new Error("Map zoom must be an integer from 0 to 19.");
	const height = value.height ?? 320;
	if (!Number.isInteger(height) || height < 150 || height > 1200) throw new Error("Map height must be between 150 and 1200 pixels.");
	const query = value.query ?? "$filename$";
	if (query !== "" && query !== "$filename$") throw new Error('Map query must be "$filename$" or "".');
	return { center, zoom: value.zoom, height, query };
}

export function mapBlock(center: Coordinates, zoom: number, query: MapConfig["query"]): string {
	return FENCE + "qol-map\n" + stringifyYaml({ zoom: Math.round(zoom), center: center.map(v => +v.toFixed(7)), query }).trimEnd() + "\n" + FENCE;
}

export function geoLink(label: string, point: Coordinates): string {
	return "[" + label.replace(/[\[\]\\\r\n]/g, " ").trim() + "](geo:" + point.join(",") + ")";
}

export function placeName(value: string): string {
	const name = value.replace(/[\\/:*?"<>|#^\[\]\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/[. ]+$/, "").slice(0, 160).trim();
	if (!name || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw new Error("Enter a valid place name.");
	return name;
}
