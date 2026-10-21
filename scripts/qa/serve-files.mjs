#!/usr/bin/env node
/**
 * serve-files.mjs — tiny static file server for the deployment bridge.
 *
 * The MCP deployment path takes file *contents*, not paths. Serving the
 * workspace over localhost lets the deploy step read the exact bytes from
 * disk (no transcription) while keeping the server read-only and bound to
 * 127.0.0.1.
 *
 * USAGE: node scripts/qa/serve-files.mjs <root> [port]
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? ".");
const port = Number(process.argv[3] ?? 8791);

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    const target = path.resolve(root, rel);
    if (!target.startsWith(root)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    const body = await readFile(target);
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": body.length });
    res.end(body);
  } catch {
    res.writeHead(404).end("not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`serving ${root} on http://127.0.0.1:${port}`);
});
