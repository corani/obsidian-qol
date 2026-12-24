export interface CrosspointSettings {
	url: string;
	username: string;
	secret: string;
	folder: string;
	bookTemplate: string;
	seriesTemplate: string;
}

export const DEFAULT_CROSSPOINT_SETTINGS: CrosspointSettings = {
	url: "https://sync.crosspointreader.com",
	username: "",
	secret: "",
	folder: "Books",
	bookTemplate: "templates/Crosspoint-Book.md",
	seriesTemplate: "templates/Crosspoint-Series.md",
};

export interface Book {
	document: string;
	title?: string | null;
	author?: string | null;
	genres?: string[] | null;
	isbn?: string | null;
	cover_url?: string | null;
	page_count?: number | null;
	series?: string | null;
	series_position?: number | null;
	status?: string | null;
	percentage?: number | null;
	user_rating?: number | null;
	aliases?: string[];
}

export interface Clipping {
	id: string;
	revision: number;
	deleted?: number;
	chapter?: string | null;
	text?: string;
	note?: string | null;
	created_at?: number;
}

export interface ChangePage {
	cursor: number;
	more: boolean;
	changes: { document: string; aliases?: string[] }[];
}

export interface ClippingPage {
	sync_version: number;
	cursor: number;
	more: boolean;
	items: Clipping[];
}

export interface Completion {
	date?: string;
	seconds?: number;
}

export interface SyncResult {
	path: string;
	title: string;
	changes: string[];
	clippings: number;
}
