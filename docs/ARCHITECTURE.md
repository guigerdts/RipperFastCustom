# Architecture

RipperFastCustom is a Photoshop UXP plugin built as a layered, host-decoupled
application. The guiding rule is simple: **the UI never talks to Photoshop, and the engines
never talk to anything at all.**

---

## 1. Layers

```
┌─────────────────────────────────────────────────────────────┐
│  src/ui            Presentation                             │
│  Shell · screens · components · theme                       │
│  Reads AppContext only. No host module access.              │
├─────────────────────────────────────────────────────────────┤
│  src/app           Composition root                         │
│  createAppContext() wires every service once                │
├──────────────┬──────────────────────┬───────────────────────┤
│ src/adapters │ src/services         │ src/i18n              │
│ Host access  │ Storage · diagnostics│ Typed dictionaries     │
├──────────────┴──────────────────────┴───────────────────────┤
│  src/engines       Pure computation (no code yet)           │
│  graphics · color · halftone · morphology · export          │
├─────────────────────────────────────────────────────────────┤
│  src/modules       Feature module contracts + registry      │
│  screen-printing · dtf-studio · halftone-studio ·           │
│  calibration · preflight · production                       │
└─────────────────────────────────────────────────────────────┘
```

### Dependency direction

```
ui  →  app  →  adapters / services / i18n / validation
adapters  →  (host modules: photoshop, uxpe)
engines   →  nothing
modules   →  engines + i18n (types only)
```

Nothing points back upward. There are no import cycles.

---

## 2. The adapter layer

All host access flows through `src/adapters`. This is enforced by a test, not by convention:

- `tests/compatibility/architecture-boundary.test.ts` scans every file under `src/` and
  fails if `require('photoshop')`, `require('uxp')`, or an `import … from 'photoshop' | 'uxp'`
  appears outside `src/adapters/` and `src/types/host.d.ts`.

### Public contracts

| Interface               | File                         | Responsibility                                                     |
| ----------------------- | ---------------------------- | ------------------------------------------------------------------ |
| `PhotoshopHostAdapter`  | `src/adapters/types.ts`      | Facade: `available`, `capabilities`, `documents`, `layers`         |
| `PhotoshopCapabilities` | `src/adapters/capability.ts` | Reports each capability as `available` / `unavailable` / `unknown` |
| `DocumentService`       | `src/adapters/types.ts`      | Read-only active document facts                                    |
| `LayerService`          | `src/adapters/types.ts`      | Read-only layer count                                              |
| `UXPEnvironmentService` | `src/adapters/types.ts`      | Host name/version and UXP runtime version                          |

### The injectable loader

`src/adapters/runtime/moduleLoader.ts` exposes `ModuleLoader = (id: string) => unknown`.

- Production: `createGlobalModuleLoader()` resolves the `require` global injected by UXP.
- Tests: `createFakeLoader({ photoshop, uxp })` supplies fixtures.

This is the single seam that lets the whole application be tested without Photoshop.

### Capability detection is feature-based, not version-based

`detectCapabilities(hostModule, activeDocument)` inspects members:

- missing module → everything `unavailable`, reason `module_not_loaded`
- member absent → `unavailable`, reason `member_missing`
- document member cannot be checked (no open document) → `unknown`, reason `no_active_document`

Nothing is ever called before it is confirmed to exist. `unknown` is deliberately distinct
from `unavailable`: we do not claim a capability is missing when we simply could not check.

Document-level capabilities are re-evaluated on every read of `adapter.capabilities`, so
opening a document after boot updates the report without restarting the panel.

---

## 3. Application context

`createAppContext(options?)` in `src/app/bootstrap.ts` is the composition root. It:

1. resolves the module loader, storage and diagnostics (all injectable),
2. validates stored configuration (`validateAppConfig`),
3. creates the i18n service,
4. reads the UXP environment once,
5. constructs the Photoshop host adapter,
6. records structured diagnostics for each step.

Screens receive the resulting `AppContext` (`src/app/context.ts`). They never construct
services themselves.

`mountApp(root, context)` renders the shell and returns a handle with
`setScreen`, `getScreen` and `destroy`.

---

