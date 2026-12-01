export function extractSection(content: string, sectionHeading: string): string[] {
	const target = sectionHeading.toLowerCase();
	const result: string[] = [];
	let inside = false;
	let fence: { marker: string; length: number; query: boolean } | undefined;

	for (const line of content.split("\n").map(line => line.replace(/\r$/, ""))) {
		const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
		if (fence) {
			if (inside && !fence.query) result.push(line);
			if (marker && marker[1][0] === fence.marker && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
			continue;
		}
		if (marker) {
			fence = { marker: marker[1][0], length: marker[1].length, query: marker[2].trim().split(/\s+/)[0] === "oneline" };
			if (inside && !fence.query) result.push(line);
			continue;
		}
		const heading = line.match(/^#+\s+(.+)$/);
		if (heading) {
			if (inside) break;
			inside = heading[1].trim().toLowerCase() === target;
			continue;
		}
		if (inside) result.push(line);
	}

	while (result.length && !result[0].trim()) result.shift();
	while (result.length && !result[result.length - 1].trim()) result.pop();
	return result;
}
