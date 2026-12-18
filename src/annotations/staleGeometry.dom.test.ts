// @vitest-environment jsdom
// Regression: stamps, shapes and ink commit keyboard nudges without a re-render.
// Drag, resize and scale must build on the model's current annotation, not the
// one captured at mount, or a nudge followed by a drag snaps the item back.
import { describe, expect, it } from "vitest";
import type { Annotation, DocumentModel, Ink, PageGeometry, Shape } from "../model/document";
import type { SignatureStamp } from "../model/document";
import { addAnnotation, createModel, updateAnnotation } from "../model/document";
import type { NewAnnotation } from "../model/document";
import { userSpacePoint } from "../model/geometry";
import {
  bindStampDrag,
  bindStampKeyboard,
  bindStampScale,
  buildStampControl,
} from "../sign/overlay";
import { bindInkDrag, bindInkKeyboard, buildInkControl } from "./inkOverlay";
import {
  bindShapeDrag,
  bindShapeKeyboard,
  bindShapeResize,
  buildShapeControl,
} from "./shapeOverlay";

const page: PageGeometry = { index: 0, width: 612, height: 792, rotation: 0 };
const viewport = { scale: 1 };

/** A live one-annotation model: `latest` reads it, `commit` replaces it. */
function store<T extends Annotation>(draft: NewAnnotation) {
  let model: DocumentModel = addAnnotation(createModel(new Uint8Array()), draft);
  const id = model.annotations[0]!.id;
  const latest = (): T => model.annotations.find((a) => a.id === id) as T;
  const commit = (updated: T): void => {
    model = updateAnnotation(model, updated);
  };
  return { latest, commit };
}

/** Shift+ArrowRight: a 10pt nudge to the right. */
function nudgeRight(target: HTMLElement): void {
  target.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }),
  );
}

/** Drag `handle` by (dx, dy) screen pixels. */
function drag(handle: Element | null, dx: number, dy: number): void {
  const at = (type: string, x: number, y: number): MouseEvent =>
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
  handle?.dispatchEvent(at("pointerdown", 10, 10));
  window.dispatchEvent(at("pointermove", 10 + dx, 10 + dy));
  window.dispatchEvent(at("pointerup", 10 + dx, 10 + dy));
}

function mountStamp() {
  const s = store<SignatureStamp>({
    kind: "signature",
    page: 0,
    origin: userSpacePoint(72, 700),
    width: 150,
    height: 75,
    pngBytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  });
  const control = buildStampControl(s.latest(), page, viewport);
  bindStampKeyboard(control, s.latest, page, viewport, s.commit);
  bindStampDrag(control, s.latest, page, viewport, s.commit);
  bindStampScale(control, s.latest, page, viewport, s.commit);
  document.body.appendChild(control);
  return { control, model: s.latest };
}

function mountShape() {
  const s = store<Shape>({
    kind: "shape",
    page: 0,
    shape: "rectangle",
    start: userSpacePoint(72, 700),
    end: userSpacePoint(200, 640),
    stroke: "#cc0000",
    strokeWidth: 2,
    fill: null,
  });
  const control = buildShapeControl(s.latest(), page, viewport);
  bindShapeKeyboard(control, s.latest, page, viewport, s.commit);
  bindShapeDrag(control, s.latest, page, viewport, s.commit);
  bindShapeResize(control, s.latest, page, viewport, s.commit);
  document.body.appendChild(control);
  return { control, model: s.latest };
}

function mountInk() {
  const s = store<Ink>({
    kind: "ink",
    page: 0,
    paths: [[userSpacePoint(72, 700), userSpacePoint(120, 690)]],
    color: "#1144ff",
    strokeWidth: 2,
  });
  const control = buildInkControl(s.latest(), page, viewport);
  bindInkKeyboard(control, s.latest, page, viewport, s.commit);
  bindInkDrag(control, s.latest, page, viewport, s.commit);
  document.body.appendChild(control);
  return { control, model: s.latest };
}

describe("geometry edits build on the latest annotation", () => {
  it("stamp: a drag after a keyboard nudge keeps the nudge", () => {
    const { control, model } = mountStamp();
    nudgeRight(control);
    drag(control.querySelector(".stamp-grip"), 100, 0);

    expect(model().origin.x).toBeCloseTo(182);
  });

  it("stamp: a scale after a keyboard nudge keeps the nudge", () => {
    const { control, model } = mountStamp();
    nudgeRight(control);
    drag(control.querySelector(".stamp-resize"), 30, 0);

    expect(model().origin.x).toBeCloseTo(82);
    expect(model().width).toBeGreaterThan(150);
  });

  it("shape: a drag after a keyboard nudge keeps the nudge", () => {
    const { control, model } = mountShape();
    nudgeRight(control);
    drag(control.querySelector(".shape-svg"), 100, 0);

    expect(model().start.x).toBeCloseTo(182);
    expect(model().end.x).toBeCloseTo(310);
  });

  it("shape: an endpoint resize after a keyboard nudge keeps the nudge", () => {
    const { control, model } = mountShape();
    nudgeRight(control);
    drag(control.querySelector('.shape-handle[data-end="end"]'), 20, 0);

    expect(model().start.x).toBeCloseTo(82);
    expect(model().end.x).toBeCloseTo(230);
  });

  it("ink: a drag after a keyboard nudge keeps the nudge", () => {
    const { control, model } = mountInk();
    nudgeRight(control);
    drag(control.querySelector(".ink-svg"), 100, 0);

    expect(model().paths[0]?.[0]?.x).toBeCloseTo(182);
  });

  it("ink: consecutive keyboard nudges accumulate on the model", () => {
    const { control, model } = mountInk();
    nudgeRight(control);
    nudgeRight(control);

    expect(model().paths[0]?.[0]?.x).toBeCloseTo(92);
  });
});
