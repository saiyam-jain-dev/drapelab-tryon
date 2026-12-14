import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Download,
  Layers,
  Camera,
  Plus,
  Shirt,
  Sparkles,
  Sun
} from "lucide-react";
import type {
  AccessibilityTag,
  ColorHarmonyReport,
  FitAnalysis,
  GarmentItem,
  LightingPreset,
  ModelProfile,
  SavedLook,
  SizeLabel,
  TryOnJob,
  TryOnPhotos,
  TuckMode
} from "@shared/types";
import { api, staticPreview, type HealthResponse } from "./api";
import { PhotoTryOn } from "./components/PhotoTryOn";
import { CapsuleView } from "./components/CapsuleView";
import { LooksView } from "./components/LooksView";
import { CustomGarmentModal, CustomModelModal } from "./components/Modals";

type ActiveTab = "studio" | "capsule" | "looks";

const CATEGORIES: Array<{ id: string; label: string }> = [
  { id: "all", label: "All" },
  { id: "top", label: "Tops" },
  { id: "bottom", label: "Bottoms" },
  { id: "outerwear", label: "Outerwear" },
  { id: "dress", label: "Dresses" },
  { id: "footwear", label: "Footwear" }
];

const ACCESSIBILITY_FILTERS: Array<{ tag: AccessibilityTag; label: string }> = [
  { tag: "magnetic-closures", label: "Magnetic" },
  { tag: "seated-rise", label: "Seated rise" },
  { tag: "wide-armhole", label: "Wide armhole" },
  { tag: "pull-on-waist", label: "Pull-on waist" },
  { tag: "flat-seams", label: "Flat seams" },
  { tag: "sensory-friendly", label: "Sensory" }
];

const SIZES: SizeLabel[] = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];

function statusBarColor(status: string): string {
  if (status === "optimal") return "#3F6656";
  if (status === "snug" || status === "roomy") return "#C45C3E";
  return "#B91C1C";
}

