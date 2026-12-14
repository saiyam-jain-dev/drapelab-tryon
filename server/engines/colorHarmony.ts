import type {
  ColorHarmonyReport,
  GarmentItem,
  LabColor,
  LightingPreset,
  SkinToneProfile,
  SkinUndertone
} from "../../shared/types.js";

function parseHex(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function linearizeChannel(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

export function hexToLab(hex: string): LabColor {
  const [rRaw, gRaw, bRaw] = parseHex(hex);
  const r = linearizeChannel(rRaw);
  const g = linearizeChannel(gRaw);
  const b = linearizeChannel(bRaw);

  // D65 sRGB -> XYZ
  const X = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const Z = 0.0193339 * r + 0.119192 * g + 0.9503041 * b;

  // D65 reference white
  const Xn = 0.95047;
  const Yn = 1.0;
  const Zn = 1.08883;

  const fx = labF(X / Xn);
  const fy = labF(Y / Yn);
  const fz = labF(Z / Zn);

  const L = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const bLab = 200 * (fy - fz);
  const chroma = Math.hypot(a, bLab);
  const hueDeg = ((Math.atan2(bLab, a) * 180) / Math.PI + 360) % 360;

  return {
    L: Number(L.toFixed(2)),
    a: Number(a.toFixed(2)),
    b: Number(bLab.toFixed(2)),
    chroma: Number(chroma.toFixed(2)),
    hueDeg: Number(hueDeg.toFixed(1))
  };
}

export function deltaE76(c1: LabColor, c2: LabColor): number {
  return Number(Math.hypot(c1.L - c2.L, c1.a - c2.a, c1.b - c2.b).toFixed(2));
}

/**
 * Computes CIEDE2000 perceptual color difference for textile & skin comparisons.
 */
export function deltaE2000(c1: LabColor, c2: LabColor): number {
  const deg2rad = Math.PI / 180;
  const rad2deg = 180 / Math.PI;

  const C1 = Math.hypot(c1.a, c1.b);
  const C2 = Math.hypot(c2.a, c2.b);
  const Cbar = (C1 + C2) / 2;
  const Cbar7 = Math.pow(Cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

  const a1Prime = (1 + G) * c1.a;
  const a2Prime = (1 + G) * c2.a;
  const C1Prime = Math.hypot(a1Prime, c1.b);
  const C2Prime = Math.hypot(a2Prime, c2.b);

  const hPrime = (a: number, b: number) => {
    if (a === 0 && b === 0) return 0;
    const angle = Math.atan2(b, a) * rad2deg;
    return angle >= 0 ? angle : angle + 360;
  };
  const h1Prime = hPrime(a1Prime, c1.b);
  const h2Prime = hPrime(a2Prime, c2.b);

  const dLPrime = c2.L - c1.L;
  const dCPrime = C2Prime - C1Prime;

  let dhPrime = 0;
  if (C1Prime * C2Prime !== 0) {
    const diff = h2Prime - h1Prime;
    if (Math.abs(diff) <= 180) dhPrime = diff;
    else if (diff > 180) dhPrime = diff - 360;
    else dhPrime = diff + 360;
  }
  const dHPrime = 2 * Math.sqrt(C1Prime * C2Prime) * Math.sin((dhPrime / 2) * deg2rad);

  const LbarPrime = (c1.L + c2.L) / 2;
  const CbarPrime = (C1Prime + C2Prime) / 2;

  let hbarPrime = h1Prime + h2Prime;
  if (C1Prime * C2Prime !== 0) {
    if (Math.abs(h1Prime - h2Prime) <= 180) hbarPrime = (h1Prime + h2Prime) / 2;
    else if (h1Prime + h2Prime < 360) hbarPrime = (h1Prime + h2Prime + 360) / 2;
    else hbarPrime = (h1Prime + h2Prime - 360) / 2;
  }

  const T =
    1 -
    0.17 * Math.cos((hbarPrime - 30) * deg2rad) +
    0.24 * Math.cos(2 * hbarPrime * deg2rad) +
    0.32 * Math.cos((3 * hbarPrime + 6) * deg2rad) -
    0.2 * Math.cos((4 * hbarPrime - 63) * deg2rad);

  const dTheta = 30 * Math.exp(-Math.pow((hbarPrime - 275) / 25, 2));
  const CbarPrime7 = Math.pow(CbarPrime, 7);
  const Rc = 2 * Math.sqrt(CbarPrime7 / (CbarPrime7 + Math.pow(25, 7)));
  const LbarMinus50Sq = Math.pow(LbarPrime - 50, 2);
  const Sl = 1 + (0.015 * LbarMinus50Sq) / Math.sqrt(20 + LbarMinus50Sq);
  const Sc = 1 + 0.045 * CbarPrime;
  const Sh = 1 + 0.015 * CbarPrime * T;
  const Rt = -Math.sin(2 * dTheta * deg2rad) * Rc;

  const dE = Math.sqrt(
    Math.pow(dLPrime / Sl, 2) +
      Math.pow(dCPrime / Sc, 2) +
      Math.pow(dHPrime / Sh, 2) +
      Rt * (dCPrime / Sc) * (dHPrime / Sh)
  );
  return Number(dE.toFixed(2));
}

export function classifySkinTone(hex: string): SkinToneProfile {
  const lab = hexToLab(hex);
  const itaDeg = Number(((Math.atan2(lab.L - 50, Math.max(0.5, lab.b)) * 180) / Math.PI).toFixed(1));
  const warmthIndex = lab.b - 0.35 * lab.a;

  let undertone: SkinUndertone = "neutral";
  if (warmthIndex > 11.5) undertone = "warm";
  else if (warmthIndex < 6.5) undertone = "cool";

  let depthBand: SkinToneProfile["depthBand"] = "intermediate";
  if (itaDeg > 55) depthBand = "very-light";
  else if (itaDeg > 41) depthBand = "light";
  else if (itaDeg > 28) depthBand = "intermediate";
  else if (itaDeg > 10) depthBand = "tan";
  else if (itaDeg > -30) depthBand = "brown";
  else depthBand = "deep";

  return { hex, lab, itaDeg, undertone, depthBand };
}

function applyLightingShift(lab: LabColor, preset: LightingPreset): LabColor {
  if (preset === "6500k") return lab;
  if (preset === "3200k") {
    return {
      ...lab,
      L: Math.min(100, Number((lab.L * 0.98).toFixed(2))),
      a: Number((lab.a + 3.2).toFixed(2)),
      b: Number((lab.b + 9.5).toFixed(2)),
      chroma: Number(Math.hypot(lab.a + 3.2, lab.b + 9.5).toFixed(2)),
      hueDeg: Number((((Math.atan2(lab.b + 9.5, lab.a + 3.2) * 180) / Math.PI + 360) % 360).toFixed(1))
    };
  }
  // 5000k daylight balanced
  return {
    ...lab,
    a: Number((lab.a + 0.8).toFixed(2)),
    b: Number((lab.b + 2.4).toFixed(2)),
    chroma: Number(Math.hypot(lab.a + 0.8, lab.b + 2.4).toFixed(2)),
    hueDeg: Number((((Math.atan2(lab.b + 2.4, lab.a + 0.8) * 180) / Math.PI + 360) % 360).toFixed(1))
  };
}

function hueDiffDeg(h1: number, h2: number): number {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

export function scoreColorPair(hexA: string, hexB: string): {
  score: number;
  pattern: ColorHarmonyReport["harmonyPattern"];
} {
  const labA = hexToLab(hexA);
  const labB = hexToLab(hexB);

  // Neutral anchors (low chroma grays, ivory, charcoal, navy-black) pair broadly
  if (labA.chroma < 14 || labB.chroma < 14) {
    const contrast = Math.abs(labA.L - labB.L);
    const score = Math.min(96, Math.round(76 + Math.min(20, contrast * 0.4)));
    return { score, pattern: "neutral-anchor" };
  }

  const dH = hueDiffDeg(labA.hueDeg, labB.hueDeg);
  const contrastL = Math.abs(labA.L - labB.L);
  let pattern: ColorHarmonyReport["harmonyPattern"] = "analogous";
  let base = 74;

  if (dH <= 18) {
    pattern = "monochromatic";
    base = contrastL >= 18 ? 88 : 73;
  } else if (dH <= 50) {
    pattern = "analogous";
    base = 84;
  } else if (dH >= 150) {
    pattern = "complementary";
    base = 86;
  } else if (dH >= 105 && dH <= 135) {
    pattern = "triadic";
    base = 80;
  } else {
    // 51..104 or 136..149: muddy overlap when both are high chroma
    const bothSaturated = labA.chroma > 28 && labB.chroma > 28;
    pattern = bothSaturated ? "tension-clash" : "analogous";
    base = bothSaturated ? 56 : 71;
  }

  const contrastBonus = contrastL >= 15 ? Math.min(10, (contrastL - 15) * 0.25) : -8;
  return {
    score: Math.max(25, Math.min(98, Math.round(base + contrastBonus))),
    pattern
  };
}

export function analyzeOutfitColorHarmony(
  skinHex: string,
  garments: GarmentItem[],
  lightingPreset: LightingPreset = "6500k"
): ColorHarmonyReport {
  const skinProfile = classifySkinTone(skinHex);
  const litSkinLab = applyLightingShift(skinProfile.lab, lightingPreset);

  const garmentLabs = garments.map((g) => {
    const baseLab = hexToLab(g.primaryHex);
    const litLab = applyLightingShift(baseLab, lightingPreset);
    const dE = deltaE2000(litSkinLab, litLab);
    const lightnessContrast = Number(Math.abs(litSkinLab.L - litLab.L).toFixed(1));
    return {
      garmentId: g.id,
      garmentName: g.name,
      hex: g.primaryHex,
      lab: litLab,
      deltaEFromSkin: dE,
      lightnessContrast
    };
  });

  // Evaluate skin-to-garment harmony (especially top/dress/outerwear near face)
  let skinPairSum = 0;
  let skinWeightSum = 0;
  garmentLabs.forEach((gl, idx) => {
    const g = garments[idx];
    const nearFaceWeight = g.category === "top" || g.category === "dress" || g.category === "outerwear" ? 1.5 : 0.7;
    const isNeutral = gl.lab.chroma < 14;
    const warmGarment = gl.lab.b > 6 || gl.lab.a > 12;
    const coolGarment = gl.lab.b < -4;

    let undertoneScore = 78;
    if (isNeutral) {
      undertoneScore = 86;
    } else if (skinProfile.undertone === "warm") {
      undertoneScore = warmGarment ? 90 : coolGarment ? 72 : 80;
    } else if (skinProfile.undertone === "cool") {
      undertoneScore = coolGarment ? 90 : warmGarment ? 71 : 80;
    } else {
      undertoneScore = 84;
    }

    // Penalize wash-out when lightness and chroma are both too close to skin
    if (gl.deltaEFromSkin < 14) {
      undertoneScore -= 18;
    } else if (gl.lightnessContrast > 20) {
      undertoneScore += 6;
    }

    skinPairSum += undertoneScore * nearFaceWeight;
    skinWeightSum += nearFaceWeight;
  });

  const skinGarmentScore = skinWeightSum > 0 ? skinPairSum / skinWeightSum : 80;

  // Evaluate garment-to-garment harmony
  let pairScores: number[] = [];
  let dominantPattern: ColorHarmonyReport["harmonyPattern"] = "neutral-anchor";
  for (let i = 0; i < garments.length; i++) {
    for (let j = i + 1; j < garments.length; j++) {
      const res = scoreColorPair(garments[i].primaryHex, garments[j].primaryHex);
      pairScores.push(res.score);
      if (res.pattern !== "neutral-anchor") {
        dominantPattern = res.pattern;
      }
    }
  }

  const interGarmentScore =
    pairScores.length > 0 ? pairScores.reduce((acc, s) => acc + s, 0) / pairScores.length : 86;

  const overallScore = Math.max(
    20,
    Math.min(99, Math.round(skinGarmentScore * 0.55 + interGarmentScore * 0.45))
  );

  // Measure lighting drift between studio 6500K and selected preset
  const primaryGarment = garments[0];
  const lightingDeltaE = primaryGarment
    ? deltaE2000(hexToLab(primaryGarment.primaryHex), applyLightingShift(hexToLab(primaryGarment.primaryHex), lightingPreset))
    : 0;

  const lightingShiftSummary =
    lightingPreset === "3200k"
      ? `Indoor 3200K tungsten shifts tones warmer (+9.5 b*, Delta-E ${lightingDeltaE}).`
      : lightingPreset === "5000k"
        ? `Natural 5000K daylight keeps saturation balanced (Delta-E ${lightingDeltaE}).`
        : "Studio 6500K D65 reference white gives true fabric chromaticity.";

  const explanation =
    overallScore >= 82
      ? `Strong ${dominantPattern} balance against ${skinProfile.undertone} (${skinProfile.depthBand}) skin tone with clear lightness separation.`
      : overallScore >= 68
        ? `Workable pairing for a ${skinProfile.undertone} undertone; adding a neutral layer improves contrast near the collar.`
        : `Low lightness separation or chroma clash detected against ${skinProfile.undertone} skin tone.`;

  return {
    overallScore,
    skinProfile,
    garmentLabs,
    harmonyPattern: dominantPattern,
    lightingShiftSummary,
    lightingDeltaE,
    explanation
  };
}
