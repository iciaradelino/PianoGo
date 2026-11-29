// Reads an Audiveris project with the processing service's own readOmrProject
// and, when the scan was made from a vector PDF the service can read, compares
// the notes with those extractPdfNotes finds in the original.
//
//   node compare.mjs <scan.pdf> <score.omr> [original.pdf]
//
// Needs `npm run build` in services/processing first.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const dist = path.join(here, "../../services/processing/dist/processing");
const { readOmrProject } = require(path.join(dist, "omr/read-omr.js"));
const { extractPdfNotes } = require(path.join(dist, "pdf/extract.js"));

const [scanPath, omrPath, originalPath] = process.argv.slice(2);
const name = (note) => `${note.step}${["bb", "b", "", "#", "##"][note.alter + 2]}${note.octave}`;
const centre = (note) => ({ x: note.x + note.width / 2, y: note.y + note.height / 2 });

const scan = await extractPdfNotes(new Uint8Array(fs.readFileSync(scanPath)));
const omrNotes = readOmrProject(fs.readFileSync(omrPath), scan.pages);
const measures = new Set(omrNotes.map((note) => note.measure));
console.log(
  `${path.basename(scanPath)}: vector notes in the scan ${scan.notes.length} (0 means it is treated as a scan), ` +
    `Audiveris notes ${omrNotes.length}, measures ${measures.size}`,
);
console.log(`  first notes: ${omrNotes.slice(0, 16).map(name).join(" ")}`);

if (originalPath) {
  const truth = (await extractPdfNotes(new Uint8Array(fs.readFileSync(originalPath)))).notes;
  if (truth.length === 0) {
    console.log("  original: the service's vector reader finds no notes in it, so no ground truth");
  } else {
    // Each true note is matched to the closest unused Audiveris note on the
    // same page, horizontally within one staff space and vertically within
    // three (a wrong pitch is a vertical offset of half a space per step).
    const used = new Set();
    let found = 0;
    let samePitch = 0;
    for (const note of truth) {
      const c = centre(note);
      let best = -1;
      let bestDistance = Infinity;
      omrNotes.forEach((candidate, index) => {
        if (used.has(index) || candidate.page !== note.page) return;
        const d = centre(candidate);
        const dx = Math.abs(d.x - c.x);
        const dy = Math.abs(d.y - c.y);
        if (dx > note.staffSpace || dy > 3 * note.staffSpace) return;
        if (dx + dy < bestDistance) {
          bestDistance = dx + dy;
          best = index;
        }
      });
      if (best < 0) continue;
      used.add(best);
      found++;
      if (name(omrNotes[best]) === name(note)) samePitch++;
    }
    const pct = (a, b) => `${b ? ((100 * a) / b).toFixed(0) : 0}%`;
    console.log(
      `  vs original (${truth.length} notes): found ${found} (${pct(found, truth.length)}), ` +
        `right pitch ${samePitch} (${pct(samePitch, truth.length)} of all, ${pct(samePitch, found)} of found), ` +
        `extra ${omrNotes.length - used.size}`,
    );
  }
}
