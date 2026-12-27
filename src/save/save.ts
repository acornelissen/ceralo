import {
  BlendMode,
  degrees,
  LineCapStyle,
  PDFCheckBox,
  PDFDict,
  PDFDocument,
  PDFDropdown,
  PDFName,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFString,
  PDFTextField,
  rgb,
  type PDFForm,
  type PDFPage,
} from "pdf-lib";
import type {
  Markup,
  MarkupQuad,
  DocumentModel,
  FieldValue,
  Ink,
  Shape,
  SignatureStamp,
  StickyNote,
  TextBox,
} from "../model/document";
import { offsetAsDisplayed } from "../model/coords";
import { embedTextFonts, type EmbeddedTextFonts, type TextFontFamilies } from "./font";

/** Inputs the projection needs from outside the pure model (e.g. font bytes). */
export interface SaveOptions {
  /**
   * Per-family font bytes, required only when text boxes are present. `sans`
   * must be provided; other families and variants fall back. See embedTextFonts.
   */
  readonly fonts?: TextFontFamilies;
  /**
   * Bake filled form fields into static page content with no editable layer.
   * Annotations are already drawn content, so this only affects AcroForm fields.
   */
  readonly flatten?: boolean;
}

/** Parse a "#rrggbb" colour into a pdf-lib rgb() value (components 0..1). */
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) {
    return { r: 0, g: 0, b: 0 }; // unknown colour saves as black
  }
  return {
    r: parseInt(match[1]!, 16) / 255,
    g: parseInt(match[2]!, 16) / 255,
    b: parseInt(match[3]!, 16) / 255,
  };
}

/**
 * Saving an encrypted PDF is refused: pdf-lib has no decryption support, so it
 * can neither preserve the encryption nor produce a valid decrypted copy. We
 * refuse rather than emit a broken or silently-unencrypted file (see m1-12).
 */
export class EncryptedSaveError extends Error {
  constructor() {
    super(
      "Ceralo can't save changes to an encrypted PDF yet. Remove the password (e.g. print to PDF) and reopen to edit.",
    );
    this.name = "EncryptedSaveError";
  }
}

/**
 * A filled field the PDF's form does not hold, even after relistFields. Saving
 * is refused: carrying on would drop what the user typed and still say "Saved".
 */
export class MissingFieldError extends Error {
  constructor(fieldName: string) {
    super(`the field "${fieldName}" is missing from this PDF's form, so its value can't be saved.`);
    this.name = "MissingFieldError";
  }
}

/**
 * Whether a PDF is encrypted. Used to refuse saving encrypted documents, since
 * pdf-lib cannot rewrite their content.
 */
export async function isEncryptedPdf(bytes: Uint8Array): Promise<boolean> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return doc.isEncrypted;
}

/** Select a radio option, accepting either the option name or its index. */
function selectRadio(group: PDFRadioGroup, value: string): void {
  const options = group.getOptions();
  // The UI value is pdf.js's on-state (often a positional index like "1"),
  // while pdf-lib selects by the /Opt export value (e.g. "blue"). Match by name
  // if it exists, otherwise treat the value as an index into the options.
  const option = options.includes(value) ? value : options[Number(value)];
  if (option !== undefined) {
    group.select(option);
  }
}

/**
 * The top of the field tree a widget belongs to, or null if it has none that the
 * form could list. The PDF is untrusted, so a /Parent loop counts as none.
 */
function rootField(doc: PDFDocument, widget: PDFRef): PDFRef | null {
  const seen = new Set<PDFRef>(); // PDFRef instances are interned per object
  let ref = widget;
  for (;;) {
    const dict = doc.context.lookup(ref);
    if (seen.has(ref) || !(dict instanceof PDFDict)) {
      return null;
    }
    seen.add(ref);
    const parent = dict.get(PDFName.of("Parent"));
    if (!(parent instanceof PDFRef)) {
      return ref;
    }
    ref = parent;
  }
}

/**
 * Add the fields whose widgets are on the pages but which the form's /Fields
 * leaves out. Some producers write such files (even with /Fields empty). Viewers
 * go by the page, so the fields look fillable, but pdf-lib only sees the list.
 */
