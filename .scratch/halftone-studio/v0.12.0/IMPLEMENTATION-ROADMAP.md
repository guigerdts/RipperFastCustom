# v0.12.0 — Implementation Roadmap

Ordered increments from the current tree to a reachable prepress pipeline. Every
increment is sized to fit the repository's 400-authored-line commit budget
(`AGENTS.md`), leaves the tree green, and ships behaviour + tests + docs together.

Status: **proposal**. No increment is authorized yet. Zero commits without explicit
approval (D2).

---

## 1. Ordering principle

Dependencies run one way:

```
foundation → pure engines → pipeline → adapters → UI reachability
```

Nothing in a later block may be started to compensate for a missing earlier block.
Specifically:

- No adapter work before the canonical surface exists, or every adapter invents its
  own buffer shape.
- No UI control before the pipeline stage it triggers exists, or the control is a
  lie (invariant 3, `PRODUCT-VISION.md` §4).
- No screening change at all. Area 06 is kept, not touched.

---

## 2. Increments

Each increment lists: goal, files, exit criteria, commit slices. Slices are
suggestions bounded by the 400-line budget, not fixed plans.

### I0 — Resolve the red boundary test (unblocks everything)

**Goal.** Make `npm run check` green without touching protected WIP.

**Cause.** `tests/compatibility/architecture-boundary.test.ts:122-133` applies
`FORBIDDEN_ENGINE_PATTERNS` (defined at `:18-29`) to **raw source text**.
`src/engines/graphics/contracts/surface.ts:11` contains the prose
`no channel metadata and no document.` The pattern
`/\b(?:window|document|…)\s*\./` matches `document.` inside that comment. There is
no executable host reference anywhere in `engines/`.

**Fix.** See §6. It is a test-only change plus its own tests.

**Exit.** `npm run check` exits 0; the new boundary tests pass; every other test
still passes; no `src/` file changes.

**Commits.** 1 slice (~60 authored lines).

---

### I1 — Canonical raster + shared primitives

**Goal.** One surface descriptor (D8), shared diagnostic primitives (D9), shared
numeric helpers.

**Files.**

- `src/engines/_shared/raster/{surface.ts,validate.ts,convert.ts,index.ts}`
- `src/engines/_shared/diagnostics/{issue.ts,outcome.ts,index.ts}`
- `src/engines/_shared/numeric/{quantise.ts,guards.ts,index.ts}`

**Rules.**

- Construction validates dimensions, area, channels, format↔data type, exact
  length, and declared layout. Rejection is a typed issue, never a repair.
- Limits reuse `MAX_SURFACE_DIMENSION = 16384` and `MAX_SURFACE_PIXELS = 33_554_432`
  from `graphics/contracts/surface.ts:22,29` — declared on the new side, not
  imported from the frozen file.
- `_shared` imports nothing from any engine.
- Existing types (`MaskSource`, `CoveragePlane`) are **not** edited in this
  increment; they become structural aliases only when their owners authorize it.

**Exit.** Descriptor unit tests cover every rejection path; a property test asserts
length `= width × height × channels`; quantisation matches
`floor(x*65535+0.5)`; no engine imports `_shared` yet except in isolated tests.

**Commits.** 3 slices (surface, diagnostics, numeric).

---

### I2 — Colour spaces and difference

**Goal.** Lab, HSB, LCh, ΔE, and correct conversion between them and sRGB.

**Files.** `src/engines/color/spaces/{lab.ts,hsb.ts,lch.ts,convert.ts}`,
`src/engines/color/difference.ts`, `src/engines/color/mono.ts`,
`src/engines/color/balance.ts`.

**Rules.**

- D65 white point documented in code and in the engine README.
- Round-trip tests: RGB↔XYZ `f64` ≤ `2e-6` (operator decision, worst case `1.703028e-6`); Lab/LCH `f64` ≤ `1e-6`; sRGB transfer and RGB↔HSB ≤ `1e-12`; mono/balance no-ops ≤ `1e-12`; `u8`/`u16` ≤ 1 code value.
- One clamp point, at the output boundary; clamp count reported.
- Luminance, lightness, HSB value and channel are four names for four quantities.

**Exit.** Round-trip green; ΔE76/ΔE2000 against a small published reference set;
no ICC.

**Commits.** 2–3 slices.

---

### I3 — `prep` engine (Area 01)

**Goal.** All twelve preparation operations, reusing `morphology` and colour
selection.

**Files.** `src/engines/prep/{levels.ts,curves.ts,selection.ts,alpha.ts,compose.ts,index.ts}`.

**Rules.**

- Background removal = selection + tolerance + mask + morphology. No segmentation.
- Alpha preserved byte-for-byte unless cleanup is explicitly enabled.
- Curves reject non-monotone control points; no spline overshoot.

