# v0.12.0 — grill-with-docs Decisions

Record of the requirements interrogation that produced the design. This document
is the audit trail: every decision below was put to the operator and answered.
Nothing here was inferred on the operator's behalf.

---

## 1. Skill provenance (verified, not assumed)

| Item | Fact |
| --- | --- |
| Required skill | `grill-with-docs` |
| Installed at | `/root/.agents/skills/grill-with-docs/SKILL.md` |
| Declared dependencies | `grilling`, `domain-modeling` |
| OpenCode skill registry (`~/.config/opencode/skills/`) | **absent** |
| Frontmatter | `disable-model-invocation: true` |
| Consequence | not listed in `<available_skills>`, not invocable through the `skill` tool by name |

The skill was read **from disk** and its two dependencies were loaded through the
`skill` tool. The methodology is `grilling` (design tree, frontier rounds,
recommended answer per question) plus `domain-modeling` (challenge terminology,
cross-check code, record decisions).

**No claim is made that the skill was invoked through the model-invocation path;
that path is disabled by the skill's own frontmatter.** It was located, read, and
its method applied manually.

### Method actually used

1. Facts were gathered by a read-only mapping sub-agent over `src/engines/`,
   `src/adapters/`, `docs/adr/`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and
   the test tree. The operator was never asked for a fact that could be read.
2. Round 1 asked five decisions whose prerequisites were already settled.
3. Round 2 asked seven more once Round 1 and the code map were in hand.
4. Each decision below records: the question, the answer, the consequence, and
   whether it is reversible.

---

## 2. Round 1

### D1 — Scope of the design turn

**Question.** Present the eleven design documents and stop for approval, or
continue straight into the first implementation increment?

**Answer.** Present and stop.

**Consequence.** This turn produces documentation only. No file under `src/`,
`tests/`, `docs/` or `docs/adr/` is written. Implementation begins only after
explicit approval of the design.

**Reversible?** Yes, trivially — the operator can authorize implementation
whenever they choose.

### D2 — Commit policy

**Question.** §12 of the brief says "no commits without authorization"; the
repository's own ODD convention treats work-unit commits on a feature branch as
part of authorized implementation. Which governs?

**Answer.** The operator's explicit instruction. Zero commits without
authorization.

**Consequence.** Even when implementation is later authorized, commits require a
separate explicit approval. Changes are prepared and tested, then left in the
tree for review.

**Reversible?** Yes, per-increment, on request.

### D3 — Documentation scope

**Question.** Nine documents already carry uncommitted modifications
(`AGENTS.md`, `GLOSSARY.md`, `README.md`, `docs/ARCHITECTURE.md`,
`docs/COMPATIBILITY.md`, `docs/PERFORMANCE.md`, `docs/ROADMAP.md`,
`docs/compatibility-uxp.md`, `docs/halftone-studio.md`), plus untracked ADRs 0016
and 0017. Update them (as §11 suggests), or work additively?

**Answer.** Strict additive mode. Only `.scratch/halftone-studio/v0.12.0/`.

**Consequence.** The nine documents and both ADRs are untouched. Ownership of
those changes is not assumed. Consolidation into `docs/` later is a separate,
auditable step.

**Reversible?** Yes, by explicit request.

### D4 — ICC / profile management

**Question.** Implement a real ICC engine (profile parsing, rendering intents,
chromatic adaptation), or declare it out of scope?

**Answer.** Out of scope for v0.12.0. sRGB is the declared working space.
RGB/Lab/HSB conversions must be mathematically correct.

**Rationale.** No ICC profile exists anywhere in the project, and the audited Nik
installer ships none either. A real ICC engine is a subsystem with its own
failure modes; faking it would violate the "no simulated capability" invariant.

**Consequence.** `separation.mode = 'icc'` remains a **caller-injected pure
converter**, exactly as the existing contract already allows
(`engines/halftone/contracts/separation.ts:96-127`). No ICC parsing is added.
A future ICC increment gets its own ADR.

