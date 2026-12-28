import { Notice, Platform, TFile } from "obsidian";
import type QolPlugin from "../main";
import { getOrCreateDailyNote } from "../capture/inserter";
import { CrosspointClient } from "./client";
import { BookCollisionModal } from "./collision-modal";
import type { CollisionChoice } from "./collision-modal";
import { BOOK_ID, CURSOR, appendClippings, authorLinks, bookProperties, filename, mergeDailySummary, mergeNames,
	parseAuthors, readCursor, readNote, refreshBookBody, renderTemplate, stringList, summary,
	timestamp, wikiLink, writeNote } from "./model";
import type { Properties } from "./model";
import type { Book, CrosspointSettings, SyncResult } from "./types";

export class CrosspointSync {
	private running = false;
	private disposed = false;
	private status: HTMLElement | null = null;
	private notice: Notice | null = null;
	private collision: BookCollisionModal | null = null;

	constructor(private plugin: QolPlugin) {}

	dispose(): void {
		this.disposed = true;
		this.collision?.close();
		this.status?.remove();
		this.notice?.hide();
	}

	private progress(message: string): void {
		this.checkActive();
		if (Platform.isMobile) {
			if (!this.notice) this.notice = new Notice(message, 0);
			else this.notice.setMessage(message);
		} else {
			if (!this.status) this.status = this.plugin.addStatusBarItem();
			this.status.setText(message);
		}
	}

	private checkActive(): void { if (this.disposed) throw new Error("Crosspoint sync stopped because the plugin was unloaded."); }

	private client(settings: CrosspointSettings): CrosspointClient {
		if (!settings.secret) throw new Error("Select a Crosspoint password secret in settings.");
		return new CrosspointClient(settings, this.plugin.app.secretStorage.getSecret(settings.secret));
	}

	async testConnection(): Promise<void> {
		try {
			await this.client(this.plugin.settings.crosspoint).authenticate();
			new Notice("Crosspoint credentials validated.");
		} catch (error) { new Notice(error instanceof Error ? error.message : "Crosspoint connection failed.", 10000); }
	}

	async sync(activeFile?: TFile): Promise<void> {
		if (this.running) { new Notice("Crosspoint sync is already running."); return; }
		this.running = true;
		const results: SyncResult[] = [];
		const failures: string[] = [];
		const skipped: string[] = [];
		try {
			const settings = { ...this.plugin.settings.crosspoint };
			settings.folder = folderPath(settings.folder);
			const client = this.client(settings);
			this.progress("Crosspoint: fetching " + (activeFile ? "book" : "progress changes"));
			let index: TFile | undefined;
			let initialCursor = 0;
			let nextCursor = 0;
			let documents: string[];
			if (activeFile) {
				if (activeFile.parent?.path !== settings.folder) throw new Error("The active book must be in the configured Books folder.");
				const { properties } = readNote(await this.plugin.app.vault.read(activeFile));
				if (properties.type !== "book" || typeof properties[BOOK_ID] !== "string" || !properties[BOOK_ID]) throw new Error("Add crosspoint-sync-id to the active book note first.");
				documents = [properties[BOOK_ID] as string];
			} else {
				index = await this.folderNote(settings.folder);
				initialCursor = readCursor(readNote(await this.plugin.app.vault.read(index)).properties);
				const changes = await client.changes(initialCursor);
				documents = changes.documents;
				nextCursor = changes.cursor;
			}
			const books = documents.length ? await client.books() : [];
			const notes = await this.notes(settings.folder);
			for (let i = 0; i < documents.length; i++) {
				const id = documents[i];
				const book = books.find(item => item.document === id || item.aliases?.includes(id));
				try {
					if (!book) throw new Error("Book metadata was not returned by Crosspoint.");
					this.progress("Crosspoint: " + (i + 1) + "/" + documents.length + " books | " + (book.title || id));
					const candidates = notes.filter(note => note.properties.type === "book" &&
						[book.document, ...(book.aliases ?? [])].includes(String(note.properties[BOOK_ID] ?? "")));
					if (candidates.length > 1) throw new Error("Multiple notes have this Crosspoint ID.");
					if (activeFile && candidates[0]?.file.path !== activeFile.path) throw new Error("The active note's Crosspoint ID is ambiguous.");
					const result = await this.syncBook(settings, client, book, candidates[0]?.file, notes, !!activeFile);
					if (result) results.push(result);
					else skipped.push(book.title || id);
				} catch (error) {
					failures.push((book?.title || id) + ": " + (error instanceof Error ? error.message : "Sync failed."));
				}
			}
			this.checkActive();
			if (!activeFile) {
				const text = summary(results);
				if (text) {
					this.progress("Crosspoint: writing daily-note summary");
					await this.dailySummary(text);
				}
				if (!failures.length && !skipped.length && index) {
					await this.plugin.app.vault.process(index, content => {
						this.checkActive();
						const note = readNote(content);
						if (readCursor(note.properties) !== initialCursor) throw new Error("The global cursor changed during sync; retry.");
						if (initialCursor === nextCursor && note.properties[CURSOR] !== undefined) return content;
						note.properties[CURSOR] = nextCursor;
						this.dates(note.properties, index!);
						return writeNote(note.properties, note.body);
					});
				}
			}
		} catch (error) { failures.push(error instanceof Error ? error.message : "Crosspoint sync failed."); }
		finally {
			this.status?.remove(); this.status = null;
			this.notice?.hide(); this.notice = null;
			this.running = false;
		}
		if (this.disposed) return;
		const count = results.filter(result => result.changes.length).length;
		const clippings = results.reduce((total, result) => total + result.clippings, 0);
		const message = count ? "Crosspoint: " + count + " book" + (count === 1 ? "" : "s") + " updated, " + clippings + " new clipping" + (clippings === 1 ? "" : "s") + "." : failures.length || skipped.length ? "Crosspoint: no books updated." : "Crosspoint: already up to date.";
		const skippedMessage = skipped.length ? "\nSkipped: " + skipped.join(", ") + ". Global cursor retained; these books will be offered again next sync." : "";
		new Notice((failures.length ? message + "\n" + failures.join("\n") + (!activeFile ? "\nGlobal cursor retained; retry after fixing these errors." : "") : message) + skippedMessage, failures.length ? 0 : 5000);
	}

