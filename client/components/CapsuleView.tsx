import { useEffect, useState } from "react";
import { Sparkles, ArrowRight } from "lucide-react";
import type { CapsulePlan, SeasonTag } from "@shared/types";
import { api } from "../api";

interface CapsuleViewProps {
  onLoadOutfit: (garmentIds: string[]) => void;
}

export function CapsuleView({ onLoadOutfit }: CapsuleViewProps) {
  const [targetSize, setTargetSize] = useState(6);
  const [season, setSeason] = useState<SeasonTag | "">("");
  const [circularOnly, setCircularOnly] = useState(false);
  const [plan, setPlan] = useState<CapsulePlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runPlanner = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.buildCapsule({
        targetSize,
        season: season || undefined,
        circularOnly
      });
      setPlan(res.plan);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to compute capsule plan");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runPlanner();
  }, [targetSize, season, circularOnly]);

  // Lay out capsule nodes on a circle for the compatibility graph SVG
  const nodes = plan?.capsuleGarments ?? [];
  const radius = 115;
  const cx = 160;
  const cy = 145;
  const nodePositions = new Map<string, { x: number; y: number }>();
  nodes.forEach((g, idx) => {
    const angle = (idx / Math.max(1, nodes.length)) * Math.PI * 2 - Math.PI / 2;
    nodePositions.set(g.id, {
      x: cx + Math.cos(angle) * radius,
      y: cy + Math.sin(angle) * radius
    });
  });

  return (
    <div className="capsule-grid">
      <div>
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Capsule parameters</h2>
            <span className="tag-badge">Graph solver</span>
          </div>

          <div className="form-field" style={{ marginBottom: "0.75rem" }}>
            <label htmlFor="capsule-size">
              Capsule piece count: <strong className="mono">{targetSize}</strong>
            </label>
            <input
              id="capsule-size"
              type="range"
              min={3}
              max={9}
              value={targetSize}
              onChange={(e) => setTargetSize(Number(e.target.value))}
            />
          </div>

          <div className="form-field" style={{ marginBottom: "0.75rem" }}>
            <label htmlFor="capsule-season">Season filter</label>
            <select
              id="capsule-season"
              value={season}
              onChange={(e) => setSeason(e.target.value as SeasonTag | "")}
            >
              <option value="">All seasons</option>
              <option value="spring">Spring</option>
              <option value="summer">Summer</option>
              <option value="fall">Fall</option>
              <option value="winter">Winter</option>
            </select>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.84rem", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={circularOnly}
              onChange={(e) => setCircularOnly(e.target.checked)}
            />
            Resale / circular pieces only
          </label>

          {error && <div className="banner-note banner-warn">{error}</div>}
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">Compatibility graph</h2>
            <span className="muted mono">{plan?.graphEdges.length ?? 0} edges</span>
          </div>

          <svg viewBox="0 0 320 290" style={{ width: "100%", height: "auto", background: "#FAF8F5", borderRadius: 8, border: "1px solid #E4DDD2" }}>
            {plan?.graphEdges.map((edge) => {
              const p1 = nodePositions.get(edge.sourceId);
              const p2 = nodePositions.get(edge.targetId);
              if (!p1 || !p2) return null;
              const strong = edge.weight >= 78;
              return (
                <line
                  key={`${edge.sourceId}-${edge.targetId}`}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={strong ? "#3F6656" : "#C9BFA9"}
                  strokeWidth={strong ? 2.1 : 1}
                  strokeOpacity={strong ? 0.75 : 0.45}
                />
              );
            })}
            {nodes.map((g) => {
              const pos = nodePositions.get(g.id);
              if (!pos) return null;
              return (
                <g key={g.id}>
                  <circle cx={pos.x} cy={pos.y} r="17" fill={g.primaryHex} stroke="#FFFFFF" strokeWidth="2.5" />
                  <circle cx={pos.x} cy={pos.y} r="18" fill="none" stroke="#1B1917" strokeOpacity="0.2" strokeWidth="1" />
                  <text
                    x={pos.x}
                    y={pos.y + 30}
                    textAnchor="middle"
                    fontSize="9.5"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                    fill="#1B1917"
                  >
                    {g.name.split(" ").slice(0, 2).join(" ")}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Selected capsule ({nodes.length} pieces)</h2>
            <p className="muted" style={{ margin: "0.2rem 0 0" }}>
              {loading
                ? "Computing compatibility graph..."
                : `${plan?.highScoreOutfitsCount ?? 0} high-compatibility outfits (${plan?.averageCompatibility ?? 0}/100 avg score) from ${plan?.totalOutfitsYielded ?? 0} combinations.`}
            </p>
          </div>
        </div>

        <div className="chip-row" style={{ marginBottom: "1rem" }}>
          {nodes.map((g) => (
            <span
              key={g.id}
              className="tag-badge"
              style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", padding: "0.3rem 0.55rem" }}
            >
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: g.primaryHex, border: "1px solid rgba(0,0,0,0.2)" }} />
              {g.name} ({g.category})
            </span>
          ))}
        </div>

        <h3 className="panel-title" style={{ marginBottom: "0.65rem" }}>Top generated outfits</h3>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
          {plan?.topOutfits.map((outfit, idx) => (
            <div
              key={`${outfit.garmentIds.join("-")}-${idx}`}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                padding: "0.65rem 0.75rem",
                border: "1px solid var(--border)",
                borderRadius: 9,
                background: "var(--bg)"
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>
                  {outfit.garmentNames.join(" + ")}
                </div>
                <div className="muted mono" style={{ fontSize: "0.74rem" }}>
                  Score {outfit.compatibilityScore}/100 · Color {outfit.harmonyScore}/100 · {outfit.formality}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onLoadOutfit(outfit.garmentIds)}
              >
                <Sparkles size={13} />
                Try on
                <ArrowRight size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
