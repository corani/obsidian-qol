import { syntaxTree } from "@codemirror/language";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { coordinates } from "./model";

export const geoLinkExtension = ViewPlugin.fromClass(class {
	decorations: DecorationSet;
	constructor(private view: EditorView) { this.decorations = this.build(); }
	update(update: ViewUpdate): void {
		if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) this.decorations = this.build();
	}
	build(): DecorationSet {
		const ranges = [];
		const seen = new Set<number>();
		for (const range of this.view.visibleRanges) {
			let position = this.view.state.doc.lineAt(range.from).from;
			while (position <= range.to) {
				const line = this.view.state.doc.lineAt(position);
				const regex = /\[([^\]\n]*)\]\(geo:([^\s)]+)\)/g;
				let match: RegExpExecArray | null;
				while ((match = regex.exec(line.text))) {
					const from = line.from + match.index;
					if (seen.has(from)) continue;
					seen.add(from);
					const point = coordinates(match[2]);
					if (!point) continue;
					let node = syntaxTree(this.view.state).resolveInner(from + 1, 1);
					let excluded = false;
					for (;;) {
						if (/code|comment|frontmatter/i.test(node.name)) { excluded = true; break; }
						if (!node.parent) break;
						node = node.parent;
					}
					if (!excluded) ranges.push(Decoration.mark({
						class: "qol-geo-link", attributes: { "data-href": "geo:" + point.join(","), title: "Show on map" },
					}).range(from, from + match[0].length));
				}
				if (line.to === this.view.state.doc.length) break;
				position = line.to + 1;
			}
		}
		return Decoration.set(ranges, true);
	}
}, { decorations: plugin => plugin.decorations });
