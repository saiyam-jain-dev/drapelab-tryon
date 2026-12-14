import type {
  GarmentItem,
  LightingPreset,
  ModelProfile,
  SizeLabel,
  TuckMode
} from "../../shared/types.js";

interface RigPoints {
  cx: number;
  headY: number;
  neckY: number;
  shoulderY: number;
  chestY: number;
  waistY: number;
  hipY: number;
  kneeY: number;
  ankleY: number;
  shoulderHalf: number;
  chestHalf: number;
  waistHalf: number;
  hipHalf: number;
  thighHalf: number;
  ankleHalf: number;
  seated: boolean;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function darkenHex(hex: string, factor: number): string {
  const clean = hex.replace("#", "");
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - factor)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - factor)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - factor)));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function lightenHex(hex: string, factor: number): string {
  const clean = hex.replace("#", "");
  const r = Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) + (255 - parseInt(clean.slice(0, 2), 16)) * factor));
  const g = Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) + (255 - parseInt(clean.slice(2, 4), 16)) * factor));
  const b = Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) + (255 - parseInt(clean.slice(4, 6)) * 0) * 0));
  const bVal = Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) + (255 - parseInt(clean.slice(4, 6), 16)) * factor));
  void b;
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${bVal.toString(16).padStart(2, "0")}`;
}

function buildAnatomicalRig(model: ModelProfile): RigPoints {
  const cx = 210;
  const seated = model.pose === "seated-accessible";
  const heightScale = Math.max(0.88, Math.min(1.12, model.heightCm / 172));
  const shoulderHalf = Math.max(42, Math.min(72, model.shoulderCm * 1.24));
  const chestHalf = Math.max(36, Math.min(68, (model.chestCm / Math.PI) * 1.62));
  const waistHalf = Math.max(28, Math.min(62, (model.waistCm / Math.PI) * 1.56));
  const hipHalf = Math.max(38, Math.min(72, (model.hipCm / Math.PI) * 1.65));

  const shoulderY = 148;
  const torsoLen = 146 * heightScale;
  const waistY = Math.round(shoulderY + torsoLen * 0.68);
  const hipY = Math.round(shoulderY + torsoLen);
  const kneeY = seated ? hipY + 46 : Math.round(hipY + 115 * heightScale);
  const ankleY = seated ? hipY + 148 : Math.round(hipY + 232 * heightScale);

  return {
    cx,
    headY: 88,
    neckY: 126,
    shoulderY,
    chestY: Math.round(shoulderY + torsoLen * 0.34),
    waistY,
    hipY,
    kneeY,
    ankleY: Math.min(568, ankleY),
    shoulderHalf,
    chestHalf,
    waistHalf,
    hipHalf,
    thighHalf: Math.round(hipHalf * 0.46),
    ankleHalf: 11,
    seated
  };
}

function sizeMultiplier(size?: SizeLabel): number {
  switch (size) {
    case "XS":
      return 0.93;
    case "S":
      return 0.97;
    case "M":
      return 1.0;
    case "L":
      return 1.05;
    case "XL":
      return 1.1;
    case "2XL":
      return 1.16;
    case "3XL":
      return 1.22;
    default:
      return 1.0;
  }
}

function fabricPatternDef(garment: GarmentItem): string {
  const pid = `pat-${garment.id}`;
  const dark = darkenHex(garment.primaryHex, 0.14);
  const light = lightenHex(garment.primaryHex, 0.12);
  if (garment.fabric === "denim") {
    return `<pattern id="${pid}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
      <rect width="8" height="8" fill="${garment.primaryHex}" />
      <line x1="0" y1="0" x2="0" y2="8" stroke="${dark}" stroke-width="1.4" opacity="0.42" />
      <line x1="4" y1="0" x2="4" y2="8" stroke="${light}" stroke-width="0.9" opacity="0.22" />
    </pattern>`;
  }
  if (garment.fabric === "knit") {
    return `<pattern id="${pid}" width="6" height="8" patternUnits="userSpaceOnUse">
      <rect width="6" height="8" fill="${garment.primaryHex}" />
      <line x1="2" y1="0" x2="2" y2="8" stroke="${dark}" stroke-width="1.2" opacity="0.28" />
      <line x1="5" y1="0" x2="5" y2="8" stroke="${light}" stroke-width="0.8" opacity="0.18" />
    </pattern>`;
  }
  if (garment.fabric === "linen" || garment.fabric === "wool") {
    return `<pattern id="${pid}" width="10" height="10" patternUnits="userSpaceOnUse">
      <rect width="10" height="10" fill="${garment.primaryHex}" />
      <line x1="0" y1="3" x2="10" y2="3" stroke="${dark}" stroke-width="0.8" opacity="0.22" />
      <line x1="5" y1="0" x2="5" y2="10" stroke="${light}" stroke-width="0.7" opacity="0.18" />
    </pattern>`;
  }
  return `<pattern id="${pid}" width="6" height="6" patternUnits="userSpaceOnUse">
    <rect width="6" height="6" fill="${garment.primaryHex}" />
    <circle cx="3" cy="3" r="0.6" fill="${light}" opacity="0.14" />
  </pattern>`;
}

function renderTopOrOuterwear(
  rig: RigPoints,
  garment: GarmentItem,
  easeScale: number,
  isOuter: boolean,
  tuckMode: TuckMode
): string {
  const fill = `url(#pat-${garment.id})`;
  const shade = darkenHex(garment.primaryHex, 0.22);
  const highlight = lightenHex(garment.primaryHex, 0.24);
  const sHalf = rig.shoulderHalf * (isOuter ? easeScale * 1.08 : easeScale * 1.02);
  const cHalf = rig.chestHalf * (isOuter ? easeScale * 1.12 : easeScale * 1.05);
  const wHalf = rig.waistHalf * (isOuter ? easeScale * 1.14 : easeScale * 1.06);
  const hHalf = rig.hipHalf * (isOuter ? easeScale * 1.1 : easeScale * 1.03);

  const hemY = isOuter
    ? garment.silhouette === "storm-coat"
      ? rig.kneeY + 18
      : rig.hipY + 26
    : tuckMode === "tucked"
      ? rig.waistY + 14
      : rig.hipY + 14;

  const hemHalf = tuckMode === "tucked" && !isOuter ? wHalf * 0.96 : hHalf;
  const sleeveEndY = isOuter ? rig.waistY + 14 : garment.silhouette === "rib-knit" ? rig.waistY + 8 : rig.chestY + 22;
  const sleeveOuterX = sHalf + (isOuter ? 24 : 18);

  const torsoPath = [
    `M ${rig.cx - 18} ${rig.neckY + 8}`,
    `Q ${rig.cx} ${rig.neckY + 22} ${rig.cx + 18} ${rig.neckY + 8}`,
    `L ${rig.cx + sHalf} ${rig.shoulderY}`,
    `L ${rig.cx + sleeveOuterX} ${sleeveEndY}`,
    `L ${rig.cx + cHalf + 6} ${sleeveEndY + 8}`,
    `L ${rig.cx + cHalf} ${rig.chestY + 18}`,
    `Q ${rig.cx + wHalf} ${rig.waistY} ${rig.cx + hemHalf} ${hemY}`,
    `Q ${rig.cx} ${hemY + 6} ${rig.cx - hemHalf} ${hemY}`,
    `Q ${rig.cx - wHalf} ${rig.waistY} ${rig.cx - cHalf} ${rig.chestY + 18}`,
    `L ${rig.cx - cHalf - 6} ${sleeveEndY + 8}`,
    `L ${rig.cx - sleeveOuterX} ${sleeveEndY}`,
    `L ${rig.cx - sHalf} ${rig.shoulderY}`,
    "Z"
  ].join(" ");

  const collarDetail = isOuter
    ? `<path d="M ${rig.cx - 22} ${rig.neckY + 10} L ${rig.cx - 6} ${rig.chestY + 34} L ${rig.cx - 28} ${rig.chestY + 12} Z" fill="${shade}" opacity="0.55" />
       <path d="M ${rig.cx + 22} ${rig.neckY + 10} L ${rig.cx + 6} ${rig.chestY + 34} L ${rig.cx + 28} ${rig.chestY + 12} Z" fill="${shade}" opacity="0.55" />
       <line x1="${rig.cx}" y1="${rig.chestY + 34}" x2="${rig.cx}" y2="${hemY}" stroke="${shade}" stroke-width="1.5" opacity="0.45" />`
    : `<path d="M ${rig.cx - 18} ${rig.neckY + 8} Q ${rig.cx} ${rig.neckY + 28} ${rig.cx + 18} ${rig.neckY + 8}" fill="none" stroke="${shade}" stroke-width="2.2" opacity="0.7" />
       <line x1="${rig.cx}" y1="${rig.neckY + 24}" x2="${rig.cx}" y2="${hemY - 4}" stroke="${highlight}" stroke-width="1.1" opacity="0.32" />`;

  return `<g data-garment-id="${escapeXml(garment.id)}" filter="url(#garment-shadow)">
    <path d="${torsoPath}" fill="${fill}" stroke="${shade}" stroke-width="1.6" stroke-linejoin="round" />
    <path d="M ${rig.cx - cHalf * 0.72} ${rig.chestY} Q ${rig.cx} ${rig.chestY + 10} ${rig.cx + cHalf * 0.72} ${rig.chestY}" fill="none" stroke="${highlight}" stroke-width="2" opacity="0.28" />
    ${collarDetail}
  </g>`;
}

