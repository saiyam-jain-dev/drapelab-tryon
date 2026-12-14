import type { GarmentItem, SizeMeasurementSpec } from "./types.js";

export type GarmentInput = Omit<GarmentItem, "id" | "silhouette" | "sizeSpecs" | "imageUrl"> & SizeMeasurementSpec;

export function createGarment(d: GarmentInput, id: string): GarmentItem {
  return {
    id,
    name: d.name,
    brand: d.brand,
    category: d.category,
    primaryHex: d.primaryHex,
    accentHex: d.accentHex,
    fabric: d.fabric,
    stretchPct: d.stretchPct,
    formality: d.formality,
    seasons: d.seasons,
    priceUsd: d.priceUsd,
    resaleCircular: d.resaleCircular,
    accessibilityFeatures: d.accessibilityFeatures,
    accessibilityNotes: d.accessibilityNotes,
    silhouette: d.category === "bottom" ? "straight-jean" : d.category === "dress" ? "midi-dress" : "camp-shirt",
    sizeSpecs: {
      XS: { chestCm: d.chestCm - 8, waistCm: d.waistCm - 8, hipCm: d.hipCm - 8, shoulderCm: d.shoulderCm - 2, lengthCm: d.lengthCm - 2 },
      S: { chestCm: d.chestCm - 4, waistCm: d.waistCm - 4, hipCm: d.hipCm - 4, shoulderCm: d.shoulderCm - 1, lengthCm: d.lengthCm - 1 },
      M: { chestCm: d.chestCm, waistCm: d.waistCm, hipCm: d.hipCm, shoulderCm: d.shoulderCm, lengthCm: d.lengthCm },
      L: { chestCm: d.chestCm + 6, waistCm: d.waistCm + 6, hipCm: d.hipCm + 6, shoulderCm: d.shoulderCm + 2, lengthCm: d.lengthCm + 1 },
      XL: { chestCm: d.chestCm + 12, waistCm: d.waistCm + 12, hipCm: d.hipCm + 12, shoulderCm: d.shoulderCm + 3, lengthCm: d.lengthCm + 2 }
    }
  };
}
