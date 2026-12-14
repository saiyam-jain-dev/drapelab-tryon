import type { GarmentInput } from "../shared/garment";
import { previewApi } from "./previewApi";
import type {
  AccessibilityTag,
  CapsulePlan,
  ColorHarmonyReport,
  FitAnalysis,
  GarmentItem,
  LightingPreset,
  ModelProfile,
  SavedLook,
  SeasonTag,
  SizeLabel,
  TryOnJob,
  TryOnPhotos,
  TuckMode
} from "@shared/types";

export interface HealthResponse {
  status: string;
  clothsyConfigured: boolean;
  mode: "clothsy-configured" | "local-only";
  modelsCount: number;
  garmentsCount: number;
}

export interface AnalyzeResponse {
  fitAnalysis: FitAnalysis;
  colorHarmony: ColorHarmonyReport;
  resolvedSizes: Record<string, SizeLabel>;
  previewSvg: string;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return res.json() as Promise<T>;
}

const serverApi = {
  getHealth(): Promise<HealthResponse> {
    return requestJson<HealthResponse>("/api/health");
  },

  getModels(): Promise<{ models: ModelProfile[] }> {
    return requestJson("/api/models");
  },

  createModel(payload: Omit<ModelProfile, "id">): Promise<{ model: ModelProfile }> {
    return requestJson("/api/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  },

  getGarments(filters?: {
    category?: string;
    accessibility?: AccessibilityTag[];
    circularOnly?: boolean;
    season?: SeasonTag;
    search?: string;
  }): Promise<{ garments: GarmentItem[] }> {
    const params = new URLSearchParams();
    if (filters?.category && filters.category !== "all") params.set("category", filters.category);
    if (filters?.accessibility?.length) params.set("accessibility", filters.accessibility.join(","));
    if (filters?.circularOnly) params.set("circularOnly", "true");
    if (filters?.season) params.set("season", filters.season);
    if (filters?.search) params.set("search", filters.search);
    const qs = params.toString();
    return requestJson(`/api/garments${qs ? `?${qs}` : ""}`);
  },

  createGarment(payload: GarmentInput): Promise<{ garment: GarmentItem }> {
    return requestJson("/api/garments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  },

  analyze(payload: {
    modelId: string;
    garmentIds: string[];
    selectedSizes?: Record<string, SizeLabel>;
    lightingPreset: LightingPreset;
    tuckMode: TuckMode;
  }): Promise<AnalyzeResponse> {
    return requestJson("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  },

  enqueueTryOn(
    payload: {
      modelId: string;
      garmentIds: string[];
      selectedSizes?: Record<string, SizeLabel>;
      lightingPreset: LightingPreset;
      tuckMode: TuckMode;
      idempotencyKey?: string;
      photos?: TryOnPhotos;
    }
  ): Promise<{ job: TryOnJob }> {
    return requestJson("/api/tryons", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  },

  getTryOnJob(id: string): Promise<{ job: TryOnJob }> {
    return requestJson(`/api/tryons/${encodeURIComponent(id)}`);
  },

  buildCapsule(payload: {
    targetSize: number;
    season?: SeasonTag;
    circularOnly: boolean;
    garmentIds?: string[];
  }): Promise<{ plan: CapsulePlan }> {
    return requestJson("/api/capsules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  },

  getLooks(): Promise<{ looks: SavedLook[] }> {
    return requestJson("/api/looks");
  },

  saveLook(payload: Pick<SavedLook, "title" | "modelId" | "garmentIds" | "selectedSizes" | "lightingPreset" | "tuckMode" | "notes">): Promise<{ look: SavedLook }> {
    return requestJson("/api/looks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  },

  deleteLook(id: string): Promise<{ deleted: boolean }> {
    return requestJson(`/api/looks/${encodeURIComponent(id)}`, {
      method: "DELETE"
    });
  }
};

export type StudioApi = typeof serverApi;
export const staticPreview = import.meta.env.MODE === "preview";
export const api: StudioApi = staticPreview ? previewApi : serverApi;