function renderBottom(rig: RigPoints, garment: GarmentItem, easeScale: number): string {
  const fill = `url(#pat-${garment.id})`;
  const shade = darkenHex(garment.primaryHex, 0.25);
  const accent = garment.accentHex ?? lightenHex(garment.primaryHex, 0.2);
  const wHalf = rig.waistHalf * easeScale * 1.02;
  const hHalf = rig.hipHalf * easeScale * 1.05;
  const hemHalf = garment.silhouette === "pleated-trouser" ? rig.thighHalf * 0.85 : rig.ankleHalf + 9;
  const crotchY = rig.hipY + 28;
  const endY = rig.seated ? rig.ankleY - 12 : rig.ankleY;

  const legGap = 8;
  const path = [
    `M ${rig.cx - wHalf} ${rig.waistY}`,
    `L ${rig.cx + wHalf} ${rig.waistY}`,
    `Q ${rig.cx + hHalf} ${rig.hipY} ${rig.cx + hHalf * 0.94} ${crotchY}`,
    `L ${rig.cx + legGap + hemHalf} ${endY}`,
    `L ${rig.cx + legGap} ${endY}`,
    `L ${rig.cx} ${crotchY + 6}`,
    `L ${rig.cx - legGap} ${endY}`,
    `L ${rig.cx - legGap - hemHalf} ${endY}`,
    `L ${rig.cx - hHalf * 0.94} ${crotchY}`,
    `Q ${rig.cx - hHalf} ${rig.hipY} ${rig.cx - wHalf} ${rig.waistY}`,
    "Z"
  ].join(" ");

  return `<g data-garment-id="${escapeXml(garment.id)}" filter="url(#garment-shadow)">
    <path d="${path}" fill="${fill}" stroke="${shade}" stroke-width="1.6" stroke-linejoin="round" />
    <rect x="${rig.cx - wHalf}" y="${rig.waistY}" width="${wHalf * 2}" height="9" rx="2" fill="${shade}" opacity="0.45" />
    <line x1="${rig.cx}" y1="${rig.waistY + 9}" x2="${rig.cx}" y2="${crotchY}" stroke="${accent}" stroke-width="1.2" opacity="0.5" />
  </g>`;
}

