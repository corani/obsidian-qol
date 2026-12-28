import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { momentPath, momentExport } from "./fixtures/obsidian-moment.mjs";

const { outputFiles } = await build({
	external: [momentPath],
	stdin: {
		contents: 'export * from "./src/crosspoint/model"; export * from "./src/crosspoint/client"; export * from "./src/crosspoint/sync"; export * from "./src/crosspoint/types"; export { notices, setHandler, setModalHandler } from "obsidian";',
		resolveDir: process.cwd(), loader: "ts",
	},
	bundle: true, write: false, format: "esm", platform: "node",
	plugins: [{ name: "mock-obsidian", setup(build) {
		build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mock" }));
		build.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: momentExport + `
			export function parseYaml(source) {
				if (source.trim().startsWith("{")) return JSON.parse(source);
				const result = {};
				for (const line of source.split("\\n")) {
					if (!line.trim()) continue;
					const match = /^([^:]+):(?: (.*))?$/.exec(line);
					if (!match) throw new Error("Malformed test YAML");
					try { result[match[1]] = JSON.parse(match[2] || "null"); }
					catch { result[match[1]] = match[2]; }
				}
				return result;
			}
			export const stringifyYaml = value => JSON.stringify(value);
			export const notices = [];
			export class Notice { constructor(message) { notices.push(message); } hide() {} setMessage(message) { notices.push(message); } }
			let modalHandler;
			export const setModalHandler = handler => { modalHandler = handler; };
			class Element {
				constructor(tag, options = {}) { this.tag = tag; Object.assign(this, options); this.children = []; this.events = {}; }
				createEl(tag, options) { const child = new Element(tag, options); this.children.push(child); return child; }
				createDiv(options) { return this.createEl("div", options); }
				addEventListener(name, callback) { this.events[name] = callback; }
				addClass() {}
				setText(text) { this.text = text; }
				empty() { this.children = []; }
				remove() { this.removed = true; }
			}
			export class Modal {
				constructor() { this.contentEl = new Element(); this.titleEl = new Element(); this.modalEl = new Element(); }
				open() { this.onOpen(); modalHandler(this); }
				close() { this.onClose(); }
			}
			export class Component {}
			export class MarkdownView {}
			export class TFile {}
			export const MarkdownRenderer = {};
			export const Platform = { isMobile: false };
			let handler;
			export const setHandler = value => { handler = value; };
			export const requestUrl = params => handler(params);
		` }));
	} }],
});
const api = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
const { readNote, writeNote, parseAuthors, renderTemplate, bookProperties, filename, appendClippings, mergeDailySummary,
	CURSOR, BOOK_ID, INSERT_POINT, timestamp, CrosspointClient, CrosspointSync, DEFAULT_CROSSPOINT_SETTINGS, setHandler, setModalHandler, notices } = api;
const bookTemplate = await readFile("tests/fixtures/crosspoint/Crosspoint-Book.md", "utf8");
const seriesTemplate = await readFile("tests/fixtures/crosspoint/Crosspoint-Series.md", "utf8");

test("author parsing rejects ambiguity and empty segments without guessing name order", () => {
	assert.deepEqual(parseAuthors(" Ryan Holiday ; Stephen Hanselman ; ryan holiday "), ["Ryan Holiday", "Stephen Hanselman"]);
	assert.deepEqual(parseAuthors(null), []);
	for (const authors of ["Ryan Holiday, Stephen Hanselman", "Holiday, Ryan", "A\nB", "A;", ";A", "A;;B"]) {
		assert.throws(() => parseAuthors(authors), /authors|names/);
	}
});

