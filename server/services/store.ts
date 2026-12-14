import fs from "node:fs";
import path from "node:path";
import type { GarmentItem, ModelProfile, SavedLook, TryOnJob } from "../../shared/types.js";
import { DEFAULT_GARMENTS, DEFAULT_MODELS } from "../data/catalog.js";

interface PersistedData {
  models: ModelProfile[];
  garments: GarmentItem[];
  looks: SavedLook[];
}

export class AppStore {
  private models: Map<string, ModelProfile> = new Map();
  private garments: Map<string, GarmentItem> = new Map();
  private jobs: Map<string, TryOnJob> = new Map();
  private idempotencyIndex: Map<string, string> = new Map();
  private looks: Map<string, SavedLook> = new Map();
  private readonly persistPath: string | null;

  constructor(options: { persistPath?: string | null } = {}) {
    this.persistPath = options.persistPath === undefined ? null : options.persistPath;
    for (const m of DEFAULT_MODELS) this.models.set(m.id, m);
    for (const g of DEFAULT_GARMENTS) this.garments.set(g.id, g);
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!this.persistPath || !fs.existsSync(this.persistPath)) return;
    try {
      const raw = fs.readFileSync(this.persistPath, "utf-8");
      const parsed = JSON.parse(raw) as Partial<PersistedData>;
      for (const m of parsed.models ?? []) this.models.set(m.id, m);
      for (const g of parsed.garments ?? []) this.garments.set(g.id, g);
      for (const l of parsed.looks ?? []) this.looks.set(l.id, l);
    } catch {
      // Ignore corrupt local cache and continue with catalog defaults
    }
  }

  private saveToDisk(): void {
    if (!this.persistPath) return;
    const dir = path.dirname(this.persistPath);
    fs.mkdirSync(dir, { recursive: true });
    const data: PersistedData = {
      models: Array.from(this.models.values()),
      garments: Array.from(this.garments.values()),
      looks: Array.from(this.looks.values())
    };
    fs.writeFileSync(this.persistPath, JSON.stringify(data, null, 2), "utf-8");
  }

  listModels(): ModelProfile[] {
    return Array.from(this.models.values(), ({ imageUrl, ...model }) => model);
  }

  getModel(id: string): ModelProfile | undefined {
    return this.models.get(id);
  }

  saveModel(model: ModelProfile): ModelProfile {
    this.models.set(model.id, model);
    this.saveToDisk();
    return model;
  }

  listGarments(): GarmentItem[] {
    return Array.from(this.garments.values(), ({ imageUrl, ...garment }) => garment);
  }

  getGarment(id: string): GarmentItem | undefined {
    return this.garments.get(id);
  }

  saveGarment(garment: GarmentItem): GarmentItem {
    this.garments.set(garment.id, garment);
    this.saveToDisk();
    return garment;
  }

  getJob(id: string): TryOnJob | undefined {
    const job = this.jobs.get(id);
    if (job && Date.now() - Date.parse(job.createdAt) >= 24 * 60 * 60_000) {
      this.jobs.delete(id);
      this.idempotencyIndex.delete(job.idempotencyKey);
      return undefined;
    }
    return job;
  }

  getJobByIdempotency(key: string): TryOnJob | undefined {
    const id = this.idempotencyIndex.get(key);
    return id ? this.getJob(id) : undefined;
  }

  saveJob(job: TryOnJob): TryOnJob {
    if (!this.jobs.has(job.id)) {
      for (const id of this.jobs.keys()) this.getJob(id);
    }
    this.jobs.set(job.id, job);
    this.idempotencyIndex.set(job.idempotencyKey, job.id);
    return job;
  }

  listJobs(): TryOnJob[] {
    return Array.from(this.jobs.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  listLooks(): SavedLook[] {
    return Array.from(this.looks.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  saveLook(look: SavedLook): SavedLook {
    this.looks.set(look.id, look);
    this.saveToDisk();
    return look;
  }

  deleteLook(id: string): boolean {
    const deleted = this.looks.delete(id);
    if (deleted) this.saveToDisk();
    return deleted;
  }
}