## 4. UI structure

```
src/ui/
  dom.ts                  el() / clear() helpers
  components/index.ts     Card · Badge · StatusRow · EmptyState
  theme/theme.css         Design tokens + layout (inlined into index.html at build)
  shell/navigation.ts     The eight ordered sections
  shell/Shell.ts          Header, navigation, active screen, locale subscription
  screens/dashboard/      Environment and document readout
  screens/halftone-studio/ Three-level profile studio (list, panels, diagnostics, preview)
  screens/pending/        Honest placeholder for unimplemented modules
  screens/settings/       Language switch + about
```

### Design language

- Graphite dark surfaces (`--rfc-bg: #14161a`), electric blue accent (`--rfc-accent: #2f80ff`).
- Uppercase micro-labels for card titles (industrial hierarchy), 12 px base type,
  monospace for machine values.
- Consistent 4/8/12/16/24 px spacing scale and a single 6 px radius.
- Below 560 px the navigation collapses from a left rail to a horizontal bar, so the panel
  stays usable when docked narrow.

### Rendering model

The shell re-renders on two events only: a screen change and a locale change. Locale
changes are driven by `i18n.subscribe`, which is why switching language never restarts the
plugin.

---

## 5. Internationalization

- `src/i18n/es.ts` is the canonical dictionary; its `keyof typeof es` defines
  `TranslationKey`.
- `src/i18n/en.ts` is typed `Record<TranslationKey, string>`, so a missing English key is a
  **compile error**.
- `translate(locale, key, params?)` interpolates `{name}` placeholders and falls back to
  Spanish if a key is ever missing at runtime.
- Components never contain user-visible copy; they call `i18n.t(...)` or receive strings.

---

## 6. Engines and modules

`src/engines/` holds the pure image-processing kernels. `halftone/` is implemented as a pure
engine — input gate, separation, tonal chain, geometry, per-cell screening and a sealed snapshot —
and produces one raster per ink channel; it is not wired to document pixels yet. `color/` is
implemented at engine level (device RGB/CMYK conversion, ink coverage, declared ink limits and TAC, and
straight-edge trapping math — no ICC, no pixel work; see `src/engines/color/README.md` and
`docs/adr/0014`); `morphology/` is implemented at engine level (discrete cell erosion, dilation,
morphological-gradient outline and stroke expansion over coverage planes — no continuous
geometry, no unit conversion; see `src/engines/morphology/README.md` and `docs/adr/0015`);
`graphics/` and `export/` still contain only a README stating their responsibility and boundary
rules (see `src/engines/README.md`): pure, deterministic, no Photoshop, no DOM, no I/O. Code is
added only when the corresponding module is scheduled. An engine never imports another engine's
implementation upward: `halftone` may depend on `color` semantics, while `color` and `morphology`
depend on neither.

`src/modules/` declares the six feature modules as typed contracts, aggregated by
`registry.ts`. `halftone-studio` reports `status: 'available'` and mounts the profile screen;
the rest report `status: 'pending'`, and the shell renders the pending dot and pending screen
body for them. Nothing is faked: a pending module has no code paths at all.

---

## 7. Build pipeline

```
src/main.ts ──vite (lib, iife, es2019)──► dist/index.js
manifest.json ──────────────────────────► dist/manifest.json
index.html + src/ui/theme/theme.css ────► dist/index.html  (CSS inlined)
assets/ (non-README) ───────────────────► dist/assets/
```

A single IIFE bundle is used because UXP loads plugins with a plain
`<script src="index.js"></script>` tag; no module loader is required at runtime.
Inlining the stylesheet removes any dependency on `<link>` resolution inside the UXP
runtime.

`dist/` is the folder you add to UXP Developer Tool.

---

## 8. Photoshop-native first

The architectural rule is recorded in `docs/adr/0016-photoshop-native-first-architecture.md`:
**Photoshop owns the document, the engine owns the screen.** For each responsibility, a documented
Photoshop operation owns it when one exists and is verified; the pure engine exists only where
Photoshop has no equivalent or where reproducibility requires one.

### Responsibility split