test("templates retain arrays, numeric cursors, escaped titles, blank publication dates and raw body URLs", () => {
	const values = {
		date: "2026-12-24", created: "2026-12-24 12:00", updated: "2026-12-24 12:00",
		title: 'A "Quoted": Title', authors: ["Author One", "Author Two"], genres: ["Fantasy"],
		state: "reading", sticker: "1f4d6", isbn: "0123456789", cover: "https://example.com/cover?a=1&b=2",
		totalPage: 862, aliases: ['A "Quoted": Title', 'A "Quoted"'], series: "Series", seriesIndex: 2,
		totalMinutes: null, personalRating: null, readDate: [], crosspointId: "abc", crosspointCursor: 12,
		authorLinks: "[[Author One]], [[Author Two]]", seriesLink: "[[Series]] 2 | ", description: "Literal {{not-a-placeholder}} and $&.",
	};
	const rendered = renderTemplate(bookTemplate, values);
	const { properties, body } = readNote(rendered);
	assert.deepEqual(properties.author, values.authors);
	assert.deepEqual(properties.aliases, values.aliases);
	assert.equal(properties.title, values.title);
	assert.equal(properties[CURSOR], 12);
	assert.equal(properties.publishDate, null);
	assert.ok(body.includes("![Cover|150](" + values.cover + ")"));
	assert.ok(body.includes("[[Books]] | [[Series]] 2 | [[Author One]], [[Author Two]]"));
	assert.ok(body.includes("Literal {{not-a-placeholder}} and $&."));
	assert.throws(() => renderTemplate(bookTemplate + "\n{{unknown}}", values), /Unknown template/);
});

test("filenames keep only the chosen ASCII set, strip subtitles, and handle empty/reserved names", () => {
	assert.equal(filename("A Book (Vol_2): Subtitle?!", "abcdef"), "A Book (Vol_2)");
	assert.equal(filename("../A\\B|C*D", "id"), "A B C D");
	assert.equal(filename("世界", "abc123"), "Book abc123");
	assert.equal(filename("CON", "id"), "Book CON");
});

test("finished fields overwrite on first sync, survive refresh, and update on a later completion", () => {
	const book = { document: "scion", title: "Scion", author: "James Islington", status: "finished", user_rating: 4 };
	const completion = { date: "2026-12-15", seconds: 59 };
	const first = bookProperties({ state: "read", totalMinutes: 284, readDate: ["2026-12-15"] }, book, completion);
	assert.equal(first.totalMinutes, 1);
	assert.equal(first.personalRating, "⭐⭐⭐⭐");
	assert.deepEqual(first.readDate, ["2026-12-15"]);
	const restored = { ...first, [CURSOR]: 0, totalMinutes: 284, personalRating: "⭐⭐⭐⭐⭐" };
	const refreshed = bookProperties(restored, book, completion);
	assert.equal(refreshed.totalMinutes, 284);
	assert.equal(refreshed.personalRating, "⭐⭐⭐⭐⭐");
	const reread = bookProperties(restored, book, { date: "2027-02-01", seconds: 600 });
	assert.equal(reread.totalMinutes, 10);
	assert.deepEqual(reread.readDate, ["2026-12-15", "2027-02-01"]);
	assert.equal(bookProperties({ ...restored, state: "reading" }, book, completion).totalMinutes, 1);
});

test("metadata preserves absent values, local dates/descriptions/time and existing aliases", () => {
	const previous = { publishDate: "1990-11-15", totalPage: 862, totalMinutes: 55, aliases: ["Local name"], sticker: "emoji//1f4d8" };
	const next = bookProperties(previous, { document: "great-hunt", title: "The Great Hunt: Book Two", status: "paused", page_count: null }, {});
	assert.equal(next.publishDate, previous.publishDate);
	assert.equal(next.totalPage, 862);
	assert.equal(next.totalMinutes, 55);
	assert.equal(next.state, "paused");
	assert.equal(next.sticker, "emoji//1f4d6");
	assert.deepEqual(next.aliases, ["Local name", "The Great Hunt: Book Two", "The Great Hunt"]);
	assert.equal(bookProperties({}, { document: "x", status: "dnf" }, {}).state, "dnf");
});

test("clipping replay preserves manual edits and grouped IDs, skips tombstones, and inserts multiline notes", () => {
	const original = "## Notes\n\n%% highlight_id: existing, combined %%\nMy edited quote.\n\n" + INSERT_POINT + "\n## Resources";
	const items = [
		{ id: "existing", text: "Server edit", revision: 3 },
		{ id: "combined", text: "Server edit", revision: 3 },
		{ id: "deleted", deleted: 1, revision: 4 },
		{ id: "ko-new", chapter: "Chapter 4", text: "First line\nSecond line", note: "My note\nMore", created_at: 1796829658, revision: 5 },
	];
	const result = appendClippings(original, items);
	assert.equal(result.added, 1);
	assert.ok(result.body.includes("My edited quote."));
	assert.ok(result.body.includes(">>First line\n>>Second line\n>\n>My note\n>More"));
	assert.equal(appendClippings(result.body, items).added, 0);
	assert.throws(() => appendClippings("No marker", [items[3]]), /marker/);
});

