import type {
  CapsuleOutfit,
  CapsulePlan,
  FormalityLevel,
  GarmentItem,
  SeasonTag
} from "../../shared/types.js";
import { scoreColorPair } from "./colorHarmony.js";

const FORMALITY_RANK: Record<FormalityLevel, number> = {
  athleisure: 0,
  casual: 1,
  "smart-casual": 2,
  formal: 3
};

const FABRIC_WEIGHT: Record<GarmentItem["fabric"], number> = {
  linen: 1,
  poplin: 2,
  technical: 2.5,
  knit: 3,
  denim: 3.5,
  wool: 4
};

function formalityCompatibility(a: FormalityLevel, b: FormalityLevel): number {
  const diff = Math.abs(FORMALITY_RANK[a] - FORMALITY_RANK[b]);
  if (diff === 0) return 96;
  if (diff === 1) return 80;
  if (diff === 2) return 54;
  return 32;
}

function seasonOverlapScore(a: SeasonTag[], b: SeasonTag[]): number {
  const overlap = a.filter((s) => b.includes(s)).length;
  if (overlap >= 2) return 95;
  if (overlap === 1) return 76;
  return 38;
}

function fabricBalanceScore(a: GarmentItem["fabric"], b: GarmentItem["fabric"]): number {
  const diff = Math.abs(FABRIC_WEIGHT[a] - FABRIC_WEIGHT[b]);
  if (diff <= 1) return 92;
  if (diff <= 2) return 75;
  return 54;
}

export function computeCompatibilityEdge(a: GarmentItem, b: GarmentItem): {
  weight: number;
  colorScore: number;
} {
  const color = scoreColorPair(a.primaryHex, b.primaryHex).score;
  const formality = formalityCompatibility(a.formality, b.formality);
  const season = seasonOverlapScore(a.seasons, b.seasons);
  const fabric = fabricBalanceScore(a.fabric, b.fabric);

  const weight = Math.round(color * 0.45 + formality * 0.25 + season * 0.15 + fabric * 0.15);
  return { weight, colorScore: color };
}

function areCategoriesPairable(a: GarmentItem, b: GarmentItem): boolean {
  if (a.category === b.category) return false;
  if ((a.category === "dress" && b.category === "top") || (b.category === "dress" && a.category === "top")) {
    return false;
  }
  if ((a.category === "dress" && b.category === "bottom") || (b.category === "dress" && a.category === "bottom")) {
    return false;
  }
  return true;
}

function enumerateOutfitsFromPool(
  pool: GarmentItem[],
  edgeMap: Map<string, { weight: number; colorScore: number }>
): CapsuleOutfit[] {
  const tops = pool.filter((g) => g.category === "top");
  const bottoms = pool.filter((g) => g.category === "bottom");
  const outers = pool.filter((g) => g.category === "outerwear");
  const dresses = pool.filter((g) => g.category === "dress");
  const shoes = pool.filter((g) => g.category === "footwear");

  const getEdge = (id1: string, id2: string) => {
    const key = id1 < id2 ? `${id1}::${id2}` : `${id2}::${id1}`;
    return edgeMap.get(key) ?? { weight: 65, colorScore: 70 };
  };

  const scoreGroup = (items: GarmentItem[]): CapsuleOutfit => {
    let sumWeight = 0;
    let sumColor = 0;
    let pairs = 0;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const e = getEdge(items[i].id, items[j].id);
        sumWeight += e.weight;
        sumColor += e.colorScore;
        pairs++;
      }
    }
    const compatibilityScore = pairs > 0 ? Math.round(sumWeight / pairs) : 80;
    const harmonyScore = pairs > 0 ? Math.round(sumColor / pairs) : 80;
    const avgFormality =
      items.reduce((acc, g) => acc + FORMALITY_RANK[g.formality], 0) / items.length;
    const formality: FormalityLevel =
      avgFormality >= 2.4 ? "formal" : avgFormality >= 1.5 ? "smart-casual" : "casual";

    return {
      garmentIds: items.map((i) => i.id),
      garmentNames: items.map((i) => i.name),
      compatibilityScore,
      harmonyScore,
      formality,
      summary: `${items.map((i) => i.fabric).join(" + ")} pairing (${compatibilityScore}/100 match)`
    };
  };

  const outfits: CapsuleOutfit[] = [];

  for (const t of tops) {
    for (const b of bottoms) {
      outfits.push(scoreGroup([t, b]));
      for (const o of outers) {
        outfits.push(scoreGroup([t, b, o]));
      }
      if (shoes.length > 0) {
        outfits.push(scoreGroup([t, b, shoes[0]]));
      }
    }
  }

  for (const d of dresses) {
    outfits.push(scoreGroup([d]));
    for (const o of outers) {
      outfits.push(scoreGroup([d, o]));
    }
  }

  return outfits.sort((a, b) => b.compatibilityScore - a.compatibilityScore);
}

