// Text boxes and sticky notes commit to the model on blur. A keyboard shortcut
// (save, print, undo, zoom), a zoom gesture or the start of a drag can run while
// focus is still in the control, so without this the model, and the saved PDF,
// would miss the last edit.

/**
 * Commit an in-progress edit by blurring the focused text control inside
 * `scope` (the document area), which runs its commit-on-blur handler
 * synchronously. Returns the blurred control so the caller can give focus back
 * when its action doesn't re-render; returns null and leaves focus alone when
 * no text control in scope is focused (buttons, the find box, dialogs).
 */
export function commitPendingEdit(doc: Document, scope: Node): HTMLElement | null {
  const active = doc.activeElement;
  if (
    (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) &&
    scope.contains(active)
  ) {
    active.blur();
    return active;
  }
  return null;
}
