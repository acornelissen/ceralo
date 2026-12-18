// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { commitPendingEdit } from "./pendingEdit";

afterEach(() => {
  document.body.replaceChildren();
});

describe("commitPendingEdit", () => {
  it("blurs a focused textarea so its commit-on-blur handler runs", () => {
    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    textarea.focus();
    const committed = vi.fn();
    textarea.addEventListener("blur", committed);

    commitPendingEdit(document);

    expect(committed).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(document.body);
  });

  it("blurs a focused input", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();

    commitPendingEdit(document);

    expect(document.activeElement).toBe(document.body);
  });

  it("leaves focus alone when no text control is focused", () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();

    commitPendingEdit(document);

    expect(document.activeElement).toBe(button);
  });
});