test("client paginates opaque library cursors and revision feeds, retaining latest tombstones", async () => {
	const requests = [];
	setHandler(async params => {
		const url = new URL(params.url);
		requests.push(url);
		assert.equal(params.headers["x-auth-key"], "test-password");
		let json;
		if (url.pathname.endsWith("/changes")) json = url.searchParams.get("since") === "0"
			? { cursor: 3, more: true, changes: [{ document: "one" }] }
			: { cursor: 8, more: false, changes: [{ document: "one" }, { document: "two" }] };
		else if (url.pathname.includes("/clippings/")) json = url.searchParams.get("cursor") === "0"
			? { sync_version: 2, cursor: 10, more: true, items: [{ id: "clip", revision: 10, text: "Old" }] }
			: { sync_version: 2, cursor: 12, more: false, items: [{ id: "clip", revision: 12, deleted: 1 }] };
		else json = url.searchParams.has("cursor") ? { items: [{ document: "two" }], next: null }
			: { items: [{ document: "one" }], next: "opaque:+/value" };
		return { status: 200, json };
	});
	const client = new CrosspointClient({ ...DEFAULT_CROSSPOINT_SETTINGS, url: "https://example.com/sync/", username: "user" }, "test-password");
	assert.deepEqual(await client.changes(0), { cursor: 8, documents: ["one", "two"] });
	assert.equal((await client.books()).length, 2);
	assert.equal(requests.at(-1).searchParams.get("cursor"), "opaque:+/value");
	assert.deepEqual(await client.clippings("one", 0), { cursor: 12, items: [{ id: "clip", revision: 12, deleted: 1 }] });
	assert.ok(requests.every(url => url.pathname.startsWith("/sync/")));
});

test("client rejects unsupported/nonadvancing cursors and never exposes transport errors", async () => {
	const client = new CrosspointClient({ ...DEFAULT_CROSSPOINT_SETTINGS, username: "user" }, "test-password");
	setHandler(async () => ({ status: 200, json: { cursor: 0, more: true, changes: [] } }));
	await assert.rejects(client.changes(0), /cursor/);
	setHandler(async () => ({ status: 200, json: { cursor: 2, more: false, items: [] } }));
	await assert.rejects(client.clippings("one", 0), /sync version 2/);
	setHandler(async () => { throw new Error("transport dumped test-password"); });
	await assert.rejects(client.authenticate(), error => !error.message.includes("test-password"));
});

