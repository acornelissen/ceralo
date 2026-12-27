import { describe, expect, it } from "vitest";
import { modelToScreen, type Viewport } from "../model/coords";
import type { PageGeometry, TextBox } from "../model/document";
import { userSpacePoint } from "../model/geometry";
import { textBoxScreenRect } from "./overlay";

const page: PageGeometry = { index: 0, width: 612, height: 792, rotation: 0 };

function box(overrides: Partial<TextBox> = {}): TextBox {
  return {
    kind: "text",
    id: "t1",
    page: 0,
    origin: userSpacePoint(72, 700),
    width: 240,
    height: 20,
    text: "hi",
    fontSize: 12,
    bold: false,
    italic: false,
    color: "#000000",
    align: "left",
    family: "sans",
    ...overrides,
  };
}

describe("textBoxScreenRect", () => {
  it("matches the seam-converted rect at scale 2 (rotation 0)", () => {
    // user-space (72,700)-(312,720) -> screen (144,144) with size 480x40.
    expect(textBoxScreenRect(box(), page, { scale: 2 })).toEqual({
      left: 144,
      top: 144,
      width: 480,
      height: 40,
    });
  });

  it.each([90, 180, 270])("stays wide as displayed on a page rotated %i", (rotation) => {
    const rotated: PageGeometry = { ...page, rotation };
    const viewport: Viewport = { scale: 2 };
    const rect = textBoxScreenRect(box(), rotated, viewport);
    expect(rect.width).toBeCloseTo(480, 6);
    expect(rect.height).toBeCloseTo(40, 6);
    // The origin is the box's bottom-left corner as displayed.
    const anchor = modelToScreen(box().origin, rotated, viewport);
    expect(rect.left).toBeCloseTo(anchor.x, 6);
    expect(rect.top + rect.height).toBeCloseTo(anchor.y, 6);
  });
});
