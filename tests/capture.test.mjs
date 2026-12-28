import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { momentPath, momentExport } from "./fixtures/obsidian-moment.mjs";

const { outputFiles } = await build({
	external: [momentPath],
	stdin: {
		contents: 'export { QuickCaptureModal } from "./src/capture/modal"; export { appendToSection } from "./src/capture/inserter"; export { notices } from "obsidian";',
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
				contents: momentExport + `
					class Element {
						children = [];
						events = {};
						disabled = false;
						constructor(options = {}) { this.textContent = options.text; this.className = options.cls; }
						createDiv(options) { return this.createEl("div", options); }
						createEl(tag, options) { const el = new Element(options); el.tag = tag; this.appendChild(el); return el; }
						appendChild(el) { this.children.push(el); }
						addClass(name) { this.className = name; }
						addEventListener(name, callback, capture) { this.events[name] = { callback, capture }; }
						setText(text) { this.textContent = text; }
						querySelectorAll() { return []; }
						empty() { this.children = []; }
					}
					export class Modal {
						constructor(app) { this.app = app; this.contentEl = new Element(); this.titleEl = new Element(); this.modalEl = new Element(); }
						close() { this.closed = true; this.onClose(); }
					}
					export class MarkdownView {
						file = null;
						saves = 0;
						value = "";
						cleanup = [];
						constructor(leaf) {
							this.leaf = leaf;
							this.app = leaf.app;
							this.containerEl = new Element();
							this.editor = {
								getValue: () => this.value,
								setValue: value => { this.value = value; this.requestSave(); },
								focus: () => { this.focused = true; },
							};
						}
						load() { this.loaded = true; }
						unload() { this.unloaded = true; for (const fn of this.cleanup) fn(); }
						register(fn) { this.cleanup.push(fn); }
						registerDomEvent(el, name, fn) { el.addEventListener(name, fn); }
						async setState(state) { this.state = state; }
						getMode() { return this.state.mode; }
						setViewData(value) { this.value = value; this.initialized = true; }
						async save() { this.saves++; }
					}
					export class Component { load() {} unload() {} }
					export const MarkdownRenderer = { render: async () => {} };
					export const notices = [];
					export class Notice { constructor(message) { notices.push(message); } }
				`,
			}));
		},
	}],
});
const { QuickCaptureModal, appendToSection, notices } = await import(
	`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
);

async function fixture(submit) {
	const previous = globalThis.activeWindow;
	globalThis.activeWindow = { setTimeout, clearTimeout };
	const previousEditor = { file: { path: "Existing.md" } };
	const app = { workspace: { activeEditor: previousEditor, getMostRecentLeaf: () => leaf } };
	const leaf = { app, view: previousEditor };
	const modal = new QuickCaptureModal(app, {}, submit);
	await modal.onOpen();
	return {
		modal,
		editor: modal.captureEditor,
		app,
		previousEditor,
		close() {
			if (!modal.closed) modal.close();
			if (previous === undefined) delete globalThis.activeWindow;
			else globalThis.activeWindow = previous;
		},
	};
}

test("keeps native Markdown drafts fileless, uses Live Preview, and unloads on cancel", async () => {
	const submitted = [];
	const f = await fixture((...args) => { submitted.push(args); });
	try {
		assert.deepEqual(f.editor.state, { mode: "source", source: false });
		assert.equal(f.editor.initialized, true);
		f.editor.editor.setValue("i **Draft** with [[A note]]");
		await f.editor.save();
		assert.equal(f.editor.saves, 0);
		assert.equal(f.editor.file, null);
		f.modal.close();
		assert.equal(f.editor.unloaded, true);
		assert.deepEqual(submitted, []);
	} finally { f.close(); }
});

test("routes native formatting commands to the draft and restores the previous editor on close", async () => {
	const f = await fixture(async () => {});
	try {
		f.editor.containerEl.events.focusin.callback();
		assert.equal(f.app.workspace.activeEditor.editor, f.editor.editor);
		assert.equal(f.app.workspace.activeEditor.file, null);
		assert.equal(f.app.workspace.activeEditor.getMode(), "source");
		f.modal.close();
		assert.equal(f.app.workspace.activeEditor, f.previousEditor);
	} finally { f.close(); }
});

test("submits Markdown, multiline content, prefixes and the selected date unchanged", async () => {
	for (const [input, storedChar, text] of [
		["t **Task** [[Note|Alias]]\ncontinuation", " ", "**Task** [[Note|Alias]]\ncontinuation"],
		["1 My *one-line* entry", "1", "My *one-line* entry"],
		['q A quotation', '"', "A quotation"],
		["An unprefixed note", "i", "An unprefixed note"],
	]) {
		const submitted = [];
		const f = await fixture(async (...args) => { submitted.push(args); });
		try {
			f.editor.editor.setValue(input);
			f.modal.dateInput.value = "2026-10-21";
			await f.modal.submit();
			assert.deepEqual(submitted, [[storedChar, text, "2026-10-21"]]);
			assert.equal(f.modal.closed, true);
		} finally { f.close(); }
	}
});

test("leaves plain Enter to the editor and suggestions; modifier Enter submits once", async () => {
	let calls = 0;
	let finish;
	const f = await fixture(() => { calls++; return new Promise(resolve => { finish = resolve; }); });
	try {
		f.editor.editor.setValue("i A note");
		const listener = f.modal.contentEl.children[0].events.keydown;
		assert.equal(listener.capture, true);
		let prevented = false;
		const event = { key: "Enter", preventDefault() { prevented = true; }, stopPropagation() {} };
		listener.callback(event);
		assert.equal(prevented, false);
		assert.equal(calls, 0);
		listener.callback({ ...event, ctrlKey: true });
		listener.callback({ ...event, metaKey: true });
		assert.equal(prevented, true);
		assert.equal(calls, 1);
		finish();
		await Promise.resolve();
		assert.equal(f.modal.closed, true);
	} finally { f.close(); }
});

test("retains the draft and reports submission failures", async () => {
	const f = await fixture(async () => { throw new Error("Read-only destination"); });
	const previous = console.error;
	console.error = () => {};
	try {
		f.editor.editor.setValue("i Keep [[this draft]]");
		await f.modal.submit();
		assert.equal(f.modal.closed, undefined);
		assert.equal(f.editor.editor.getValue(), "i Keep [[this draft]]");
		assert.equal(f.modal.addButton.disabled, false);
		assert.match(notices.at(-1), /Could not save capture: Read-only destination/);
	} finally {
		console.error = previous;
		f.close();
	}
});

async function captureOneLine(content, text) {
	let saved;
	await appendToSection({ vault: { read: async () => content, modify: async (_file, value) => { saved = value; } } }, { path: "Daily.md" }, "One Line", text, true);
	return saved;
}

test("One Line capture appends before the query and preserves the query and following content", async () => {
	const query = "```oneline\nperiod: day\n\n\n# Keep this spacing\n```\n\nFollowing text.\n\n## Journal\nOther content.\n";
	const first = await captureOneLine("## One Line\n\nExisting text.\n\n\n" + query, "New **entry**.\nContinued.");
	assert.equal(first, "## One Line\n\nExisting text.\nNew **entry**. Continued.\n\n" + query);
	assert.equal(await captureOneLine(first, "Another entry."), "## One Line\n\nExisting text.\nNew **entry**. Continued.\nAnother entry.\n\n" + query);
});

