import {
  displayAxes,
  modelToScreen,
  offsetAsDisplayed,
  screenToModel,
  type Viewport,
} from "../model/coords";
import type { PageGeometry, SignatureStamp, TextBox } from "../model/document";
import {
  screenPoint,
  userSpacePoint,
  type ScreenPoint,
  type UserSpacePoint,
} from "../model/geometry";
import { snapMoveDelta, snapResizedBox, snapScaledStamp, type Box } from "./snap";

// Pure geometry for placing and dragging annotations (text boxes and signature
// stamps). Placement and every drag (move, resize, scale) go through the one
// coordinate seam, so they stay correct at any scale and rotation. Each
// transform returns a NEW annotation; the caller commits via updateAnnotation.

/** Smallest box the user can shrink to, in user-space units. */
const MIN_SIZE = 8;

/** A box's CSS rectangle within a page overlay (pixels, top-left origin). */
export interface ScreenRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Convert a user-space rectangle (origin + size) to its CSS box on screen by
 * running two opposite corners through the seam and taking their bounding box,
 * so it lines up with the rendered page at any scale and rotation. For areas of
 * the page itself (markup quads); a text box or stamp has its own way up, so it
 * uses uprightScreenRect.
 */
export function annotationScreenRect(
  origin: UserSpacePoint,
  width: number,
  height: number,
  page: PageGeometry,
  viewport: Viewport,
): ScreenRect {
  const corner1 = modelToScreen(origin, page, viewport);
  const corner2 = modelToScreen(
    userSpacePoint(origin.x + width, origin.y + height),
    page,
    viewport,
  );
  return {
    left: Math.min(corner1.x, corner2.x),
    top: Math.min(corner1.y, corner2.y),
    width: Math.abs(corner1.x - corner2.x),
    height: Math.abs(corner1.y - corner2.y),
  };
}

/**
 * The CSS box for a text box or stamp: `origin` is its bottom-left corner as
 * displayed, and width and height run along the page as displayed, so it is
 * upright on a rotated page too.
 */
export function uprightScreenRect(
  box: { origin: UserSpacePoint; width: number; height: number },
  page: PageGeometry,
  viewport: Viewport,
): ScreenRect {
  const topRight = offsetAsDisplayed(box.origin, box.width, box.height, page.rotation);
  const corner1 = modelToScreen(box.origin, page, viewport);
  const corner2 = modelToScreen(topRight, page, viewport);
  return {
    left: Math.min(corner1.x, corner2.x),
    top: Math.min(corner1.y, corner2.y),
    width: Math.abs(corner1.x - corner2.x),
    height: Math.abs(corner1.y - corner2.y),
  };
}

/** The CSS box for a text box (see uprightScreenRect). */
export function textBoxScreenRect(
  box: TextBox,
  page: PageGeometry,
  viewport: Viewport,
): ScreenRect {
  return uprightScreenRect(box, page, viewport);
}

/** The user-space vector covered by a screen drag from `from` to `to`. */
function userSpaceDelta(
  from: ScreenPoint,
  to: ScreenPoint,
  page: PageGeometry,
  viewport: Viewport,
): { dx: number; dy: number } {
  // screenToModel is affine, so the translation cancels in the difference and
  // only scale/rotation remain — exactly the delta we want.
  const before = screenToModel(from, page, viewport);
  const after = screenToModel(to, page, viewport);
  return { dx: after.x - before.x, dy: after.y - before.y };
}

/** Move a text box by a screen drag, shifting its origin in user space. */
export function moveTextBox(
  box: TextBox,
  from: ScreenPoint,
  to: ScreenPoint,
  page: PageGeometry,
  viewport: Viewport,
): TextBox {
  const { dx, dy } = userSpaceDelta(from, to, page, viewport);
  return { ...box, origin: userSpacePoint(box.origin.x + dx, box.origin.y + dy) };
}

/**
 * Resize a text box by dragging its bottom-right handle. The opposite (top-left)
 * corner stays anchored on screen; the new size is the screen distance between
 * the corners over the scale, and the new origin is the displayed bottom-left
 * corner taken back through the seam, so resize is correct under rotation too.
 * The box clamps to a minimum size.
 */
export function resizeTextBox(
  box: TextBox,
  from: ScreenPoint,
  to: ScreenPoint,
  page: PageGeometry,
  viewport: Viewport,
): TextBox {
  const rect = textBoxScreenRect(box, page, viewport);
  const handleX = rect.left + rect.width + (to.x - from.x);
  const handleY = rect.top + rect.height + (to.y - from.y);
  const bottomLeft = screenPoint(Math.min(rect.left, handleX), Math.max(rect.top, handleY));
  return {
    ...box,
    origin: screenToModel(bottomLeft, page, viewport),
    width: Math.max(MIN_SIZE, Math.abs(handleX - rect.left) / viewport.scale),
    height: Math.max(MIN_SIZE, Math.abs(handleY - rect.top) / viewport.scale),
  };
}

/** A keyboard nudge resolved to a move (screen pixels) or resize (user points). */
export type Nudge =
  { kind: "move"; dxScreen: number; dyScreen: number } | { kind: "resize"; dw: number; dh: number };

/** The arrow keys, as screen-space unit directions (y grows downward). */
const ARROW_DIRECTIONS: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * Map an arrow keypress to a nudge: a 1pt step (10pt with Shift) that moves the
 * annotation, or resizes it when Alt is held. Move is returned in screen pixels
 * (scaled) so it can flow through the drag seam; resize is in user-space points.
 * Returns null for any non-arrow key.
 */