	private async notes(folder: string): Promise<Note[]> {
		const notes: Note[] = [];
		for (const file of this.plugin.app.vault.getMarkdownFiles()) {
			if (file.parent?.path === folder) notes.push({ file, ...readNote(await this.plugin.app.vault.read(file)) });
		}
		return notes;
	}

	private async syncBook(settings: CrosspointSettings, client: CrosspointClient, book: Book, file: TFile | undefined, notes: Note[], deep: boolean): Promise<SyncResult | null> {
		parseAuthors(book.author);
		let merging = false;
		let mergeContent: string | undefined;
		if (!file) {
			const collision = this.plugin.app.vault.getFileByPath(settings.folder + "/" + filename(book.title || book.document, book.document) + ".md");
			if (collision) {
				const content = await this.plugin.app.vault.read(collision);
				const existing = readNote(content).properties;
				const blocked = existing[BOOK_ID] != null && existing[BOOK_ID] !== "" ? "Merge is unavailable because this note already has a Crosspoint ID."
					: existing.type !== "book" ? "Merge is only available for book notes." : "";
				this.checkActive();
				const choice = await new Promise<CollisionChoice>(resolve => {
					let cover = book.cover_url || "";
					try { cover = new URL(cover, settings.url.replace(/\/?$/, "/")).href; } catch { cover = ""; }
					this.collision = new BookCollisionModal(this.plugin.app,
						{ title: String(existing.title || collision.basename), author: stringList(existing.author).join("; "), cover: typeof existing.cover === "string" ? existing.cover : undefined },
						{ title: book.title || book.document, author: parseAuthors(book.author).join("; "), cover: book.cover_url ? cover : undefined },
						collision.path, blocked, resolve);
					this.collision.open();
				});
				this.collision = null;
				this.checkActive();
				if (!choice) return null;
				if (choice === "merge") {
					if (blocked) throw new Error(blocked);
					if (this.plugin.app.vault.getFileByPath(collision.path) !== collision || await this.plugin.app.vault.read(collision) !== content) throw new Error("The existing note changed while the dialog was open; retry.");
					file = collision;
					merging = true;
					mergeContent = content;
				}
			}
		}
		const old = file ? readNote(mergeContent ?? await this.plugin.app.vault.read(file)) : { properties: {}, body: "" };
		const initialCursor = readCursor(old.properties);
		const previous = merging ? { ...old.properties, [CURSOR]: undefined } : old.properties;
		const [clippings, completion, description] = await Promise.all([
			client.clippings(book.document, deep || merging ? 0 : initialCursor),
			book.status === "finished" ? client.completion(book.document) : Promise.resolve({}),
			!file ? client.description(book.document) : Promise.resolve(""),
		]);
		if (!merging && clippings.cursor < initialCursor) throw new Error("The clipping cursor belongs to a newer or different server; reset it before syncing.");
		const properties = bookProperties(previous, book, completion);
		const title = String(properties.title || book.document);
		let path = file?.path;
		if (!path) path = this.availablePath(settings.folder, title, book.document);
		// Validate the template and insertion marker before changing a series note.
		const template = !file ? await this.template(settings.bookTemplate) : "";
		const preview = file ? old.body : readNote(renderTemplate(template, this.values(properties, description, ""))).body;
		appendClippings(preview, clippings.items);
		const series = await this.series(settings, properties, notes, path);
		this.checkActive();
		const result: SyncResult = { path, title, changes: [], clippings: 0 };
		const update = (content: string, isNew: boolean): string => {
			this.checkActive();
			const current = readNote(content);
			if (!isNew && (current.properties[BOOK_ID] !== old.properties[BOOK_ID] || readCursor(current.properties) !== initialCursor || merging && current.properties.type !== "book")) {
				throw new Error("The book's ID or cursor changed during sync; retry.");
			}
			const next = isNew ? { ...current.properties, ...properties } : bookProperties(merging ? { ...current.properties, [CURSOR]: undefined } : current.properties, book, completion);
			const refreshed = refreshBookBody(current.body, next, series.link);
			const imported = appendClippings(refreshed, clippings.items);
			const changedKeys = Object.keys(next).filter(key => key !== CURSOR && key !== BOOK_ID && JSON.stringify(next[key]) !== JSON.stringify(current.properties[key]));
			result.changes = [];
			if (isNew) result.changes.push("new book");
			else {
				if (merging) result.changes.push("linked to Crosspoint");
				if (next.state !== current.properties.state) result.changes.push("marked " + next.state);
				if (changedKeys.some(key => !["state", "sticker"].includes(key)) || refreshed !== current.body) result.changes.push("metadata updated");
			}
			if (imported.added) result.changes.push("+" + imported.added + " clipping" + (imported.added === 1 ? "" : "s"));
			if (series.changed) result.changes.push("series updated");
			result.clippings = imported.added;
			next[CURSOR] = clippings.cursor;
			if (!isNew && JSON.stringify(next) === JSON.stringify(current.properties) && imported.body === current.body) return content;
			this.dates(next, file);
			return writeNote(next, imported.body);
		};
		if (file) await this.plugin.app.vault.process(file, content => update(content, false));
		else {
			const rendered = renderTemplate(template, this.values(properties, description, series.link));
			file = await this.plugin.app.vault.create(path, update(rendered, true));
		}
		const updated = { file, ...readNote(await this.plugin.app.vault.read(file)) };
		const index = notes.findIndex(note => note.file.path === file!.path);
		if (index >= 0) notes[index] = updated; else notes.push(updated);
		return result;
	}

