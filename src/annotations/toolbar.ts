import type { TextAlign, TextBox, TextFamily } from "../model/document";

// A small floating formatting toolbar for a selected/editing text box: font
// size, bold, italic, colour and alignment. It holds no state of its own — each
// control reflects the box and every change routes back through onChange (which
// the caller commits via updateAnnotation), then the controls re-reflect the new
// box. The caller shows/hides it with the box's focus (see CSS :focus-within).

const ALIGNMENTS: readonly { value: TextAlign; label: string; glyph: string }[] = [
  { value: "left", label: "Align left", glyph: "⤎" },
  { value: "center", label: "Align center", glyph: "↔" },
  { value: "right", label: "Align right", glyph: "⤏" },
];

const FAMILIES: readonly { value: TextFamily; label: string }[] = [
  { value: "sans", label: "Sans" },
  { value: "serif", label: "Serif" },
  { value: "mono", label: "Mono" },
];

const FONT_SIZE_MIN = 4;
const FONT_SIZE_MAX = 144;

function toggleButton(className: string, label: string, text: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-pressed", "false");
  button.textContent = text;
  return button;
}

/**
 * Build the toolbar into `host`, reflecting the box `latest()` returns, and
 * wire its controls to `onChange`. Each control reads `latest()` at event time,
 * so it builds on edits other controls committed since mount. Returns nothing; the toolbar lives in the host until it is removed
 * with the box. Each control applies one field and emits the updated box.
 */
export function attachTextToolbar(
  host: HTMLElement,
  latest: () => TextBox,
  onChange: (updated: TextBox) => void,
): void {
  const toolbar = document.createElement("div");
  toolbar.className = "text-box-toolbar";
  toolbar.setAttribute("role", "toolbar");
  toolbar.setAttribute("aria-label", "Text formatting");
  // Keep pointer-downs from bubbling to the page/overlay (which would start a
  // placement or clear selection); the controls handle their own events.
  toolbar.addEventListener("pointerdown", (event) => event.stopPropagation());

  const family = document.createElement("select");
  family.className = "ttb-family";
  family.setAttribute("aria-label", "Font family");
  for (const f of FAMILIES) {
    const option = document.createElement("option");
    option.value = f.value;
    option.textContent = f.label;
    family.appendChild(option);
  }

  const size = document.createElement("input");
  size.type = "number";
  size.className = "ttb-size";
  size.min = String(FONT_SIZE_MIN);
  size.max = String(FONT_SIZE_MAX);
  size.setAttribute("aria-label", "Font size");

  const bold = toggleButton("ttb-bold", "Bold", "B");
  const italic = toggleButton("ttb-italic", "Italic", "I");

  const color = document.createElement("input");
  color.type = "color";
  color.className = "ttb-color";
  color.setAttribute("aria-label", "Text color");

  const alignButtons = ALIGNMENTS.map((a) => {
    const button = toggleButton("ttb-align", a.label, a.glyph);
    button.dataset.align = a.value;
    button.addEventListener("click", () => emit({ ...latest(), align: a.value }));
    return button;
  });

  family.addEventListener("change", () =>
    emit({ ...latest(), family: family.value as TextFamily }),
  );
  bold.addEventListener("click", () => emit({ ...latest(), bold: !latest().bold }));
  italic.addEventListener("click", () => emit({ ...latest(), italic: !latest().italic }));
  color.addEventListener("input", () => emit({ ...latest(), color: color.value }));
  size.addEventListener("change", () => {
    const next = Number.parseInt(size.value, 10);
    if (Number.isFinite(next) && next >= FONT_SIZE_MIN && next <= FONT_SIZE_MAX) {
      emit({ ...latest(), fontSize: next });
    } else {
      reflect(latest()); // reject out-of-range input, restore the shown value
    }
  });

  toolbar.append(family, size, bold, italic, color, ...alignButtons);
  host.appendChild(toolbar);

  function reflect(b: TextBox): void {
    family.value = b.family;
    size.value = String(b.fontSize);
    bold.setAttribute("aria-pressed", String(b.bold));
    italic.setAttribute("aria-pressed", String(b.italic));
    color.value = b.color;
    for (const button of alignButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.align === b.align));
    }
  }

  function emit(updated: TextBox): void {
    reflect(updated);
    onChange(updated);
  }

  reflect(latest());
}
