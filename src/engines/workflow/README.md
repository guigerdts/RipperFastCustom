# Preview & Workflow

Public API over the complete I3 pipeline:
`intake → preparation → color → grading → sharpening → separation → screening → output`.

## API

- `runWorkflow(request)` executes the eight real stages via `runPipeline`,
  collects real per-stage progress and returns a typed result with output,
  preview, snapshot and diagnostics.
- `buildPreview(input, separation, output)` derives before/after previews from
  the **real** separation planes and screening rasters: continuous coverage
  before screening, binary raster after it, plus per-channel means.
- `createWorkflowSnapshot(params, output, stageOrder)` hashes effective config
  together with the verified halftone snapshot hash.
- `outputStage` applies the existing `acceptForProduction` gate in `production`
  mode and never claims production acceptance for a preview.

## Preview and production

`ScreeningParams.preview` is an existing halftone `PreviewSettings` (`divisor`
or `target-dpi`) or `null`. An invalid setting is rejected, never defaulted.
`OutputParams` declares `mode` and a positive-integer `previewResolution` for
previews; production mode must not declare one.

## Limitations

Stage-level progress is real; **operation-level progress is pending** because
no existing engine emits it. FM, ICC profile parsing, TRC authoring, profile
persistence and Photoshop document writing are out of scope and named as
pending. The workflow is deterministic, pure, cancellation-aware, resource
bounded and never mutates input surfaces or stage results.