function renderDress(rig: RigPoints, garment: GarmentItem, easeScale: number): string {
  const fill = `url(#pat-${garment.id})`;
  const shade = darkenHex(garment.primaryHex, 0.24);
  const highlight = lightenHex(garment.primaryHex, 0.2);
  const sHalf = rig.shoulderHalf * easeScale * 0.94;
  const cHalf = rig.chestHalf * easeScale * 1.03;
  const wHalf = rig.waistHalf * easeScale * 0.98;
  const hemY = Math.min(rig.ankleY - 38, rig.kneeY + 34);
  const hemHalf = rig.hipHalf * 1.24;

  const path = [
    `M ${rig.cx - 17} ${rig.neckY + 10}`,
    `Q ${rig.cx} ${rig.neckY + 26} ${rig.cx + 17} ${rig.neckY + 10}`,
    `L ${rig.cx + sHalf} ${rig.shoulderY}`,
    `L ${rig.cx + cHalf} ${rig.chestY + 14}`,
    `Q ${rig.cx + wHalf} ${rig.waistY} ${rig.cx + hemHalf} ${hemY}`,
    `Q ${rig.cx} ${hemY + 14} ${rig.cx - hemHalf} ${hemY}`,
    `Q ${rig.cx - wHalf} ${rig.waistY} ${rig.cx - cHalf} ${rig.chestY + 14}`,
    `L ${rig.cx - sHalf} ${rig.shoulderY}`,
    "Z"
  ].join(" ");

  return `<g data-garment-id="${escapeXml(garment.id)}" filter="url(#garment-shadow)">
    <path d="${path}" fill="${fill}" stroke="${shade}" stroke-width="1.6" stroke-linejoin="round" />
    <path d="M ${rig.cx - wHalf} ${rig.waistY} Q ${rig.cx} ${rig.waistY + 6} ${rig.cx + wHalf} ${rig.waistY}" fill="none" stroke="${highlight}" stroke-width="1.6" opacity="0.4" />
  </g>`;
}

