// @vitest-environment jsdom
// Regression: a text box's text control, formatting toolbar and keyboard nudge
// all commit without a re-render. Each must build on the model's current box,
// not on the box as it was when the control was mounted, or one overwrites the
// others' edits (the user-reported "text in text boxes gets lost").
import { describe, expect, it } from "vitest";
import type { DocumentModel, TextBox } from "../model/document";
import { addAnnotation, createModel, updateAnnotation } from "../model/document";
import { userSpacePoint } from "../model/geometry";
import type { PageGeometry } from "../model/document";
import {
  bindTextBoxControl,
  bindTextBoxDrag,
  bindTextBoxKeyboard,
  bindTextBoxResize,
  buildTextBoxControl,
  textBoxInput,
} from "./overlay";
import { attachTextToolbar } from "./toolbar";

const page: PageGeometry = { index: 0, width: 612, height: 792, rotation: 0 };
const viewport = { scale: 1 };

/** Mount one text box the way the viewer does, against a live model. */
function mount(): { container: HTMLElement; model: () => TextBox } {
  let model: DocumentModel = addAnnotation(createModel(new Uint8Array()), {
    kind: "text",
    page: 0,
    origin: userSpacePoint(72, 700),
    width: 240,
    height: 20,
    text: "",
    fontSize: 12,
    bold: false,
    italic: false,
    color: "#000000",
    align: "left",
    family: "sans",
  });
  const mounted = model.annotations[0] as TextBox;
  const latest = (): TextBox =>
    model.annotations.find((a): a is TextBox => a.id === mounted.id && a.kind === "text") ??
    mounted;
  const commit = (updated: TextBox): void => {
    model = updateAnnotation(model, updated);
  };
  const container = buildTextBoxControl(mounted, page, viewport);
  bindTextBoxControl(container, latest, commit);
  bindTextBoxKeyboard(container, latest, page, viewport, commit);
  bindTextBoxDrag(container, latest, page, viewport, commit);
  bindTextBoxResize(container, latest, page, viewport, commit);
  attachTextToolbar(container, latest, commit);
  document.body.appendChild(container);
  return { container, model: latest };
}

function type(container: HTMLElement, text: string): void {
  const input = textBoxInput(container);
  input.value = text;
  input.dispatchEvent(new Event("blur"));
}

/** Drag a handle by (dx, dy) screen pixels. */
function drag(container: HTMLElement, selector: string, dx: number, dy: number): void {
  const at = (type: string, x: number, y: number): MouseEvent =>
    new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
  container.querySelector<HTMLElement>(selector)?.dispatchEvent(at("pointerdown", 10, 10));
  window.dispatchEvent(at("pointermove", 10 + dx, 10 + dy));
  window.dispatchEvent(at("pointerup", 10 + dx, 10 + dy));
}

const click = (container: HTMLElement, selector: string): void =>
  container.querySelector<HTMLElement>(selector)?.click();

describe("text box edits from different controls", () => {
  it("keeps typed text when formatting is changed afterwards", () => {
    const { container, model } = mount();
    type(container, "Signed in Cape Town");
    click(container, ".ttb-bold");

    expect(model().text).toBe("Signed in Cape Town");
    expect(model().bold).toBe(true);
  });

  it("keeps formatting when text is typed afterwards", () => {
    const { container, model } = mount();
    click(container, ".ttb-italic");
    type(container, "Hello");

    expect(model().italic).toBe(true);
    expect(model().text).toBe("Hello");
  });

  it("keeps typed text when the box is nudged with the keyboard", () => {
    const { container, model } = mount();
    type(container, "Hello");
    container.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));

    expect(model().text).toBe("Hello");
    expect(model().origin.x).toBeGreaterThan(72);
  });

  it("keeps typed text when the box is dragged afterwards", () => {
    const { container, model } = mount();
    type(container, "Hello");
    drag(container, ".text-box-grip", 100, 40);

    expect(model().text).toBe("Hello");
    expect(model().origin.x).toBeCloseTo(172);
  });

  it("keeps uncommitted text when a drag starts while still typing", () => {
    // The grip's pointerdown is default-prevented, so focus stays in the textarea
    // and no blur fires before the drag commits (engine-dependent otherwise).
    const { container, model } = mount();
    const input = textBoxInput(container);
    input.focus();
    input.value = "Typed, not blurred";
    drag(container, ".text-box-grip", 100, 40);

    expect(model().text).toBe("Typed, not blurred");
    expect(model().origin.x).toBeCloseTo(172);
  });

  it("keeps typed text and formatting when the box is resized afterwards", () => {
    const { container, model } = mount();
    type(container, "Hello");
    click(container, ".ttb-bold");
    drag(container, ".text-box-resize", 60, 20);

    expect(model().text).toBe("Hello");
    expect(model().bold).toBe(true);
    expect(model().width).toBeCloseTo(300);
  });

  it("commits clearing the text back to what it was at mount", () => {
    const { container, model } = mount();
    type(container, "Hello");
    type(container, "");

    expect(model().text).toBe("");
  });

  it("reverts Escape to the latest committed text, not the text at mount", () => {
    const { container, model } = mount();
    type(container, "Hello");
    const input = textBoxInput(container);
    input.value = "throwaway";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(input.value).toBe("Hello");
    expect(model().text).toBe("Hello");
  });
});
