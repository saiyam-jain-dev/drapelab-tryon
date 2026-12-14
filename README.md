# DrapeLab

I built DrapeLab for HackTheFashion Global '26 to combine virtual try-on, anthropometric fit confidence, CIE Lab color harmony, and capsule wardrobe planning in one workspace.

Online apparel shopping still breaks down in three places: shoppers guess between brand size charts, product photos shot under studio lights mislead on skin-tone pairing, and adaptive or circular garments get buried behind generic filters. DrapeLab addresses all three using deterministic sizing and color models alongside an async try-on pipeline that connects to the Clothsy AI Virtual Try-On API when credentials are present and falls back to a local piecewise SVG compositor offline.

## What it does

- Virtual try-on stage: layer tops, bottoms, outerwear, dresses, and footwear onto standing or seated body rigs, toggle tucked vs untucked waist occlusion, and inspect how garments shift under 3200K warm indoor, 5000K daylight, and 6500K studio lighting.
- Anthropometric fit scoring: compare body measurements (shoulder, chest, waist, hip, inseam) and fit preference (`compression`, `tailored`, `relaxed`, `oversized`) against garment spec tables with fabric elastane stretch compensation, per-zone ease deltas, and size recommendations across XS through 3XL.
- CIE Lab color harmony: convert model skin hex and garment swatches to D65 CIE L\*a\*b\*, classify skin undertone and ITA depth band, compute CIEDE2000 perceptual contrast, and flag wash-out or chroma clashes.
- Capsule wardrobe graph: build an undirected compatibility graph weighted by CIE Lab harmony, formality match, season overlap, and fabric weight balance, then select compact capsules that maximize high-scoring outfit yield.
- Inclusive and circular filters: filter garments by adaptive features (`magnetic-closures`, `wide-armhole`, `seated-rise`, `flat-seams`, `pull-on-waist`, `sensory-friendly`) and resale circularity, and check every selected piece against the model's accessibility needs.

## Clothsy AI and offline compositor

DrapeLab supports two execution modes behind the same `/api/tryons` job queue:

1. Remote inference (`clothsy-api`): when `CLOTHSY_API_KEY` is configured in the server environment (or supplied per-session via the Settings drawer as `X-Clothsy-Key`) and both model and garment photo URLs are provided, the server uploads data URIs via `POST /images`, submits a job via `POST /tryons`, and polls `GET /tryons/{id}` with exponential backoff.
2. Local compositor (`local-compositor` / `local-fallback`): when no key is set, when preset studio rigs are active, or when the remote API returns an error or times out, the queue degrades gracefully to a local layered SVG compositor scaled to the model's measurements and lighting preset.

API keys are never embedded in client bundles or written to disk.

## Quick start

Prerequisites: Node.js 22+ and npm.

```bash
git clone https://github.com/saiyam-jain-dev/drapelab-tryon.git
cd drapelab-tryon
npm install
```

Start the API server (port 3001) and Vite dev client (port 5173) in two terminals:

```bash
npm run dev
```

```bash
npm run dev:client
```

Open `http://localhost:5173`. To enable remote Clothsy AI inference on the server, copy `.env.example` to `.env` and set `CLOTHSY_API_KEY`.

## Scripts and verification

- `npm run typecheck`: runs TypeScript checks across client, shared types, and server.
- `npm test`: runs the Vitest unit and HTTP integration suite (`15` tests across CIE Lab math, fit scoring, SVG layering, capsule graph optimization, Clothsy adapter mocking, and Express endpoints).
- `npm run build`: compiles the Vite frontend into `dist/client` and the Express server into `dist/server`.
- `npm start`: serves both the API and built frontend from port 3001.

## Architecture and design

Detailed formulas, data schemas, occlusion rules, and state machine transitions are documented in [docs/SDLC_DESIGN.md](docs/SDLC_DESIGN.md).

Repository structure:

```
client/       React + Vite frontend, studio UI, capsule graph, saved looks
server/       Express API, async job queue, Clothsy client, algorithmic engines
shared/       Shared TypeScript schemas for client and server
docs/         SDLC architecture and algorithm design spec
.github/      CI workflow running typecheck, tests, and production build
```

## License

MIT. See [LICENSE](LICENSE).
