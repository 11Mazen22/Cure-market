#!/usr/bin/env node
/**
 * Edge Function handler registration guard (B-07).
 *
 * Newly built Edge Runtime artifacts (first observed 2026-10-17; last known-good
 * build 2026-10-06) only dispatch requests to an explicitly registered handler
 * (`Deno.serve(...)` or the std `serve(...)` wrapper). A bare `export default
 * handler` boots the isolate but never invokes the handler, producing a 150 s
 * wall-clock kill / 504 on the client.
 *
 * This guard fails lint if a function entrypoint relies on a default export
 * without registering a server. `main/` is the self-hosted runtime dispatcher,
 * not a cloud function, so it is skipped.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(process.cwd(), "supabase", "functions");
const SKIP = new Set(["main"]);
const failures = [];
const inspected = [];

for (const name of readdirSync(ROOT)) {
  if (name.startsWith("_") || SKIP.has(name)) continue;
  const path = join(ROOT, name, "index.ts");
  let text;
  try {
    if (!statSync(path).isFile()) continue;
    text = readFileSync(path, "utf8");
  } catch {
    continue;
  }

  inspected.push(name);
  const hasDefault = /export\s+default\b/.test(text);
  const registersServer = /\bDeno\.serve\s*\(/.test(text) || /(^|\n)\s*(?:await\s+)?serve\s*\(/.test(text);

  if (hasDefault && !registersServer) {
    failures.push(`${name}/index.ts: default export without Deno.serve()/serve() — requests will hang (B-07)`);
  }
  if (!hasDefault && !registersServer) {
    failures.push(`${name}/index.ts: no handler registration found (neither export default nor Deno.serve()/serve())`);
  }
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`FAIL  ${failure}`);
  process.exit(1);
}

console.log(`Edge handler guard: OK (${inspected.length} function entrypoints explicitly registered)`);
