import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
export { default as moment } from "moment";
export const momentPath = pathToFileURL(createRequire(import.meta.url).resolve("moment")).href;
export const momentExport = "export { default as moment } from " + JSON.stringify(momentPath) + ";";