export function nudgeFromKey(
  event: { key: string; shiftKey: boolean; altKey: boolean },
  scale: number,
): Nudge | null {
  const direction = ARROW_DIRECTIONS[event.key];
  if (!direction) {
    return null;
  }
  const step = event.shiftKey ? 10 : 1;
  const [x, y] = direction;
  if (event.altKey) {
    return { kind: "resize", dw: x * step, dh: y * step };
  }
  return { kind: "move", dxScreen: x * step * scale, dyScreen: y * step * scale };
}

/**
 * Resize a text box by fixed user-space deltas (keyboard nudge), anchored at the
 * origin and clamped to the minimum size. Rotation-independent: width and height
 * are the box's own dimensions, along the page as displayed.
 */
export function growTextBox(box: TextBox, dw: number, dh: number): TextBox {
  return {
    ...box,
    width: Math.max(MIN_SIZE, box.width + dw),
    height: Math.max(MIN_SIZE, box.height + dh),
  };
}

/**
 * Resize a signature stamp by a fixed user-space width delta (keyboard nudge),
 * preserving aspect ratio and clamping to the minimum width.
 */
export function growStamp(stamp: SignatureStamp, dw: number): SignatureStamp {
  const width = Math.max(MIN_SIZE, stamp.width + dw);
  const factor = width / stamp.width;
  return { ...stamp, width, height: stamp.height * factor };
}

/** Move a signature stamp by a screen drag, shifting its origin in user space. */
export function moveStamp(
  stamp: SignatureStamp,
  from: ScreenPoint,
  to: ScreenPoint,
  page: PageGeometry,
  viewport: Viewport,
): SignatureStamp {
  const { dx, dy } = userSpaceDelta(from, to, page, viewport);
  return { ...stamp, origin: userSpacePoint(stamp.origin.x + dx, stamp.origin.y + dy) };
}

/**
 * Scale a signature stamp by dragging its bottom-right handle, preserving aspect
 * ratio. The horizontal screen drag (over the scale) drives a uniform scale
 * factor applied to both width and height; the origin (bottom-left) stays
 * anchored. Clamps to a minimum width.
 */
export function scaleStamp(
  stamp: SignatureStamp,
  from: ScreenPoint,
  to: ScreenPoint,
  viewport: Viewport,
): SignatureStamp {
  const width = Math.max(MIN_SIZE, stamp.width + (to.x - from.x) / viewport.scale);
  const factor = width / stamp.width;
  return { ...stamp, width, height: stamp.height * factor };
}

// --- Snapping adapters -----------------------------------------------------
// Snapping (snap.ts) is pure Box math; these adapters convert an annotation to a
// Box, snap it against the sibling boxes, and apply the result back. A Box is
// measured along the page as displayed (points right and up), which on an
// unrotated page is user space, so "the right edge" is the one the user sees.
// They live here so the single geometry seam owns the model<->Box mapping. The
// overlay bindings call them after a move/resize unless the user bypasses
// snapping by holding the modifier key.

/** A neighbouring annotation's displayed extent, used as snap lines. */
export type SnapBox = Box;

/** A text box's or stamp's extent along the page as displayed. */
export function snapBoxOf(
  a: { origin: UserSpacePoint; width: number; height: number },
  page: PageGeometry,
): SnapBox {
  const { right, up } = displayAxes(page.rotation);
  return {
    x: a.origin.x * right.x + a.origin.y * right.y,
    y: a.origin.x * up.x + a.origin.y * up.y,
    width: a.width,
    height: a.height,
  };
}

/** The user-space origin of a displayed extent: the inverse of snapBoxOf. */
function originOf(box: SnapBox, page: PageGeometry): UserSpacePoint {
  return offsetAsDisplayed(userSpacePoint(0, 0), box.x, box.y, page.rotation);
}

/** Snap a just-moved text box to the grid or a neighbour's edge. */
export function snapMovedTextBox(
  moved: TextBox,
  siblings: readonly SnapBox[],
  page: PageGeometry,
): TextBox {
  const { dx, dy } = snapMoveDelta(snapBoxOf(moved, page), siblings);
  return { ...moved, origin: offsetAsDisplayed(moved.origin, dx, dy, page.rotation) };
}

/** Snap a just-moved signature stamp to the grid or a neighbour's edge. */
export function snapMovedStamp(
  moved: SignatureStamp,
  siblings: readonly SnapBox[],
  page: PageGeometry,
): SignatureStamp {
  const { dx, dy } = snapMoveDelta(snapBoxOf(moved, page), siblings);
  return { ...moved, origin: offsetAsDisplayed(moved.origin, dx, dy, page.rotation) };
}

/** Snap the edge a text-box resize moved, holding the anchored corner fixed. */
export function snapResizedTextBox(
  original: TextBox,
  resized: TextBox,
  siblings: readonly SnapBox[],
  page: PageGeometry,
): TextBox {
  const snapped = snapResizedBox(snapBoxOf(original, page), snapBoxOf(resized, page), siblings);
  // Snapping can pull an edge onto a line within MIN_SIZE of the anchor; keep the
  // editor's minimum-size floor that resizeTextBox enforces.
  return {
    ...resized,
    origin: originOf(snapped, page),
    width: Math.max(MIN_SIZE, snapped.width),
    height: Math.max(MIN_SIZE, snapped.height),
  };
}

/** Snap a scaled stamp's right edge to a line, preserving its aspect ratio. */
export function snapScaledStampBox(
  scaled: SignatureStamp,
  siblings: readonly SnapBox[],
  page: PageGeometry,
): SignatureStamp {
  const snapped = snapScaledStamp(snapBoxOf(scaled, page), siblings);
  // Clamp to the minimum width, then keep the stamp's aspect ratio.
  const width = Math.max(MIN_SIZE, snapped.width);
  const ratio = snapped.height / snapped.width;
  return { ...scaled, width, height: width * ratio };
}
