// Shared esbuild harness for loading the real backend handlers in unit tests,
// stubbing only @glaze/core/backend (logger + app paths; the Glaze SDK is
// unavailable in CI). The app stub reads LED_TEST_USERDATA at call time so
// tests can point persistence at a temp directory.
import { build } from "esbuild";
import fs from "node:fs/promises";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

type LegacyModule = Module & { _compile(code: string, filename: string): void };
const moduleFactory = Module as unknown as { _nodeModulePaths(from: string): string[] };

async function loadBundled(entryPath: string) {
  const bundled = await build({
    entryPoints: [entryPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
    plugins: [{
      name: "test-backend-glaze",
      setup(builder) {
        builder.onResolve({ filter: /^@glaze\/core\/backend$/ }, () => ({ path: "backend", namespace: "test-glaze" }));
        builder.onLoad({ filter: /.*/, namespace: "test-glaze" }, () => ({
          contents: "export const logger={info(){},warn(){},error(){}}; export const app={getPath:()=>process.env.LED_TEST_USERDATA||\"/tmp/led-test-userdata\"};",
          loader: "js",
        }));
        builder.onLoad({ filter: /dictionary\.ts$/ }, async (args) => ({
          contents: (await fs.readFile(args.path, "utf8")).replaceAll("import.meta.url", JSON.stringify(pathToFileURL(args.path).href)),
          loader: "ts",
        }));
      },
    }],
  });
  const handlerModule = new Module(entryPath) as LegacyModule;
  handlerModule.filename = entryPath;
  handlerModule.paths = moduleFactory._nodeModulePaths(path.dirname(entryPath));
  handlerModule._compile(bundled.outputFiles[0].text, entryPath);
  return handlerModule.exports;
}

let cachedDictionary: typeof import("../main/handlers/dictionary.ts") | null = null;
let cachedLibrary: typeof import("../main/handlers/library.ts") | null = null;

export async function loadDictionaryHandlers(): Promise<typeof import("../main/handlers/dictionary.ts")> {
  if (cachedDictionary) return cachedDictionary;
  cachedDictionary = (await loadBundled(path.join(projectRoot, "main/handlers/dictionary.ts"))) as typeof import("../main/handlers/dictionary.ts");
  return cachedDictionary;
}

export async function loadLibraryHandlers(): Promise<typeof import("../main/handlers/library.ts")> {
  if (cachedLibrary) return cachedLibrary;
  cachedLibrary = (await loadBundled(path.join(projectRoot, "main/handlers/library.ts"))) as typeof import("../main/handlers/library.ts");
  return cachedLibrary;
}
