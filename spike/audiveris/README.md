# Audiveris on the live site: phase 1 results

Date: 2026-11-28. Goal: find out whether Audiveris can run inside the processing
service's container on Azure Container Apps, how big the replica must be, and
whether the notes it finds are good enough. Nothing here is deployed; the real
change goes into `services/processing/Dockerfile` in phase 2.

**Verdict: go.** Audiveris 5.11.0 runs headless in a Debian-based Node image,
works on every test scan even at today's size (0.5 vCPU, 1 GiB), and on a
score with a known answer it found 214 of 215 notes, all with the right pitch.
Recommended size: **1 vCPU, 2 GiB** (about 2.5x faster than today's size, peak
memory under 700 MiB).

## Files

| File | What it does |
| --- | --- |
| `Dockerfile` | `node:24.13.1-trixie-slim` + the pinned Audiveris 5.11.0 `.deb` (sha256 checked) |
| `measure.sh` | runs Audiveris on one PDF exactly as `omr/audiveris.ts` does, under a CPU and memory limit, and prints the time, peak memory (cgroup `memory.peak`) and whether a project was saved |
| `compare.mjs` | reads the `.omr` with the service's own `readOmrProject` and, given the vector original, compares the notes with `extractPdfNotes` |

```bash
docker build --platform linux/amd64 -t pianogo-audiveris-spike spike/audiveris
```
```bash
spike/audiveris/measure.sh scan.pdf 1 2g results/1cpu-2g/scan
```
```bash
node spike/audiveris/compare.mjs scan.pdf results/1cpu-2g/scan/omr/score.omr original.pdf
```

## What the image needed

Three things were not obvious and all three must go into the real Dockerfile:

1. **A glibc base.** The `.deb` is built on Ubuntu 24.04 (glibc 2.39) and
   bundles its own Java, so Alpine (musl) cannot run it. Debian trixie
   (glibc 2.41) can; `apt` pulls in the few X libraries it links against.
2. **Empty desktop folders before installing.** The package's post-install
   script registers a menu entry and a MIME type and fails (`dpkg` exit 3) when
   `/usr/share/applications`, `/usr/share/desktop-directories`,
   `/usr/share/mime/packages` and `/usr/share/icons/hicolor` are missing.
3. **Java settings and fonts.**
   - `-Dsun.java2d.uiScale=1`: at startup Audiveris asks GTK for the screen's
     HiDPI scale (`WellKnowns.enableHiDpiScaling`), even with `-batch`, and
     crashes without `libgtk-3`. Setting the scale makes it skip the check, so
     GTK (about 150 MB) is not needed.
   - `fontconfig` and `fonts-dejavu-core`: without them Java fails with
     "Fontconfig head is null".
   - `-Djava.awt.headless=true` and `-XX:MaxRAMPercentage=75`, all through
     `JAVA_TOOL_OPTIONS`, which the launcher picks up.

The command line the service uses (`-batch -transcribe -save -output … -- file`)
is unchanged in 5.11.0, the project is still saved as `out/score.omr`, and the
log still tags lines with `[score#N]`, which the progress parser relies on.
Audiveris warns "No installed OCR languages": titles, lyrics and tempo text are
not read. Notes do not need OCR, so this was left out to keep the image small.

**Image size (uncompressed, amd64):** current base `node:24.13.1-alpine3.23`
225 MB; `node:24.13.1-trixie-slim` 328 MB; test image 794 MB. Audiveris adds
about 470 MB on top of the Debian base, and the real image will be roughly
550-600 MB larger than today's. Expect a somewhat longer first start after a
deploy or on a new node, while the image is pulled.

## Test scans

| Scan | Pages | Source |
| --- | --- | --- |
| `waltz-scan` | 1 | the repo's `waltz-in-g.musicxml` engraved with LilyPond 2.24, then rasterised at 300 dpi; the LilyPond PDF is the ground truth |
| `Dichterliebe01-scan` | 2 | Audiveris sample PDF, rasterised at 300 dpi |
| `SchbAvMaSample-scan` | 1 | Audiveris sample PDF (dense piano accompaniment), rasterised at 300 dpi |
| `chula-scan` | 1 | Audiveris sample PNG wrapped in a PDF |
| `BachInvention5-photo` | 1 | Audiveris sample: an iPad photo of a printed page, wrapped in a PDF |

All five were checked to have no fonts, and the service's vector reader finds
no notes in them, so the live service would hand all five to Audiveris.