**Reversible?** Yes, via a dedicated increment + ADR.

### D5 — Determinism contract

**Question.** Cross-architecture bit-exactness, or logical determinism with
per-platform golden tests?

**Answer.** Logical determinism. Same input, parameters and platform ⇒ identical
result. Golden tests per platform. No cross-architecture bit-exactness promise.

**Rationale.** ARM64/Termux and Windows/x64 differ in floating-point contraction
and library behaviour. Promising byte-identical output across them without the
ability to execute the host would be an unverifiable claim.

**Consequence.** Acceptance criteria may require "identical across repeated runs
on the same platform". They may **not** require "identical between Linux and
Windows".

**Reversible?** Only with evidence; the promise is deliberately narrow.

### D6 — The red architecture-boundary test

**Question.** The failure must be resolved without modifying `surface.ts` or any
protected WIP. How?

**Answer.** Investigate a correction to `tests/compatibility/architecture-boundary.test.ts`
that strips comments before applying detection rules. Present the change and its
tests. Do not execute it yet.

**Established cause.** The rule at
`tests/compatibility/architecture-boundary.test.ts:18-22` scans **raw source
text**, including comments, for `\b(?:window|document|navigator|…)\s*\.`. The
offender is a prose comment at `src/engines/graphics/contracts/surface.ts:11`
containing the words `no document.`. The word boundary plus the period matches.
No executable host/DOM reference exists in any engine.

**Consequence.** A precise proposal is recorded in
`IMPLEMENTATION-ROADMAP.md` §6. It is **not applied and not run** in this turn.
Until applied, `npm run check` cannot be green.

**Reversible?** Yes.

### D7 — Duplication strategy

**Question.** Mass refactor, or a consolidation strategy?

**Answer.** Strategy, not mass refactor. Investigate the five buffer
representations and the three equivalent `{width, height, Uint8Array}`
declarations; propose one canonical representation where technically correct. For
the four issue systems, analyse semantic differences and compatibility before
recommending unification.

**Consequence.** D8 and D9 below. Nothing is refactored in this turn.

---

## 3. Round 2

### D8 — Canonical buffer representation

**Question.** One physical type (`Float32Array` everywhere), a descriptor with
explicit format, or status quo with ad-hoc adapters?

**Answer.** **Descriptor with explicit format**, plus strict validation.

Required descriptor fields and validations:

- `width`, `height` — positive integers, within surface limits.
- `channels` — positive integer, consistent with `format`/`layout`.
- `format` — one of `'u8' | 'u16' | 'f32'`.
- `layout` — one of `'chunky' | 'planar'`.
- `data` — typed array whose type matches `format`, and whose length **must**
  equal `width × height × channels`.

Validation is part of the constructor, not a convention. A buffer that fails any
check is rejected with a typed diagnostic; it is never truncated, padded, or
silently reshaped.

**Additional operator conditions.**

- The UXP adapter is **solely responsible** for setting `fullRange: true`
  explicitly on every 16-bit read **and** every 16-bit `createImageDataFromBuffer`.
  Without it, Photoshop uses the reduced range `[0..32768]` while the engine works
  in `[0..65535]`.
- Implicit conversions are forbidden.
- No engine may make a different format decision than the descriptor declares.

**Rationale.** A single physical type would double memory for the 16-bit tonal
planes and the 1-bit output raster, and force a rewrite of tested code. The
descriptor removes the three duplicate declarations without touching mathematics,
and maps 1:1 onto what UXP returns (`u8/u16/f32`, chunky/planar), so the host
boundary performs no invented conversion.

**Consequence.** `MaskSource` (`halftone/contracts/separation.ts:130-138`),
`CoveragePlane` (`morphology/contracts/mask.ts:28-32`) and `RasterSurface`
(`graphics/contracts/surface.ts:31-37`) become structural aliases of the canonical
descriptor. The protected `graphics` file is **not edited**; the alias is declared
on the new side.

