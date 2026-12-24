import { requestUrl } from "obsidian";
import type { Book, ChangePage, Clipping, ClippingPage, Completion, CrosspointSettings } from "./types";
import { timestamp } from "./model";

export class CrosspointClient {
	private readonly base: string;
	private readonly headers: Record<string, string>;

	constructor(settings: CrosspointSettings, password: string | null) {
		const url = new URL(settings.url);
		if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
			throw new Error("Use an HTTP(S) sync URL without credentials, query parameters, or a fragment.");
		}
		if (!settings.username.trim() || !password) throw new Error("Configure the Crosspoint username and password secret.");
		this.base = url.href.replace(/\/+$/, "");
		// Crosspoint accepts the password itself as x-auth-key as well as its MD5.
		this.headers = { "x-auth-user": settings.username.trim(), "x-auth-key": password, Accept: "application/json" };
	}

	private async get<T>(path: string): Promise<T> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const response = await Promise.race([
				requestUrl({ url: this.base + path, headers: this.headers, throw: false }),
				new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 30000); }),
			]);
			if (response.status === 401) throw new Error("AUTH");
			if (response.status !== 200) throw new Error("HTTP " + response.status);
			return response.json as T;
		} catch (error) {
			const message = error instanceof Error ? error.message : "";
			if (message === "AUTH") throw new Error("Crosspoint rejected the credentials. Check the username and password secret.");
			if (/^HTTP \d+$/.test(message)) throw new Error("Crosspoint request failed: " + message + ".");
			throw new Error(message === "timeout" ? "Crosspoint request timed out." : "Could not read the Crosspoint response.");
		} finally { if (timer) clearTimeout(timer); }
	}

	async authenticate(): Promise<void> {
		const result = await this.get<{ authorized: string }>("/users/auth");
		if (result?.authorized !== "OK") throw new Error("Unexpected Crosspoint authentication response.");
	}

	async changes(cursor: number): Promise<{ cursor: number; documents: string[] }> {
		const documents = new Set<string>();
		for (;;) {
			const page = await this.get<ChangePage>("/api/v1/progress/changes?" + new URLSearchParams({ since: String(cursor), limit: "50" }));
			this.checkPage(page, cursor);
			if (!Array.isArray(page.changes) || page.changes.some(item => typeof item?.document !== "string")) throw new Error("Invalid progress change feed.");
			page.changes.forEach(item => documents.add(item.document));
			cursor = page.cursor;
			if (!page.more) return { cursor, documents: [...documents] };
		}
	}

	async books(): Promise<Book[]> {
		const books: Book[] = [];
		const seen = new Set<string>();
		let cursor: string | null = null;
		for (;;) {
			const query = new URLSearchParams({ include_history: "1", limit: "500" });
			if (cursor) query.set("cursor", cursor);
			const page: { items: Book[]; next: string | null } = await this.get("/api/v1/progress?" + query);
			if (!Array.isArray(page?.items) || page.items.some(book => typeof book?.document !== "string")) throw new Error("Invalid Crosspoint book list.");
			books.push(...page.items);
			if (page.next === null) return books;
			if (typeof page.next !== "string" || !page.next || seen.has(page.next)) throw new Error("Book-list pagination did not advance.");
			seen.add(page.next);
			cursor = page.next;
		}
	}

	async clippings(document: string, cursor: number): Promise<{ cursor: number; items: Clipping[] }> {
		const items = new Map<string, Clipping>();
		for (;;) {
			const page = await this.get<ClippingPage>("/api/v1/clippings/" + encodeURIComponent(document) + "?" + new URLSearchParams({ cursor: String(cursor), limit: "100" }));
			this.checkPage(page, cursor);
			if (page.sync_version !== 2 || !Array.isArray(page.items)) throw new Error("Crosspoint must support clipping revision cursors (sync version 2).");
			for (const item of page.items) {
				if (typeof item?.id !== "string" || !Number.isSafeInteger(item.revision) || item.revision > page.cursor || item.revision < 0) throw new Error("Invalid clipping revision.");
				const previous = items.get(item.id);
				if (!previous || previous.revision <= item.revision) items.set(item.id, item);
			}
			cursor = page.cursor;
			if (!page.more) return { cursor, items: [...items.values()] };
		}
	}

	async description(document: string): Promise<string> {
		const result = await this.get<{ description: string | null }>("/api/v1/documents/" + encodeURIComponent(document) + "/about");
		return typeof result?.description === "string" ? result.description : "";
	}

	async completion(document: string): Promise<Completion> {
		const path = "/api/v1/stats/books/" + encodeURIComponent(document);
		const [activity, stats] = await Promise.all([
			this.get<{ finished_at?: number | null }>(path + "/activity?tz=" + new Date().getTimezoneOffset()),
			this.get<{ combined?: { seconds?: number } | null }>(path),
		]);
		return {
			date: typeof activity?.finished_at === "number" && activity.finished_at > 0
				? timestamp(new Date(activity.finished_at * 1000), "YYYY-MM-DD") : undefined,
			seconds: stats?.combined?.seconds,
		};
	}

	private checkPage(page: { cursor: number; more: boolean }, previous: number): void {
		if (!page || typeof page.more !== "boolean" || !Number.isSafeInteger(page.cursor) || page.cursor < previous || page.more && page.cursor === previous) {
			throw new Error("Invalid or non-advancing Crosspoint cursor.");
		}
	}
}
