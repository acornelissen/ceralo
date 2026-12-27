import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// What the app says it saved is checked here against the bytes it actually hands
// to the backend: save_pdf is stubbed to capture them, and pdf.js reads them back.

function fixture(name: string): number[] {
  return [...readFileSync(fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url)))];
}

async function openFixture(page: Page, name: string): Promise<void> {
  await page.addInitScript((bytes) => {
    let listenId = 0;
    const w = window as unknown as { __saved: number[] | null; __TAURI_INTERNALS__: unknown };
    w.__saved = null;
    w.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      unregisterCallback: () => {},
      invoke: async (cmd: string, args?: { bytes?: number[] }) => {
        if (cmd === "open_pdf") return { path: "/fixture.pdf", bytes };
        if (cmd === "save_pdf") w.__saved = args?.bytes ?? null;
        if (cmd === "plugin:event|listen") {
          listenId += 1;
          return listenId;
        }
        return null;
      },
    };
  }, fixture(name));
  await page.goto("/");
  await page.locator("#empty-open").click();
  await page.waitForSelector(".textLayer span");
}

async function addTextBox(page: Page, x: number, y: number): Promise<void> {
  await page.locator("#draw-menu").click(); // the text tool lives in this popover
  await page.locator("#text-tool").click();
  const pageBox = (await page.locator(".page-container").first().boundingBox())!;
  await page.mouse.click(pageBox.x + x, pageBox.y + y);
  await expect(page.locator(".text-box-input")).toBeFocused();
}

interface SavedText {
  str: string;
  /** Baseline start and direction as displayed, in points from the page's top-left. */
  x: number;
  y: number;
  direction: [number, number];
}

/** Save with the shortcut and return page 1's text as displayed in the saved file. */
async function saveAndRead(page: Page): Promise<SavedText[]> {
  // The app picks its modifier from the user agent, which the projects emulate
  // (macOS for webkit, Windows for chromium), not from the machine running this.
  const mac = await page.evaluate(() => navigator.userAgent.includes("Mac"));
  await page.keyboard.press(mac ? "Meta+s" : "Control+s");
  await expect(page.locator("#toasts")).toContainText("Saved.");
  const bytes = await page.evaluate(() => (window as unknown as { __saved: number[] }).__saved);
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const first = await doc.getPage(1);
  const viewport = first.getViewport({ scale: 1 });
  const { items } = await first.getTextContent();
  return items.flatMap((item) => {
    if (!("str" in item) || item.str === "") return [];
    const [a, b, , , e, f] = item.transform as number[];
    const [x, y] = viewport.convertToViewportPoint(e!, f!) as [number, number];
    const [tipX, tipY] = viewport.convertToViewportPoint(e! + a!, f! + b!) as [number, number];
    const length = Math.hypot(tipX - x, tipY - y);
    return [{ str: item.str, x, y, direction: [(tipX - x) / length, (tipY - y) / length] }];
  });
}

test("the save shortcut keeps text still being typed", async ({ page }) => {
  await openFixture(page, "two-page.pdf");
  await addTextBox(page, 160, 160);
  await page.keyboard.type("Hello");
  expect((await saveAndRead(page)).map((t) => t.str)).toContain("Hello");
});

test("dragging a box after typing saves its text at the new place", async ({ page }) => {
  await openFixture(page, "two-page.pdf");
  await addTextBox(page, 160, 160);
  await page.keyboard.type("Hello");
  await page.keyboard.press("Enter");

  const before = (await page.locator(".text-box").boundingBox())!;
  const grip = (await page.locator(".text-box-grip").boundingBox())!;
  const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 100, from.y + 100, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator(".text-box-input")).toHaveValue("Hello");
  const after = (await page.locator(".text-box").boundingBox())!;
  expect(after.x - before.x).toBeGreaterThan(80);

  expect((await saveAndRead(page)).map((t) => t.str)).toContain("Hello");
});

test("formatting and moving a box by keyboard after typing saves its text", async ({ page }) => {
  await openFixture(page, "two-page.pdf");
  await addTextBox(page, 160, 160);
  await page.keyboard.type("Hello");
  await page.keyboard.press("Enter");
  await page.locator(".text-box").focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Alt+ArrowRight");
  expect((await saveAndRead(page)).map((t) => t.str)).toContain("Hello");
});

test("a text box on a rotated page is upright in the editor and the saved file", async ({
  page,
}) => {
  await openFixture(page, "rotated-90.pdf");
  await addTextBox(page, 160, 160);
  await page.keyboard.type("Hello");

  const box = (await page.locator(".text-box").boundingBox())!;
  const pageBox = (await page.locator(".page-container").first().boundingBox())!;
  expect(box.width).toBeGreaterThan(box.height); // wide, not a tall sliver

  const saved = (await saveAndRead(page)).find((t) => t.str === "Hello")!;
  expect(saved.direction[0]).toBeCloseTo(1); // reads left to right as displayed
  expect(saved.direction[1]).toBeCloseTo(0);
  const scale = 1.25; // the app's opening zoom
  expect(Math.abs(saved.x - (box.x - pageBox.x) / scale)).toBeLessThan(2);
  expect(Math.abs(saved.y - (box.y + box.height - pageBox.y) / scale)).toBeLessThan(2);
});

test("a second quick save lands after the first, so the newest edits are on disk", async ({
  page,
}) => {
  await openFixture(page, "two-page.pdf");
  // A backend whose first write is slow: the file holds whichever write ends last.
  await page.evaluate(() => {
    const w = window as unknown as {
      __saved: number[] | null;
      __writes: number;
      __TAURI_INTERNALS__: { invoke: (cmd: string, args?: { bytes?: number[] }) => unknown };
    };
    const invoke = w.__TAURI_INTERNALS__.invoke;
    let calls = 0;
    w.__writes = 0;
    w.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      if (cmd !== "save_pdf") return invoke(cmd, args);
      calls += 1;
      if (calls === 1) await new Promise((resolve) => setTimeout(resolve, 1000));
      w.__saved = args?.bytes ?? null;
      w.__writes += 1;
      return null;
    };
  });
  const mac = await page.evaluate(() => navigator.userAgent.includes("Mac"));
  const shortcut = mac ? "Meta+s" : "Control+s";

  await addTextBox(page, 160, 160);
  await page.keyboard.type("First");
  await page.keyboard.press(shortcut);
  await page.keyboard.type("Second");
  await page.keyboard.press(shortcut);

  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __writes: number }).__writes))
    .toBe(2);
  const bytes = await page.evaluate(() => (window as unknown as { __saved: number[] }).__saved);
  const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const { items } = await (await doc.getPage(1)).getTextContent();
  expect(items.map((item) => ("str" in item ? item.str : ""))).toContain("FirstSecond");
  await expect(page.locator("#save")).toHaveAttribute("data-dirty", "false");
});
