// Resolves the installed Vitest CLI through Node's module resolution instead of
// hardcoding a node_modules path, so the scripts keep working if the package is
// hoisted differently. Node is the outer process so `--env-file-if-exists` can
// load the root `.env` before Vitest starts; arguments are forwarded unchanged.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const vitestPackagePath = require.resolve("vitest/package.json");
const { bin } = require(vitestPackagePath);
const binEntry = typeof bin === "string" ? bin : bin?.vitest;

if (!binEntry) {
  throw new Error("Could not find the Vitest CLI entry point in vitest/package.json");
}

await import(pathToFileURL(join(dirname(vitestPackagePath), binEntry)).href);
