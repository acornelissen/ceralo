// Text boxes, sticky notes and some form fields commit to the model on blur.
// A keyboard shortcut (save, print, undo, zoom) fires while focus is still in
// the control, so without this the model, and the saved PDF, miss the last edit.

/**
 * Commit an in-progress edit by blurring the focused text control, which runs
 * its commit-on-blur handler synchronously. Other focus (buttons, the page) is
 * left alone.
 */
export function commitPendingEdit(doc: Document): void {
  const active = doc.activeElement;
  if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) {
    active.blur();
  }
}
