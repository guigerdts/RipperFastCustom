# v0.12.0 — Design Report

Closing report for the design turn. Eleven documents, all additive, all inside
`.scratch/halftone-studio/v0.12.0/`. No source, test, ADR or existing document was
modified. No commit was made.

Baseline: `master` @ `ae4a3e57e9c53b630f2eca62521918aeb64d4293`, stash
`compat-final` intact, five protected WIP files byte-identical (hashes in
`results.json` §repository).

---

## 1. Inventory of the eleven documents

| # | Document | Purpose | Answers |
| --- | --- | --- | --- |
| 1 | `PRODUCT-VISION.md` | What v0.12.0 is, what it is not, product invariants, non-goals, definition of success | why this release exists |
| 2 | `GRILL-WITH-DOCS-DECISIONS.md` | Audit trail of the interrogation: D1–D14, transversal conditions TC1–TC7, deferred questions, contradictions | every decision, its answer and its reversibility |
| 3 | `EXISTING-CAPABILITIES.md` | What the repository actually contains, with `path:line` for every claim | what we can reuse |
| 4 | `EIGHT-AREAS-ARCHITECTURE.md` | The integrated design: shared foundation, per-area disposition, dependency rules | what gets built and where |
| 5 | `INTEGRATION-MATRIX.md` | Area-to-area data flow, boundary contracts, reuse ledger, failure propagation, ordering guarantees | how the areas connect |
| 6 | `WORKFLOW-SPECIFICATION.md` | Stage contracts, per-stage declarations, state machine, cancellation, memory, determinism, error model | the normative pipeline spec |
| 7 | `PRESET-SCHEMA.md` | Preset document shape, field rules, ten-step validation, migration policy, conformance tests | the persisted recipe format |
| 8 | `HOST-VALIDATION-MATRIX.md` | Every capability as HF / UXP-D / PS-V, the four host facts, Ubuntu-vs-Photoshop limits, verification protocol | what is honestly verified |
| 9 | `IMPLEMENTATION-ROADMAP.md` | Increments I0–I10, dependency graph, acceptance gates, the boundary-test fix proposal (§6), risk register | how to implement, in order |
| 10 | `results.json` | Machine-readable decisions, contradictions, glossary, risks, counts | structured evidence |
| 11 | `REPORT.md` | This document | the closing summary |

---

## 2. Architectural decisions (D1–D14)

### Turn-level

- **D1** Design only. Present and stop. No implementation.
- **D2** Zero commits without explicit authorization.
- **D3** Strictly additive. Only this directory. The nine modified documents and
  two ADRs are untouched and their ownership is not assumed.
- **D4** ICC out of scope. sRGB declared working space; RGB/Lab/HSB conversions
  must be mathematically correct. `separation.mode = 'icc'` stays a
  caller-injected pure converter.
- **D5** Logical determinism, per-platform golden tests. No cross-architecture
  bit-exactness promise.
- **D6** The red `architecture-boundary` test is a **false positive**. Fix the test
  by stripping comments. Proposal only, not executed.
- **D7** Consolidation by strategy, never by mass refactor.

### Structural

- **D8** Canonical buffer is a **validated descriptor**: `width`, `height`,
  `channels`, `format: 'u8'|'u16'|'f32'`, `layout: 'chunky'|'planar'`, `data`.
  Construction rejects on any failed check — never truncates, pads or reshapes.
  The UXP adapter owns `fullRange: true` on every 16-bit path. No implicit
  conversion, no per-engine format decisions.
- **D9** Extract **only** shared diagnostic primitives into
  `src/engines/_shared/diagnostics/`. Each engine keeps its own `ISSUE_REGISTRY`,
  codes and domain semantics. `_shared` imports nothing from any engine, so no
  cycle is possible.
- **D10** The pipeline lives in `src/engines/pipeline/`, pure and host-free.
  Dependencies injected by contract. No UXP, filesystem or UI import. It
  orchestrates and evaluates; it never reimplements an engine. Persistence stays in
  `modules/halftone-studio/profiles/`.
