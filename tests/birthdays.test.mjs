import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { moment, momentPath, momentExport } from "./fixtures/obsidian-moment.mjs";

const { outputFiles } = await build({
	external: [momentPath],
	stdin: { contents: 'export * from "./src/birthdays/renderer"; export * from "./src/birthdays/resolver";', resolveDir: process.cwd(), loader: "ts" },
	bundle: true,
	write: false,
	format: "esm",
	platform: "node",
	plugins: [{
		name: "mock-obsidian",
		setup(build) {
			build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mock" }));
			build.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
				contents: momentExport + "export class MarkdownRenderChild { constructor(el) { this.containerEl = el; } }",
			}));
		},
	}],
});
const { BirthdaysBlock, resolveAnchorDate, resolvePersons } = await import(
	`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
);

class Element {
	children = [];
	classes = new Set();
	attributes = new Map();
	createEl(tag, options = {}) {
		const el = new Element();
		el.tag = tag;
		el.text = options.text;
		if (options.cls) el.addClass(options.cls);
		this.children.push(el);
		return el;
	}
	addClass(name) { this.classes.add(name); }
	setAttribute(key, value) { this.attributes.set(key, value); }
}

test("marks known and unknown death dates as deceased while retaining links and normal living rows", () => {
	const block = new BirthdaysBlock({}, {}, "", new Element(), {});
	const tbody = new Element();
	const base = {
		file: { path: "People/Person.md", basename: "Person" },
		born: new Date("1960-10-26"),
		died: null,
		diedUnknown: false,
	};
	for (const person of [
		{ ...base, died: new Date("2020-01-01") },
		{ ...base, diedUnknown: true },
		base,
	]) {
		block.renderRow(tbody, person, new Date("2026-10-26"), true);
	}
	assert.deepEqual(tbody.children.map(row => row.classes.has("birthdays-deceased")), [true, true, false]);
	assert.deepEqual(tbody.children.map(row => row.children[2].text), ["2020-01-01", "?", ""]);
	for (const row of tbody.children) {
		const link = row.children[0].children[0];
		assert.equal(link.classes.has("internal-link"), true);
		assert.equal(link.attributes.get("data-href"), base.file.path);
	}
});

test("birthday weeks use locale boundaries and keep bare dates local across years", () => {
	const locale = moment.locale();
	const timezone = process.env.TZ;
	try {
		process.env.TZ = "America/Los_Angeles";
		const files = ["12-26", "12-27", "12-28", "01-02", "01-03"].map(day => ({ path: "People/" + day + ".md", born: "1990-" + day }));
		const app = { vault: { getFileByPath: () => null, getMarkdownFiles: () => files }, metadataCache: { getFileCache: file => ({ frontmatter: { type: "person", born: file.born } }) } };
		const settings = { peopleFolder: "People", defaultLiving: false };
		for (const [language, expected] of [["en", ["01-02", "12-27", "12-28"]], ["en-gb", ["01-02", "01-03", "12-28"]]]) {
			moment.locale(language);
			assert.deepEqual(resolvePersons(app, settings, "2026-12-28.md", { period: "week" }).map(person => person.file.born.slice(5)), expected);
		}
		moment.locale("en");
		assert.equal(resolveAnchorDate(app, "2027-W01.md", { period: "week" }).getTime(), new Date(2026, 11, 27).getTime());
		for (const config of [{ period: "week" }, { period: "week", date: "2026-12-27" }]) {
			assert.deepEqual(resolvePersons(app, settings, "2026-12-27.md", config).map(person => person.file.born.slice(5)), ["01-02", "12-27", "12-28"]);
		}
	} finally {
		moment.locale(locale);
		if (timezone === undefined) delete process.env.TZ; else process.env.TZ = timezone;
	}
});
