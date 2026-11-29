import {
  diatonicAt,
  emptyContext,
  findNotes,
  stepIndexOf,
  TREBLE,
} from "../../src/processing/pdf/find-notes";
import type { PageContent, PlacedGlyph, Segment } from "../../src/processing/pdf/read-page";

// One staff space is 6 points, so a step (half a space) is 3.
const SPACE = 6;
const NOTEHEAD = 0xe0a4;
const G_CLEF = 0xe050;
const F_CLEF = 0xe062;
const SHARP = 0xe262;
const FLAT = 0xe260;

function staffLines(top: number): Segment[] {
  return [0, 1, 2, 3, 4].map((line) => ({
    start: 10,
    end: 500,
    at: top + line * SPACE,
    thickness: 0.5,
  }));
}

function glyph(codepoint: number, x: number, y: number, width = 8): PlacedGlyph {
  return { font: "Leland", glyphName: null, codepoint, x, y, width, size: 24 };
}

/** y of a step above the bottom line of a staff. */
function on(bottom: number, step: number) {
  return bottom - (step * SPACE) / 2;
}

function page(parts: Partial<PageContent>): PageContent {
  return {
    width: 600,
    height: 800,
    glyphs: [],
    horizontal: [],
    vertical: [],
    curves: [],
    ...parts,
  };
}

function names(notes: { step: string; alter: number; octave: number; measure: number }[]) {
  return notes.map(
    (note) =>
      `${note.step}${note.alter > 0 ? "#" : note.alter < 0 ? "b" : ""}${note.octave}@${note.measure}`,
  );
}

// A piano system: treble staff with lines at 100-124, bass staff at 160-184.
const TREBLE_BOTTOM = 124;
const BASS_BOTTOM = 184;

const pianoSystem = page({
  horizontal: [...staffLines(100), ...staffLines(160)],
  vertical: [
    // Barlines through both staves.
    { start: 100, end: 184, at: 200, thickness: 1 },
    { start: 100, end: 184, at: 490, thickness: 1 },
    // A stem as tall as the staff, ending on the notehead at x = 60.
    { start: 100, end: 124, at: 68, thickness: 0.8 },
  ],
  glyphs: [
    glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
    glyph(SHARP, 30, on(TREBLE_BOTTOM, 8)), // key signature: F sharp
    glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 0)), // E4
    glyph(NOTEHEAD, 80, on(TREBLE_BOTTOM, 4)), // B4
    glyph(NOTEHEAD, 100, on(TREBLE_BOTTOM, 8)), // F5, sharp from the key
    glyph(FLAT, 120, on(TREBLE_BOTTOM, 0)),
    glyph(NOTEHEAD, 130, on(TREBLE_BOTTOM, 0)), // E flat 4
    glyph(NOTEHEAD, 150, on(TREBLE_BOTTOM, 0)), // still E flat in this bar
    glyph(NOTEHEAD, 220, on(TREBLE_BOTTOM, 0)), // E4 again after the barline
    glyph(F_CLEF, 15, on(BASS_BOTTOM, 6), 10),
    glyph(NOTEHEAD, 60, on(BASS_BOTTOM, 6)), // F3
    glyph(NOTEHEAD, 220, on(BASS_BOTTOM, 0)), // G2
    glyph(NOTEHEAD, 60, 400), // far below every staff: ignored
    glyph(0x41, 300, 50), // text
  ],
});

describe("pitch helpers", () => {
  it("counts diatonic steps from the clef's own line", () => {
    expect(diatonicAt(TREBLE, 2)).toBe(4 * 7 + 4); // G4
    expect(diatonicAt(TREBLE, 0)).toBe(4 * 7 + 2); // E4
    expect(diatonicAt({ letter: "F", octaveShift: 0, step: 6 }, 0)).toBe(2 * 7 + 4); // G2
    expect(diatonicAt({ letter: "C", octaveShift: 0, step: 4 }, 4)).toBe(4 * 7); // C4
    expect(diatonicAt({ letter: "G", octaveShift: -1, step: 2 }, 2)).toBe(3 * 7 + 4); // G3
  });

  it("wraps step indexes, including below C0", () => {
    expect(stepIndexOf(0)).toBe(0);
    expect(stepIndexOf(34)).toBe(6);
    expect(stepIndexOf(-1)).toBe(6);
  });
});

