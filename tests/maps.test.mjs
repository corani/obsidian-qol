import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";

const { outputFiles } = await build({
	stdin: { contents: 'export * from "./src/maps/model"; export * from "./src/maps/index"; export * from "./src/maps/search"; export * from "./src/maps/actions"; export { readNote, renderTemplate } from "./src/crosspoint/model"; export { setHandler } from "obsidian";', resolveDir: process.cwd(), loader: "ts" },
	bundle: true, write: false, format: "esm", platform: "node",
	plugins: [{ name: "mock-obsidian", setup(build) {
		build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mock" }));
		build.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: `
			export function parseYaml(source) {
				if (!source.trim()) return null;
				try { return JSON.parse(source); } catch {}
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
			export const stringifyYaml = JSON.stringify;
			export class Component { registerEvent() {} }
			export class TFile {}
			let handler;
			export const setHandler = value => { handler = value; };
			export const requestUrl = params => handler(params);
		` }));
	} }],
});
const api = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
const { coordinates, locationLinks, geoLinks, parseMapConfig, mapBlock, geoLink, placeName, updateNote, readNote, LocationIndex, PlaceSearch, setHandler, saveNote, createPlace } = api;
const note = (properties, body = "\n# Place\n") => "---\n" + JSON.stringify(properties) + "\n---\n" + body;

test("coordinates accept vault formats and reject malformed or out-of-range values", () => {
	for (const value of ["39.8, 116.3", [39.8, 116.3], ["39.8", "116.3"], "geo:39.8,116.3"]) assert.deepEqual(coordinates(value), [39.8, 116.3]);
	for (const value of [null, [true, 1], [null, 1], [91, 0], [0, -181], [NaN, 1], [Infinity, 0], [0], [1, 2, 3], ["", ""], ["[[Beijing]]", "[[Huizhou]]"]]) assert.equal(coordinates(value), null);
	assert.deepEqual(coordinates([0, 0]), [0, 0]);
	assert.deepEqual(locationLinks(["[[Beijing]]", "[[Huizhou|City]]", 42, "bad"]), ["Beijing", "Huizhou"]);
});

test("geo links exclude properties, fenced code, inline code and comments", () => {
	const body = ["---", 'alias: "[hidden](geo:1,2)"', "---", "[Home](geo:39.8,116.3)", "```md", "[hidden](geo:1,2)", "```", "~~~", "[hidden](geo:1,2)", "~~~", "`[hidden](geo:1,2)`", "<!-- [hidden](geo:1,2) -->", "<!--", "[hidden](geo:1,2)", "-->", "[Second](geo:-1,-2) [Invalid](geo:100,200)"];
	assert.deepEqual(geoLinks(body.join("\n")), [{ label: "Home", coordinates: [39.8, 116.3], line: 3 }, { label: "Second", coordinates: [-1, -2], line: 15 }]);
});

test("map options validate the two queries and round-trip selected viewport", () => {
	assert.deepEqual(parseMapConfig(""), { center: undefined, zoom: undefined, height: 320, query: "$filename$" });
	for (const config of [{ query: "folder:Places" }, { zoom: 20 }, { zoom: 3.5 }, { height: 100 }, { center: [91, 1] }, { provider: "osm" }]) assert.throws(() => parseMapConfig(JSON.stringify(config)));
	const block = mapBlock([39.875353003, 116.346395015], 13, "");
	assert.deepEqual(parseMapConfig(block.split("\n").slice(1, -1).join("\n")), { center: [39.875353, 116.346395], zoom: 13, height: 320, query: "" });
});

test("inserting only a map preserves frontmatter byte for byte; replacing location replaces linked lists", () => {
	const source = note({ location: ["[[Beijing]]", "[[Huizhou]]"], aliases: ["Home"], updated: "old" }, "\nMy writing\n");
	const block = mapBlock([1, 2], 10, "$filename$");
	assert.equal(updateNote(source, undefined, { text: block, from: source.length, to: source.length }), source + block);
	const replaced = readNote(updateNote(source, [3, 4], undefined, "new"));
	assert.deepEqual(replaced.properties, { location: [3, 4], aliases: ["Home"], updated: "new" });
	assert.equal(replaced.body, "\nMy writing\n");
	assert.throws(() => updateNote(source, undefined, { text: block, from: 3, to: 3 }), /note body/);
});

