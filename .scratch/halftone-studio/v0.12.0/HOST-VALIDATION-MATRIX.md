# v0.12.0 — Host Validation Matrix

The honest status of every capability against the only three categories that matter:

| Category | Meaning | Evidence required |
| --- | --- | --- |
| **HF** — host-free | Runs and is testable under Ubuntu/Node with no Photoshop | unit/integration tests in `tests/` |
| **UXP-D** — UXP documented | Needs a host API that is documented in Adobe's UXP reference | linked doc + adapter code |
| **PS-V** — Photoshop verified | Observed working in a real Photoshop session | screenshot/log from a real run |

**Nothing in this document is PS-V.** There is no Photoshop on this machine, no
adapter has ever been executed, and `imaging.getPixels` is declared but never
called (`src/types/host.d.ts:58-61`,
`src/adapters/photoshop/capabilities.ts:107-108`,
`docs/COMPATIBILITY.md:206`). Any claim of PS-V in a later increment must carry
the run evidence; it cannot be inherited from this document.

---

## 1. Status matrix

### Area 01 — Image Preparation

| Capability | Category | Notes |
| --- | --- | --- |
| Levels, black/white point, gamma | **HF** | pure tonal maths |
| Output levels, tonal range | **HF** | pure |
| Curves (monotone) | **HF** | pure |
| Colour-range selection + tolerance | **HF** | `color/selection` |
| Background removal | **HF** | composition, not segmentation (D14) |
| Transparency cleanup on a detached alpha plane | **HF** | alpha read from the buffer |
| **Reading the document's real alpha** | **UXP-D** | needs `getPixels({ applyAlpha })` |
| Masks, edge cleanup | **HF** | `morphology` |

### Area 02 — Colour Science

| Capability | Category | Notes |
| --- | --- | --- |
| RGB↔CMYK (device algebra) | **HF** | exists |
| Lab, HSB/HSV, LCh | **HF** | to be written |
| ΔE76 / ΔE2000 | **HF** | to be written |
| Channel mixer, mono, balance | **HF** | to be written |
| ICC-aware conversion | **out of scope** | D4 |
| Reading the document's embedded profile | **not attempted** | would require ICC |

### Area 03 — Gradient & Tone Grading

| Capability | Category | Notes |
| --- | --- | --- |
| Gradient definition, stops, interpolation | **HF** | new engine |
| Duotone, gradient map, tone grading | **HF** | new engine |
| 1-D LUT generation | **HF** | new engine |
| 3-D LUT / `.cube` export | **out of scope** | needs sampling + gamut policy |
| Applying to document pixels | **UXP-D** | via Area 08 read/write |

### Area 04 — Sharpening

| Capability | Category | Notes |
| --- | --- | --- |
| Halo-controlled USM, edge/noise protection | **HF** | new engine |
| Radius in physical units | **HF** | pure conversion once dpi is known |
| **Reading document dpi** | **UXP-D** | DOM resolution property |
| Applying to document pixels | **UXP-D** | via Area 08 |

### Area 05 — Separation

| Capability | Category | Notes |
| --- | --- | --- |
| Channel-preserving / linear mixing | **HF** | exists |
| White ink, underbase, knockout | **HF** | to be written |
| Coverage, ink limits, TAC, trapping | **HF** | exists in `color/` |
| Per-ink TRC | **HF** (engine) / **blocked** (persistence) | profile schema v1 cannot store it |
| ICC separation | **out of scope** | caller-injected converter only |
| **Writing a spot channel** | **not attempted** | no documented UXP path (TC1) |

### Area 06 — Screening

| Capability | Category | Notes |
| --- | --- | --- |
| AM screening, lpi, angle, round/elliptical/square | **HF** | implemented + tested |
| Lattice, TRC, snapshot | **HF** | implemented |
| FM screening | **not available** | rejected at contract level |
| Cross / diamond / line shapes | **not available** | not implemented |
| Comparison against Photoshop `Bitmap` | **PS-V only** | reference, never implementation |

### Area 07 — Preview & Workflow

| Capability | Category | Notes |
| --- | --- | --- |
| Pipeline, preset evaluation, validation | **HF** | new pure layer |
| Deterministic preview from real pixels | **HF** once pixels are supplied | pure render |
| Snapshot sealing / verification | **HF** | exists |
| **Obtaining the real pixels for the preview** | **UXP-D** | Area 08 read path |
| Preset persistence | **HF** | injected filesystem port |
| Progress and cancellation | **HF** | pure |
| Before/after UI | **not in v0.12.0** | — |

### Area 08 — Photoshop Integration

