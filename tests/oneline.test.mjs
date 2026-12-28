import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { moment, momentPath, momentExport } from "./fixtures/obsidian-moment.mjs";

const { outputFiles } = await build({
	external: [momentPath],
	stdin: {
		contents: 'export * from "./src/oneline/parser"; export * from "./src/oneline/resolver"; export * from "./src/oneline/renderer"; export * from "./src/oneline/review"; export * from "./src/oneline/extractor"; export { Element } from "obsidian"; export * from "./src/weeks";',
		resolveDir: process.cwd(), loader: "ts",
	},
	bundle: true, write: false, format: "esm", platform: "node",
	plugins: [{
		name: "mock-obsidian",
		setup(build) {
			build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mock" }));
			build.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: [momentExport,
				'export class Element {',
				' children = []; dataset = {}; attributes = {}; open = false;',
				' constructor(tag = "div", options = {}) { this.tag = tag; this.className = options.cls ?? ""; this.textContent = options.text ?? ""; }',
				' createEl(tag, options) { const child = new Element(tag, options); child.parentElement = this; this.children.push(child); return child; }',
				' createDiv(options) { return this.createEl("div", options); }',
				' createSpan(options) { return this.createEl("span", options); }',
				' setAttribute(name, value) { this.attributes[name] = value; }',
				' empty() { this.children = []; }',
				' get ownerDocument() { return { createElement: tag => new Element(tag) }; }',
				' get childNodes() { return this.children; }',
				' replaceChildren(...children) { this.children = children; children.forEach(child => child.parentElement = this); }',
				' closest(selector) { return this.className.split(" ").includes(selector.slice(1)) ? this : this.parentElement?.closest(selector) ?? null; }',
				' querySelectorAll(selector) { const [tag, cls] = selector.split("."); return this.children.flatMap(el => [...((!tag || el.tag === tag) && (!cls || el.className.split(" ").includes(cls)) ? [el] : []), ...el.querySelectorAll(selector)]); }',
				'}',
				'export class Component { children = []; cleanup = []; addChild(child) { this.children.push(child); return child; } removeChild(child) { child.unload(); this.children = this.children.filter(c => c !== child); } registerEvent(cleanup) { this.cleanup.push(cleanup); } unload() { this.onunload?.(); this.children.forEach(c => c.unload()); this.children = []; this.cleanup.splice(0).forEach(fn => fn()); } }',
				'export class MarkdownRenderChild extends Component { constructor(el) { super(); this.containerEl = el; } }',
				'export const MarkdownRenderer = { render: async (_app, text, el, path, owner) => { owner.addChild(new Component()); el.textContent = text; el.sourcePath = path; } };',
			].join("\n") }));
		},
	}],
});
const { parseBlockConfig, resolveAnchorDate, resolveReviewFiles, resolveDayFiles, resolveWeekFiles, resolveReviewTree, weekOf, extractSection, OneLineBlock, Element } = await import(
	"data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64")
);

const settings = { dailyNotesFolder: "Journal/Daily", weeklyNotesFolder: "Journal/Weekly", monthlyNotesFolder: "Journal/Monthly", defaultLimit: 5, defaultSection: "One Line", showTitle: true, defaultDayTitle: "On this day", defaultWeekTitle: "This week" };

function fixture(frontmatter = {}) {
	const files = new Map();
	const listeners = new Map();
	const app = {
		vault: {
			getFileByPath: path => files.get(path) ?? null,
			getMarkdownFiles: () => [...files.values()],
			cachedRead: async file => file.content,
			on: (name, callback) => { listeners.set(name, callback); return () => listeners.delete(name); },
		},
		metadataCache: { getFileCache: () => ({ frontmatter }) },
	};
	function add(path, content = "## One Line\nA **good** day with [[Friends]].") {
		const file = { path, name: path.split("/").pop(), content };
		files.set(path, file);
		return file;
	}
	return { app, add, listeners };
}

test("accepts all four periods and rejects missing or unsupported periods", () => {
	for (const period of ["day", "week", "month", "year"]) assert.equal(parseBlockConfig("period: " + period).period, period);
	for (const source of ["", "period: quarter"]) assert.throws(() => parseBlockConfig(source), /month.*year/);
});