function fixture(books, options = {}) {
	notices.length = 0;
	setModalHandler(() => { throw new Error("Unexpected collision dialog"); });
	const files = new Map();
	const contents = new Map();
	const folders = new Set(["Books", "templates", "Journal", "Journal/Daily"]);
	const requests = [];
	const writes = [];
	function add(path, content) {
		const file = { path, basename: path.split("/").pop().slice(0, -3), parent: { path: path.slice(0, path.lastIndexOf("/")) }, stat: { ctime: new Date(2026, 0, 1).getTime() } };
		files.set(path, file); contents.set(path, content); return file;
	}
	add("templates/Crosspoint-Book.md", bookTemplate);
	add("templates/Crosspoint-Series.md", seriesTemplate);
	add("Books/Books.md", writeNote({ [CURSOR]: options.cursor ?? 0 }, "\n# Books\n"));
	const dailyPath = "Journal/Daily/" + timestamp(new Date(), "YYYY-MM-DD") + ".md";
	add(dailyPath, "## Notes\n\n- [i] Existing note\n\n## Journal\nKeep this.\n");
	const vault = {
		getMarkdownFiles: () => [...files.values()],
		getFileByPath: path => files.get(path) ?? null,
		getAbstractFileByPath: path => files.get(path) ?? (folders.has(path) ? { path } : null),
		createFolder: async path => { folders.add(path); },
		read: async file => contents.get(file.path),
		create: async (path, content) => { assert.equal(files.has(path), false, "must not overwrite " + path); writes.push(path); return add(path, content); },
		process: async (file, transform) => {
			if (options.beforeProcess) options.beforeProcess(file, contents);
			const previous = contents.get(file.path);
			const next = transform(previous);
			if (options.failWrite === file.path) throw new Error("Disk write failed");
			contents.set(file.path, next);
			if (next !== previous) writes.push(file.path);
			return next;
		},
	};
	setHandler(async params => {
		const url = new URL(params.url);
		requests.push(url);
		let json;
		if (url.pathname.endsWith("/progress/changes")) json = { cursor: 50, more: false, changes: (options.changes ?? books.map(book => book.document)).map(document => ({ document })) };
		else if (url.pathname.endsWith("/progress")) json = { items: books, next: null };
		else if (url.pathname.includes("/clippings/")) {
			const id = decodeURIComponent(url.pathname.split("/").pop());
			json = { sync_version: 2, cursor: 20, more: false, items: options.clippings?.[id] ?? [] };
		} else if (url.pathname.endsWith("/about")) json = { description: "API description" };
		else if (url.pathname.endsWith("/activity")) json = { finished_at: new Date(2026, 11, 15, 12).getTime() / 1000 };
		else if (url.pathname.includes("/stats/books/")) json = { combined: { seconds: 59 } };
		else throw new Error("Unexpected request " + url.pathname);
		return { status: 200, json };
	});
	const plugin = {
		app: { vault, secretStorage: { getSecret: () => "test-password" }, workspace: {}, metadataCache: {} },
		settings: { crosspoint: { ...DEFAULT_CROSSPOINT_SETTINGS, username: "user", secret: "crosspoint" }, utilities: { timestampFormat: "YYYY-MM-DD HH:mm" }, capture: { notesSection: "Notes" } },
		addStatusBarItem: () => ({ setText() {}, remove() {} }),
	};
	return { sync: new CrosspointSync(plugin), plugin, add, contents, requests, writes, dailyPath };
}

const reading = (id, title = id) => ({ document: id, title, author: "Author", status: "reading", percentage: 0.3, page_count: 123 });

function elements(element) { return [element, ...element.children.flatMap(elements)]; }
function choose(modal, text) {
	const button = elements(modal.contentEl).find(item => item.tag === "button" && item.text === text);
	assert.ok(button);
	assert.ok(!button.disabled);
	button.events.click();
}

test("collision merge previews both books, preserves local content and imports from zero", async () => {
	const f = fixture([{ ...reading("new-id", "One: Subtitle"), cover_url: "/cover.jpg", status: "finished" }], {
		clippings: { "new-id": [{ id: "existing", revision: 19, text: "Remote edit" }, { id: "new", revision: 20, text: "New clipping" }] },
	});
	const file = f.add("Books/One.md", writeNote({ type: "book", title: "Local title", author: ["Local Author"], cover: "https://example.com/local.jpg", [CURSOR]: 99, state: "read", totalMinutes: 500, readDate: ["2026-12-15"] }, "Local description\n%% highlight_id: existing %%\nEdited clipping\n" + INSERT_POINT));
	let prompts = 0;
	setModalHandler(modal => {
		prompts++;
		const nodes = elements(modal.contentEl);
		for (const text of ["Obsidian", "Crosspoint", "Local title", "One: Subtitle", "Local Author", "Author"]) assert.ok(nodes.some(node => node.text === text));
		assert.deepEqual(nodes.filter(node => node.tag === "img").map(node => node.src), ["https://example.com/local.jpg", "https://sync.crosspointreader.com/cover.jpg"]);
		choose(modal, "Merge");
	});
	await f.sync.sync();
	const saved = readNote(f.contents.get(file.path));
	assert.equal(saved.properties[BOOK_ID], "new-id");
	assert.equal(saved.properties[CURSOR], 20);
	assert.equal(saved.properties.totalMinutes, 1);
	assert.ok(saved.body.includes("Local description"));
	assert.ok(saved.body.includes("Edited clipping"));
	assert.ok(saved.body.includes("New clipping"));
	assert.ok(!saved.body.includes("Remote edit"));
	assert.equal(f.requests.find(url => url.pathname.includes("clippings")).searchParams.get("cursor"), "0");
	assert.ok(!f.contents.has("Books/One (new-id).md"));
	assert.equal(readNote(f.contents.get("Books/Books.md")).properties[CURSOR], 50);
	assert.match(f.contents.get(f.dailyPath), /linked to Crosspoint/);
	await f.sync.sync();
	assert.equal(prompts, 1);
});

