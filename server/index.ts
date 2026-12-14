import "dotenv/config";
import path from "node:path";
import { createApp } from "./app.js";
import { AppStore } from "./services/store.js";

const PORT = Number(process.env.PORT ?? 3001);
const store = new AppStore({
  persistPath: path.resolve(process.cwd(), "data/runtime-store.json")
});

const { app } = createApp({ store });

const host = process.env.HOST || "127.0.0.1";
app.listen(PORT, host, () => {
  const mode = process.env.CLOTHSY_API_KEY ? "clothsy-configured" : "local-compositor";
  console.log(`DrapeLab server listening on http://${host}:${PORT} (mode: ${mode})`);
});