	private async series(settings: CrosspointSettings, book: Properties, notes: Note[], bookPath: string): Promise<{ link: string; changed: boolean }> {
		if (typeof book.series !== "string" || !book.series.trim()) return { link: "", changed: false };
		const title = book.series;
		const matches = notes.filter(note => note.properties.type === "series" &&
			[note.properties.title, ...stringList(note.properties.aliases)].some(value => typeof value === "string" && value.trim().toLocaleLowerCase() === title.trim().toLocaleLowerCase()));
		if (matches.length > 1) throw new Error("Multiple series notes match " + title + ".");
		let file = matches[0]?.file;
		let changed = false;
		if (file) {
			await this.plugin.app.vault.process(file, content => {
				this.checkActive();
				const current = readNote(content);
				const authors = mergeNames(stringList(current.properties.author), stringList(book.author));
				if (JSON.stringify(authors) === JSON.stringify(stringList(current.properties.author))) return content;
				current.properties.author = authors;
				const navigation = "[[Books]] | " + authorLinks(authors);
				const body = /^\[\[Books\]\].*$/m.test(current.body) ? current.body.replace(/^\[\[Books\]\].*$/m, () => navigation) : "\n" + navigation + "\n" + current.body;
				this.dates(current.properties, file);
				changed = true;
				return writeNote(current.properties, body);
			});
		} else {
			const properties: Properties = { type: "series", title, author: stringList(book.author), genre: stringList(book.genre), state: "to read", sticker: "1f4da", aliases: [title] };
			this.dates(properties);
			const content = renderTemplate(await this.template(settings.seriesTemplate), this.values(properties, "", ""));
			const path = this.availablePath(settings.folder, title, String(book[BOOK_ID]), bookPath);
			this.checkActive();
			file = await this.plugin.app.vault.create(path, content);
			changed = true;
		}
		const note = { file, ...readNote(await this.plugin.app.vault.read(file)) };
		const index = notes.findIndex(item => item.file.path === file!.path);
		if (index >= 0) notes[index] = note; else notes.push(note);
		return { link: wikiLink(file.path, title) + (typeof book.seriesIndex === "number" ? " " + book.seriesIndex : "") + " | ", changed };
	}

