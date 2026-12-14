import { useEffect, useMemo, useState } from "react";
import {
  Bookmark,
  Download,
  Layers,
  Play,
  Plus,
  Settings,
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
  TuckMode
} from "@shared/types";
import { api, type HealthResponse } from "./api";
import { CapsuleView } from "./components/CapsuleView";
import { LooksView } from "./components/LooksView";
import { CustomGarmentModal, CustomModelModal, SettingsModal } from "./components/Modals";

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

  const [byoApiKey, setByoApiKey] = useState("");
  const [preferRemote, setPreferRemote] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
        api.getHealth(byoApiKey),
        api.getModels(),
        api.getGarments(),
        api.getLooks()
      ]);
      setHealth(h);
      setModels(m.models);
      setGarments(g.garments);
      setLooks(l.looks);
    })();
  }, []);

  useEffect(() => {
    void api.getHealth(byoApiKey).then(setHealth).catch(() => {});
  }, [byoApiKey]);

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
      .catch(() => {});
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

  const runTryOnJob = async () => {
    setRunningJob(true);
    try {
      const { job: initial } = await api.enqueueTryOn(
        {
          modelId: selectedModelId,
          garmentIds: selectedGarmentIds,
          selectedSizes,
          lightingPreset,
          tuckMode,
          idempotencyKey: `${selectedModelId}-${selectedGarmentIds.join(",")}-${lightingPreset}-${tuckMode}-${Date.now()}`,
          preferRemote
        },
        byoApiKey
      );
      setActiveJob(initial);

      for (let i = 0; i < 25; i++) {
        await new Promise((r) => setTimeout(r, 250));
        const { job: updated } = await api.getTryOnJob(initial.id);
        setActiveJob(updated);
        if (updated.status === "succeeded" || updated.status === "failed") {
          if (updated.resultSvg) setPreviewSvg(updated.resultSvg);
          if (updated.fitAnalysis) setFitAnalysis(updated.fitAnalysis);
          if (updated.colorHarmony) setColorHarmony(updated.colorHarmony);
          showToast(
            updated.status === "succeeded"
              ? `Try-on complete via ${updated.engine}`
              : "Try-on job failed"
          );
          break;
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to run try-on job");
    } finally {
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

    const { look } = await api.saveLook({
      title,
      modelId: selectedModelId,
      garmentIds: selectedGarmentIds,
      selectedSizes,
      lightingPreset,
      tuckMode,
      fitConfidence: fitAnalysis.overallConfidence,
      harmonyScore: colorHarmony.overallScore,
      engine: activeJob?.engine ?? "local-compositor",
      previewSvg,
      previewUrl: activeJob?.resultUrl ?? null,
      notes: colorHarmony.explanation
    });
    setLooks((prev) => [look, ...prev]);
    showToast("Saved look to wardrobe gallery");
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
            {health?.clothsyConfigured ? "Clothsy AI Ready" : "Local Mesh Engine"}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setSettingsOpen(true)}>
            <Settings size={14} />
            Settings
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
        {tab === "studio" && (
          <div className="studio-grid">
            {/* Left column: Models & Garments */}
            <div>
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
                        {m.imageUrl && <img src={m.imageUrl} alt={m.name} />}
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
                          {g.imageUrl && <img src={g.imageUrl} alt={g.name} />}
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
              <div className="stage-toolbar">
                <div className="chip-row">
                  <span className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 4, marginRight: 4 }}>
                    <Sun size={14} /> Light:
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
                {activeJob?.resultUrl ? (
                  <img className="remote-render" src={activeJob.resultUrl} alt="Clothsy virtual try-on render" />
                ) : previewSvg ? (
                  <div
                    style={{ width: "100%", display: "flex", justifyContent: "center" }}
                    dangerouslySetInnerHTML={{ __html: previewSvg }}
                  />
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
                        {SIZES.map((sz) => (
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

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", marginTop: "0.9rem" }}>
                <button
                  type="button"
                  className="btn btn-accent"
                  style={{ flex: 1 }}
                  disabled={runningJob}
                  onClick={runTryOnJob}
                >
                  <Play size={15} />
                  {runningJob ? "Running try-on pipeline..." : "Run Try-On Job"}
                </button>
                <button type="button" className="btn" onClick={handleSaveLook}>
                  <Bookmark size={15} />
                  Save Look
                </button>
                <button type="button" className="btn" onClick={handleDownloadSvg}>
                  <Download size={15} />
                  SVG
                </button>
              </div>

              {activeJob && (
                <div style={{ marginTop: "0.85rem" }}>
                  <div className="panel-header" style={{ marginBottom: "0.4rem" }}>
                    <span className="muted mono">
                      Job {activeJob.id} · engine: <strong>{activeJob.engine}</strong>
                    </span>
                    <span className={`risk-pill ${activeJob.status === "succeeded" ? "risk-low" : "risk-moderate"}`}>
                      {activeJob.status}
                    </span>
                  </div>
                  {activeJob.fallbackReason && (
                    <div className="banner-note">{activeJob.fallbackReason}</div>
                  )}
                  <div className="timeline-list">
                    {activeJob.timeline.map((step, i) => (
                      <div key={`${step.status}-${i}`} className="timeline-item">
                        <span>{step.status}</span>
                        <span className="muted">{step.detail}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Right column: Fit Confidence & Color Harmony */}
            <div className="studio-right">
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">Fit confidence</h2>
                  {fitAnalysis && (
                    <span className={`risk-pill risk-${fitAnalysis.returnRiskBand}`}>
                      {fitAnalysis.returnRiskBand} return risk
                    </span>
                  )}
                </div>

                {fitAnalysis && (
                  <>
                    <div className="score-header">
                      <span className="big-score">{fitAnalysis.overallConfidence}%</span>
                      <span className="muted">Anthropometric ease score</span>
                    </div>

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

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        byoApiKey={byoApiKey}
        setByoApiKey={setByoApiKey}
        preferRemote={preferRemote}
        setPreferRemote={setPreferRemote}
        serverConfigured={health?.clothsyConfigured ?? false}
      />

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
          setSelectedGarmentIds((prev) => [...prev, garment.id]);
          showToast(`Added ${garment.name}`);
        }}
      />
    </div>
  );
}
