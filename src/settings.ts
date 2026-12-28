import { App, PluginSettingTab, SecretComponent, Setting } from "obsidian";
import { MapSettings, DEFAULT_MAP_SETTINGS } from "./maps/model";
import type QolPlugin from "./main";
import { DEFAULT_TIMER_PRESETS, parsePresets } from "./timer/model";
import { DEFAULT_CROSSPOINT_SETTINGS, CrosspointSettings } from "./crosspoint/types";

// ── One Line ──────────────────────────────────────────────────────────────────

export interface OneLineSettings {
	showTitle: boolean;
	defaultDayTitle: string;
	defaultWeekTitle: string;
	defaultSection: string;
	defaultLimit: number;
	dailyNotesFolder: string;
	weeklyNotesFolder: string;
	monthlyNotesFolder: string;
}

export const DEFAULT_ONELINE_SETTINGS: OneLineSettings = {
	showTitle: true,
	defaultDayTitle: "On this day",
	defaultWeekTitle: "This week",
	defaultSection: "One Line",
	defaultLimit: 5,
	dailyNotesFolder: "Journal/Daily",
	weeklyNotesFolder: "Journal/Weekly",
	monthlyNotesFolder: "Journal/Monthly",
};

// ── Birthdays ─────────────────────────────────────────────────────────────────

export interface BirthdaysSettings {
	showTitle: boolean;
	defaultTitle: string;
	defaultLiving: boolean;
	peopleFolder: string;
}

export const DEFAULT_BIRTHDAYS_SETTINGS: BirthdaysSettings = {
	showTitle: true,
	defaultTitle: "Birthdays",
	defaultLiving: false,
	peopleFolder: "People",
};

// ── Modified ──────────────────────────────────────────────────────────────────

export interface ModifiedSettings {
	showTitle: boolean;
	defaultDayTitle: string;
	defaultWeekTitle: string;
	defaultMonthTitle: string;
	defaultLimit: number | null;
}

export const DEFAULT_MODIFIED_SETTINGS: ModifiedSettings = {
	showTitle: true,
	defaultDayTitle: "Today's notes",
	defaultWeekTitle: "This week's notes",
	defaultMonthTitle: "This month's notes",
	defaultLimit: null,
};

export interface GoalsSettings {
	defaultSection: string;
	weeklyNotesFolder: string;
	monthlyNotesFolder: string;
}

export const DEFAULT_GOALS_SETTINGS: GoalsSettings = {
	defaultSection: "Goals*",
	weeklyNotesFolder: "Journal/Weekly",
	monthlyNotesFolder: "Journal/Monthly",
};

// ── Links ─────────────────────────────────────────────────────────────────────

export interface LinksSettings {
	enabled: boolean;
	sectionTitle: string;
	limit: number;
	refreshInterval: number;
}

export const DEFAULT_LINKS_SETTINGS: LinksSettings = {
	enabled: true,
	sectionTitle: "Links",
	limit: 0,
	refreshInterval: 500,
};

// ── Quick Capture ─────────────────────────────────────────────────────────────

export interface QuickCaptureSettings {
	todoSection: string;
	notesSection: string;
}

export const DEFAULT_CAPTURE_SETTINGS: QuickCaptureSettings = {
	todoSection: "Todo",
	notesSection: "Notes",
};

// ── Utilities ─────────────────────────────────────────────────────────────────

export interface UtilitiesSettings {
	timestampFormat: string;
}

export const DEFAULT_UTILITIES_SETTINGS: UtilitiesSettings = {
	timestampFormat: "YYYY-MM-DD HH:mm",
};

export interface StickerSettings {
	enabled: boolean;
	editor: boolean;
	reading: boolean;
	titles: boolean;
	tabs: boolean;
}

export const DEFAULT_STICKER_SETTINGS: StickerSettings = {
	enabled: true,
	editor: true,
	reading: true,
	titles: true,
	tabs: true,
};

export interface NavigatorSettings {
	enabled: boolean;
	hiddenPaths: string[];
	expanded: string[];
}

export const DEFAULT_NAVIGATOR_SETTINGS: NavigatorSettings = {
	enabled: true,
	hiddenPaths: ["Spaces"],
	expanded: [],
};

// ── Combined ──────────────────────────────────────────────────────────────────

