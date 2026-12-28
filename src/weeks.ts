import { moment as obsidianMoment } from "obsidian";
import type Moment from "moment";

const moment = obsidianMoment as unknown as typeof Moment;

export function weekOf(date: Date): string { return moment(date).format("gggg-[W]ww"); }
export function startOfWeek(date: Date): Date { return moment(date).startOf("week").toDate(); }
export function endOfWeek(date: Date): Date { return moment(date).endOf("week").toDate(); }

export function parseWeek(stem: string): Date | null {
	const date = moment(stem, "gggg-[W]ww", true);
	return date.isValid() ? date.startOf("week").toDate() : null;
}
