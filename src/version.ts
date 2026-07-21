import { readFileSync } from "node:fs";

export function readPackageVersion(): string {
  const packageUrl = new URL("../package.json", import.meta.url);
  const packageJson = JSON.parse(readFileSync(packageUrl, "utf8")) as {
    version?: unknown;
  };
  if (
    typeof packageJson.version !== "string" ||
    packageJson.version.length === 0
  ) {
    throw new Error("package.json must contain a non-empty version");
  }
  return packageJson.version;
}
