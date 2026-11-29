import {
  defaultAnnotationStyle,
  parseAnnotationStyle,
  parseStyleChange,
} from "../../src/processing/annotation-style";

describe("parseAnnotationStyle", () => {
  it("keeps a complete, valid style", () => {
    const style = {
      naming: "letters",
      size: "large",
      color: "purple",
      letterCase: "upper",
      position: "below",
      showOctave: true,
    };
    expect(parseAnnotationStyle(style)).toEqual(style);
  });

  it.each([null, undefined, "blue", 42, []])(
    "falls back to the default style for %p",
    (value) => {
      expect(parseAnnotationStyle(value)).toEqual(defaultAnnotationStyle);
    },
  );

  it("replaces only the fields that are missing or invalid", () => {
    expect(
      parseAnnotationStyle({
        naming: "letters",
        size: "huge",
        color: "#ff0000",
        showOctave: "yes",
        extra: "ignored",
      }),
    ).toEqual({ ...defaultAnnotationStyle, naming: "letters" });
  });
});

describe("parseStyleChange", () => {
  it("keeps only the fields that were sent", () => {
    expect(parseStyleChange({ naming: "letters", showOctave: false, extra: 1 })).toEqual({
      ok: true,
      change: { naming: "letters", showOctave: false },
    });
    expect(parseStyleChange({})).toEqual({ ok: true, change: {} });
  });

  it.each([null, undefined, "blue", 42, []])("rejects %p as a style", (value) => {
    expect(parseStyleChange(value)).toEqual({ ok: false, error: "style must be an object." });
  });

  it("rejects a value outside a field's options", () => {
    expect(parseStyleChange({ naming: "letters", size: "huge" })).toEqual({
      ok: false,
      error: "style.size must be one of: small, medium, large.",
    });
    expect(parseStyleChange({ color: "#ff0000" })).toMatchObject({ ok: false });
    expect(parseStyleChange({ showOctave: "yes" })).toEqual({
      ok: false,
      error: "style.showOctave must be true or false.",
    });
  });
});
