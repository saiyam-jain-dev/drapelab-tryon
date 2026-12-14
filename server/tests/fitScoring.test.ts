import { describe, expect, it } from "vitest";
import { DEFAULT_GARMENTS, DEFAULT_MODELS } from "../data/catalog.js";
import { analyzeOutfitFit, scoreGarmentFit } from "../engines/fitScoring.js";

describe("Anthropometric fit scoring engine", () => {
  it("recommends a smaller size for petite Sora vs athletic Arjun on the same shirt", () => {
    const shirt = DEFAULT_GARMENTS.find((g) => g.id === "garment-terracotta-shirt")!;
    const sora = DEFAULT_MODELS.find((m) => m.id === "model-sora")!;
    const arjun = DEFAULT_MODELS.find((m) => m.id === "model-arjun")!;

    const soraFit = scoreGarmentFit(sora, shirt);
    const arjunFit = scoreGarmentFit(arjun, shirt);

    expect(["XS", "S"]).toContain(soraFit.recommendedSize);
    expect(["M", "L"]).toContain(arjunFit.recommendedSize);
    expect(soraFit.confidenceScore).toBeGreaterThanOrEqual(75);
  });

  it("flags tight zones and elevated return risk when size is far too small", () => {
    const shirt = DEFAULT_GARMENTS.find((g) => g.id === "garment-terracotta-shirt")!;
    const devon = DEFAULT_MODELS.find((m) => m.id === "model-devon")!;

    const xsFit = scoreGarmentFit(devon, shirt, "XS");
    expect(xsFit.returnRiskBand).toBe("elevated");
    expect(xsFit.zones.some((z) => z.status === "tight")).toBe(true);
    expect(xsFit.recommendedSize).not.toBe("XS");
  });

  it("gives stretch garments forgiving ease compensation", () => {
    const ribKnit = DEFAULT_GARMENTS.find((g) => g.id === "garment-ivory-knit")!;
    const arjun = DEFAULT_MODELS.find((m) => m.id === "model-arjun")!;
    const report = scoreGarmentFit(arjun, ribKnit, "M");
    const chestZone = report.zones.find((z) => z.zone === "chest")!;
    expect(chestZone.effectiveCm).toBeGreaterThan(chestZone.garmentCm);
  });

  it("surfaces accessibility matches and warnings against model needs", () => {
    const devon = DEFAULT_MODELS.find((m) => m.id === "model-devon")!;
    const adaptiveJean = DEFAULT_GARMENTS.find((g) => g.id === "garment-indigo-denim")!;
    const standardChino = DEFAULT_GARMENTS.find((g) => g.id === "garment-sand-chino")!;

    const goodAnalysis = analyzeOutfitFit(devon, [adaptiveJean]);
    expect(goodAnalysis.accessibilityMatches.length).toBe(3);
    expect(goodAnalysis.accessibilityWarnings.length).toBe(0);

    const partialAnalysis = analyzeOutfitFit(devon, [standardChino]);
    expect(partialAnalysis.accessibilityWarnings.length).toBeGreaterThan(0);
  });
});