**Exit.** Golden tonal tests; a composed background-removal test using a synthetic
image and `erodeMask`; dimension invariance.

**Commits.** 2–3 slices.

---

### I4 — `gradient` engine (Area 03)

**Goal.** Gradient definitions, interpolation, duotone, gradient map, 1-D LUT.

**Files.** `src/engines/gradient/{definition.ts,stop.ts,interpolate.ts,map.ts,lut.ts,normalise.ts,index.ts}`.

**Rules.**

- Interpolation space is required, no default.
- `normalise` sorts, dedupes, clamps, inserts endpoints, rejects non-finite, before
  any use. Imported stops are untrusted (v0.11.0 GRD finding).
- 1-D LUT only; 3-D out of scope.

**Exit.** Normalisation property tests; interpolation golden per space; LUT
resolution bound enforced.

**Commits.** 2 slices.

---

### I5 — `sharpen` engine (Area 04)

**Goal.** Halo-controlled USM with edge and noise protection.

**Files.** `src/engines/sharpen/{blur.ts,usm.ts,halo.ts,masks.ts,output.ts,index.ts}`.

**Rules.**

- `amount: 0` is a byte-identical no-op (tested with a hash equality assertion).
- Alpha copied verbatim.
- Halo clamping bounds output to local min/max ± declared allowance.

**Exit.** No-op hash test; halo-bound test on a synthetic edge; radius limit.

**Commits.** 2 slices.

---

### I6 — Separation extensions (Area 05)

**Goal.** White ink, underbase, knockout, channel descriptors, coverage on the
canonical surface.

**Files.** `src/engines/halftone/separation/{white.ts,underbase.ts,knockout.ts,channels.ts}`.

**Rules.**

- Alpha is not a channel.
- The five white-run artefacts (original, computed coverage, white coverage, mask,
  raster) are distinct typed values.
- Profile resolution is required; missing profile fails closed.

**Exit.** White-ink golden test; underbase derived from coverage, not alpha;
knockout subtraction test; existing separation tests unchanged.

**Commits.** 2 slices.

---

### I7 — Pipeline core and preset schema (Area 07)

**Goal.** Fixed-order orchestrator, preset parse/validate/serialise, dependency
injection, cancellation, progress.

**Files.** `src/engines/pipeline/{stage.ts,context.ts,orchestrator.ts,issues.ts,index.ts}`,
`src/engines/pipeline/preset/{schema.ts,parse.ts,serialize.ts,migrate.ts}`,
`src/engines/pipeline/materialisation.ts`.

**Rules.**

- Fixed stage order in code; preset stores an object, never an array (D11).
- Profile referenced by id, fail closed (D12).
- No UXP, filesystem or UI import; ports injected.
- Validation runs before any engine executes, in the ten steps of
  `PRESET-SCHEMA.md` §4.

**Exit.** Pipeline end-to-end over fakes under Ubuntu; invalid presets rejected with
typed issues; two runs produce identical bytes and hashes; cancellation owns
nothing.

**Commits.** 4 slices (stage/orchestrator, preset schema, preset parse/migrate,
materialisation plan).

---

### I8 — Preview render and workflow wiring

**Goal.** Deterministic preview from a supplied surface, and the store action that
runs the pipeline.

**Files.** `src/engines/pipeline/preview.ts`,
`src/modules/halftone-studio/state/` (pipeline run state),
`src/modules/halftone-studio/profiles/` (preset repository beside profile
repository).

**Rules.**

- Preview resolution declared per run and recorded in the snapshot.
- Persistence stays in `modules/`; evaluation stays in `pipeline/`.
- The UI reads real status; no control appears enabled without a backing stage.

**Exit.** A preset can be saved, loaded, validated and executed from the plugin
store; preview reflects real pixels supplied by a fake host port.

**Commits.** 3 slices.

---

### I9 — Photoshop adapters (Area 08)

**Goal.** Read, write, create layer, materialise — with the 16-bit rule enforced.

**Files.** `src/adapters/photoshop/{read.ts,write.ts,layers.ts,imaging.ts,bridge.ts}`.

**Rules.**

- `fullRange: true` on every 16-bit read and every 16-bit
  `createImageDataFromBuffer`.
- `chunky` derived from the descriptor; never inferred.
- `putPixels` into created pixel layers only; never a channel.
- Feature-detect every API; missing API ⇒ typed unsupported issue.
- Never overwrite the original layer.

**Exit.** Unit tests against a fake UXP module; **no claim of PS-V** until §4 of
`HOST-VALIDATION-MATRIX.md` is executed on Windows.

**Commits.** 3 slices.

---

### I10 — UI reachability

**Goal.** Replace the explicit preview-unavailable placeholder with a real,
status-truthful panel.

**Files.** `src/ui/screens/halftone-studio/parts.ts` (PreviewPanel),
`src/i18n/en.ts` (and any locale present).