function renderFootwear(rig: RigPoints, garment: GarmentItem): string {
  const fill = garment.primaryHex;
  const sole = garment.accentHex ?? "#2B2420";
  const y = rig.seated ? rig.ankleY - 10 : rig.ankleY;
  return `<g data-garment-id="${escapeXml(garment.id)}">
    <ellipse cx="${rig.cx - 21}" cy="${y + 8}" rx="15" ry="7" fill="${fill}" stroke="${sole}" stroke-width="1.8" />
    <ellipse cx="${rig.cx + 21}" cy="${y + 8}" rx="15" ry="7" fill="${fill}" stroke="${sole}" stroke-width="1.8" />
  </g>`;
}

function lightingColorMatrix(preset: LightingPreset): string {
  if (preset === "3200k") {
    return "1.06 0.03 0 0 0.02  0 0.99 0.01 0 0.01  0 0 0.84 0 0  0 0 0 1 0";
  }
  if (preset === "5000k") {
    return "1.02 0 0 0 0.005  0 1.0 0 0 0  0 0 0.95 0 0  0 0 0 1 0";
  }
  return "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0";
}

export function renderCompositeSvg(params: {
  model: ModelProfile;
  garments: GarmentItem[];
  selectedSizes: Record<string, SizeLabel>;
  lightingPreset: LightingPreset;
  tuckMode: TuckMode;
}): string {
  const { model, garments, selectedSizes, lightingPreset, tuckMode } = params;
  const rig = buildAnatomicalRig(model);
  const skinShade = darkenHex(model.skinHex, 0.18);

  const bgGradient =
    lightingPreset === "3200k"
      ? ["#F6ECE0", "#E7D5C1"]
      : lightingPreset === "5000k"
        ? ["#F6F3EE", "#E6E0D6"]
        : ["#F3F4F6", "#E2E5EA"];

  const patternDefs = garments.map((g) => fabricPatternDef(g)).join("\n    ");

  // Sort layers according to occlusion rules and tuckMode
  const categoryRank = (g: GarmentItem): number => {
    if (g.category === "footwear") return 1;
    if (g.category === "bottom") return tuckMode === "tucked" ? 3 : 2;
    if (g.category === "top") return tuckMode === "tucked" ? 2 : 3;
    if (g.category === "dress") return 3;
    return 4; // outerwear
  };
  const sortedGarments = [...garments].sort((a, b) => categoryRank(a) - categoryRank(b));

  const garmentMarkup = sortedGarments
    .map((g) => {
      const mult = sizeMultiplier(selectedSizes[g.id]);
      if (g.category === "bottom") return renderBottom(rig, g, mult);
      if (g.category === "dress") return renderDress(rig, g, mult);
      if (g.category === "footwear") return renderFootwear(rig, g);
      return renderTopOrOuterwear(rig, g, mult, g.category === "outerwear", tuckMode);
    })
    .join("\n    ");

  const wheelchairBackdrop = rig.seated
    ? `<g opacity="0.72" stroke="#3E3A36" stroke-width="3.5" fill="none">
        <circle cx="${rig.cx - 58}" cy="${rig.hipY + 52}" r="48" />
        <circle cx="${rig.cx + 58}" cy="${rig.hipY + 52}" r="48" />
        <line x1="${rig.cx - 58}" y1="${rig.hipY + 12}" x2="${rig.cx + 58}" y2="${rig.hipY + 12}" stroke-width="5" />
      </g>`
    : "";

  const customPortraitBadge = model.imageUrl
    ? `<g>
        <defs>
          <clipPath id="user-head-clip">
            <circle cx="${rig.cx}" cy="${rig.headY}" r="27" />
          </clipPath>
        </defs>
        <image href="${escapeXml(model.imageUrl)}" x="${rig.cx - 28}" y="${rig.headY - 28}" width="56" height="56" preserveAspectRatio="xMidYMid slice" clip-path="url(#user-head-clip)" />
      </g>`
    : `<circle cx="${rig.cx}" cy="${rig.headY}" r="26" fill="${model.skinHex}" stroke="${skinShade}" stroke-width="1.4" />
       <path d="M ${rig.cx - 25} ${rig.headY - 8} Q ${rig.cx} ${rig.headY - 38} ${rig.cx + 25} ${rig.headY - 8} Q ${rig.cx} ${rig.headY - 22} ${rig.cx - 25} ${rig.headY - 8} Z" fill="#2A2421" />`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 620" role="img" aria-label="Virtual try-on composite for ${escapeXml(model.name)}">
  <defs>
    <linearGradient id="studio-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${bgGradient[0]}" />
      <stop offset="100%" stop-color="${bgGradient[1]}" />
    </linearGradient>
    <filter id="garment-shadow" x="-15%" y="-10%" width="130%" height="125%">
      <feDropShadow dx="0" dy="5" stdDeviation="4" flood-color="#1A1614" flood-opacity="0.14" />
    </filter>
    <filter id="illuminant-shift">
      <feColorMatrix type="matrix" values="${lightingColorMatrix(lightingPreset)}" />
    </filter>
    ${patternDefs}
  </defs>

  <rect width="420" height="620" fill="url(#studio-bg)" />
  <g stroke="#1B1917" stroke-opacity="0.06" stroke-width="1">
    <line x1="210" y1="24" x2="210" y2="596" stroke-dasharray="4 6" />
    <line x1="40" y1="${rig.shoulderY}" x2="380" y2="${rig.shoulderY}" stroke-dasharray="3 6" />
    <line x1="40" y1="${rig.waistY}" x2="380" y2="${rig.waistY}" stroke-dasharray="3 6" />
    <line x1="40" y1="${rig.hipY}" x2="380" y2="${rig.hipY}" stroke-dasharray="3 6" />
  </g>
  <ellipse cx="${rig.cx}" cy="${rig.ankleY + 14}" rx="74" ry="11" fill="#1B1917" opacity="0.12" />

  <g filter="url(#illuminant-shift)">
    ${wheelchairBackdrop}
    <!-- Neck & arms -->
    <rect x="${rig.cx - 11}" y="${rig.headY + 20}" width="22" height="24" rx="8" fill="${model.skinHex}" />
    <path d="M ${rig.cx - rig.shoulderHalf + 4} ${rig.shoulderY + 6} L ${rig.cx - rig.shoulderHalf - 22} ${rig.hipY + 8} L ${rig.cx - rig.shoulderHalf - 9} ${rig.hipY + 12} L ${rig.cx - rig.chestHalf + 2} ${rig.chestY + 14} Z" fill="${model.skinHex}" stroke="${skinShade}" stroke-width="1" />
    <path d="M ${rig.cx + rig.shoulderHalf - 4} ${rig.shoulderY + 6} L ${rig.cx + rig.shoulderHalf + 22} ${rig.hipY + 8} L ${rig.cx + rig.shoulderHalf + 9} ${rig.hipY + 12} L ${rig.cx + rig.chestHalf - 2} ${rig.chestY + 14} Z" fill="${model.skinHex}" stroke="${skinShade}" stroke-width="1" />

    <!-- Base body silhouette -->
    <path d="M ${rig.cx - rig.shoulderHalf} ${rig.shoulderY}
             L ${rig.cx + rig.shoulderHalf} ${rig.shoulderY}
             L ${rig.cx + rig.chestHalf} ${rig.chestY}
             Q ${rig.cx + rig.waistHalf} ${rig.waistY} ${rig.cx + rig.hipHalf} ${rig.hipY}
             L ${rig.cx + 28} ${rig.ankleY}
             L ${rig.cx + 12} ${rig.ankleY}
             L ${rig.cx} ${rig.hipY + 26}
             L ${rig.cx - 12} ${rig.ankleY}
             L ${rig.cx - 28} ${rig.ankleY}
             L ${rig.cx - rig.hipHalf} ${rig.hipY}
             Q ${rig.cx - rig.waistHalf} ${rig.waistY} ${rig.cx - rig.chestHalf} ${rig.chestY}
             Z"
          fill="${model.skinHex}" stroke="${skinShade}" stroke-width="1.2" />

    ${customPortraitBadge}
    ${garmentMarkup}
  </g>

  <g font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="#4A4540">
    <text x="16" y="24">MODEL: ${escapeXml(model.name.toUpperCase())} · ${model.heightCm}CM</text>
    <text x="16" y="39">LIGHT: ${lightingPreset.toUpperCase()} · TUCK: ${tuckMode.toUpperCase()}</text>
    <text x="16" y="602">DRAPELAB PIECEWISE MESH COMPOSITOR</text>
  </g>
</svg>`;
}