test("create new preserves the collision and uses a unique suffixed filename", async () => {
	const f = fixture([reading("abcdef1234", "One")]);
	const original = writeNote({ type: "book", title: "Original" }, INSERT_POINT);
	f.add("Books/One.md", original);
	f.add("Books/One (abcdef12).md", original);
	setModalHandler(modal => choose(modal, "Create new"));
	await f.sync.sync();
	assert.equal(f.contents.get("Books/One.md"), original);
	assert.equal(f.contents.get("Books/One (abcdef12).md"), original);
	assert.equal(readNote(f.contents.get("Books/One (abcdef12 2).md")).properties[BOOK_ID], "abcdef1234");
});

test("merge is disabled for linked books and non-book notes", async () => {
	for (const properties of [{ type: "book", [BOOK_ID]: "other" }, { type: "series" }, {}]) {
		const f = fixture([reading("incoming", "One")]);
		const original = writeNote(properties, "Keep this");
		f.add("Books/One.md", original);
		setModalHandler(modal => {
			assert.equal(elements(modal.contentEl).find(item => item.text === "Merge").disabled, true);
			choose(modal, "Create new");
		});
		await f.sync.sync();
		assert.equal(f.contents.get("Books/One.md"), original);
		assert.equal(readNote(f.contents.get("Books/One (incoming).md")).properties[BOOK_ID], "incoming");
	}
});

test("dismissal skips the book, continues others and offers it again with the cursor retained", async () => {
	const f = fixture([reading("one", "One"), reading("two", "Two")], { cursor: 7 });
	const original = writeNote({ type: "book" }, INSERT_POINT);
	f.add("Books/One.md", original);
	let prompts = 0;
	setModalHandler(modal => { prompts++; modal.close(); });
	await f.sync.sync();
	assert.equal(f.contents.get("Books/One.md"), original);
	assert.ok(f.contents.has("Books/Two.md"));
	assert.equal(readNote(f.contents.get("Books/Books.md")).properties[CURSOR], 7);
	assert.ok(!f.requests.some(url => url.pathname.endsWith("/clippings/one")));
	assert.match(notices.at(-1), /Skipped: One/);
	await f.sync.sync();
	assert.equal(prompts, 2);
});

test("merge rejects concurrent edits during the dialog or before the write", async () => {
	for (const timing of ["dialog", "write"]) {
		const concurrent = writeNote({ type: "book", [BOOK_ID]: "someone-else" }, "Concurrent edit\n" + INSERT_POINT);
		const f = fixture([reading("incoming", "One")], { beforeProcess(file, contents) {
			if (timing === "write" && file.path === "Books/One.md") contents.set(file.path, concurrent);
		} });
		f.add("Books/One.md", writeNote({ type: "book" }, INSERT_POINT));
		setModalHandler(modal => {
			if (timing === "dialog") f.contents.set("Books/One.md", concurrent);
			choose(modal, "Merge");
		});
		await f.sync.sync();
		assert.equal(f.contents.get("Books/One.md"), concurrent);
		assert.equal(readNote(f.contents.get("Books/Books.md")).properties[CURSOR], 0);
		assert.match(notices.at(-1), /changed/);
	}
});

test("unloading closes the pending dialog and resolves the sync without writing", async () => {
	const f = fixture([reading("one", "One")]);
	f.add("Books/One.md", writeNote({ type: "book" }, INSERT_POINT));
	setModalHandler(() => f.sync.dispose());
	await f.sync.sync();
	assert.deepEqual(f.writes, []);
});

