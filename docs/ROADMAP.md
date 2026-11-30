# Roadmap

Order is deliberate: verify the foundation on real hardware first, then build the pure
kernels, then the features that consume them.

---

## Now — v0.1.0 foundation (done in this repository)

- [x] Environment audit (E0)
- [x] Project structure under `src/`
- [x] Validated UXP manifest v4, Photoshop ≥ 22.0.0, API v1
- [x] Loadable floating panel shell (pending-module screens, no simulated features)
- [x] ES/EN i18n with typed keys and instant switching
- [x] Adapter layer + capability detection + diagnostics
- [x] Strict TypeScript, ESLint, Prettier, Vitest
- [x] Installable build in `dist/`
- [x] Documentation set

---

## Now — Halftone Studio and production profiles (done in this repository)

- [x] Production-profile contract, validation, schema versioning and serialisation
- [x] Profile repository over a replaceable file port
- [x] Three-level Halftone Studio over one document (Basic read-only / Advanced / Production)
- [x] Diagnostics rendered from the existing issue registry, with field focus
- [x] Import/export through the canonical serialisation, with feature-detected UXP pickers
- [x] `requiredPermissions.localFileSystem: "request"` in both manifests and `getDataFolder()`
      persistence (D6 superseded — see `docs/adr/0013`)
- [x] Explicit unavailable preview; the engine is not wired to the screen yet

Remaining host work for this area is recorded under _Next_ below: the close-and-reopen check of
real persistence, and the file pickers, can only be run inside Photoshop.

Validated on Photoshop 26.4.1: the profile round trip (import with a free id, import with a taken
id, save, and the stored profile surviving) — the exact claims are in `docs/COMPATIBILITY.md` §3.

---

## Now — color engine (done in this repository)

- [x] Device-space RGB <-> CMYK conversion with explicit `device-approximation` provenance;
      no ICC profile, no colorimetric claim (`docs/adr/0014`)
- [x] Spot inks preserved with identity and tint; cross-space spot conversion refused
- [x] Per-channel ink coverage, process/spot subtotals and uncapped total coverage
- [x] Caller-declared per-channel and total ink limits with stable diagnostics (TAC)
- [x] Straight-edge trapping math (expand/choke along the outward normal); no rasterization

Not in v1, by decision: ICC conversion, spot ink characterization, polygon/join trapping and
any pixel operation. The halftone engine's `icc` separation mode keeps using a caller-supplied
converter; the color engine does not provide one.

---

## Now — morphology engine (done in this repository)

- [x] Erosion and dilation as discrete `min`/`max` lattice filters over coverage planes
- [x] Morphological-gradient outline (binary boundary band or coverage range)
- [x] Stroke expansion by a discrete disk of integer radius in cells
- [x] Square, cross and disk kernels plus a canonical custom structuring element
- [x] Explicit canvas boundary policy (`empty` / `full`) and stable diagnostics
      (`docs/adr/0015`)

Not in v1, by decision: open/close/thinning as named operations, skeletonisation, continuous
polygon offsetting, sub-cell geometry and any unit conversion. All distances are cells; a
caller converts millimetres or DPI itself.

---

## Next — v0.2.0 host verification (blocking)

Nothing below should be considered real until this step is executed on Windows.

Photoshop **26.4.1** (UXP 8.1.1) has run a build containing `a9566f5`, which proves the panel
loads, renders, and reads and writes profiles through the UXP adapter. The checks below stay open
because each one names a range or an action that has not been performed yet.

- [ ] Load `dist/` in Photoshop 22.0+ via UXP Developer Tool — 26.4.1 loads; 22.x–25.x untested
- [ ] Un-skip `tests/integration/photoshop-host.integration.test.ts` and run it
- [ ] Verify Dashboard shows real document width/height/resolution
- [ ] Verify language switch inside Photoshop
- [x] Record the verified Photoshop + UXP versions in `docs/COMPATIBILITY.md` §4 — 26.4.1 / UXP 8.1.1
- [ ] Create a profile in Halftone Studio, close the panel, reopen it, confirm it persisted
- [ ] Confirm the profile import/export pickers on 22.0–24.3 and 24.4+

---

## Then — engines (pure, host-free)

Each engine lands with its own tests; none may import Photoshop.

| Engine       | Responsibility                                        | Depends on   |
| ------------ | ----------------------------------------------------- | ------------ |
| `color`      | RGB/CMYK/spot conversion, ink coverage, trapping math | —            |
| `halftone`   | AM/FM screening, angle/frequency/lpi, spot functions  | `color`      |
| `morphology` | Erosion/dilate/outline, separation of strokes         | —            |
| `graphics`   | Raster primitives, masks, anti-aliasing               | `morphology` |
| `export`     | Format writers, DPI metadata, naming conventions      | —            |

`color` and `morphology` are implemented at engine level (see the _Now_ sections above);
`halftone` is implemented at contract level with no raster kernel; `graphics` and `export` are
still boundary READMEs with no kernels.

---

## Then — feature modules (in dependency order)

| Module                 | State                                  | Needs                                            |
| ---------------------- | -------------------------------------- | ------------------------------------------------ |
| **Halftone Studio**    | available (profiles; engine not wired) | `halftone`, `color`, `morphology` for pixel work |
| **Preflight**          | pending                                | `color` + document read-only inspection          |
| **Calibration Lab**    | pending                                | `halftone` + test-print patterns                 |
| **Serigrafía**         | pending                                | `halftone`, `color`, `morphology`, `graphics`    |
| **DTF Studio**         | pending                                | `color`, `export`, white-ink handling            |
| **Production Manager** | pending                                | `export`, batch naming, job metadata             |

Rules for every module:

1. The UI reads only `AppContext`; host writes go through `DocumentService`/`LayerService`.
2. Anything requiring a host capability checks `capabilities.getState(...)` first and shows
   an unavailable state instead of failing.
3. The module ships with its unit tests before its UI.
4. Unimplemented sections keep rendering the explicit **pending** screen until then.

---

## Later

- [ ] Presets persisted with a real permission-scoped storage backend (production profiles already are)
- [ ] Wire the halftone engine to the Halftone Studio preview over document pixels
- [ ] Real Photoshop versions added to the compatibility matrix as they are tested
- [ ] CI running `npm run check` + `npm run build` on Linux (no Adobe software needed)
- [ ] Installer packaging (`.ccx`) once the panel is verified on Windows
