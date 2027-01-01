import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { logger } from "@glaze/core/backend";

type PackageInfo = { name: string; version: string };

let cachedInfo: PackageInfo | null = null;

function loadPackageInfo(): PackageInfo {
  if (cachedInfo) return cachedInfo;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    // Bundled backend: build/main/index.js -> runtime/package.json
    path.join(here, "..", "..", "package.json"),
    // Source run via tsx: main/handlers/app.ts -> project package.json
    path.join(here, "..", "..", "..", "package.json"),
    path.join(process.cwd(), "package.json"),
  ];
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, "utf-8")) as {
        productName?: unknown;
        name?: unknown;
        version?: unknown;
      };
      const name =
        (typeof parsed.productName === "string" && parsed.productName.trim()) ||
        (typeof parsed.name === "string" && parsed.name.trim()) ||
        "Longman Exams Dictionary";
      const version = typeof parsed.version === "string" && parsed.version.trim() ? parsed.version.trim() : "unknown";
      cachedInfo = { name, version };
      return cachedInfo;
    } catch {
      /* try next candidate */
    }
  }
  cachedInfo = { name: "Longman Exams Dictionary", version: "unknown" };
  return cachedInfo;
}

export const appHandlers = {
  getInfo: async () => {
    logger.info("app", "App info requested");
    const info = loadPackageInfo();
    return {
      name: info.name,
      version: info.version,
      environment: process.env.NODE_ENV || "production",
    };
  },
};