test("global sync touches only progress books, records summary and advances cursor after book writes", async () => {
	const f = fixture([reading("one", "One: Subtitle"), reading("two", "Two")], {
		changes: ["one"], clippings: { one: [{ id: "ko-clip", revision: 20, text: "Quote", note: "Note" }] },
	});
	await f.sync.sync();
	const book = readNote(f.contents.get("Books/One.md"));
	assert.equal(book.properties[BOOK_ID], "one");
	assert.equal(book.properties[CURSOR], 20);
	assert.equal(book.properties.state, "reading");
	assert.ok(book.body.includes("highlight_id: ko-clip"));
	assert.ok(!f.contents.has("Books/Two.md"));
	assert.ok(f.contents.get(f.dailyPath).includes("- [i] Crosspoint Sync:\n\t- [i] [[Books/One|One: Subtitle]] (new book, +1 clipping)"));
	assert.equal(f.contents.get(f.dailyPath), "## Notes\n\n- [i] Existing note\n- [i] Crosspoint Sync:\n\t- [i] [[Books/One|One: Subtitle]] (new book, +1 clipping)\n\n## Journal\nKeep this.\n");
	assert.equal(readNote(f.contents.get("Books/Books.md")).properties[CURSOR], 50);
	assert.equal(f.writes.at(-1), "Books/Books.md");
});

test("ambiguous authors leave that book untouched, sync other books and retain global cursor", async () => {
	const f = fixture([{ ...reading("bad"), author: "Surname, Given" }, reading("good")]);
	await f.sync.sync();
	assert.ok(!f.contents.has("Books/bad.md"));
	assert.ok(f.contents.has("Books/good.md"));
	assert.equal(readNote(f.contents.get("Books/Books.md")).properties[CURSOR], 0);
	assert.match(notices.at(-1), /bad:.*semicolons/);
});

test("per-book rescan preserves edited clippings and restored time without touching global cursor or journal", async () => {
	const book = { ...reading("scion", "Scion"), status: "finished", user_rating: 4 };
	const f = fixture([book], { cursor: 7, clippings: { scion: [{ id: "existing", revision: 20, text: "Remote edit", note: "Remote note" }] } });
	const file = f.add("Books/Scion.md", writeNote({ type: "book", [BOOK_ID]: "scion", [CURSOR]: 10, state: "read", readDate: ["2026-12-15"], totalMinutes: 284, personalRating: "⭐⭐⭐⭐⭐", publishDate: "2026-09-01" }, "\n## Description\nMy description\n## Notes\n%% highlight_id: existing %%\nMy edited clipping\n" + INSERT_POINT));
	const daily = f.contents.get(f.dailyPath);
	await f.sync.sync(file);
	const saved = readNote(f.contents.get(file.path));
	assert.equal(saved.properties.totalMinutes, 284);
	assert.equal(saved.properties.personalRating, "⭐⭐⭐⭐⭐");
	assert.equal(saved.properties.publishDate, "2026-09-01");
	assert.ok(saved.body.includes("My description"));
	assert.ok(saved.body.includes("My edited clipping"));
	assert.ok(!saved.body.includes("Remote edit"));
	assert.equal(saved.properties[CURSOR], 20);
	assert.equal(readNote(f.contents.get("Books/Books.md")).properties[CURSOR], 7);
	assert.equal(f.contents.get(f.dailyPath), daily);
	assert.equal(f.requests.find(url => url.pathname.includes("clippings")).searchParams.get("cursor"), "0");
});

test("series authors merge without removing existing content and summaries group multiple books", async () => {
	const f = fixture([{ ...reading("one", "One"), author: "New Author", series: "Series", series_position: 2 }, reading("two", "Two")]);
	f.add("Books/Series.md", writeNote({ type: "series", title: "Series", author: ["Original Author"], state: "to read" }, "\n[[Books]] | [[Original Author]]\n\n## Description\nKeep this description.\n\n## Books\nDataview here."));
	await f.sync.sync();
	const series = readNote(f.contents.get("Books/Series.md"));
	assert.deepEqual(series.properties.author, ["Original Author", "New Author"]);
	assert.ok(series.body.includes("Keep this description."));
	assert.ok(series.body.includes("[[Original Author]], [[New Author]]"));
	assert.ok(readNote(f.contents.get("Books/One.md")).body.includes("[[Books/Series|Series]] 2 | [[New Author]]"));
	assert.ok(f.contents.get(f.dailyPath).includes("- [i] Crosspoint Sync:\n\t- [i] [[Books/One|One]]"));
});

test("a book and series with the same title get separate files", async () => {
	const f = fixture([{ ...reading("abcdef1234", "Scion"), series: "Scion", series_position: 1 }]);
	await f.sync.sync();
	assert.equal(readNote(f.contents.get("Books/Scion.md")).properties.type, "book");
	assert.equal(readNote(f.contents.get("Books/Scion (abcdef12).md")).properties.type, "series");
	assert.match(notices.at(-1), /1 book updated/);
});

