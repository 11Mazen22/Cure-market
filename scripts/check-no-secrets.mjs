#!/usr/bin/env node
/**
 * check-no-secrets.mjs — repository gate against committed credential material.
 *
 * Scans source, scripts, supabase, docs and env-example files. Prints only
 * file/line/class/fingerprint information — never secret values.
 *
 * ALLOWED (reported as info, exit 0):
 *   - Supabase anon/publishable keys (public client keys; protected by RLS)
 *   - truncated JWT fragments in documentation (unusable)
 *   - Firebase/Google client API keys (AIza…), public by design
 *   - localhost / default / placeholder postgres URLs
 *
 * FAILING classes (exit 1):
 *   - JWTs with role authenticated / service_role / unknown
 *   - sb_secret_* keys and private-key PEM blocks
 *   - GitHub / AWS / OpenAI / SendGrid / Slack token shapes
 *   - plausible real FANAR_API_KEY values
 *   - non-local postgres URLs carrying real-looking credentials
 *
 * Machine-local env files (.env, .env.local, …) are skipped — they are the
 * sanctioned location for local credentials and must stay git-ignored.
 * `.env.example` files ARE scanned.
 *
 * Usage:
 *   node scripts/check-no-secrets.mjs [--strict] [--root <dir>]
 *   --strict also fails on anon JWTs; use it to verify legacy workspaces.
 */
import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.resolve(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(path.dirname(here), "..");

const argv = process.argv.slice(2);
let strict = false;
let root = repoRoot;
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === "--strict") strict = true;
  else if (argv[i] === "--root" && argv[i + 1]) {
    root = path.resolve(argv[i + 1]);
    i += 1;
  }
}

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", ".next", ".turbo", "coverage", ".cache", "out"]);
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|icns|woff2?|ttf|eot|otf|zip|gz|tgz|7z|rar|pdf|docx?|pptx?|xlsx?|mp[34]|mov|wav|webm|jar|keystore|jks|apk|aab|exe|dll|so|dylib|class|bin|dat|pack|idx|node|wasm)$/i;
const MAX_BYTES = 2 * 1024 * 1024;

const sha12 = (s) => createHash("sha256").update(s, "utf8").digest("hex").slice(0, 12);

const placeholderish = (s) => {
  if (!s || s.length < 8) return true;
  if (new Set(s).size === 1) return true;
  return /(password|passwd|changeme|placeholder|example|dummy|fake|test|sample|xxxx|todo|replace|your[_-]?|project[_-]?ref|\*{2,}|<|>|\[|\]|\{|\}|\.\.\.)/i.test(s);
};

