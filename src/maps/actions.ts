import type { TFile } from "obsidian";
import type QolPlugin from "../main";
import { readNote, writeNote, renderTemplate, timestamp } from "../crosspoint/model";
import { placeName } from "./model";
import type { Coordinates } from "./model";

export function updateNote(content: string, point?: Coordinates, insertion?: { text: string; from: number; to: number }, now = timestamp(new Date())): string {
	let next = content;
	if (insertion) {
		if (insertion.from < 0 || insertion.to < insertion.from || insertion.to > content.length) throw new Error("The insertion position is no longer valid.");
		const bodyStart = content.length - readNote(content).body.length;
		if (insertion.from < bodyStart) throw new Error("Place the cursor in the note body before inserting a map or link.");
		next = content.slice(0, insertion.from) + insertion.text + content.slice(insertion.to);
	}
	if (point) {
		const note = readNote(next);
		note.properties.location = point.map(value => +value.toFixed(7));
		note.properties.updated = now;
		next = writeNote(note.properties, note.body);
	}
	return next;
}

export async function saveNote(plugin: QolPlugin, file: TFile, original: string, point?: Coordinates, insertion?: { text: string; from: number; to: number }): Promise<void> {
	if (plugin.app.vault.getFileByPath(file.path) !== file) throw new Error("The target note was removed. Reopen search.");
	await plugin.app.vault.process(file, current => {
		if (current !== original) throw new Error("The note changed while search was open. Reopen search before saving.");
		return updateNote(current, point, insertion, timestamp(new Date(), plugin.settings.utilities.timestampFormat));
	});
}

export async function createPlace(plugin: QolPlugin, label: string, point: Coordinates): Promise<TFile> {
	const title = label.trim();
	const folder = plugin.settings.maps.folder.trim().replace(/\/+$/, "");
	if (!folder || /[\\:*?"<>|]/.test(folder) || folder.split("/").some(part => !part || part === "." || part === "..")) throw new Error("Set a valid Places folder in Maps settings.");
	const path = folder + "/" + placeName(title) + ".md";
	if (plugin.app.vault.getAbstractFileByPath(path)) throw new Error("A note with that name already exists. Choose another name or open the existing place.");
	const templatePath = plugin.settings.maps.template;
	const template = plugin.app.vault.getFileByPath(templatePath.endsWith(".md") ? templatePath : templatePath + ".md");
	if (!template) throw new Error("Missing place template: " + templatePath);
	const now = new Date();
	const content = renderTemplate(await plugin.app.vault.read(template), {
		title, aliases: [title], location: point.map(v => +v.toFixed(7)), date: timestamp(now, "YYYY-MM-DD"),
		created: timestamp(now, plugin.settings.utilities.timestampFormat), updated: timestamp(now, plugin.settings.utilities.timestampFormat),
	});
	let current = "";
	for (const part of folder.split("/")) {
		current += (current ? "/" : "") + part;
		if (!plugin.app.vault.getAbstractFileByPath(current)) await plugin.app.vault.createFolder(current);
	}
	return plugin.app.vault.create(path, content);
}