| Capability | Category | Documented API | State |
| --- | --- | --- | --- |
| Read document pixels | **UXP-D** | `imaging.getPixels({ documentID })` | adapter not written |
| Read layer pixels | **UXP-D** | `imaging.getPixels({ layerID })` | adapter not written |
| Read buffer | **UXP-D** | `PhotoshopImageData.getData({ chunky, fullRange })` | adapter not written |
| Create pixel layer | **UXP-D** | `document.createPixelLayer()` | adapter not written |
| Write pixels | **UXP-D** | `imaging.putPixels({ layerID, imageData })` | adapter not written |
| Create image data | **UXP-D** | `imaging.createImageDataFromBuffer(buf, opts)` | adapter not written |
| Inspect document (size, dpi, depth, mode) | **UXP-D** | Photoshop DOM | partially declared |
| **Write a spot channel** | **unsupported** | **no documented API** | research only |
| Export PNG/PDF/TIFF | **unsupported** | **no validated path** | not implemented |

---

## 2. The four host facts this design is built on

These were confirmed against `/adobedocs/uxp-photoshop` (`ps-reference/media/imaging.md`,
`classes/document.md`) and are load-bearing. If any is contradicted by a real run,
the affected area changes, not the documentation's tone.

### 2.1 `putPixels` writes pixel layers only

`imaging.putPixels` requires a **pixel layer** target. It does not write channels.
Therefore:

- Materialisation = create one pixel layer per ink and write it.
- Spot channels cannot be materialised by this path.
- The UI must never label a generated layer as a "spot channel" unless a channel
  write is separately proven.

### 2.2 The 16-bit range trap

`getData`/`createImageDataFromBuffer` take `fullRange`, **default `false`**.

| `fullRange` | Value range | Engine expectation |
| --- | --- | --- |
| `false` (default) | `[0..32768]` | ✗ half range |
| `true` | `[0..65535]` | ✓ matches fixed-point |

The adapter must set `fullRange: true` on **every** 16-bit read and every 16-bit
`createImageDataFromBuffer`. A miss silently halves tonal precision and presents
as a bad separation, not as a bug. This is the single most dangerous host
boundary in the release.

### 2.3 `chunky` is a declared layout, not a guess

`getData({ chunky })` defaults to `chunky: true`. The canonical surface declares
its layout; the adapter maps `planar` ↔ `chunky: false` explicitly and never
infers. Interleaving is decided once, in the descriptor.

### 2.4 `componentSize` is explicit

`getPixels({ componentSize })` accepts `-1`, `8`, `16`, `32`. `-1` means "current
document depth". The adapter must not rely on `-1` when the engine needs a known
format; it requests the exact depth the pipeline will consume, or converts once at
the boundary with a typed, logged conversion.

---

## 3. What can be proven in Ubuntu, and what cannot

| Question | Answerable in Ubuntu | Requires Photoshop |
| --- | --- | --- |
| Does the pipeline produce the same bytes twice? | **yes** | no |
| Does separation + screening match golden output? | **yes** | no |
| Does an invalid preset abort cleanly? | **yes** | no |
| Does `getPixels` return the expected shape? | only against a fake | **yes** |
| Does `putPixels` accept our buffer? | no | **yes** |
| Is `fullRange: true` respected? | no | **yes** |
| Does a spot-channel write work? | no | **yes, if it exists at all** |
| Do 16-bit values round-trip without halving? | no | **yes** |

**Rule:** a capability is not called working because an adapter compiles. It is
working when a real Photoshop run produces the expected document. Until then the
status is UXP-D and the UI says so.

---

## 4. Verification protocol (to run on Windows, later)

This is the script that must exist before any Area 08 claim becomes PS-V. It is
described, not executed.

1. Open a known 8-bit RGB document. Read a 64×64 region with `getPixels`.
   Compare against the same region exported by another tool; assert per-channel
   equality of code values.
2. Open a known 16-bit document. Read with `fullRange: true`. Assert the sample
   range spans above `32768` where the image is bright. Then read with
   `fullRange: false` and record the halving — this proves the trap is real and
   that the adapter avoids it.
3. Create a pixel layer, write a synthetic gradient buffer with
   `createImageDataFromBuffer(..., { fullRange: true })` and `putPixels`. Assert
   the layer content matches the buffer in Photoshop's histogram.
4. Run the full pipeline on the same document, materialise one layer per ink,
   assert layer count, order, names and opacity.
5. Attempt a spot-channel write. Record the exact failure. This is expected to
   fail; the record is the evidence that the feature is genuinely unsupported,
   not merely unimplemented.
6. Confirm no original layer was modified: compare the original layer's pixels
   before and after.

Each step records: Photoshop version, OS, document depth, and the observed values.
A step with no record is not verified.

---

## 5. Feature detection, not version assumptions

`dist/` targets Photoshop 24.4+ (manifest API v2); `dist-legacy/` targets
22.0–24.3. The adapter extends the existing capability surface
(`src/adapters/photoshop/capabilities.ts`) and feature-detects each API before use.
A missing API produces a typed "unsupported on this host" issue, never a crash and
never a silent fallback that pretends the operation happened.

---

## 6. Summary counts

| Status | Count |
| --- | --- |
| Capabilities provable host-free today or with the new pure engines | 34 |
| Capabilities that need documented UXP | 12 |
| Capabilities verified in real Photoshop | **0** |
| Capabilities with no documented API (research only) | 2 (spot-channel write, export) |

The zero is the point. This release can be correct and still unverified on the
host. Saying so is part of the design.