function relistFields(doc: PDFDocument, form: PDFForm): void {
  const listed = new Set(form.acroForm.getFields().map(([, ref]) => ref));
  for (const page of doc.getPages()) {
    for (const entry of page.node.Annots()?.asArray() ?? []) {
      const widget = entry instanceof PDFRef ? doc.context.lookup(entry) : undefined;
      if (
        !(entry instanceof PDFRef) ||
        !(widget instanceof PDFDict) ||
        widget.get(PDFName.of("Subtype")) !== PDFName.of("Widget")
      ) {
        continue;
      }
      const root = rootField(doc, entry);
      if (root && !listed.has(root)) {
        listed.add(root);
        form.acroForm.addField(root);
      }
    }
  }
}

function applyFieldValue(form: PDFForm, { fieldName, value }: FieldValue): void {
  const field = form.getFieldMaybe(fieldName);
  if (!field) {
    throw new MissingFieldError(fieldName);
  }

  if (field instanceof PDFTextField) {
    field.setText(typeof value === "string" ? value : String(value));
  } else if (field instanceof PDFCheckBox) {
    if (value === true) {
      field.check();
    } else {
      field.uncheck();
    }
  } else if (field instanceof PDFRadioGroup) {
    selectRadio(field, String(value));
  } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
    field.select(String(value));
  }
}

/** Line advance as a multiple of font size, matching the editor's line-height. */
const LINE_HEIGHT_FACTOR = 1.15;

/**
 * Draw one text box onto its page. The origin is the box's bottom-left corner as
 * displayed, in user space, which is pdf-lib's drawing space. Lines run along
 * the page as displayed, so on a rotated page the text is turned to match. The
 * first baseline sits at the origin.
 */
function drawTextBox(
  page: PDFPage,
  fonts: EmbeddedTextFonts,
  box: TextBox,
  rotation: number,
): void {
  if (box.text.length === 0) {
    return;
  }
  const font = fonts.fontFor(box.family, box.bold, box.italic);
  const { r, g, b } = hexToRgb(box.color);
  const color = rgb(r, g, b);
  const lineHeight = box.fontSize * LINE_HEIGHT_FACTOR;
  // Lay out lines ourselves so each can be aligned within the box width; the
  // first line's baseline stays at the origin, matching the single-line case.
  box.text.split("\n").forEach((line, index) => {
    const lineWidth = font.widthOfTextAtSize(line, box.fontSize);
    const slack = box.width - lineWidth;
    const indent = box.align === "right" ? slack : box.align === "center" ? slack / 2 : 0;
    const start = offsetAsDisplayed(box.origin, indent, -index * lineHeight, rotation);
    page.drawText(line, {
      x: start.x,
      y: start.y,
      rotate: degrees(rotation),
      size: box.fontSize,
      font,
      color,
    });
  });
}

/** A markup rule's thickness as a fraction of the line-box height. */
const MARKUP_RULE_FACTOR = 0.07;
/** Floor on a markup rule's thickness so it never vanishes on small text. */
const MARKUP_RULE_MIN = 0.75;

/**
 * The rectangle, in user space, of a rule along a line of text, `offset` above
 * the side the text stands on. That side is the quad's bottom only for level
 * text; for text turned a quarter turn anticlockwise it is the right, and so on.
 */
function ruleBox(quad: MarkupQuad, offset: number, thickness: number) {
  const { origin, width, height } = quad;
  switch (quad.textAngle ?? 0) {
    case 0:
      return { x: origin.x, y: origin.y + offset, width, height: thickness };
    case 90:
      return { x: origin.x + width - offset - thickness, y: origin.y, width: thickness, height };
    case 180:
      return { x: origin.x, y: origin.y + height - offset - thickness, width, height: thickness };
    case 270:
      return { x: origin.x + offset, y: origin.y, width: thickness, height };
  }
}

/**
 * Draw one text-markup annotation as page content, one rectangle per quad. A
 * highlight fills the whole line box and is composited with Multiply so the
 * underlying glyphs still read through it; an underline is a thin rule along the
 * foot of the text and a strikethrough a thin rule along its middle. Quads are
 * already line boxes in user space, so they map straight through.
 */
