import { Modal, TFile, TFolder } from "obsidian";
import type { App, TAbstractFile } from "obsidian";

export function childPath(folder: TFolder, name: string): string { return folder.path === "/" ? name : `${folder.path}/${name}`; }

export function entryName(value: string): string {
	const name = value.trim();
	if (!name || name === "." || name === ".." || /[\\/:*?"<>|\x00-\x1f]/.test(name) || /[. ]$/.test(name)) throw new Error("Enter a name without path separators or special filename characters.");
	return name;
}

export function availableName(app: App, folder: TFolder, stem: string, extension = ""): string {
	let name = stem + extension;
	for (let i = 1; app.vault.getAbstractFileByPath(childPath(folder, name)); i++) name = `${stem} ${i}${extension}`;
	return name;
}

function requireEntry(app: App, file: TAbstractFile): void {
	if (app.vault.getAbstractFileByPath(file.path) !== file) throw new Error("This item no longer exists. Reopen the menu.");
}

export async function createEntry(app: App, folder: TFolder, name: string, kind: "md" | "folder" | "canvas" | "base"): Promise<TAbstractFile> {
	requireEntry(app, folder);
	let filename = entryName(name);
	if (kind !== "folder" && !filename.endsWith(`.${kind}`)) filename += `.${kind}`;
	const path = childPath(folder, filename);
	if (app.vault.getAbstractFileByPath(path)) throw new Error("An item with that name already exists.");
	return kind === "folder" ? app.vault.createFolder(path) : app.vault.create(path, kind === "canvas" ? '{"nodes":[],"edges":[]}' : kind === "base" ? "views:\n  - type: table\n    name: Table\n" : "");
}

export async function renameEntry(app: App, file: TAbstractFile, name: string): Promise<void> {
	requireEntry(app, file);
	if (!file.parent) throw new Error("Cannot rename the vault root.");
	let filename = entryName(name);
	if (file instanceof TFile && file.extension && !filename.endsWith(`.${file.extension}`)) filename += `.${file.extension}`;
	const path = childPath(file.parent, filename);
	if (path === file.path) return;
	if (app.vault.getAbstractFileByPath(path)) throw new Error("An item with that name already exists.");
	await app.fileManager.renameFile(file, path);
}

export async function copyEntry(app: App, file: TAbstractFile): Promise<TAbstractFile> {
	requireEntry(app, file);
	if (!file.parent) throw new Error("Cannot copy the vault root.");
	const extension = file instanceof TFile && file.extension ? `.${file.extension}` : "";
	const stem = (file instanceof TFile ? file.basename : file.name) + " copy";
	return app.vault.copy(file, childPath(file.parent, availableName(app, file.parent, stem, extension)));
}

export async function searchFolder(app: App, folder: TFolder): Promise<void> {
	requireEntry(app, folder);
	const leaf = app.workspace.getLeavesOfType("search")[0] ?? app.workspace.getLeftLeaf(false);
	if (!leaf) throw new Error("Could not open Search.");
	await leaf.setViewState({ type: "search", state: { query: `path:${JSON.stringify(folder.path + "/")}` } });
	await app.workspace.revealLeaf(leaf);
}

export class EntryNameModal extends Modal {
	constructor(app: App, private heading: string, private initial: string, private submit: (name: string) => Promise<void>) { super(app); }
	onOpen(): void {
		this.contentEl.createEl("h2", { text: this.heading });
		const form = this.contentEl.createEl("form");
		const input = form.createEl("input", { type: "text", value: this.initial, attr: { "aria-label": "Name", required: "true" } });
		input.style.width = "100%";
		const error = form.createDiv({ attr: { role: "alert" } });
		const buttons = form.createDiv({ cls: "qol-capture-buttons" });
		buttons.createEl("button", { text: "Cancel", attr: { type: "button" } }).addEventListener("click", () => this.close());
		const save = buttons.createEl("button", { text: this.heading === "Rename" ? "Rename" : "Create", cls: "mod-cta", attr: { type: "submit" } });
		let saving = false;
		form.addEventListener("submit", event => {
			event.preventDefault();
			if (saving) return;
			saving = true; save.disabled = true; error.empty();
			void this.submit(input.value).then(() => this.close()).catch(reason => {
				error.setText(reason instanceof Error ? reason.message : "Could not save the item.");
			}).finally(() => { saving = false; save.disabled = false; });
		});
		input.focus(); input.select();
	}
	onClose(): void { this.contentEl.empty(); }
}
