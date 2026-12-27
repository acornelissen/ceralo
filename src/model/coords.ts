import type { PageGeometry } from "./document";
import { screenPoint, userSpacePoint, type ScreenPoint, type UserSpacePoint } from "./geometry";

// THE coordinate seam: the one place that converts between PDF user space
// (points, bottom-left origin, unrotated) and screen space (CSS pixels,
// top-left origin), honouring scale and page rotation (0/90/180/270).
//
// The transform replicates pdf.js's PageViewport exactly, so an overlay placed
// with modelToScreen lands on the same pixel pdf.js rendered the page content
// to. The save projection (m1-7) uses screenToModel-style maths on the pdf-lib
// side, which is why this lives in pure, framework-free code.
//
// Device pixel ratio is deliberately NOT handled here: the seam works in CSS
// pixels so overlays and the CSS-displayed canvas share one space. Crisp Retina
// rendering (canvas backing store * dpr) is a rendering concern in src/pdf.

export interface Viewport {
  readonly scale: number;
}

type Matrix = readonly [number, number, number, number, number, number];

function normalizeRotation(rotation: number): number {
  return ((rotation % 360) + 360) % 360;
}

/** The rotation part [a, b, c, d] of the matrix, matching pdf.js PageViewport. */
function rotationMatrix(rotation: number): readonly [number, number, number, number] {
  let ra = 1;
  let rb = 0;
  let rc = 0;
  let rd = -1;
  switch (normalizeRotation(rotation)) {
    case 90:
      ra = 0;
      rb = 1;
      rc = 1;
      rd = 0;
      break;
    case 180:
      ra = -1;
      rb = 0;
      rc = 0;
      rd = 1;
      break;
    case 270:
      ra = 0;
      rb = -1;
      rc = -1;
      rd = 0;
      break;
    default:
      break;
  }
  return [ra, rb, rc, rd];
}

/** Build the affine matrix [a, b, c, d, e, f] mapping user space to screen. */
function viewportMatrix(page: PageGeometry, viewport: Viewport): Matrix {
  const { width, height } = page;
  const scale = viewport.scale;
  const [ra, rb, rc, rd] = rotationMatrix(page.rotation);

  const centerX = width / 2;
  const centerY = height / 2;
  const offsetX = (ra === 0 ? centerY : centerX) * scale;
  const offsetY = (ra === 0 ? centerX : centerY) * scale;

  const a = ra * scale;
  const b = rb * scale;
  const c = rc * scale;
  const d = rd * scale;
  const e = offsetX - a * centerX - c * centerY;
  const f = offsetY - b * centerX - d * centerY;
  return [a, b, c, d, e, f];
}

/** Convert a user-space point to a screen-space point for the given page/viewport. */
export function modelToScreen(
  point: UserSpacePoint,
  page: PageGeometry,
  viewport: Viewport,
): ScreenPoint {
  const [a, b, c, d, e, f] = viewportMatrix(page, viewport);
  return screenPoint(a * point.x + c * point.y + e, b * point.x + d * point.y + f);
}

/** Convert a screen-space point back to user space: the exact inverse of modelToScreen. */
export function screenToModel(
  point: ScreenPoint,
  page: PageGeometry,
  viewport: Viewport,
): UserSpacePoint {
  const [a, b, c, d, e, f] = viewportMatrix(page, viewport);
  const determinant = a * d - c * b;
  const dx = point.x - e;
  const dy = point.y - f;
  return userSpacePoint((d * dx - c * dy) / determinant, (-b * dx + a * dy) / determinant);
}

// Text boxes and signatures have a "right way up": their width and height are
// measured along the page as displayed, not along the unrotated user-space axes.
// These helpers give that displayed frame. On an unrotated page it is user space.

/** A direction in user space. */
export interface Direction {
  readonly x: number;
  readonly y: number;
}

/** The unit vectors that point right and up on the page as displayed. */
export function displayAxes(rotation: number): { right: Direction; up: Direction } {
  const [a, b, c, d] = rotationMatrix(rotation);
  // Screen x grows along (a, c) and screen y, which points down, along (b, d).
  // Adding 0 turns -0 into 0.
  return { right: { x: a + 0, y: c + 0 }, up: { x: 0 - b, y: 0 - d } };
}

/** The user-space point `right` along and `up` from `origin`, as displayed. */
export function offsetAsDisplayed(
  origin: UserSpacePoint,
  right: number,
  up: number,
  rotation: number,
): UserSpacePoint {
  const axes = displayAxes(rotation);
  return userSpacePoint(
    origin.x + right * axes.right.x + up * axes.up.x,
    origin.y + right * axes.right.y + up * axes.up.y,
  );
}
