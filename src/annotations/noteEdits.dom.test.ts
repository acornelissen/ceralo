// @vitest-environment jsdom
// Regression: a sticky note's comment and its pin (drag, keyboard nudge) commit
// separately. Each must build on the model's current note, or moving the pin
// after typing a comment drops the comment.
import { describe, expect, it } from "vitest";
import type { DocumentModel, PageGeometry, StickyNote } from "../model/document";
import { addAnnotation, createModel, updateAnnotation } from "../model/document";
import { userSpacePoint } from "../model/geometry";
import {
  bindNoteControl,
  bindNoteDrag,
  bindNoteKeyboard,
  buildNoteControl,
  noteTextInput,
} from "./noteOverlay";

const page: PageGeometry = { index: 0, width: 612, height: 792, rotation: 0 };
const viewport = { scale: 1 };

/** Mount one note the way the viewer does, against a live model. */
function mount(): { control: HTMLElement; model: () => StickyNote } {
  let model: DocumentModel = addAnnotation(createModel(new Uint8Array()), {
    kind: "note",
    page: 0,
    origin: userSpacePoint(100, 650),
    text: "",
  });
  const mounted = model.annotations[0] as StickyNote;
  const latest = (): StickyNote =>
    model.annotations.find((a): a is StickyNote => a.id === mounted.id && a.kind === "note") ??
    mounted;
  const commit = (updated: StickyNote): void => {
    model = updateAnnotation(model, updated);
  };
  const control = buildNoteControl(mounted, page, viewport);
  bindNoteControl(control, latest, commit);
  bindNoteDrag(control, latest, page, viewport, commit);
  bindNoteKeyboard(control, latest, page, viewport, commit);
  document.body.appendChild(control);
  return { control, model: latest };
}

function type(control: HTMLElement, text: string): void {
  const input = noteTextInput(control);
  input.value = text;
  input.dispatchEvent(new Event("blur"));
}

const pin = (control: HTMLElement): HTMLElement =>
  control.querySelector<HTMLElement>(".note-icon")!;

describe("sticky note edits from different controls", () => {
  it("keeps the comment when the pin is dragged afterwards", () => {
    const { control, model } = mount();
    type(control, "Check the date");
    const at = (type: string, x: number, y: number): MouseEvent =>
      new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
    pin(control).dispatchEvent(at("pointerdown", 10, 10));
    window.dispatchEvent(at("pointermove", 60, 10));
    window.dispatchEvent(at("pointerup", 60, 10));

    expect(model().text).toBe("Check the date");
    expect(model().origin.x).toBeCloseTo(150);
  });

  it("keeps the comment when the pin is nudged with the keyboard", () => {
    const { control, model } = mount();
    type(control, "Check the date");
    pin(control).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));

    expect(model().text).toBe("Check the date");
    expect(model().origin.x).toBeGreaterThan(100);
  });

  it("commits clearing the comment back to what it was at mount", () => {
    const { control, model } = mount();
    type(control, "Check the date");
    type(control, "");

    expect(model().text).toBe("");
  });
});
