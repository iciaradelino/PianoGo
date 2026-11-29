import { identifyGlyphs, type ClefLetter, type MusicSymbol } from "./music-glyphs";
import type { Curve, PageContent, PlacedGlyph, Segment } from "./read-page";

/**
 * Turns the glyphs and lines of one page into named notes.
 *
 * Pitch comes from where a notehead sits on its staff, measured in half staff
 * spaces ("steps") up from the bottom line, read through the clef before it,
 * the key signature and any accidental earlier in the same bar.
 */

export const STEPS = ["C", "D", "E", "F", "G", "A", "B"] as const;
export type Step = (typeof STEPS)[number];

/** Semitones above C of each natural note, as `noteName` expects. */
export const STEP_SEMITONES: Record<Step, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

export type PdfNote = {
  /** Notehead box in page points, origin at the top left. */
  x: number;
  y: number;
  width: number;
  height: number;
  staffSpace: number;
  /** Bottom line of the note's staff, for labels placed under it. */
  staffBottom: number;
  step: Step;
  alter: number;
  octave: number;
  measure: number;
  /** Held on from the note before it by a tie, so not struck again. */
  tied: boolean;
};

type Staff = {
  top: number;
  bottom: number;
  space: number;
  left: number;
  right: number;
  barlines: number[];
};

/** `step` is the clef's own line, in steps up from the staff's reference line. */
export type Clef = { letter: ClefLetter; octaveShift: number; step: number };
/** Alteration of each step index (C = 0 … B = 6) in the key signature. */
export type Key = Map<number, number>;

/** A tie that runs off the end of a system, by staff and pitch. */
export type OpenTie = { staff: number; step: Step; octave: number; alter: number };

/** What carries over from one system, or page, to the next. */
export type ScoreContext = {
  clefs: Clef[];
  keys: Key[];
  measure: number;
  openTies: OpenTie[];
};

export function emptyContext(): ScoreContext {
  return { clefs: [], keys: [], measure: 1, openTies: [] };
}

const MIN_STAFF_LINE_LENGTH = 40;
const MAX_STAFF_LINE_THICKNESS = 1.6;
const SPACING_TOLERANCE = 0.15;
const MIN_STAFF_SPACE = 2;
const MAX_STAFF_SPACE = 30;
// Ledger notes rarely sit more than six ledger lines away from their staff.
const MAX_STEPS_OUTSIDE_STAFF = 14;
// An accidental sits at most this many staff spaces left of its notehead.
const ACCIDENTAL_REACH = 5;
// Key signature symbols are packed closer together than this.
const KEY_SIGNATURE_GAP = 2.5;
const KEY_SIGNATURE_REACH = 3;
// A note's own accidental is drawn at most this far (in staff spaces) before it.
const NOTE_ACCIDENTAL_GAP = 1;
// Barline ends may overshoot the outer staff lines by their own thickness.
const BARLINE_END_TOLERANCE = 0.3;
// Strokes of one double or repeat barline are closer than this, in staff
// spaces; the narrowest real bar, one note, is about three spaces wide.
const BARLINE_GROUP_GAP = 1.5;
// An ottava line starts, and its dashes follow each other, within this many
// staff spaces.
const OTTAVA_LINE_REACH = 2;
// Height of the middle of an ottava number above its baseline, in ems.
const OTTAVA_MIDDLE = 0.35;
// Pieces of one vertical line sit at the same x, give or take this.
const STRAIGHT_X_TOLERANCE = 0.2;
// How far beside a notehead a stem can be attached.
const STEM_REACH = 0.3;
// How far, in staff spaces, a tie's tip can sit from the notehead it joins.
const TIE_REACH_X = 1.5;
const TIE_REACH_Y = 1.5;

// Diatonic number (octave * 7 + step index) of each clef's own line.
const CLEF_PITCH: Record<ClefLetter, number> = {
  G: 4 * 7 + 4, // G4
  F: 3 * 7 + 3, // F3
  C: 4 * 7 + 0, // C4
};

export const TREBLE: Clef = { letter: "G", octaveShift: 0, step: 2 };

/** Step index (C = 0 … B = 6) of a diatonic number. */
export function stepIndexOf(diatonic: number) {
  return ((diatonic % 7) + 7) % 7;
}

type Line = { at: number; start: number; end: number };

