// Shared esbuild harness for loading the real backend handlers in unit tests,
// stubbing only @glaze/core/backend's logger (the Glaze SDK is unavailable in CI).
import { build } from "esbuild";
import fs from "node:fs/promises";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const handlerPath = path.join(projectRoot, "main/handlers/dictionary.ts");

let cached: typeof import("../main/handlers/dictionary.ts") | null = null;

export async function loadDictionaryHandlers() {
  if (cached) return cached;
  const bundled = await build({
    entryPoints: [handlerPath],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
    logLevel: "silent",
    plugins: [{
      name: "test-backend-logger",
      setup(builder) {
        builder.onResolve({ filter: /^@glaze\/core\/backend$/ }, () => ({ path: "backend", namespace: "test-logger" }));
        builder.onLoad({ filter: /.*/, namespace: "test-logger" }, () => ({
          contents: "export const logger={info(){},warn(){},error(){}};",
          loader: "js",
        }));
        builder.onLoad({ filter: /dictionary\.ts$/ }, async (args) => ({
          contents: (await fs.readFile(args.path, "utf8")).replaceAll("import.meta.url", JSON.stringify(pathToFileURL(args.path).href)),
          loader: "ts",
        }));
      },
    }],
  });
  // The CJS loader internals below are private Node APIs with no types in
  // @types/node; name exactly the surface the harness relies on.
  type LegacyModule = Module & { _compile(code: string, filename: string): void };
  const moduleFactory = Module as unknown as { _nodeModulePaths(from: string): string[] };
  const handlerModule = new Module(handlerPath) as LegacyModule;
  handlerModule.filename = handlerPath;
  handlerModule.paths = moduleFactory._nodeModulePaths(path.dirname(handlerPath));
  handlerModule._compile(bundled.outputFiles[0].text, handlerPath);
  cached = handlerModule.exports as typeof import("../main/handlers/dictionary.ts");
  return cached;
}
