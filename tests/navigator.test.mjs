import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
	stdin: {
		contents: 'export { NavigatorView } from "./src/navigator/view"; export * from "./src/navigator/actions"; export { TFile, TFolder, Menu } from "obsidian";',
		resolveDir: process.cwd(),
		loader: "ts",
	},
	bundle: true,
	write: false,
	format: "esm",
	platform: "node",
	plugins: [{
		name: "mock-obsidian",
		setup(build) {
			build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "mock" }));
			build.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
				contents: `
					export class ItemView {
						constructor(leaf) {
							this.app = leaf.app;
							this.containerEl = new HTMLElement();
							this.contentEl = this.containerEl.createDiv();
						}
						async open(parent) {
							parent.appendChild(this.containerEl);
							await this.onOpen();
						}
					}
					export class TFile {
						constructor(path) { this.path = path; this.name = path.split("/").at(-1); this.basename = this.name.replace(/\\.md$/, ""); this.extension = "md"; }
					}
					export class TFolder {
						constructor(path, children = []) { this.path = path; this.name = path; this.children = children; }
					}
					export class Menu {
						items = [];
						addSeparator() { return this; }
						addItem(callback) {
							const item = { setTitle(title) { this.title = title; return this; }, setIcon() { return this; }, setDisabled() { return this; }, setWarning() { return this; }, onClick(callback) { this.click = callback; return this; } };
							callback(item); this.items.push(item); return this;
						}
						showAtMouseEvent() { Menu.last = this; }
					}
					export class Modal {}
					export class Notice {}
					export const setIcon = () => {};
				`,
			}));
		},
	}],
});
const { NavigatorView, TFile, TFolder, Menu, createEntry, renameEntry, copyEntry, searchFolder, entryName } = await import(
	`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
);

class Element {
	children = [];
	dataset = {};
	events = {};
	ownerDocument = { activeElement: null };
	scrollTop = 0;
	offsetHeight = 28;
	classes = new Set();
	classList = {
		add: (...names) => names.forEach(name => this.classes.add(name)),
		remove: (...names) => names.forEach(name => this.classes.delete(name)),
		contains: name => this.classes.has(name),
	};
	constructor(options = {}) { this.textContent = options.text; this.className = options.cls; }
	appendChild(child) { this.children.push(child); }
	createDiv(options) { return this.createEl("div", options); }
	createSpan(options) { return this.createEl("span", options); }
	createEl(_tag, options) { const child = new Element(options); this.appendChild(child); return child; }
	addClass(name) { this.className = name; }
	empty() { this.children = []; }
	setAttribute() {}
	addEventListener(name, callback) { this.events[name] = callback; }
	getBoundingClientRect() { return { top: 0 }; }
}

function fixture(order = []) {
	const folderNote = new TFile("Brain/Brain.md");
	const note = new TFile("Loose.md");
	const folder = new TFolder("Brain");
	const root = new TFolder("/", [note, folder]);
	for (const file of root.children) file.parent = root;
	const opened = [];
	const saved = [];
	const edited = [];
	const app = {
		vault: {
			getRoot: () => root,
			getAbstractFileByPath: path => root.children.find(file => file.path === path),
		},
		workspace: { getLeaf: () => ({ openFile: async file => { opened.push(file.path); } }), trigger: (_event, menu) => menu.addItem(item => item.setTitle("Move folder to...").onClick(() => {})) },
		fileManager: { promptForDeletion: async file => { edited.push(`delete:${file.path}`); return false; } },
	};
	const plugin = {
		settings: { navigator: { hiddenPaths: [], expanded: [] }, stickers: { enabled: true } },
		stickers: {
			folderNote: file => file === folder ? folderNote : null,
			navigationOrder: () => order,
			rawSticker: () => null,
			createSticker: (_document, path, _raw, cls) => {
				const icon = new Element({ cls });
				icon.addEventListener("click", event => {
					event.stopImmediatePropagation();
					edited.push(path);
				});
				return icon;
			},
			saveNavigationOrder: async (parent, entries) => { saved.push({ parent: parent.path, names: entries.map(file => file.name) }); },
			scheduleRefresh() {},
		},
	};
	return { view: new NavigatorView({ app }, plugin), opened, saved, edited, root };
}

test("loads Navigator through the host lifecycle, follows mixed parent order and opens notes", async () => {
	globalThis.HTMLElement = Element;
	try {
		const { view, opened } = fixture(["Loose.md", "Brain"]);
		const parent = new Element();
		await view.open(parent);
		assert.equal(parent.children[0], view.containerEl);
		const tree = view.contentEl.children[1];
		assert.equal(tree.children.length, 2);
		const folderRow = tree.children[1].children[0];
		const noteRow = tree.children[0].children[0];
		assert.equal(noteRow.dataset.qolPath, "Loose.md");
		folderRow.events.click({ ctrlKey: false, metaKey: false });
		noteRow.events.click({ ctrlKey: false, metaKey: false });
		assert.deepEqual(opened, ["Brain/Brain.md", "Loose.md"]);
	} finally {
		delete globalThis.HTMLElement;
	}
});

test("default note and folder icons set stickers instead of opening their rows", async () => {
	globalThis.HTMLElement = Element;
	try {
		const { view, opened, edited } = fixture();
		await view.open(new Element());
		const tree = view.contentEl.children[1];
		for (const item of tree.children) {
			const row = item.children[0];
			let stopped = false;
			row.children[1].events.click({ stopImmediatePropagation() { stopped = true; } });
			if (!stopped) row.events.click({ ctrlKey: false, metaKey: false });
		}
		assert.deepEqual(edited, ["Brain", "Loose.md"]);
		assert.deepEqual(opened, []);
	} finally {
		delete globalThis.HTMLElement;
	}
});

test("dragging files shows the before/after indicator, defers redraws and saves only the parent order", async () => {
	globalThis.HTMLElement = Element;
	globalThis.Node = Element;
	try {
		const { view, saved } = fixture();
		await view.open(new Element());
		const tree = view.contentEl.children[1];
		const folderRow = tree.children[0].children[0];
		const noteRow = tree.children[1].children[0];
		const data = new Map();
		const transfer = {
			types: ["application/x-qol-navigator"],
			setData: (key, value) => data.set(key, value),
			getData: key => data.get(key),
		};
		const event = { dataTransfer: transfer, preventDefault() {}, stopPropagation() {}, clientY: 2 };
		assert.equal(noteRow.draggable, true);
		noteRow.events.dragstart(event);
		view.refresh();
		assert.equal(view.contentEl.children[1], tree);
		folderRow.events.dragover(event);
		assert.equal(folderRow.classList.contains("qol-nav-drop-before"), true);
		folderRow.events.dragover({ ...event, clientY: 25 });
		assert.equal(folderRow.classList.contains("qol-nav-drop-before"), false);
		assert.equal(folderRow.classList.contains("qol-nav-drop-after"), true);
		folderRow.events.dragleave({ relatedTarget: null });
		assert.equal(folderRow.classList.contains("qol-nav-drop-after"), false);
		folderRow.events.dragover(event);
		folderRow.events.drop(event);
		await new Promise(setImmediate);
		assert.deepEqual(saved, [{ parent: "/", names: ["Loose.md", "Brain"] }]);
		assert.equal(folderRow.classList.contains("qol-nav-drop-before"), false);
		assert.notEqual(view.contentEl.children[1], tree);
	} finally {
		delete globalThis.HTMLElement;
		delete globalThis.Node;
	}
});

test("folder menus add file operations alongside contributed actions and use native delete confirmation", async () => {
	globalThis.HTMLElement = Element;
	try {
		const { view, edited } = fixture();
		await view.open(new Element());
		const [folder, file] = view.contentEl.children[1].children.map(item => item.children[0]);
		folder.events.contextmenu({ preventDefault() {} });
		const titles = Menu.last.items.map(item => item.title);
		for (const title of ["New note", "New folder", "New canvas", "New base", "Make a copy", "Search in folder", "Move folder to...", "Open folder note", "Move up", "Move down", "Rename...", "Delete"])
			assert.equal(titles.filter(value => value === title).length, 1, title);
		Menu.last.items.find(item => item.title === "Delete").click();
		await new Promise(setImmediate);
		assert.deepEqual(edited, ["delete:Brain"]);
		file.events.contextmenu({ preventDefault() {} });
		assert.equal(Menu.last.items.some(item => item.title.startsWith("New ") || item.title === "Search in folder"), false);
		for (const title of ["Make a copy", "Rename...", "Delete"]) assert.ok(Menu.last.items.some(item => item.title === title));
	} finally { delete globalThis.HTMLElement; }
});

function actionFixture() {
	const root = new TFolder("/");
	const folder = new TFolder("Books"); folder.parent = root;
	const files = new Map([[root.path, root], [folder.path, folder]]);
	const calls = [];
	const app = {
		vault: {
			getAbstractFileByPath: path => files.get(path),
			create: async (path, content) => { const file = new TFile(path); files.set(path, file); calls.push(["create", path, content]); return file; },
			createFolder: async path => { const file = new TFolder(path); files.set(path, file); calls.push(["folder", path]); return file; },
			copy: async (file, path) => { calls.push(["copy", file.path, path]); return file; },
		},
		fileManager: { renameFile: async (file, path) => { calls.push(["rename", file.path, path]); } },
	};
	return { app, root, folder, files, calls };
}

test("new entries stay inside the selected folder, preserve explicit extensions, and initialize canvas and base", async () => {
	const { app, root, folder, calls } = actionFixture();
	await createEntry(app, folder, "Novel", "md");
	await createEntry(app, folder, "Sketch.canvas", "canvas");
	await createEntry(app, folder, "Library", "base");
	await createEntry(app, folder, "Series", "folder");
	await createEntry(app, root, "Root note", "md");
	assert.deepEqual(calls, [["create", "Books/Novel.md", ""], ["create", "Books/Sketch.canvas", '{"nodes":[],"edges":[]}'], ["create", "Books/Library.base", "views:\n  - type: table\n    name: Table\n"], ["folder", "Books/Series"], ["create", "Root note.md", ""]]);
	await assert.rejects(createEntry(app, folder, "Novel.md", "md"), /already exists/);
	for (const name of ["", ".", "..", "../Outside", "A/B", "A\\B", "A.", "A:B", "A?B", "A\x00B"]) assert.throws(() => entryName(name));
	assert.equal(entryName(" New name "), "New name");
});

test("rename uses the link-aware file manager and copy chooses a free sibling name for notes and folders", async () => {
	const { app, root, folder, files, calls } = actionFixture();
	const file = new TFile("Books/Novel.md"); file.parent = folder; files.set(file.path, file);
	await renameEntry(app, file, "Renamed");
	await renameEntry(app, folder, "Library");
	assert.deepEqual(calls, [["rename", "Books/Novel.md", "Books/Renamed.md"], ["rename", "Books", "Library"]]);
	files.set("Books/Renamed.md", new TFile("Books/Renamed.md"));
	await assert.rejects(renameEntry(app, file, "Renamed"), /already exists/);
	files.set("Books/Novel copy.md", new TFile("Books/Novel copy.md"));
	files.set("Books/Novel copy 1.md", new TFile("Books/Novel copy 1.md"));
	await copyEntry(app, file);
	await copyEntry(app, folder);
	assert.deepEqual(calls.slice(2), [["copy", "Books/Novel.md", "Books/Novel copy 2.md"], ["copy", "Books", "Books copy"]]);
	await assert.rejects(renameEntry(app, root, "Other"), /vault root/);
	await assert.rejects(copyEntry(app, root), /vault root/);
	files.delete(file.path);
	await assert.rejects(renameEntry(app, file, "Gone"), /no longer exists/);
	files.delete(folder.path);
	await assert.rejects(createEntry(app, folder, "Gone", "md"), /no longer exists/);
});

test("folder search reuses the search leaf with a quoted descendant path", async () => {
	const { app, folder } = actionFixture();
	const states = [];
	const leaf = { setViewState: async state => states.push(state) };
	app.workspace = { getLeavesOfType: type => type === "search" ? [leaf] : [], revealLeaf: async target => assert.equal(target, leaf) };
	await searchFolder(app, folder);
	assert.deepEqual(states, [{ type: "search", state: { query: 'path:"Books/"' } }]);
});