export default function App() {
  const [tab, setTab] = useState<ActiveTab>("studio");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [models, setModels] = useState<ModelProfile[]>([]);
  const [garments, setGarments] = useState<GarmentItem[]>([]);
  const [looks, setLooks] = useState<SavedLook[]>([]);

  const [selectedModelId, setSelectedModelId] = useState("model-arjun");
  const [selectedGarmentIds, setSelectedGarmentIds] = useState<string[]>([
    "garment-terracotta-shirt",
    "garment-espresso-trouser",
    "garment-camel-blazer"
  ]);
  const [selectedSizes, setSelectedSizes] = useState<Record<string, SizeLabel>>({});
  const [lightingPreset, setLightingPreset] = useState<LightingPreset>("6500k");
  const [tuckMode, setTuckMode] = useState<TuckMode>("untucked");

  const [catFilter, setCatFilter] = useState("all");
  const [accFilter, setAccFilter] = useState<AccessibilityTag[]>([]);
  const [circularFilter, setCircularFilter] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [previewSvg, setPreviewSvg] = useState<string>("");
  const [fitAnalysis, setFitAnalysis] = useState<FitAnalysis | null>(null);
  const [colorHarmony, setColorHarmony] = useState<ColorHarmonyReport | null>(null);

  const [activeJob, setActiveJob] = useState<TryOnJob | null>(null);
  const [runningJob, setRunningJob] = useState(false);

  const [photoOpen, setPhotoOpen] = useState(false);
  const [showSketch, setShowSketch] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [loadError, setLoadError] = useState("");
  const selection = useRef(0);
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [garmentModalOpen, setGarmentModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  useEffect(() => {
    void (async () => {
      const [h, m, g, l] = await Promise.all([
        api.getHealth(),
        api.getModels(),
        api.getGarments(),
        api.getLooks()
      ]);
      setHealth(h);
      setModels(m.models);
      setGarments(g.garments);
      setLooks(l.looks);
    })().catch(() => setLoadError("Could not open the wardrobe. Check the server and reload the page."));
  }, []);

  const filteredGarments = useMemo(() => {
    return garments.filter((g) => {
      if (catFilter !== "all" && g.category !== catFilter) return false;
      if (circularFilter && !g.resaleCircular) return false;
      if (accFilter.length > 0 && !accFilter.every((t) => g.accessibilityFeatures.includes(t))) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (!`${g.name} ${g.brand} ${g.fabric}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [garments, catFilter, circularFilter, accFilter, searchQuery]);

  // Live synchronous fit + Lab color + SVG preview update whenever selection changes
  useEffect(() => {
    selection.current += 1;
    setActiveJob(null);
    setShowSketch(false);
    setPreviewSvg("");
    setFitAnalysis(null);
    setColorHarmony(null);
    if (!selectedModelId || selectedGarmentIds.length === 0) return;
    let cancelled = false;
    void api
      .analyze({
        modelId: selectedModelId,
        garmentIds: selectedGarmentIds,
        selectedSizes,
        lightingPreset,
        tuckMode
      })
      .then((res) => {
        if (cancelled) return;
        setFitAnalysis(res.fitAnalysis);
        setColorHarmony(res.colorHarmony);
        setPreviewSvg(res.previewSvg);
      })
      .catch(() => { if (!cancelled) showToast("Could not update this outfit."); });
    return () => {
      cancelled = true;
    };
  }, [selectedModelId, selectedGarmentIds, selectedSizes, lightingPreset, tuckMode]);

  const toggleGarment = (garment: GarmentItem) => {
    setSelectedGarmentIds((prev) => {
      if (prev.includes(garment.id)) {
        return prev.length > 1 ? prev.filter((id) => id !== garment.id) : prev;
      }
      // Replace same-category layer cleanly except keeping multi-layer top+outerwear+bottom
      const withoutSameCat = prev.filter((id) => {
        const existing = garments.find((g) => g.id === id);
        if (!existing) return true;
        if (garment.category === "dress") {
          return existing.category !== "top" && existing.category !== "bottom" && existing.category !== "dress";
        }
        if (garment.category === "top" || garment.category === "bottom") {
          return existing.category !== garment.category && existing.category !== "dress";
        }
        return existing.category !== garment.category;
      });
      return [...withoutSameCat, garment.id];
    });
  };

  const runTryOnJob = async (photos: TryOnPhotos) => {
    const current = selection.current;
    const start = performance.now();
    setPhotoOpen(false);
    setActiveJob(null);
    setShowSketch(false);
    setRunningJob(true);
    setElapsed(0);
    const timer = window.setInterval(() => setElapsed(Math.floor((performance.now() - start) / 1000)), 1000);
    try {
      let { job } = await api.enqueueTryOn({
        modelId: selectedModelId,
        garmentIds: selectedGarmentIds,
        selectedSizes,
        lightingPreset,
        tuckMode,
        idempotencyKey: crypto.randomUUID(),
        photos
      });
      while (current === selection.current) {
        setActiveJob(job);
        if (job.status === "failed" || job.status === "succeeded") break;
        if (performance.now() - start > 165_000) throw new Error("This preview is taking too long. Check the job before retrying.");
        await new Promise(r => setTimeout(r, 1000));
        job = (await api.getTryOnJob(job.id)).job;
      }
    } catch (err) {
      if (current === selection.current) {
        setActiveJob(null);
        showToast(err instanceof Error ? err.message : "Could not run the photo try-on.");
      }
    } finally {
      window.clearInterval(timer);
      setRunningJob(false);
    }
  };

  const handleSaveLook = async () => {
    if (!fitAnalysis || !colorHarmony || !previewSvg) return;
    const model = models.find((m) => m.id === selectedModelId);
    const chosenGarments = selectedGarmentIds
      .map((id) => garments.find((g) => g.id === id)?.name)
      .filter(Boolean);
    const title = `${model?.name ?? "Model"}: ${chosenGarments.slice(0, 2).join(" + ")}`;

    try {
      const { look } = await api.saveLook({
        title: title.slice(0, 80),
        modelId: selectedModelId,
        garmentIds: selectedGarmentIds,
        selectedSizes,
        lightingPreset,
        tuckMode,
        notes: colorHarmony.explanation.slice(0, 240)
      });
      setLooks((prev) => [look, ...prev]);
      showToast("Saved the outfit and its sketch");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save the look.");
    }
  };

  const handleDownloadSvg = () => {
    if (!previewSvg) return;
    const blob = new Blob([previewSvg], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `drapelab-${selectedModelId}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedGarments = selectedGarmentIds
    .map((id) => garments.find((g) => g.id === id))
    .filter((g): g is GarmentItem => Boolean(g));

  const photoPiece = selectedGarments.find(g => g.id === activeJob?.photoGarmentId);
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-title">DrapeLab</span>
          <span className="brand-sub">Virtual Try-On & Fit Studio</span>
        </div>

        <nav className="nav-tabs" aria-label="Workspace views">
          <button
            type="button"
            className={`nav-tab ${tab === "studio" ? "active" : ""}`}
            onClick={() => setTab("studio")}
          >
            <Shirt size={15} />
            Try-On Studio
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "capsule" ? "active" : ""}`}
            onClick={() => setTab("capsule")}
          >
            <Layers size={15} />
            Capsule Graph
          </button>
          <button
            type="button"
            className={`nav-tab ${tab === "looks" ? "active" : ""}`}
            onClick={() => setTab("looks")}
          >
            <Bookmark size={15} />
            Saved Looks ({looks.length})
          </button>
        </nav>

        <div className="topbar-actions">
          <span className={`engine-pill ${health?.clothsyConfigured ? "ready" : ""}`}>
            <span className="dot" />
            {health?.clothsyConfigured ? "Clothsy configured" : "Local sketches"}
          </span>
          <button type="button" className="btn btn-sm" disabled={!previewSvg || runningJob} onClick={() => setPhotoOpen(true)}>
            <Camera size={14} />
            Photo try-on
          </button>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: 20,
            right: 20,
            zIndex: 70,
            background: "#1B1917",
            color: "#FFFFFF",
            padding: "0.6rem 1rem",
            borderRadius: 9,
            fontSize: "0.84rem",
            boxShadow: "0 8px 24px rgba(0,0,0,0.18)"
          }}
        >
          {toast}
        </div>
      )}

      <main className="main-container">
        {loadError && <p role="alert" className="banner-note banner-warn">{loadError}</p>}
        {staticPreview && <aside className="preview-banner">
          <strong>Browser preview</strong> Try sample outfits and save sketches in this tab. Reloading clears your changes. Clothsy photo generation needs the <a href="https://github.com/saiyam-jain-dev/drapelab-tryon#photo-try-on">server build</a>.
        </aside>}
        {tab === "studio" && (
          <div className="studio-grid">
            {/* Left column: Models & Garments */}
            <div className="studio-catalog">
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">Model profile</h2>
                  <button type="button" className="btn btn-sm" onClick={() => setModelModalOpen(true)}>
                    <Plus size={13} />
                    Custom
                  </button>
                </div>
                <div className="model-list">
                  {models.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={`model-card ${m.id === selectedModelId ? "selected" : ""}`}
                      onClick={() => setSelectedModelId(m.id)}
                    >
                      <span className="swatch-circle" style={{ background: m.skinHex }}>

                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: "0.84rem" }}>{m.name}</div>
                        <div className="muted" style={{ fontSize: "0.74rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {m.tagline}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">Wardrobe catalog ({filteredGarments.length})</h2>
                  <button type="button" className="btn btn-sm" onClick={() => setGarmentModalOpen(true)}>
                    <Plus size={13} />
                    Add piece
                  </button>
                </div>

                <div className="chip-row">
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`chip ${catFilter === c.id ? "active" : ""}`}
                      onClick={() => setCatFilter(c.id)}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>

                <input
                  className="search-input"
                  type="search"
                  aria-label="Search the wardrobe"
                  placeholder="Search fabric, brand, or name..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />

                <div className="chip-row" style={{ marginBottom: "0.65rem" }}>
                  {ACCESSIBILITY_FILTERS.map((f) => (
                    <button
                      key={f.tag}
                      type="button"
                      className={`chip ${accFilter.includes(f.tag) ? "acc-active" : ""}`}
                      onClick={() =>
                        setAccFilter((prev) =>
                          prev.includes(f.tag) ? prev.filter((x) => x !== f.tag) : [...prev, f.tag]
                        )
                      }
                    >
                      {f.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`chip ${circularFilter ? "acc-active" : ""}`}
                    onClick={() => setCircularFilter((v) => !v)}
                  >
                    Circular / Resale
                  </button>
                </div>

                <div className="garment-list">
                  {!filteredGarments.length && <p className="muted">No pieces match those filters. Clear a filter or try a different search.</p>}
                  {filteredGarments.map((g) => {
                    const isSelected = selectedGarmentIds.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className={`garment-card ${isSelected ? "selected" : ""}`}
                        onClick={() => toggleGarment(g)}
                      >
                        <span className="garment-swatch" style={{ background: g.primaryHex }}>

                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: "0.82rem" }}>{g.name}</div>
                          <div className="muted" style={{ fontSize: "0.73rem" }}>
                            {g.brand} · {g.fabric} · ${g.priceUsd}
                          </div>
                          <div className="chip-row" style={{ marginTop: "0.3rem" }}>
                            <span className="tag-badge">{g.category}</span>
                            {g.resaleCircular && <span className="tag-badge circular">circular</span>}
                            {g.accessibilityFeatures.length > 0 && (
                              <span className="tag-badge">{g.accessibilityFeatures[0]}</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Center column: Fitting Room Stage */}
            <div className="panel">
              <div className="studio-actions">
                <button type="button" className="btn btn-accent" disabled={!previewSvg || runningJob} onClick={() => setPhotoOpen(true)}>
                  <Camera size={15} /> {runningJob ? `Generating · ${elapsed}s` : "Try on a photo"}
                </button>
                <button type="button" className="btn" disabled={!previewSvg} onClick={handleSaveLook}>
                  <Bookmark size={15} /> Save Look
                </button>
                <button type="button" className="btn" disabled={!previewSvg} onClick={handleDownloadSvg} aria-label="Download local SVG sketch">
                  <Download size={15} /> SVG
                </button>
              </div>
              {runningJob && <p role="status" className="banner-note">Clothsy is working on your photo. Changing the outfit will hide this result and may still use a credit.</p>}
              {activeJob?.fallbackReason && <p role="alert" className="banner-note banner-warn">{activeJob.fallbackReason} Showing the local sketch.</p>}
              {activeJob?.resultUrl && <div className="photo-caption">
                <span>AI-generated preview of {photoPiece?.name} · {((Date.parse(activeJob.updatedAt) - Date.parse(activeJob.createdAt)) / 1000).toFixed(1)}s. Actual fit may differ.</span>
                <button className="btn btn-sm" onClick={() => setShowSketch(!showSketch)}>{showSketch ? "See photo" : "See sketch"}</button>
              </div>}
              <div className="stage-toolbar">
                <div className="chip-row">
                  <span className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 4, marginRight: 4 }}>
                    <Sun size={14} /> Light
                  </span>
                  {(["3200k", "5000k", "6500k"] as LightingPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`chip ${lightingPreset === preset ? "active" : ""}`}
                      onClick={() => setLightingPreset(preset)}
                    >
                      {preset.toUpperCase()}
                    </button>
                  ))}
                </div>

                <div className="chip-row">
                  {(["untucked", "tucked"] as TuckMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`chip ${tuckMode === mode ? "active" : ""}`}
                      onClick={() => setTuckMode(mode)}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="stage-frame">
                {activeJob?.resultUrl && !showSketch ? (
                  <img className="remote-render" src={activeJob.resultUrl} alt={`AI-generated try-on of ${photoPiece?.name}`} referrerPolicy="no-referrer" onError={() => { setShowSketch(true); showToast("The photo link expired or failed to load."); }} />
                ) : previewSvg ? (
                  <img className="local-sketch" alt="Local sketch of the selected outfit" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg)}`} />
                ) : (
                  <span className="muted">Select a model and garment to preview</span>
                )}
              </div>

              <div className="selected-layers">
                {selectedGarments.map((g) => {
                  const fitReport = fitAnalysis?.perGarment.find((r) => r.garmentId === g.id);
                  const currentSize = selectedSizes[g.id] ?? fitReport?.recommendedSize ?? "M";
                  return (
                    <div key={g.id} className="layer-row">
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <span
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: 4,
                            background: g.primaryHex,
                            border: "1px solid rgba(0,0,0,0.2)"
                          }}
                        />
                        <span>
                          <strong>{g.name}</strong>{" "}
                          <span className="muted">
                            (rec: {fitReport?.recommendedSize ?? "M"})
                          </span>
                        </span>
                      </div>
                      <select
                        className="size-select"
                        aria-label={`Size for ${g.name}`}
                        value={currentSize}
                        onChange={(e) =>
                          setSelectedSizes((prev) => ({
                            ...prev,
                            [g.id]: e.target.value as SizeLabel
                          }))
                        }
                      >
                        {SIZES.filter(sz => g.sizeSpecs[sz]).map((sz) => (
                          <option key={sz} value={sz}>
                            {sz}
                            {fitReport?.recommendedSize === sz ? " *" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>

              <p className="muted">Light, tuck and sizes change the sketch. Photo try-on previews one garment at a time.</p>
            </div>

            {/* Right column: Fit Confidence & Color Harmony */}
            <div className="studio-right">
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">Fit by measurement</h2>
                  {fitAnalysis && (
                    <span className={`risk-pill risk-${fitAnalysis.returnRiskBand}`}>
                      {fitAnalysis.returnRiskBand} fit risk
                    </span>
                  )}
                </div>

                {fitAnalysis && (
                  <>
                    <div className="score-header">
                      <span className="big-score">{fitAnalysis.overallConfidence}%</span>
                      <span className="muted">Estimated match</span>
                    </div>

                    <p className="muted">Compare the extra room in each size with your preferred fit. Scores use sample size charts.</p>
                    {fitAnalysis.perGarment.map((report) => (
                      <div key={report.garmentId} style={{ marginTop: "0.9rem", paddingTop: "0.75rem", borderTop: "1px solid var(--border)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", fontWeight: 700 }}>
                          <span>{report.garmentName}</span>
                          <span className="mono">
                            {report.selectedSize} ({report.confidenceScore}%)
                          </span>
                        </div>

                        <div className="zone-list">
                          {report.zones.map((z) => (
                            <div key={z.zone} className="zone-bar-wrap">
                              <span style={{ textTransform: "capitalize" }}>{z.zone}</span>
                              <div className="bar-track">
                                <div
                                  className="bar-fill"
                                  style={{
                                    width: `${z.score}%`,
                                    background: statusBarColor(z.status)
                                  }}
                                />
                              </div>
                              <span className="mono" style={{ textAlign: "right", fontSize: "0.72rem" }}>
                                {z.actualEaseCm >= 0 ? "+" : ""}
                                {z.actualEaseCm}cm
                              </span>
                            </div>
                          ))}
                        </div>

                        {report.selectedSize !== report.recommendedSize && (
                          <button className="btn btn-sm" style={{marginTop: 8}} onClick={() => setSelectedSizes(prev => ({ ...prev, [report.garmentId]: report.recommendedSize }))}>
                            Try recommended size {report.recommendedSize}
                          </button>
                        )}
                        {report.notes.length > 0 && (
                          <div className="muted" style={{ fontSize: "0.75rem", marginTop: "0.45rem" }}>
                            {report.notes[0]}
                          </div>
                        )}
                      </div>
                    ))}

                    {fitAnalysis.accessibilityMatches.map((m, i) => (
                      <div key={i} className="banner-note banner-ok">{m}</div>
                    ))}
                    {fitAnalysis.accessibilityWarnings.map((w, i) => (
                      <div key={i} className="banner-note banner-warn">{w}</div>
                    ))}
                  </>
                )}
              </div>

              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">CIE Lab color harmony</h2>
                  {colorHarmony && (
                    <span className="tag-badge">{colorHarmony.harmonyPattern}</span>
                  )}
                </div>

                {colorHarmony && (
                  <>
                    <div className="score-header">
                      <span className="big-score">{colorHarmony.overallScore}</span>
                      <span className="muted mono">
                        ITA {colorHarmony.skinProfile.itaDeg} deg · {colorHarmony.skinProfile.undertone}
                      </span>
                    </div>

                    <p style={{ fontSize: "0.82rem", margin: "0.6rem 0" }}>
                      {colorHarmony.explanation}
                    </p>

                    <div className="banner-note">
                      <Sparkles size={13} style={{ verticalAlign: "middle", marginRight: 5 }} />
                      {colorHarmony.lightingShiftSummary}
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", marginTop: "0.75rem" }}>
                      {colorHarmony.garmentLabs.map((gl) => (
                        <div key={gl.garmentId} className="layer-row" style={{ fontSize: "0.76rem" }}>
                          <span style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                            <span style={{ width: 12, height: 12, borderRadius: "50%", background: gl.hex, border: "1px solid rgba(0,0,0,0.2)" }} />
                            {gl.garmentName}
                          </span>
                          <span className="mono muted">
                            L*{gl.lab.L} dE {gl.deltaEFromSkin}
                          </span>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === "capsule" && (
          <CapsuleView
            onLoadOutfit={(ids) => {
              setSelectedGarmentIds(ids);
              setTab("studio");
              showToast("Loaded capsule outfit into Try-On Studio");
            }}
          />
        )}

        {tab === "looks" && (
          <LooksView
            looks={looks}
            onLoadLook={(look) => {
              setSelectedModelId(look.modelId);
              setSelectedGarmentIds(look.garmentIds);
              setSelectedSizes(look.selectedSizes);
              setLightingPreset(look.lightingPreset);
              setTuckMode(look.tuckMode);
              setTab("studio");
            }}
            onDeleteLook={async (id) => {
              await api.deleteLook(id);
              setLooks((prev) => prev.filter((l) => l.id !== id));
              showToast("Deleted saved look");
            }}
          />
        )}
      </main>

      {photoOpen && <PhotoTryOn
        configured={health?.clothsyConfigured ?? false}
        garments={selectedGarments}
        onClose={() => setPhotoOpen(false)}
        onRun={runTryOnJob}
      />}

      <CustomModelModal
        open={modelModalOpen}
        onClose={() => setModelModalOpen(false)}
        onCreate={async (payload) => {
          const { model } = await api.createModel(payload);
          setModels((prev) => [...prev, model]);
          setSelectedModelId(model.id);
          showToast(`Added model ${model.name}`);
        }}
      />

      <CustomGarmentModal
        open={garmentModalOpen}
        onClose={() => setGarmentModalOpen(false)}
        onCreate={async (payload) => {
          const { garment } = await api.createGarment(payload);
          setGarments((prev) => [...prev, garment]);
          toggleGarment(garment);
          showToast(`Added ${garment.name}`);
        }}
      />
    </div>
  );
}
