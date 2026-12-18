import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const SRC_DIR = path.join(ROOT_DIR, 'node_modules', 'pdfjs-dist', 'build');
const DEST_DIR = path.join(ROOT_DIR, 'vendor', 'pdfjs');
const FILES = ['pdf.min.mjs', 'pdf.worker.min.mjs'];

function main() {
  if (!fs.existsSync(SRC_DIR)) {
    throw new Error(`pdfjs-dist build directory not found at ${SRC_DIR}. Run npm install first.`);
  }

  fs.mkdirSync(DEST_DIR, { recursive: true });

  for (const filename of FILES) {
    const src = path.join(SRC_DIR, filename);
    const dest = path.join(DEST_DIR, filename);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing expected PDF.js build file: ${src}`);
    }
    fs.copyFileSync(src, dest);
    console.log(`Synced ${filename} -> ${path.relative(ROOT_DIR, dest)}`);
  }
}

main();
