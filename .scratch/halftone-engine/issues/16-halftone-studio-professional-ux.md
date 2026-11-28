---
Type: task
Status: review
Feature: halftone-engine
Ticket: 16
---

# 16 — Halftone Studio: professional prepress UX, production profiles and serigraphy scope

Deliver the first professional Halftone Studio interface, real production-profile management over
the Ticket 15 contract, real UXP persistence, and a verified product-scope inventory. Do not
redesign contracts that are already closed; make them usable.

## 1. Request (normative decomposition)

The request asks, in this order:

1. **Recover the original product scope** from README history, `docs/ROADMAP.md`,
   `docs/DOMAIN-MODEL.md`, `docs/ARCHITECTURE.md`, `GLOSSARY.md`, `docs/DECISIONS.md`,
   `docs/production-profiles.md`, ADRs, `src/modules/`, `src/engines/`, tickets and early commits.
   Look specifically for an original list of 15 or 20 serigraphy improvements. **If the
   enumeration is not in the repository, say so explicitly.** Never present a new proposal as a
   historical requirement. Never confuse documented functions with implemented ones.
2. **Preserve the eight navigation sections**: Dashboard, Serigrafía, DTF, Halftone Studio,
   Calibration Lab, Preflight, Production Manager, Settings. Do not collapse them into Halftone
   Studio.
3. **Build three levels over one `ProductionProfileDocument`**: Basic (consult), Advanced (edit
   per-job output, channels, separation), Production (identity, constraints, matrix, import/export,
   duplication).
4. **Implement profile management** over `ProfileRepository`: list, open, create, edit, duplicate,
   delete, import JSON, export JSON; never overwrite silently; handle conflicts, corrupt and
   invalid profiles visibly; never save a profile with errors; keep `schemaVersion`; use the
   canonical serialisation; never trust user-supplied hashes; keep edits unsaved until the
   operator saves; confirm before deleting.
5. **Enable real UXP persistence**: confirm the exact permission, declare it in both manifests,
   confirm compatibility with Photoshop 2021+, use `getDataFolder()`, handle permission and
   storage errors, keep repository/filesystem/UI separate. Do not use `localStorage`. Do not claim
   real persistence when only mocks were exercised.
6. **Design ink channels** as the central element: colour sample, ink name, data kind, LPI, angle,
   dot shape, status. Representation colour is visual only. No CMYK-only structure. Spot inks and
   custom separations must be representable.
7. **Render the existing diagnostics**: severity, code, localised message, field, document path,
   details; errors block saving, warnings inform; the UI never changes severity; selecting a
   diagnostic focuses the field when possible; ES/EN with the existing typed dictionaries.
8. **Prepare the preview space without faking it**: distinguish source document, declared
   separations, screening parameters and processed result; show an explicit unavailable state
   instead of a fake halftone.
9. **Keep Photoshop 2021+ compatibility**: legacy 22.0–24.3 and modern 24.4+ packages, observed
   capabilities over version sniffing, profile management independent of Imaging.
10. **Respect the architecture**: UI reads `AppContext`; UI imports neither Photoshop nor UXP; host
    access stays in adapters; profiles stay host-independent; engines stay pure; no second
    persistence layer; no duplicated validation.
11. **Add tests** for levels, selection, create/edit/duplicate/delete, import/export, unsaved state,
    conflicts, corrupt and invalid profiles, per-field diagnostics, multiple channels, separations,
    i18n, legacy/modern compatibility, capability states, accessibility and narrow panels.
12. **Keep the repository policy**: GGA active, `STRICT_MODE=true`, hooks, no `--no-verify`, no
    force-push, no weakened validation, no unnecessary dependencies, integrate and push.

Verbatim constraints that drive the implementation:

> "No sobrescribir silenciosamente." · "Mostrar perfiles inválidos sin ocultarlos." ·
> "No guardar perfiles con errores." · "No sustituir el almacenamiento por localStorage." ·
> "No afirmar que la persistencia es real si solo se prueba con mocks." ·
> "No mostrar una previsualización de semitonos como resultado real si el motor no se ha ejecutado
> sobre píxeles del documento." · "Si la enumeración original no está en el repositorio, indícalo
> explícitamente."

## 2. Scope

In scope:

- `src/modules/halftone-studio/profiles/editing.ts` — blank document factory and immutable
  document updaters that never bump timestamps.
