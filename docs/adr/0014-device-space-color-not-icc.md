# Color engine v1 is device-space, not colorimetric

The color engine is the lower layer of the prepress stack: halftone separation and every
feature module above it consume its numbers. The domain already models N independent ink
channels (`docs/adr/0005`) and a profile `displayColor` for on-screen representation, but it
has no ICC profile, no rendering intent and no measured ink characterization. Shipping a
converter that returns "CMYK" without saying what it means would invite a colorimetric
reading the repository cannot support.

**Decision.**

1. v1 converts RGB <-> CMYK with the standard naive device algebra and labels every result
   `colorimetry: 'device-approximation'`, `icc: false`, with a versioned transform id. The
   distinction between algebra and colorimetry is carried in the result, not left to the
   caller to remember.
2. No ICC profile is read, applied or modelled. The profile schema stays as it is; an ICC
   workflow needs its own ADR, its own schema field and a source for the profile data.
3. A spot ink keeps its identity and tint. Cross-space conversion involving a spot ink is
   rejected (`color.spot_conversion_unsupported`); it is never approximated by "nearest"
   CMYK values.
4. Ink limits are caller-declared. v1 ships no universal defaults, because a limit is a
   property of a press and a substrate, not of the engine.
5. Trapping is the arithmetic of one straight edge: move it along its outward normal. No
   polygon offsetting, joins or rasterization, which need geometry the domain does not model
   yet.
6. Out-of-range and non-finite values are rejected, never clamped. Clipping stays an
   explicit caller decision.

**Why.** Every one of these choices keeps a claim proportional to its evidence. Device
algebra is exactly reproducible and testable with reference values; a colorimetric claim
would require data the repository does not have. Refusing spot conversion preserves the
identity the domain model treats as fundamental. Caller-declared limits avoid inventing press
values.

**Consequences.**

- A consumer that needs colorimetric accuracy must supply a converter; the halftone engine's
  `icc` separation mode already accepts one, and the color engine does not implement it.
- Tests pin reference algebra values and a `1e-12` round-trip tolerance, not print
  appearance. No fixture claims a measured color difference.
- The engine stays usable by every module: no host, no DOM, no I/O, no clock, no randomness,
  and no dependency on the sibling halftone engine.
- Adding ICC later is additive: a new transform id, a new precondition on the caller and,
  if persisted, a schema decision — not a rewrite of the v1 contract.

**Evidence.** `src/engines/color/README.md`, `src/engines/color/contracts/color.ts`,
`src/engines/color/conversion.ts`, `tests/unit/color/`,
`tests/compatibility/architecture-boundary.test.ts`.
