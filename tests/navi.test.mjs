import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
	entryPoints: ["src/navi/model.ts"], bundle: true, write: false, format: "esm", platform: "node",
	plugins: [{ name: "mock-obsidian", setup(build) {
		build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mock" }));
		build.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: [
			'export const parseYaml = text => text.trim() ? JSON.parse(text) : null;',
			'export const parseLinktext = text => { const i = text.indexOf("#"); return i < 0 ? { path: text, subpath: "" } : { path: text.slice(0, i), subpath: text.slice(i) }; };',
		].join("\n") }));
	} }],
});
const { parseNaviConfig, propertyLinks, resolveNavi } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

function fixture() {
	const notes = new Map();
	const add = (path, frontmatter = {}) => {
		const file = { path, basename: path.split("/").pop().replace(/\.md$/, "") };
		notes.set(path, { file, frontmatter });
		return file;
	};
	const app = {
		vault: { getFileByPath: path => notes.get(path)?.file, getMarkdownFiles: () => [...notes.values()].map(note => note.file) },
		metadataCache: {
			getFileCache: file => notes.get(file.path),
			getFirstLinkpathDest(path, source) {
				const target = path.endsWith(".md") ? path : path + ".md";
				return notes.get(target)?.file ?? notes.get(source.slice(0, source.lastIndexOf("/") + 1) + target)?.file
					?? [...notes.values()].find(note => note.file.basename === path)?.file;
			},
		},
	};
	return { app, add, notes };
}

test("navigation defaults are opt-in and invalid options are reported", () => {
	assert.deepEqual(parseNaviConfig(""), { related: false, children: false });
	assert.deepEqual(parseNaviConfig('{"related":true,"children":false}'), { related: true, children: false });
	for (const value of [[], false, 1, { related: "true" }, { children: null }, { unknown: true }])
		assert.throws(() => parseNaviConfig(JSON.stringify(value)));
});

test("links preserve aliases, subpaths, order and unresolved destinations while deduplicating targets", () => {
	const { app, add } = fixture();
	add("Journal/Current.md");
	add("Journal/Parent.md", { title: "Parent title" });
	const links = propertyLinks(app, ["[[Parent|This Week]]", "[[Journal/Parent.md|Duplicate]]", "[[Parent#Goals|Goals]]", "[[Future|Next Day]]", null, 42, ""], "Journal/Current.md");
	assert.deepEqual(links, [
		{ href: "Journal/Parent.md", title: "This Week", missing: false },
		{ href: "Journal/Parent.md#Goals", title: "Goals", missing: false },
		{ href: "Future", title: "Next Day", missing: true },
	]);
	assert.equal(propertyLinks(app, "[[Parent]]", "Journal/Current.md")[0].title, "Parent title");
	assert.equal(propertyLinks(app, "[[#Goals]]", "Journal/Current.md")[0].href, "Journal/Current.md#Goals");
});

test("children resolve multiple parents relative to the child, exclude descendants and self, and sort naturally", () => {
	const { app, add } = fixture();
	add("Projects/Parent.md", { up: "[[Parent]]", related: ["[[Other]]", "[[Future]]"] });
	add("Projects/Child 10.md", { up: ["[[Other]]", "[[Parent#Section|Parent project]]"] });
	add("Projects/Child 2.md", { up: "[[Parent]]" });
	add("Projects/Grandchild.md", { up: "[[Child 2]]" });
	add("Elsewhere/Parent.md");
	add("Elsewhere/Unrelated.md", { up: "[[Parent]]" });
	add("Projects/Other.md");
	const data = resolveNavi(app, "Projects/Parent.md", { children: true, related: true });
	assert.deepEqual(data.children.map(link => link.href), ["Projects/Child 2.md", "Projects/Child 10.md"]);
	assert.equal(data.related.length, 2);
	app.vault.getMarkdownFiles = () => { throw Error("Should not scan children when disabled"); };
	assert.deepEqual(resolveNavi(app, "Projects/Parent.md", { children: false, related: false }).children, []);
	assert.deepEqual(resolveNavi(app, "Projects/Parent.md", { children: false, related: false }).related, []);
});

test("renamed, deleted and reparented notes are reflected on the next resolution", () => {
	const { app, add, notes } = fixture();
	add("Parent.md");
	add("Child.md", { up: "[[Parent]]" });
	const resolve = () => resolveNavi(app, "Parent.md", { children: true, related: false }).children.map(link => link.href);
	assert.deepEqual(resolve(), ["Child.md"]);
	notes.delete("Child.md");
	add("Renamed.md", { up: "[[Parent]]" });
	assert.deepEqual(resolve(), ["Renamed.md"]);
	notes.get("Renamed.md").frontmatter.up = "[[Elsewhere]]";
	assert.deepEqual(resolve(), []);
});
