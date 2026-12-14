import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { AppStore } from "../services/store.js";

describe("DrapeLab HTTP API integration", () => {
  let baseUrl = "";
  let closeServer: () => Promise<void>;

  beforeAll(async () => {
    const store = new AppStore({ persistPath: null });
    const { app } = createApp({ store });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
    closeServer = () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  });

  afterAll(async () => {
    await closeServer();
  });

  it("reports health status and loads models & accessibility-filtered garments", async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string; modelsCount: number; garmentsCount: number };
    expect(health.status).toBe("ok");
    expect(health.modelsCount).toBeGreaterThanOrEqual(5);
    expect(health.garmentsCount).toBeGreaterThanOrEqual(12);

    const accRes = await fetch(`${baseUrl}/api/garments?accessibility=magnetic-closures&circularOnly=true`);
    const accBody = (await accRes.json()) as { garments: Array<{ accessibilityFeatures: string[]; resaleCircular: boolean }> };
    expect(accBody.garments.length).toBeGreaterThan(0);
    expect(accBody.garments.every((g) => g.accessibilityFeatures.includes("magnetic-closures") && g.resaleCircular)).toBe(true);
  });

  it("creates custom model & garment, runs live analysis, and completes async try-on job", async () => {
    const mRes = await fetch(`${baseUrl}/api/models`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Test Shopper",
        heightCm: 171,
        chestCm: 95,
        waistCm: 77,
        hipCm: 98,
        shoulderCm: 43,
        inseamCm: 78,
        skinHex: "#A87454",
        pose: "front-neutral",
        fitPreference: "tailored",
        accessibilityNeeds: ["magnetic-closures"]
      })
    });
    expect(mRes.status).toBe(201);
    const { model } = (await mRes.json()) as { model: { id: string } };

    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        modelId: model.id,
        garmentIds: ["garment-terracotta-shirt", "garment-espresso-trouser"],
        lightingPreset: "5000k",
        tuckMode: "tucked"
      })
    });
    expect(analyzeRes.status).toBe(200);
    const analyzeBody = (await analyzeRes.json()) as {
      fitAnalysis: { overallConfidence: number };
      colorHarmony: { overallScore: number };
      previewSvg: string;
    };
    expect(analyzeBody.fitAnalysis.overallConfidence).toBeGreaterThan(50);
    expect(analyzeBody.colorHarmony.overallScore).toBeGreaterThan(50);
    expect(analyzeBody.previewSvg).toContain("<svg");

    const tryonRes = await fetch(`${baseUrl}/api/tryons`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        modelId: model.id,
        garmentIds: ["garment-terracotta-shirt", "garment-espresso-trouser"],
        lightingPreset: "5000k",
        tuckMode: "tucked"
      })
    });
    expect(tryonRes.status).toBe(202);
    const { job } = (await tryonRes.json()) as { job: { id: string } };

    let finalJob: { status: string; engine: string; resultSvg: string | null } | null = null;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 20));
      const pollRes = await fetch(`${baseUrl}/api/tryons/${job.id}`);
      const pollData = (await pollRes.json()) as { job: { status: string; engine: string; resultSvg: string | null } };
      if (pollData.job.status === "succeeded") {
        finalJob = pollData.job;
        break;
      }
    }

    expect(finalJob).not.toBeNull();
    expect(finalJob?.engine).toBe("local-compositor");
    expect(finalJob?.resultSvg).toContain("<svg");
  });

  it("saves, lists, and deletes looks plus builds capsule plans", async () => {
    const capRes = await fetch(`${baseUrl}/api/capsules`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetSize: 5, season: "fall", circularOnly: false })
    });
    expect(capRes.status).toBe(200);
    const capData = (await capRes.json()) as { plan: { capsuleGarments: unknown[]; topOutfits: unknown[] } };
    expect(capData.plan.capsuleGarments.length).toBe(5);
    expect(capData.plan.topOutfits.length).toBeGreaterThan(0);

    const saveRes = await fetch(`${baseUrl}/api/looks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Autumn Blazer Look",
        modelId: "model-arjun",
        garmentIds: ["garment-terracotta-shirt", "garment-espresso-trouser"],
        selectedSizes: { "garment-terracotta-shirt": "M" },
        lightingPreset: "6500k",
        tuckMode: "untucked",
        fitConfidence: 91,
        harmonyScore: 88,
        engine: "local-compositor",
        previewSvg: "<svg></svg>",
        previewUrl: null,
        notes: "Test note"
      })
    });
    expect(saveRes.status).toBe(201);
    const { look } = (await saveRes.json()) as { look: { id: string } };

    const listRes = await fetch(`${baseUrl}/api/looks`);
    const listData = (await listRes.json()) as { looks: Array<{ id: string }> };
    expect(listData.looks.some((l) => l.id === look.id)).toBe(true);

    const delRes = await fetch(`${baseUrl}/api/looks/${look.id}`, { method: "DELETE" });
    expect(delRes.status).toBe(200);
  });
});