export interface TimerSettings {
	presets: number[];
	sound: boolean;
}

export const DEFAULT_TIMER_SETTINGS: TimerSettings = {
	presets: [...DEFAULT_TIMER_PRESETS],
	sound: true,
};

export interface QolSettings {
	maps: MapSettings;
	crosspoint: CrosspointSettings;
	oneline: OneLineSettings;
	birthdays: BirthdaysSettings;
	modified: ModifiedSettings;
	goals: GoalsSettings;
	links: LinksSettings;
	capture: QuickCaptureSettings;
	utilities: UtilitiesSettings;
	stickers: StickerSettings;
	navigator: NavigatorSettings;
	timer: TimerSettings;
}

export const DEFAULT_SETTINGS: QolSettings = {
	maps: DEFAULT_MAP_SETTINGS,
	crosspoint: DEFAULT_CROSSPOINT_SETTINGS,
	oneline: DEFAULT_ONELINE_SETTINGS,
	birthdays: DEFAULT_BIRTHDAYS_SETTINGS,
	modified: DEFAULT_MODIFIED_SETTINGS,
	goals: DEFAULT_GOALS_SETTINGS,
	links: DEFAULT_LINKS_SETTINGS,
	capture: DEFAULT_CAPTURE_SETTINGS,
	utilities: DEFAULT_UTILITIES_SETTINGS,
	stickers: DEFAULT_STICKER_SETTINGS,
	navigator: DEFAULT_NAVIGATOR_SETTINGS,
	timer: DEFAULT_TIMER_SETTINGS,
};

// ── Settings Tab ──────────────────────────────────────────────────────────────

