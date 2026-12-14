# DrapeLab Virtual Try-On and Wardrobe Architecture

## Context and goals

DrapeLab is a full-stack virtual fitting room, sizing advisor, and capsule wardrobe planner built for HackTheFashion Global '26. It targets three problem areas in online apparel: uncertain fit that drives high return rates, poor color pairing between garments and skin undertones under varied lighting, and fragmented wardrobe planning across items shoppers already own.

The application supports two execution modes behind one interface. When a user or server provides a `CLOTHSY_API_KEY` (and optional base URL override), the backend dispatches try-on jobs to the Clothsy AI Virtual Try-On API (`POST /images`, `POST /tryons`, `GET /tryons/{id}`). When no key is configured or when the user chooses offline mode, the backend runs a local algorithmic compositor and analysis pipeline so every feature works without external credentials or network access.

## System architecture

The repository uses a split client and server layout in TypeScript:

```
client/ (React + Vite)
  |- Garment & model studio (upload or preset selection)
  |- Interactive Canvas/SVG try-on preview & layer inspector
  |- Fit confidence & zone-tension breakdown
  |- CIE Lab color harmony & undertone meter
  |- Capsule wardrobe graph & outfit generator
  |- Accessibility, adaptive-fit & sizing filter panel
  |- Async job status drawer + BYO Clothsy key settings
        |
        | HTTP JSON (/api/*)
        v
server/ (Node + Express + TypeScript)
  |- API router (/api/health, /api/models, /api/garments, /api/tryons, /api/analyze, /api/capsules, /api/looks)
  |- Async job queue & state machine (in-memory + JSON disk persistence)
  |- Clothsy API client adapter (server-side Bearer auth, timeout, retry, fallback)
  |- Algorithmic engines:
       1. CIE Lab color harmony & undertone scorer
       2. Anthropometric body-ratio fit confidence scorer
       3. Piecewise mesh-warp SVG/PNG compositor
       4. Weighted capsule wardrobe graph solver
```

API keys stay strictly on the server or in per-request memory when supplied through the settings drawer (`X-Clothsy-Key` header over local/TLS transport, never persisted to disk or bundled into client JavaScript).

## Hard computer-vision and commerce problems

### Garment occlusion and layering order

Overlaying a top, trousers, and outerwear onto a person photo fails if the renderer treats layers as flat stickers. A blazer collar sits above a shirt collar, trousers tuck under or drape over a shirt hem depending on styling, and arms or hair can occlude sleeve shoulders.

DrapeLab models each garment with a category layer rank (`base = 1`, `bottom = 2`, `top = 3`, `dress = 3`, `outerwear = 4`) plus tuck mode (`tucked` vs `untucked`, which swaps top and bottom z-order in the waist region) and limb occlusion masks. The local compositor renders layers in sorted order and applies radial alpha feathering along garment edges and soft drop shadows at collar, sleeve, and hem boundaries so layers sit naturally against body contours.

### Skin-tone and lighting harmony

A garment color that looks balanced under studio neutral light (D65, 6500K) can clash with warm or cool skin undertones or shift dramatically under warm indoor tungsten lighting (3200K). Naive RGB distance ignores how human vision perceives lightness and chroma.

DrapeLab converts both model skin sample hex values and garment primary/accent colors into CIE L*a*b* space under D65 white point, computes Individual Typology Angle (ITA) to classify skin lightness and undertone, and scores perceptual contrast and undertone alignment. It also simulates a lighting temperature shift (3200K warm indoor, 5000K daylight, 6500K overcast studio) so shoppers can see how fabric color responds before buying.

### Size-fit confidence scoring

Standard S/M/L labels vary wildly across brands, and a single chest measurement misses shoulder slope, hip ease, and fabric elastane content. Binary "fits / does not fit" labels fail shoppers who want a boxy drape vs a tailored cut.

DrapeLab evaluates fit across five anatomical zones (shoulder, chest, waist, hip, length/inseam) using actual garment spec sheets, user body measurements, desired fit preference (`compression`, `tailored`, `relaxed`, `oversized`), and fabric stretch percentage. Each zone gets a numeric ease delta and tension state, rolled into a 0-100 confidence score and an estimated return-risk band.

### Async job polling and queue resilience

Generative virtual try-on inference takes several seconds, so synchronous HTTP calls time out or block workers. Clothsy's `/tryons` endpoint returns `202 Accepted` with a job ID that clients poll via `GET /tryons/{id}`.

DrapeLab implements an explicit job state machine (`queued -> preparing -> remote_pending -> compositing -> succeeded | failed`) with bounded concurrency, per-job idempotency keys to avoid duplicate charges on double-clicks, exponential backoff polling (800ms base, 1.5x multiplier, capped at 5s with a 45s timeout), and clean degradation to the local compositor when upstream Clothsy returns 401/429/5xx or times out (surfaced honestly in the job metadata as `engine: "local-fallback"` with the upstream error reason).

## Concrete algorithms