function drawMarkup(page: PDFPage, markup: Markup): void {
  const { r, g, b } = hexToRgb(markup.color);
  const color = rgb(r, g, b);
  for (const quad of markup.quads) {
    if (markup.style === "highlight") {
      page.drawRectangle({
        x: quad.origin.x,
        y: quad.origin.y,
        width: quad.width,
        height: quad.height,
        color,
        blendMode: BlendMode.Multiply,
      });
      continue;
    }
    const sideways = quad.textAngle === 90 || quad.textAngle === 270;
    const lineHeight = sideways ? quad.width : quad.height;
    const thickness = Math.max(MARKUP_RULE_MIN, lineHeight * MARKUP_RULE_FACTOR);
    const offset = markup.style === "underline" ? 0 : lineHeight / 2 - thickness / 2;
    page.drawRectangle({ ...ruleBox(quad, offset, thickness), color });
  }
}

/** The axis-aligned bounding box (user space) of a shape's two points. */
function shapeBox(shape: Shape): { x: number; y: number; width: number; height: number } {
  return {
    x: Math.min(shape.start.x, shape.end.x),
    y: Math.min(shape.start.y, shape.end.y),
    width: Math.abs(shape.end.x - shape.start.x),
    height: Math.abs(shape.end.y - shape.start.y),
  };
}

/** The two short lines forming an arrowhead at `end`, pointing back along the shaft. */
function arrowHeadLines(
  shape: Shape,
): { start: { x: number; y: number }; end: { x: number; y: number } }[] {
  const angle = Math.atan2(shape.end.y - shape.start.y, shape.end.x - shape.start.x);
  const length = Math.max(6, shape.strokeWidth * 4);
  const spread = Math.PI / 7; // ~26 degrees off the shaft
  const tip = { x: shape.end.x, y: shape.end.y };
  return [angle - spread, angle + spread].map((a) => ({
    start: tip,
    end: { x: tip.x - length * Math.cos(a), y: tip.y - length * Math.sin(a) },
  }));
}

/**
 * Draw one shape as page content. Rectangle/ellipse use their two points' bounding
 * box with an optional fill; line/arrow run start -> end (arrowhead at end). All
 * geometry is already user space, which is pdf-lib's drawing space.
 */
function drawShape(page: PDFPage, shape: Shape): void {
  const stroke = hexToRgb(shape.stroke);
  const strokeColor = rgb(stroke.r, stroke.g, stroke.b);
  // Omit `color` entirely when there is no fill (exactOptionalPropertyTypes).
  const fill = shape.fill ? hexToRgb(shape.fill) : null;
  const fillOption = fill ? { color: rgb(fill.r, fill.g, fill.b) } : {};

  if (shape.shape === "rectangle") {
    const box = shapeBox(shape);
    page.drawRectangle({
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      borderColor: strokeColor,
      borderWidth: shape.strokeWidth,
      ...fillOption,
    });
    return;
  }
  if (shape.shape === "ellipse") {
    const box = shapeBox(shape);
    page.drawEllipse({
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      xScale: box.width / 2,
      yScale: box.height / 2,
      borderColor: strokeColor,
      borderWidth: shape.strokeWidth,
      ...fillOption,
    });
    return;
  }
  // line or arrow: the shaft, plus an arrowhead for arrows.
  page.drawLine({
    start: { x: shape.start.x, y: shape.start.y },
    end: { x: shape.end.x, y: shape.end.y },
    thickness: shape.strokeWidth,
    color: strokeColor,
  });
  if (shape.shape === "arrow") {
    for (const head of arrowHeadLines(shape)) {
      page.drawLine({
        start: head.start,
        end: head.end,
        thickness: shape.strokeWidth,
        color: strokeColor,
      });
    }
  }
}

/**
 * Draw one freehand ink annotation as a stroked polyline: each path becomes a
 * run of connected line segments with round caps so the joints read smoothly.
 * Points are already user space, which is pdf-lib's drawing space.
 */
function drawInk(page: PDFPage, ink: Ink): void {
  const { r, g, b } = hexToRgb(ink.color);
  const color = rgb(r, g, b);
  for (const path of ink.paths) {
    for (let i = 1; i < path.length; i += 1) {
      const from = path[i - 1]!;
      const to = path[i]!;
      page.drawLine({
        start: { x: from.x, y: from.y },
        end: { x: to.x, y: to.y },
        thickness: ink.strokeWidth,
        color,
        lineCap: LineCapStyle.Round,
      });
    }
  }
}

/** The user-space size of a sticky note's clickable icon rectangle. */
const NOTE_ICON_SIZE = 18;

