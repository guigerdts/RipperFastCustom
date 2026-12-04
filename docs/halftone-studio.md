# Halftone Studio

The Halftone Studio is the first functional feature screen in the plugin. It manages
**production profiles** — the declarative description of how one halftone job is screened —
through three levels that all read and write the same `ProductionProfileDocument`.

Status: **available**. The profile contract, storage and screen are implemented and covered by
host-independent tests. The profile round trip was verified on Photoshop 26.4.1, including
persistence across a panel close-and-reopen and export through the file picker; only the import
picker and the deferred legacy range are unverified. See
[Verification status](#verification-status). Everything below is behaviour observed in this
repository unless that section says otherwise.

Code:

| Area              | Location                                                            |
| ----------------- | ------------------------------------------------------------------- |
| Screen and parts  | `src/ui/screens/halftone-studio/`                                   |
| Editing state     | `src/modules/halftone-studio/workspace.ts`                          |
| Document contract | `src/modules/halftone-studio/profiles/`                             |
| UXP file port     | `src/adapters/photoshop/profileFileSystem.ts`                       |
| UXP import/export | `src/adapters/photoshop/profileTransfer.ts`                         |
| Localised labels  | `src/modules/halftone-studio/profiles/issue-labels.ts`, `src/i18n/` |

---

## 1. Three levels, one document

Switching levels never copies, converts or re-validates the document. The level is a view; the
draft is shared.

| Level          | Purpose                              | Can edit                                                                                                                                                                  |
| -------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Basic**      | Print a job with an existing profile | nothing — read-only summary of name, id, version, process, DPI, inks, LPI, angle, dot shape, validation status                                                            |
| **Advanced**   | Adjust what changes per job or press | profile name and description; per-ink name, data kind, display colour, LPI, angle, dot shape; add and remove inks                                                         |
| **Production** | Codify a repeatable process          | identity (`id` only while new, `version`, `processKind`), output DPI and allowed resolutions, cell and sample constraints, separation mode with its channel map or matrix |

Basic cannot change screening parameters. That is a contract, not a styling choice: it is the
level an operator uses when the job is already defined.

## 2. Profile management

| Action    | Behaviour                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| List      | Every stored profile plus every unreadable file, which stays visible as a problem                                        |
| Open      | Refused while the current draft is dirty; the operator saves or discards first                                           |
| Create    | Starts from a minimal valid blank document; the id is suggested and editable until saved                                 |
| Edit      | Applies immutable document updaters; nothing is written until Save                                                       |
| Duplicate | Copies the stored document under a free id, never overwriting                                                            |
| Delete    | Two-step inline confirmation; refused while the draft is dirty                                                           |
| Import    | Parses JSON and lands it as an **unsaved draft**; a stored id is reassigned to a free one, so an import never overwrites |
| Export    | Canonical serialisation, shown in a text area and offered to the host file picker                                        |

Safeguards that are enforced in the workspace, not in the screen:

- **No silent overwrite.** A taken id returns `conflict` on save; the stored file is untouched. An
  import that arrives with a stored id is reassigned to a free one before it lands as a draft, and
  the reassignment is reported with both ids, so the imported document keeps every field except its
  identity.
- **No save with errors.** `save()` refuses while `hasProfileErrors(issues)` is true.
- **Dirty state is derived**, by comparing the canonical serialisation of the draft with the
  stored document. Reverting an edit clears the flag; no clock or counter is involved.
- **Invalid profiles are visible, not hidden.** A stored document that fails validation stays
  listed and openable, and its diagnostics render like any other.
- **`schemaVersion` is preserved** through parse and serialisation; migration is the explicit
  chain in `profiles/schema.ts`, never a guess.
- **No user-supplied hash is trusted.** The engine adapter computes the canonical hash itself.

## 3. Diagnostics

The screen renders the existing `ProfileIssue[]` from the profile validation registry. It never
re-validates and never changes severity.

Each diagnostic shows its severity badge, stable code, localised message, document path and
structured details. Selecting a diagnostic switches to the level that owns its path and focuses
the matching field when one exists:

| Path prefix                    | Level      |
| ------------------------------ | ---------- |
| `channels[...]`                | Advanced   |
| `metadata.`                    | Advanced   |
| `separation.`                  | Production |
| `output.`                      | Production |
| `constraints.`                 | Production |
| `id`, `version`, `processKind` | Production |

Errors block saving; warnings inform. Codes are mapped to translation keys in
`profiles/issue-labels.ts`, and ES/EN dictionaries stay in parity (pinned by
`tests/unit/i18n.test.ts`).

## 4. Ink channels

A channel is one independent ink, not a CMYK slot:

- colour sample (presentational only),
- free ink name,
- data kind (`tone` or `mask`),
- screening LPI, angle and dot shape,
- per-channel status derived from the diagnostics under `channels[i].`.

Nothing assumes four channels. Spot inks and custom separations are representable, and duplicate
ink names are reported by validation rather than silently deduplicated.

## 5. Persistence

Storage is layered so each piece is testable on its own:

```
UI (Halftone Studio)
  └─ HalftoneWorkspace            src/modules/halftone-studio/workspace.ts
       └─ ProfileRepository       host-independent
            └─ ProfileFileSystem   read / write / list / remove
                 └─ UXP adapter    src/adapters/photoshop/profileFileSystem.ts
```

- Both manifests declare `requiredPermissions.localFileSystem: "request"`. `"request"` is the
  value that permits the file pickers and the plugin data folder; `"plugin"` would not be
  enough for `getDataFolder()`.
- The store is the folder returned by `uxp.storage.localFileSystem.getDataFolder()`, one JSON
  file per profile named `<id>.json`.
- `localStorage` is not used. Profiles are user assets, not cache; a corrupt or hand-edited file
  must stay visible and recoverable.
- When the host does not expose the module or member, the factory returns `null` and the screen
  reports **session-only storage** instead of pretending a durable store exists. The storage mode
  is shown as a badge and recorded as a diagnostic (`environment.profileStore`).
- A failed write is reported as a `storage` result code, never as success.

Import and export go through `profileTransfer`, which feature-detects each picker per call. If no
picker exists, the panel falls back to a text area and says so.

### Permission and compatibility

`getDataFolder()` is documented as persisting across host-app upgrades. The adapter still
feature-detects every member and awaits both the historical synchronous and the documented
promise shapes, so an older host degrades to session storage rather than throwing.

## 6. Compatibility

| Host                | Manifest                       | Profile management |
| ------------------- | ------------------------------ | ------------------ |
| Photoshop 22.0–24.3 | `manifest-legacy.json`, API v1 | available          |
| Photoshop 24.4+     | `manifest.json`, API v2        | available          |

Profile management does **not** depend on `photoshop.imaging`: reading, editing, saving,
importing and exporting a profile are file-and-document operations. The engine's pixel path is a
separate capability (`HALFTONE_FLOW_REQUIREMENTS`) checked only when a flow needs it.

Capabilities are detected by feature presence, never by comparing host versions.

## 7. What the screen does not do

- **No fake preview.** The preview area is reserved and explicitly states that no result exists
  because the engine has not run over document pixels. It lists the declared separations and
  their screening parameters, then shows the unavailable state.
- **No pixel processing.** Wiring the engine to the screen is out of scope for this ticket; no
  screening run happens from the UI yet.
- **No profile change history.** The contract does not persist it.
- **No ICC separation.** Schema v1 does not carry profile bytes.

## 8. Architecture boundaries

- The UI reads only `AppContext`; it imports neither `photoshop` nor `uxp`.
- `src/modules/halftone-studio/` is host-free; `profiles/` validates and serialises identically in
  a test runner and in the panel.
- The UXP file system and the pickers are adapters. There is one repository, not a second
  persistence layer.
- Engines stay pure.

These are pinned by `tests/compatibility/architecture-boundary.test.ts`.

## 9. Verification status

Verified in this environment (Linux, no Photoshop):

- unit tests for editing, workspace transitions, dirty state, conflicts, corrupt and invalid
  profiles, import/export, diagnostics mapping and i18n parity;
- DOM tests for the three levels, selection, channel rendering, delete confirmation and the
  unavailable preview;
- a fake file system for the repository and the UXP adapter's module graph;
- `npm run check` and `npm run build` (both staged packages).

**Verified on Photoshop 26.4.1 (Windows, UXP 8.1.1)** — the claims are listed in
`docs/COMPATIBILITY.md` §3:

- the panel loads and renders in a docked panel;
- profiles are read and written through the UXP storage adapter;
- JSON import by text lands as a draft, both with a free id and with a taken id;
- a taken id is reassigned (`profile-2`, `profile-3`, `profile-4`) and the draft then saves;
- the stored profile survives the import unchanged;
- the transfer panel closes after a successful import;
- a stored profile is still listed after closing and reopening the panel;
- a profile is exported through the UXP file picker.

**Still pending — requires a real Photoshop host:**

- importing through the UXP file picker (import was verified by pasted JSON);
- the legacy build on 22.0–24.3, which is deferred by decision;
- any host other than 26.4.1.

Persistence is now host-proven for read, write and the close-and-reopen reload. The import picker
is the only adapter path in this screen without host evidence.

---

## 10. Native-first boundary

The screen stays **profile-only**. Under
[`docs/adr/0016`](adr/0016-photoshop-native-first-architecture.md), Photoshop will own the
document, the composite pixels, CMYK conversion, Bitmap mode, the spot/alpha channel container and
export, while the engine owns per-channel screening and the sealed snapshot. That split does not
change this screen's current behaviour:

- the preview stays explicitly **unavailable** until composite pixels are read and written on a
  real host;
- no native call is made from the screen; adapters remain the only host boundary;
- the profile document is unchanged: one document, three levels, host-free validation;
- nothing here claims a native path measured on a host. The open validations are listed in
  [`docs/COMPATIBILITY.md`](COMPATIBILITY.md) §7.

---

## 11. Preview resolution policy (proposed, not implemented)

The preview is a **reduced-resolution run of the same pipeline**, not a second pipeline: the input
gate, separation, tonal chain, geometry, sampling and thresholding are unchanged. Only the
effective output resolution changes.

`resolvePreview(productionDpi, settings)` is the **only authority** for that resolution. It returns
exactly one of three shapes:

| Mode       | Condition                                                        | Resolution                         |
| ---------- | ---------------------------------------------------------------- | ---------------------------------- |
| `disabled` | no settings, or a production DPI the output stage will reject    | `productionDpi`                    |
| `preview`  | divisor mode: integer divisor ≥ 2                                | `productionDpi / divisor`          |
| `preview`  | target-DPI mode: finite, positive, strictly below production DPI | the requested target DPI           |
| `rejected` | anything else                                                    | a typed `preview.invalid_settings` |

Consequences that the screen must honour:

- **Fractional DPI is allowed.** A divisor of 3 at 300 DPI yields 100; a divisor of 7 yields
  `42.857…`. The function does not round the resolution, and no caller may round it on the side.
- **Canvas dimensions, not DPI, are rounded.** `computeCanvas` derives the raster size from
  `input / ppi × dpi` and rounds that result with `roundHalfUp`. The snapshot records the supplied
  `dpi` as given, not the rounded pixel count.
- **The divisor is never adjusted.** If a divisor cannot produce a usable resolution the request is
  rejected; it is not replaced by the nearest valid divisor.
- **A target DPI is a ceiling on resolution, not a memory setting.** It does not and must not be
  used to derive the memory bound; the model in
  [`docs/PERFORMANCE.md`](PERFORMANCE.md) §Preview memory model is separate.

**The preview is still unavailable.** This policy is documented ahead of implementation because the
resolution decision is the part that must not be invented later. Rendering requires a host-measured
read path and a host-measured write path, and neither exists.

---

## 12. Snapshot identity and profile comparison (proposed, not implemented)

The sealed snapshot contains **two different hashes with the same field name**. A comparison that
confuses them will report a stale profile as current, so this section fixes the vocabulary before
any comparison exists.

| Field                                        | Hashes                                                                                                                                                       | Produced by                           |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `snapshot.profile.parameterHash`             | the whole production profile: id, version, process kind, minimums, allowed resolutions, every channel with its screening, TRC and limits, and the separation | `profileParameterHash` in `result.ts` |
| `snapshot.separation.identity.parameterHash` | the separation declaration only: mode and its parameters                                                                                                     | `identityFor` in the profile adapter  |

Rules:

1. **Never interchange them.** The profile hash answers "which profile produced this run". The
   separation hash answers "which separation declaration produced this run". A workspace change to
   one does not invalidate the other.
2. **A comparison is `current` only with evidence.** It requires the captured profile, the profile
   currently selected in the workspace, and a hash computed over the same canonical payload by the
   same canonicalisation. Absent, unvalidated or editable draft profiles compare as **`unknown`**.
   They are never reported as `current`.
3. **One canonicalisation, not two.** Options, in order of preference:
   - **Narrow export** of the existing `profileParameterHash` from the engine — one implementation,
     one payload, no drift. Preferred.
   - **A shared pure module** that both callers import — equivalent, but a larger surface.
   - **Duplicated canonicalisation with an equivalence test** — acceptable only as a last resort,
     and only with a test that fails when the two payloads diverge.
4. **Draft or edited profiles are not identity.** A profile being edited, or one that failed
   validation, has no comparable hash. It is `unknown`, and the UI must say so.
5. **This is not implemented.** No comparison function exists in the repository, and
   `readActiveIdentity()` does not exist. This section is the contract a future implementation must
   satisfy.

The profile hash is computed, never supplied by the user. A user-provided hash would be a claim, not
an identity.