function decodeJwtPayload(token) {
  try {
    const seg = token.split(".")[1];
    const b64 = seg.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 ? "=".repeat(4 - (b64.length % 4)) : "";
    return JSON.parse(Buffer.from(b64 + pad, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

const JWT_FULL = /eyJ[A-Za-z0-9_-]{6,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{4,}/g;
const JWT_PARTIAL = /eyJ[A-Za-z0-9_-]{10,}/;
const SB_SECRET = /sb_secret_[A-Za-z0-9_-]{6,}/g;
const SB_PUBLISHABLE = /sb_publishable_[A-Za-z0-9_-]{6,}/g;
const PRIV_KEY = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const GITHUB_TOKEN = /gh[pousr]_[A-Za-z0-9]{30,}/g;
const AWS_KEY = /AKIA[0-9A-Z]{16}/g;
const OPENAI_KEY = /\bsk-[A-Za-z0-9_-]{20,}\b/g;
const SENDGRID_KEY = /SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g;
const SLACK_TOKEN = /xox[abprs]-[A-Za-z0-9-]{10,}/g;
const GOOGLE_KEY = /AIza[0-9A-Za-z_-]{30,}/g;
const FANAR_ASSIGN = /FANAR_API_KEY\s*[:=]\s*["']?([A-Za-z0-9_.-]{12,})/g;
const GENERIC_ASSIGN = /\b([A-Za-z0-9_]*(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY)[A-Za-z0-9_]*)\s*[:=]\s*["']?([A-Za-z0-9_-]{16,})/gi;
const PG_URL = /postgres(?:ql)?:\/\/[^\s"'<>)\]]+/g;

const findings = [];
const info = [];

function report(action, file, line, cls, detail, fp) {
  const entry = { file, line, cls, detail, fp };
  (action === "fail" ? findings : info).push(entry);
}

function scanLines(rel, source) {
  const lines = source.split(/\r?\n/);
  lines.forEach((line, i) => {
    const n = i + 1;
    let hadFull = false;
    for (const m of line.matchAll(JWT_FULL)) {
      hadFull = true;
      const payload = decodeJwtPayload(m[0]);
      const role = payload && typeof payload.role === "string" ? payload.role : "unknown";
      const fp = sha12(m[0]);
      if (role === "anon") {
        if (strict) report("fail", rel, n, "jwt-anon(strict)", "anon JWT present", fp);
        else report("info", rel, n, "jwt-anon", "public client key", fp);
      } else if (role === "service_role") {
        report("fail", rel, n, "jwt-service-role", "privileged JWT", fp);
      } else if (role === "authenticated") {
        report("fail", rel, n, "jwt-authenticated", "user/session JWT", fp);
      } else {
        report("fail", rel, n, "jwt-unknown-role", `role=${role}`, fp);
      }
    }
    if (!hadFull && JWT_PARTIAL.test(line)) {
      report("info", rel, n, "jwt-partial", "truncated JWT fragment", null);
    }
    for (const m of line.matchAll(SB_SECRET)) report("fail", rel, n, "sb-secret", "secret API key", sha12(m[0]));
    for (const m of line.matchAll(SB_PUBLISHABLE)) report("info", rel, n, "sb-publishable", "public client key", sha12(m[0]));
    if (PRIV_KEY.test(line)) {
      const inline = line.replace(/^.*?-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/, "");
      let body = inline;
      if (!/-----END/.test(body)) {
        for (let k = i + 1; k < Math.min(lines.length, i + 60); k += 1) {
          if (/-----END/.test(lines[k])) break;
          body += lines[k];
        }
      } else {
        body = body.replace(/-----END [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*$/, "");
      }
      const bodyChars = (body.replace(/\\n/g, "").match(/[A-Za-z0-9+/=]/g) || []).length;
      if (bodyChars >= 80) report("fail", rel, n, "private-key", "PEM private key block", null);
      else report("info", rel, n, "private-key-placeholder", "empty/placeholder PEM block", null);
    }
    for (const m of line.matchAll(GITHUB_TOKEN)) report("fail", rel, n, "github-token", "GitHub token shape", sha12(m[0]));
    for (const m of line.matchAll(AWS_KEY)) report("fail", rel, n, "aws-key", "AWS access key shape", sha12(m[0]));
    for (const m of line.matchAll(OPENAI_KEY)) report("fail", rel, n, "openai-key", "OpenAI key shape", sha12(m[0]));
    for (const m of line.matchAll(SENDGRID_KEY)) report("fail", rel, n, "sendgrid-key", "SendGrid key shape", sha12(m[0]));
    for (const m of line.matchAll(SLACK_TOKEN)) report("fail", rel, n, "slack-token", "Slack token shape", sha12(m[0]));
    for (const m of line.matchAll(GOOGLE_KEY)) report("info", rel, n, "google-client-key", "Firebase client key (public by design)", sha12(m[0]));
    for (const m of line.matchAll(FANAR_ASSIGN)) {
      const value = m[1];
      const suspicious = value.length >= 24 && !placeholderish(value) && !/(dummy|fake|example|sample|local|change)/i.test(value);
      if (suspicious) report("fail", rel, n, "fanar-key", "plausible real provider key", sha12(value));
      else report("info", rel, n, "fanar-placeholder", "test/placeholder value", sha12(value));
    }
    for (const m of line.matchAll(GENERIC_ASSIGN)) {
      const name = m[1];
      if (/FANAR/i.test(name)) continue; // covered by the dedicated FANAR rule
      const value = m[2];
      const nextChar = line.slice(m.index + m[0].length, m.index + m[0].length + 1);
      const callOrAccess = nextChar === "(" || nextChar === "[" || nextChar === "{" || nextChar === ".";
      const fixtureLike = /(0123456789|1234567890|abcdef012345|deadbeef|ExponentPushToken)/i.test(value);
      const suspicious =
        !callOrAccess && !fixtureLike && value.length >= 16 && !placeholderish(value) &&
        !/^(true|false|null|undefined|production|development|staging|localhost)$/i.test(value);
      if (suspicious) report("fail", rel, n, "generic-secret", `${name.toUpperCase()} assignment`, sha12(value));
      else if (!callOrAccess) report("info", rel, n, "generic-placeholder", `${name.toUpperCase()} non-failing shape`, sha12(value));
    }
    for (const m of line.matchAll(PG_URL)) {
      const parsed = m[0].match(/^postgres(?:ql)?:\/\/(?:([^:@/\s]+)(?::([^@/\s]*))?@)?([^/:\s?]+)/);
      const user = parsed && parsed[1] ? parsed[1] : null;
      const pass = parsed && typeof parsed[2] === "string" ? parsed[2] : null;
      const host = parsed && parsed[3] ? parsed[3] : "";
      if (!user || pass === null) continue;
      const localHost = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/.test(host);
      const allowedPass = pass === "postgres" || pass === "***" || placeholderish(pass);
      const allowedHost = localHost || /(HOST|YOUR|EXAMPLE|PROJECT|REF|CLUSTER|<|>)/i.test(host);
      if (allowedPass || allowedHost) {
        report("info", rel, n, "pg-url-allowed", `host=${host}`, sha12(m[0]));
      } else {
        report("fail", rel, n, "pg-url-credentials", `host=${host}`, sha12(m[0]));
      }
    }
  });
}

async function walk(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      await walk(full);
      continue;
    }
    if (!entry.isFile()) continue;
    if (path.resolve(full) === here) continue;
    if (BINARY_EXT.test(entry.name)) continue;
    const isEnvFile = entry.name === ".env" || entry.name.startsWith(".env.") && entry.name !== ".env.example" || entry.name.endsWith(".env.local");
    if (isEnvFile && entry.name !== ".env.example") continue;
    const rel = path.relative(root, full).replace(/\\/g, "/");
    let source;
    try {
      const buf = await readFile(full);
      if (buf.byteLength > MAX_BYTES) continue;
      if (buf.subarray(0, 4096).includes(0)) continue;
      source = buf.toString("utf8");
    } catch {
      continue;
    }
    scanLines(rel, source);
  }
}

await walk(root);

const scope = path.relative(process.cwd(), root) || ".";
if (info.length) {
  console.log(`Secret scan info (${info.length}) — non-failing, review if unexpected:`);
  for (const f of info) console.log(`  info  ${f.file}:${f.line}  ${f.cls}${f.fp ? ` fp=${f.fp}` : ""}`);
}
if (findings.length) {
  console.error(`Secret scan FAILED — ${findings.length} finding(s) in ${scope}:`);
  for (const f of findings) console.error(`  FAIL  ${f.file}:${f.line}  ${f.cls}${f.fp ? ` fp=${f.fp}` : ""}  ${f.detail}`);
  console.error("Remove the credential, move it to a machine-local env file, or use a secret manager.");
  process.exit(1);
}
console.log(`No forbidden credentials found in ${scope}${strict ? " (strict: anon JWTs also checked)" : ""}.`);