**Rules.**

- Every visible control maps to a real stage or is disabled with the reason shown.
- Capability badges read HF / UXP-D / PS-V from one source of truth.
- No simulated result.

**Exit.** A user action runs the pipeline and renders a preview; unverified
capabilities are visibly marked.

**Commits.** 2 slices.

---

## 3. Dependency graph

```text
I0 ─► I1 ─┬─► I2 ─► I3 ─┐
          ├─► I4 ────────┤
          ├─► I5 ────────┤
          └─► I6 ────────┤
                          ▼
                         I7 ─► I8 ─► I10
                          │
                          └─► I9 ─► I10
```

I0 is mandatory first: nothing is "green" until the false positive is resolved.
I1 is mandatory before I2–I9 touch any buffer. I7 needs I1–I6 only for the stages a
preset actually enables; a minimal preset (separation + screening) can land earlier
to de-risk the orchestrator.

---

## 4. What each increment may and may not change

| Increment | May add | May modify | Must not touch |
| --- | --- | --- | --- |
| I0 | test helpers | the boundary test only | any `src/` file |
| I1 | `_shared/**` | nothing else | `graphics/**`, `halftone/**` |
| I2 | `color/spaces/**`, new colour files | `color/index.ts` barrel | `halftone/**` |
| I3 | `prep/**` | `halftone/tonal.ts` only if a shared helper is extracted | screening |
| I4 | `gradient/**` | nothing | `color/**` internals |
| I5 | `sharpen/**` | nothing | screening |
| I6 | `halftone/separation/**` | `halftone/index.ts` barrel | `screening.ts`, `result.ts` |
| I7 | `pipeline/**` | engine barrels for injection | adapters, UI |
| I8 | pipeline preview, module state | `profiles/` additively | existing profile schema v1 |
| I9 | `adapters/photoshop/**` | `capabilities.ts` additively | engines, modules |
| I10 | UI parts, i18n | placeholder replaced | engines, adapters logic |

The protected WIP (`src/engines/graphics/contracts/`), the five WIP files, the nine
modified documents, both ADRs and `stash@{0}` are touched by **no** increment in
this list.

---

## 5. Acceptance gates

A release candidate is acceptable only when all hold:

1. `npm run check` exits 0.
2. `npm run build` is clean.
3. Pipeline determinism test: two runs, identical bytes and hashes.
4. No engine imports host, DOM, I/O, clock or randomness (boundary test).
5. No stage is reachable only from tests: at least one UI action triggers the full
   pipeline.
6. Every host capability carries its true HF / UXP-D / PS-V status.
7. `fullRange: true` asserted on every 16-bit adapter path by a unit test against a
   fake host.
8. No protected file modified; `git diff` on WIP is empty.
9. No commit exists without explicit approval.

---

## 6. I0 proposal — the boundary test fix (NOT APPLIED)

This section is a proposal. It has **not** been written to disk, **not** run, and
does not modify `tests/` in this turn.

### 6.1 The defect, precisely

`tests/compatibility/architecture-boundary.test.ts:122-133`:

```ts
for (const file of engineFiles) {
  const source = readFileSync(path.join(SRC_DIR, file), 'utf8');
  for (const [label, pattern] of FORBIDDEN_ENGINE_PATTERNS) {
    if (pattern.test(source)) offenders.push(`${file}: ${label}`);
  }
}
```

`source` is raw text, comments included. Line 11 of
`src/engines/graphics/contracts/surface.ts` is a comment containing
`no document.` — a description of what the surface is **not**. The regex sees a
globally-called `document.` and reports a violation that does not exist in any
executable code.

### 6.2 Why the fix belongs in the test, not in `surface.ts`

Deleting a word from a contract comment to satisfy a scanner inverts the
relationship: the code would be edited to please a broken detector. Worse, that
file is protected WIP with an unowned uncommitted diff. The detector is the defect.

### 6.3 Proposed change

Add a masking helper and use masked text for the two raw-pattern tests
(host import detection and forbidden-pattern detection). Masking replaces comment
content **and string/template literal content** with spaces while preserving every
newline and the total length, so line numbers in offenders stay correct.