/**
 * Add one sticky note as a real PDF /Text annotation, so its comment is readable
 * by any viewer (not flattened into page content). The anchor is the icon rect's
 * bottom-left in user space, which is pdf-lib's space, so it maps straight through.
 */
function addNote(doc: PDFDocument, page: PDFPage, note: StickyNote): void {
  const { x, y } = note.origin;
  const annotation = doc.context.obj({
    Type: "Annot",
    Subtype: "Text",
    Name: "Note",
    Open: false,
    Rect: [x, y, x + NOTE_ICON_SIZE, y + NOTE_ICON_SIZE],
    Contents: PDFString.of(note.text),
  });
  page.node.addAnnot(doc.context.register(annotation));
}

/**
 * Embed and draw one signature stamp on its page. The PNG is composited with its
 * transparency intact; the origin is the image's bottom-left corner as displayed,
 * in user space, and the image is turned about it to be upright on a rotated page.
 */
async function drawSignature(
  doc: PDFDocument,
  page: PDFPage,
  stamp: SignatureStamp,
  rotation: number,
): Promise<void> {
  const image = await doc.embedPng(stamp.pngBytes);
  page.drawImage(image, {
    x: stamp.origin.x,
    y: stamp.origin.y,
    width: stamp.width,
    height: stamp.height,
    rotate: degrees(rotation),
  });
}

/** A page's rotation as the editor showed it. */
function pageRotation(model: DocumentModel, pageIndex: number): number {
  return model.pages[pageIndex]?.rotation ?? 0;
}

/**
 * The save side of the seam: a pure projection from the document model to PDF
 * bytes via pdf-lib. No DOM, so it is fully unit-testable with golden-file
 * round-trips. Field values are applied through the AcroForm; appearances are
 * regenerated so the values show in every viewer. Text boxes are drawn with the
 * embedded Unicode font; signature stamps are embedded as PNG images.
 */
export async function saveModel(
  model: DocumentModel,
  options: SaveOptions = {},
): Promise<Uint8Array> {
  // pdf-lib cannot decrypt, so an encrypted source can be neither preserved nor
  // safely rewritten; refuse before touching its (still-encrypted) content.
  const doc = await PDFDocument.load(model.sourceBytes, { ignoreEncryption: true });
  if (doc.isEncrypted) {
    throw new EncryptedSaveError();
  }
  const pages = doc.getPages();

  if (model.fieldValues.length > 0 || options.flatten) {
    const form = doc.getForm();
    if (options.flatten || model.fieldValues.some((f) => !form.getFieldMaybe(f.fieldName))) {
      relistFields(doc, form);
    }
    for (const fieldValue of model.fieldValues) {
      applyFieldValue(form, fieldValue);
    }
    form.updateFieldAppearances();
    if (options.flatten) {
      // Bake the (now-appeared) field values into page content and drop the
      // interactive widgets, so the export has no editable AcroForm layer.
      form.flatten();
    }
  }

  const textBoxes = model.annotations.filter((a): a is TextBox => a.kind === "text");
  if (textBoxes.length > 0) {
    if (!options.fonts) {
      throw new Error("saveModel: fonts are required to draw text annotations");
    }
    const fonts = await embedTextFonts(doc, options.fonts);
    for (const box of textBoxes) {
      const page = pages[box.page];
      if (page) {
        drawTextBox(page, fonts, box, pageRotation(model, box.page));
      }
    }
  }

  for (const markup of model.annotations) {
    if (markup.kind !== "markup") {
      continue;
    }
    const page = pages[markup.page];
    if (page) {
      drawMarkup(page, markup);
    }
  }

  for (const shape of model.annotations) {
    if (shape.kind !== "shape") {
      continue;
    }
    const page = pages[shape.page];
    if (page) {
      drawShape(page, shape);
    }
  }

  for (const ink of model.annotations) {
    if (ink.kind !== "ink") {
      continue;
    }
    const page = pages[ink.page];
    if (page) {
      drawInk(page, ink);
    }
  }

  for (const note of model.annotations) {
    if (note.kind !== "note") {
      continue;
    }
    const page = pages[note.page];
    if (page) {
      addNote(doc, page, note);
    }
  }

  for (const stamp of model.annotations) {
    if (stamp.kind !== "signature") {
      continue;
    }
    const page = pages[stamp.page];
    if (page) {
      await drawSignature(doc, page, stamp, pageRotation(model, stamp.page));
    }
  }

  return doc.save();
}
