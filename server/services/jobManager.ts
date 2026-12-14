import { createHash, randomUUID } from "node:crypto";
import type {
  LightingPreset,
  SizeLabel,
  TryOnPhotos,
  TryOnJob,
  TryOnJobStatus,
  TuckMode
} from "../../shared/types.js";
import { analyzeOutfitColorHarmony } from "../engines/colorHarmony.js";
import { analyzeOutfitFit } from "../engines/fitScoring.js";
import { renderCompositeSvg } from "../engines/meshCompositor.js";
import { ClothsyClient, ClothsyClientError, type ClothsyConfig } from "./clothsyClient.js";
import type { AppStore } from "./store.js";

export interface EnqueueTryOnInput {
  modelId: string;
  garmentIds: string[];
  selectedSizes?: Record<string, SizeLabel>;
  lightingPreset?: LightingPreset;
  tuckMode?: TuckMode;
  idempotencyKey?: string;
  photos?: TryOnPhotos;
}

export class JobManager {
  private readonly store: AppStore;
  private readonly defaultClothsyConfig: ClothsyConfig;

  constructor(store: AppStore, defaultClothsyConfig: ClothsyConfig = {}) {
    this.store = store;
    this.defaultClothsyConfig = defaultClothsyConfig;
  }

  isConfigured(): boolean {
    return Boolean((this.defaultClothsyConfig.apiKey ?? process.env.CLOTHSY_API_KEY ?? "").trim());
  }

  private transition(job: TryOnJob, status: TryOnJobStatus, detail: string): void {
    const now = new Date().toISOString();
    job.status = status;
    job.updatedAt = now;
    job.timeline.push({ status, timestamp: now, detail });
    this.store.saveJob(job);
  }

  enqueue(input: EnqueueTryOnInput): TryOnJob {
    const photos = input.photos;
    if (photos && (!photos.consentGranted || !input.garmentIds.includes(photos.garmentId))) {
      throw new Error("Confirm consent and choose a garment in this outfit.");
    }
    const attempt = input.idempotencyKey?.trim() || (photos ? randomUUID() : "local");
    const key = createHash("sha256")
      .update(JSON.stringify([attempt, input.modelId, input.garmentIds, input.selectedSizes, input.lightingPreset, input.tuckMode, photos]))
      .digest("hex");

    const existing = this.store.getJobByIdempotency(key);
    if (existing && existing.status !== "failed") return existing;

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
    const resolvedKey = (this.defaultClothsyConfig.apiKey ?? process.env.CLOTHSY_API_KEY ?? "").trim();
    if (photos && !resolvedKey) throw new Error("Set CLOTHSY_API_KEY on the server for photo try-on.");

    const job: TryOnJob = {
      id: `job-${randomUUID()}`,
      idempotencyKey: key,
      status: "queued",
      photoGarmentId: photos?.garmentId ?? null,
      engine: photos ? "clothsy-api" : "local-compositor",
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
    void this.processJob(job, resolvedKey, photos);
    return job;
  }

  private async processJob(job: TryOnJob, apiKey: string, photos?: TryOnPhotos): Promise<TryOnJob> {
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

      if (photos) {
        const garment = garments.find(g => g.id === photos.garmentId)!;
        this.transition(job, "remote_pending", `Sending two photos to Clothsy for ${garment.name}.`);
        try {
          const client = new ClothsyClient({ ...this.defaultClothsyConfig, apiKey });
          const remote = await client.runTryOn(
            { ...photos, title: garment.name, idempotencyKey: job.idempotencyKey },
            (remoteId) => {
              job.remoteJobId = remoteId;
              this.store.saveJob(job);
            }
          );
          job.resultUrl = remote.resultUrl;
        } catch (err) {
          job.engine = "local-fallback";
          job.fallbackReason = err instanceof ClothsyClientError
            ? err.message
            : "Could not reach Clothsy. Check your connection before retrying.";
          this.transition(job, "compositing", "Showing the local sketch because the photo preview failed.");
        }
      } else {
        this.transition(job, "compositing", "Drawing the selected outfit locally.");
      }

      job.resultSvg = renderCompositeSvg({
        model,
        garments,
        selectedSizes: job.selectedSizes,
        lightingPreset: job.lightingPreset,
        tuckMode: job.tuckMode
      });

      this.transition(job, "succeeded", `Preview complete via ${job.engine}.`);
      return job;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown try-on processing failure";
      this.transition(job, "failed", msg);
      return job;
    }
  }
}