The two Audiveris sample PDFs are vector files in Finale's Maestro font. The
service's vector reader finds their staves but no notes, because it does not
know that font. So Audiveris also covers vector PDFs from Finale (and other
fonts the reader lacks), not only scans.

## Time and memory

Run on an Apple-silicon Mac with Docker Desktop, the amd64 image under
emulation, so **times are pessimistic**; Azure's x86 CPUs should be faster.

| Scan | 0.5 vCPU, 1 GiB (today) | 1 vCPU, 2 GiB | 2 vCPU, 4 GiB |
| --- | --- | --- | --- |
| waltz (1 p) | 63 s, 553 MiB | 24 s, 563 MiB | not run |
| Dichterliebe (2 p) | 97 s, 622 MiB | 40 s, 620 MiB | 27 s, 1276 MiB |
| Schubert (1 p, dense) | 84 s, 611 MiB | 31 s, 627 MiB | 20 s, 905 MiB |
| chula (1 p) | 63 s, 556 MiB | 23 s, 565 MiB | 16 s, 822 MiB |
| Bach photo (1 p) | 106 s, 693 MiB | 42 s, 685 MiB | 29 s, 1372 MiB |

Every run saved a project, and none was killed for running out of memory.
Peak memory rises with the limit only because Java lets its heap grow into
whatever it is allowed (75%); with less it collects garbage sooner and still
finishes. The Node service's own memory comes on top of this and was not
measured here.

- **0.5 vCPU, 1 GiB works**, but leaves under 300 MiB of headroom on a photo
  and takes 1-2 minutes a page.
- **1 vCPU, 2 GiB** is the sweet spot: about 2.5x faster, with 1.3 GiB to spare.
- **2 vCPU, 4 GiB** saves another third of the time and is not worth doubling
  the cost again.

**Cost at 1 vCPU, 2 GiB:** the replica still scales to zero. From memory, the
Consumption plan's free grant is 180,000 vCPU-s and 360,000 GiB-s a month
(check current pricing), which is about 50 replica-hours at this size. Every
request to processing, not only scans, runs at the bigger size.

## Accuracy

Read with the service's own `readOmrProject`, from the 1 vCPU runs. The
results at 0.5 vCPU were identical.

| Scan | Notes | Measures | Against the ground truth |
| --- | --- | --- | --- |
| waltz | 214 | 24 | **214 of 215 notes found (100%), all 214 with the right pitch, no extra notes** |
| Dichterliebe | 400 | 27 | no ground truth; starts with the expected F# minor accidentals |
| Schubert | 436 | 8 | no ground truth; Bb major, plausible |
| chula | 151 | 19 | no ground truth |
| Bach photo | 395 | 3 | no ground truth; **only 3 measures**, so barlines were mostly missed |

Clean scans look very good. The phone photo is the weak case: the notes come
out, but the measure numbers are not reliable, and the piano view steps
through a score by measure. That is a limit of photos, not of this setup. The
UI should say that a flat, straight scan works best.

## Phase 2 check (2026-11-28)

The fixes above are now in `services/processing/Dockerfile`: every stage is
`node:24.13.1-trixie-slim`, since node_modules must match the runtime's C
library because of pdf.js's native canvas package. `docker-compose.yml` builds
processing for `linux/amd64`. The image is 1.02 GB uncompressed (306 MB
compressed).

On the compose stack, through the real services with no CPU limit (under
emulation):

- `waltz-scan.pdf`: uploaded to library, then `POST /annotations` answered
  202 `processing`; `ready` after about 20 s, with 214 notes in 24 measures,
  the same as phase 1. The UI drew the solfège labels next to the right
  noteheads.
- `Dichterliebe01-scan.pdf` (2 pages): `progress` went through sheet 1 of 2 and
  then 2 of 2, and the result was `ready` after about 29 s, with 400 notes on
  both pages.
- One-page scans report no `progress`, because Audiveris tags their log lines
  `[score]`, not `[score#1]`. That behaviour is old, not new; the UI could say
  "reading page 1 of 1" itself (phase 5).
- Processing lint, typecheck and all 120 tests pass against SQL Server, with
  coverage unchanged.

## Phase 3 (2026-11-28)

Processing is sized at 1 vCPU and 2 GiB; library stays at 0.5 vCPU and 1 GiB.
- `infra/setup-azure.sh` keeps the sizes in `CPUS` and `MEMORY` maps and uses
  them both when it creates an app and when it is run again on an existing one.