function joinLines(segments: Segment[]) {
  const sorted = segments
    .filter((segment) => segment.thickness <= MAX_STAFF_LINE_THICKNESS)
    .sort((a, b) => a.at - b.at || a.start - b.start);
  const lines: Line[] = [];
  for (const segment of sorted) {
    const match = lines.find(
      (line) =>
        Math.abs(line.at - segment.at) < 0.3 &&
        segment.start <= line.end + 2 &&
        segment.end >= line.start - 2,
    );
    if (match) {
      // Weighted by length, so a tiny mark on a line cannot shift it.
      const matchLength = match.end - match.start;
      const segmentLength = segment.end - segment.start;
      const total = matchLength + segmentLength;
      if (total > 0) {
        match.at =
          (match.at * matchLength + segment.at * segmentLength) / total;
      }
      match.start = Math.min(match.start, segment.start);
      match.end = Math.max(match.end, segment.end);
    } else {
      lines.push({ at: segment.at, start: segment.start, end: segment.end });
    }
  }
  return lines
    .filter((line) => line.end - line.start >= MIN_STAFF_LINE_LENGTH)
    .sort((a, b) => a.at - b.at);
}

/** The lines of one staff run side by side and are about as long. */
function parallel(a: Line, b: Line) {
  const shared = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  return shared >= 0.8 * Math.max(a.end - a.start, b.end - b.start);
}

function staffFrom(first: Line, second: Line, lines: Line[], used: Set<Line>) {
  let space = second.at - first.at;
  const group = [first, second];
  for (let k = 2; k < 5; k++) {
    const target = group[k - 1].at + space;
    const line = lines.find(
      (candidate) =>
        !used.has(candidate) &&
        Math.abs(candidate.at - target) <= SPACING_TOLERANCE * space &&
        parallel(first, candidate),
    );
    if (!line) return null;
    group.push(line);
    space = (line.at - first.at) / k;
  }
  return group;
}

/** Finds groups of five evenly spaced, parallel lines. */
function findStaves(horizontal: Segment[]): Staff[] {
  const lines = joinLines(horizontal);
  const used = new Set<Line>();
  const staves: Staff[] = [];

  for (let i = 0; i < lines.length; i++) {
    const first = lines[i];
    if (used.has(first)) continue;
    let group: Line[] | null = null;
    for (const second of lines.slice(i + 1)) {
      const space = second.at - first.at;
      if (space > MAX_STAFF_SPACE) break;
      if (space < MIN_STAFF_SPACE || used.has(second)) continue;
      if (!parallel(first, second)) continue;
      group = staffFrom(first, second, lines, used);
      if (group) break;
    }
    if (!group) continue;

    group.forEach((line) => used.add(line));
    staves.push({
      top: first.at,
      bottom: group[4].at,
      space: (group[4].at - first.at) / 4,
      left: Math.min(...group.map((line) => line.start)),
      right: Math.max(...group.map((line) => line.end)),
      barlines: [],
    });
  }
  return staves.sort((a, b) => a.top - b.top);
}

function spansStaff(segment: Segment, staff: Staff) {
  const tolerance = staff.space * 0.4;
  return (
    segment.start <= staff.top + tolerance &&
    segment.end >= staff.bottom - tolerance &&
    segment.at >= staff.left - tolerance &&
    segment.at <= staff.right + tolerance
  );
}

/** True when a notehead sits at either end of a vertical line, as on a stem. */
function endsAtNotehead(segment: Segment, heads: PlacedGlyph[], space: number) {
  return heads.some(
    (head) =>
      segment.at >= head.x - STEM_REACH * space &&
      segment.at <= head.x + head.width + STEM_REACH * space &&
      (Math.abs(head.y - segment.start) <= space ||
        Math.abs(head.y - segment.end) <= space),
  );
}

/**
 * Adds the lines made by joining vertical pieces at the same x. MuseScore
 * draws a barline as one piece per staff plus one across the gap to the next
 * staff, and LilyPond can split one through a piano system too. The pieces
 * stay as well: a barline can touch a stem at the same x, and the joined line
 * then ends on a notehead.
 */
