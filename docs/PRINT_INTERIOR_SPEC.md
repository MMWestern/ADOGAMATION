# Print Interior Spec (KDP + IngramSpark)

Consolidated production requirements for the **print interior** phase, distilled from:

- **KDP** — Paperback & Hardcover setup / manuscript checklist:
  <https://kdp.amazon.com/en_US/help/topic/G201834230> · <https://kdp.amazon.com/en_US/help/topic/GVBQ3CMEQW3W2VL6>
- **IngramSpark** — File Creation Guide (8.24.26 edition, 42pp):
  <https://www.ingramspark.com/hubfs/downloads/file-creation-guide.pdf>
- **Atticus print samples** (6 author exports) for house conventions: running heads, folios, drop caps, epigraphs, scene-break ornaments.

Where the two printers differ, the **stricter** value wins — the same interior PDF should pass both.

---

## 1. Trim sizes

### KDP paperback presets (in / max pages)
5×8 (24–828) · 5.25×8 (24–828) · 5.5×8.5 (24–828) · 6×9 (24–828) · 6.14×9.21 (24–828) · 7×10 (24–828) · 7.5×9.25 (24–828) · 8×10 (24–828) · 8.25×11 (24–828) · 8.27×11.69 / A4 (24–828)

### KDP hardcover presets
5.5×8.5 · 6×9 · 6.14×9.21 · 7×10 · 7.25×9.25 · 7.5×9.25 · 8×10 · 8.25×11 — **75–550 pages** (case laminate), no bleed or full bleed.

### IngramSpark
Standard matrix + **custom trim**: Perfect bound 4–8.5" × 6–11" (crème/groundwood capped at 6.14×9.252); Case laminate/dust jacket 5–8.5" × 7–11" (dust jacket ≤ 6.14×9.252). Page ranges 18–900 (PF) / 18–840 (HC) by paper.

**Phase-3 UI:** trim presets as a select (5×8, 5.25×8, 5.5×8.5, 6×9, 6.14×9.21, 7×10, 7.5×9.25, 8×10, 8.25×11, 8.27×11.69) + custom W/H. Default for the Drayton series: **5.5×8.5**.

---

## 2. Bleed

- Bleed = **+0.125" (3 mm)** on **top, bottom, outside** edges only. **Never** on the bind (gutter) side.
- Page size with bleed: `width + 0.125"`, `height + 0.25"`.
- Bleed elements (backgrounds/images that run off) must extend the full 0.125" past trim.
- No-bleed interiors are built at exact trim size (IngramSpark B&W allows this; KDP accepts both).

---

## 3. Margins & gutter

| Item | Value |
|---|---|
| Recommended base margin (all sides) | **0.5" (13 mm)** — IngramSpark; all text, folios, running heads, non-bleed images stay inside |
| Extra bind-side white strip (IngramSpark, PB/HC) | +0.125" (3 mm) on top of the 0.5" — images/backgrounds stop 0.125" from trim on bind side |
| KDP outside/top/bottom minimum | ≥ 0.25" (no bleed) / ≥ 0.375" (bleed) |
| KDP gutter (inside margin) by page count | 24–150 pp → 0.375" · 151–300 → 0.5" · 301–500 → 0.625" · 501–700 → 0.75" · 701–828 → 0.875" |
| Print variance | ±1/16" (2 mm) on all edges (IngramSpark) — keep critical text 0.25"+ inside trim |

**Rule for the engine:** `gutter = max(0.5", kdpGutterFor(pageCount)) + (0.125" if imprint requests strip)`. Outside/top/bottom = 0.5" default (configurable, floor = KDP minimum for the chosen bleed mode).

### Paper bulk & spine width (KDP formulas)

| Stock | Bulk (inches/page) | Spine width |
|---|---|---|
| White (50 lb / 74 gsm) | 0.002252 | pages × 0.002252" |
| Cream (50 lb / 74 gsm) | 0.0025 | pages × 0.0025" |
| Premium color (70 lb / 104 gsm) | 0.002347 | pages × 0.002347" |
| Standard color (50 lb / 74 gsm) | 0.002252 | pages × 0.002252" |

