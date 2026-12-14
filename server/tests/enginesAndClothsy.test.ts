import { describe, expect, it } from "vitest";
import { DEFAULT_GARMENTS, DEFAULT_MODELS } from "../data/catalog.js";
import { buildCapsulePlan } from "../engines/capsuleGraph.js";
import { renderCompositeSvg } from "../engines/meshCompositor.js";
import { ClothsyClient, ClothsyClientError } from "../services/clothsyClient.js";
import { JobManager } from "../services/jobManager.js";
import { AppStore } from "../services/store.js";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

describe("Mesh compositor, capsule graph, and Clothsy async pipeline", () => {
  it("rejects unapproved or invalid photos before uploading either file", async () => {
    let calls = 0;
    const client = new ClothsyClient({
      apiKey: "fixture",
      fetchImpl: async () => { calls++; throw new Error("Unexpected upload"); }
    });
    const input = { modelImageUrl: PNG, garmentImageUrl: JPEG, title: "Blue shirt", consentGranted: false };
    await expect(client.submitTryOn(input)).rejects.toMatchObject({ statusCode: 403 });
    await expect(client.submitTryOn({ ...input, consentGranted: true, garmentImageUrl: "bad" }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(calls).toBe(0);
  });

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
    const calls: string[] = [];
    let pollCount = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      const request = new Request(url, init);
      expect(request.headers.get("Authorization")).toBe("Bearer clothsy_test_key");

      if (url.endsWith("/images")) {
        const data = await request.formData();
        const file = data.get("file") as File;
        expect(file.size).toBeGreaterThan(0);
        return new Response(JSON.stringify({ id: file.type === "image/png" ? "img_person" : "img_garment" }), {
          status: 201
        });
      }
      if (url.endsWith("/tryons")) {
        expect(request.headers.get("Idempotency-Key")).toMatch(/^[a-zA-Z0-9_-]{8,128}$/);
        expect(await request.json()).toEqual({
          personImageId: "img_person", garmentImageId: "img_garment", title: "Teal shirt", consent: true
        });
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
      modelImageUrl: PNG,
      garmentImageUrl: JPEG,
      title: "Teal shirt",
      consentGranted: true
    });

    expect(result.remoteJobId).toBe("remote-job-99");
    expect(result.resultUrl).toBe("https://cdn.clothsy.test/render-99.png");
    expect(calls).toContain("https://api.clothsy.test/api/v1/images");
    expect(calls).toContain("https://api.clothsy.test/api/v1/tryons");
  });

  it.each(["invalid", "https://guest:pass@cdn.clothsy.test/render.png", "http://cdn.clothsy.test/render.png"])(
    "rejects an unusable preview link from Clothsy (%s)",
    async (resultUrl) => {
      const client = new ClothsyClient({
        pollIntervalMs: 0,
        fetchImpl: async () => Response.json({ status: "success", resultUrl })
      });

      await expect(client.pollTryOn("remote-job-99")).rejects.toMatchObject({
        name: "ClothsyClientError",
        statusCode: 502
      });
    }
  );

  it("falls back cleanly to local compositor when Clothsy upstream returns 503 and deduplicates idempotency keys", async () => {
    const store = new AppStore({ persistPath: null });
    const m = DEFAULT_MODELS[0];
    const g = DEFAULT_GARMENTS[0];
    const photos = { garmentId: g.id, modelImageUrl: PNG, garmentImageUrl: JPEG, consentGranted: true as const };

    const failingFetch: typeof fetch = async () => {
      return new Response(JSON.stringify({ error: "Service unavailable" }), { status: 503 });
    };

    const manager = new JobManager(store, {
      baseUrl: "https://api.clothsy.test/api/v1",
      pollIntervalMs: 5,
      apiKey: "clothsy_test_key",
      fetchImpl: failingFetch
    });

    const job1 = manager.enqueue({
      modelId: m.id,
      garmentIds: [g.id],
      idempotencyKey: "same-request-key",
      photos
    });
    const job2 = manager.enqueue({
      modelId: m.id,
      garmentIds: [g.id],
      idempotencyKey: "same-request-key",
      photos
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
        title: "Shirt",
        consentGranted: true
      })
    ).rejects.toBeInstanceOf(ClothsyClientError);
  });
});