function withJoinedVertical(vertical: Segment[], space: number): Segment[] {
  const sorted = [...vertical].sort((a, b) => a.at - b.at || a.start - b.start);
  const joined: Segment[] = [];
  const reach = space * BARLINE_END_TOLERANCE;
  let run: Segment | null = null;
  let pieces = 0;
  const close = () => {
    if (run && pieces > 1) joined.push(run);
  };
  for (const segment of sorted) {
    if (
      run &&
      Math.abs(segment.at - run.at) <= STRAIGHT_X_TOLERANCE &&
      segment.start <= run.end + reach
    ) {
      run.end = Math.max(run.end, segment.end);
      run.thickness = Math.max(run.thickness, segment.thickness);
      pieces += 1;
    } else {
      close();
      run = { ...segment };
      pieces = 1;
    }
  }
  close();
  return [...vertical, ...joined];
}

/**
 * Keeps one x for each double or repeat barline: the last stroke, which is
 * where a following key signature starts from.
 */
function groupStrokes(xs: number[], space: number) {
  const kept: number[] = [];
  let previous = -Infinity;
  for (const x of [...xs].sort((a, b) => a - b)) {
    if (x - previous < BARLINE_GROUP_GAP * space) kept[kept.length - 1] = x;
    else kept.push(x);
    previous = x;
  }
  return kept;
}

/**
 * A barline runs from the top line of a staff to the bottom line of the same
 * or a lower staff. Stems can do that too, but they end at a notehead.
 */
function findBarlines(
  staves: Staff[],
  vertical: Segment[],
  heads: PlacedGlyph[],
) {
  const barlines: Segment[] = [];
  const space = staves[0]?.space ?? 0;
  const tolerance = space * BARLINE_END_TOLERANCE;
  vertical = withJoinedVertical(vertical, space);
  const near = (value: number, targets: number[]) =>
    targets.some((target) => Math.abs(value - target) <= tolerance);
  const tops = staves.map((staff) => staff.top);
  const bottoms = staves.map((staff) => staff.bottom);

  for (const segment of vertical) {
    if (!near(segment.start, tops) || !near(segment.end, bottoms)) continue;
    if (endsAtNotehead(segment, heads, space)) continue;
    barlines.push(segment);
    for (const staff of staves) {
      if (!spansStaff(segment, staff)) continue;
      staff.barlines.push(segment.at);
    }
  }
  staves.forEach((staff) => {
    staff.barlines = groupStrokes(staff.barlines, staff.space);
  });
  return barlines;
}

/** Groups staves joined by a barline into systems, top to bottom. */
function findSystems(staves: Staff[], barlines: Segment[]) {
  const systems: Staff[][] = [];
  for (const staff of staves) {
    const previous = systems.at(-1)?.at(-1);
    const joined =
      previous &&
      barlines.some(
        (segment) => spansStaff(segment, previous) && spansStaff(segment, staff),
      );
    if (joined) systems.at(-1)!.push(staff);
    else systems.push([staff]);
  }
  return systems;
}

/** Half staff spaces up from the bottom line. */
function stepOn(staff: Staff, y: number) {
  return Math.round((staff.bottom - y) / (staff.space / 2));
}

function staffFor(glyph: PlacedGlyph, staves: Staff[]) {
  let best: Staff | null = null;
  let bestDistance = Infinity;
  for (const staff of staves) {
    if (glyph.x < staff.left - staff.space || glyph.x > staff.right + staff.space) {
      continue;
    }
    const outside =
      glyph.y < staff.top
        ? staff.top - glyph.y
        : glyph.y > staff.bottom
          ? glyph.y - staff.bottom
          : 0;
    const distance = outside / (staff.space / 2);
    if (distance < bestDistance) {
      best = staff;
      bestDistance = distance;
    }
  }
  return bestDistance <= MAX_STEPS_OUTSIDE_STAFF ? best : null;
}

/** Diatonic number (octave * 7 + step index) of a note `step` steps up. */
export function diatonicAt(clef: Clef, step: number) {
  return CLEF_PITCH[clef.letter] + clef.octaveShift * 7 + (step - clef.step);
}

type Placed<T> = T & { glyph: PlacedGlyph; step: number };
type HeadItem = Placed<{ kind: "notehead"; alter: number | null }>;
type ClefItem = Placed<{ kind: "clef"; letter: ClefLetter; octaveShift: number }>;
type AccidentalItem = Placed<{ kind: "accidental"; alter: number }>;
type StaffItem = HeadItem | ClefItem | AccidentalItem;

type Event =
  | { x: number; kind: "clef"; clef: Clef }
  | { x: number; kind: "key"; accidentals: AccidentalItem[] }
  | { x: number; kind: "barline" }
  | { x: number; kind: "notehead"; head: HeadItem };