- `src/modules/halftone-studio/workspace.ts` — host-free editing state over `ProfileRepository`:
  listing, selection, draft, dirty derivation, save, duplicate, remove, import, export, notices.
- `src/modules/halftone-studio/profiles/issue-labels.ts` — code to translation-key mapping.
- `requiredPermissions.localFileSystem` in both manifests, with the manifest validator and tests.
- A `storage` error in the repository result union, so a failed write is never reported as success.
- `src/adapters/photoshop/profileTransfer.ts` — import/export through UXP file pickers,
  feature-detected.
- `src/ui/screens/halftone-studio/` — the three-level screen, channel panel, diagnostics, preview
  placeholder, reusable controls.
- `AppContext` profile services and bootstrap wiring.
- Registry status for `halftone-studio`, shell wiring.
- `docs/product-scope-inventory.md`, `docs/halftone-studio.md`, and updates to README, ROADMAP,
  COMPATIBILITY, production profiles.

Out of scope: engine wiring to the screen (no pixel processing exists in the UI yet), ICC
separation, profile change history (not persisted by the contract), and any new engine algorithm.

## 3. Acceptance criteria

- [x] Halftone Studio is a functional screen, no longer a pending placeholder.
- [x] The three levels operate on the same document; Basic cannot alter screening parameters.
- [x] Profile management works: list, open, create, edit, duplicate, delete, import, export.
- [x] Unsaved state is visible and survives level switching; discarding restores the stored state.
- [x] Conflicts, corrupt files and invalid documents are visible and never silently overwritten.
- [x] Saving is refused while validation reports errors.
- [x] Persistence uses `getDataFolder()` behind the existing port, with `localFileSystem` declared
      in both manifests; storage failures are reported as storage errors.
- [x] Diagnostics render code, severity, localised message, path and details, and focus fields.
- [x] Channels render as independent inks with sample, name, kind, LPI, angle, shape and status.
- [x] Import and export round-trip through the canonical serialisation.
- [x] Photoshop 2021+ ranges are unchanged; both variants build; the profile area works without
      Imaging.
- [x] No simulated preview or simulated processing.
- [x] Tests, typecheck, lint, format, build, `git diff --check` and GGA pass.
- [ ] Work is integrated on `origin/master` with a clean tree. (pending final push)
- [x] The scope inventory states the original enumeration is absent from the repository.

## 4. Evidence

- `docs/ROADMAP.md` — module list, engine responsibilities, `localFileSystem` decision pending.
- `docs/DOMAIN-MODEL.md` — ink channels, separation, profile, invariants I1–I9, R1–R5.
- `GLOSSARY.md` — production vocabulary (profile, mesh count, choke, expansion, DTF).
- `docs/DECISIONS.md` D1–D14 — foundation decisions, including the empty permission set and the
  skipped host suite.
- `docs/adr/0001`–`0012` — domain decisions and staged UXP compatibility.
- `src/engines/halftone/contracts/` — the engine contract the profile adapter targets.
- `.scratch/halftone-engine/issues/01`–`15` — the engine and profile tickets.
- Git history: `84ab060` (foundation README), `8930f25` (domain model), `fb1e120` (AM spec).

**The original 15/20-item serigraphy enumeration is not present in the repository.** No commit,
document or ticket contains it. The inventory therefore records only functions recoverable from
the evidence above, each with its source, and marks unknown provenance explicitly.

## 5. Verification

- `npm run check` — typecheck, lint, format, tests.
- `npm run build` — both staged packages.
- `git diff --check`, GGA through the pre-commit hook.
- Host verification is pending: no Photoshop in this environment. Persistence is proven with fake
  file systems and the adapter's fake module graph only.

## Completion

Implemented and committed on `master`. Evidence:

- Code: `src/modules/halftone-studio/{workspace.ts,profiles/}`, `src/ui/screens/halftone-studio/`,
  `src/adapters/photoshop/{profileFileSystem.ts,profileTransfer.ts}`, both manifests.
- Docs: `docs/halftone-studio.md`, `docs/product-scope-inventory.md`,
  `docs/adr/0013-local-file-system-permission-for-profiles.md`, plus README, ROADMAP,
  COMPATIBILITY, ARCHITECTURE, production profiles and `compatibility-uxp.md` §5.
- Verification: `npm run check` exit 0, `npm run build` exit 0, `git diff --check` clean, GGA
  passed on every commit. Host verification (panel load, close-and-reopen persistence, pickers)
  remains pending because no Photoshop exists in this environment.
