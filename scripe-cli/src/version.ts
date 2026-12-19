import { existsSync, readFileSync } from "node:fs";

// Source lives in src/ and the compiled CLI lives in dist/src/.
const sourcePackage = new URL("../package.json", import.meta.url);
const packageFile = existsSync(sourcePackage) ? sourcePackage : new URL("../../package.json", import.meta.url);
export const CLI_VERSION: string = JSON.parse(readFileSync(packageFile, "utf8")).version;