**Reversible?** Hard. This is the foundational type; changing it later touches
every stage.

### D9 — Diagnostic systems

**Question.** Unify all four, extract primitives only, or leave as-is with a
parity test?

**Answer.** Extract **only the shared primitives** into `src/engines/_shared/diagnostics/`.
Each engine keeps its own registry, codes and domain semantics. No circular
dependencies.

**Semantic analysis performed before deciding.**

| Aspect | halftone | color | morphology | graphics |
| --- | --- | --- | --- | --- |
| Primitive shapes (`IssueSeverity`, `JsonValue`, `IssueContext`, `createIssue`, `resolveOutcomeStatus`) | identical | identical | identical | identical |
| `ISSUE_REGISTRY` contents | halftone-specific | colour-specific | morphology-specific | graphics-specific |
| Scope vocabulary | screening/separation/geometry | conversion/coverage/limits | kernel/mask | surface/rect |

The primitives are literal copy-paste; the registries are genuine domain
vocabularies. Merging registries would create a hub every engine depends on and
would let a morphology code appear in halftone validation.

**Consequence.** `_shared/diagnostics/` imports nothing from any engine. Each
engine's `contracts/issue.ts` re-exports the primitives and keeps its own
registry.

**Reversible?** Yes — the extraction is mechanical and local.

### D10 — Pipeline location and purity

**Question.** Where does the workflow layer live?

**Answer.** `src/engines/pipeline/`, pure and host-free.

Operator conditions:

- External dependencies are **injected through contracts**.
- No import of UXP, filesystem, or UI.
- Its responsibility is to orchestrate and evaluate stages — **not** to
  reimplement the existing engines.

**Consequence.** Preset *evaluation* lives in the pure pipeline. Preset and
profile *persistence* stays in `modules/halftone-studio/profiles/`, which already
owns `ProfileFileSystem` and `ProfileRepository`. This split is deliberate: the
pipeline must be testable end to end under Ubuntu with fakes.

**Reversible?** Moderate.

### D11 — Preset document shape

**Question.** Ordered array of stages, or fixed shape with optional stages?

**Answer.** Fixed shape, optional stages, versionable contracts. Canonical order
lives in code. Strict validation before execution.

**Rationale.** An ordered array can express invalid pipelines (screening before
separation, two gradings) and forces runtime order validation. A fixed shape makes
invalid order **unexpressible**.

**Consequence.** See `PRESET-SCHEMA.md`. Required stages: `separation`,
`screening`. Optional: `preparation`, `color`, `grading`, `sharpening`.
`output` is present but policy-bearing.

**Reversible?** Schema versioning exists from day one, so evolution is planned,
not accidental.

### D12 — Preset ↔ profile relationship

**Question.** Reference by id, embed a snapshot, or both?

**Answer.** Reference by `profileId`, failing closed when the profile is missing
or invalid. Portable preset+profile bundles are out of scope.

**Rationale.** An embedded snapshot duplicates the truth: the preset says one
thing, the live profile another, and precedence becomes undefined.

**Consequence.** Preset validation requires profile resolution before execution.
A missing profile aborts with a typed error; it never falls back to defaults.

**Reversible?** Yes, by adding a bundle format later.

### D13 — ATN actions as requirements

**Question.** Conceptual reference, or numeric golden replication?

**Answer.** Verify **conceptual sequences and operation order**. Numeric values
stay configurable. Author parameters are not universal standards.

**Consequence.** The three actions contribute ordered, testable *operation
sequences*, not golden numbers:

- **`CrearSemitonosAdaptables.atn`** — tonal adaptation via colour range, input
  and output levels, shadow/highlight preparation, grayscale and bitmap
  conversion, lineature and angle configuration.
- **`SemitonosBlanco.atn`** — white-ink / DTF underbase preparation: selective
  background handling, white coverage, separation of original image, computed
  coverage, white coverage, mask, rasterised result.
