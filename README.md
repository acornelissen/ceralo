# Ceralo

A minimal, free, cross-platform PDF viewer for filling forms, editing text and signing.

Ceralo is a desktop app (Tauri 2 + Vite + TypeScript) that opens a PDF, fills its
AcroForm fields, edits formatted text, marks up and annotates the page, and places a
visual signature, then saves the result back to a real PDF. It is deliberately small:
no accounts, no cloud, no telemetry.

## Status

Active development; latest release 1.1.2. Working today: AcroForm filling; formatted
free-text annotations with bold/italic/colour/alignment and a sans/serif/mono font
choice; text markup (highlight, underline, strikethrough); sticky-note comments; shapes
(rectangle, ellipse, line, arrow, with an optional fill); freehand ink; and drawn or
imported signatures, with reuse and a saved-signature manager. Plus selectable text with
copy; find-in-document; a custom right-click menu; keyboard move/resize of annotations
with snapping; undo/redo; printing; and flatten-on-export. Signing the Windows installers is the
main remaining gap. See the build plan in the [beads](https://github.com/gastownhall/beads)
tracker under `.beads/` (`bd ready` to list available work), the [changelog](CHANGELOG.md)
for release history, and [KNOWN_ISSUES.md](KNOWN_ISSUES.md) for current limitations.

## Made with AI

Claude Code wrote most of Ceralo's code, tests and docs. I decided what it should do and
what to leave out. Automated tests run on every code change, and
[KNOWN_ISSUES.md](KNOWN_ISSUES.md) lists what doesn't work yet. Commits are in my name,
whoever did the typing. Even though AI helped me create this, I tend to get quite
attached to all my projects. This means I keep coming back, improving it, and if it's
not good enough, I retire it.

## Screenshots

Filling an AcroForm — text, checkbox, radio, dropdown and list fields — with the
floating dock and the unsaved-changes dot on Save:

![Filling a PDF form in Ceralo](docs/screenshots/forms.png)

Adding free text, with the inline formatting toolbar (font, size, bold, italic,
colour, alignment):

![Adding a formatted text annotation](docs/screenshots/text.png)

Marking up text — highlight, underline and strikethrough, in any colour:

![Highlighting, underlining and striking through text](docs/screenshots/markup.png)

Drawing shapes — rectangle, ellipse, line and arrow, with an optional fill:

![Drawing shapes on a page](docs/screenshots/shapes.png)

Freehand ink for handwritten marks:

![Freehand ink drawn on a page](docs/screenshots/ink.png)

Drawing a signature to place on the page (or import an image, and save it for
reuse):

![Drawing a signature](docs/screenshots/signature.png)

## Install

Prebuilt installers for macOS, Windows and Linux are attached to every
[release](https://github.com/acornelissen/ceralo/releases/latest). Prefer to
build it yourself? See [Build](#build).

**macOS** (`.dmg`, universal for Intel and Apple Silicon): open the disk image and
drag Ceralo into Applications. The app is signed with a Developer ID and notarized
by Apple.

**Windows** (`.msi` or `_x64-setup.exe`): run the installer. It is **not yet
code-signed**, so if SmartScreen shows "Windows protected your PC", click **More
info**, then **Run anyway**. Signing is planned; see
[KNOWN_ISSUES.md](KNOWN_ISSUES.md).

**Linux** — pick the package for your distribution:

- AppImage: `chmod +x Ceralo_*_amd64.AppImage && ./Ceralo_*_amd64.AppImage`
- Debian/Ubuntu: `sudo apt install ./Ceralo_*_amd64.deb`
- Fedora/RHEL: `sudo dnf install ./Ceralo-*.x86_64.rpm`

## Requirements

Runtimes are pinned with [mise](https://mise.jdx.dev/):

```
mise install        # node 22, rust stable
npm install
```

You also need the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS
(on macOS, the Xcode Command Line Tools).

## Develop

```
npm run tauri dev     # launch the desktop app
npm test              # Vitest suite (headless)
npm run typecheck     # tsc --noEmit
npm run lint          # ESLint + Prettier
npm run format        # Prettier, write mode
```

Rust unit tests for the Tauri commands live in `src-tauri` and run with `cargo test`.

## Build

```
npm run tauri build   # produce a platform bundle in src-tauri/target
```

Released macOS builds are signed and notarized; Windows builds are unsigned for now
(SmartScreen warning). A bundle you build yourself is unsigned unless you supply your
own certificate. See [KNOWN_ISSUES.md](KNOWN_ISSUES.md) for this and other limitations.

## License

[Apache-2.0](LICENSE), copyright The Ceralo contributors. You are free to
use, modify, and redistribute the software, including commercially, under the
terms of the licence.