const EVENT_ORDER: Record<Event["kind"], number> = {
  barline: 0,
  clef: 1,
  key: 2,
  notehead: 3,
};

/** Gives each accidental beside a notehead to that notehead. */
function attachAccidentals(items: StaffItem[], space: number) {
  const heads = items.filter((item): item is HeadItem => item.kind === "notehead");
  const attached = new Map<AccidentalItem, HeadItem>();
  for (const item of items) {
    if (item.kind !== "accidental") continue;
    const head = heads
      .filter(
        (candidate) =>
          candidate.step === item.step &&
          candidate.glyph.x > item.glyph.x &&
          candidate.glyph.x - item.glyph.x <= ACCIDENTAL_REACH * space,
      )
      .sort((a, b) => a.glyph.x - b.glyph.x)[0];
    if (!head) continue;
    if (head.alter === null) head.alter = item.alter;
    attached.set(item, head);
  }
  return attached;
}

/**
 * Key signatures are runs of accidentals that come straight after a clef, a
 * barline or the start of the staff, at least one of which belongs to no
 * notehead. The last flat of a key can sit within reach of the first note of
 * its pitch; unless it is right against that note, it is the key's, not the
 * note's.
 */
function keySignatures(
  accidentals: AccidentalItem[],
  attached: Map<AccidentalItem, HeadItem>,
  staff: Staff,
  clefs: ClefItem[],
): Event[] {
  const runs: AccidentalItem[][] = [];
  for (const item of [...accidentals].sort((a, b) => a.glyph.x - b.glyph.x)) {
    const run = runs.at(-1);
    const last = run?.at(-1);
    if (
      run &&
      last &&
      item.glyph.x - (last.glyph.x + last.glyph.width) <=
        KEY_SIGNATURE_GAP * staff.space
    ) {
      run.push(item);
    } else {
      runs.push([item]);
    }
  }

  const anchors = [
    staff.left,
    ...staff.barlines,
    ...clefs.map((clef) => clef.glyph.x + clef.glyph.width),
  ];
  const ownsItsNote = (item: AccidentalItem) => {
    const head = attached.get(item);
    if (!head) return false;
    const gap = head.glyph.x - (item.glyph.x + item.glyph.width);
    return gap <= NOTE_ACCIDENTAL_GAP * staff.space;
  };
  return runs
    .filter((run) => {
      const start = run[0].glyph.x;
      const inStaff = run.every((item) => item.step >= -3 && item.step <= 11);
      const anchored = anchors.some(
        (anchor) =>
          start >= anchor - staff.space &&
          start - anchor <= KEY_SIGNATURE_REACH * staff.space,
      );
      return inStaff && anchored && run.some((item) => !attached.has(item));
    })
    .map((run) => {
      const key = run.filter((item) => !ownsItsNote(item));
      for (const item of key) {
        const head = attached.get(item);
        if (head?.alter === item.alter) head.alter = null;
      }
      return { x: run[0].glyph.x, kind: "key", accidentals: key };
    });
}

/** The barlines that end a bar: one at the very start of the staff ends none. */
function barsEnded(staff: Staff) {
  return staff.barlines.filter((x) => x - staff.left > staff.space);
}

function readStaff(
  staff: Staff,
  items: StaffItem[],
  context: { clef: Clef | undefined; key: Key | undefined; measure: number },
) {
  const attached = attachAccidentals(items, staff.space);
  const accidentals = items.filter(
    (item): item is AccidentalItem => item.kind === "accidental",
  );
  const clefItems = items.filter((item): item is ClefItem => item.kind === "clef");
  const events: Event[] = [
    ...clefItems.map((item) => ({
      x: item.glyph.x,
      kind: "clef" as const,
      clef: { letter: item.letter, octaveShift: item.octaveShift, step: item.step },
    })),
    ...keySignatures(accidentals, attached, staff, clefItems),
    ...barsEnded(staff).map((x) => ({ x, kind: "barline" as const })),
    ...items
      .filter((item): item is HeadItem => item.kind === "notehead")
      .map((head) => ({ x: head.glyph.x, kind: "notehead" as const, head })),
  ].sort((a, b) => a.x - b.x || EVENT_ORDER[a.kind] - EVENT_ORDER[b.kind]);

  let clef = context.clef ?? TREBLE;
  let key: Key = context.key ?? new Map();
  let measure = context.measure;
  let barAccidentals = new Map<number, number>();
  const notes: PdfNote[] = [];

  for (const event of events) {
    if (event.kind === "clef") {
      clef = event.clef;
    } else if (event.kind === "key") {
      key = new Map();
      for (const item of event.accidentals) {
        if (item.alter === 0) continue;
        const diatonic = diatonicAt(clef, item.step);
        key.set(stepIndexOf(diatonic), item.alter);
      }
    } else if (event.kind === "barline") {
      measure += 1;
      barAccidentals = new Map();
    } else {
      const { head } = event;
      const diatonic = diatonicAt(clef, head.step);
      if (head.alter !== null) barAccidentals.set(diatonic, head.alter);
      const stepIndex = stepIndexOf(diatonic);
      const glyph = head.glyph;
      notes.push({
        x: glyph.x,
        y: glyph.y - staff.space / 2,
        width: glyph.width,
        height: staff.space,
        staffSpace: staff.space,
        staffBottom: staff.bottom,
        step: STEPS[stepIndex],
        alter: barAccidentals.get(diatonic) ?? key.get(stepIndex) ?? 0,
        octave: Math.floor(diatonic / 7),
        measure,
        tied: false,
      });
    }
  }
  return { notes, clef, key };
}

