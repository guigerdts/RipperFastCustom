# Roadmap

Order is deliberate: verify the foundation on real hardware first, then build the pure
kernels, then the features that consume them.

---

## Now — v0.1.0 foundation (done in this repository)

- [x] Environment audit (E0)
- [x] Project structure under `src/`
- [x] Validated UXP manifest v4, staged API 1 (PS 22.0–24.3) / API 2 (PS 24.4+)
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

Remaining host work for this area is recorded under _v0.2.0 host verification_ below.

Validated on Photoshop 26.4.1: the profile round trip (import with a free id, import with a taken
id, save, the stored profile surviving, persistence across a panel close-and-reopen, and export
through the file picker) — the exact claims are in `docs/COMPATIBILITY.md` §3.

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

## Now — v0.2.0 host verification on Photoshop 26.4.1 (manual checks done)

Photoshop **26.4.1** (Windows, UXP **8.1.1**, modern build, API **2**) has run a build containing
`a9566f5`. The claims and their evidence are in `docs/COMPATIBILITY.md` §3; only what was observed
is ticked here.

- [x] Load `dist/` in Photoshop via UXP Developer Tool — modern build on 26.4.1
- [x] Verify Dashboard shows a real document — 1249 × 700 px at 72 ppi
- [x] Verify language switch inside Photoshop — ES ↔ EN from Settings, no restart
- [x] Record the verified Photoshop + UXP versions in `docs/COMPATIBILITY.md` §4 — 26.4.1 / UXP 8.1.1 / API 2
- [x] Create a profile in Halftone Studio, close the panel, reopen it, confirm it persisted
- [x] Export a profile through the UXP file picker
- [ ] Un-skip `tests/integration/photoshop-host.integration.test.ts` and run it — **still skipped**;
      the checks above were done by hand, not by that file
- [ ] Import a profile through the UXP file picker — import was verified by pasted JSON

### Deferred — Photoshop 22.0–24.3 (legacy build)

Explicitly deferred. The legacy manifest (`apiVersion: 1`, 22.0–24.3) still ships and stays
covered by `tests/compatibility/manifest.test.ts`, but no host in that range has run it. This
deferral **does not block** the engines or the feature modules below; revisit it before any
release that claims that range.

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
`halftone` is implemented as a pure engine — input gate, separation, tonal chain, geometry,
per-cell screening and a sealed snapshot — and is not wired to document pixels; `graphics` and
`export` are still boundary READMEs with no kernels.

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

## Then — Photoshop-native first (proposed, not started)

The decision is recorded in `docs/adr/0016-photoshop-native-first-architecture.md`, the
materialisation policy in `docs/adr/0017-separation-materialisation-and-alpha-policy.md`, and the
responsibility split in `docs/ARCHITECTURE.md` §8. **No native path below is implemented or
measured on a host yet.** The capability matrix is in `docs/COMPATIBILITY.md` §7–§8, and the
measurement protocol in `docs/compatibility-uxp.md` §8.

- [ ] Resolve coverage-to-channel writing. No documented DOM call writes pixels into a channel;
      the candidate is `calculations({result: NEWCHANNEL})` + `Channel.kind = SPOTCOLOR` (24.5)
- [ ] Resolve alpha and `sourceBounds`: decide the matte convention, reconcile trimmed bounds, and
      define the typed rejection for an uninterpretable layout
- [ ] Validate composite pixel reading: RGB/Gray, 8/16-bit, with and without `applyAlpha`
- [ ] Validate pixel-layer creation and coverage writing: `createPixelLayer` + `putPixels`
- [ ] Validate the channel transfer route end to end, including tonal fidelity and `Channel.kind`
- [ ] Validate spot-channel creation: `Channels.add()` + `kind = SPOTCOLOR` + `color` / `name` /
      `opacity`, and survival across save and reopen
- [ ] Compare the engine raster with native `HALFTONESCREEN` for the same frequency, angle and
      shape. Engine `round` / `elliptical` / `square` map to `ROUND` / `ELLIPSE` / `SQUARE`;
      `CROSS` / `DIAMOND` / `LINE` are native-only
- [ ] Validate legacy compatibility 22.0–24.3 — as a separate flow, or as explicitly unavailable
- [ ] Validate the complete end-to-end flow against the acceptance criteria in
      `docs/ARCHITECTURE.md` §8.2 and `docs/halftone-studio.md` §11
- [ ] Authorise implementation only after the items above carry host evidence

Rule: a native capability is claimed only after a host measurement. A Photoshop menu item is not
a UXP capability, and a documented member is not a verified one. No task above is marked done
without an evidence record.

---

## Later

- [ ] Presets persisted with a real permission-scoped storage backend (production profiles already are)
- [ ] Wire the halftone engine to the Halftone Studio preview over document pixels
- [ ] Real Photoshop versions added to the compatibility matrix as they are tested
- [ ] CI running `npm run check` + `npm run build` on Linux (no Adobe software needed)
- [ ] Installer packaging (`.ccx`) once the panel is verified on Windows
