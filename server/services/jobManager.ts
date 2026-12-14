import { randomUUID } from "node:crypto";
import type {
  LightingPreset,
  SizeLabel,
  TryOnEngine,
  TryOnJob,
  TryOnJobStatus,
  TuckMode
} from "../../shared/types.js";
import { analyzeOutfitColorHarmony } from "../engines/colorHarmony.js";
import { analyzeOutfitFit } from "../engines/fitScoring.js";
import { renderCompositeSvg } from "../engines/meshCompositor.js";
import { ClothsyClient, type ClothsyConfig } from "./clothsyClient.js";
import type { AppStore } from "./store.js";

export interface EnqueueTryOnInput {
  modelId: string;
  garmentIds: string[];
  selectedSizes?: Record<string, SizeLabel>;
  lightingPreset?: LightingPreset;
  tuckMode?: TuckMode;
  idempotencyKey?: string;
  preferRemote?: boolean;
  byoApiKey?: string;
  clothsyConfigOverride?: ClothsyConfig;
}

export class JobManager {
  private readonly store: AppStore;
  private readonly defaultClothsyConfig: ClothsyConfig;

  constructor(store: AppStore, defaultClothsyConfig: ClothsyConfig = {}) {
    this.store = store;
    this.defaultClothsyConfig = defaultClothsyConfig;
  }

  private transition(job: TryOnJob, status: TryOnJobStatus, detail: string): void {
    const now = new Date().toISOString();
    job.status = status;
    job.updatedAt = now;
    job.timeline.push({ status, timestamp: now, detail });
    this.store.saveJob(job);
  }

  enqueue(input: EnqueueTryOnInput): TryOnJob {
    const key =
      input.idempotencyKey?.trim() ||
      `${input.modelId}:${input.garmentIds.join(",")}:${input.lightingPreset ?? "6500k"}:${input.tuckMode ?? "untucked"}:${JSON.stringify(input.selectedSizes ?? {})}`;

    const existing = this.store.getJobByIdempotency(key);
    if (existing && existing.status !== "failed") {
      return existing;
    }

    const model = this.store.getModel(input.modelId);
    if (!model) {
      throw new Error(`Model not found: ${input.modelId}`);
    }
    const garments = input.garmentIds.map((id) => {
      const g = this.store.getGarment(id);
      if (!g) throw new Error(`Garment not found: ${id}`);
      return g;
    });
    if (garments.length === 0) {
      throw new Error("At least one garmentId is required");
    }

    const now = new Date().toISOString();
    const resolvedKey = (input.byoApiKey ?? process.env.CLOTHSY_API_KEY ?? "").trim();
    const willTryRemote = (input.preferRemote ?? true) && resolvedKey.length > 0;

    const job: TryOnJob = {
      id: `job-${randomUUID().slice(0, 8)}`,
      idempotencyKey: key,
      status: "queued",
      engine: willTryRemote ? "clothsy-api" : "local-compositor",
      modelId: model.id,
      garmentIds: garments.map((g) => g.id),
      selectedSizes: input.selectedSizes ?? {},
      lightingPreset: input.lightingPreset ?? "6500k",
      tuckMode: input.tuckMode ?? "untucked",
      remoteJobId: null,
      fallbackReason: null,
      resultSvg: null,
      resultUrl: null,
      fitAnalysis: null,
      colorHarmony: null,
      timeline: [{ status: "queued", timestamp: now, detail: "Try-on job accepted into queue." }],
      createdAt: now,
      updatedAt: now
    };

    this.store.saveJob(job);

    // Run async pipeline in background microtask so HTTP returns 202 immediately
    void this.processJob(job, resolvedKey, input.clothsyConfigOverride);
    return job;
  }

  async processJob(job: TryOnJob, apiKey: string, configOverride?: ClothsyConfig): Promise<TryOnJob> {
    try {
      this.transition(job, "preparing", "Running anthropometric fit and CIE Lab color analysis.");
      const model = this.store.getModel(job.modelId)!;
      const garments = job.garmentIds.map((id) => this.store.getGarment(id)!);

      job.fitAnalysis = analyzeOutfitFit(model, garments, job.selectedSizes);
      job.colorHarmony = analyzeOutfitColorHarmony(model.skinHex, garments, job.lightingPreset);

      const resolvedSizes: Record<string, SizeLabel> = {};
      for (const report of job.fitAnalysis.perGarment) {
        resolvedSizes[report.garmentId] = report.selectedSize;
      }
      job.selectedSizes = resolvedSizes;

      let engine: TryOnEngine = "local-compositor";
      const hasUsableUrls = Boolean(model.imageUrl && garments[0]?.imageUrl);

      if (job.engine === "clothsy-api" && apiKey.length > 0) {
        const client = new ClothsyClient({
          ...this.defaultClothsyConfig,
          ...configOverride,
          apiKey
        });

        if (hasUsableUrls) {
          this.transition(job, "remote_pending", "Dispatching try-on job to Clothsy AI API.");
          try {
            const remote = await client.runTryOn(
              {
                modelImageUrl: model.imageUrl!,
                garmentImageUrl: garments[0].imageUrl!,
                category: garments[0].category,
                consentGranted: true
              },
              (remoteId) => {
                job.remoteJobId = remoteId;
                this.store.saveJob(job);
              }
            );
            job.remoteJobId = remote.remoteJobId;
            job.resultUrl = remote.resultUrl;
            engine = "clothsy-api";
          } catch (err) {
            engine = "local-fallback";
            job.fallbackReason = err instanceof Error ? err.message : "Clothsy upstream error";
            this.transition(
              job,
              "compositing",
              `Clothsy unavailable (${job.fallbackReason}); falling back to local mesh compositor.`
            );
          }
        } else {
          engine = "local-fallback";
          job.fallbackReason = "Preset studio models use local SVG mesh rig (supply model & garment photo URLs for remote raster inference).";
          this.transition(job, "compositing", job.fallbackReason);
        }
      } else {
        this.transition(job, "compositing", "Compositing layered piecewise garment mesh locally.");
      }

      job.engine = engine;
      job.resultSvg = renderCompositeSvg({
        model,
        garments,
        selectedSizes: job.selectedSizes,
        lightingPreset: job.lightingPreset,
        tuckMode: job.tuckMode
      });

      this.transition(job, "succeeded", `Render complete via ${engine}.`);
      return job;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown try-on processing failure";
      this.transition(job, "failed", msg);
      return job;
    }
  }
}
