import { Modal } from "obsidian";
import type { App } from "obsidian";

export type CollisionChoice = "merge" | "create" | null;
export interface BookPreview { title: string; author: string; cover?: string }

export class BookCollisionModal extends Modal {
	private choice: CollisionChoice = null;

	constructor(app: App, private existing: BookPreview, private incoming: BookPreview,
		private path: string, private mergeBlocked: string, private resolve: (choice: CollisionChoice) => void) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass("qol-crosspoint-collision");
		this.titleEl.setText("A book note already exists");
		this.contentEl.createEl("p", { text: this.path, cls: "qol-crosspoint-path" });
		const books = this.contentEl.createDiv({ cls: "qol-crosspoint-books" });
		this.card(books, "Obsidian", this.existing);
		this.card(books, "Crosspoint", this.incoming);
		this.contentEl.createEl("p", { text: this.mergeBlocked || "Merge links the existing note and syncs its metadata and new clippings, preserving your text and highlights. Create new keeps both notes." });
		const buttons = this.contentEl.createDiv({ cls: "qol-crosspoint-actions" });
		const merge = buttons.createEl("button", { text: "Merge" });
		merge.disabled = !!this.mergeBlocked;
		merge.addEventListener("click", () => { if (!this.mergeBlocked) this.choose("merge"); });
		buttons.createEl("button", { text: "Create new" }).addEventListener("click", () => this.choose("create"));
		this.contentEl.createEl("p", { text: "Close this dialog to skip this book and offer it again next sync.", cls: "qol-crosspoint-hint" });
	}

	private card(parent: HTMLElement, label: string, book: BookPreview): void {
		const card = parent.createDiv({ cls: "qol-crosspoint-book" });
		card.createEl("h3", { text: label });
		const cover = card.createDiv({ cls: "qol-crosspoint-cover" });
		cover.createEl("span", { text: "No cover" });
		if (book.cover && /^https?:\/\//i.test(book.cover)) {
			const image = cover.createEl("img", { attr: { alt: "Cover of " + book.title, referrerpolicy: "no-referrer" } });
			image.addEventListener("error", () => image.remove());
			image.src = book.cover;
		}
		card.createEl("h4", { text: book.title });
		card.createEl("p", { text: book.author || "Unknown author" });
	}

	private choose(choice: CollisionChoice): void { this.choice = choice; this.close(); }

	onClose(): void { this.contentEl.empty(); this.resolve(this.choice); }
}
