#!/usr/bin/env node
/**
 * Reproducible client bundle splitter for AUDIT_PLAN Phase 0.
 * Wraps tools/extract_modules.py so client-hot-486/ uses the exact same
 * System.register splitting rules as client-hot/.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
let input = '';
let outdir = 'client-hot-486';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--input' && args[i + 1]) {
    input = args[++i];
  } else if (args[i] === '--outdir' && args[i + 1]) {
    outdir = args[++i];
  }
}

if (!input) {
  console.error('Usage: node tools/audit/split-client.mjs --input <path/to/index.js> [--outdir client-hot-486]');
  process.exit(1);
}

const absInput = resolve(input);
const absOutdir = resolve(outdir);
if (!existsSync(absInput)) {
  console.error('Input file not found:', absInput);
  process.exit(1);
}

execFileSync(
  'python3',
  ['tools/extract_modules.py', '--input', absInput, '--outdir', absOutdir],
  { stdio: 'inherit' },
);
