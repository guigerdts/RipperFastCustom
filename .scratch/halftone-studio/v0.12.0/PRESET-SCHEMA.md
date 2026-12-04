# v0.12.0 — Preset Schema

A preset describes a complete production recipe: preparation → colour → grading →
sharpening → separation → screening → output. It is versioned, strictly validated,
and it references a production profile by id (D12).

Status: **proposal**. No schema, parser, repository or UI exists yet.

---

## 1. Design rules

1. **Fixed shape, optional stages.** Invalid orderings are unexpressible (D11).
2. **Canonical order lives in code**, not in the file. `stages` is an object, never
   an array.
3. **Versioned at two levels**: document `schemaVersion`, plus `stageVersion` per
   stage. A stage can evolve without forcing a whole-document rewrite.
4. **Fail closed.** Unknown version, unknown key, missing required stage, or an
   unresolvable `profileId` aborts. No defaults are substituted.
5. **No external references.** No Nik preset id, no Adobe Look, no filesystem path,
   no URL.
6. **No ICC.** Working space is sRGB (D4).
7. **Reproducible bytes.** Fixed key order, two-space indent — matching the existing
   profile serialiser (`profiles/serialization.ts:1-57`).

---

## 2. Document shape

```json
{
  "schemaVersion": 1,
  "id": "dtf-white-underbase",
  "metadata": {
    "name": "DTF — White Underbase",
    "description": "Standard white underbase for dark garments",
    "createdAt": "2026-12-03T00:00:00.000Z",
    "updatedAt": "2026-12-03T00:00:00.000Z"
  },
  "profileId": "screenprint-55lpi-round",
  "stages": {
    "preparation": {
      "stageVersion": 1,
      "levels": {
        "inputBlack": 0.02,
        "inputWhite": 0.98,
        "gamma": 1.0,
        "outputBlack": 0.0,
        "outputWhite": 1.0
      },
      "curves": null,
      "tonalRange": { "shadowLift": 0.0, "highlightRolloff": 0.0 },
      "selection": null,
      "cleanup": null
    },
    "color": {
      "stageVersion": 1,
      "targetSpace": "srgb",
      "mixer": null,
      "mono": null,
      "balance": { "mode": "none" }
    },
    "grading": null,
    "sharpening": {
      "stageVersion": 1,
      "amount": 0.6,
      "radiusPx": 1.2,
      "threshold": 0.02,
      "edgeProtection": 0.5,
      "haloLimit": 0.08,
      "noiseProtection": true
    },
    "separation": {
      "stageVersion": 1,
      "useProfileChannels": true,
      "whiteInk": {
        "enabled": true,
        "source": "coverage",
        "coverageFloor": 0.05
      },
      "underbase": {
        "enabled": true,
        "mode": "choke",
        "chokePx": 1
      },
      "knockout": { "enabled": true },
      "trc": null,
      "limits": null
    },
    "screening": {
      "stageVersion": 1,
      "useProfileScreening": true,
      "overrides": []
    },
    "output": {
      "stageVersion": 1,
      "mode": "production",
      "previewResolution": { "width": 1024, "height": 1024 }
    }
  }
}
```

---

## 3. Field specification

### 3.1 Top level

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| `schemaVersion` | integer | yes | must equal a supported version; unknown ⇒ reject |
| `id` | string | yes | 1–128 chars, lowercase `[a-z0-9-]`, storage-safe |
| `metadata` | object | yes | see below |
| `profileId` | string | yes | must resolve to an existing, valid profile |
| `stages` | object | yes | fixed keys only |

### 3.2 `metadata`

| Field | Type | Rule |
| --- | --- | --- |
| `name` | string | 1–120 chars |
| `description` | string \| null | ≤ 1000 chars |
| `createdAt` | ISO-8601 string | valid instant |
| `updatedAt` | ISO-8601 string | `≥ createdAt` |

### 3.3 `stages` keys

Exactly: `preparation`, `color`, `grading`, `sharpening`, `separation`,
`screening`, `output`.

- Missing key ⇒ **reject** (unknown intent).
- Extra key ⇒ **reject** (not an extension point).
- `separation`, `screening`, `output` ⇒ **must not be `null`**.
- `preparation`, `color`, `grading`, `sharpening` ⇒ may be `null`.

### 3.4 `preparation`

| Field | Type | Rule |
| --- | --- | --- |
| `stageVersion` | integer | `1` |
| `levels` | object \| null | `0 ≤ inputBlack < inputWhite ≤ 1`; `gamma > 0`; `0 ≤ outputBlack < outputWhite ≤ 1` |
| `curves` | array \| null | monotone control points, strictly increasing `x`, `0 ≤ x,y ≤ 1` |
| `tonalRange` | object \| null | `shadowLift`, `highlightRolloff` in `[0,1]` |
| `selection` | object \| null | `{ space: 'lab'|'hsb', tolerance, feather }`, `tolerance ≥ 0` |
| `cleanup` | object \| null | `{ edge: 'none'|'erode'|'dilate', radiusPx }`, integer radius |

### 3.5 `color`

| Field | Type | Rule |
| --- | --- | --- |
| `stageVersion` | integer | `1` |
| `targetSpace` | string | `'srgb' \| 'lab' \| 'hsb' \| 'lch'` |
| `mixer` | object \| null | square matrix matching channel count |
| `mono` | object \| null | per-band weights + constant; `sum(weights) > 0` |
| `balance` | object | `{ mode: 'none' \| 'grey-world' \| 'white-point' }` |

