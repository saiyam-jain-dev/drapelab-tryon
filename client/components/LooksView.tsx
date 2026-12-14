import { Trash2, ArrowUpRight } from "lucide-react";
import type { SavedLook } from "@shared/types";

interface LooksViewProps {
  looks: SavedLook[];
  onLoadLook: (look: SavedLook) => void;
  onDeleteLook: (id: string) => void;
}

export function LooksView({ looks, onLoadLook, onDeleteLook }: LooksViewProps) {
  if (looks.length === 0) {
    return (
      <div className="panel" style={{ textAlign: "center", padding: "3rem 1.5rem" }}>
        <h2 className="panel-title" style={{ fontSize: "1.1rem" }}>No saved looks yet</h2>
        <p className="muted" style={{ maxWidth: 440, margin: "0.5rem auto 0" }}>
          Build an outfit in Try-On Studio, run a render job, and save it here to compare fit confidence and color harmony across looks.
        </p>
      </div>
    );
  }

  return (
    <div className="looks-grid">
      {looks.map((look) => (
        <div key={look.id} className="panel">
          <div className="look-thumb">
            {look.previewUrl ? (
              <img src={look.previewUrl} alt={look.title} style={{ height: "100%", width: "auto" }} />
            ) : (
              <div
                style={{ height: "100%", display: "flex", alignItems: "center" }}
                dangerouslySetInnerHTML={{ __html: look.previewSvg }}
              />
            )}
          </div>
          <div style={{ fontWeight: 700, fontSize: "0.94rem" }}>{look.title}</div>
          <div className="muted mono" style={{ fontSize: "0.74rem", marginTop: "0.2rem" }}>
            Fit {look.fitConfidence}/100 · Harmony {look.harmonyScore}/100 · {look.engine}
          </div>
          {look.notes && (
            <p className="muted" style={{ margin: "0.4rem 0 0", fontSize: "0.8rem" }}>
              {look.notes}
            </p>
          )}
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.8rem" }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ flex: 1 }}
              onClick={() => onLoadLook(look)}
            >
              <ArrowUpRight size={14} />
              Open in Studio
            </button>
            <button
              type="button"
              className="btn btn-sm"
              aria-label={`Delete ${look.title}`}
              onClick={() => onDeleteLook(look.id)}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