| Responsibility                                     | Owner                  | Evidence                                                                                                   | State                             |
| -------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Read the composite raster                          | Photoshop Imaging      | `getPixels` (composite when `layerID` is omitted), documented; declared in `host.d.ts`                     | documented · never called         |
| Write a raster into a pixel layer                  | Photoshop Imaging      | `putPixels` (requires `layerID`, a pixel layer), documented                                                | documented · never called         |
| Create the output document                         | Photoshop DOM          | `app.createDocument`, documented; detected                                                                 | documented · never called         |
| Convert the document to CMYK                       | Photoshop DOM          | `Document.changeMode(ChangeMode.CMYK)`, documented                                                         | documented · not verified         |
| Hold a spot or alpha channel                       | Photoshop DOM          | `Channels.add()`, `Channel.kind = SPOTCOLOR`, `Channel.merge()`                                            | documented surface · not verified |
| Write coverage into a channel                      | — (no documented path) | `putPixels` needs a layer; `Channel.merge()` merges, it does not write coverage; no `batchPlay` descriptor | **pending validation**            |
| Candidate channel route                            | Photoshop DOM          | `Document.calculations({result: NEWCHANNEL})`, then `Channel.kind = SPOTCOLOR`                             | documented · **unmeasured**       |
| Grayscale intermediate store                       | Photoshop Imaging      | `putLayerMask` (single-component grayscale, `kind: "user"`)                                                | documented · never called         |
| Native whole-document halftone screen              | Photoshop DOM          | `changeMode(BITMAP, BitmapConversionOptions)`                                                              | documented · not verified         |
| Per-channel AM screening (frequency, angle, shape) | `src/engines/halftone` | engine README; ADR-0002/0003/0009                                                                          | implemented · host-free           |
| TRC and reproduction limits per channel            | `src/engines/halftone` | ADR-0004/0010                                                                                              | implemented · host-free           |
| Canonical, hash-pinned result snapshot             | `src/engines/halftone` | ADR-0008; `snapshot.ts` / `canonical.ts`                                                                   | implemented · host-free           |
| Device RGB↔CMYK algebra and ink limits             | `src/engines/color`    | ADR-0014                                                                                                   | implemented · no ICC, no pixels   |
| Materialisation port (raster → native object)      | `src/adapters`         | ADR-0017; not written                                                                                      | **not implemented**               |
| Document, layer and mode read-out                  | `src/adapters`         | `src/adapters/photoshop/`                                                                                  | implemented · verified on 26.4.1  |
| Modal mutation scope                               | Photoshop core         | `executeAsModal`, requires `apiVersion: 2`                                                                 | detected · never called           |
| Actions the DOM does not expose                    | Photoshop `action`     | `batchPlay`, documented                                                                                    | documented · absent from the code |
| Preview compositing and export encoding            | Photoshop              | `encodeImageData`, `createImageDataFromBuffer`                                                             | documented · absent from the code |

### 8.1 Data flow

The direction of dependency is fixed and matches §1. A later stage never reaches back:

```
Photoshop document
  └─ src/adapters/photoshop        read composite, detect capabilities, execute as modal
       └─ src/modules/<feature>    product rules: profile, validation, orchestration
            └─ src/engines/…      pure kernels: halftone, color, morphology, graphics
       └─ src/adapters/photoshop  materialisation port: raster → native object
            └─ Photoshop document
```

The materialisation port is an adapter concern, not an engine one. The engine returns planes and a
snapshot; it never learns what a layer or a channel is.

### 8.2 Production flow (target, not implemented)