### CIE Lab color harmony and undertone scoring

1. Linearize 8-bit sRGB channels `c in [0, 1]`:
   `c_lin = c / 12.92` if `c <= 0.04045`, else `((c + 0.055) / 1.055)^2.4`.
2. Transform to CIE XYZ (D65 reference white `Xn = 0.95047, Yn = 1.00000, Zn = 1.08883`):
   ```
   X = 0.4124564*R + 0.3575761*G + 0.1804375*B
   Y = 0.2126729*R + 0.7151522*G + 0.0721750*B
   Z = 0.0193339*R + 0.1191920*G + 0.9503041*B
   ```
3. Transform XYZ to CIE L*a*b* using `f(t) = t^(1/3)` if `t > 0.008856` else `7.787*t + 16/116`:
   `L* = 116*f(Y/Yn) - 16`, `a* = 500*(f(X/Xn) - f(Y/Yn))`, `b* = 200*(f(Y/Yn) - f(Z/Zn))`.
4. Compute skin ITA angle in degrees: `ITA = atan2(L* - 50, b*) * (180 / pi)`, and undertone warmth index from `b* - 0.35*a*` (`warm` if > 11, `cool` if < 6, `neutral` otherwise).
5. Compute perceptual difference `DeltaE` between skin and garment (`sqrt(dL^2 + da^2 + db^2)` plus CIEDE2000 chroma/hue weighting) and multi-garment harmony across hue angles `h = atan2(b*, a*)`:
   - Contrast score penalizes low lightness separation (`|dL| < 12`) that washes out the wearer.
   - Undertone alignment rewards complementary or shared thermal bias (warm garments with warm undertones, cool or jewel tones with cool undertones, broad tolerance for neutral).
   - Multi-piece harmony scores angular relationships (`monochromatic < 18 deg`, `analogous 18-50 deg`, `complementary 155-180 deg`, `triadic 105-135 deg`) while penalizing muddy mid-chroma clashes (`70-105 deg` when both `C* > 22`).
   - Output is clamped to `[0, 100]` with a human-readable explanation and lighting shift delta for 3200K vs 6500K.

### Body-ratio garment fit confidence scoring

Given user measurements `M` (heightCm, chestCm, waistCm, hipCm, shoulderCm, inseamCm, fitPreference) and garment size specs `S` (sizeLabel, chestCm, waistCm, hipCm, shoulderCm, lengthCm, stretchPct, category):

1. Target ease `E_pref` depends on garment category and `fitPreference`:
   - `compression`: 0 cm ease
   - `tailored`: +4 cm chest/hip, +2.5 cm waist, +1 cm shoulder
   - `relaxed`: +9 cm chest/hip, +6 cm waist, +2.5 cm shoulder
   - `oversized`: +16 cm chest/hip, +12 cm waist, +5 cm shoulder
2. Effective garment capacity adjusts for fabric elastane/stretch (`S_eff = S_zone * (1 + stretchPct * 0.65 / 100)` when the garment is in positive tension).
3. Zone error `err_z = (S_eff - (M_zone + E_pref)) / sigma_z`, where `sigma_z` reflects anatomical tolerance (`4.5 cm` chest/hip, `4.0 cm` waist, `2.2 cm` shoulder, `5.0 cm` length).
4. Zone score `score_z = 100 * exp(-0.5 * err_z^2)`, clamped to `[5, 100]`, with status:
   - `optimal`: `|err_z| <= 0.75`
   - `snug`: `-1.5 <= err_z < -0.75`
   - `tight`: `err_z < -1.5` (return risk flag)
   - `roomy`: `0.75 < err_z <= 1.6`
   - `oversized_drift`: `err_z > 1.6`
5. Overall fit score is the category-weighted average across active zones (e.g., shoulder and chest carry 60% weight for tops/outerwear; waist, hip, and inseam carry 80% for bottoms). The solver scans all available sizes (`XS` through `3XL`) and recommends the highest-scoring size alongside the next closest alternative.

### Piecewise mesh-warp SVG compositor

For offline/local virtual try-on rendering without external GPU inference, DrapeLab generates a deterministic, high-resolution layered SVG composite (renderable directly in the browser and downloadable as SVG/PNG):

1. Define an anatomical rig on the model profile: normalized anchor points `(x, y)` for neck-left, neck-right, shoulder-left, shoulder-right, chest-left, chest-right, waist-left, waist-right, hip-left, hip-right, and knee/ankle anchors, scaled by the user's height-to-shoulder ratio and body build.
2. Subdivide each garment template into two vertical mesh strips (torso upper quad: shoulders to waist; lower quad: waist to hem) plus optional sleeve splines.
3. Compute bilinear vertex interpolation for garment silhouette control points so wider hips or broader shoulders stretch the garment mesh rather than clipping or floating uniformly.
4. Render subtle procedural fabric micro-texture (linen slub, ribbed knit, denim twill, poplin weave via SVG `<pattern>`), specular fold highlights along chest and waist inflection curves, and a multiplied ambient occlusion shadow under collars, waistbands, and sleeves.
5. Apply lighting temperature color-matrix adjustment (`3200K`, `5000K`, `6500K`) uniformly across model skin tone and garment swatches.

