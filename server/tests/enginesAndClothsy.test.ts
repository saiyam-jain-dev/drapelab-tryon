import { describe, expect, it } from "vitest";
import { DEFAULT_GARMENTS, DEFAULT_MODELS } from "../data/catalog.js";
import { buildCapsulePlan } from "../engines/capsuleGraph.js";
import { renderCompositeSvg } from "../engines/meshCompositor.js";
import { ClothsyClient, ClothsyClientError } from "../services/clothsyClient.js";
import { JobManager } from "../services/jobManager.js";
import { AppStore } from "../services/store.js";

describe("Mesh compositor, capsule graph, and Clothsy async pipeline", () => {
  it("renders valid SVG and changes layer order between untucked and tucked modes", () => {
    const model = DEFAULT_MODELS.find((m) => m.id === "model-devon")!;
    const top = DEFAULT_GARMENTS.find((g) => g.id === "garment-terracotta-shirt")!;
    const bottom = DEFAULT_GARMENTS.find((g) => g.id === "garment-indigo-denim")!;

    const untucked = renderCompositeSvg({
      model,
      garments: [top, bottom],
      selectedSizes: { [top.id]: "L", [bottom.id]: "XL" },
      lightingPreset: "3200k",
      tuckMode: "untucked"
    });
    const tucked = renderCompositeSvg({
      model,
      garments: [top, bottom],
      selectedSizes: { [top.id]: "L", [bottom.id]: "XL" },
      lightingPreset: "6500k",
      tuckMode: "tucked"
    });

    expect(untucked).toContain("<svg");
    expect(untucked).toContain("</svg>");
    // Devon is seated-accessible -> wheelchair circles rendered
    expect(untucked).toContain("<circle");
    expect(untucked.indexOf(`data-garment-id="${bottom.id}"`)).toBeLessThan(
      untucked.indexOf(`data-garment-id="${top.id}"`)
    );
    expect(tucked.indexOf(`data-garment-id="${top.id}"`)).toBeLessThan(
      tucked.indexOf(`data-garment-id="${bottom.id}"`)
    );
  });

  it("builds a weighted capsule wardrobe respecting circularity filters", () => {
    const plan = buildCapsulePlan(DEFAULT_GARMENTS, 6, undefined, true);
    expect(plan.capsuleGarments.length).toBe(6);
    expect(plan.capsuleGarments.every((g) => g.resaleCircular)).toBe(true);
    expect(plan.totalOutfitsYielded).toBeGreaterThan(0);
    expect(plan.topOutfits[0].compatibilityScore).toBeGreaterThanOrEqual(70);
  });

  it("executes Clothsy upload + POST /tryons + polling workflow against mocked HTTP", async () => {
    let calls: string[] = [];
    let pollCount = 0;

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      calls.push(url);

      if (url.endsWith("/images")) {
        return new Response(JSON.stringify({ url: "https://cdn.clothsy.test/img-123.png" }), {
          status: 201
        });
      }
      if (url.endsWith("/tryons")) {
        return new Response(JSON.stringify({ id: "remote-job-99", status: "pending" }), {
          status: 202
        });
      }
      if (url.endsWith("/tryons/remote-job-99")) {
        pollCount++;
        const payload =
          pollCount < 2
            ? { status: "pending" }
            : { status: "success", resultUrl: "https://cdn.clothsy.test/render-99.png" };
        return new Response(JSON.stringify(payload), { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    };

    const client = new ClothsyClient({
      apiKey: "clothsy_test_key",
      baseUrl: "https://api.clothsy.test/api/v1",
      pollIntervalMs: 5,
      maxPollAttempts: 4,
      fetchImpl: mockFetch
    });

    const result = await client.runTryOn({
      modelImageUrl: "data:image/png;base64,AAAA",
      garmentImageUrl: "https://example.com/shirt.png",
      category: "top",
      consentGranted: true
    });

    expect(result.remoteJobId).toBe("remote-job-99");
    expect(result.resultUrl).toBe("https://cdn.clothsy.test/render-99.png");
    expect(calls).toContain("https://api.clothsy.test/api/v1/images");
    expect(calls).toContain("https://api.clothsy.test/api/v1/tryons");
  });

  it("falls back cleanly to local compositor when Clothsy upstream returns 503 and deduplicates idempotency keys", async () => {
    const store = new AppStore({ persistPath: null });
    const m = store.saveModel({
      ...DEFAULT_MODELS[0],
      id: "model-with-photo",
      imageUrl: "https://example.com/person.jpg"
    });
    const g = store.saveGarment({
      ...DEFAULT_GARMENTS[0],
      id: "garment-with-photo",
      imageUrl: "https://example.com/shirt.jpg"
    });

    const failingFetch: typeof fetch = async () => {
      return new Response(JSON.stringify({ error: "Service unavailable" }), { status: 503 });
    };

    const manager = new JobManager(store, {
      baseUrl: "https://api.clothsy.test/api/v1",
      pollIntervalMs: 5,
      fetchImpl: failingFetch
    });

    const job1 = manager.enqueue({
      modelId: m.id,
      garmentIds: [g.id],
      idempotencyKey: "same-request-key",
      byoApiKey: "clothsy_test_key"
    });
    const job2 = manager.enqueue({
      modelId: m.id,
      garmentIds: [g.id],
      idempotencyKey: "same-request-key",
      byoApiKey: "clothsy_test_key"
    });

    expect(job1.id).toBe(job2.id);

    // Wait for async job completion
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 15));
      if (store.getJob(job1.id)?.status === "succeeded") break;
    }

    const finished = store.getJob(job1.id)!;
    expect(finished.status).toBe("succeeded");
    expect(finished.engine).toBe("local-fallback");
    expect(finished.fallbackReason).toContain("503");
    expect(finished.resultSvg).toContain("<svg");

    // Verify ClothsyClientError status propagation directly
    const badClient = new ClothsyClient({ apiKey: "" });
    await expect(
      badClient.submitTryOn({
        modelImageUrl: "https://example.com/a.jpg",
        garmentImageUrl: "https://example.com/b.jpg",
        category: "top",
        consentGranted: true
      })
    ).rejects.toBeInstanceOf(ClothsyClientError);
  });
});
