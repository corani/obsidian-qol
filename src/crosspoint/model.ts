import { parseYaml, stringifyYaml } from "obsidian";
import type { Book, Clipping, Completion, SyncResult } from "./types";

export const CURSOR = "crosspoint-sync-cursor";
export const BOOK_ID = "crosspoint-sync-id";
export const INSERT_POINT = "%% highlight_insert_point %%";
export type Properties = Record<string, unknown>;

export function timestamp(date: Date, format = "YYYY-MM-DD HH:mm"): string {
	const values: Record<string, string> = {
		YYYY: String(date.getFullYear()), MM: String(date.getMonth() + 1).padStart(2, "0"),
		DD: String(date.getDate()).padStart(2, "0"), HH: String(date.getHours()).padStart(2, "0"),
		mm: String(date.getMinutes()).padStart(2, "0"), ss: String(date.getSeconds()).padStart(2, "0"),
	};
	return format.replace(/YYYY|MM|DD|HH|mm|ss/g, key => values[key]);
}

export function readNote(content: string): { properties: Properties; body: string } {
	const match = /^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
	if (!match) {
		if (/^(?:\uFEFF)?---(?:\r?\n|$)/.test(content)) throw new Error("Unclosed frontmatter.");
		return { properties: {}, body: content };
	}
	const properties = parseYaml(match[1]) ?? {};
	if (typeof properties !== "object" || Array.isArray(properties)) throw new Error("Frontmatter must be a mapping.");
	return { properties, body: content.slice(match[0].length) };
}

export function writeNote(properties: Properties, body: string): string {
	return "---\n" + stringifyYaml(properties).trimEnd() + "\n---\n" + body;
}

export function readCursor(properties: Properties): number {
	const cursor = properties[CURSOR];
	if (cursor === undefined || cursor === null) return 0;
	if (typeof cursor !== "number" || !Number.isSafeInteger(cursor) || cursor < 0) throw new Error("Invalid " + CURSOR + "; expected a nonnegative integer.");
	return cursor;
}

export function parseAuthors(value: string | null | undefined): string[] {
	if (!value?.trim()) return [];
	if (/[,\r\n]/.test(value)) throw new Error("Update the authors in Crosspoint: use semicolons between authors, without commas or newlines.");
	const authors = value.split(";").map(name => name.trim());
	if (authors.some(name => !name)) throw new Error("Remove empty names from the semicolon-separated authors in Crosspoint.");
	return mergeNames([], authors);
}

export function stringList(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string")
		: typeof value === "string" && value ? [value] : [];
}

export function mergeNames(existing: string[], incoming: string[]): string[] {
	const result = [...existing];
	const seen = new Set(existing.map(name => name.trim().toLocaleLowerCase()));
	for (const name of incoming) {
		const key = name.trim().toLocaleLowerCase();
		if (key && !seen.has(key)) { result.push(name.trim()); seen.add(key); }
	}
	return result;
}

export function shortTitle(title: string): string { return title.split(/:\s/, 1)[0].trim(); }

export function filename(title: string, fallback: string): string {
	const name = shortTitle(title).replace(/[^A-Za-z0-9 ()_-]/g, " ").replace(/\s+/g, " ").slice(0, 180).trim();
	const safe = name || "Book " + fallback.replace(/[^A-Za-z0-9-]/g, "");
	return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safe) ? "Book " + safe : safe;
}

export function wikiLink(path: string, label?: string): string {
	const target = path.replace(/\.md$/, "");
	const safeLabel = label?.replace(/[\[\]|\r\n]/g, " ");
	return "[[" + target + (safeLabel ? "|" + safeLabel : "") + "]]";
}

export function authorLinks(authors: string[]): string {
	return authors.map(name => wikiLink(name.replace(/[\[\]|#^\r\n]/g, " "))).join(", ");
}

export function renderTemplate(template: string, values: Properties): string {
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(template);
	if (!match) throw new Error("The Crosspoint template needs YAML frontmatter.");
	const replace = (text: string, yaml: boolean) => text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_token, name: string) => {
		if (!Object.prototype.hasOwnProperty.call(values, name)) throw new Error("Unknown template placeholder: " + name);
		const value = values[name];
		return yaml ? JSON.stringify(value ?? null) : value === null || value === undefined ? "" : String(value);
	});
	const rendered = "---\n" + replace(match[1], true) + "\n---\n" + replace(template.slice(match[0].length), false);
	readNote(rendered);
	return rendered;
}

export function stateFor(book: Book): string {
	if (book.status === "finished") return "read";
	if (book.status === "paused" || book.status === "dnf") return book.status;
	return typeof book.percentage === "number" && book.percentage > 0 ? "reading" : "to read";
}

export function completionNeeded(properties: Properties, book: Book, completion: Completion): boolean {
	return book.status === "finished" && (properties[CURSOR] === undefined || properties[CURSOR] === null ||
		properties.state !== "read" || !!completion.date && !stringList(properties.readDate).includes(completion.date));
}

export function bookProperties(previous: Properties, book: Book, completion: Completion): Properties {
	const properties = { ...previous };
	const authors = parseAuthors(book.author);
	const present = (value: unknown) => value !== null && value !== undefined && value !== "";
	for (const [key, value] of Object.entries({
		title: book.title, author: authors.length ? authors : undefined,
		genre: book.genres?.length ? book.genres : undefined, isbn: book.isbn,
		cover: book.cover_url, totalPage: book.page_count, series: book.series, seriesIndex: book.series_position,
	})) if (present(value)) properties[key] = value;
	properties.type = "book";
	properties[BOOK_ID] = book.document;
	properties.state = stateFor(book);
	if (!book.status && book.percentage == null && previous.state) properties.state = previous.state;
	const prefix = typeof previous.sticker === "string" && previous.sticker.startsWith("emoji//") ? "emoji//" : "";
	properties.sticker = prefix + (properties.state === "read" ? "1f4d8" : "1f4d6");
	if (book.title) properties.aliases = mergeNames(stringList(previous.aliases), [book.title, shortTitle(book.title)]);
	if (completionNeeded(previous, book, completion)) {
		if (completion.date) properties.readDate = [...new Set([...stringList(previous.readDate), completion.date])];
		if (typeof completion.seconds === "number" && Number.isFinite(completion.seconds) && completion.seconds >= 0) {
			properties.totalMinutes = Math.round(completion.seconds / 60);
		}
		if (typeof book.user_rating === "number") {
			properties.personalRating = Number.isInteger(book.user_rating) && book.user_rating >= 0 && book.user_rating <= 5
				? "⭐".repeat(book.user_rating) : book.user_rating;
		}
	}
	return properties;
}

export function clippingIds(body: string): Set<string> {
	const ids = new Set<string>();
	const pattern = /%%\s*highlight_id:\s*([^%]+)%%/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(body))) for (const id of match[1].split(",")) if (id.trim()) ids.add(id.trim());
	return ids;
}