export function buildCapsulePlan(
  wardrobe: GarmentItem[],
  targetSize = 6,
  seasonFilter?: SeasonTag,
  circularOnly = false
): CapsulePlan {
  let candidates = wardrobe.filter((g) => {
    if (seasonFilter && !g.seasons.includes(seasonFilter)) return false;
    if (circularOnly && !g.resaleCircular) return false;
    return true;
  });

  if (candidates.length < 3) {
    candidates = [...wardrobe];
  }

  const edgeMap = new Map<string, { weight: number; colorScore: number }>();
  const graphEdges: CapsulePlan["graphEdges"] = [];

  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      if (!areCategoriesPairable(candidates[i], candidates[j])) continue;
      const edge = computeCompatibilityEdge(candidates[i], candidates[j]);
      const key =
        candidates[i].id < candidates[j].id
          ? `${candidates[i].id}::${candidates[j].id}`
          : `${candidates[j].id}::${candidates[i].id}`;
      edgeMap.set(key, edge);
      graphEdges.push({
        sourceId: candidates[i].id,
        targetId: candidates[j].id,
        weight: edge.weight,
        colorScore: edge.colorScore
      });
    }
  }

  // Greedy submodular selection: pick core categories first, then maximize high-scoring outfits (>= 72)
  const k = Math.max(2, Math.min(targetSize, candidates.length));
  const selected: GarmentItem[] = [];
  const usedIds = new Set<string>();

  const seedTop = candidates.find((g) => g.category === "top");
  const seedBottom = candidates.find((g) => g.category === "bottom");
  if (seedTop) {
    selected.push(seedTop);
    usedIds.add(seedTop.id);
  }
  if (seedBottom && selected.length < k) {
    selected.push(seedBottom);
    usedIds.add(seedBottom.id);
  }

  while (selected.length < k) {
    let bestItem: GarmentItem | null = null;
    let bestObjective = -1;

    for (const cand of candidates) {
      if (usedIds.has(cand.id)) continue;
      const trial = [...selected, cand];
      const trialOutfits = enumerateOutfitsFromPool(trial, edgeMap);
      const highYield = trialOutfits.filter((o) => o.compatibilityScore >= 72).length;
      const avgScore =
        trialOutfits.length > 0
          ? trialOutfits.reduce((s, o) => s + o.compatibilityScore, 0) / trialOutfits.length
          : 0;
      const categoryDiversityBonus = trial.some((x) => x.id !== cand.id && x.category === cand.category)
        ? 0
        : 12;
      const objective = highYield * 15 + avgScore + categoryDiversityBonus;
      if (objective > bestObjective) {
        bestObjective = objective;
        bestItem = cand;
      }
    }

    if (!bestItem) break;
    selected.push(bestItem);
    usedIds.add(bestItem.id);
  }

  const allOutfits = enumerateOutfitsFromPool(selected, edgeMap);
  const highScoreOutfits = allOutfits.filter((o) => o.compatibilityScore >= 72);
  const averageCompatibility =
    allOutfits.length > 0
      ? Math.round(allOutfits.reduce((sum, o) => sum + o.compatibilityScore, 0) / allOutfits.length)
      : 0;

  const selectedIdSet = new Set(selected.map((s) => s.id));
  const capsuleEdges = graphEdges.filter(
    (e) => selectedIdSet.has(e.sourceId) && selectedIdSet.has(e.targetId)
  );

  return {
    capsuleGarmentIds: selected.map((s) => s.id),
    capsuleGarments: selected,
    totalOutfitsYielded: allOutfits.length,
    highScoreOutfitsCount: highScoreOutfits.length,
    averageCompatibility,
    topOutfits: allOutfits.slice(0, 8),
    graphEdges: capsuleEdges
  };
}
