import { weekOf, endOfWeek } from "../weeks";
import type { App, TFile } from "obsidian";
import type { OneLineSettings } from "../settings";
import type { BlockConfig } from "./parser";
import { extractSection } from "./extractor";
import { resolveAnchorDate, resolveReviewFiles } from "./resolver";

export interface ReviewNode {
	kind: "month" | "week" | "day";
	key: string;
	title: string;
	file: TFile | null;
	lines: string[];
	children: ReviewNode[];
}

export async function resolveReviewTree(app: App, settings: OneLineSettings, contextPath: string, config: BlockConfig): Promise<ReviewNode[]> {
	const anchor = resolveAnchorDate(app, contextPath, config);
	if (!anchor) return [];
	const section = config.section ?? settings.defaultSection;
	const summaries = new Map<string, Promise<string[]>>();
	const read = (file: TFile | null): Promise<string[]> => {
		if (!file) return Promise.resolve([]);
		let summary = summaries.get(file.path);
		if (!summary) {
			summary = app.vault.cachedRead(file).then(content => extractSection(content, section));
			summaries.set(file.path, summary);
		}
		return summary;
	};
	const find = (folder: string, stem: string): TFile | null =>
		app.vault.getFileByPath([folder.replace(/\/$/, ""), stem + ".md"].filter(Boolean).join("/"));
	const days = (await Promise.all(resolveReviewFiles(app, settings, contextPath, config).map(async file => {
		const stem = file.name.replace(/\.md$/, "");
		const [year, month, day] = stem.split("-").map(Number);
		return {
			kind: "day" as const, key: stem, file, lines: await read(file), children: [],
			title: new Date(year, month - 1, day).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
		};
	}))).filter(day => day.lines.length > 0);
	const year = anchor.getFullYear();
	const firstMonth = config.period === "year" ? 0 : anchor.getMonth();
	const lastMonth = config.period === "year" ? 11 : firstMonth;
	const months: ReviewNode[] = [];
	for (let month = firstMonth; month <= lastMonth; month++) {
		const monthKey = year + "-" + String(month + 1).padStart(2, "0");
		const monthDate = new Date(year, month, 1);
		const monthName = monthDate.toLocaleDateString("en-GB", { month: "long" });
		const lastDay = new Date(year, month + 1, 0).getDate();
		const weeks: ReviewNode[] = [];
		for (let start = 1; start <= lastDay;) {
			const date = new Date(year, month, start);
			const last = endOfWeek(date);
			const end = last.getMonth() === month ? last.getDate() : lastDay;
			const weekKey = weekOf(date);
			const file = find(settings.weeklyNotesFolder, weekKey);
			const children = days.filter(day => day.key.startsWith(monthKey) && +day.key.slice(8) >= start && +day.key.slice(8) <= end);
			const lines = await read(file);
			if (file || children.length) {
				weeks.push({
					kind: "week", key: monthKey + "/" + weekKey, file, lines, children,
					title: weekKey + " (" + (start === end ? start : start + "-" + end) + " " + monthName + ")",
				});
			}
			start = end + 1;
		}
		if (config.period === "month") return weeks;
		const file = find(settings.monthlyNotesFolder, monthKey);
		const lines = await read(file);
		if (file || weeks.length) {
			months.push({ kind: "month", key: monthKey, title: monthName + " " + year, file, lines, children: weeks });
		}
	}
	return months;
}
