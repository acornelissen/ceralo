// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { commitPendingEdit } from "./pendingEdit";

afterEach(() => {
  document.body.replaceChildren();
});

/** A document area (the scope) holding one control, plus chrome outside it. */
function setup<K extends "textarea" | "input" | "button">(tag: K) {
  const scope = document.createElement("div");
  const control = document.createElement(tag);
  scope.appendChild(control);
  document.body.appendChild(scope);
  return { scope, control };
}

describe("commitPendingEdit", () => {
  it("blurs a focused textarea in scope so its commit-on-blur handler runs", () => {
    const { scope, control } = setup("textarea");
    control.focus();
    const committed = vi.fn();
    control.addEventListener("blur", committed);

    const edited = commitPendingEdit(document, scope);

    expect(committed).toHaveBeenCalledOnce();
    expect(edited).toBe(control);
    expect(document.activeElement).toBe(document.body);
  });

  it("blurs a focused input in scope", () => {
    const { scope, control } = setup("input");
    control.focus();

    expect(commitPendingEdit(document, scope)).toBe(control);
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves an input outside the scope focused (find box, dialogs)", () => {
    const { scope } = setup("textarea");
    const search = document.createElement("input");
    document.body.appendChild(search);
    search.focus();

    expect(commitPendingEdit(document, scope)).toBeNull();
    expect(document.activeElement).toBe(search);
  });

  it("leaves focus alone when no text control is focused", () => {
    const { scope, control } = setup("button");
    control.focus();

    expect(commitPendingEdit(document, scope)).toBeNull();
    expect(document.activeElement).toBe(control);
  });
});
