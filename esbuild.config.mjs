import esbuild from "esbuild";
import builtins from "builtin-modules";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "fs";

const prod = process.argv[2] === "production";
const outdir = "dist";

mkdirSync(outdir, { recursive: true });
copyFileSync("manifest.json", `${outdir}/manifest.json`);
const leafletCss = readFileSync("node_modules/leaflet/dist/leaflet.css", "utf8").replace(/url\(images\/[^)]+\)/g, "none");
const weatherCss = readdirSync("assets").filter(name => /^qol-[a-z-]+\.jpg$/.test(name)).sort().map(name =>
	`.qol-navi-weather[data-weather="${name.slice(4, -4)}"] { background-image: url("data:image/jpeg;base64,${readFileSync(`assets/${name}`).toString("base64")}"); }`).join("\n");
writeFileSync(`${outdir}/styles.css`, leafletCss + "\n" + readFileSync("styles.css", "utf8") + "\n" + weatherCss);

const ctx = await esbuild.context({
	entryPoints: ["src/main.ts"],
	bundle: true,
	alias: { leaflet: "leaflet/dist/leaflet-src.esm.js" },
	banner: { js: `/*! Emoji data: emojibase-data\n${readFileSync("node_modules/emojibase-data/LICENSE", "utf8")}\nLeaflet\n${readFileSync("node_modules/leaflet/LICENSE", "utf8")}\n*/` },
	external: ["obsidian", "electron", "@codemirror/*", ...builtins],
	format: "cjs",
	target: "es2018",
	logLevel: "info",
	sourcemap: prod ? false : "inline",
	treeShaking: true,
	outfile: `${outdir}/main.js`,
});

if (prod) {
	await ctx.rebuild();
	ctx.dispose();
} else {
	await ctx.watch();
}
