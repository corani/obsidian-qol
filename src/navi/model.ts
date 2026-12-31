import { parseLinktext, parseYaml } from "obsidian";
import type { App } from "obsidian";
import { getDisplayTitle } from "../links/resolver";

export interface NaviConfig { related: boolean; children: boolean }
export interface NaviLink { href: string; title: string; missing: boolean }

const WEATHER = new Map([
	["🌞", "sunny"], ["🌤", "mostly-sunny"], ["⛅", "partially-sunny"],
	["🌥", "mostly-cloudy"], ["☁", "cloudy"], ["🌦", "sun-showers"],
	["🌧", "rainy"], ["⛈", "thunderstorms"], ["🌨", "snowy"], ["🌫", "foggy"], ["💨", "windy"],
]);

export function weatherBanner(frontmatter?: Record<string, unknown> | null): string | undefined {
	if (!frontmatter || !Object.prototype.hasOwnProperty.call(frontmatter, "weather")) return;
	const value = frontmatter.weather;
	return typeof value === "string" ? WEATHER.get(value.replace(/[\uFE0E\uFE0F]/g, "").trim()) ?? "neutral" : "neutral";
}

export function parseNaviConfig(source: string): NaviConfig {
	const value = parseYaml(source) ?? {};
	if (typeof value !== "object" || Array.isArray(value)) throw new Error("Navigation options must be YAML properties.");
	for (const key of Object.keys(value)) {
		if (key !== "related" && key !== "children") throw new Error(`Unknown navigation option: ${key}`);
		if (typeof value[key] !== "boolean") throw new Error(`${key} must be true or false.`);
	}
	return { related: value.related ?? false, children: value.children ?? false };
}

export function propertyLinks(app: App, value: unknown, sourcePath: string): NaviLink[] {
	const links: NaviLink[] = [];
	const seen = new Set<string>();
	for (const item of Array.isArray(value) ? value : [value]) {
		if (typeof item !== "string" || !item.trim()) continue;
		const text = item.trim().replace(/^\[\[([\s\S]*)\]\]$/, "$1");
		const separator = text.indexOf("|");
		const target = (separator < 0 ? text : text.slice(0, separator)).trim();
		if (!target) continue;
		const { path, subpath } = parseLinktext(target);
		const file = path ? app.metadataCache.getFirstLinkpathDest(path, sourcePath) : app.vault.getFileByPath(sourcePath);
		const href = file ? file.path + subpath : target;
		if (seen.has(href)) continue;
		seen.add(href);
		const alias = separator < 0 ? "" : text.slice(separator + 1).trim();
		links.push({ href, title: alias || (file ? getDisplayTitle(app, file) : path.split("/").pop()?.replace(/\.md$/, "")) || target, missing: !file });
	}
	return links;
}

export function resolveNavi(app: App, sourcePath: string, config: NaviConfig) {
	const file = app.vault.getFileByPath(sourcePath);
	const fm = file && app.metadataCache.getFileCache(file)?.frontmatter;
	const children: NaviLink[] = [];
	if (config.children) {
		for (const child of app.vault.getMarkdownFiles()) {
			if (child.path === sourcePath) continue;
			const up = propertyLinks(app, app.metadataCache.getFileCache(child)?.frontmatter?.up, child.path);
			if (up.some(link => !link.missing && parseLinktext(link.href).path === sourcePath))
				children.push({ href: child.path, title: getDisplayTitle(app, child), missing: false });
		}
		children.sort((a, b) => a.href.split("/").pop()!.localeCompare(b.href.split("/").pop()!, undefined, { numeric: true }) || a.href.localeCompare(b.href));
	}
	return {
		weather: weatherBanner(fm),
		previous: propertyLinks(app, fm?.previous, sourcePath),
		up: propertyLinks(app, fm?.up, sourcePath),
		next: propertyLinks(app, fm?.next, sourcePath),
		related: config.related ? propertyLinks(app, fm?.related, sourcePath) : [],
		children,
	};
}
