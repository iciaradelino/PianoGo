/* global console, process */
// Smoke test of the real Audiveris inside the processing image (ADR-9, ADR-10).
//
// The unit tests fake Audiveris, so they can't notice the image losing it or
// a new release changing its command line, log or output. This runs the
// service's own compiled code in the built image on one scanned page whose
// notes are known, through the same path a scan takes in production:
// audiverisPath -> recognise (the real program) -> readOmrProject.
//
// CI runs it before pushing the image:
//
//   docker run --rm -v "$PWD/services/processing/tests/smoke:/smoke:ro" \
//     --entrypoint node <image> /smoke/audiveris.smoke.mjs
//
// waltz-scan.pdf is tests/processing/fixtures/waltz-in-g.musicxml engraved
// with LilyPond 2.24 (musicxml2ly, then lilypond -dpaper-size="letter") and
// rasterised in greyscale at 300 dpi (pdftoppm -r 300 -gray, then img2pdf
// --pagesize Letter), so it has no fonts and is read as a scan. The vector
// LilyPond PDF has 215 notes; Audiveris 5.11.0 finds 214, all with the right
// pitch, in 24 measures.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const dist = process.env.PROCESSING_DIST ?? "/app/dist/processing";
const { audiverisPath, recognise } = require(path.join(dist, "omr/audiveris.js"));
const { readOmrProject } = require(path.join(dist, "omr/read-omr.js"));

const here = path.dirname(fileURLToPath(import.meta.url));
const pdf = fs.readFileSync(path.join(here, "waltz-scan.pdf"));
// US Letter, in points, as the service measures it with pdf.js.
const pages = [{ width: 612, height: 792 }];

// Lower than 214 so that a small change between Audiveris releases does not
// fail the build, but far above what a broken setup produces (0).
const MIN_NOTES = 200;
const MEASURES = 24;
const FIRST_NOTES = "G4 B4 D5 C5 B4 A4 B4 A4 G4 G4 E5 D5";

function fail(message) {
  console.error(`audiveris smoke test FAILED: ${message}`);
  process.exit(1);
}

const executable = audiverisPath();
if (!executable) fail("Audiveris is not installed in the image (audiverisPath() is null).");
console.log(`Audiveris: ${executable}`);

const started = Date.now();
let project;
try {
  project = await recognise(pdf, pages.length);
} catch (error) {
  fail(`recognise threw: ${error instanceof Error ? error.message : error}`);
}
const seconds = ((Date.now() - started) / 1000).toFixed(1);

const notes = readOmrProject(project, pages);
const measures = new Set(notes.map((note) => note.measure)).size;
const name = (note) => `${note.step}${["bb", "b", "", "#", "##"][note.alter + 2]}${note.octave}`;
const first = notes.slice(0, 12).map(name).join(" ");
console.log(`read in ${seconds} s: ${notes.length} notes, ${measures} measures; first: ${first}`);

if (notes.length < MIN_NOTES) fail(`expected at least ${MIN_NOTES} notes, got ${notes.length}.`);
if (measures !== MEASURES) fail(`expected ${MEASURES} measures, got ${measures}.`);
if (first !== FIRST_NOTES) fail(`expected the first notes to be "${FIRST_NOTES}".`);
if (notes.some((note) => note.page !== 1 || note.x < 0 || note.x > 612 || note.y < 0 || note.y > 792)) {
  fail("a note lies outside the page.");
}
console.log("audiveris smoke test passed");
