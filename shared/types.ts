export type GarmentCategory = "top" | "bottom" | "outerwear" | "dress" | "footwear";
export type FitPreference = "compression" | "tailored" | "relaxed" | "oversized";
export type SizeLabel = "XS" | "S" | "M" | "L" | "XL" | "2XL" | "3XL";
export type FabricType = "poplin" | "denim" | "knit" | "linen" | "wool" | "technical";
export type FormalityLevel = "casual" | "smart-casual" | "formal" | "athleisure";
export type SeasonTag = "spring" | "summer" | "fall" | "winter";
export type LightingPreset = "3200k" | "5000k" | "6500k";
export type TuckMode = "untucked" | "tucked";
export type PoseType = "front-neutral" | "relaxed-three-quarter" | "seated-accessible";

export type AccessibilityTag =
  | "magnetic-closures"
  | "wide-armhole"
  | "seated-rise"
  | "flat-seams"
  | "pull-on-waist"
  | "sensory-friendly";

export interface SizeMeasurementSpec {
  chestCm: number;
  waistCm: number;
  hipCm: number;
  shoulderCm: number;
  lengthCm: number;
}

export interface ModelProfile {
  id: string;
  name: string;
  tagline: string;
  heightCm: number;
  chestCm: number;
  waistCm: number;
  hipCm: number;
  shoulderCm: number;
  inseamCm: number;
  skinHex: string;
  pose: PoseType;
  fitPreference: FitPreference;
  accessibilityNeeds: AccessibilityTag[];
  imageUrl?: string;
}

export interface GarmentItem {
  id: string;
  name: string;
  brand: string;
  category: GarmentCategory;
  primaryHex: string;
  accentHex?: string;
  fabric: FabricType;
  stretchPct: number;
  formality: FormalityLevel;
  seasons: SeasonTag[];
  priceUsd: number;
  resaleCircular: boolean;
  accessibilityFeatures: AccessibilityTag[];
  accessibilityNotes: string;
  sizeSpecs: Partial<Record<SizeLabel, SizeMeasurementSpec>>;
  silhouette: string;
  imageUrl?: string;
}

export type ZoneTensionStatus = "optimal" | "snug" | "tight" | "roomy" | "oversized_drift";

export interface ZoneFitResult {
  zone: "shoulder" | "chest" | "waist" | "hip" | "length";
  bodyCm: number;
  garmentCm: number;
  effectiveCm: number;
  targetEaseCm: number;
  actualEaseCm: number;
  score: number;
  status: ZoneTensionStatus;
}

export interface GarmentFitReport {
  garmentId: string;
  garmentName: string;
  selectedSize: SizeLabel;
  recommendedSize: SizeLabel;
  alternativeSize: SizeLabel | null;
  confidenceScore: number;
  returnRiskBand: "low" | "moderate" | "elevated";
  zones: ZoneFitResult[];
  notes: string[];
}

export interface FitAnalysis {
  overallConfidence: number;
  returnRiskBand: "low" | "moderate" | "elevated";
  perGarment: GarmentFitReport[];
  accessibilityMatches: string[];
  accessibilityWarnings: string[];
}

export interface LabColor {
  L: number;
  a: number;
  b: number;
  chroma: number;
  hueDeg: number;
}

export type SkinUndertone = "warm" | "cool" | "neutral";

export interface SkinToneProfile {
  hex: string;
  lab: LabColor;
  itaDeg: number;
  undertone: SkinUndertone;
  depthBand: "very-light" | "light" | "intermediate" | "tan" | "brown" | "deep";
}

export interface ColorHarmonyReport {
  overallScore: number;
  skinProfile: SkinToneProfile;
  garmentLabs: Array<{
    garmentId: string;
    garmentName: string;
    hex: string;
    lab: LabColor;
    deltaEFromSkin: number;
    lightnessContrast: number;
  }>;
  harmonyPattern: "monochromatic" | "analogous" | "complementary" | "triadic" | "neutral-anchor" | "tension-clash";
  lightingShiftSummary: string;
  lightingDeltaE: number;
  explanation: string;
}

export type TryOnJobStatus =
  | "queued"
  | "preparing"
  | "remote_pending"
  | "compositing"
  | "succeeded"
  | "failed";

export type TryOnEngine = "clothsy-api" | "local-compositor" | "local-fallback";

export interface TryOnPhotos {
  modelImageUrl: string;
  garmentImageUrl: string;
  garmentId: string;
  consentGranted: true;
}

export interface TryOnJob {
  photoGarmentId: string | null;
  id: string;
  idempotencyKey: string;
  status: TryOnJobStatus;
  engine: TryOnEngine;
  modelId: string;
  garmentIds: string[];
  selectedSizes: Record<string, SizeLabel>;
  lightingPreset: LightingPreset;
  tuckMode: TuckMode;
  remoteJobId: string | null;
  fallbackReason: string | null;
  resultSvg: string | null;
  resultUrl: string | null;
  fitAnalysis: FitAnalysis | null;
  colorHarmony: ColorHarmonyReport | null;
  timeline: Array<{ status: TryOnJobStatus; timestamp: string; detail: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface SavedLook {
  id: string;
  title: string;
  modelId: string;
  garmentIds: string[];
  selectedSizes: Record<string, SizeLabel>;
  lightingPreset: LightingPreset;
  tuckMode: TuckMode;
  fitConfidence: number;
  harmonyScore: number;
  engine: TryOnEngine;
  previewSvg: string;
  previewUrl: string | null;
  notes: string;
  createdAt: string;
}

export interface CapsuleOutfit {
  garmentIds: string[];
  garmentNames: string[];
  compatibilityScore: number;
  harmonyScore: number;
  formality: FormalityLevel;
  summary: string;
}

export interface CapsulePlan {
  capsuleGarmentIds: string[];
  capsuleGarments: GarmentItem[];
  totalOutfitsYielded: number;
  highScoreOutfitsCount: number;
  averageCompatibility: number;
  topOutfits: CapsuleOutfit[];
  graphEdges: Array<{
    sourceId: string;
    targetId: string;
    weight: number;
    colorScore: number;
  }>;
}
