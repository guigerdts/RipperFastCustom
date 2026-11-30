# Compatibility

This document is the compatibility contract for RipperFastCustom. Anything not listed as
**Verified** here has not been proven on real hardware and must not be reported as working.

---

## 1. Four different versions — never confuse them

| Concept                    | Where it lives                           | This project's value         | Meaning                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | ---------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Manifest version**       | `manifest.json` → `manifestVersion`      | `4`                          | The _shape of the manifest file_ (entrypoints, `host` as an object). v5 changed `entrypoints` to an array and added new fields. It says nothing about Photoshop.                                                                                                                                                             |
| **Photoshop API version**  | `manifest.json` → `host.data.apiVersion` | `2` modern · `1` legacy      | Which _Photoshop DOM_ the plugin targets. `apiVersion` is one static value per package, so the product ships two manifests (ADR-0012): the modern build declares `2` (PS 24.4+) because `executeAsModal` and the Imaging API require it, and the legacy build declares `1` (PS 22.0–24.3) and reports that flow unavailable. |
| **UXP runtime version**    | runtime `require('uxp').versions.uxp`    | detected · measured `8.1.1`  | The UXP engine bundled with the installed Photoshop. Used for diagnostics only.                                                                                                                                                                                                                                              |
| **Photoshop host version** | runtime `require('uxp').host.version`    | detected · measured `26.4.1` | The application version (e.g. `22.0.0`, `26.4.1`).                                                                                                                                                                                                                                                                           |

The plugin **detects** the last two at runtime and **declares** the first two. It never
assumes a UXP runtime version, and it never sniffs a host version to decide behaviour —
capability detection is done by feature presence (see `docs/ARCHITECTURE.md` §2).

---

## 2. Declared contract

```jsonc
// manifest.json — modern build, Photoshop 24.4+
{
  "manifestVersion": 4,
  "host": { "app": "PS", "minVersion": "24.4", "data": { "apiVersion": 2 } },
  "entrypoints": [{ "type": "panel", "id": "ripperfastcustom.main", "main": "index.html" }],
  "requiredPermissions": { "localFileSystem": "request" }, // durable production profiles — see ADR-0013
}

// manifest-legacy.json — legacy build, Photoshop 22.0–24.3
{
  "manifestVersion": 4,
  "host": { "app": "PS", "minVersion": "22.0", "maxVersion": "24.3", "data": { "apiVersion": 1 } },
  "entrypoints": [{ "type": "panel", "id": "ripperfastcustom.main", "main": "index.html" }],
  "requiredPermissions": { "localFileSystem": "request" },
}
```

- **Two builds, one source, one plugin id, disjoint host ranges** (`docs/adr/0012`). The
  modern build declares API 2 because `executeAsModal` and the Imaging API require it; the
  legacy build declares API 1 and reports that flow as unavailable with the missing capability.
- **Minimum host:** Adobe Photoshop **22.0** through the legacy build; the modern build starts
  at **24.4**.
- **API 2 is required for the pixel flow, not for the shell.** Profiles, Dashboard and i18n work
  on both builds; only the modal pixel path is gated by the declared API version.
- **No C++ / native dependencies.** The plugin is HTML + CSS + JavaScript only.
- **One declared permission:** `localFileSystem: "request"`, used for production-profile
  storage (`getDataFolder()`) and the profile import/export pickers. Nothing requests
  `network`, `clipboard` or any other capability. Both values are enforced by
  `src/validation/manifest.ts` and its tests.
- **The legacy range is deferred, not verified** — see §4.

---

## 3. Status of each claim

### Verified in this environment (Linux, no Photoshop)

| Claim                                                       | Evidence                                                                   |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| Manifest is valid for the v4 contract                       | `tests/compatibility/manifest.test.ts` — 17 assertions                     |
| TypeScript compiles in strict mode                          | `npx tsc --noEmit` → 0 errors                                              |
| Lint and formatting are clean                               | `npx eslint .` → 0; `npx prettier --check` on every tracked file → 0       |
| Host-independent behaviour                                  | `npm test` → **952 passed**, 5 skipped; see the note below                 |
| Architecture boundary (only adapters touch the host)        | `tests/compatibility/architecture-boundary.test.ts`                        |
| i18n key parity ES/EN, no hardcoded UI copy                 | `tests/unit/i18n.test.ts`                                                  |
| Capability detection (available / unavailable / unknown)    | `tests/unit/capabilities.test.ts`                                          |
| Version parsing and API-version mapping                     | `tests/unit/version.test.ts`                                               |
| Config validation and defaults                              | `tests/unit/config-validation.test.ts`                                     |
| Application init, mount, offline degradation, locale switch | `tests/unit/bootstrap.test.ts`                                             |
| Profile document, schema gate, serialisation, diagnostics   | `tests/unit/halftone/profiles/`                                            |
| Profile workspace: dirty, conflict, corrupt, import/export  | `tests/unit/halftone-studio/`                                              |
| Halftone Studio DOM surface (levels, channels, preview)     | `tests/unit/halftone-studio/studio-screen.test.ts`                         |
| Profile storage and pickers against fakes                   | `tests/unit/adapters/profileFileSystem.test.ts`, `profileTransfer.test.ts` |
| Build produces an installable `dist/`                       | `npm run build` → IIFE bundle + inlined theme + manifest                   |

Measured with `npx vitest run --no-file-parallelism`: 67 test files passed, 2 skipped, and one
file failed — `tests/compatibility/architecture-boundary.test.ts`, on a local uncommitted work in
progress that is not part of any commit here. A clean checkout of `HEAD` has no such failure.

### Verified in Photoshop 26.4.1 (Windows, UXP 8.1.1, API 2)

