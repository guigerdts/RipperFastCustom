# Product scope inventory

This document records the product scope that is **recoverable from evidence in this
repository**, and separates three different things that are easy to confuse:

- what the repository **documents** as intended,
- what the repository **implements today**, and
- what this document is **proposing** for the future.

Only the first two have provenance below. Nothing in this document is presented as an
original requirement unless a file or commit says so.

---

## 1. The original 15/20-item enumeration is absent

**Stated explicitly, as required by ticket 16:** the repository does **not** contain an
original list of 15 or 20 serigraphy improvements. No document, ticket or commit holds
such an enumeration.

What was searched:

| Source                                                              | Result                                       |
| ------------------------------------------------------------------- | -------------------------------------------- |
| `README.md` and its first version at `84ab060`                      | no numbered feature list; only an area table |
| `docs/ROADMAP.md`, `docs/COMPATIBILITY.md`                          | staged plan, no 15/20 list                   |
| `docs/DOMAIN-MODEL.md`, `GLOSSARY.md`                               | domain vocabulary and invariants, no list    |
| `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, `docs/adr/0001`–`0015` | decisions, no list                           |
| `.scratch/halftone-engine/issues/01`–`16`                           | per-topic tickets, no list                   |
| `src/modules/`, `src/engines/`                                      | contracts and kernels, no list               |
| All 110 commits (`git rev-list --all`)                              | no matching enumeration by text search       |

Because the enumeration is absent, this inventory is a **reconstruction**. Each row below
cites its evidence. Where a function is only implied by the domain model or an ADR, that is
marked as _documented_, not _implemented_.

---

## 2. The eight navigation sections

The navigation order is fixed in `src/ui/shell/navigation.ts` and is part of the product
brief; the Halftone Studio does not absorb any of them.

| #   | Section            | Kind    | Screen id         |
| --- | ------------------ | ------- | ----------------- |
| 1   | Dashboard          | builtin | `dashboard`       |
| 2   | Serigrafía         | module  | `screen-printing` |
| 3   | DTF                | module  | `dtf-studio`      |
| 4   | Halftone Studio    | module  | `halftone-studio` |
| 5   | Calibration Lab    | module  | `calibration`     |
| 6   | Preflight          | module  | `preflight`       |
| 7   | Production Manager | module  | `production`      |
| 8   | Settings           | builtin | `settings`        |

Source: `src/ui/shell/navigation.ts`, and the README area table.

---

## 3. Recoverable functions

Legend:

- **Implemented** — code exists and its tests pass in this repository.
- **Contract** — a typed boundary exists, but no feature screen consumes it yet.
- **Documented** — named in domain/decision documents only; no code.
- **Pending** — declared module that renders the explicit pending screen.

### 3.1 Platform and shell

| Function                                           | Evidence                                                                        | State                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| UXP manifest v4, Photoshop 22.0+, staged API 1/2   | `docs/COMPATIBILITY.md`, `docs/adr/0012`                                        | Implemented                                                           |
| Floating panel, graphite/electric-blue theme       | README, `src/ui/theme/theme.css`                                                | Implemented                                                           |
| Eight-section navigation                           | `src/ui/shell/navigation.ts`                                                    | Implemented                                                           |
| Environment and capability detection               | `src/adapters/photoshop/capabilities.ts`                                        | Implemented                                                           |
| ES/EN i18n with typed keys                         | `src/i18n/`                                                                     | Implemented                                                           |
| Dashboard with real document read-out              | `src/ui/screens/dashboard/`                                                     | Implemented (host read pending verification)                          |
| Settings with language and profile storage mode    | `src/ui/screens/settings/`                                                      | Implemented                                                           |
| Durable profile storage over UXP `getDataFolder()` | `src/adapters/photoshop/profileFileSystem.ts`, `docs/production-profiles.md` §6 | Implemented (read/write verified on 26.4.1; close-and-reopen pending) |

### 3.2 Production profiles and Halftone Studio

| Function                                                     | Evidence                                               | State                       |
| ------------------------------------------------------------ | ------------------------------------------------------ | --------------------------- |
| Production profile document, validation, serialisation       | `src/modules/halftone-studio/profiles/`                | Implemented                 |
| Schema versioning with an explicit migration chain           | `profiles/schema.ts`, `docs/production-profiles.md` §3 | Implemented                 |
| Profile repository (list/get/create/update/duplicate/remove) | `profiles/persistence.ts`                              | Implemented                 |
| Import/export JSON through canonical serialisation           | `profiles/` + `adapters/photoshop/profileTransfer.ts`  | Implemented                 |
| Three-level editor over one document                         | `src/ui/screens/halftone-studio/`                      | Implemented                 |
| Ink channels as independent inks (N channels, spot)          | `docs/adr/0005`, `profiles/model.ts`                   | Implemented                 |
| Diagnostics rendered from the existing issue registry        | `profiles/diagnostics.ts`, `profiles/issue-labels.ts`  | Implemented                 |
| Explicit unavailable preview (no fake halftone)              | `screens/halftone-studio/parts.ts`                     | Implemented                 |
| Engine run over document pixels and preview                  | ticket 16 scope exclusion; `src/engines/halftone/`     | Documented, not wired to UI |

### 3.3 Engines (pure, host-free)

| Engine       | Responsibility                                                       | Evidence                                            | State                                                              |
| ------------ | -------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ |
| `halftone`   | AM screening, geometry, separation, tonal chain, snapshot            | `src/engines/halftone/`                             | Implemented (contract level)                                       |
| `color`      | RGB/CMYK/spot conversion, ink limits, total area coverage            | `src/engines/color/`, `tests/unit/color/`           | Implemented (engine level; device-space, no ICC)                   |
| `morphology` | Erosion, dilation, outline and stroke expansion over coverage planes | `src/engines/morphology/`, `tests/unit/morphology/` | Implemented (engine level; discrete cells, no open/close/thinning) |
| `graphics`   | Raster buffer primitives                                             | `src/engines/graphics/README.md`                    | Documented                                                         |
| `export`     | Encoding into deliverable formats, no disk writes                    | `src/engines/export/README.md`                      | Documented                                                         |

### 3.4 Feature modules

| Module             | Documented responsibility                            | Evidence                 | State   |
| ------------------ | ---------------------------------------------------- | ------------------------ | ------- |
| Serigrafía         | Screen-print job flow over halftone/color/morphology | `docs/ROADMAP.md`        | Pending |
| DTF Studio         | DTF process, white-ink mask, film substrate          | `docs/adr/0006`, ROADMAP | Pending |
| Calibration Lab    | Test-print patterns and calibration                  | ROADMAP                  | Pending |
| Preflight          | Read-only document inspection before production      | ROADMAP                  | Pending |
| Production Manager | Export, batch naming, job metadata                   | ROADMAP                  | Pending |

### 3.5 Process capabilities described by the domain model

These are **documented capabilities of the product**, not screens:

| Capability                                               | Evidence                                         |
| -------------------------------------------------------- | ------------------------------------------------ |
| Continuous-tone input only; prepared artwork routed away | `docs/adr/0001`, `GLOSSARY.md`                   |
| Geometric AM halftone cell; DPI/LPI relation             | `docs/adr/0002`, `docs/DOMAIN-MODEL.md` I1/I5    |
| Screen angles from the profile only                      | `docs/adr/0003`                                  |
| TRC compensation in v1 as an identity-safe stage         | `docs/adr/0004`                                  |
| Four explicit tonal stages                               | `docs/adr/0010`                                  |
| Tonal levels not derived from cell pixels                | `docs/adr/0007`                                  |
| Output result records an immutable profile snapshot      | `docs/adr/0008`                                  |
| Screening configuration is method-dependent              | `docs/adr/0009`                                  |
| Mesh count, choke, expansion as domain vocabulary        | `GLOSSARY.md`                                    |
| Prepared-artwork detection and warnings                  | `docs/DOMAIN-MODEL.md` I8, `09-warning-taxonomy` |

---

## 4. Documented is not implemented

A row marked **Documented** means a document or ADR names the function. It does not mean
the plugin can perform it. In particular:

- no engine consumes a Photoshop document yet (the Halftone Studio preview says so);
- `graphics` and `export` are boundary READMEs with no kernels;
- Serigrafía, DTF, Calibration Lab, Preflight and Production Manager render the explicit
  pending screen;
- real persistence is proven against fake file systems only — the close-and-reopen check in
  Photoshop remains pending (`docs/COMPATIBILITY.md`).

## 5. Updating this inventory

When a module or engine lands, change its row in this document in the same commit, citing
the code and the test that proves it. Do not add a function here without a source; a new
proposal belongs in `docs/ROADMAP.md` or an ADR, never silently in this inventory.