test("One Line capture handles a query-only section with either fence marker", async () => {
	for (const fence of ["```", "~~~~"]) {
		const query = fence + "oneline\nperiod: day\n" + fence;
		for (const gap of ["", "\n\n"]) {
			assert.equal(await captureOneLine("## One Line\n" + gap + query, "First entry."), "## One Line\n\nFirst entry.\n\n" + query);
		}
	}
});

test("One Line capture without a query still appends normally and ignores queries in another section", async () => {
	const other = "## On this day\n\n```oneline\nperiod: day\n```\n";
	assert.equal(await captureOneLine("## One Line\n\nExisting text.\n\n" + other, "New entry."), "## One Line\n\nExisting text.\nNew entry.\n\n" + other);
});

test("One Line capture checks its tagged journal task in the same write as the entry", async () => {
	for (const section of ["", "## One Line\n\nOld entry.\n", "## One Line\n\n```oneline\nperiod: day\n```\n"]) {
		const content = "## Todo\n\n- [ ] One Line Journal #private\n- [ ] Another task\n\n" + section;
		let writes = 0;
		let saved;
		const app = { vault: { read: async () => content, modify: async (_file, value) => { saved = value; writes++; } } };
		await appendToSection(app, { path: "Selected-date.md" }, "One Line", "New entry.", true);
		assert.equal(writes, 1);
		assert.ok(saved.includes("- [x] One Line Journal #private\n- [ ] Another task"));
		assert.ok(saved.includes("New entry."));
		if (section.includes("```oneline")) assert.ok(saved.includes("New entry.\n\n```oneline"));
	}
});

test("journal completion is limited to the configured Todo section and a matching unchecked task", async () => {
	const content = [
		"## Checklist", "", "```md", "- [ ] One Line Journal", "```",
		"<!--", "- [ ] One Line Journal", "-->",
		"- [x] One Line Journal #private", "- [-] One Line Journal",
		"- [ ] One Line Journal research", "- [ ] Write One Line Journal",
		"### Daily habits", "- [ ] One Line Journal #private",
		"## Elsewhere", "- [ ] One Line Journal", "## One Line", "",
	].join("\n");
	let saved;
	const app = { vault: { read: async () => content, modify: async (_file, value) => { saved = value; } } };
	await appendToSection(app, { path: "Selected-date.md" }, "One Line", "New entry.", true, "Checklist");
	assert.ok(saved.startsWith(content.slice(0, content.indexOf("## One Line")).replace("### Daily habits\n- [ ]", "### Daily habits\n- [x]")));
});

test("missing or already completed journal tasks are left alone, as are non-One-Line captures", async () => {
	for (const prefix of ["", "## Todo\n- [x] One Line Journal #private\n", "## Todo\n- [ ] Another task\n"]) {
		const saved = await captureOneLine(prefix + "## One Line\n", "New entry.");
		assert.ok(saved.startsWith(prefix + "## One Line\n"));
		assert.equal(saved.includes("[ ] One Line Journal"), false);
	}
	const content = "## Todo\n- [ ] One Line Journal\n\n## Notes\n";
	let saved;
	await appendToSection({ vault: { read: async () => content, modify: async (_file, value) => { saved = value; } } }, { path: "Daily.md" }, "Notes", "- [i] A note");
	assert.ok(saved.includes("- [ ] One Line Journal"));
});