export class QolSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: QolPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		this.addOneLineSection(containerEl);
		this.addBirthdaysSection(containerEl);
		this.addModifiedSection(containerEl);
		this.addGoalsSection(containerEl);
		this.addLinksSection(containerEl);
		this.addCaptureSection(containerEl);
		this.addUtilitiesSection(containerEl);
		this.addStickersSection(containerEl);
		this.addNavigatorSection(containerEl);
		this.addTimerSection(containerEl);
		this.addCrosspointSection(containerEl);
		this.addMapsSection(containerEl);
	}

	private addMapsSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Maps");
		const card = this.card(containerEl);
		const settings = this.plugin.settings.maps;
		const secret = new Setting(card).setName("Carto API key secret")
			.setDesc("Select or create an Obsidian secret for Carto Voyager tiles.");
		new SecretComponent(this.app, secret.controlEl).setValue(settings.secret).onChange(async value => {
			settings.secret = value ?? "";
			await this.plugin.saveSettings();
			this.plugin.maps.refresh();
		});
		for (const [key, name] of [["folder", "Places folder"], ["template", "Place template"]] as const) {
			new Setting(card).setName(name).addText(text => text.setPlaceholder(DEFAULT_MAP_SETTINGS[key]).setValue(settings[key]).onChange(async value => {
				settings[key] = value.trim() || DEFAULT_MAP_SETTINGS[key];
				await this.plugin.saveSettings();
			}));
		}
	}

	private addCrosspointSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Crosspoint Sync");
		const card = this.card(containerEl);
		const settings = this.plugin.settings.crosspoint;
		for (const [key, name, description] of [
			["url", "Sync URL", "Crosspoint server address, including any base path."],
			["username", "Username", "Your Crosspoint account username."],
			["folder", "Books folder", "Books and series are stored here. The folder note stores the global sync cursor."],
			["bookTemplate", "Book template", "Template for new book notes. Existing notes keep their content."],
			["seriesTemplate", "Series template", "Template for new series notes."],
		] as const) {
			new Setting(card).setName(name).setDesc(description).addText(text => text
				.setPlaceholder(DEFAULT_CROSSPOINT_SETTINGS[key]).setValue(settings[key])
				.onChange(async value => {
					settings[key] = value.trim() || DEFAULT_CROSSPOINT_SETTINGS[key];
					await this.plugin.saveSettings();
				}));
		}
		const password = new Setting(card).setName("Password secret")
			.setDesc("Select or create an Obsidian secret containing your Crosspoint password.");
		new SecretComponent(this.app, password.controlEl).setValue(settings.secret).onChange(async value => {
			settings.secret = value ?? "";
			await this.plugin.saveSettings();
		});
		new Setting(card).setName("Test connection").setDesc("Validate credentials without updating any notes.")
			.addButton(button => button.setButtonText("Test").onClick(async () => {
				button.setDisabled(true);
				try { await this.plugin.crosspoint.testConnection(); }
				finally { button.setDisabled(false); }
			}));
	}

	private heading(containerEl: HTMLElement, text: string) {
		containerEl.createEl("h3", { text, cls: "qol-section-heading" });
	}

	private card(containerEl: HTMLElement): HTMLElement {
		return containerEl.createDiv({ cls: "qol-section-card" });
	}

	// Show or hide a setting row, and mark it as a sub-setting (indented, no separator)
	private sub(setting: Setting, hidden: boolean) {
		setting.settingEl.style.display = hidden ? "none" : "";
		setting.settingEl.classList.add("qol-title-sub");
	}

	// Show or hide a setting row (no indent, keeps separator)
	private vis(setting: Setting, hidden: boolean) {
		setting.settingEl.style.display = hidden ? "none" : "";
	}

	private addOneLineSection(containerEl: HTMLElement) {
		this.heading(containerEl, "One Line");
		const card = this.card(containerEl);
		const s = this.plugin.settings.oneline;
		const save = () => this.plugin.saveSettings();

		let dayTitleSetting: Setting;
		let weekTitleSetting: Setting;

		new Setting(card)
			.setName("Show title")
			.setDesc("Show the block title bar by default.")
			.addToggle(t => t.setValue(s.showTitle).onChange(async v => {
				s.showTitle = v;
				await save();
				this.sub(dayTitleSetting, !v);
				this.sub(weekTitleSetting, !v);
			}));

		dayTitleSetting = new Setting(card)
			.setName("Default title (day)")
			.setDesc("Block title for period=day.")
			.addText(t => t.setPlaceholder(DEFAULT_ONELINE_SETTINGS.defaultDayTitle).setValue(s.defaultDayTitle).onChange(async v => {
				s.defaultDayTitle = v || DEFAULT_ONELINE_SETTINGS.defaultDayTitle; await save();
			}));
		this.sub(dayTitleSetting, !s.showTitle);

		weekTitleSetting = new Setting(card)
			.setName("Default title (week)")
			.setDesc("Block title for period=week.")
			.addText(t => t.setPlaceholder(DEFAULT_ONELINE_SETTINGS.defaultWeekTitle).setValue(s.defaultWeekTitle).onChange(async v => {
				s.defaultWeekTitle = v || DEFAULT_ONELINE_SETTINGS.defaultWeekTitle; await save();
			}));
		this.sub(weekTitleSetting, !s.showTitle);

		new Setting(card)
			.setName("Default section")
			.setDesc("Heading to extract when not specified in the block.")
			.addText(t => t.setPlaceholder(DEFAULT_ONELINE_SETTINGS.defaultSection).setValue(s.defaultSection).onChange(async v => {
				s.defaultSection = v || DEFAULT_ONELINE_SETTINGS.defaultSection; await save();
			}));

		new Setting(card)
			.setName("Default limit")
			.setDesc("Max entries shown in day mode when not specified in the block.")
			.addText(t => t.setPlaceholder(String(DEFAULT_ONELINE_SETTINGS.defaultLimit)).setValue(String(s.defaultLimit)).onChange(async v => {
				const n = parseInt(v, 10); s.defaultLimit = isNaN(n) || n < 1 ? DEFAULT_ONELINE_SETTINGS.defaultLimit : n; await save();
			}));

		new Setting(card)
			.setName("Daily notes folder")
			.setDesc("Vault-relative folder containing daily notes.")
			.addText(t => t.setPlaceholder(DEFAULT_ONELINE_SETTINGS.dailyNotesFolder).setValue(s.dailyNotesFolder).onChange(async v => {
				s.dailyNotesFolder = v || DEFAULT_ONELINE_SETTINGS.dailyNotesFolder; await save();
			}));

		new Setting(card)
			.setName("Weekly notes folder")
			.setDesc("Vault-relative folder containing weekly notes.")
			.addText(t => t.setPlaceholder(DEFAULT_ONELINE_SETTINGS.weeklyNotesFolder).setValue(s.weeklyNotesFolder).onChange(async v => {
				s.weeklyNotesFolder = v || DEFAULT_ONELINE_SETTINGS.weeklyNotesFolder; await save();
			}));

		new Setting(card)
			.setName("Monthly notes folder")
			.setDesc("Vault-relative folder containing YYYY-MM.md review notes.")
			.addText(t => t.setPlaceholder(DEFAULT_ONELINE_SETTINGS.monthlyNotesFolder).setValue(s.monthlyNotesFolder).onChange(async v => {
				s.monthlyNotesFolder = v || DEFAULT_ONELINE_SETTINGS.monthlyNotesFolder; await save();
			}));
	}

	private addGoalsSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Goals");
		const card = this.card(containerEl);
		const s = this.plugin.settings.goals;
		for (const [key, name, description] of [
			["defaultSection", "Default section", "Heading to extract. A trailing * matches a heading prefix."],
			["weeklyNotesFolder", "Weekly notes folder", "Folder containing YYYY-Www.md notes."],
			["monthlyNotesFolder", "Monthly notes folder", "Folder containing YYYY-MM.md notes."],
		] as const) {
			new Setting(card).setName(name).setDesc(description)
				.addText(t => t.setPlaceholder(DEFAULT_GOALS_SETTINGS[key]).setValue(s[key]).onChange(async value => {
					s[key] = value.trim() || DEFAULT_GOALS_SETTINGS[key];
					await this.plugin.saveSettings();
				}));
		}
	}

	private addBirthdaysSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Birthdays");
		const card = this.card(containerEl);
		const s = this.plugin.settings.birthdays;
		const save = () => this.plugin.saveSettings();

		let titleSetting: Setting;

		new Setting(card)
			.setName("Show title")
			.setDesc("Show the block title bar by default.")
			.addToggle(t => t.setValue(s.showTitle).onChange(async v => {
				s.showTitle = v; await save(); this.sub(titleSetting, !v);
			}));

		titleSetting = new Setting(card)
			.setName("Default title")
			.setDesc("Block title when not specified in the block.")
			.addText(t => t.setPlaceholder(DEFAULT_BIRTHDAYS_SETTINGS.defaultTitle).setValue(s.defaultTitle).onChange(async v => {
				s.defaultTitle = v || DEFAULT_BIRTHDAYS_SETTINGS.defaultTitle; await save();
			}));
		this.sub(titleSetting, !s.showTitle);

		new Setting(card)
			.setName("Show living only")
			.setDesc("Hide deceased people by default.")
			.addToggle(t => t.setValue(s.defaultLiving).onChange(async v => {
				s.defaultLiving = v; await save();
			}));

		new Setting(card)
			.setName("People folder")
			.setDesc("Vault-relative folder to scan for person notes.")
			.addText(t => t.setPlaceholder(DEFAULT_BIRTHDAYS_SETTINGS.peopleFolder).setValue(s.peopleFolder).onChange(async v => {
				s.peopleFolder = v || DEFAULT_BIRTHDAYS_SETTINGS.peopleFolder; await save();
			}));
	}

	private addModifiedSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Modified");
		const card = this.card(containerEl);
		const s = this.plugin.settings.modified;
		const save = () => this.plugin.saveSettings();

		let dayTitleSetting: Setting;
		let weekTitleSetting: Setting;
		let monthTitleSetting: Setting;

		new Setting(card)
			.setName("Show title")
			.setDesc("Show the heading above callouts by default.")
			.addToggle(t => t.setValue(s.showTitle).onChange(async v => {
				s.showTitle = v; await save();
				this.sub(dayTitleSetting, !v);
				this.sub(weekTitleSetting, !v);
				this.sub(monthTitleSetting, !v);
			}));

		const disabled = !s.showTitle;

		dayTitleSetting = new Setting(card)
			.setName("Default title (day)")
			.addText(t => t.setPlaceholder(DEFAULT_MODIFIED_SETTINGS.defaultDayTitle).setValue(s.defaultDayTitle).onChange(async v => {
				s.defaultDayTitle = v || DEFAULT_MODIFIED_SETTINGS.defaultDayTitle; await save();
			}));
		this.sub(dayTitleSetting, disabled);

		weekTitleSetting = new Setting(card)
			.setName("Default title (week)")
			.addText(t => t.setPlaceholder(DEFAULT_MODIFIED_SETTINGS.defaultWeekTitle).setValue(s.defaultWeekTitle).onChange(async v => {
				s.defaultWeekTitle = v || DEFAULT_MODIFIED_SETTINGS.defaultWeekTitle; await save();
			}));
		this.sub(weekTitleSetting, disabled);

		monthTitleSetting = new Setting(card)
			.setName("Default title (month)")
			.addText(t => t.setPlaceholder(DEFAULT_MODIFIED_SETTINGS.defaultMonthTitle).setValue(s.defaultMonthTitle).onChange(async v => {
				s.defaultMonthTitle = v || DEFAULT_MODIFIED_SETTINGS.defaultMonthTitle; await save();
			}));
		this.sub(monthTitleSetting, disabled);

		new Setting(card)
			.setName("Default limit")
			.setDesc("Max entries per callout. Leave empty for no limit.")
			.addText(t => t.setPlaceholder("all").setValue(s.defaultLimit !== null ? String(s.defaultLimit) : "").onChange(async v => {
				const n = parseInt(v, 10);
				s.defaultLimit = (!v.trim() || isNaN(n) || n < 1) ? null : n; await save();
			}));
	}

	private addLinksSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Links");
		const card = this.card(containerEl);
		const s = this.plugin.settings.links;
		const save = () => this.plugin.saveSettings();

		let titleSetting: Setting;
		let limitSetting: Setting;
		let intervalSetting: Setting;

		new Setting(card)
			.setName("Enable")
			.setDesc("Append backlinks and outlinks to the bottom of every note.")
			.addToggle(t => t.setValue(s.enabled).onChange(async v => {
				s.enabled = v; await save();
				this.vis(titleSetting, !v);
				this.vis(limitSetting, !v);
				this.vis(intervalSetting, !v);
				this.plugin.onLinksSettingChanged();
			}));

		const disabled = !s.enabled;

		titleSetting = new Setting(card)
			.setName("Section title")
			.setDesc("Heading shown above the backlinks and outlinks callouts.")
			.addText(t => t.setPlaceholder(DEFAULT_LINKS_SETTINGS.sectionTitle).setValue(s.sectionTitle).onChange(async v => {
				s.sectionTitle = v || DEFAULT_LINKS_SETTINGS.sectionTitle; await save();
				this.plugin.onLinksSettingChanged();
			}));
		this.vis(titleSetting, disabled);

		limitSetting = new Setting(card)
			.setName("Limit")
			.setDesc("Max entries per callout. Leave empty or 0 for no limit.")
			.addText(t => t.setPlaceholder("all").setValue(s.limit > 0 ? String(s.limit) : "").onChange(async v => {
				const n = parseInt(v, 10);
				s.limit = (!v.trim() || isNaN(n) || n < 1) ? 0 : n; await save();
				this.plugin.onLinksSettingChanged();
			}));
		this.vis(limitSetting, disabled);

		intervalSetting = new Setting(card)
			.setName("Refresh interval")
			.setDesc("Debounce delay in milliseconds for updates while editing.")
			.addText(t => t.setPlaceholder(String(DEFAULT_LINKS_SETTINGS.refreshInterval)).setValue(String(s.refreshInterval)).onChange(async v => {
				const n = parseInt(v, 10);
				s.refreshInterval = isNaN(n) || n < 0 ? DEFAULT_LINKS_SETTINGS.refreshInterval : n; await save();
			}));
		this.vis(intervalSetting, disabled);
	}

	private addCaptureSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Quick Capture");
		const card = this.card(containerEl);
		const s = this.plugin.settings.capture;
		const save = () => this.plugin.saveSettings();

		new Setting(card)
			.setName("Todo section")
			.setDesc("Heading to append todo items to (t / x / - / > < /).")
			.addText(t => t.setPlaceholder(DEFAULT_CAPTURE_SETTINGS.todoSection).setValue(s.todoSection).onChange(async v => {
				s.todoSection = v || DEFAULT_CAPTURE_SETTINGS.todoSection; await save();
			}));

		new Setting(card)
			.setName("Notes section")
			.setDesc("Heading to append note items to (? ! * \" i and others).")
			.addText(t => t.setPlaceholder(DEFAULT_CAPTURE_SETTINGS.notesSection).setValue(s.notesSection).onChange(async v => {
				s.notesSection = v || DEFAULT_CAPTURE_SETTINGS.notesSection; await save();
			}));
	}

	private addUtilitiesSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Utilities");
		const card = this.card(containerEl);
		const s = this.plugin.settings.utilities;
		const save = () => this.plugin.saveSettings();

		new Setting(card)
			.setName("Timestamp format")
			.setDesc("Format for the `updated` frontmatter field. Tokens: YYYY MM DD HH mm ss.")
			.addText(t => t
				.setPlaceholder(DEFAULT_UTILITIES_SETTINGS.timestampFormat)
				.setValue(s.timestampFormat)
				.onChange(async v => {
					s.timestampFormat = v || DEFAULT_UTILITIES_SETTINGS.timestampFormat;
					await save();
				}));
	}

	private addStickersSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Stickers");
		const card = this.card(containerEl);
		const settings = this.plugin.settings.stickers;
		for (const [key, name, description] of [
			["enabled", "Enable stickers", "Disable make.md's link stickers first to avoid duplicates."],
			["editor", "Links in the editor", "Show stickers on internal links in Live Preview and Source mode."],
			["reading", "Links in Reading view", "Show stickers on rendered internal links, including QOL blocks."],
			["titles", "Note titles", "Show a clickable sticker beside the inline note title, or an add-sticker button when absent."],
			["tabs", "Note tabs", "Replace the note tab icon with its sticker."],
		] as const) {
			new Setting(card).setName(name).setDesc(description).addToggle(toggle =>
				toggle.setValue(settings[key]).onChange(async value => {
					settings[key] = value;
					await this.plugin.saveSettings();
					this.plugin.stickers.refresh();
				}));
		}
	}

	private addTimerSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Timer");
		const card = this.card(containerEl);
		const settings = this.plugin.settings.timer;
		new Setting(card).setName("Open timer")
			.setDesc("Show the countdown in the right sidebar. Drag its tab to reposition it.")
			.addButton(button => button.setButtonText("Open").onClick(() => this.plugin.openTimer()));
		const description = "One or more durations in minutes (1–999), separated by commas.";
		const presets = new Setting(card).setName("Presets").setDesc(description);
		presets.addText(text => text.setPlaceholder("5, 15, 25").setValue(settings.presets.join(", ")).onChange(async value => {
			const parsed = parsePresets(value);
			text.inputEl.setAttribute("aria-invalid", String(parsed === null));
			presets.setDesc(parsed === null ? `${description} Enter a valid list to save changes.` : description);
			if (parsed === null) return;
			settings.presets = parsed;
			await this.plugin.saveSettings();
			this.plugin.refreshTimerPresets();
		}));
		new Setting(card).setName("Completion chime")
			.setDesc("Play a quiet chime when the timer finishes. An Obsidian notice is always shown.")
			.addToggle(toggle => toggle.setValue(settings.sound).onChange(async value => {
				settings.sound = value;
				await this.plugin.saveSettings();
			}));
	}

	private addNavigatorSection(containerEl: HTMLElement) {
		this.heading(containerEl, "Navigator");
		const card = this.card(containerEl);
		const settings = this.plugin.settings.navigator;
		new Setting(card).setName("Enable Navigator")
			.setDesc("A folder and note tree. Order uses qol-nav-sort in the parent folder note, or Vault.md for the top level.")
			.addToggle(toggle => toggle.setValue(settings.enabled).onChange(async value => {
				settings.enabled = value;
				await this.plugin.saveSettings();
				if (value) await this.plugin.openNavigator();
				else this.plugin.closeNavigator();
			}));
		new Setting(card).setName("Hidden paths")
			.setDesc("Vault-relative files/folders, one per line. Hidden folders also hide their descendants.")
			.addTextArea(text => text.setValue(settings.hiddenPaths.join("\n")).onChange(async value => {
				settings.hiddenPaths = value.split("\n").map(path => path.trim().replace(/^\/|\/$/g, "")).filter(Boolean);
				await this.plugin.saveSettings();
				this.plugin.refreshNavigator();
			}));
	}
}
