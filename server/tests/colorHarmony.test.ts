import { describe, expect, it } from "vitest";
import { DEFAULT_GARMENTS } from "../data/catalog.js";
import {
  analyzeOutfitColorHarmony,
  classifySkinTone,
  deltaE2000,
  deltaE76,
  hexToLab,
  scoreColorPair
} from "../engines/colorHarmony.js";

describe("CIE Lab color harmony engine", () => {
  it("converts reference sRGB white and black to expected CIE Lab coordinates", () => {
    const white = hexToLab("#FFFFFF");
    const black = hexToLab("#000000");
    expect(white.L).toBeCloseTo(100, 1);
    expect(Math.abs(white.a)).toBeLessThan(0.2);
    expect(Math.abs(white.b)).toBeLessThan(0.2);
    expect(black.L).toBe(0);
    expect(deltaE76(white, black)).toBeCloseTo(100, 1);
  });

  it("computes symmetric CIEDE2000 distance", () => {
    const terracotta = hexToLab("#C45C3E");
    const cobalt = hexToLab("#2A4D8F");
    const d1 = deltaE2000(terracotta, cobalt);
    const d2 = deltaE2000(cobalt, terracotta);
    expect(d1).toBeGreaterThan(35);
    expect(d1).toBe(d2);
  });

  it("classifies ITA depth bands and undertones accurately", () => {
    const deep = classifySkinTone("#5A3623");
    const fairCool = classifySkinTone("#F0D3D0");
    const oliveWarm = classifySkinTone("#B8845E");

    expect(deep.depthBand).toMatch(/brown|deep/);
    expect(fairCool.depthBand).toMatch(/light|very-light/);
    expect(fairCool.undertone).toBe("cool");
    expect(oliveWarm.undertone).toBe("warm");
  });

  it("scores neutral anchors high and detects lighting warmth shift at 3200K", () => {
    const pair = scoreColorPair("#EAE2D3", "#24344D");
    expect(pair.pattern).toBe("neutral-anchor");
    expect(pair.score).toBeGreaterThanOrEqual(80);

    const outfit = DEFAULT_GARMENTS.slice(0, 2);
    const studio = analyzeOutfitColorHarmony("#B8845E", outfit, "6500k");
    const tungsten = analyzeOutfitColorHarmony("#B8845E", outfit, "3200k");

    expect(studio.lightingDeltaE).toBe(0);
    expect(tungsten.lightingDeltaE).toBeGreaterThan(2);
    expect(tungsten.overallScore).toBeGreaterThan(40);
  });
});