test("duplicate IDs and failed writes do not advance cursors", async () => {
	const f = fixture([reading("one")]);
	for (const path of ["Books/A.md", "Books/B.md"]) f.add(path, writeNote({ type: "book", [BOOK_ID]: "one" }, "\n" + INSERT_POINT));
	await f.sync.sync();
	assert.match(notices.at(-1), /Multiple notes/);
	assert.equal(readNote(f.contents.get("Books/Books.md")).properties[CURSOR], 0);
	const failed = fixture([reading("one")], { failWrite: "Books/One.md" });
	failed.add("Books/One.md", writeNote({ type: "book", [BOOK_ID]: "one", [CURSOR]: 5 }, INSERT_POINT));
	await failed.sync.sync();
	assert.equal(readNote(failed.contents.get("Books/One.md")).properties[CURSOR], 5);
	assert.equal(readNote(failed.contents.get("Books/Books.md")).properties[CURSOR], 0);
});

test("a replay only changes cursors, leaves edited notes alone and produces no daily entry", async () => {
	const f = fixture([reading("one")]);
	await f.sync.sync();
	const daily = f.contents.get(f.dailyPath);
	const book = f.contents.get("Books/one.md");
	f.writes.length = 0;
	await f.sync.sync();
	assert.equal(f.contents.get(f.dailyPath), daily);
	assert.equal(f.contents.get("Books/one.md"), book);
	assert.deepEqual(f.writes, []);
	assert.match(notices.at(-1), /already up to date/);
});

test("cursor conflicts preserve concurrent note edits and retain the global checkpoint", async () => {
	let changed = false;
	const f = fixture([reading("one")], { beforeProcess(file, contents) {
		if (!changed && file.path === "Books/One.md") {
			changed = true;
			const note = readNote(contents.get(file.path));
			note.properties[CURSOR] = 99;
			contents.set(file.path, writeNote(note.properties, note.body + "\nConcurrent edit"));
		}
	} });
	f.add("Books/One.md", writeNote({ type: "book", [BOOK_ID]: "one", [CURSOR]: 5 }, INSERT_POINT));
	await f.sync.sync();
	assert.equal(readNote(f.contents.get("Books/One.md")).properties[CURSOR], 99);
	assert.ok(f.contents.get("Books/One.md").endsWith("Concurrent edit"));
	assert.equal(readNote(f.contents.get("Books/Books.md")).properties[CURSOR], 0);
	assert.match(notices.at(-1), /ID or cursor changed/);
});

