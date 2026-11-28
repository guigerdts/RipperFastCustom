# `localFileSystem: "request"` for durable production profiles

Production profiles are user assets: an operator edits one, closes the panel, and expects it to
still exist. v0.1.0 shipped `requiredPermissions: {}` because nothing touched the disk
(`docs/DECISIONS.md` D6). The Halftone Studio now persists one JSON file per profile, so the
manifest must declare the exact permission that storage uses.

**Decision.** Both staged manifests declare exactly:

```json
"requiredPermissions": { "localFileSystem": "request" }
```

`"request"` is the documented value that permits the file pickers **and** the plugin data folder
returned by `getDataFolder()`; `"plugin"` covers plugin storage only and is rejected by the
manifest validator for this build. Nothing else is requested — no `network`, `clipboard` or
additional capability.

**Why the plugin data folder.** It is durable across host-app upgrades, one file per profile is
exportable and diff-friendly, and a corrupt or hand-edited profile stays visible instead of
becoming an opaque cache key. `localStorage` remains unused for profile data.

**Consequences.**

- Installing the plugin shows one file-system consent prompt. That is expected: the feature
  actually reads and writes the folder.
- Profile management still works when a host does not expose the module or member: the adapter
  returns `null`, the repository is unavailable, and the screen reports session-only storage. It
  never pretends a durable store exists.
- Profile management does not depend on Imaging; only the pixel flow does.

**Supersedes** `docs/DECISIONS.md` D6's empty permission set.

**Evidence.** `docs/production-profiles.md` §6, `docs/halftone-studio.md` §5,
`src/adapters/photoshop/profileFileSystem.ts`, `src/validation/manifest.ts` and
`tests/compatibility/manifest.test.ts`.