/** Notes of `staff` from `from` to `to` sound `octaves` octaves from where written. */
type Ottava = { staff: Staff; from: number; to: number; octaves: number };

/**
 * How far an ottava mark reaches: to the end of the dashed line drawn after
 * it, which may be one dashed stroke or many short dashes, or with no line,
 * just the notes under the mark. A bare "8" means higher above the staff and
 * lower below it.
 */
function ottavaSpan(
  symbol: Extract<MusicSymbol, { kind: "ottava" }>,
  glyph: PlacedGlyph,
  staff: Staff,
  horizontal: Segment[],
): Ottava {
  const { space } = staff;
  const direction = symbol.direction ?? (glyph.y < staff.top ? 1 : -1);
  const right = glyph.x + glyph.width;
  // The line runs level with the middle of the number, above its baseline.
  const middle = glyph.y - glyph.size * OTTAVA_MIDDLE;
  const dashes = horizontal
    .filter(
      (segment) => segment.end > right && Math.abs(segment.at - middle) <= space,
    )
    .sort((a, b) => a.start - b.start);

  let to = right + space;
  let line: number | null = null;
  for (const dash of dashes) {
    if (line === null) {
      // The line starts right after the mark.
      if (dash.start < glyph.x || dash.start > right + OTTAVA_LINE_REACH * space) continue;
      line = dash.at;
    } else if (
      Math.abs(dash.at - line) > STRAIGHT_X_TOLERANCE ||
      dash.start > to + OTTAVA_LINE_REACH * space
    ) {
      continue;
    }
    to = Math.max(to, dash.end);
  }
  return { staff, from: glyph.x - space, to, octaves: direction * symbol.octaves };
}

/** The curves drawn over a system, including room for ledger-line notes. */
function curvesOver(system: Staff[], curves: Curve[]) {
  const reach = MAX_STEPS_OUTSIDE_STAFF * system[0].space;
  const top = Math.min(...system.map((staff) => staff.top)) - reach;
  const bottom = Math.max(...system.map((staff) => staff.bottom)) + reach;
  const left = Math.min(...system.map((staff) => staff.left));
  const right = Math.max(...system.map((staff) => staff.right));
  const inside = ([x, y]: [number, number]) =>
    y >= top && y <= bottom && x >= left - reach && x <= right + reach;
  return curves.filter((curve) => inside(curve.left) && inside(curve.right));
}

type StaffNote = { note: PdfNote; staff: number };