test("review anchors honor overrides, frontmatter, and monthly/yearly filenames in local time", () => {
	const oldTZ = process.env.TZ;
	try {
		process.env.TZ = "America/Los_Angeles";
		const f = fixture({ date: "2025-07-05" });
		f.add("Review.md", "");
		for (const [path, config, expected] of [
			["Review.md", { period: "month", date: "2024-03-01" }, new Date(2024, 2, 1)],
			["Review.md", { period: "year" }, new Date(2025, 6, 5)],
			["Journal/Monthly/2024-02.md", { period: "month" }, new Date(2024, 1, 1)],
			["Journal/Yearly/2024.md", { period: "year" }, new Date(2024, 0, 1)],
		]) assert.equal(resolveAnchorDate(f.app, path, config).getTime(), expected.getTime());
		assert.equal(resolveAnchorDate(f.app, "2024-13.md", { period: "month" }), null);
		assert.equal(resolveAnchorDate(f.app, "Unknown.md", { period: "year" }), null);
	} finally {
		if (oldTZ === undefined) delete process.env.TZ;
		else process.env.TZ = oldTZ;
	}
});

test("reviews include complete months and years, leap days, and no adjacent or invalid dates", () => {
	const f = fixture();
	for (let year = 2023; year <= 2025; year++) {
		for (const date = new Date(year, 0, 1); date.getFullYear() === year; date.setDate(date.getDate() + 1)) {
			const stem = [year, String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
			f.add("Journal/Daily/" + stem + ".md");
		}
	}
	for (const path of ["Other/2024-02-01.md", "Journal/Daily-other/2024-02-01.md", "Journal/Daily/2024-02-30.md", "Journal/Daily/2024-02-01-copy.md", "Journal/Daily/2024-02.md"]) f.add(path);
	for (const [period, date, count, first, last] of [
		["month", "2024-02-15", 29, "2024-02-01.md", "2024-02-29.md"],
		["month", "2023-02-15", 28, "2023-02-01.md", "2023-02-28.md"],
		["month", "2024-12-15", 31, "2024-12-01.md", "2024-12-31.md"],
		["year", "2024-06-15", 366, "2024-01-01.md", "2024-12-31.md"],
		["year", "2023-06-15", 365, "2023-01-01.md", "2023-12-31.md"],
	]) {
		const files = resolveReviewFiles(f.app, settings, "Review.md", { period, date, limit: 1 });
		assert.equal(files.length, count);
		assert.equal(files[0].name, first);
		assert.equal(files.at(-1).name, last);
	}
});

test("day keeps historical results and its limit; week stays within the locale week", () => {
	const f = fixture();
	for (const date of ["2022-01-01", "2023-01-01", "2024-01-01", "2024-12-29", "2024-12-30", "2025-01-01", "2025-01-05", "2025-01-06"]) f.add("Journal/Daily/" + date + ".md");
	assert.deepEqual(resolveDayFiles(f.app, settings, "2025-01-01.md", { period: "day", limit: 2 }).map(f => f.name), ["2024-01-01.md", "2023-01-01.md"]);
	assert.deepEqual(resolveWeekFiles(f.app, settings, "2025-01-01.md", { period: "week" }).map(f => f.name), ["2024-12-29.md", "2024-12-30.md", "2025-01-01.md"]);
});

function text(el) { return el.textContent + el.children.map(text).join(""); }

const query = "```oneline\nperiod: week\n```";

test("extracts written summaries while ignoring absent sections and query-only sections", () => {
	for (const content of ["## Other\nNo summary.", "## One Line\n\n## Next\nOther text.", "## One Line\n" + query, "## One Line\n~~~oneline\nperiod: week\n~~~"]) {
		assert.deepEqual(extractSection(content, "One Line"), []);
	}
	assert.deepEqual(extractSection("## One Line\nBefore.\n" + query + "\nAfter.\n## Next\nOther text.", "One Line"), ["Before.", "After."]);
	assert.deepEqual(extractSection("```md\n## One Line\nFake summary.\n```\n## One Line\nReal summary.", "One Line"), ["Real summary."]);
	assert.deepEqual(extractSection("## One Line\n```text\n# Literal heading\n```\nAfter.", "One Line"), ["```text", "# Literal heading", "```", "After."]);
	assert.deepEqual(extractSection("## One Line\n````oneline\n# ignored\n```\nperiod: week\n````\nAfter.", "One Line"), ["After."]);
});

test("month review handles written, missing, query-only, and absent weekly summaries", async () => {
	const f = fixture();
	for (const day of [29, 20, 12, 5, 4, 1]) f.add("Journal/Daily/2024-02-" + String(day).padStart(2, "0") + ".md");
	f.add("Journal/Weekly/2024-W05.md", "## One Line\nA **good** week with [[Friends]].\n" + query);
	f.add("Journal/Weekly/2024-W06.md", "## Other\nNo summary.");
	f.add("Journal/Weekly/2024-W07.md", "## One Line\n" + query);
	f.add("Journal/Weekly/2024-W08.md", "## One Line\n");
	f.add("Journal/Daily/2024-02-19.md", "## One Line\n\n## Other\nNot an entry.");
	const tree = await resolveReviewTree(f.app, settings, "2024-02.md", { period: "month" });
	assert.deepEqual(tree.map(node => node.lines), [["A **good** week with [[Friends]]."], [], [], [], []]);
	assert.deepEqual(tree.map(node => node.children.length), [1, 2, 1, 1, 1]);
	assert.equal(tree.at(-1).file, null);
	const el = new Element();
	await new OneLineBlock(f.app, settings, "period: month", el, { sourcePath: "2024-02.md" }).onload();
	assert.ok(el.querySelectorAll("details").every(el => !el.open));
	assert.equal(el.querySelectorAll(".ol-block__summary-missing").length, 4);
	assert.equal(el.querySelectorAll(".ol-block__title")[0].textContent, "February 2024");
	const summary = el.querySelectorAll("summary")[0];
	assert.equal(summary.querySelectorAll("a")[0].attributes["data-href"], "Journal/Weekly/2024-W05.md");
	assert.equal(summary.querySelectorAll(".ol-block__entry-body")[0].textContent, "A **good** week with [[Friends]].");
	assert.equal(summary.querySelectorAll(".ol-block__entry-body")[0].sourcePath, "Journal/Weekly/2024-W05.md");
	assert.ok(!text(el).includes("period: week"));
	const daily = el.querySelectorAll(".ol-block__entry")[0];
	assert.equal(daily.querySelectorAll("a")[0].attributes["data-href"], "Journal/Daily/2024-02-01.md");
	assert.equal(daily.querySelectorAll(".ol-block__entry-body")[0].sourcePath, "Journal/Daily/2024-02-01.md");
});

test("year review nests month summaries, weekly summaries, and daily entries, all collapsed", async () => {
	const f = fixture();
	f.add("Journal/Monthly/2024-02.md", "## One Line\nFebruary summary.");
	f.add("Journal/Weekly/2024-W06.md", "## One Line\nWeek six summary.");
	f.add("Journal/Daily/2024-02-05.md");
	f.add("Journal/Daily/2024-04-01.md");
	const el = new Element();
	await new OneLineBlock(f.app, settings, "period: year\nshowtitle: false", el, { sourcePath: "2024.md" }).onload();
	const groups = el.querySelectorAll("details");
	assert.deepEqual(groups.map(el => el.dataset.group), ["2024-02", "2024-02/2024-W06", "2024-04", "2024-04/2024-W14"]);
	assert.ok(groups.every(el => !el.open));
	assert.equal(groups[0].children[0].querySelectorAll(".ol-block__entry-body")[0].textContent, "February summary.");
	assert.equal(groups[1].children[0].querySelectorAll(".ol-block__entry-body")[0].textContent, "Week six summary.");
	assert.equal(groups[0].querySelectorAll("details")[0], groups[1]);
	assert.equal(groups[1].querySelectorAll(".ol-block__entry").length, 1);
	assert.equal(el.querySelectorAll(".ol-block__title").length, 0);
	el.querySelectorAll("button")[0].onclick();
	assert.ok(groups.every(el => el.open));
	el.querySelectorAll("button")[1].onclick();
	assert.ok(groups.every(el => !el.open));
	groups[0].open = true;
	groups[1].open = true;
	await f.listeners.get("modify")();
	assert.deepEqual(el.querySelectorAll("details").map(el => el.open), [true, true, false, false]);
	f.add("Journal/Weekly/2024-W14.md", "## One Line\nNew summary.");
	await f.listeners.get("create")();
	assert.ok(text(el).includes("New summary."));
});

test("review notes without children remain visible, including summaries and query-only notes", async () => {
	for (const content of ["## Other\nNo summary.", "## One Line\n" + query, "## One Line\nWritten summary."]) {
		const f = fixture();
		f.add("Journal/Monthly/2024-02.md", content);
		f.add("Journal/Weekly/2024-W15.md", content);
		const tree = await resolveReviewTree(f.app, settings, "2024.md", { period: "year" });
		assert.deepEqual(tree.map(node => node.key), ["2024-02", "2024-04"]);
		assert.equal(tree[0].children.length, 0);
		assert.equal(tree[1].children[0].children.length, 0);
		assert.equal(tree[0].lines.length, content.includes("Written") ? 1 : 0);
	}
});

test("spanning weeks appear in both months with clipped days, including locale week-year boundaries", async () => {
	const f = fixture();
	for (const date of ["2023-12-31", "2024-01-01", "2024-01-31", "2024-02-01", "2024-12-30", "2025-01-01"]) f.add("Journal/Daily/" + date + ".md");
	f.add("Journal/Weekly/2024-W05.md", "## One Line\nSpanning summary.");
	f.add("Journal/Weekly/2025-W01.md", "## One Line\nNext week-year.");
	let reads = 0;
	const cachedRead = f.app.vault.cachedRead;
	f.app.vault.cachedRead = file => { if (file.name === "2024-W05.md") reads++; return cachedRead(file); };
	const tree = await resolveReviewTree(f.app, settings, "2024.md", { period: "year" });
	const janWeek = tree[0].children.find(node => node.key.endsWith("2024-W05"));
	const febWeek = tree[1].children[0];
	assert.deepEqual(janWeek.lines, febWeek.lines);
	assert.notEqual(janWeek.key, febWeek.key);
	assert.deepEqual(janWeek.children.map(day => day.key), ["2024-01-31"]);
	assert.deepEqual(febWeek.children.map(day => day.key), ["2024-02-01"]);
	assert.equal(tree.at(-1).children.at(-1).file.name, "2025-W01.md");
	assert.equal(reads, 1);
	const dates = tree.flatMap(month => month.children.flatMap(week => week.children.map(day => day.key)));
	assert.deepEqual(dates, ["2024-01-01", "2024-01-31", "2024-02-01", "2024-12-30"]);
});

test("custom folders and sections apply to every level", async () => {
	const f = fixture();
	f.add("Reviews/Months/2024-02.md", "## Recap\nMonthly.");
	f.add("Reviews/Weeks/2024-W06.md", "## Recap\nWeekly.");
	f.add("Reviews/Days/2024-02-05.md", "## Recap\nDaily.");
	const tree = await resolveReviewTree(f.app, { ...settings, dailyNotesFolder: "Reviews/Days", weeklyNotesFolder: "Reviews/Weeks/", monthlyNotesFolder: "Reviews/Months" }, "Review.md", { period: "year", date: "2024-01-01", section: "Recap" });
	assert.deepEqual(tree[0].lines, ["Monthly."]);
	assert.deepEqual(tree[0].children[0].lines, ["Weekly."]);
	assert.deepEqual(tree[0].children[0].children[0].lines, ["Daily."]);
});

test("Locale week keys stay correct through daylight-saving changes and year boundaries", () => {
	const oldTZ = process.env.TZ;
	try {
		process.env.TZ = "America/Los_Angeles";
		for (const [date, key] of [[new Date(2026, 2, 8), "2026-W11"], [new Date(2026, 2, 9), "2026-W11"], [new Date(2021, 0, 1), "2021-W01"], [new Date(2024, 11, 30), "2025-W01"], [new Date(2026, 11, 28), "2027-W01"]]) assert.equal(weekOf(date), key);
	} finally {
		if (oldTZ === undefined) delete process.env.TZ;
		else process.env.TZ = oldTZ;
	}
});

test("weekly filenames, daily filtering and review groups all follow locale boundaries", async () => {
	const locale = moment.locale();
	try {
		const f = fixture();
		for (const date of ["2026-12-26", "2026-12-27", "2026-12-28", "2027-01-02", "2027-01-03"]) f.add("Journal/Daily/" + date + ".md");
		const weekly = f.add("Journal/Weekly/2027-W01.md", "## One Line\nNew year.");
		moment.locale("en");
		assert.equal(resolveAnchorDate(f.app, weekly.path, { period: "week" }).getTime(), new Date(2026, 11, 27).getTime());
		assert.deepEqual(resolveWeekFiles(f.app, settings, weekly.path, { period: "week" }).map(file => file.name), ["2026-12-27.md", "2026-12-28.md", "2027-01-02.md"]);
		const december = await resolveReviewTree(f.app, settings, "2026-12.md", { period: "month" });
		assert.equal(december.at(-1).file, weekly);
		assert.deepEqual(december.at(-1).children.map(day => day.key), ["2026-12-27", "2026-12-28"]);
		const january = await resolveReviewTree(f.app, settings, "2027-01.md", { period: "month" });
		assert.equal(january[0].file, weekly);
		assert.deepEqual(january[0].children.map(day => day.key), ["2027-01-02"]);
		moment.locale("en-gb");
		assert.equal(resolveAnchorDate(f.app, weekly.path, { period: "week" }).getTime(), new Date(2027, 0, 4).getTime());
		assert.deepEqual(resolveWeekFiles(f.app, settings, "2026-12-28.md", { period: "week" }).map(file => file.name), ["2026-12-28.md", "2027-01-02.md", "2027-01-03.md"]);
		assert.equal(resolveAnchorDate(f.app, "2027-W54.md", { period: "week" }), null);
	} finally { moment.locale(locale); }
});

test("empty reviews show a message without empty groups or controls", async () => {
	const f = fixture();
	f.add("Journal/Daily/2024-01-01.md", "## Other\nNo journal entry.");
	const el = new Element();
	await new OneLineBlock(f.app, settings, "period: year", el, { sourcePath: "2024.md" }).onload();
	assert.equal(el.querySelectorAll(".ol-block__empty")[0].textContent, "No entries found.");
	assert.equal(el.querySelectorAll("details").length, 0);
	assert.equal(el.querySelectorAll("button").length, 0);
});

test("a day query inside One Line renders only historical prose, excluding both queries", async () => {
	const f = fixture();
	const source = "## One Line\n\n```oneline\nperiod: day\n```\n";
	f.add("Journal/Daily/2026-12-01.md", source);
	f.add("Journal/Daily/2025-12-01.md", source + "Historical summary.\n## Other\nNot included.");
	const el = new Element();
	await new OneLineBlock(f.app, settings, "period: day", el, { sourcePath: "Journal/Daily/2026-12-01.md" }).onload();
	assert.equal(el.querySelectorAll(".ol-block__entry").length, 1);
	assert.equal(el.querySelectorAll(".ol-block__entry-body")[0].textContent, "Historical summary.");
	assert.ok(!text(el).includes("period: day"));
});

test("removing a block during a pending read leaves no rendered content or listeners", async () => {
	const f = fixture();
	f.add("Journal/Daily/2025-12-01.md");
	let finishRead;
	f.app.vault.cachedRead = () => new Promise(resolve => { finishRead = resolve; });
	const el = new Element();
	const block = new OneLineBlock(f.app, settings, "period: day", el, { sourcePath: "2026-12-01.md" });
	const loading = block.onload();
	block.unload();
	finishRead("## One Line\nHistorical summary.");
	await loading;
	assert.equal(f.listeners.size, 0);
	assert.equal(el.children.length, 0);
	assert.equal(block.children.length, 0);
});

test("refreshes release old Markdown components instead of accumulating them", async () => {
	const f = fixture();
	f.add("Journal/Daily/2025-12-01.md");
	const block = new OneLineBlock(f.app, settings, "period: day", new Element(), { sourcePath: "2026-12-01.md" });
	await block.onload();
	const initialChildren = block.children.length;
	for (let i = 0; i < 5; i++) await f.listeners.get("modify")();
	assert.equal(block.children.length, initialChildren);
	block.unload();
	assert.equal(f.listeners.size, 0);
});

test("queries encountered inside rendered entries cannot start another One Line block", async () => {
	const f = fixture();
	f.add("Journal/Daily/2025-12-01.md");
	const entry = new Element("div", { cls: "ol-block__entry-body" });
	const el = entry.createDiv();
	await new OneLineBlock(f.app, settings, "period: day", el, { sourcePath: "2026-12-01.md" }).onload();
	assert.equal(el.children.length, 0);
	assert.equal(f.listeners.size, 0);
});
