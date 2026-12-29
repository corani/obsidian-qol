import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
	stdin: { contents: 'export * from "./src/quotes/model"; export * from "./src/quotes/index"; export { TFile } from "obsidian";', resolveDir: process.cwd(), loader: "ts" },
	bundle: true, write: false, format: "esm", platform: "node",
	plugins: [{ name: "mock-obsidian", setup(build) {
		build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mock" }));
		build.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: `
			export const parseYaml = text => text.trim() ? JSON.parse(text) : null;
			export const stringifyYaml = JSON.stringify;
			export class Component { registerEvent() {} }
			export class TFile {}
			export const getAllTags = cache => [...(cache.frontmatter?.tags ?? []), ...(cache.tags ?? []).map(t => t.tag)];
		` }));
	} }],
});
const { parseQuoteConfig, matchesQuoteTags, quoteHash, selectQuote, extractQuoteCallout, updateQuoteBlock, quoteSource, QuoteIndex, TFile } = await import(
	"data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
const fence = "```";
const block = source => fence + "qol-quote\n" + (source ? source + "\n" : "") + fence;

test("quote options validate tags and optional pinned names", () => {
	assert.deepEqual(parseQuoteConfig(""), { filter: [], quote: undefined });
	assert.deepEqual(parseQuoteConfig(JSON.stringify({ filter: ["#Work", " life "], quote: " [[Quotes/A]] " })), { filter: ["work", "life"], quote: "[[Quotes/A]]" });
	for (const value of [[], false, 3, { filter: "work" }, { filter: [null] }, { filter: ["#"] }, { quote: 4 }, { folder: "Quotes" }]) assert.throws(() => parseQuoteConfig(JSON.stringify(value)));
});

test("tag filters match any tag and include descendant tags", () => {
	assert.equal(matchesQuoteTags(["#work/software"], ["life", "work"]), true);
	assert.equal(matchesQuoteTags(["WORK"], ["#work"]), true);
	assert.equal(matchesQuoteTags(["workflow"], ["work"]), false);
	assert.equal(matchesQuoteTags([], ["work"]), false);
	assert.equal(matchesQuoteTags([], []), true);
});

test("selection is deterministic, independent of input order, and uses hash modulo sorted candidates", () => {
	assert.equal(quoteHash("hello"), 0x4f9f2cab);
	const quotes = ["B", "A", "C"].map(name => ({ path: "Quotes/" + name + ".md", tags: [name === "A" ? "work" : "life"], markdown: ">[!quote]\n>" + name }));
	const expected = [...quotes].sort((a, b) => a.path < b.path ? -1 : 1)[quoteHash("2026-12-29.md") % 3];
	assert.equal(selectQuote(quotes, "2026-12-29.md", []), expected);
	assert.equal(selectQuote([...quotes].reverse(), "2026-12-29.md", []), expected);
	assert.equal(selectQuote(quotes, "2026-12-29.md", ["missing", "work"]).path, "Quotes/A.md");
	assert.equal(selectQuote(quotes, "2026-12-29.md", ["missing"]), undefined);
	const extra = { path: "Quotes/0.md", tags: [], markdown: ">[!quote]\n>New" };
	const sorted = [extra, ...quotes].sort((a, b) => a.path < b.path ? -1 : 1);
	assert.equal(selectQuote([...quotes, extra], "2026-12-29.md", []), sorted[quoteHash("2026-12-29.md") % 4]);
});

test("extracts the original multiline quote callout and author links, omitting commentary", () => {
	const quote = ">[!quote]\n>First line with [[Somewhere|a link]].\n>Second line.\n>\n>-- [[Author]]";
	const content = "---\ntype: quote\n---\n\n# Quote\n\n" + quote + "\n\nSome discussion.\n\n>[!quote]\n>Another quote";
	assert.equal(extractQuoteCallout(content), quote);
	assert.equal(extractQuoteCallout("> [!QUOTE]- A title\n> Words\n>\n> Attribution\n"), "> [!QUOTE]- A title\n> Words\n>\n> Attribution");
	assert.equal(extractQuoteCallout("# Quote\nOnly prose."), undefined);
	assert.equal(extractQuoteCallout(">[!quote]\n>\n"), undefined);
});

test("does not select callout examples in fences, frontmatter or comments", () => {
	const hidden = ">[!quote]\n>Hidden";
	for (const source of [fence + "md\n" + hidden + "\n" + fence, "~~~md\n" + hidden + "\n~~~", "<!--\n" + hidden + "\n-->", "%%\n" + hidden + "\n%%", "---\nexample: |\n  " + hidden.replaceAll("\n", "\n  ") + "\n---"]) {
		assert.equal(extractQuoteCallout(source + "\n\n>[!quote]\n>Visible"), ">[!quote]\n>Visible");
	}
	assert.equal(extractQuoteCallout(fence + "html\n<!--\n" + hidden + "\n" + fence + "\n>[!quote]\n>Visible"), ">[!quote]\n>Visible");
	assert.equal(extractQuoteCallout(fence + "md\n" + fence + "md\n" + hidden + "\n" + fence + "\n>[!quote]\n>Visible"), ">[!quote]\n>Visible");
});

test("pinning targets the selected identical block and preserves the rest of the note", () => {
	const source = JSON.stringify({ filter: ["work", "life"] });
	const before = "# Note\n" + block(source) + "\nBetween\n" + block(source) + "\nAfter\n";
	const pinned = updateQuoteBlock(before, source, { lineStart: 5, lineEnd: 7 }, "Quotes/A.md");
	const expected = "# Note\n" + block(source) + "\nBetween\n" + block(JSON.stringify({ filter: ["work", "life"], quote: "Quotes/A" })) + "\nAfter\n";
	assert.equal(pinned, expected);
	const pinnedSource = quoteSource(source, "Quotes/A.md");
	assert.equal(updateQuoteBlock(pinned, pinnedSource, { lineStart: 5, lineEnd: 7 }), before);
	assert.throws(() => updateQuoteBlock(before, source, { lineStart: 0, lineEnd: 8 }, "Quotes/A.md"), /could not be located/);
});

test("pinning refuses changed blocks and ignores nested examples in other fences", () => {
	const content = block(JSON.stringify({ filter: ["changed"] }));
	assert.throws(() => updateQuoteBlock(content, "", { lineStart: 0, lineEnd: 2 }, "Quotes/A.md"), /changed/);
	const example = fence + "`md\n" + block("") + "\n" + fence + "`";
	assert.throws(() => updateQuoteBlock(example, "", { lineStart: 0, lineEnd: 3 }, "Quotes/A.md"), /could not be located/);
});

test("pinning supports empty blocks, CRLF, and blockquote prefixes", () => {
	const before = "intro\r\n> " + fence + "qol-quote\r\n> " + fence + "\r\noutro";
	const pinned = updateQuoteBlock(before, "", { lineStart: 1, lineEnd: 2 }, "Quotes/A.md");
	assert.equal(pinned, "intro\r\n> " + fence + "qol-quote\r\n> " + JSON.stringify({ quote: "Quotes/A" }) + "\r\n> " + fence + "\r\noutro");
	assert.equal(updateQuoteBlock(pinned, JSON.stringify({ quote: "Quotes/A" }), { lineStart: 1, lineEnd: 3 }), before);
});

test("quote index includes only valid quote notes and refreshes tags, deletions, and pinned lookups", async () => {
	const files = ["A", "B", "C"].map(name => Object.assign(new TFile(), { path: "Quotes/" + name + ".md", name: name + ".md", extension: "md" }));
	const cache = new Map(files.map(file => [file.path, { frontmatter: { type: "quote", tags: ["work"] }, tags: [{ tag: "#inline" }] }]));
	const bodies = new Map([[files[0].path, ">[!quote]\n>A"], [files[1].path, "No callout"], [files[2].path, ">[!quote]\n>C"]]);
	cache.get(files[2].path).frontmatter.type = "book";
	const events = {};
	const app = { vault: { getMarkdownFiles: () => files, cachedRead: async file => bodies.get(file.path), on: (name, callback) => { events[name] = callback; } }, metadataCache: {
		on: (name, callback) => { events[name] = callback; }, getFileCache: file => cache.get(file.path),
		getFirstLinkpathDest: name => files.find(file => [file.path, file.path.slice(0, -3), file.name.slice(0, -3)].includes(name)),
	} };
	const index = new QuoteIndex(app);
	index.onload(); await index.ready;
	assert.equal(index.all().length, 1);
	assert.deepEqual(index.all()[0].tags, ["work", "#inline"]);
	assert.equal(index.resolve("[[Quotes/A]]", "Note.md").path, files[0].path);
	assert.equal(index.resolve("Quotes/B", "Note.md"), undefined);
	cache.get(files[0].path).frontmatter.tags = ["life"];
	events.changed(files[0]); await new Promise(resolve => setTimeout(resolve, 0));
	assert.deepEqual(index.all()[0].tags, ["life", "#inline"]);
	events.delete(files[0]);
	assert.equal(index.all().length, 0);
	index.onunload();
});
