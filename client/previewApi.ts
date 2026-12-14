import type { StudioApi } from "./api";
import type { SavedLook } from "@shared/types";
import { createGarment } from "../shared/garment";
import { DEFAULT_GARMENTS, DEFAULT_MODELS } from "../server/data/catalog";
import { buildCapsulePlan } from "../server/engines/capsuleGraph";
import { analyzeOutfitFit } from "../server/engines/fitScoring";
import { analyzeOutfitColorHarmony } from "../server/engines/colorHarmony";
import { renderCompositeSvg } from "../server/engines/meshCompositor";

// The static build keeps all edits in this page's memory. It has no server or API key.
const models = [...DEFAULT_MODELS];
const wardrobe = [...DEFAULT_GARMENTS];
const looks: SavedLook[] = [];

export const previewApi: StudioApi = {
  async getHealth() {
    return {
      status: "ok", clothsyConfigured: false, mode: "local-only",
      modelsCount: models.length, garmentsCount: wardrobe.length
    };
  },
  async getModels() { return { models: [...models] }; },
  async getGarments() { return { garments: [...wardrobe] }; },
  async getLooks() { return { looks: [...looks] }; },
  async createModel(input) {
    const model = { ...input, id: `model-${crypto.randomUUID()}` };
    models.push(model);
    return { model };
  },
  async createGarment(input) {
    const garment = createGarment(input, `garment-${crypto.randomUUID()}`);
    wardrobe.push(garment);
    return { garment };
  },
  async analyze(input) {
    const model = models.find(m => m.id === input.modelId)!;
    const garments = input.garmentIds.map(id => wardrobe.find(g => id === g.id)!);
    const fitAnalysis = analyzeOutfitFit(model, garments, input.selectedSizes);
    const colorHarmony = analyzeOutfitColorHarmony(model.skinHex, garments, input.lightingPreset);
    const resolvedSizes = Object.fromEntries(fitAnalysis.perGarment.map(r => [r.garmentId, r.selectedSize]));
    const previewSvg = renderCompositeSvg({ ...input, model, garments, selectedSizes: resolvedSizes });
    return { fitAnalysis, colorHarmony, resolvedSizes, previewSvg };
  },
  async saveLook(input) {
    const result = await previewApi.analyze(input);
    const look: SavedLook = {
      ...input, id: crypto.randomUUID(), createdAt: new Date().toISOString(),
      engine: "local-compositor", selectedSizes: result.resolvedSizes,
      previewSvg: result.previewSvg, previewUrl: null,
      fitConfidence: result.fitAnalysis.overallConfidence, harmonyScore: result.colorHarmony.overallScore
    };
    looks.unshift(look);
    return { look };
  },
  async deleteLook(id) {
    const index = looks.findIndex(l => l.id === id);
    if (index >= 0) looks.splice(index, 1);
    return { deleted: index >= 0 };
  },
  async buildCapsule({ targetSize, season, circularOnly, garmentIds }) {
    const pool = wardrobe.filter(g => !garmentIds || garmentIds.includes(g.id));
    return { plan: buildCapsulePlan(pool, targetSize, season, circularOnly) };
  },
  async enqueueTryOn() { throw new Error("Photo try-on requires the server build."); },
  async getTryOnJob() { throw new Error("Photo try-on requires the server build."); }
};
