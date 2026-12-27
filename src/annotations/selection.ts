import type { TextAngle } from "../model/document";
import type { TextRect } from "./markup";

/** The angle pdf.js drew a text-layer span at, to the nearest quarter turn. */
function spanTextAngle(span: HTMLElement): TextAngle {
  // pdf.js records it clockwise, before the page's own rotation is applied.
  const clockwise = parseFloat(span.style.getPropertyValue("--rotate")) || 0;
  const quarterTurns = (((Math.round(-clockwise / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3;
  return ([0, 90, 180, 270] as const)[quarterTurns];
}

/**
 * The client rects of the selected page text, each with the angle its text runs
 * at. Only the text layer counts: a selection across pages also runs through
 * the overlay's controls, which are not text to mark up.
 */
export function selectedTextRects(range: Range): TextRect[] {
  const root = range.commonAncestorContainer;
  const nodes: Node[] = [];
  if (root.nodeType === Node.TEXT_NODE) {
    nodes.push(root);
  } else {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      nodes.push(walker.currentNode);
    }
  }
  return nodes.flatMap((node) => {
    const span = node.parentElement;
    if (!span?.closest(".textLayer") || !range.intersectsNode(node)) {
      return [];
    }
    const selected = document.createRange();
    selected.selectNodeContents(node);
    const starts = range.startContainer === node;
    const ends = range.endContainer === node;
    if (starts) {
      selected.setStart(node, range.startOffset);
    }
    if (ends) {
      selected.setEnd(node, range.endOffset);
    }
    // A span selected whole gives its own box, as Range.getClientRects does.
    const rects = starts || ends ? selected.getClientRects() : span.getClientRects();
    const textAngle = spanTextAngle(span);
    return Array.from(rects, ({ left, top, right, bottom }) => ({
      left,
      top,
      right,
      bottom,
      textAngle,
    }));
  });
}