- **`SemitonosCualquierColor.atn`** — arbitrary-colour artwork preparation:
  colour-range selection, tolerance, grayscale, bitmap.

Each becomes an ordered sequence the pipeline must be able to express. No ATN
file is copied, parsed, or embedded.

**Reversible?** Yes.

### D14 — Image Preparation scope

**Question.** All twelve operations, or a core subset? And what exactly is
"background removal"?

**Answer.** All twelve. Background removal is **defined as** colour-range
selection + tolerance + mask + morphological cleanup. No semantic segmentation.

**Rationale.** This is precisely what `SemitonosCualquierColor.atn` and
`SemitonosBlanco.atn` do with Color Range. `erodeMask`, `dilateMask` and
`computeOutline` already exist and are tested, so edge cleanup is nearly free.

**Consequence.** The twelve operations are: levels, input black point, input white
point, gamma/midtones, output levels, curves, tonal range, colour-range selection,
tolerance, background removal, transparency cleanup, masks, edge cleanup, shadow
preparation, highlight protection. (The brief lists twelve; shadow preparation and
highlight protection are treated as part of the tonal operation, not bolts-on.)

**Reversible?** Yes.

---

## 4. Transversal conditions (from the operator)

| ID | Condition | Where enforced |
| --- | --- | --- |
| TC1 | `imaging.putPixels()` materialises **only into pixel layers**. Spot Channels remain separate research, never presented as implemented. | `HOST-VALIDATION-MATRIX.md`, `EIGHT-AREAS-ARCHITECTURE.md` §8 |
| TC2 | The pipeline connects existing engines into a workflow **reachable from the application**. No duplicate engines, no test-only islands. | `WORKFLOW-SPECIFICATION.md`, `IMPLEMENTATION-ROADMAP.md` |
| TC3 | Every area distinguishes: host-free implementable / UXP-documented dependent / pending real-Photoshop validation. | `HOST-VALIDATION-MATRIX.md` |
| TC4 | ICC stays out of scope. | D4, `PRESET-SCHEMA.md` |
| TC5 | Preserve all WIP, the nine existing documents, ADRs and the stash. No destructive operations. | `results.json` §repository |
| TC6 | No code, test or ADR modification; no commits. | this turn's write set |
| TC7 | Create exactly eleven documents inside `.scratch/halftone-studio/v0.12.0/`. | directory listing |

---

## 5. Questions deliberately deferred

These are real, but they depend on increments that do not exist yet. They are
recorded so they are not silently assumed.

1. **Bundle format** for preset + profile portability (depends on D12).
2. **Preset migration tooling** beyond the explicit chain (depends on schema v2
   existing).
3. **Channel write path** via UXP (depends on experimental evidence; TC1).
4. **Export encoder** (no validated path exists; `engines/export` is a README).
5. **ICC increment** (D4).
6. **Cross-platform golden normalisation** (D5).
7. **`graphics` engine ownership** — the protected WIP contracts are the natural
   home for raster composition, but they are untracked and unowned (see risks).

## 6. Contradictions found in existing documentation

Recorded, not fixed (D3): the repository's own docs disagree with its code in
several places. Full list in `results.json` under `contradictions`. The most
consequential:

- `docs/ARCHITECTURE.md:23` still says `src/engines` is "Pure computation (no code
  yet)" while three engines are implemented and tested.
- `docs/DECISIONS.md` D9 says "no `.ts` interfaces exist yet" and is not marked
  superseded.
- `src/engines/README.md` says "Empty contracts are not written speculatively",
  contradicted by the untracked `graphics/contracts/`.
- `docs/ARCHITECTURE.md:161-162` says `graphics`/`export` contain "only a README";
  `graphics` now contains contracts.
- Version strings say `0.1.0`; `ROADMAP.md` says `v0.2.0`; this track says
  `v0.12.0`.
