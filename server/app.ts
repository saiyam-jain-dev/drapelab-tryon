import { createGarment } from "../shared/garment.js";
import express, { type Request, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  AccessibilityTag,
  GarmentItem,
  ModelProfile,
  SavedLook,
  SeasonTag,
  SizeLabel
} from "../shared/types.js";
import { analyzeOutfitColorHarmony } from "./engines/colorHarmony.js";
import { analyzeOutfitFit } from "./engines/fitScoring.js";
import { buildCapsulePlan } from "./engines/capsuleGraph.js";
import { renderCompositeSvg } from "./engines/meshCompositor.js";
import { parsePhoto } from "./services/clothsyClient.js";
import { JobManager } from "./services/jobManager.js";
import { AppStore } from "./services/store.js";

const sizeLabelSchema = z.enum(["XS", "S", "M", "L", "XL", "2XL", "3XL"]);
const lightingSchema = z.enum(["3200k", "5000k", "6500k"]);
const tuckSchema = z.enum(["untucked", "tucked"]);
const accessibilityTagSchema = z.enum([
  "magnetic-closures",
  "wide-armhole",
  "seated-rise",
  "flat-seams",
  "pull-on-waist",
  "sensory-friendly"
]);

const createModelSchema = z.object({
  name: z.string().min(1).max(60),
  tagline: z.string().max(120).optional(),
  heightCm: z.number().min(130).max(220),
  chestCm: z.number().min(65).max(160),
  waistCm: z.number().min(50).max(150),
  hipCm: z.number().min(70).max(165),
  shoulderCm: z.number().min(30).max(65),
  inseamCm: z.number().min(55).max(105),
  skinHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  pose: z.enum(["front-neutral", "relaxed-three-quarter", "seated-accessible"]).default("front-neutral"),
  fitPreference: z.enum(["compression", "tailored", "relaxed", "oversized"]).default("tailored"),
  accessibilityNeeds: z.array(accessibilityTagSchema).default([]),
  imageUrl: z.never().optional()
});

const createGarmentSchema = z.object({
  name: z.string().min(1).max(80),
  brand: z.string().min(1).max(50).default("Custom Studio"),
  category: z.enum(["top", "bottom", "outerwear", "dress", "footwear"]),
  primaryHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accentHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  fabric: z.enum(["poplin", "denim", "knit", "linen", "wool", "technical"]).default("poplin"),
  stretchPct: z.number().min(0).max(35).default(4),
  formality: z.enum(["casual", "smart-casual", "formal", "athleisure"]).default("smart-casual"),
  seasons: z.array(z.enum(["spring", "summer", "fall", "winter"])).min(1).default(["spring", "fall"]),
  priceUsd: z.number().min(1).max(5000).default(85),
  resaleCircular: z.boolean().default(false),
  accessibilityFeatures: z.array(accessibilityTagSchema).default([]),
  accessibilityNotes: z.string().max(200).default("Standard garment construction."),
  imageUrl: z.never().optional(),
  baseSize: sizeLabelSchema.default("M"),
  chestCm: z.number().min(70).max(160).default(102),
  waistCm: z.number().min(60).max(150).default(90),
  hipCm: z.number().min(75).max(165).default(100),
  shoulderCm: z.number().min(32).max(65).default(45),
  lengthCm: z.number().min(20).max(150).default(72)
});

const analyzeSchema = z.object({
  modelId: z.string().min(1),
  garmentIds: z.array(z.string().min(1)).min(1).max(5),
  selectedSizes: z.record(z.string(), sizeLabelSchema).optional(),
  lightingPreset: lightingSchema.default("6500k"),
  tuckMode: tuckSchema.default("untucked")
});

const enqueueTryOnSchema = analyzeSchema.extend({
  idempotencyKey: z.string().max(120).optional(),
  photos: z.object({
    modelImageUrl: z.string().max(5_600_000).startsWith("data:image/"),
    garmentImageUrl: z.string().max(5_600_000).startsWith("data:image/"),
    garmentId: z.string().min(1),
    consentGranted: z.literal(true)
  }).optional()
}).refine(d => !d.photos || (d.garmentIds.includes(d.photos.garmentId) && z.string().uuid().safeParse(d.idempotencyKey).success));

const capsuleSchema = z.object({
  targetSize: z.number().int().min(3).max(10).default(6),
  season: z.enum(["spring", "summer", "fall", "winter"]).optional(),
  circularOnly: z.boolean().default(false),
  garmentIds: z.array(z.string()).optional()
});

