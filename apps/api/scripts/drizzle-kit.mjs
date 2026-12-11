// Resolves the installed Drizzle Kit CLI through Node's module resolution instead
// of hardcoding a node_modules path, so the scripts keep working if the package is
// hoisted differently. Node is the outer process so `--env-file-if-exists` can
// load the root `.env` before Drizzle Kit reads `drizzle.config.ts`; values that
// are already in the environment (CI, deployment) still take precedence.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

// `drizzle-kit/package.json` is not an exported subpath, so the package root is
// taken from its resolvable entry point and the manifest is read from there.
const packageRoot = dirname(require.resolve("drizzle-kit"));
const { bin } = require(join(packageRoot, "package.json"));
const binEntry = typeof bin === "string" ? bin : bin?.["drizzle-kit"];

if (!binEntry) {
  throw new Error(
    "Could not find the Drizzle Kit CLI entry point in drizzle-kit/package.json",
  );
}

await import(pathToFileURL(join(packageRoot, binEntry)).href);
