# Pipeline engine (core)

Pure, deterministic, host-free orchestration for v0.12.0. The core does not
implement image, colour, screening or export operations; it runs injected
`PipelineStage` adapters in a fixed order.

## Seam

```ts
import { runPipeline, createStageRegistry, STAGE_IDS } from '../pipeline';

const result = runPipeline(request, createStageRegistry(stages));
```

`runPipeline(request, stageRegistry)` is the only execution seam. The request
carries `stages`, `input` and an injected `PipelineContext` (`cancelled`,
`progress`, `trace`, `limits`). The registry contains the stage implementations.
Neither is owned or mutated by the core.

## Canonical order

`intake → preparation → color → grading → sharpening → separation → screening → output`

Required: `intake`, `separation`, `screening`, `output`. Optional stages may be
absent or `null`. Unknown keys and missing required stages abort before any
stage runs. The order is code, not data.

## Guarantees

- Deterministic: stages are visited in canonical order; no clock, randomness,
  filesystem or host access in the core.
- Stage-identifiable failures: every emitted issue carries `context.stage` when
  the stage is known.
- Fail closed: an error or a failed output validation aborts; no partial value
  escapes. Warnings and info are carried forward.
- Cancellation is cooperative and checked at stage entry and after completion.
  A cancelled run owns no result value.
- Inputs, stage objects and the request are never written by the core.
- `RasterSurface` and shared diagnostics are reused; no parallel raster or
  diagnostic primitive is introduced.

## Non-goals

No Photoshop integration, no UXP imports, no image operations owned by other
engines, no profile persistence and no UI. Stages that need a host belong in an
adapter layer outside this module.
