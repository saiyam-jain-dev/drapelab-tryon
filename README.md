# DrapeLab

[Open the wardrobe preview](https://saiyam-jain-dev.github.io/drapelab-tryon/)

A pair of trousers can match a waist measurement and still be uncomfortable while seated. DrapeLab lets shoppers compare sizes and construction details before spending a photo try-on credit.

Choose Devon's seated profile and turn on the seated-rise filter. Add a top, change the lighting or tuck the shirt to see how the sketch changes. Save an outfit and explore combinations in the capsule planner. Reloading the public preview clears changes.

The fit estimates use the selected measurements and garment charts. The color comparisons use the swatches and lighting preset. Neither can predict how the fabric will feel.

## Run the full studio

Use Node.js 22 or later.

```sh
npm ci
npm run build
npm start
```

Open http://127.0.0.1:3001. The local server stores the wardrobe and saved looks in `data/runtime-store.json`. Check the connection at `/api/health`. For development, run `npm run dev` and `npm run dev:client` in separate terminals.

## Photo try-on

The full studio connects to [Clothsy](https://clothsyai.fabricvton.com/docs/api/) for single-garment previews. Set `CLOTHSY_API_KEY` in a local, ignored `.env` file and restart the server. **Clothsy configured** only confirms a key is present.

1. Choose an outfit and open **Photo try-on**. Select the piece you want to see.
2. Choose a full-length photo of a consenting adult and a clear photo of the garment. Both files must be JPEG or PNG and at most 4 MB each. Only use pictures you have permission to send to Clothsy.
3. Confirm consent and submit once. The server uploads each photo as a file, attaches a unique request ID to the render and polls for the result. If the render fails, the studio identifies the local sketch separately.
4. Saved looks keep the sketch. Photo jobs stay out of the public job list. Treat a result URL and job ID as private.

Keep the development server on loopback. A shared deployment would need account access controls and a limit on credit use.

## Tests

```sh
npm run typecheck
npm test
npm run build:preview
```

Tests use simulated provider responses for uploads, polling, duplicate requests and failure handling. A live photo result still needs verification with a valid key and permitted photos.

[MIT license](LICENSE)