- **D11** Preset is a **fixed-shape object** with optional stages. Invalid orderings
  are unexpressible. Canonical order lives in code. Strict validation before
  execution.
- **D12** Preset references `profileId`; missing or invalid profile fails closed.
  No embedded snapshot. Portable bundles out of scope.
- **D13** ATN actions are **conceptual sequence and operation-order** references.
  Numeric values stay configurable; author parameters are never universal standards.
- **D14** Image preparation covers all twelve operations. Background removal is
  **defined as** colour-range selection + tolerance + mask + morphological cleanup.
  No semantic segmentation.

### Transversal conditions, enforced in the documents

| ID | Condition | Enforced in |
| --- | --- | --- |
| TC1 | `putPixels` materialises pixel layers only; spot channels are research, not feature | `HOST-VALIDATION-MATRIX.md`, `EIGHT-AREAS-ARCHITECTURE.md` §9 |
| TC2 | The pipeline connects existing engines into a workflow **reachable from the application** | `WORKFLOW-SPECIFICATION.md` §10, `IMPLEMENTATION-ROADMAP.md` §5 |
| TC3 | Every area distinguishes HF / UXP-D / PS-V | `HOST-VALIDATION-MATRIX.md` §1 |
| TC4 | ICC stays out of scope | D4, `PRESET-SCHEMA.md` |
| TC5 | Preserve all WIP, the nine documents, ADRs and the stash | `results.json` §repository |
| TC6 | No code, test or ADR modification; no commits | this turn's write set |
| TC7 | Exactly eleven documents | §1 above |

---

## 3. Dependencies between areas

```text
  I0  boundary test fix (unblocks green)
   │
  I1  _shared raster + diagnostics + numeric
   │
   ├── I2  colour spaces ──► I3 prep ──┐
   ├── I4  gradient ───────────────────┤
   ├── I5  sharpen ────────────────────┤
   └── I6  separation ─────────────────┤
                                       ▼
                                    I7  pipeline + preset
                                       │
                          ┌────────────┴────────────┐
                          ▼                         ▼
                    I8  preview + wiring      I9  Photoshop adapters
                          │                         │
                          └────────────┬────────────┘
                                       ▼
                                  I10  UI reachability
```

Hard dependencies, stated as prohibitions:

1. **Nothing before I0.** The tree cannot be green while the false positive
   stands, and a non-green tree hides every later regression.
2. **Nothing touches buffers before I1.** Without the canonical descriptor each
   adapter and each stage invents its own shape — the exact problem D8 exists to
   remove.
3. **I7 needs only the stages a preset actually enables.** A minimal preset
   (separation + screening) can land early to de-risk the orchestrator; grading and
   sharpening do not block it.
4. **I9 depends on I1 and I7 only.** The adapter consumes stage contracts and
   results; it never calls engine internals.
5. **I10 depends on I8 and I9**, because a UI control without a backing stage and
   without a real read path would be simulated functionality — invariant 3.

Cross-area contract sharing (from `INTEGRATION-MATRIX.md` §5): one surface type,
one diagnostic primitive set, one quantisation rule `floor(x*65535+0.5)`, one
canonical serialiser/hash, no stage that retries itself.

---

## 4. Open risks

Full register in `IMPLEMENTATION-ROADMAP.md` §7 and `results.json` §risks. The
consequential ones:

| # | Risk | Why it matters |
| --- | --- | --- |
| R1 | 16-bit `fullRange` forgotten on one path | Silent halving of tonal precision. It presents as a bad separation, not as a bug. Single adapter helper plus an asserting test. |
| R2 | `prep` and `halftone/tonal` responsibilities blur | A reproduction curve would be mistaken for a creative look, and vice versa. Separate engines, separate documented domains. |
| R3 | `graphics` WIP duplicates `_shared/raster` | Two surface truths. The protected file is not edited; the alias is declared on the new side, and the divergence is a registered risk rather than a trespass. |
| R4 | Profile schema v1 cannot persist TRC or limits | White ink and reproduction curves would compute correctly and then vanish on save. Schema v2 is a required increment; v1 is untouched. |
| R5 | Pipeline becomes a second engine layer | Duplicate engines, the exact failure this release exists to prevent. Stages call engines; they never reimplement. |
| R6 | A UI control with no backing stage | Simulated capability. Badges read one status source. |
| R7 | Determinism claim drifts to cross-architecture | An unverifiable promise. D5 wording appears in every acceptance criterion. |
| R8 | Spot channel presented as working | False capability claim. TC1 appears in UI copy and in the matrix. |
| R9 | ATN numeric values treated as universal | The product would be bound to one author's settings on one image. D13: sequences and order verified, numbers configurable. |
| R10 | Commit budget exceeded by a slice | Slow review, slow pre-commit gate. Slices are listed per increment. |

