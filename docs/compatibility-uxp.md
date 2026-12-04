# UXP compatibility from Photoshop 22.0

This document records what the UXP platform officially supports for running one
plugin across Photoshop 22.0 (2021) and later, and the staged architecture this
repository adopts because of it. Every claim is tagged with the source that
supports it.

Legend: **Verified** — stated by Adobe documentation. **Derived** — follows from
verified facts by construction. **Unverified** — not documented; never relied on
silently.

---

## 1. Verified platform facts

### V1 — One manifest per plugin package

The manifest lives at the root of the plugin folder and must be named
`manifest.json`. `host` accepts a `HostDefinition` or an array of them, but an
array **can only be used during development**; a marketplace submission needs a
single definition.

Source: [UXP Manifest v4](https://developer.adobe.com/photoshop/uxp/2022/guides/uxp_guide/uxp-misc/manifest-v4/)

### V2 — `apiVersion` is a single, static value

`apiVersion` is one number in the manifest. It is optional, and its default
depends on the declared minimum host version:

- `minVersion` below `23.0.0` → `apiVersion` **1**, unless the plugin specifies
  otherwise;
- `minVersion` `23.0.0` or greater → `apiVersion` **2**, unless the plugin
  specifies otherwise.

`apiVersion: 2` selects the modal JavaScript paradigm; `apiVersion: 1` selects
the original Photoshop 2021 implementation. Adobe states that with the
introduction of `apiVersion: 2` the original implementation is **formally
deprecated** and support for `apiVersion: 1` **will be removed in a future major
update**.

Sources:
[Photoshop specific manifest properties](https://developer.adobe.com/photoshop/uxp/2022/guides/uxp_guide/uxp-misc/manifest-v4/photoshop-manifest/),
[UXP manifest v4 — host](https://developer.adobe.com/photoshop/uxp/2022/guides/uxp_guide/uxp-misc/manifest-v4/)

### V3 — `executeAsModal` requires `apiVersion` 2

`executeAsModal` has a documented minimum version of **22.5**, and — verbatim —
_"ExecuteAsModal is only available to plugin that is using apiVersion 2 or
higher."_ The modal scope is what makes `apiVersion: 2` different in kind, not
only in degree.

Sources:
[core.executeAsModal](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/photoshopcore/),
[Modal execution](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/executeasmodal/)

> **Correction to D4.** `docs/DECISIONS.md` D4 states that the API v1 DOM
> includes `executeAsModal`. That is not correct: `executeAsModal` requires
> `apiVersion: 2`. D4's separate claim — that declaring v1 is what keeps the
> `22.0.0` floor honest — remains correct.

### V4 — The Imaging API arrives in Photoshop 24.2 / 24.4

The Imaging API (`getPixels`, `putPixels`, `createImageDataFromBuffer`, …) was
introduced as a **beta in Photoshop 24.2 (February 2023)** under
`require("photoshop").imaging_beta`. In **Photoshop 24.4 (April 2023)** the
module name changed to `imaging`; Adobe's changelog still describes that step as
_"moving out of Prerelease"_ and **"available in the Beta build"**, so 24.4 is
where the member name appears, not a claim that every 24.4 install exposes it.

That is why this repository treats `imaging` as a **detected member**, never as
a version entitlement: presence is the only thing the code relies on.

Source:
[Photoshop changelog](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/changelog/),
[Imaging API](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/imaging/)

### V5 — Imaging API shape and limits

- `getPixels({documentID?, layerID?, historyStateID?, sourceBounds?, targetSize?, colorSpace?, colorProfile?, componentSize?, applyAlpha?})`
  returns `{ imageData, sourceBounds, level }`.
- `imageData.colorSpace` is one of `"RGB"`, `"Grayscale"`, `"Lab"`; requesting a
  different `colorSpace` than the source makes Photoshop convert through the
  working profile.
- `imageData.componentSize` is `8`, `16` or `32`; `getData({chunky?, fullRange?})`
  returns `Uint8Array | Uint16Array | Float32Array`.
- `PhotoshopImageData` must be released with `dispose()`.
- `putPixels({layerID (required), imageData, replace?, targetBounds?, commandName?})`
  writes into an existing **pixel layer**.

Source: [Imaging API](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/media/imaging/)

### V6 — Document creation and layers

`app.createDocument({width, height, resolution, mode, depth, name, fill, profile})`
and `document.createLayer(kind?, options?)` are documented from **22.5**.

Sources:
[createDocument](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/classes/photoshop/),
[DocumentCreateOptions](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/objects/createoptions/documentcreateoptions/),
[Document.createLayer](https://developer.adobe.com/photoshop/uxp/2022/ps-reference/classes/document/)

### V7 — `host.maxVersion` exists

`HostDefinition` accepts `maxVersion` alongside `minVersion`, with the same
`x.y` formatting.

Source: [UXP manifest v4 — HostDefinition](https://developer.adobe.com/photoshop/uxp/2022/guides/uxp_guide/uxp-misc/manifest-v4/)

### V8 — Marketplace versioning carries an app range per version

- _"A UXP listing can have multiple Versions available to users simultaneously,
  while ZXP listings only offer the latest Version."_ (Glossary — verified)
- The portal's "Manage All Versions" table shows, per version, _"app min and max
  version"_. (Verified)
- The portal asks, per uploaded package, for "versions of Adobe products that
  your app supports", and rejects malformed ranges. (Verified)
- **Constraint:** `host.minVersion` and `host.maxVersion` must be submitted in
  `a.b` format (two segments). (Verified)

Sources:
[Glossary](https://developer.adobe.com/developer-distribution/creative-cloud/docs/guides/glossary),
[Getting started — Versions](https://developer.adobe.com/developer-distribution/creative-cloud/docs/guides/getting-started),
[FAQ — UXP manifest notes](https://developer.adobe.com/developer-distribution/creative-cloud/docs/guides/faq)

### V9 — Direct distribution is a file hand-off

A `.ccx` is a zip of the plugin folder renamed; installing it is
double-click → Creative Cloud install, or UPIA in restricted environments. The
developer chooses which file to hand out.

Sources:
[Options for distribution](https://developer.adobe.com/photoshop/uxp/2022/guides/distribution/distribution-options/),
[Packaging your plugin](https://developer.adobe.com/photoshop/uxp/2022/guides/distribution/packaging-your-plugin/),
[FAQ — offline / restricted installs](https://developer.adobe.com/developer-distribution/creative-cloud/docs/guides/faq)

---

## 2. What follows

### D1 — One manifest cannot cover 22.0 and the imaging flow (Derived)

`apiVersion` is static (V2) and `executeAsModal` requires `apiVersion: 2` (V3),
while the hosts from 22.0 to 22.4 have no modal implementation at all (V2). The
Imaging API only exists from 24.2 (V4). A single manifest therefore cannot be
simultaneously:

- honest about supporting 22.0, and
- able to run modal execution and pixel I/O.

### D2 — Staged compatibility needs at least two packages (Derived)

Because `apiVersion` cannot vary at runtime (V2) and `host` cannot be an array in
distribution (V1), the only supported way to differ by host version is to ship
different **versions** of the same listing, each with its own manifest and app
range (V7, V8).

### D3 — The plugin id must stay identical (Derived)

Different plugin ids would produce two listings, two panel entries and a
duplicated product. The staged builds therefore keep the same `id`, the same
code, and the same engine; **only the manifest differs**.

### D4 — Runtime detection stays authoritative (Derived)

Because a build can be installed on a host newer than its floor, and because
Adobe recommends feature detection over version sniffing, every capability the
halftone flow needs is decided by member presence at runtime. The manifest
declares a floor; it never grants a capability.

---

## 3. Unverified behaviour (never relied on)

### U1 — `apiVersion: 2` declared with a `minVersion` below 23.0

Adobe says a plugin with `minVersion` below 23.0.0 gets `apiVersion` 1 _"unless
the plugin specifies otherwise"_, but does not document what a host from 22.0 to
22.4 does when it is told otherwise. Those hosts have no `core.executeAsModal`
and no modal scope, so the only safe reading is that such a combination cannot
deliver modal behaviour, and its load behaviour is undefined.

**Consequence:** this repository never ships that combination.

### U2 — Which version Creative Cloud installs when several are compatible

The portal stores a per-version app range and allows several published versions
at once (V8), which is the official basis for staged delivery, but the resolver
rule ("highest compatible version") is not stated in the documentation.

**Consequence:** the ranges are made **disjoint** so the choice is not a
decision the resolver has to make, and direct `.ccx` distribution — where the
developer picks the file — is verified without depending on the resolver at all
(V9).

### U3 — `imaging` availability under `apiVersion: 1`

The Imaging API documentation does not restate the `apiVersion` gate that
`executeAsModal` has. The detection code treats `imaging` as available only when
the member exists, and the flow requires the member; it never assumes the gate
either way.

---

## 4. Adopted architecture: one source, two staged builds

```
                    ┌─────────────────────────────┐
                    │  src/  (single codebase)    │
                    │  ui · app · adapters ·      │
                    │  engines/halftone (pure)    │
                    └──────────────┬──────────────┘
                                   │ same bundle
              ┌────────────────────┴────────────────────┐
              │                                         │
   ┌──────────▼───────────┐                 ┌───────────▼──────────┐
   │ legacy manifest      │                 │ modern manifest      │
   │ apiVersion 1         │                 │ apiVersion 2         │
   │ minVersion 22.0      │                 │ minVersion 24.4      │
   │ maxVersion 24.3      │                 │                      │
   └──────────┬───────────┘                 └───────────┬──────────┘
              │                                         │
   Photoshop 2021 – 2024.3                  Photoshop 24.4 and later
   panel, dashboard, diagnostics,           everything above, plus the
   capability report. Halftone flow         real halftone flow: read the
   reports *unavailable* with the           composite through imaging,
   exact missing capability. No             screen it, write channels back
   simulation.                              to a new document.
```

### Why the split is at 24.4

24.4 is the first release that exposes the `imaging` module name (V4). Splitting
at 22.5 would create a third variant that gains modal execution but still cannot
reach pixels, so it would add a package and a test matrix without adding a
capability. Because `imaging` is still detected rather than assumed (U3), a 24.4
host that lacks it degrades exactly like a legacy host: the flow reports the
missing member instead of pretending.

### Why `maxVersion: 24.3` on the legacy build

Disjoint ranges remove the reliance on U2: a 24.3 host can only match the legacy
build, a 24.4 host can only match the modern build.

### Installed builds replace, they do not coexist

Both packages carry the same `id`, so Creative Cloud treats them as one plugin:
installing one replaces the other. There is no state in which a user runs both at
once, which is intended — the point of the shared id is one product, one panel,
one marketplace listing (D3). For direct `.ccx` hand-off the consequence is
operational: the developer must give a user the file matching their Photoshop
version, because installing the wrong one leaves them with a build whose manifest
range excludes their host.

### What is _not_ duplicated

| Concern                               | Shared                                          |
| ------------------------------------- | ----------------------------------------------- |
| AM engine (`src/engines/halftone`)    | yes — one implementation                        |
| Application orchestration (`src/app`) | yes                                             |
| UI, i18n, theme                       | yes                                             |
| Host adapters                         | yes — detection-based, no variant-specific code |
| Business rules, validation            | yes                                             |
| Manifest                              | **no** — the one deliberate difference          |

### Numeric format

Both manifests write `minVersion`/`maxVersion` as `a.b` (`22.0`, `24.3`,
`24.4`), which is valid for UXP (V1) and required by the marketplace (V8). The
Maven-style `a.b.c` form is accepted by UXP but rejected at marketplace upload.

---

## 5. Rejected alternative: `apiVersion: 1` plus `batchPlay` file I/O

A single package could keep `apiVersion: 1` on every host and perform pixel I/O
through `batchPlay` (save/open a document through a temporary TIFF file), since
`batchPlay` exists at v1 and needs no modal scope. That would make the flow
reachable on 22.0 with one manifest.

Rejected because:

- the permission argument has since changed: this build already declares
  `requiredPermissions.localFileSystem: "request"` for durable production
  profiles (`docs/adr/0013`), so `batchPlay` file I/O no longer adds the consent prompt that
  D6 once avoided. The rejection does **not** rest on permissions any more;
- it needs a hand-written TIFF encoder/decoder in the plugin, a second binary
  format to keep correct across 8/16-bit, and a large new failure surface;
- it round-trips full rasters through disk, which is slower and worse for large
  canvases than `imaging`;
- it buys flow support on 22.0–24.3 — hosts Adobe has already deprecated for
  plugin isolation — at the cost of the whole product's reliability.

It remains the documented fallback **only** if the product later requires the
flow itself on 22.0. It is not implemented pre-emptively.

---

## 6. What still requires a real Photoshop host

This repository's CI runs no Photoshop. The following are implemented and
covered by contract tests with a fake host, but are **not** validated against a
real application, and must not be reported as such:

1. `apiVersion` 1 and 2 load behaviour on 22.0 / 22.5 / 24.3 / 24.4 — API 2 is
   verified on **26.4.1** only; the 22.0–24.3 range is deferred.
2. `imaging.getPixels` on an RGB, a grayscale, a 16-bit and a CMYK document.
3. `imaging.putPixels` into a freshly created pixel layer.
4. Which version Creative Cloud picks from disjoint published ranges (U2).
5. Panel layout and repaint behaviour while a screening run is in progress.

---

## 7. Publishing checklist (when the time comes)

1. Bump `version` in the source manifest; both builds must carry the same
   product version.
2. Package `dist/` (modern) and `dist-legacy/` (legacy) as two `.ccx` files.
3. Upload both as versions of the **same listing**, with matching app ranges
   `22.0 – 24.3` and `24.4 – *`.
4. Confirm the portal accepted `a.b` ranges and shows both versions as
   simultaneously available.
5. Verify on real hosts: 22.0 installs legacy, 24.4+ installs modern, and each
   reports its capabilities accurately.

---

## 8. Host validation protocol (manual, not yet executed)

This protocol is the only route from `Pending` to `Host` in
`docs/COMPATIBILITY.md` §7. It is manual by design: CI runs no Photoshop, and a
fake host cannot answer any question below. Target environment: **Photoshop
26.4.1, Windows 11, UXP 8.1.1, `apiVersion: 2`**. Record, for every run, the
Photoshop build, the plugin build, the document mode and depth, and the exact
member invoked.

Rules that apply to every test:

- Run inside `core.executeAsModal` in a **copy** of the document, never the
  original.
- Capture the exact object shape (`components`, `componentSize`, `pixelFormat`,
  `hasAlpha`, `colorSpace`, `sourceBounds`) before judging a result.
- A test passes only when the observed result matches the expected result. A
  crash, a silent no-op, or an exception counts as a failure, not as "pending".
- Dispose every `PhotoshopImageData` and delete every temporary document and
  layer in the same run.

### T1 — RGB composite read, 8-bit

- **Preparation**: an RGB/8 document with a known gradient and one transparent
  region.
- **Action**: `imaging.getPixels({ sourceBounds: {left,top,right,bottom} })` with
  no `layerID`.
- **Expected**: composite pixels; `components: 3` (or 4 with alpha);
  `componentSize: 8`; `pixelFormat` matches; `sourceBounds` equals the request
  when the region is fully covered.
- **Evidence**: returned metadata, a sampled row, and the buffer length.
- **Success**: buffer length equals `width × height × components` and a sampled
  value matches the known gradient.
- **Failure**: metadata mismatch, wrong length, or an exception.
- **Risks**: colour-management conversion changes values without warning.

### T2 — RGB composite read, 16-bit

- **Preparation**: the same image at 16-bit.
- **Action**: the same call, plus `componentSize: -1` and `componentSize: 16`.
- **Expected**: `componentSize` reflects the source or the request; values use
  the reduced `[0..32768]` range by default.
- **Evidence**: `componentSize`, `getData({ fullRange })` on both settings, and a
  sampled value against the known 16-bit source.
- **Success**: the two settings agree where they should, and the sample matches.
- **Failure**: the depth is silently down-converted.
- **Risks**: `fullRange` changes the numeric meaning of the same bytes.

### T3 — Grayscale composite read, 8-bit

- **Preparation**: a Gray/8 document.
- **Action**: `getPixels` with `colorSpace: "Grayscale"`.
- **Expected**: `components: 1`, `pixelFormat: "Grayscale"`.
- **Evidence**: metadata and a sampled row.
- **Success**: single component and expected values.
- **Failure**: three components returned, or a conversion to RGB is implied.
- **Risks**: an implicit conversion hides a mode mismatch.

### T4 — Grayscale composite read, 16-bit

- **Preparation**: a Gray/16 document.
- **Action**: `getPixels` with `componentSize: 16`.
- **Expected**: one 16-bit component per pixel.
- **Evidence**: `componentSize`, buffer length, sampled value.
- **Success**: length is `width × height` and values match.
- **Failure**: length mismatch.
- **Risks**: reduced-range interpretation is mistaken for full range.

### T5 — Read with alpha

- **Preparation**: an RGBA document with a soft-edged transparent region.
- **Action**: `getPixels` twice — without `applyAlpha` and with
  `applyAlpha: true`.
- **Expected**: without the flag, `hasAlpha: true` and `components: 4`; with the
  flag, `hasAlpha: false`, `components: 3`, and the transparent region is matted
  on white.
- **Evidence**: both metadata sets and the same pixel sampled in both runs.
- **Success**: the matte matches an independently computed
  `a·c + (1−a)·255` within one unit.
- **Failure**: the flag is ignored, alpha remains, or the matte does not match.
- **Risks**: straight versus premultiplied alpha is **not documented**; this test
  is what decides it. If neither convention matches, the adapter must reject the
  layout rather than guess.

### T6 — Trimmed `sourceBounds`

- **Preparation**: a document where the requested rectangle extends beyond the
  pixel-bearing region.
- **Action**: `getPixels` with the oversized `sourceBounds`.
- **Expected**: the returned `sourceBounds` is the trimmed region, not the
  request.
- **Evidence**: requested versus returned bounds and the buffer length.
- **Success**: length equals the trimmed region's `width × height × components`.
- **Failure**: the request is echoed while the buffer is smaller, or the buffer
  is padded.
- **Risks**: treating a trimmed read as a full-canvas read misplaces every
  subsequent write.

### T7 — Temporary pixel layer creation

- **Preparation**: an RGB/8 document.
- **Action**: `document.createPixelLayer({ name })` inside the modal scope.
- **Expected**: a pixel layer exists, has an `id`, and is empty.
- **Evidence**: layer `id`, `kind`, `bounds`.
- **Success**: the layer is addressable by `layerID`.
- **Failure**: creation throws, or the returned layer has no usable `id`.
- **Risks**: the layer is created but not active, so a later `putPixels` targets
  the wrong layer.

### T8 — Coverage write into a pixel layer

- **Preparation**: the layer from T7 and a known grayscale ramp.
- **Action**: `createImageDataFromBuffer(buffer, { width, height, components: 1,
colorSpace: "Grayscale" })`, then `putPixels({ layerID, imageData })`.
- **Expected**: the layer holds the ramp; a `getPixels` read-back is identical.
- **Evidence**: read-back hash versus the input buffer hash.
- **Success**: hashes match at source depth.
- **Failure**: values are shifted, clipped, or colour-managed.
- **Risks**: a grayscale buffer written into an RGB layer may be converted; if it
  is, write R=G=B instead and record the difference.

### T9 — Alpha channel creation

- **Preparation**: an RGB document.
- **Action**: `document.channels.add()`.
- **Expected**: a new channel exists with a name and a `kind`.
- **Evidence**: `channels.length`, the new channel's `name`, `kind`, `visible`.
- **Success**: the channel is addressable and removable.
- **Failure**: the channel is not created, or `kind` is unreadable.
- **Risks**: `add()` is documented as an alpha channel; it may not be a spot
  channel.

### T10 — Spot channel creation and configuration

- **Preparation**: the channel from T9.
- **Action**: set `kind = ChannelType.SPOTCOLOR`, `color` (a `SolidColor`),
  `name`, `opacity`.
- **Expected**: the channel behaves as a spot channel and its colour survives a
  save and reopen.
- **Evidence**: the channel properties before and after save/reopen; the
  Photoshop Channels panel state.
- **Success**: `kind` reads back as `SPOTCOLOR` and the colour persists.
- **Failure**: `kind` reverts, or the colour is lost.
- **Risks**: an alpha channel may not convert into a functional spot channel.
  This is the single most important test in the protocol.

### T11 — Coverage transfer into a channel

- **Preparation**: the layer from T8 and the channel from T10.
- **Action**: `document.calculations({ source1: { document, layer, channel:
CalculationsChannel.GRAY }, result: CalculationsResult.NEWCHANNEL })`. Then
  inspect the produced channel, and separately try `selection.saveTo(channel)`
  after loading a selection from the layer.
- **Expected**: either the produced channel carries the ramp, or the route is
  recorded as non-functional. The selection route is expected to fail as a
  coverage transfer because `load` uses transparency.
- **Evidence**: the produced channel's histogram against the input ramp
  histogram; the `selection.load` result on a partially transparent layer.
- **Success**: histogram match within the depth's quantisation; otherwise the
  route is rejected with evidence.
- **Failure**: a plausible-looking but wrong tonal distribution, which is worse
  than a clean failure.
- **Risks**: `calculations` may blend rather than copy; the default blend mode is
  `MULTIPLY`. Record the blend mode actually required.

### T12 — Controlled temporary cleanup

- **Preparation**: the temporary layer and any temporary document from T7–T11.
- **Action**: remove the layer, remove the channel, close the temporary document
  without saving.
- **Expected**: the original document is byte-identical to its pre-run state; no
  orphan channel or layer remains.
- **Evidence**: document state hash before and after; layer and channel counts.
- **Success**: counts and hash restored.
- **Failure**: any residue.
- **Risks**: `executeAsModal` is not transactional on its own; a partial failure
  leaves state behind.

### T13 — Native Bitmap halftone screen

- **Preparation**: a copy of a grayscale document. A colour document must first
  pass through `GRAYSCALE` — record that step explicitly.
- **Action**: `changeMode(ChangeMode.BITMAP, { method: HALFTONESCREEN, frequency,
angle, shape, resolution })`.
- **Expected**: the document becomes bitmap with a screen at the requested
  parameters.
- **Evidence**: resulting mode, depth, and a crop of the screen; whether the
  original colour data is recoverable via history.
- **Success**: the screen appears at the requested frequency and angle.
- **Failure**: a throw, a silent different method, or destruction of the colour
  document without a recorded step.
- **Risks**: destructive and irreversible outside history.

### T14 — Engine raster versus native screen

- **Preparation**: the same source, frequency, angle and shape on both sides.
- **Action**: render the engine raster and the native `HALFTONESCREEN` result;
  compare dot centres and coverage per cell.
- **Expected**: a stated, measured difference. Equivalence is not assumed.
- **Evidence**: per-cell coverage difference distribution and a visual crop.
- **Success**: a documented, bounded difference with its cause.
- **Failure**: an unbounded or unexplained divergence, which forbids any
  equivalence claim.
- **Risks**: different rasterisation of the same nominal parameters, which is
  exactly what the comparison exists to find.

### T15 — Save and reopen the output

- **Preparation**: the output document from the chosen route.
- **Action**: save as PSD, close, reopen.
- **Expected**: channels, names, colours and pixel values survive.
- **Evidence**: pre-save and post-reopen hashes of each channel and layer.
- **Success**: hashes match.
- **Failure**: channel kind, colour or coverage is lost on round trip.
- **Risks**: a spot channel may flatten or reorder; a bitmap document may not
  reopen in the expected mode.

**Not covered here.** Legacy 22.0–24.3 behaviour is a separate protocol, run on
those builds, and nothing in this section is claimed for them. The currently
skipped `tests/integration/photoshop-host.integration.test.ts` stays skipped
until this protocol produces evidence; no CI run substitutes for it.
