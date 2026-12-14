import "dotenv/config";
import path from "node:path";
import { createApp } from "./app.js";
import { AppStore } from "./services/store.js";

const PORT = Number(process.env.PORT ?? 3001);
const store = new AppStore({
  persistPath: path.resolve(process.cwd(), "data/runtime-store.json")
});

const { app } = createApp({ store });

app.listen(PORT, () => {
  const mode = process.env.CLOTHSY_API_KEY ? "clothsy-ready" : "local-compositor";
  console.log(`DrapeLab server listening on http://localhost:${PORT} (mode: ${mode})`);
});