/** The notehead a tie's tip starts from (to its right) or ends at (to its left). */
function headAt(
  notes: StaffNote[],
  [x, y]: [number, number],
  side: "start" | "end",
) {
  let best: StaffNote | null = null;
  let bestDistance = Infinity;
  for (const candidate of notes) {
    const { note } = candidate;
    const reach = TIE_REACH_X * note.staffSpace;
    const right = note.x + note.width;
    const inX =
      side === "start"
        ? x >= note.x && x <= right + reach
        : x >= note.x - reach && x <= right;
    const centre = note.y + note.height / 2;
    if (!inX || Math.abs(y - centre) > TIE_REACH_Y * note.staffSpace) continue;
    const distance = Math.hypot(x - (side === "start" ? right : note.x), y - centre);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** Whether a note of the same staff lies after `from`, up to `x`. */
function notesBefore(notes: StaffNote[], from: StaffNote, x: number) {
  return notes.some(
    ({ note, staff }) => staff === from.staff && note.x > from.note.x && note.x <= x,
  );
}

function samePitch(a: { step: Step; octave: number }, b: { step: Step; octave: number }) {
  return a.step === b.step && a.octave === b.octave;
}

/**
 * Marks notes a tie holds on from the note before them. A tie is a curve
 * between two noteheads of the same pitch; curves between different pitches
 * are slurs and change nothing. A tie cut by the end of a system carries on
 * to the first matching note of the same staff on the next one.
 */
function markTies(notes: StaffNote[], curves: Curve[], openTies: OpenTie[]) {
  const stillOpen: OpenTie[] = [];
  const ending: StaffNote[] = [];
  for (const curve of curves) {
    const start = headAt(notes, curve.left, "start");
    const end = headAt(notes, curve.right, "end");
    if (start && end) {
      if (
        end !== start &&
        end.staff === start.staff &&
        end.note.x > start.note.x &&
        samePitch(start.note, end.note) &&
        // In one bar, a different accidental is a new note: a slur to it.
        (end.note.measure !== start.note.measure || end.note.alter === start.note.alter)
      ) {
        end.note.tied = true;
        end.note.alter = start.note.alter;
      }
    } else if (start && !notesBefore(notes, start, curve.right[0])) {
      const { step, octave, alter } = start.note;
      stillOpen.push({ staff: start.staff, step, octave, alter });
    } else if (end) {
      ending.push(end);
    }
  }
  for (const end of ending) {
    const open = openTies.find(
      (tie) => tie.staff === end.staff && samePitch(tie, end.note),
    );
    if (!open) continue;
    openTies.splice(openTies.indexOf(open), 1);
    end.note.tied = true;
    end.note.alter = open.alter;
  }
  return stillOpen;
}

export function findNotes(content: PageContent, context: ScoreContext) {
  const symbols = identifyGlyphs(content.glyphs);
  const heads = content.glyphs.filter(
    (_, index) => symbols[index]?.kind === "notehead",
  );
  const staves = findStaves(content.horizontal);
  const barlines = findBarlines(staves, content.vertical, heads);
  const systems = findSystems(staves, barlines);

  const itemsByStaff = new Map<Staff, StaffItem[]>();
  const ottavas: Ottava[] = [];
  content.glyphs.forEach((glyph, index) => {
    const symbol = symbols[index];
    if (!symbol) return;
    const staff = staffFor(glyph, staves);
    if (!staff) return;
    if (symbol.kind === "ottava") {
      ottavas.push(ottavaSpan(symbol, glyph, staff, content.horizontal));
      return;
    }
    const step = stepOn(staff, glyph.y);
    const item: StaffItem =
      symbol.kind === "notehead"
        ? { kind: "notehead", alter: null, glyph, step }
        : { ...symbol, glyph, step };
    const list = itemsByStaff.get(staff) ?? [];
    list.push(item);
    itemsByStaff.set(staff, list);
  });

  const notes: PdfNote[] = [];
  let { measure } = context;
  const clefs = [...context.clefs];
  const keys = [...context.keys];

  let openTies = [...context.openTies];

  for (const system of systems) {
    let bars = 0;
    const systemNotes: StaffNote[] = [];
    const byStaff = new Map<Staff, PdfNote[]>();
    system.forEach((staff, index) => {
      const result = readStaff(staff, itemsByStaff.get(staff) ?? [], {
        clef: clefs[index],
        key: keys[index],
        measure,
      });
      notes.push(...result.notes);
      byStaff.set(staff, result.notes);
      systemNotes.push(...result.notes.map((note) => ({ note, staff: index })));
      clefs[index] = result.clef;
      keys[index] = result.key;
      if (index === 0) bars = barsEnded(staff).length;
    });
    measure += bars;
    // Ties join written pitches, so octave marks are applied after them.
    openTies = markTies(systemNotes, curvesOver(system, content.curves), openTies);
    for (const ottava of ottavas) {
      for (const note of byStaff.get(ottava.staff) ?? []) {
        if (note.x >= ottava.from && note.x <= ottava.to) note.octave += ottava.octaves;
      }
    }
  }

  return { notes, context: { clefs, keys, measure, openTies }, staves };
}