export function appendClippings(body: string, clippings: Clipping[]): { body: string; added: number } {
	const ids = clippingIds(body);
	const blocks: string[] = [];
	for (const item of clippings) {
		if (item.deleted || ids.has(item.id)) continue;
		if (!/^[A-Za-z0-9._-]+$/.test(item.id) || typeof item.text !== "string") throw new Error("Invalid clipping ID or text.");
		const date = item.created_at ? timestamp(new Date(item.created_at * 1000), "YYYY-MM-DD") : "";
		const chapter = item.chapter?.replace(/[\r\n]/g, " ") || "Clipping";
		blocks.push(`>[!note] **${chapter}**${date ? " on [[" + date + "]]" : ""} %% highlight_id: ${item.id} %%\n` +
			">>[!quote]\n" + item.text.split(/\r?\n/).map(line => ">>" + line).join("\n") +
			"\n>\n" + (item.note ?? "").split(/\r?\n/).map(line => ">" + line).join("\n") + "\n\n");
		ids.add(item.id);
	}
	if (!blocks.length) return { body, added: 0 };
	if (body.split(INSERT_POINT).length !== 2) throw new Error("Add exactly one " + INSERT_POINT + " marker to the book note.");
	return { body: body.replace(INSERT_POINT, () => blocks.join("") + INSERT_POINT), added: blocks.length };
}

export function refreshBookBody(body: string, properties: Properties, seriesLink: string): string {
	const navigation = "[[Books]] | " + seriesLink + authorLinks(stringList(properties.author));
	let updated = body.replace(/^\[\[Books\]\].*$/m, () => navigation);
	if (typeof properties.cover === "string" && properties.cover) {
		updated = updated.replace(/^(!\[Cover(?:\|[^\]]*)?\]\()[^\r\n]*(\))$/m, (_match, start, end) => start + properties.cover + end);
	}
	return updated;
}

export function summary(results: SyncResult[]): string {
	const changed = results.filter(result => result.changes.length);
	const item = (result: SyncResult) => wikiLink(result.path, result.title) + " (" + result.changes.join(", ") + ")";
	if (changed.length === 0) return "";
	return "- [i] Crosspoint Sync:\n" + changed.map(result => "\t- [i] " + item(result)).join("\n");
}

export function mergeDailySummary(content: string, section: string, text: string): string {
	if (!text) return content;
	const newline = content.includes("\r\n") ? "\r\n" : "\n";
	const lines = content.split(/\r?\n/);
	const blocks: { start: number; end: number; items: string[] }[] = [];
	let start = -1, end = lines.length, fence = "";
	for (let i = 0; i < lines.length; i++) {
		const marker = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i])?.[1];
		if (marker) {
			if (!fence) fence = marker;
			else if (marker[0] === fence[0] && marker.length >= fence.length) fence = "";
			continue;
		}
		if (fence) continue;
		if (start < 0) {
			if (lines[i].trim().toLocaleLowerCase() === ("## " + section).toLocaleLowerCase()) start = i;
			continue;
		}
		if (/^#{1,2}\s/.test(lines[i])) { end = i; break; }
		const match = /^- \[i\] Crosspoint sync:\s*(.*)$/i.exec(lines[i]);
		if (!match) continue;
		const block = { start: i, end: i + 1, items: match[1] ? ["\t- [i] " + match[1]] : [] };
		while (block.end < lines.length && /^(\t| {2,})\s*\S/.test(lines[block.end])) {
			block.items.push(lines[block.end++].replace(/^ {2,}(?=- \[i\])/, "\t"));
		}
		blocks.push(block);
		i = block.end - 1;
	}
	const incoming = text.split("\n");
	if (blocks.length) {
		const combined = [incoming[0], ...blocks.flatMap(block => block.items), ...incoming.slice(1)];
		for (let i = blocks.length - 1; i >= 0; i--) {
			const block = blocks[i];
			lines.splice(block.start, block.end - block.start, ...(i === 0 ? combined : []));
		}
	} else if (start < 0) {
		return (content.trimEnd() ? content.trimEnd() + newline + newline : "") + "## " + section + newline + newline + incoming.join(newline) + newline;
	} else {
		const sectionEnd = end;
		while (end > start + 1 && !lines[end - 1].trim()) end--;
		lines.splice(end, sectionEnd - end, ...(end === start + 1 ? [""] : []), ...incoming, "");
	}
	return lines.join(newline);
}
