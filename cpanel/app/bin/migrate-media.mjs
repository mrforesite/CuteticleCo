#!/usr/bin/env node
/**
 * Media Migration Utility — Exports existing logos, gallery images, and service photos
 * from the Replit workspace into a local persistent storage directory ready to upload
 * to /home/biashara/storage/cuteticle/public/.
 *
 * Usage:
 *   node cpanel/app/bin/migrate-media.mjs ./exported-media
 */

import fs from "node:fs";
import path from "node:path";

const outDir = path.resolve(process.argv[2] || "./exported-media/public");
fs.mkdirSync(outDir, { recursive: true });

const sourceDir = path.resolve("artifacts/cuteticle-co/public/images");
let copied = 0;

if (fs.existsSync(sourceDir)) {
  for (const entry of fs.readdirSync(sourceDir)) {
    const src = path.join(sourceDir, entry);
    const dst = path.join(outDir, entry);
    if (fs.statSync(src).isFile() && /\.(jpe?g|png|webp|gif)$/i.test(entry)) {
      if (!fs.existsSync(dst)) {
        fs.copyFileSync(src, dst);
        copied++;
      }
    }
  }
}

console.log(`Exported ${copied} image asset(s) to ${outDir}`);
console.log("Upload this folder's contents to /home/biashara/storage/cuteticle/public/ on cPanel.");