	private values(properties: Properties, description: string, seriesLink: string): Properties {
		const date = new Date();
		return {
			date: properties.date ?? timestamp(date, "YYYY-MM-DD"),
			created: properties.created ?? timestamp(date, this.plugin.settings.utilities.timestampFormat),
			updated: properties.updated ?? timestamp(date, this.plugin.settings.utilities.timestampFormat),
			title: properties.title ?? "", authors: stringList(properties.author), genres: stringList(properties.genre),
			state: properties.state ?? "to read", sticker: properties.sticker ?? "1f4d6", isbn: properties.isbn ?? null,
			publishDate: null, cover: properties.cover ?? null, totalPage: properties.totalPage ?? null,
			aliases: stringList(properties.aliases), series: properties.series ?? null, seriesIndex: properties.seriesIndex ?? null,
			totalMinutes: properties.totalMinutes ?? null, readDate: stringList(properties.readDate), personalRating: properties.personalRating ?? null,
			crosspointId: properties[BOOK_ID] ?? null, crosspointCursor: properties[CURSOR] ?? 0,
			description, authorLinks: authorLinks(stringList(properties.author)), seriesLink,
		};
	}

	private dates(properties: Properties, file?: TFile): void {
		const now = new Date();
		const created = file ? new Date(file.stat.ctime) : now;
		if (!properties.date) properties.date = timestamp(created, "YYYY-MM-DD");
		if (!properties.created) properties.created = timestamp(created, this.plugin.settings.utilities.timestampFormat);
		properties.updated = timestamp(now, this.plugin.settings.utilities.timestampFormat);
	}

	private async template(path: string): Promise<string> {
		const file = this.plugin.app.vault.getFileByPath(path.endsWith(".md") ? path : path + ".md");
		if (!file) throw new Error("Missing Crosspoint template: " + path);
		return this.plugin.app.vault.read(file);
	}

	private availablePath(folder: string, title: string, id: string, reserved?: string): string {
		const base = folder + "/" + filename(title, id);
		if (base + ".md" !== reserved && !this.plugin.app.vault.getAbstractFileByPath(base + ".md")) return base + ".md";
		const suffix = id.replace(/[^A-Za-z0-9-]/g, "").slice(0, 8) || "book";
		let path = base + " (" + suffix + ").md";
		let number = 2;
		while (path === reserved || this.plugin.app.vault.getAbstractFileByPath(path)) path = base + " (" + suffix + " " + number++ + ").md";
		return path;
	}

	private async folderNote(folder: string): Promise<TFile> {
		await this.ensureFolder(folder);
		const path = folder + "/" + folder.split("/").pop() + ".md";
		const file = this.plugin.app.vault.getFileByPath(path);
		if (file) return file;
		const properties: Properties = { [CURSOR]: 0 };
		this.dates(properties);
		this.checkActive();
		return this.plugin.app.vault.create(path, writeNote(properties, "\n# " + folder.split("/").pop() + "\n"));
	}

	private async ensureFolder(folder: string): Promise<void> {
		let path = "";
		for (const part of folder.split("/")) {
			path += (path ? "/" : "") + part;
			this.checkActive();
			if (!this.plugin.app.vault.getAbstractFileByPath(path)) await this.plugin.app.vault.createFolder(path);
		}
	}

	private async dailySummary(text: string): Promise<void> {
		const file = await getOrCreateDailyNote(this.plugin.app, timestamp(new Date(), "YYYY-MM-DD"), false);
		if (!file) throw new Error("Could not create the daily note for the sync summary.");
		await this.plugin.app.vault.process(file, content => {
			this.checkActive();
			return mergeDailySummary(content, this.plugin.settings.capture.notesSection, text);
		});
	}
}

interface Note { file: TFile; properties: Properties; body: string }

function folderPath(value: string): string {
	const path = value.trim().replace(/\/+$/, "");
	if (!path || path.startsWith("/") || path.split("/").some(part => !part || part === "." || part === "..") || /[\\:*?"<>|]/.test(path)) {
		throw new Error("Choose a vault-relative Books folder.");
	}
	return path;
}