describe("findNotes", () => {
  const result = findNotes(pianoSystem, emptyContext());

  it("finds both staves", () => {
    expect(result.staves.map((staff) => [staff.top, staff.bottom, staff.space])).toEqual([
      [100, 124, 6],
      [160, 184, 6],
    ]);
  });

  it("names notes through clefs, key signature and accidentals in the bar", () => {
    expect(names(result.notes)).toEqual([
      "E4@1",
      "B4@1",
      "F#5@1",
      "Eb4@1",
      "Eb4@1",
      "E4@2",
      "F3@1",
      "G2@2",
    ]);
  });

  it("places each label box on its notehead", () => {
    expect(result.notes[0]).toMatchObject({
      x: 60,
      y: TREBLE_BOTTOM - SPACE / 2,
      width: 8,
      height: SPACE,
      staffSpace: SPACE,
      staffBottom: TREBLE_BOTTOM,
    });
  });

  it("carries clefs, keys and the bar count over to the next page", () => {
    expect(result.context.measure).toBe(3);
    expect(result.context.clefs.map((clef) => clef.letter)).toEqual(["G", "F"]);

    const next = findNotes(
      page({
        horizontal: staffLines(100),
        glyphs: [glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 8))],
      }),
      result.context,
    );
    expect(names(next.notes)).toEqual(["F#5@3"]);
  });

  it("reads a change of key signature after a barline", () => {
    const content = page({
      horizontal: staffLines(100),
      vertical: [{ start: 100, end: 124, at: 200, thickness: 1 }],
      glyphs: [
        glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
        glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 4)), // B4
        glyph(FLAT, 205, on(TREBLE_BOTTOM, 4)), // new key: B flat
        glyph(NOTEHEAD, 260, on(TREBLE_BOTTOM, 4)), // B flat 4
      ],
    });
    expect(names(findNotes(content, emptyContext()).notes)).toEqual(["B4@1", "Bb4@2"]);
  });

  it("counts a repeat barline's two strokes as one bar", () => {
    const content = page({
      horizontal: staffLines(100),
      vertical: [
        // Thin and thick stroke of a repeat sign, 1.2 staff spaces apart.
        { start: 100, end: 124, at: 200, thickness: 0.5 },
        { start: 100, end: 124, at: 207.2, thickness: 2 },
        { start: 100, end: 124, at: 400, thickness: 0.5 },
      ],
      glyphs: [
        glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
        glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 4)),
        glyph(NOTEHEAD, 260, on(TREBLE_BOTTOM, 4)),
        glyph(NOTEHEAD, 450, on(TREBLE_BOTTOM, 4)),
      ],
    });
    const result = findNotes(content, emptyContext());
    expect(names(result.notes)).toEqual(["B4@1", "B4@2", "B4@3"]);
    expect(result.context.measure).toBe(3);
  });

  it("joins a barline drawn in one piece per staff, as MuseScore does", () => {
    // Each barline: staff 1 down to staff 2's top line, then through staff 2.
    const pieces = (at: number): Segment[] => [
      { start: 100, end: 160, at, thickness: 1 },
      { start: 160, end: 184, at, thickness: 1 },
    ];
    const content = page({
      horizontal: [...staffLines(100), ...staffLines(160)],
      vertical: [...pieces(10), ...pieces(200), ...pieces(490)],
      glyphs: [
        glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
        glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 4)),
        glyph(NOTEHEAD, 260, on(TREBLE_BOTTOM, 4)),
        glyph(F_CLEF, 15, on(BASS_BOTTOM, 6), 10),
        glyph(NOTEHEAD, 60, on(BASS_BOTTOM, 6)),
        glyph(NOTEHEAD, 260, on(BASS_BOTTOM, 6)),
      ],
    });
    const result = findNotes(content, emptyContext());
    expect(names(result.notes)).toEqual(["B4@1", "B4@2", "F3@1", "F3@2"]);
    expect(result.context.measure).toBe(3);
  });

  it("keeps a barline that touches a stem at the same x", () => {
    const content = page({
      horizontal: staffLines(100),
      vertical: [
        { start: 100, end: 124, at: 200, thickness: 1 },
        // A stem going down from the bottom line to a notehead below the staff.
        { start: 124, end: 136, at: 200, thickness: 0.8 },
      ],
      glyphs: [
        glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
        glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 4)),
        glyph(NOTEHEAD, 196, 136),
        glyph(NOTEHEAD, 260, on(TREBLE_BOTTOM, 4)),
      ],
    });
    const result = findNotes(content, emptyContext());
    expect(result.notes.at(-1)?.measure).toBe(2);
  });

  it("finds nothing on a page without staves, such as a scan", () => {
    const empty = findNotes(
      page({ glyphs: [glyph(NOTEHEAD, 60, 100)], horizontal: staffLines(100).slice(0, 3) }),
      emptyContext(),
    );
    expect(empty.staves).toEqual([]);
    expect(empty.notes).toEqual([]);
  });

  it("joins a staff line drawn in several pieces", () => {
    const split = staffLines(100).flatMap((line) => [
      { ...line, end: 250 },
      { ...line, start: 250, at: line.at + 0.1 },
    ]);
    const joined = findNotes(page({ horizontal: split }), emptyContext());
    expect(joined.staves).toHaveLength(1);
    expect(joined.staves[0].left).toBe(10);
    expect(joined.staves[0].right).toBe(500);
  });

  it("joins a barline drawn in pieces through both staves of a system", () => {
    const content = page({
      horizontal: [...staffLines(100), ...staffLines(160)],
      vertical: [
        // Top staff and the gap, then the bottom staff (as LilyPond draws it).
        { start: 100, end: 160, at: 200, thickness: 1 },
        { start: 160, end: 184, at: 200, thickness: 1 },
      ],
      glyphs: [
        glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
        glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 0)),
        glyph(NOTEHEAD, 220, on(TREBLE_BOTTOM, 0)),
        glyph(F_CLEF, 15, on(BASS_BOTTOM, 6), 10),
        glyph(NOTEHEAD, 60, on(BASS_BOTTOM, 0)),
        glyph(NOTEHEAD, 220, on(BASS_BOTTOM, 0)),
      ],
    });
    const { notes, context } = findNotes(content, emptyContext());
    expect(notes.map((note) => note.measure)).toEqual([1, 2, 1, 2]);
    // One system, so the bar count moves on once for both staves.
    expect(context.measure).toBe(2);
  });

  it("keeps a key signature's last flat when the first note shares its pitch", () => {
    const content = page({
      horizontal: staffLines(100),
      glyphs: [
        glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
        glyph(FLAT, 30, on(TREBLE_BOTTOM, 4)), // B flat
        glyph(FLAT, 36, on(TREBLE_BOTTOM, 7)), // E flat, two spaces before…
        glyph(NOTEHEAD, 56, on(TREBLE_BOTTOM, 7)), // …this E5
        glyph(NOTEHEAD, 80, on(TREBLE_BOTTOM, 4)), // B flat 4
        glyph(NOTEHEAD, 100, on(TREBLE_BOTTOM, 0)), // E flat 4
      ],
    });
    expect(names(findNotes(content, emptyContext()).notes)).toEqual([
      "Eb5@1",
      "Bb4@1",
      "Eb4@1",
    ]);
  });

  describe("ottava marks", () => {
    const OTTAVA = 0xe510;
    const mark = (x: number, y: number) => ({ ...glyph(OTTAVA, x, y), size: 12 });

    it("raises the notes under an 8 above the staff, to the end of its dashes", () => {
      const content = page({
        horizontal: [
          ...staffLines(100),
          // The dashed line, level with the middle of the 8.
          { start: 60, end: 70, at: 91, thickness: 0.5 },
          { start: 74, end: 84, at: 91, thickness: 0.5 },
          { start: 88, end: 98, at: 91, thickness: 0.5 },
        ],
        glyphs: [
          glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
          mark(50, 95),
          glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 0)),
          glyph(NOTEHEAD, 90, on(TREBLE_BOTTOM, 0)),
          glyph(NOTEHEAD, 130, on(TREBLE_BOTTOM, 0)), // after the line
        ],
      });
      expect(names(findNotes(content, emptyContext()).notes)).toEqual([
        "E5@1",
        "E5@1",
        "E4@1",
      ]);
    });

    it("lowers the note under an 8 below the staff when it has no line", () => {
      const content = page({
        horizontal: staffLines(100),
        glyphs: [
          glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
          mark(60, 140),
          glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 0)),
          glyph(NOTEHEAD, 100, on(TREBLE_BOTTOM, 0)),
        ],
      });
      expect(names(findNotes(content, emptyContext()).notes)).toEqual(["E3@1", "E4@1"]);
    });
  });

  describe("ties", () => {
    const tip = (x: number, step: number, bottom = TREBLE_BOTTOM): [number, number] => [
      x,
      on(bottom, step) - 2,
    ];

    it("holds on a note tied from the same pitch, even across a barline", () => {
      const content = page({
        horizontal: staffLines(100),
        vertical: [{ start: 100, end: 124, at: 200, thickness: 1 }],
        glyphs: [
          glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
          glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 0)), // E4
          glyph(NOTEHEAD, 100, on(TREBLE_BOTTOM, 0)), // E4, tied
          glyph(NOTEHEAD, 140, on(TREBLE_BOTTOM, 2)), // G4, slurred: struck
          glyph(SHARP, 170, on(TREBLE_BOTTOM, 1)),
          glyph(NOTEHEAD, 180, on(TREBLE_BOTTOM, 1)), // F#4
          glyph(NOTEHEAD, 220, on(TREBLE_BOTTOM, 1)), // tied over the bar: still F#4
        ],
        curves: [
          { left: tip(70, 0), right: tip(98, 0) },
          { left: tip(110, 0), right: tip(138, 2) },
          { left: tip(190, 1), right: tip(218, 1) },
        ],
      });
      const { notes } = findNotes(content, emptyContext());
      expect(names(notes)).toEqual(["E4@1", "E4@1", "G4@1", "F#4@1", "F#4@2"]);
      expect(notes.map((note) => note.tied)).toEqual([false, true, false, false, true]);
    });

    it("reads a curve to a sharpened note in the same bar as a slur", () => {
      const content = page({
        horizontal: staffLines(100),
        glyphs: [
          glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
          glyph(NOTEHEAD, 60, on(TREBLE_BOTTOM, 1)), // F4
          glyph(SHARP, 90, on(TREBLE_BOTTOM, 1)),
          glyph(NOTEHEAD, 100, on(TREBLE_BOTTOM, 1)), // F#4
        ],
        curves: [{ left: tip(70, 1), right: tip(98, 1) }],
      });
      const { notes } = findNotes(content, emptyContext());
      expect(names(notes)).toEqual(["F4@1", "F#4@1"]);
      expect(notes.map((note) => note.tied)).toEqual([false, false]);
    });

    it("carries a tie cut by the end of a system on to the next one", () => {
      const content = page({
        // Two treble staves with no barline joining them: two systems.
        horizontal: [...staffLines(100), ...staffLines(300)],
        glyphs: [
          glyph(G_CLEF, 15, on(TREBLE_BOTTOM, 2), 10),
          glyph(NOTEHEAD, 400, on(TREBLE_BOTTOM, 0)), // E4, tie runs off
          glyph(G_CLEF, 15, on(324, 2), 10),
          glyph(NOTEHEAD, 60, on(324, 0)), // E4, held on
          glyph(NOTEHEAD, 100, on(324, 0)), // E4, struck again
        ],
        curves: [
          { left: tip(410, 0), right: tip(495, 0) },
          { left: tip(30, 0, 324), right: tip(58, 0, 324) },
        ],
      });
      const { notes } = findNotes(content, emptyContext());
      expect(notes.map((note) => note.tied)).toEqual([false, true, false]);
    });
  });
});