Reported by the operator after exercising the plugin on the modern build (which contains
`a9566f5`). Only these claims are proven. Anything absent from this table is still an
expectation, not a measurement.

| Verified claim                                               | Evidence                                                                 |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| The modern build loads and renders inside Photoshop          | The panel was operated in a docked panel (380 × 720) on 26.4.1           |
| The declared API 2 DOM is live                               | The run reported API 2, and the Dashboard read a document through it     |
| `require('uxp')` and `require('photoshop')` resolve          | Storage read/wrote profiles, and the Dashboard read the active document  |
| Dashboard reads a real document                              | **1249 × 700 px at 72 ppi**                                              |
| Language switch ES ↔ EN inside Photoshop, no restart         | Switched from Settings and the UI changed language in place              |
| Profile JSON import with a free id lands as an unsaved draft | Imported an exported profile under a free id                             |
| Profile JSON import with a taken id also lands as a draft    | Imported the same profile again while `profile-1` was stored             |
| A colliding import id is reassigned to a free one            | `profile-2`, `profile-3`, `profile-4` on repeated imports of `profile-1` |
| An imported profile saves                                    | Every reassigned draft reached `Guardado`                                |
| The stored profile survives an import                        | `profile-1` stayed listed and unchanged after the imports                |
| The transfer panel closes after a successful import          | It closed after both the free-id and the colliding-id import             |
| Profiles persist across a panel close-and-reopen             | A stored profile was still listed after closing and reopening the panel  |
| Export through the UXP file picker                           | A profile was exported to a file with the system picker                  |

### Still pending — requires a real Photoshop host

The integration file below is **declared as skipped tests**, not as passing ones:
`tests/integration/photoshop-host.integration.test.ts` (`describe.skip`, 4 cases). The manual
checks above were performed by hand; that file was never un-skipped or executed.

| Pending item                                           | Status                                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| `tests/integration/photoshop-host.integration.test.ts` | Still skipped; nothing in it has run                                   |
| Import through the UXP file picker                     | Import was verified by pasted JSON; the import picker was not reported |
| Photoshop 22.0 – 24.3 (legacy build, API 1)            | **Deferred** — no host in that range has run it (see §4)               |
| `executeAsModal` on the legacy build                   | Deferred with that range; the modern build's modal path is unexercised |
| `imaging.getPixels` / `putPixels` on real documents    | No pixel flow has been run against a real document                     |
| Any Photoshop other than 26.4.1                        | 22.x, 23.x, 24.x and 25.x are untested                                 |

### Environment limitations on this machine

| Limitation                           | Consequence                                  |
| ------------------------------------ | -------------------------------------------- |
| Ubuntu 25.10 **aarch64**             | No Photoshop, no UXP Developer Tool, no Wine |
| No `uxp` CLI installed               | Plugin loading cannot be scripted here       |
| No Adobe account / license available | Cannot obtain Photoshop                      |

---

## 4. Version support matrix

| Photoshop   | UXP runtime | Build / API    | Expected result          | Status                                     |
| ----------- | ----------- | -------------- | ------------------------ | ------------------------------------------ |
| 22.0 – 22.x | uxp-5.x     | legacy · API 1 | loads                    | **deferred** — not validated, not blocking |
| 23.x – 24.3 | uxp-5.x/6.x | legacy · API 1 | loads                    | **deferred** — not validated, not blocking |
| 24.4 – 26.x | uxp-8.x     | modern · API 2 | loads, full v2 DOM       | **verified: 26.4.1** (UXP 8.1.1)           |
| < 22.0      | —           | —              | rejected by `minVersion` | pending (manifest gate)                    |

Photoshop **26.4.1** with UXP **8.1.1** on the modern build is the only measured row. The
22.0–24.3 range is **deferred by decision**: no host in that range has run the legacy build, and
the deferral does not block the engines or the feature modules. The legacy manifest still ships
and stays covered by `tests/compatibility/manifest.test.ts`; nothing in that range is claimed as
working until someone runs it.

No 22.x, 23.x, 24.x or 25.x host has run either build.

---

## 5. Operating system matrix

| Task                                | Windows               | macOS         | Linux                    |
| ----------------------------------- | --------------------- | ------------- | ------------------------ |
| Develop, test, build (`npm run …`)  | ✅                    | ✅            | ✅ (verified here)       |
| Load plugin with UXP Developer Tool | ✅ verified on 26.4.1 | not exercised | ❌ not available         |
| Run Photoshop                       | ✅ verified on 26.4.1 | not exercised | ❌ not available         |
| Run Wine + Photoshop                | —                     | —             | ❌ not used, unsupported |

**Conclusion:** development and CI run anywhere Node runs; the plugin can only be _loaded_
on Windows or macOS with Photoshop installed, and loading has been measured on Windows only.
Nothing in this repository depends on the OS at build time.

---

## 6. How to verify compatibility yourself

On a Windows machine with Photoshop 24.4+ (modern build) or 22.0–24.3 (legacy build):

```bash
npm run package          # check + build → dist/ and dist-legacy/
```

1. Open **UXP Developer Tool** → **Add Plugin…** → select `dist/` (or `dist-legacy/`).
2. Press **Load** and open Photoshop.
3. Confirm the panel appears under **Plugins → RipperFastCustom**.
4. Open a document and confirm the Dashboard reports its dimensions and resolution.
5. Switch the language in **Settings** and confirm it changes without reloading.
6. Create a profile, close the panel, reopen it, and confirm the profile is still listed.
7. Export a profile through the file picker and import it back.

Steps 1–7 were completed on **26.4.1** with the modern build (see §3). Step 7's import half was
done by pasting JSON, not through the picker.

Record the Photoshop version used and the observed result in `docs/ROADMAP.md`.