const saveLookSchema = z.object({
  title: z.string().min(1).max(80),
  modelId: z.string().min(1),
  garmentIds: z.array(z.string().min(1)).min(1).max(5),
  selectedSizes: z.record(z.string(), sizeLabelSchema).default({}),
  lightingPreset: lightingSchema.default("6500k"),
  tuckMode: tuckSchema.default("untucked"),
  fitConfidence: z.number().min(0).max(100).optional(),
  harmonyScore: z.number().min(0).max(100).optional(),
  engine: z.literal("local-compositor").default("local-compositor"),
  previewSvg: z.string().optional(),
  previewUrl: z.null().default(null),
  notes: z.string().max(240).default("")
});

export interface AppDependencies {
  store?: AppStore;
  jobManager?: JobManager;
  clientDistDir?: string;
}

export function createApp(deps: AppDependencies = {}) {
  const store = deps.store ?? new AppStore();
  const jobManager = deps.jobManager ?? new JobManager(store);
  const app = express();

  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  // Allow for base64 expansion of two 4 MB photos only on the job endpoint.
  app.post("/api/tryons", express.json({ limit: "11mb" }));
  app.use(express.json({ limit: "1mb" }));
  app.use(((err, _req, res, next) => {
    if (err.type === "entity.too.large" || err.type === "entity.parse.failed") {
      res.status(err.status).json({ error: "Check the request format and photo sizes." });
      return;
    }
    next(err);
  }) as express.ErrorRequestHandler);

  app.get("/api/health", (req: Request, res: Response) => {
    const clothsyConfigured = jobManager.isConfigured();

    res.json({
      status: "ok",
      clothsyConfigured,
      mode: clothsyConfigured ? "clothsy-configured" : "local-only",
      modelsCount: store.listModels().length,
      garmentsCount: store.listGarments().length
    });
  });

  app.get("/api/models", (_req: Request, res: Response) => {
    res.json({ models: store.listModels() });
  });

  app.post("/api/models", (req: Request, res: Response) => {
    const parsed = createModelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid model profile payload", details: parsed.error.flatten() });
      return;
    }
    const data = parsed.data;
    const model: ModelProfile = {
      id: `model-${randomUUID().slice(0, 8)}`,
      name: data.name,
      tagline: data.tagline || `${data.heightCm} cm · Custom profile`,
      heightCm: data.heightCm,
      chestCm: data.chestCm,
      waistCm: data.waistCm,
      hipCm: data.hipCm,
      shoulderCm: data.shoulderCm,
      inseamCm: data.inseamCm,
      skinHex: data.skinHex,
      pose: data.pose,
      fitPreference: data.fitPreference,
      accessibilityNeeds: data.accessibilityNeeds
    };
    store.saveModel(model);
    res.status(201).json({ model });
  });

  app.get("/api/garments", (req: Request, res: Response) => {
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const season = typeof req.query.season === "string" ? (req.query.season as SeasonTag) : undefined;
    const circularOnly = req.query.circularOnly === "true";
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const accQuery = typeof req.query.accessibility === "string" ? req.query.accessibility.trim() : "";
    const requiredTags = accQuery
      ? (accQuery.split(",").map((s) => s.trim()).filter(Boolean) as AccessibilityTag[])
      : [];

    const filtered = store.listGarments().filter((g) => {
      if (category && category !== "all" && g.category !== category) return false;
      if (season && !g.seasons.includes(season)) return false;
      if (circularOnly && !g.resaleCircular) return false;
      if (search && !`${g.name} ${g.brand} ${g.fabric}`.toLowerCase().includes(search)) return false;
      if (requiredTags.length > 0 && !requiredTags.every((t) => g.accessibilityFeatures.includes(t))) {
        return false;
      }
      return true;
    });

    res.json({ garments: filtered });
  });

  app.post("/api/garments", (req: Request, res: Response) => {
    const parsed = createGarmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid garment payload", details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const garment = createGarment(d, `garment-${randomUUID().slice(0, 8)}`);
    store.saveGarment(garment);
    res.status(201).json({ garment });
  });

  app.post("/api/analyze", (req: Request, res: Response) => {
    const parsed = analyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid analysis payload", details: parsed.error.flatten() });
      return;
    }
    const { modelId, garmentIds, selectedSizes, lightingPreset, tuckMode } = parsed.data;
    const model = store.getModel(modelId);
    if (!model) {
      res.status(404).json({ error: `Model not found: ${modelId}` });
      return;
    }
    const garments = garmentIds.map((id) => store.getGarment(id)).filter((g): g is GarmentItem => Boolean(g));
    if (garments.length !== garmentIds.length) {
      res.status(404).json({ error: "One or more garments were not found" });
      return;
    }

    const fitAnalysis = analyzeOutfitFit(model, garments, selectedSizes as Record<string, SizeLabel>);
    const colorHarmony = analyzeOutfitColorHarmony(model.skinHex, garments, lightingPreset);

    const resolvedSizes: Record<string, SizeLabel> = {};
    for (const r of fitAnalysis.perGarment) {
      resolvedSizes[r.garmentId] = r.selectedSize;
    }

    const previewSvg = renderCompositeSvg({
      model,
      garments,
      selectedSizes: resolvedSizes,
      lightingPreset,
      tuckMode
    });

    res.json({
      fitAnalysis,
      colorHarmony,
      resolvedSizes,
      previewSvg
    });
  });

  app.post("/api/tryons", (req: Request, res: Response) => {
    const parsed = enqueueTryOnSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid try-on payload", details: parsed.error.flatten() });
      return;
    }

    const photos = parsed.data.photos;
    if (photos && (!parsePhoto(photos.modelImageUrl) || !parsePhoto(photos.garmentImageUrl))) {
      res.status(400).json({ error: "Choose JPEG or PNG files up to 4 MB each." });
      return;
    }
    if (photos && !jobManager.isConfigured()) {
      res.status(503).json({ error: "The server needs a Clothsy key for a photo preview." });
      return;
    }
    try {
      const job = jobManager.enqueue(parsed.data);
      res.status(202).json({ job });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to enqueue job";
      res.status(404).json({ error: message });
    }
  });

  app.get("/api/tryons", (_req: Request, res: Response) => {
    res.json({ jobs: store.listJobs().filter(j => !j.photoGarmentId).slice(0, 20) });
  });

  app.get("/api/tryons/:id", (req: Request, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const job = store.getJob(id);
    if (!job) {
      res.status(404).json({ error: `Job not found: ${id}` });
      return;
    }
    res.json({ job });
  });

  app.post("/api/capsules", (req: Request, res: Response) => {
    const parsed = capsuleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid capsule query", details: parsed.error.flatten() });
      return;
    }
    const { targetSize, season, circularOnly, garmentIds } = parsed.data;
    const source = store.listGarments().filter(g => !garmentIds || garmentIds.includes(g.id));

    const plan = buildCapsulePlan(source, targetSize, season, circularOnly);
    res.json({ plan });
  });

  app.get("/api/looks", (_req: Request, res: Response) => {
    // Preserve old files on disk without serving legacy embedded photos or result links.
    res.json({ looks: store.listLooks().map(look => ({
      ...look,
      previewUrl: null,
      previewSvg: /<image\b/i.test(look.previewSvg) ? "<svg xmlns='http://www.w3.org/2000/svg'/>" : look.previewSvg
    })) });
  });

  app.post("/api/looks", (req: Request, res: Response) => {
    const parsed = saveLookSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid look payload", details: parsed.error.flatten() });
      return;
    }
    const d = parsed.data;
    const model = store.getModel(d.modelId);
    const garments = d.garmentIds.map(id => store.getGarment(id)).filter((g): g is GarmentItem => !!g);
    if (!model || garments.length !== d.garmentIds.length) {
      res.status(404).json({ error: "This outfit is missing a model or garment." });
      return;
    }
    const fit = analyzeOutfitFit(model, garments, d.selectedSizes);
    const harmony = analyzeOutfitColorHarmony(model.skinHex, garments, d.lightingPreset);
    const sizes = Object.fromEntries(fit.perGarment.map(r => [r.garmentId, r.selectedSize]));
    const look: SavedLook = {
      id: `look-${randomUUID().slice(0, 8)}`,
      title: d.title,
      modelId: d.modelId,
      garmentIds: d.garmentIds,
      selectedSizes: sizes,
      lightingPreset: d.lightingPreset,
      tuckMode: d.tuckMode,
      fitConfidence: fit.overallConfidence,
      harmonyScore: harmony.overallScore,
      engine: d.engine,
      previewSvg: renderCompositeSvg({model, garments, selectedSizes: sizes, lightingPreset: d.lightingPreset, tuckMode: d.tuckMode}),
      previewUrl: d.previewUrl,
      notes: d.notes,
      createdAt: new Date().toISOString()
    };
    store.saveLook(look);
    res.status(201).json({ look });
  });

  app.delete("/api/looks/:id", (req: Request, res: Response) => {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const deleted = store.deleteLook(id);
    if (!deleted) {
      res.status(404).json({ error: `Look not found: ${id}` });
      return;
    }
    res.json({ deleted: true });
  });

  // Serve built client assets in production
  const clientDist = deps.clientDistDir ?? path.resolve(process.cwd(), "dist/client");
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get("*", (req: Request, res: Response, next) => {
      if (req.path.startsWith("/api/")) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  return { app, store, jobManager };
}