Two risks are rated **high** and deserve explicit attention before approval:
**R3** (the unowned `graphics` WIP is structurally in the way of the canonical
surface) and **R4** (the persisted profile cannot store what the engine computes).

---

## 5. Contradictions detected

Recorded, not fixed (D3). Full list in `results.json` §contradictions.

| # | Where | Says | Actually | Severity |
| --- | --- | --- | --- | --- |
| C1 | `docs/ARCHITECTURE.md:23` | `src/engines` is "Pure computation (no code yet)" | three engines implemented and tested | high |
| C2 | `docs/DECISIONS.md` D9 | "no `.ts` interfaces exist yet" | contract interfaces in four engines; not marked superseded | high |
| C3 | `src/engines/README.md` | "Empty contracts are not written speculatively" | untracked `graphics/contracts/` holds four | medium |
| C4 | `docs/ARCHITECTURE.md:161-162` | `graphics`/`export` contain "only a README" | `graphics` now contains contracts | medium |
| C5 | `package.json`, `manifest.json`, `manifest-legacy.json`, `src/constants/app.ts` | `0.1.0` | `docs/ROADMAP.md` says `v0.2.0`; this track is `v0.12.0` | medium |
| C6 | `profiles/model.ts:14-16, :24-31` | presets "if they ever exist"; TRC/limits/ICC/trapping excluded | engine profile contract already declares `trc`, `limits`, `separation`, `processAttributes` | high |
| C7 | `graphics/contracts/surface.ts:11` | comment prose "no document." | `architecture-boundary.test.ts:18-22` scans raw source and reports a false positive | high |
| C8 | `PreviewPanel` | explicit unavailable placeholder | `resolvePreview` exists in the engine with an acceptance gate | medium |

**C7 is the one blocking `npm run check`.** Its proposed fix is in
`IMPLEMENTATION-ROADMAP.md` §6: mask comments before applying the detection
patterns, with seven accompanying tests. The narrower, safer variant masks
**comments only** — never string literals, because a misread regex literal could
otherwise mask executable code and hide a real offender, which is worse than a
false positive. Nothing in that section has been written to `tests/` or run.

**C6 is the one that will bite during implementation.** The engine can compute a
per-ink TRC and ink limits, but schema v1 cannot persist them, so any UI control
over them would be simulated. The roadmap treats schema v2 as a required
increment, not a stretch goal.

---

## 6. Status of the design, stated honestly

| Claim | Status |
| --- | --- |
| The eleven documents exist and are additive | **done** |
| Every decision was put to the operator and answered | **done** (D1–D14, two rounds) |
| Every capability claim carries `path:line` evidence | **done** |
| The false positive is diagnosed | **done** |
| The false-positive fix is proposed | **done**, not applied |
| Any engine code written | **no** |
| Any test written or run | **no** |
| `npm run check` run this turn | **no** |
| Any capability verified in Photoshop | **no** — zero, by design |
| Any commit made | **no** |
| Any protected file modified | **no** |

---

## 7. What approval would authorize

Approving this design authorizes **I0** only as the first increment, plus the
increments that follow in the order of `IMPLEMENTATION-ROADMAP.md`. Each increment
still requires:

1. its own explicit go-ahead for implementation;
2. `npm run check` exiting 0 before any commit;
3. a separate explicit approval before every commit (D2);
4. the protected WIP, the nine documents, the ADRs and the stash left byte-identical
   (TC5).

**Nothing is implemented. This turn is complete and waiting for your decision.**