| #   | Step                       | Owner     | API                                                                      | Output                      | Blocker                       |
| --- | -------------------------- | --------- | ------------------------------------------------------------------------ | --------------------------- | ----------------------------- |
| 1   | Open artwork               | operator  | —                                                                        | an active document          | —                             |
| 2   | Inspect the document       | adapters  | `Document.mode`, `.width`, `.height`, `.resolution`, `.colorProfileName` | validated document facts    | profile read unmeasured       |
| 3   | Read the composite         | adapters  | `imaging.getPixels` (composite, alpha resolved)                          | a normalised input plane    | alpha convention pending (T5) |
| 4   | Validate the input gate    | modules   | `halftone` input gate                                                    | accepted or typed rejection | —                             |
| 5   | Separate into ink channels | engine    | `separation`                                                             | one plane per tone channel  | —                             |
| 6   | Screen each channel        | engine    | tonal chain + geometry + screening                                       | one raster per channel      | —                             |
| 7   | Seal the snapshot          | engine    | `snapshot` / `canonical`                                                 | hash-pinned result record   | —                             |
| 8   | Materialise each raster    | adapters  | `createPixelLayer` + `putPixels`                                         | one pixel layer per ink     | no channel write (T11)        |
| 9   | Inspect separations        | operator  | Photoshop UI                                                             | visual acceptance           | depends on step 8             |
| 10  | Export for production      | Photoshop | `Document.saveAs` / native export                                        | production file             | round-trip unmeasured (T15)   |

**Acceptance criteria** for declaring the flow working — all must be observed on a host:

1. Each ink produces an independent result; no two inks share a buffer or a layer.
2. Coverage values are preserved: read-back hashes equal the engine raster hashes at source depth.
3. Canvas dimensions match `computeCanvas`, including the rounding rule and the supplied DPI.
4. Screening parameters in the snapshot match the profile that produced them.
5. The original document is unmodified; temporary objects are removed.
6. The output saves, reopens, and preserves channels, names, colours and pixel values.
7. Re-running the same request reproduces the same snapshot hash and the same rasters.

A criterion with no host evidence is **open**, not "probably fine".

### 8.3 Materialisation port

ADR-0017 fixes the policy. Four representations exist and are not interchangeable: an engine
raster, a pixel layer, an alpha channel and a spot channel. In order of documented confidence:

| Route                     | Documented chain                                                                          | Use                             | Evidence               |
| ------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------- | ---------------------- |
| Pixel layer               | `createLayer` (22.5) or `createPixelLayer` → `putPixels` (`layerID`)                      | v1 materialisation target       | Adobe · unmeasured     |
| Layer mask (intermediate) | `createPixelLayer` → `putLayerMask` (grayscale, `kind: "user"`)                           | temporary store only            | Adobe · unmeasured     |
| Channel via calculations  | temporary pixel layer → `calculations({result: NEWCHANNEL})` → `Channel.kind = SPOTCOLOR` | candidate, needs measurement    | Adobe · **unmeasured** |
| Channel via `batchPlay`   | authored descriptor, none in the repository                                               | legacy fallback only            | **no evidence**        |
| Selection round trip      | `Selection.load` uses layer **transparency**, not luminance                               | rejected as a coverage transfer | documented · rejected  |

A spot channel's `color`, `name`, `opacity` and `kind` are writable, but no documented DOM call
writes pixels into a channel. That is the open implementation blocker, not a documentation gap.

### 8.4 Why native Bitmap mode is not the screening authority

`Document.changeMode(ChangeMode.BITMAP, BitmapConversionOptions)` documents one `method`,
`frequency`, `angle`, `shape` and `resolution` for the whole document. A production profile
assigns those parameters **per ink channel**, applies a per-channel TRC and reproduction limits,
and emits one raster per channel plus a snapshot. The native call has neither per-channel
parameters nor a snapshot, so it is a comparison target and a fallback, never the source of truth.
The engine's `round`, `elliptical` and `square` shapes map to `ROUND`, `ELLIPSE` and `SQUARE`;
`CROSS`, `DIAMOND` and `LINE` are native-only and outside the engine's v1 model.

Adobe also documents that a colour image must be changed to `GRAYSCALE` before it can be changed to
`BITMAP`. The native screen is therefore a destructive, two-step, whole-document operation. It
cannot be applied per ink channel without destroying the colour document that the separation needs.

### Boundary rules

- The engine still imports no host module; every native call stays inside `src/adapters/`, pinned
  by `tests/compatibility/architecture-boundary.test.ts`.
- Native members are feature-detected, never inferred from a host version. A missing member is
  reported unavailable with its reason.
- No descriptor is invented. `batchPlay` is a documented capability, not implemented code; a
  channel-write descriptor must be written and measured before that path is claimed.
- The legacy range (22.0–24.3) is out of scope for every native claim in this section.
