# Halftone Studio — professional prepress UX, profiles and UXP persistence

Objective: turn the Ticket 15 profile contract into a working Halftone Studio screen with three
levels over one document, real profile management, operator-facing diagnostics and real UXP
persistence. Branch: `master` · Delivery: work-unit commits, direct to `master` · Test runner:
`vitest`.

Canonical specification: `.scratch/halftone-engine/issues/16-halftone-studio-professional-ux.md`.
That ticket holds the complete request, the acceptance criteria and the recovery evidence; this
document records the plan, the observable requirements and the log.

## Specs

### S1 — One document, three levels
- "Implementar tres niveles sobre el mismo ProductionProfileDocument." Basic is read-only and
  must not allow accidental parameter changes; Advanced edits per-job output, channels and
  separation; Production exposes identity, constraints, matrix, import/export and duplication.
- Basic shows profile name, process kind, DPI, ink count, each ink name, LPI, angle, dot shape,
  validation status and processing availability.

### S2 — Profile management over ProfileRepository
- List, open, create, edit, duplicate, remove, import JSON, export JSON.
- "No sobrescribir silenciosamente." A duplicate id is a reported conflict, never an overwrite.
- "Mostrar perfiles inválidos sin ocultarlos." Stored documents that fail validation stay listed
  and openable; corrupt files stay visible as problems.
- "No guardar perfiles con errores." Save refuses when validation reports an error.
- "Indicar claramente si existen cambios sin guardar." Dirty state survives level switching.

### S3 — Real UXP persistence
- Declare the exact permission: `requiredPermissions: { "localFileSystem": "request" }` in both
  manifest variants, verified against Adobe's documentation.
- Keep repository, file system and UI separate; use the existing adapter and `getDataFolder()`.
- "No sustituir el almacenamiento por localStorage."
- Storage failures (permission denied, folder unavailable, write rejected) are reported as a
  storage error, never as success.

### S4 — Channels are inks
- Each channel row shows colour sample, ink name, data kind, LPI, angle, dot shape and status.
- Adding and removing channels is governed by the contract: no CMYK assumption, free ink names,
  duplicate ink names and mask targets reported by validation.

### S5 — Diagnostics
- Render the existing `ProfileIssue` registry; the UI never re-validates and never changes
  severity. Every diagnostic shows severity, code, localised message, document path and details.
- Selecting a diagnostic focuses the matching field when one exists in the active level.

### S6 — No simulated processing
- The preview area states explicitly that no preview is available because the engine has not run
  over document pixels. It never renders a fake halftone.
- Capability gaps are explained per observed capability, not by version comparison alone.

### S7 — Compatibility and architecture
- UI reads only `AppContext`; no `photoshop`/`uxp` import outside `src/adapters/` and
  `src/types/host.d.ts`. Profile modules stay host-independent. Engines stay pure.
- Both staged manifests keep their ranges and compile; profile management works without Imaging.

### S8 — Tests and quality
- Unit tests for editing, workspace transitions, dirty state, conflicts, corrupt/invalid profiles,
  import/export, diagnostics text and i18n parity.
- DOM tests for the three levels, profile selection, channel rendering, delete confirmation,
  narrow-panel behaviour and capability states; a fake file system for persistence integration.
- Host behaviour is never claimed as verified from mocks.

### S9 — Product scope inventory
- Recover the original serigraphy scope from repository evidence; state explicitly that no
  original 15/20-item enumeration exists in this repository, and never present new proposals as
  historical requirements.

## Tasks

| ID  | S#          | Route        | Status | Evidence                                         |
| --- | ----------- | ------------ | ------ | ------------------------------------------------ |
| T1  | S1, S2, S7  | inline       | todo   | `editing.ts` + tests; blank profile + updaters   |
| T2  | S2, S5      | inline       | todo   | `workspace.ts` + tests; dirty/conflict/corrupt   |
| T3  | S5, S8      | inline       | todo   | i18n keys + `issue-labels.ts` + tests            |
| T4  | S3, S7      | inline       | todo   | manifests, `validation/manifest.ts`, tests       |
| T5  | S3          | inline       | todo   | storage error in repository + adapter tests      |
| T6  | S2, S3      | inline       | todo   | `profileTransfer.ts` + tests                     |
| T7  | S1–S7       | inline       | todo   | workspace wired into `AppContext`                |
| T8  | S1, S4–S6   | inline       | todo   | Halftone Studio screen, channels, diagnostics    |
| T9  | S7          | inline       | todo   | shell wiring + module status + registry tests    |
| T10 | S9          | inline       | todo   | `docs/product-scope-inventory.md`                |
| T11 | S3, S6      | inline       | todo   | docs: halftone studio, compatibility, roadmap    |
| T12 | S2, S7, S8  | inline       | todo   | full check, build, GGA, integration              |

## Log

L1 (2026-11-28): Ticket 16 requested. The request is decomposed into sections §1–§5 of
`.scratch/halftone-engine/issues/16-halftone-studio-professional-ux.md`, which is the canonical
specification and acceptance record for this feature; this document tracks plan, evidence and next
step. The decomposition restates the request, it does not add requirements to it.

Salient verbatim constraints, quoted from the request:
"Implementar tres niveles sobre el mismo ProductionProfileDocument."
"No sobrescribir silenciosamente."
"Mostrar perfiles inválidos sin ocultarlos."
"No guardar perfiles con errores."
"No sustituir el almacenamiento por localStorage."
"No afirmar que la persistencia es real si solo se prueba con mocks."
"No mostrar una previsualización de semitonos como resultado real si el motor no se ha ejecutado
sobre píxeles del documento."
"Si la enumeración original no está en el repositorio, indícalo explícitamente."

L2 (2026-11-28, decisions): the UI never re-validates — it renders `ProfileIssue[]` from the
Ticket 15 contract and adds localisation only. Dirty state is derived by comparing the canonical
serialisation of the draft with the stored document, so reverting an edit clears the flag and no
edit ever mutates a stored file. Profile identity (`id`) is immutable for an existing profile
because it names the storage file; creating with a taken id reports `conflict`. The delete flow is
an inline two-step confirmation instead of `window.confirm`, because UXP panel dialogs are not
guaranteed and an inline step is testable and accessible. Import lands as an unsaved draft so the
operator reviews before anything is written. Storage failures gain a distinct `storage` result in
the repository instead of being swallowed by the file port.

L3 (2026-11-28, verified facts): Adobe documents `requiredPermissions.localFileSystem` with the
values `request` (pickers plus plugin folders) and `plugin` (plugin storage only); `getDataFolder()`
is documented as persistent across host-app version upgrades. The adapter keeps tolerating both the
historical synchronous UXP 5/6 return values and the documented promises, because it awaits every
member and wraps the folder call in `Promise.resolve`.

L4 (2026-11-28, limitation): no Photoshop host exists in this environment. Persistence is proven
against fake file systems and the adapter's feature-detected module graph; the manual
close-and-reopen verification inside Photoshop remains pending and is recorded in the ticket.
