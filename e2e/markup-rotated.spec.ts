import { test, expect, type Page } from "@playwright/test";
import { degrees, PDFDocument, StandardFonts } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// Markup has to follow the text, which can run any way relative to the page: a
// landscape page is often a /Rotate 90 page whose text is turned back upright.

const TEXT = "Sideways";
const START = { x: 300, y: 400 }; // baseline start, in user space
const FONT_SIZE = 24;
const SCALE = 1.25; // the app's opening zoom

interface Sample {
  rotate: number; // the page's /Rotate
  angle: number; // the text's angle in user space, counterclockwise
  foot: "bottom" | "left" | "top" | "right"; // the side its baseline is on, as displayed
}

const SAMPLES: Sample[] = [
  { rotate: 0, angle: 0, foot: "bottom" },
  { rotate: 0, angle: 90, foot: "right" },
  { rotate: 90, angle: 0, foot: "left" },
  { rotate: 90, angle: 90, foot: "bottom" },
  { rotate: 180, angle: 0, foot: "top" },
  { rotate: 180, angle: 180, foot: "bottom" },
  { rotate: 270, angle: 0, foot: "right" },
  { rotate: 270, angle: 270, foot: "bottom" },
];

async function samplePdf({ rotate, angle }: Sample): Promise<number[]> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([612, 792]);
  page.setRotation(degrees(rotate));
  page.drawText(TEXT, { ...START, size: FONT_SIZE, font, rotate: degrees(angle) });
  return [...(await doc.save())];
}

async function openPdf(page: Page, bytes: number[]): Promise<void> {
  await page.addInitScript((data) => {
    let listenId = 0;
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      unregisterCallback: () => {},
      invoke: async (cmd: string) => {
        if (cmd === "open_pdf") return { path: "/fixture.pdf", bytes: data };
        if (cmd === "plugin:event|listen") {
          listenId += 1;
          return listenId;
        }
        return null;
      },
    };
  }, bytes);
  await page.goto("/");
  await page.locator("#empty-open").click();
  await page.waitForSelector(".textLayer span");
}

/** The baseline's two ends as displayed, in CSS pixels from the page's top-left. */
async function displayedBaseline(bytes: number[]): Promise<[number, number][]> {
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const first = await doc.getPage(1);
  const viewport = first.getViewport({ scale: SCALE });
  const { items } = await first.getTextContent();
  const item = items.find((i) => "str" in i && i.str === TEXT) as {
    transform: number[];
    width: number;
  };
  const [a, b, , , e, f] = item.transform as [number, number, number, number, number, number];
  const unit = Math.hypot(a, b);
  const end = [e + (a / unit) * item.width, f + (b / unit) * item.width] as const;
  return [
    viewport.convertToViewportPoint(e, f) as [number, number],
    viewport.convertToViewportPoint(...end) as [number, number],
  ];
}

for (const sample of SAMPLES) {
  test(`an underline follows text at ${sample.angle} on a /Rotate ${sample.rotate} page`, async ({
    page,
  }) => {
    const bytes = await samplePdf(sample);
    await openPdf(page, bytes);
    const span = page.locator(".textLayer span", { hasText: TEXT });
    await span.evaluate((el) => window.getSelection()!.selectAllChildren(el));
    await page.locator("#highlight-menu").click();
    await page.locator("#markup-underline").click();

    const quad = page.locator(".overlay .markup-quad.markup-underline");
    await expect(quad).toHaveCount(1);
    await expect(quad).toHaveAttribute("data-foot", sample.foot);

    const pageBox = (await page.locator(".page-container").first().boundingBox())!;
    const box = (await quad.boundingBox())!;
    const left = box.x - pageBox.x;
    const top = box.y - pageBox.y;
    const [start, end] = await displayedBaseline(bytes);
    const near = (actual: number, expected: number, slack: number): void =>
      expect(Math.abs(actual - expected)).toBeLessThan(slack);

    // The rule runs the length of the text and sits just under its baseline.
    if (sample.foot === "bottom" || sample.foot === "top") {
      near(left, Math.min(start![0], end![0]), 3);
      near(left + box.width, Math.max(start![0], end![0]), 3);
      near(sample.foot === "bottom" ? top + box.height : top, start![1], 11);
    } else {
      near(top, Math.min(start![1], end![1]), 3);
      near(top + box.height, Math.max(start![1], end![1]), 3);
      near(sample.foot === "right" ? left + box.width : left, start![0], 11);
    }
    const borders = await quad.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        top: s.borderTopWidth,
        right: s.borderRightWidth,
        bottom: s.borderBottomWidth,
        left: s.borderLeftWidth,
      };
    });
    expect(borders).toEqual({
      top: "0px",
      right: "0px",
      bottom: "0px",
      left: "0px",
      [sample.foot]: "2px",
    });
  });
}