- `.github/workflows/cd.yml` passes `--cpu`/`--memory` on every deploy, so the
  first deploy after the merge resizes processing, with no change by hand in
  the portal.
- Checked locally: the script's syntax, the workflow with actionlint (whose
  only finding, SC2016 on `'$web'`, is the same on main), `system.yaml`
  against its schema, and that `az containerapp update` accepts `--cpu` and
  `--memory`.
- Not checked: the deploy itself. CD only runs on main, so the Azure side
  (the new size, how long the larger image takes to pull, real scan times on
  x86) is first seen on the deploy of the merge.

## Phase 4 (2026-11-28)

- **Resuming scans.** Migration `002_add_scan_attempts.sql` adds
  `annotations.scan_attempts`. A scan the user asks for starts at 1. On
  startup, `resumeScanJobs` (called in `server.ts` before listening) resumes
  every row still `processing` in the background, counting each resume.
  - After `MAX_SCAN_ATTEMPTS` (3) it marks the scan `failed` instead, so a scan
    that crashes the container can't put it in a crash loop.
  - A resume retries fetching the file from library for about a minute, since
    library may be cold-starting too.
  - Failing a scan only updates its row, so a sheet deleted meanwhile does not
    get its annotation back.
- **Page cap.** `MAX_SCAN_PAGES` (default 10): a longer scan answers 422 with a
  message telling the user to split it, and Audiveris is never started.
- **Tests.** 134 pass (14 new: resume, give up, slow library, sheet gone,
  page cap, config, migration 002 keeps existing rows). Lint and typecheck
  pass, and coverage is unchanged.
- **On compose:** I stopped processing (`docker compose restart`) while it
  read page 1 of the 2-page scan. The new container logged `resuming scans of
  sheets 10`, the poll showed `processing` again within 4 s (never `failed`),
  and it finished both pages: `ready`, 400 notes, `scan_attempts = 2`.
- **Local caveat:** migrations are forward-only and a service refuses to start
  when the database lists a migration it has no file for. Running this branch
  on a local stack and then going back to main's processing needs 002 undone
  by hand, or `docker compose down -v`. On Azure the same holds for rolling
  back code past 002 (ADR-7).

## Phase 6 (2026-11-28)

- **What it is.** `services/processing/tests/smoke/audiveris.smoke.mjs` runs
  the service's compiled code inside the built image: `audiverisPath`, then the
  real `recognise`, then `readOmrProject`. The input is `waltz-scan.pdf`, which
  sits next to it; how the scan was made is in the script's header.
- **What it checks.** At least 200 notes, exactly 24 measures, the first 12
  pitches, and every note on the page.
- **In CI.** The images job builds processing with `load: true`, runs the smoke
  test with a 10-minute limit, and only then pushes. The push reuses the
  builder's cache, so the pushed image is the one that was tested.
- **Run locally.** On the image it passed in about 19 s under emulation (214
  notes, 24 measures). On main's Alpine image without Audiveris it fails with
  exit 1 and "Audiveris is not installed in the image".
- **Checks.** actionlint's only finding (SC2034 on the SQL Server wait loop) is
  already on main. ESLint passes, and Jest does not pick up the script.
- **Not yet seen:** a GitHub Actions run, since nothing is pushed yet.

## What this means for the plan

- Phase 2: put the three image fixes above into `services/processing/Dockerfile`
  (runtime stage on `node:24.13.1-trixie-slim`, keep `USER node`). Set
  `AUDIVERIS_PATH=/opt/audiveris/bin/Audiveris`, which is already one of the
  code's default paths.
- Phase 3: change processing to `--cpu 1 --memory 2Gi`.
- Phase 4 and the page cap: at about 20-40 s a page on Azure (to be confirmed
  there), 10 pages is 5-7 minutes. That is within the 15-minute timeout but long
  enough that a job can be lost to a scale-in, so making jobs resumable matters.
- Phase 6: `waltz-scan` makes a good CI smoke test. It is generated from a
  fixture the repo already has, so there is no licensing question; the Audiveris
  sample scans should stay out of the repo. Check that the result is at least
  200 notes, so the test is not flaky.
- Still not verified: running on Azure itself (real x86 speed, image pull time
  on a cold start, the 1 vCPU / 2 GiB setting). That happens on the first
  deploy in phase 3.
