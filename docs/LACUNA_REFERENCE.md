# Lacuna Book Formatter — calibration reference

Source: `C:\Program Files\Lacuna Book Formatter` (installed desktop app, read-only study).
Distilled 2026-11-27. We port **factual style values** (sizes, spacings, glyph choices,
slot models) — not their code.

## What's in it

- `book-styles/<style>/` — **32 styles** × ~30 JSON components: `manifest`, `pagelayout`,
  `dropcap`, `first-paragraph`, `indentation`, `ornamental-break`, `chapter-numbering`,
  `section-title`, `section-subtitle`, `section-spacing`, `blockquote`, `callout-box`,
  `columns`, `endnote`, `grid`, `handwriting`, `image-caption`, `list`, `note`, `tables`,
  `text-conversation`, `subheading-h1..h6`
- `section-templates/` — `title-page.txt`, `copyright.txt`, `dedication.txt`, `also-by.txt`,
  `about-the-author.txt`, `bibliography.txt`, `table-of-contents.txt`
- `fonts/`, `noto-fallback/`, `emojis/` — bundled font library
- `lacuna.exe` (102MB, opaque binary — no asar/resources to read; the JSON style system is
  the accessible surface), `imageflow_tool.exe` (image processing)

## Model worth porting — Phase 3 print engine

### Page furniture = 12 slots × tokens (`pagelayout.json`)
- `leftPage` (verso) / `rightPage` (recto), each with `topLeft/topCenter/topRight`,
  `bottomLeft/bottomCenter/bottomRight`
- each slot: `null` or `customText` with tokens: `{book-title}`, `{author-name}`,
  `{page-number}` (modifier syntax like `{page-number:bold}`)
- Example (Headlong): verso bottomCenter = `"{book-title} — {page-number}"`,
  recto bottomCenter = `"{author-name} — {page-number}"` — note this is **reversed** vs
  KDP's recommendation (title on odd/recto, author on even/verso); conventions vary per
  style, so ours must be configurable. Default: **author verso / title recto** (KDP +
  Atticus samples).

### Chapter opening (`first-paragraph.json`)
- `start_on_right_page: true` in **all 32 styles** → chapters open on recto
- `enable_indentation` + `indentation_amount` + `no_indent_after_headings`
- first-line treatments: `first_line_small_caps` (8 styles), `first_line_uppercase` (4)
- `full_bleed` flag for chapter openers

## Cross-style values (median / range)

| Thing | Lacuna | Ours | Action |
|---|---|---|---|
| Indent | **1.25em** (23/32), range 0–1.6em | 1.5em (Atticus-sample calibrated) | keep ours |
| Drop cap size | ~3.0–3.5em typical (tail 2.65–5.96) | 3.1em | keep |
| Drop cap line span | 0.55–0.92, **0.8 typical** | 0.86 | keep (ours verified against samples) |
| Drop cap pad-right | ~0.1–0.15em | 0.09em | keep, close enough |
| Drop cap chars | 1, per-style display font, weight 400–700 | 1, body font | optional: per-theme drop cap font |
| Ornamental break | `horizontalRule` (width 12–45% line, thickness 1–3) / `text` (styled glyph) / `none` (spacing only); padding ~20/19px; `keep_with_content: true` | text / rules / blank | adopt geometry + widow flag in print phase |
| Body suggestion | 10pt / line-height 1.5 (`manifest.json`) | theme-driven | reference only |

### Chapter numbering strategies (`chapter-numbering.json`)
`numberOnly`, `numberOnlyPadded`, `romanOnly`, `chapterThenNumber`, `chapterThenSpelled`,
`spelledOnlyCapitalized`, `custom`; placement `aboveTitle` / `sameLine`
(`same_line_alignment: baseline|middle`); optional `chapter_prefix`, letter-spacing,
text-transform, color. Worth adopting as chapter-title options later.

## Front matter templates
- Title page: `{{BOOK_TITLE}}` / `by` / `{{AUTHOR_FULL_NAME}}`
- Copyright: `Copyright © {{YEAR}} by {{AUTHOR_FULL_NAME}}` + "All rights reserved." +
  standard reproduction paragraph.
- **Adopted 2026-11-27** (factual wording only, no code): our copyright page now follows
  this convention — `Copyright © {year} by {author}`, `All rights reserved.`, and the
  no-part reproduction clause (with the review exception) as the **default** rights block
  (`bookRightsLines_` / `BOOK_RIGHTS_*` in `scripts/export.html`); `dc:rights` defaults to
  "All rights reserved." too. A custom Rights field replaces the whole block. Guarded by
  the "rights statement" tests in `tests/epub-metadata.test.js`.

---

## NEVER adopt (verified against our codebase)

1. **Drop-cap float escape.** Lacuna's own preview shows the bug we fixed on 2026-11-27:
   a one-line first paragraph + two-line cap displaces the *next* paragraph's indent.
   Their `dropcap.json` has no containment concept. **Our fix stays**:
   `p.first { display: flow-root; }` in EPUB + Previewer. Guarded by tests
   `drop cap float contained to its paragraph` and `flow-root mirrored in previewer`
   (`tests/book-typography.test.js`) — never weaken them to match Lacuna output.
2. **`no_indent_after_headings: true`** (all 32 styles). Lacuna suppresses the first-
   paragraph indent after headings. The user explicitly wants the opposite (indent on →
   chapter opener indents — fixed 2026-11-27). Keep ours. If ever wanted, add as an
   **off-by-default** toggle.

## Adopt queue (candidates, not yet applied)

- Running-head slot model (12 slots + tokens) for the print phase — supersedes the plain
  `printRunningHeads` select when we build the furniture renderer
- `start_on_right_page` as print default (matches our spec's `chapterStart: "right"`)
- Ornamental-break geometry: rule width %, thickness, 20/19px padding, `keep_with_content`
- First-line small caps / uppercase as theme options
- Chapter numbering strategies + `aboveTitle`/`sameLine` placement
- Components we don't have yet: `endnote`, `callout-box`, `note`, `text-conversation`,
  `handwriting`, `image-caption`

## How to keep using Lacuna as a reference

- Export a sample book (EPUB + print PDF) and diff against our exports for end-to-end
  parity checks — remembering the two NEVER-adopt items above when results differ.
