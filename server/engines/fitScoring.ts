import type {
  FitAnalysis,
  FitPreference,
  GarmentFitReport,
  GarmentItem,
  ModelProfile,
  SizeLabel,
  SizeMeasurementSpec,
  ZoneFitResult,
  ZoneTensionStatus
} from "../../shared/types.js";

const ORDERED_SIZES: SizeLabel[] = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];

const TARGET_EASE_CM: Record<FitPreference, { chest: number; waist: number; hip: number; shoulder: number }> = {
  compression: { chest: 0, waist: 0, hip: 0, shoulder: 0 },
  tailored: { chest: 4.5, waist: 2.5, hip: 4.0, shoulder: 1.0 },
  relaxed: { chest: 9.5, waist: 6.0, hip: 8.5, shoulder: 2.5 },
  oversized: { chest: 16.0, waist: 12.0, hip: 14.0, shoulder: 5.0 }
};

const ZONE_SIGMA: Record<ZoneFitResult["zone"], number> = {
  shoulder: 2.3,
  chest: 4.5,
  waist: 4.0,
  hip: 4.5,
  length: 5.5
};

function classifyStatus(errZ: number): ZoneTensionStatus {
  if (Math.abs(errZ) <= 0.75) return "optimal";
  if (errZ >= -1.5 && errZ < -0.75) return "snug";
  if (errZ < -1.5) return "tight";
  if (errZ > 0.75 && errZ <= 1.65) return "roomy";
  return "oversized_drift";
}

function zoneWeightsForCategory(category: GarmentItem["category"]): Record<ZoneFitResult["zone"], number> {
  switch (category) {
    case "bottom":
      return { shoulder: 0, chest: 0, waist: 0.35, hip: 0.4, length: 0.25 };
    case "top":
    case "outerwear":
      return { shoulder: 0.28, chest: 0.38, waist: 0.16, hip: 0.08, length: 0.1 };
    case "dress":
      return { shoulder: 0.18, chest: 0.28, waist: 0.24, hip: 0.22, length: 0.08 };
    case "footwear":
      return { shoulder: 0, chest: 0, waist: 0, hip: 0, length: 1 };
  }
}

function expectedLengthCm(model: ModelProfile, garment: GarmentItem): number {
  if (garment.category === "bottom") return model.inseamCm + 21; // outseam approx
  if (garment.category === "dress") return Math.round(model.heightCm * 0.67);
  if (garment.category === "footwear") return 26.5;
  return Math.round(model.heightCm * 0.4);
}

export function evaluateGarmentSize(
  model: ModelProfile,
  garment: GarmentItem,
  sizeLabel: SizeLabel,
  spec: SizeMeasurementSpec
): { score: number; zones: ZoneFitResult[]; notes: string[] } {
  const ease = TARGET_EASE_CM[model.fitPreference];
  const weights = zoneWeightsForCategory(garment.category);
  const stretchFactor = 1 + (garment.stretchPct * 0.65) / 100;

  const zoneInputs: Array<{
    zone: ZoneFitResult["zone"];
    bodyCm: number;
    garmentCm: number;
    targetEaseCm: number;
  }> = [
    { zone: "shoulder", bodyCm: model.shoulderCm, garmentCm: spec.shoulderCm, targetEaseCm: ease.shoulder },
    { zone: "chest", bodyCm: model.chestCm, garmentCm: spec.chestCm, targetEaseCm: ease.chest },
    { zone: "waist", bodyCm: model.waistCm, garmentCm: spec.waistCm, targetEaseCm: ease.waist },
    { zone: "hip", bodyCm: model.hipCm, garmentCm: spec.hipCm, targetEaseCm: ease.hip },
    {
      zone: "length",
      bodyCm: expectedLengthCm(model, garment),
      garmentCm: spec.lengthCm,
      targetEaseCm: 0
    }
  ];

  let weightedSum = 0;
  let totalWeight = 0;
  const zones: ZoneFitResult[] = [];
  const notes: string[] = [];

  for (const input of zoneInputs) {
    const w = weights[input.zone];
    if (w <= 0) continue;

    // Stretch only increases capacity when body+ease presses on garment
    const needsStretch = input.garmentCm < input.bodyCm + input.targetEaseCm * 0.6;
    const effectiveCm =
      input.zone === "length"
        ? input.garmentCm
        : Number((needsStretch ? input.garmentCm * stretchFactor : input.garmentCm).toFixed(1));

    const actualEaseCm = Number((effectiveCm - input.bodyCm).toFixed(1));
    const errZ = (effectiveCm - (input.bodyCm + input.targetEaseCm)) / ZONE_SIGMA[input.zone];
    const score = Math.max(8, Math.min(100, Math.round(100 * Math.exp(-0.5 * errZ * errZ))));
    const status = classifyStatus(errZ);

    zones.push({
      zone: input.zone,
      bodyCm: input.bodyCm,
      garmentCm: input.garmentCm,
      effectiveCm,
      targetEaseCm: input.targetEaseCm,
      actualEaseCm,
      score,
      status
    });

    if (status === "tight") {
      notes.push(
        `Size ${sizeLabel} runs tight at the ${input.zone} (${actualEaseCm >= 0 ? "+" : ""}${actualEaseCm} cm ease vs ${input.targetEaseCm} cm target).`
      );
    } else if (status === "oversized_drift") {
      notes.push(
        `Size ${sizeLabel} has extra volume at the ${input.zone} (+${actualEaseCm} cm ease).`
      );
    }

    weightedSum += score * w;
    totalWeight += w;
  }

  const finalScore = totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 85;
  if (garment.stretchPct >= 10) {
    notes.push(`${garment.stretchPct}% fabric stretch adds forgiving recovery across high-tension zones.`);
  }
  return { score: finalScore, zones, notes };
}

