#!/usr/bin/env node
/**
 * qa/fnv-file.mjs — print the FNV-1a 32-bit hash of a file with CRLF→LF
 * normalization applied (the same normalization the deployed-bundle copy
 * goes through). Used by the repo↔deployed drift matrix: pair this hash
 * with the hash of the management-API bundle content computed in the
 * session harness (same algorithm, same normalization).
 *
 * USAGE: node scripts/qa/fnv-file.mjs <file>
 */
import { readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('usage: node scripts/qa/fnv-file.mjs <file>');
  process.exit(2);
}
const raw = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/\n$/, '');
let h = 0x811c9dc5;
for (let i = 0; i < raw.length; i++) {
  h ^= raw.charCodeAt(i);
  h = Math.imul(h, 0x01000193);
  h = h >>> 0;
}
console.log(`${raw.length}\t${h.toString(16).padStart(8, '0')}\t${file}`);