### Weighted capsule wardrobe graph

Given a wardrobe set `G` of `n` garments across categories (`top`, `bottom`, `outerwear`, `dress`, `footwear`):

1. Build an undirected weighted compatibility graph where edge `w(i, j)` between compatible categories (`top-bottom`, `top-outerwear`, `bottom-outerwear`, `dress-outerwear`, `any-footwear`) combines:
   - `0.45 * labHarmony(color_i, color_j)`
   - `0.25 * formalityMatch(formality_i, formality_j)`
   - `0.15 * seasonOverlap(seasons_i, seasons_j)`
   - `0.15 * fabricBalance(weight_i, weight_j)`
2. Extract candidate outfits by enumerating valid category combinations (either `top + bottom + optional outerwear` or `dress + optional outerwear`, plus optional `footwear`) and ranking by mean pairwise edge weight minus penalty for duplicate neutral monotony or clashing textures.
3. Select a compact capsule of size `K` (default 6 items) via greedy submodular expansion that maximizes the count of distinct high-scoring outfits (`score >= 72`) achievable from those `K` pieces.

## Data schemas

### ModelProfile
- `id`: string
- `name`: string
- `heightCm`: number
- `chestCm`: number
- `waistCm`: number
- `hipCm`: number
- `shoulderCm`: number
- `inseamCm`: number
- `skinHex`: string (`#RRGGBB`)
- `pose`: `"front-neutral" | "relaxed-three-quarter" | "seated-accessible"`
- `accessibilityNeeds`: string[] (e.g., `"seated-fit"`, `"magnetic-closures"`, `"tagless-sensory"`)
- `imageUrl`: string (optional data URL or preset SVG/photo URL)

### GarmentItem
- `id`: string
- `name`: string
- `brand`: string
- `category`: `"top" | "bottom" | "outerwear" | "dress" | "footwear"`
- `primaryHex`: string
- `accentHex`: string (optional)
- `fabric`: `"poplin" | "denim" | "knit" | "linen" | "wool" | "technical"`
- `stretchPct`: number (0 to 35)
- `formality`: `"casual" | "smart-casual" | "formal" | "athleisure"`
- `seasons`: (`"spring" | "summer" | "fall" | "winter"`)[]
- `accessibilityFeatures`: string[] (`"magnetic-closures"`, `"wide-armhole"`, `"seated-rise"`, `"flat-seams"`, `"pull-on-waist"`)
- `sizeSpecs`: Record<SizeLabel, `{ chestCm, waistCm, hipCm, shoulderCm, lengthCm }`>
- `imageUrl`: string

### TryOnJob
- `id`: string
- `idempotencyKey`: string
- `status`: `"queued" | "preparing" | "remote_pending" | "compositing" | "succeeded" | "failed"`
- `engine`: `"clothsy-api" | "local-compositor" | "local-fallback"`
- `modelId`: string
- `garmentIds`: string[]
- `selectedSize`: string
- `lightingPreset`: `"3200k" | "5000k" | "6500k"`
- `tuckMode`: `"untucked" | "tucked"`
- `remoteJobId`: string | null
- `fallbackReason`: string | null
- `resultSvg`: string | null
- `resultUrl`: string | null
- `fitAnalysis`: FitAnalysis | null
- `colorHarmony`: ColorHarmonyReport | null
- `createdAt`: string
- `updatedAt`: string

## Verification strategy

1. Unit tests (`server/tests/*.test.ts` via Vitest):
   - CIE Lab conversion against known sRGB reference values (pure white, pure black, warm terracotta, navy) and ITA skin undertone classification.
   - Body-ratio fit scoring across edge cases: exact tailored match, high-elastane stretch compensation, tight shoulder alert, and multi-size recommendation ranking.
   - Mesh-warp compositor output verification: valid SVG XML, deterministic layer z-ordering for `tucked` vs `untucked`, and lighting filter matrix presence.
   - Capsule graph solver: verifies incompatible categories are not paired as standalone outfits and submodular capsule selection beats random baseline on outfit yield.
   - Async job state machine and Clothsy client adapter: tests `POST /images` + `POST /tryons` + `GET /tryons/{id}` polling flow against mocked HTTP responses, timeout handling, 401/5xx graceful fallback, and idempotency key deduplication.
2. Integration tests:
   - Spin up the Express app on an ephemeral port and verify `/api/health`, `/api/models`, `/api/garments` (including accessibility filters), `/api/analyze`, `/api/tryons` end-to-end completion, `/api/capsules`, and `/api/looks` CRUD persistence.
3. Build and CI verification:
   - Run TypeScript typecheck (`tsc --noEmit`), full test suite (`npm test`), and production frontend + backend build (`npm run build`) locally and in GitHub Actions `.github/workflows/ci.yml`.