export function scoreGarmentFit(
  model: ModelProfile,
  garment: GarmentItem,
  requestedSize?: SizeLabel
): GarmentFitReport {
  const available = ORDERED_SIZES.filter((sz) => garment.sizeSpecs[sz] !== undefined);
  if (available.length === 0) {
    throw new Error(`Garment ${garment.id} has no sizeSpecs`);
  }

  const ranked = available
    .map((sz) => {
      const spec = garment.sizeSpecs[sz]!;
      return { sz, ...evaluateGarmentSize(model, garment, sz, spec) };
    })
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  const alt = ranked.length > 1 ? ranked[1].sz : null;

  const chosenLabel = requestedSize && garment.sizeSpecs[requestedSize] ? requestedSize : best.sz;
  const chosenEval = ranked.find((r) => r.sz === chosenLabel) ?? best;

  const hasTightZone = chosenEval.zones.some((z) => z.status === "tight");
  const returnRiskBand: GarmentFitReport["returnRiskBand"] =
    chosenEval.score >= 80 && !hasTightZone
      ? "low"
      : chosenEval.score >= 62
        ? "moderate"
        : "elevated";

  const notes = [...chosenEval.notes];
  if (best.sz !== chosenLabel) {
    notes.unshift(`Recommended size is ${best.sz} (${best.score}/100 fit confidence vs ${chosenEval.score}/100 for ${chosenLabel}).`);
  }

  return {
    garmentId: garment.id,
    garmentName: garment.name,
    selectedSize: chosenLabel,
    recommendedSize: best.sz,
    alternativeSize: alt,
    confidenceScore: chosenEval.score,
    returnRiskBand,
    zones: chosenEval.zones,
    notes
  };
}

export function analyzeOutfitFit(
  model: ModelProfile,
  garments: GarmentItem[],
  selectedSizes: Record<string, SizeLabel> = {}
): FitAnalysis {
  const perGarment = garments.map((g) => scoreGarmentFit(model, g, selectedSizes[g.id]));
  const overallConfidence =
    perGarment.length > 0
      ? Math.round(perGarment.reduce((sum, r) => sum + r.confidenceScore, 0) / perGarment.length)
      : 0;

  const returnRiskBand: FitAnalysis["returnRiskBand"] =
    overallConfidence >= 80 && perGarment.every((g) => g.returnRiskBand !== "elevated")
      ? "low"
      : overallConfidence >= 62
        ? "moderate"
        : "elevated";

  const accessibilityMatches: string[] = [];
  const accessibilityWarnings: string[] = [];

  for (const need of model.accessibilityNeeds) {
    const matched = garments.filter((g) => g.accessibilityFeatures.includes(need));
    if (matched.length > 0) {
      accessibilityMatches.push(
        `${need}: supported by ${matched.map((m) => m.name).join(", ")}.`
      );
    } else {
      accessibilityWarnings.push(
        `${need}: none of the selected garments list this adaptive feature.`
      );
    }
  }

  return {
    overallConfidence,
    returnRiskBand,
    perGarment,
    accessibilityMatches,
    accessibilityWarnings
  };
}