test("index resolves linked locations recursively, deduplicates cycles, and handles updates and deletions", async () => {
	const files = ["Weekly", "Beijing", "Huizhou"].map(basename => ({ basename, path: basename + ".md", extension: "md" }));
	const bodies = new Map([["Weekly.md", note({ location: ["[[Beijing]]", "[[Huizhou]]"] })], ["Beijing.md", note({ location: [1, 2], sticker: "1f3e0" })], ["Huizhou.md", note({ location: "[[Weekly]]" }, "[Stop](geo:3,4)")]]);
	const events = {};
	const app = { vault: { getMarkdownFiles: () => files, cachedRead: async file => bodies.get(file.path), on: (name, callback) => { events[name] = callback; } }, metadataCache: { on: (name, callback) => { events[name] = callback; }, getFirstLinkpathDest: link => files.find(file => file.basename === link) } };
	const index = new LocationIndex(app);
	index.onload();
	await index.ready;
	assert.deepEqual(index.forFile("Weekly.md").map(p => p.coordinates), [[1, 2], [3, 4]]);
	assert.equal(index.all().length, 2);
	bodies.set("Beijing.md", note({ location: "5,6" }));
	events.changed(files[1]);
	await new Promise(resolve => setTimeout(resolve, 0));
	assert.deepEqual(index.forFile("Weekly.md")[0].coordinates, [5, 6]);
	events.delete(files[1]);
	assert.equal(index.forFile("Weekly.md").length, 1);
	index.onunload();
});

test("search validates results, caches repeated queries, serializes requests and handles rate limits", async () => {
	const calls = [];
	setHandler(async params => {
		calls.push({ at: Date.now(), params });
		return { status: 200, json: [{ display_name: "Beijing, China", lat: "39.9", lon: "116.4" }, { display_name: "invalid", lat: 100, lon: 0 }] };
	});
	const search = new PlaceSearch();
	const results = await Promise.all([search.search("Beijing"), search.search(" beijing "), search.search("Huizhou")]);
	assert.equal(calls.length, 2);
	assert.ok(calls[1].at - calls[0].at >= 1000);
	assert.equal(results[0].length, 1);
	assert.deepEqual(results[0], results[1]);
	assert.match(calls[0].params.headers["User-Agent"], /Obsidian-QOL/);
	assert.equal(new URL(calls[0].params.url).searchParams.get("q"), "Beijing");
	await search.search("1,2");
	assert.equal(calls.length, 2);
	search.dispose();
	assert.deepEqual(await search.search("Tokyo"), []);
	setHandler(async () => ({ status: 429 }));
	await assert.rejects(new PlaceSearch().search("test"), /busy/);
});

test("save refuses concurrent edits and removed targets", async () => {
	const file = { path: "Test.md" };
	let content = "new content";
	const plugin = { settings: { utilities: { timestampFormat: "YYYY-MM-DD" } }, app: { vault: { getFileByPath: () => file, process: async (_file, callback) => { content = callback(content); } } } };
	await assert.rejects(saveNote(plugin, file, "original", [1, 2]), /changed/);
	assert.equal(content, "new content");
	plugin.app.vault.getFileByPath = () => null;
	await assert.rejects(saveNote(plugin, file, content, [1, 2]), /removed/);
});

test("create uses typed template values, creates folders, and refuses collisions", async () => {
	const template = await readFile("tests/fixtures/maps/QOL-Place.md", "utf8");
	const files = new Map([["templates/QOL-Place.md", template]]);
	const plugin = { settings: { maps: { folder: "Places/New", template: "templates/QOL-Place.md" }, utilities: { timestampFormat: "YYYY-MM-DD HH:mm" } }, app: { vault: {
		getAbstractFileByPath: path => files.has(path), getFileByPath: path => files.has(path) ? path : null, read: async path => files.get(path),
		createFolder: async path => files.set(path, ""), create: async (path, content) => { files.set(path, content); return { path }; },
	} } };
	const file = await createPlace(plugin, "Beijing: 北京", [39.9, 116.4]);
	assert.equal(file.path, "Places/New/Beijing 北京.md");
	const { properties, body } = readNote(files.get(file.path));
	assert.deepEqual(properties.location, [39.9, 116.4]);
	assert.deepEqual(properties.aliases, ["Beijing: 北京"]);
	assert.match(body, /# Beijing: 北京/);
	assert.ok(files.has("Places/New"));
	await assert.rejects(createPlace(plugin, "Beijing: 北京", [1, 2]), /already exists/);
	assert.throws(() => placeName("CON"), /valid place name/);
	assert.equal(geoLink("[a]", [1, 2]), "[a](geo:1,2)");
});
