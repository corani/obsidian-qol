import { parseYaml, stringifyYaml } from "obsidian";

export interface QuoteConfig { filter: string[]; author?: string; count: number; quote?: string }
export interface QuoteCandidate { path: string; tags: string[]; authors: string[]; markdown: string }

export function parseQuoteConfig(source: string): QuoteConfig {
	const value = parseYaml(source) ?? {};
	if (typeof value !== "object" || Array.isArray(value)) throw new Error("Quote options must be YAML properties.");
	for (const key of Object.keys(value)) if (!["filter", "author", "count", "quote"].includes(key)) throw new Error("Unknown quote option: " + key);
	const filter = value.filter ?? [];
	if (!Array.isArray(filter) || filter.some(tag => typeof tag !== "string" || !tag.trim().replace(/^#/, ""))) throw new Error("Quote filter must be a list of tags.");
	if (value.quote != null && typeof value.quote !== "string") throw new Error("Pinned quote must be a note name or path.");
	if (value.author != null && typeof value.author !== "string") throw new Error("Quote author must be a name or wikilink.");
	const count = value.count ?? 1;
	if (!Number.isSafeInteger(count) || count < 0) throw new Error("Quote count must be a non-negative integer (0 means all).");
	return { filter: filter.map(normalizeTag), author: value.author?.trim() || undefined, count, quote: count === 1 ? value.quote?.trim() || undefined : undefined };
}

function normalizeAuthor(author: string): string { return author.trim().replace(/^\[\[|\]\]$/g, "").split("|")[0].replace(/\.md$/i, "").split("/").pop()!.trim().toLowerCase(); }
export function quoteAuthors(value: unknown): string[] { return (Array.isArray(value) ? value : [value]).filter((author): author is string => typeof author === "string").map(normalizeAuthor).filter(Boolean); }

function normalizeTag(tag: string): string { return tag.trim().replace(/^#/, "").toLowerCase(); }
export function matchesQuoteTags(tags: string[], filter: string[]): boolean {
	return !filter.length || filter.some(tag => tags.some(value => {
		const normalized = normalizeTag(value);
		const wanted = normalizeTag(tag);
		return normalized === wanted || normalized.startsWith(wanted + "/");
	}));
}

export function quoteHash(filename: string): number {
	let hash = 2166136261;
	for (let i = 0; i < filename.length; i++) hash = Math.imul(hash ^ filename.charCodeAt(i), 16777619);
	return hash >>> 0;
}

export function selectQuotes<T extends QuoteCandidate>(quotes: T[], filename: string, config: QuoteConfig): T[] {
	const author = config.author && normalizeAuthor(config.author);
	const candidates = quotes.filter(quote => matchesQuoteTags(quote.tags, config.filter) && (!author || quote.authors.includes(author)))
		.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
	if (!config.count || !candidates.length) return candidates;
	const start = quoteHash(filename) % candidates.length;
	return Array.from({ length: Math.min(config.count, candidates.length) }, (_, i) => candidates[(start + i) % candidates.length]);
}

export function extractQuoteCallout(content: string): string | undefined {
	const body = content.replace(/^(?:\uFEFF)?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
	const lines = body.split(/\r?\n/);
	let fence = "";
	let comment = "";
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];
		const marker = /^[ \t]{0,3}([\x60]{3,}|~{3,})(.*)$/.exec(line);
		if (fence) {
			if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = "";
			continue;
		}
		if (comment) { if (line.includes(comment)) comment = ""; continue; }
		if (/^\s*(?:<!--|%%)/.test(line)) {
			const end = line.trimStart().startsWith("<!--") ? "-->" : "%%";
			if (!line.trimStart().slice(end === "-->" ? 4 : 2).includes(end)) comment = end;
			continue;
		}
		if (marker) { fence = marker[1]; continue; }
		if (!/^[ \t]{0,3}>[ \t]?\[!quote\](?:[+-])?(?:[ \t].*)?$/i.test(line)) continue;
		let end = i + 1;
		while (end < lines.length && /^[ \t]{0,3}>/.test(lines[end]) && !/^[ \t]{0,3}>[ \t]?\[!/.test(lines[end])) end++;
		if (lines.slice(i + 1, end).some(value => value.replace(/^[ \t]*>[ \t]?/, "").trim())) return lines.slice(i, end).join("\n");
	}
	return undefined;
}

export function quoteSource(source: string, path?: string): string {
	const config = parseQuoteConfig(source);
	if (path && config.count !== 1) throw new Error("Pinning requires count: 1.");
	const value = parseYaml(source) ?? {};
	if (path) value.quote = path.replace(/\.md$/, "");
	else delete value.quote;
	return Object.keys(value).length ? stringifyYaml(value).trimEnd() : "";
}

export function updateQuoteBlock(content: string, source: string, section: { lineStart: number; lineEnd: number }, path?: string): string {
	const raw = content.split("\n");
	const lines = raw.map(line => line.replace(/\r$/, ""));
	const matches: { start: number; end: number; prefix: string }[] = [];
	let opening: { start: number; prefix: string; fence: string; language: string } | undefined;
	for (let i = 0; i < lines.length; i++) {
		if (!opening) {
			const match = /^([ \t]*(?:>[ \t]*)*)([\x60]{3,}|~{3,})(.*)$/.exec(lines[i]);
			if (match) opening = { start: i, prefix: match[1], fence: match[2], language: match[3].trim() };
			continue;
		}
		if (!lines[i].startsWith(opening.prefix)) continue;
		const closing = lines[i].slice(opening.prefix.length).trimEnd();
		if (closing.length < opening.fence.length || closing.split("").some(char => char !== opening!.fence[0])) continue;
		if (opening.language === "qol-quote" && opening.start >= section.lineStart && i <= section.lineEnd) {
			const body = lines.slice(opening.start + 1, i).map(line => line.startsWith(opening!.prefix) ? line.slice(opening!.prefix.length) : line).join("\n");
			if (body.trimEnd() === source.replace(/\r\n/g, "\n").trimEnd()) matches.push({ start: opening.start, end: i, prefix: opening.prefix });
		}
		opening = undefined;
	}
	if (matches.length !== 1) throw new Error("The quote block changed or could not be located. Reopen the note before pinning.");
	const block = matches[0];
	const newline = raw[block.start].endsWith("\r") ? "\r\n" : "\n";
	const next = quoteSource(source, path);
	const replacement = next ? next.split(/\r?\n/).map(line => block.prefix + line).join(newline) + newline : "";
	const start = raw.slice(0, block.start + 1).reduce((sum, line) => sum + line.length + 1, 0);
	const end = raw.slice(0, block.end).reduce((sum, line) => sum + line.length + 1, 0);
	return content.slice(0, start) + replacement + content.slice(end);
}