- **Bulk-aware auto-gutter** (implemented): the KDP gutter table is calibrated for white stock; a bulkier stock makes the same page count a thicker book. The lookup therefore uses bulk-adjusted pages: `nEff = round(pages × stockPpi / 0.002252)`. Cream 300 pp resolves like white 333 pp → 0.625" gutter. A manual gutter always wins.
- Cover width (cover handoff) = bleed + back cover + spine + front cover + bleed.

### Verso/recto mirroring (implemented)

- Folio 1 (strip index 0) is a **recto**: odd folios recto, even folios verso.
- The **gutter sits left on recto pages, right on verso pages**; the outer margin takes the opposite side. Facing pages therefore push their text blocks away from the spine.
- **Bleed** runs on top/bottom/**outside** — never the bind side — so the 0.125" trim inset flips sides with the parity.
- **Spread pairing** is book-physical: spreads face a verso (even folio, left) with the recto that follows (odd folio, right) = strip pairs (2k+1, 2k+2); the opening spread is a **blank verso facing folio 1**. The Phase 3 paginator inserts the real blanks so chapter starts land recto when "Chapter start: right page" is set.
- Running heads alternate per side with the parity (author verso / title recto by default).

---

## 4. Page architecture (from the Atticus samples)

- **Chapter openers:** chapter title centered (theme heading font), **no running head**, folio may be suppressed or kept (Atticus keeps folio; suppress head). Drop cap on first paragraph (after epigraph if present). Start chapters on **recto (odd page)** if we pad blanks — but for KDP/IngramSpark parity a plain right-side start with optional blank verso is fine; blank pages count toward page count.
- **Running heads:** **author on verso (even), book title on recto (odd)** (KDP's recommended convention, confirmed by samples). Small caps or theme tracking; suppressed on chapter-opening pages.
- **Folios:** centered at bottom (samples) — position configurable (outside-bottom is the other house option). Front matter counted but folio display typically starts at chapter 1 (roman numerals in front matter is optional, keep simple: arabic throughout or start at 1).
- **Body:** justified + hyphenated, 1.5em first-line indents, no paragraph gaps (already in the engine), drop caps ~2 lines, subheads italic left-aligned, epigraphs small-caps centered — **all already shared with the previewer/EPUB engine**.
- **Scene breaks:** the three styles (text / rules ornament / blank) carry over unchanged.

---

## 5. Front matter order (print)
Half title → (series page) → Title → Copyright (imprint name + logo from theme) → Dedication → Epigraph → TOC → Chapter 1…
- **TOC page numbers are added after pagination** (KDP explicit). Engine must paginate first, then render the TOC with real folios.

---

## 6. Typography floor
- Body text ≥ **7pt** (KDP); recommend 10–12pt for trade.
- Rule/stroke lines ≥ **0.125pt at 100% black** (IngramSpark).
- Body text ≤ 24pt at **100% black** in color books (larger display type may use rich black).

---

## 7. Images
- B&W: 1-bit line art **600 ppi**; 8-bit grayscale halftones **300 ppi** (IngramSpark; 175 LPI max). Convert RGB/CMYK → grayscale before submit.
- Color: **CMYK, 300 ppi** (≥72 ppi hard floor — below rejected), max **240% total ink**, rich black 60/40/40/100, **no spot colors** (convert PMS→CMYK), no ICC profile embedding needed.

---

## 8. PDF compliance (interior + cover)
- **PDF/X-1a:2001** or **PDF/X-3:2002** (IngramSpark; both KDP and IS accept). Fonts **fully embedded** (IS rejects otherwise).
- **Single-page** PDF — no spreads (IS rejects spreads).
- **No crop/printer/registration marks** (marks live only on IS's own templates).
- File naming (IS): `isbn_txt.pdf` / `isbn_cov.pdf`.
- Page count must be **even** (IS pads the last page blank for manufacturing info). Signatures: ≤6.14×9.252 prints in 6- or 4-page sheets, larger in 4-page — fine detail; just force even counts.

---

## 9. Cover handoff inputs (not generated in Phase 3 — data we must supply)
- **Spine width** from page count × PPI (paper stock dependent); IS cover template generator is authoritative. **< 48 pages: no spine text.**
- Spine text safety: 0.0625" (2 mm) each side; if spine > 0.35" safety is 0.0625", below that 0.03125".
- Case laminate bleed width = 0.625" + board W + 0.5" + spine + 0.5" + board W + 0.625" (board = trim W − 0.185", H + 0.25").
- Dust jacket adds 3.25" flaps + 0.25" folds + 0.125" bleed.
- Pink safety area = 0.125" inside fold lines, outside gutter lines; keep text 0.25" inside for best results.

---

## 10. Engine mapping (print phase implementation)

The print interior is **the same engine** with a paged-media stylesheet:

1. **Settings model** (book settings / theme additions):
   `printTrimW`, `printTrimH`, `printBleed` (bool), `printMarginOuter`, `printMarginTop`, `printMarginBottom`, `printGutterAuto` (bool) + `printGutter`, `printRunningHeads` (none / author-title / title-author), `printFolioPos` (bottom-center / bottom-outside), `printChapterStart` (right / any), `printFrontMatter` order flags.
2. **Pagination engine:** render book HTML into a paged container (CSS `@page` + our existing page-flip column logic can prototype it; for true PDF we use **paged.js or browser print-to-PDF** from a generated print HTML). Two passes: paginate → collect chapter start folios → regenerate TOC with page numbers → re-paginate (stable because TOC lines are fixed height).
3. **Output:** "Print interior (PDF)" export generates a self-contained print HTML (embedded WOFF2, @page size = trim + bleed, running heads via `@page` margin boxes… which Chrome does NOT support — so running heads/folios are stamped per page by our own pagination pass, or via paged.js margin boxes).
4. **PDF/X honesty check:** browser/Chrome output is **not** PDF/X-tagged. Options: (a) ship PDF + a "prepress" note telling users to run Acrobat Preflight → PDF/X-1a convert (free in Acrobat Pro), or (b) integrate Ghostscript via a small companion CLI. Start with (a); (b) is optional tooling later.
5. **Previewer:** add a **"Print" device mode** to the Previewer (fixed 5.5×8.5 pages with mirrored gutters, running heads + folios) so print layout is visible before export — direct reuse of the page-flip pane, since it already paginates.

---

## 11. Verification checklist (for the print phase tests)
- [x] Bleed math: no-bleed = trim size; bleed = W+0.125, H+0.25; bind side never bleeds
- [x] Gutter table honored per page count + paper bulk; even page count enforced (`paginateFlow_`)
- [ ] Margins floors match KDP minimums; heads/folios inside 0.5" safety
- [x] Running heads: author verso / title recto; suppressed on chapter openers
- [x] TOC page numbers = real paginated folios (two-pass, cross-checked live)
- [x] Fonts embedded in output (base64 WOFF2); body ≥ 7pt (11pt); rules ≥ 0.125pt
- [ ] PDF is single-page, no marks, even count (Chrome print from the generated HTML; PDF/X note ships with it)

### Implemented (2026-11-27): `paginateFlow_` + print HTML export
- **Export → "Print interior (HTML)"** generates a self-contained document: explicit
  `.print-page` boxes at trim + bleed (mirrored verso/recto origins), stamped heads +
  folios, blank verso insertions for recto chapter starts, trailing blank for even
  counts, real TOC folios with dot leaders. Open in Chrome → Print → Save as PDF.
- Two-pass pagination: measure (margin-safe `.bwrap` flow-root wrappers) → flow →
  TOC folios → re-measure/re-flow only if heights move. Pixel-exact page slices:
  split paragraphs re-render inside clipped parts (`margin-top:-offset`).
- Preview parity: `bookContentHtml_` is shared by the Previewer and the print engine.