test("missing daily notes are created silently and no summary failure advances the checkpoint", async () => {
	const f = fixture([reading("one")]);
	const vault = f.plugin.app.vault;
	const originalGet = vault.getFileByPath;
	let created = false;
	vault.getFileByPath = path => path === f.dailyPath && !created ? null : originalGet(path);
	const originalCreate = vault.create;
	vault.create = async (path, content) => {
		if (path === f.dailyPath) { created = true; return f.add(path, content); }
		return originalCreate(path, content);
	};
	await f.sync.sync();
	assert.ok(created);
	assert.match(f.contents.get(f.dailyPath), /## Notes[\s\S]*Crosspoint Sync/);
	const failed = fixture([reading("one")]);
	const process = failed.plugin.app.vault.process;
	failed.plugin.app.vault.process = async (file, transform) => {
		if (file.path === failed.dailyPath) throw new Error("Daily note unavailable");
		return process(file, transform);
	};
	await failed.sync.sync();
	assert.equal(readNote(failed.contents.get("Books/Books.md")).properties[CURSOR], 0);
	assert.match(notices.at(-1), /Daily note unavailable/);
});

test("overlapping commands do not duplicate a running sync", async () => {
	const f = fixture([reading("one")]);
	const read = f.plugin.app.vault.read;
	let release;
	const gate = new Promise(resolve => { release = resolve; });
	let first = true;
	f.plugin.app.vault.read = async file => {
		if (first) { first = false; await gate; }
		return read(file);
	};
	const running = f.sync.sync();
	await f.sync.sync();
	assert.match(notices.at(-1), /already running/);
	release();
	await running;
	assert.equal(f.writes.filter(path => path === "Books/one.md").length, 1);
});

test("daily summaries use tab-indented children without padding adjacent list entries", async () => {
	const f = fixture([reading("one", "One"), reading("two", "Two")]);
	f.contents.set(f.dailyPath, "## Notes\n\n- [i] Earlier\n\t- [i] Nested\n\n\n## Journal\nKeep this.\n");
	await f.sync.sync();
	assert.equal(f.contents.get(f.dailyPath), [
		"## Notes", "", "- [i] Earlier", "\t- [i] Nested", "- [i] Crosspoint Sync:",
		"\t- [i] [[Books/One|One]] (new book)", "\t- [i] [[Books/Two|Two]] (new book)",
		"", "## Journal", "Keep this.", "",
	].join("\n"));
});

test("empty and missing Notes sections get one separating blank line and no leading padding", async () => {
	const entry = "- [i] Crosspoint Sync:\n\t- [i] [[Books/One|One]] (new book)";
	for (const [input, expected] of [
		["", "## Notes\n\n" + entry + "\n"],
		["## Notes\n\n\n", "## Notes\n\n" + entry + "\n"],
		["## Notes\n\n\n## Journal\nKeep this.\n", "## Notes\n\n" + entry + "\n\n## Journal\nKeep this.\n"],
	]) {
		const f = fixture([reading("one", "One")]);
		f.contents.set(f.dailyPath, input);
		await f.sync.sync();
		assert.equal(f.contents.get(f.dailyPath), expected);
	}
});

test("later syncs append repeated book updates to one daily block, without moving nearby notes", async () => {
	const book = reading("one", "One");
	const f = fixture([book]);
	await f.sync.sync();
	f.contents.set(f.dailyPath, f.contents.get(f.dailyPath).replace("\n\n## Journal", "\n- [i] Later note\n\n## Journal"));
	book.page_count = 456;
	await f.sync.sync();
	assert.equal(f.contents.get(f.dailyPath), [
		"## Notes", "", "- [i] Existing note", "- [i] Crosspoint Sync:",
		"\t- [i] [[Books/One|One]] (new book)", "\t- [i] [[Books/One|One]] (metadata updated)",
		"- [i] Later note", "", "## Journal", "Keep this.", "",
	].join("\n"));
	const before = f.contents.get(f.dailyPath);
	await f.sync.sync();
	assert.equal(f.contents.get(f.dailyPath), before);
});

test("existing inline and multiline summaries consolidate in chronological order", () => {
	const before = [
		"## Notes", "", "- [i] Crosspoint sync: [[One]] (metadata updated)",
		"- [i] Unrelated note", "- [i] Crosspoint sync:", "\t- [i] [[Two]] (+1 clipping)",
		"", "## Journal", "- [i] Crosspoint sync: leave this alone", "",
	].join("\n");
	const incoming = "- [i] Crosspoint Sync:\n\t- [i] [[One]] (marked read)";
	assert.equal(mergeDailySummary(before, "Notes", incoming), [
		"## Notes", "", "- [i] Crosspoint Sync:", "\t- [i] [[One]] (metadata updated)",
		"\t- [i] [[Two]] (+1 clipping)", "\t- [i] [[One]] (marked read)", "- [i] Unrelated note",
		"", "## Journal", "- [i] Crosspoint sync: leave this alone", "",
	].join("\n"));
});

test("summary merging respects code fences, the configured section and CRLF line endings", () => {
	const fence = String.fromCharCode(96).repeat(3);
	const before = [
		"## Notes", "- [i] Crosspoint sync: other section", "## Reading updates", "",
		fence + "markdown", "## Fake heading", "- [i] Crosspoint sync: example", fence,
		"- [i] Crosspoint Sync:", "\t- [i] [[One]] (metadata updated)", "", "## Journal", "",
	].join("\r\n");
	const incoming = "- [i] Crosspoint Sync:\n\t- [i] [[One]] (marked read)";
	assert.equal(mergeDailySummary(before, "Reading updates", incoming), before.replace(
		"\t- [i] [[One]] (metadata updated)",
		"\t- [i] [[One]] (metadata updated)\r\n\t- [i] [[One]] (marked read)",
	));
});