```ts
/**
 * Replaces comments and string/template literal contents with spaces,
 * preserving newlines and length so reported offsets stay valid.
 *
 * A host global can only be *used* in code; an occurrence inside a comment or
 * a literal is not an executable reference and must not trip the boundary.
 */
function maskNonCode(source: string): string {
  const out = source.split('');
  let i = 0;
  let state: 'code' | 'line' | 'block' | 'single' | 'double' | 'template' = 'code';

  const blank = (from: number, to: number): void => {
    for (let k = from; k < to; k += 1) {
      if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' ';
    }
  };

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (state === 'code') {
      if (ch === '/' && next === '/') { state = 'line'; blank(i, i + 2); i += 2; continue; }
      if (ch === '/' && next === '*') { state = 'block'; blank(i, i + 2); i += 2; continue; }
      if (ch === "'") { state = 'single'; blank(i, i + 1); i += 1; continue; }
      if (ch === '"') { state = 'double'; blank(i, i + 1); i += 1; continue; }
      if (ch === '`') { state = 'template'; blank(i, i + 1); i += 1; continue; }
      i += 1;
      continue;
    }

    if (state === 'line') {
      if (ch === '\n') { state = 'code'; i += 1; continue; }
      blank(i, i + 1); i += 1; continue;
    }

    if (state === 'block') {
      if (ch === '*' && next === '/') { blank(i, i + 2); state = 'code'; i += 2; continue; }
      blank(i, i + 1); i += 1; continue;
    }

    // string / template states
    if (ch === '\\') { blank(i, i + 2); i += 2; continue; }
    const closes =
      (state === 'single' && ch === "'") ||
      (state === 'double' && ch === '"') ||
      (state === 'template' && ch === '`');
    if (closes) { blank(i, i + 1); state = 'code'; i += 1; continue; }
    blank(i, i + 1); i += 1;
  }

  return out.join('');
}
```

Then:

```ts
// line 97 test
const source = maskNonCode(readFileSync(path.join(SRC_DIR, file), 'utf8'));
return HOST_IMPORT.test(source);

// line 122 test
const source = maskNonCode(readFileSync(path.join(SRC_DIR, file), 'utf8'));
```

### 6.4 Important limitation this proposal states honestly

`maskNonCode` does **not** attempt to parse regex literals or nested template
substitutions. A `/` that begins a regex literal could be misread as a comment
opener, and masking that would hide real code after it — a **missed** offender,
which is worse than a false positive.

Therefore the safe recommendation is narrower than the helper above: **mask
comments only**, not literals, and do not attempt to be clever about regexes. This
fixes the actual defect (`surface.ts:11` is a comment) with no risk of masking
executable code. A literal containing `document.` would still flag; if that ever
happens it is handled then, with evidence, not speculatively. The helper above is
shown for completeness but the accepted variant is `stripComments`, which blanks
only `//` and `/* … */` regions and leaves every string untouched.

Correspondingly, `HOST_IMPORT` (line 97) matches an import statement; a comment
could contain `from 'photoshop'`, so comment masking there is also correct.

### 6.5 Tests for the fix (to be added with it)

| Test | Fixture | Expected |
| --- | --- | --- |
| comment mentioning `document.` | inline string | not an offender |
| comment mentioning `import ... from 'photoshop'` | inline string | not an offender |
| real `document.getElementById(...)` in code | inline string | offender |
| real `navigator.clipboard` in code | inline string | offender |
| block comment spanning lines with `window.` | inline string | not an offender |
| line numbers preserved | offender after a comment | same line number as raw |
| whole engine tree still clean | real files | `[]`, so `npm run check` is green |

These tests target a small extracted helper (`isForbidden(source): string[]`) so
they do not depend on the filesystem. Extracting the row loop into a pure function
is itself part of the proposal; it makes the detector testable without fixtures on
disk.

### 6.6 What is explicitly not proposed

- Not editing `surface.ts`.
- Not weakening the rule to "ignore `document`".
- Not excluding `graphics/` from the scan.
- Not changing `HOST_IMPORT`, `IMPORT_PATTERN` or the cycle detector's semantics.
- Not running the change in this turn.

---

## 7. Risk register

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| 16-bit `fullRange` forgotten on one path | medium | silent precision halving | single adapter helper; unit test asserts the flag |
| Preset schema over-fits before a stage exists | medium | rework | version per stage; migrate table |
| `prep` and `halftone/tonal` responsibilities blur | medium | TRC mistaken for a look | separate engines, separate docs |
| `graphics` WIP conflicts with `_shared/raster` | high | duplicate surface types | alias on the new side; never edit WIP |
| Pipeline becomes a second engine layer | low | duplication | stages call engines, never reimplement |
| UI ships a control with no stage | medium | violates invariant 3 | badge from one status source |
| Determinism claim drifts to cross-arch | low | unverifiable promise | D5 wording in every acceptance criterion |
| Profile schema v1 cannot store TRC/limits | high | white ink not persistable | schema v2 increment; v1 untouched |
| Spot channel presented as working | low | false capability | TC1 in UI copy and matrix |
| Commit budget exceeded by a slice | medium | review burden | slice per increment as listed |

---

## 8. What "done" means for v0.12.0

Not "eight areas implemented". The release is done when a screen-printing operator
can load a document, apply a saved preset, see a deterministic preview, and get
named per-ink pixel layers in Photoshop — with every host-dependent step labelled
by its real verification status, and with `npm run check` green.

Anything short of that is an increment, reported as such.