### 3.6 `grading`

| Field | Type | Rule |
| --- | --- | --- |
| `stageVersion` | integer | `1` |
| `gradient` | object | ordered `stops`, each `{ position ∈ [0,1], color, alpha }` |
| `interpolation` | string | `'srgb' \| 'linear-rgb' \| 'lab'` — **required, no default** |
| `duotone` | object \| null | 2 or 3 colours |
| `gradientMap` | object \| null | luminance → colour |
| `lut` | object \| null | `{ kind: '1d', entries ≤ 65536 }` |

### 3.7 `sharpening`

| Field | Type | Rule |
| --- | --- | --- |
| `stageVersion` | integer | `1` |
| `amount` | number | `≥ 0`; `0` must be a byte-identical no-op |
| `radiusPx` | number | `> 0`, `≤` declared maximum |
| `threshold` | number | `[0,1]` |
| `edgeProtection` | number | `[0,1]` |
| `haloLimit` | number | `[0,1]` |
| `noiseProtection` | boolean | — |

### 3.8 `separation`

| Field | Type | Rule |
| --- | --- | --- |
| `stageVersion` | integer | `1` |
| `useProfileChannels` | boolean | must be `true` in v1 (channels come from the profile) |
| `whiteInk` | object \| null | `{ enabled, source: 'coverage'\|'alpha-derived', coverageFloor ∈ [0,1] }` |
| `underbase` | object \| null | `{ enabled, mode: 'choke'\|'none', chokePx ≥ 0 }` |
| `knockout` | object \| null | `{ enabled }` |
| `trc` | object \| null | per-ink curve overrides |
| `limits` | object \| null | TAC and per-ink maxima |

### 3.9 `screening`

| Field | Type | Rule |
| --- | --- | --- |
| `stageVersion` | integer | `1` |
| `useProfileScreening` | boolean | must be `true` in v1 |
| `overrides` | array | per-channel `{ channelId, lpi?, angle?, dotShape? }` |

`dotShape` domain is exactly `'round' | 'elliptical' | 'square'`. `'fm'` is **not a
valid value** and is rejected as unknown, not silently ignored.

### 3.10 `output`

| Field | Type | Rule |
| --- | --- | --- |
| `stageVersion` | integer | `1` |
| `mode` | string | `'preview' \| 'production'` |
| `previewResolution` | object | `{ width, height }`, positive integers |

---

## 4. Validation pipeline

Validation runs **before** any engine executes, in this order. First failure aborts.

1. **Parse** — JSON shape, no duplicate keys.
2. **Schema version** — `schemaVersion` supported.
3. **Unknown keys** — reject at every level.
4. **Required stages** — `separation`, `screening`, `output` present and non-null.
5. **Stage versions** — each present stage's `stageVersion` supported.
6. **Field ranges** — per §3.
7. **Cross-field** — `inputBlack < inputWhite`, `outputBlack < outputWhite`,
   monotone curves, `previewResolution ≤ production resolution`.
8. **Gradient normalisation** — sort, dedupe, clamp, reject non-finite.
9. **Profile resolution** — `profileId` resolves and the profile itself validates.
10. **Channel coherence** — screening overrides reference existing `channelId`s.

Steps 1–9 are pure. Step 10 requires only the already-resolved profile.

---

## 5. Migration policy

- `schemaVersion` is an integer.
- A migration is an explicit, ordered function `vN → vN+1`.
- Unknown future versions are **rejected**, never best-effort parsed.
- A migration never invents a value that changes output. If a new required field
  has no safe value, migration fails with a typed issue.
- Migrations are pure and table-driven, mirroring the existing profile migration
  chain (`profiles/parse.ts:32-43`).

---

## 6. Explicitly rejected content

| Content | Why |
| --- | --- |
| Stage array instead of object | allows invalid ordering |
| `interpolation` omitted | space must be explicit |
| Absolute paths | not portable, leaks environment |
| URLs | external dependency |
| Nik preset ids / Adobe Look names | proprietary references |
| ICC profile paths | D4 |
| `dotShape: 'fm'` | contractually rejected |
| Unknown keys | silent intent |

---

## 7. Storage and identity

- Storage pattern mirrors profiles: one JSON file per preset, `<id>.json`, behind an
  injected filesystem port (`profiles/persistence.ts:30-96`).
- `id` uniqueness is enforced at the repository, not assumed.
- Presets are **not** embedded in the profile. The relationship is one-directional:
  preset → `profileId`.
- Portable `preset + profile` bundles are **out of scope** (D12).

---

## 8. Conformance tests (to be written with the implementation)

| Test | Asserts |
| --- | --- |
| unknown `schemaVersion` | rejected with typed issue |
| unknown stage key | rejected |
| missing `separation` | rejected |
| `inputBlack ≥ inputWhite` | rejected |
| non-monotone curve | rejected |
| `interpolation` omitted | rejected |
| `dotShape: 'fm'` | rejected |
| unresolved `profileId` | rejected, fail closed |
| duplicate gradient stop positions | normalised deterministically |
| byte-identical serialisation | two writes of the same preset match |
| round-trip | parse → serialise → parse is stable |

None of these require Photoshop.
