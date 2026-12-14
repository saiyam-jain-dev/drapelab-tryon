import { useState, type ChangeEvent, type FormEvent } from "react";
import { X } from "lucide-react";
import type {
  AccessibilityTag,
  FitPreference,
  GarmentItem,
  ModelProfile,
  PoseType,
  SeasonTag
} from "@shared/types";

const ACCESSIBILITY_OPTIONS: Array<{ tag: AccessibilityTag; label: string }> = [
  { tag: "magnetic-closures", label: "Magnetic closures" },
  { tag: "wide-armhole", label: "Wide armhole" },
  { tag: "seated-rise", label: "Seated rise" },
  { tag: "flat-seams", label: "Flat seams" },
  { tag: "pull-on-waist", label: "Pull-on waist" },
  { tag: "sensory-friendly", label: "Sensory friendly" }
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

export function SettingsModal(props: {
  open: boolean;
  onClose: () => void;
  byoApiKey: string;
  setByoApiKey: (key: string) => void;
  preferRemote: boolean;
  setPreferRemote: (v: boolean) => void;
  serverConfigured: boolean;
}) {
  if (!props.open) return null;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Engine settings">
      <div className="modal-card">
        <div className="panel-header">
          <h2 className="panel-title">Try-on engine & Clothsy AI settings</h2>
          <button type="button" className="btn btn-sm" onClick={props.onClose} aria-label="Close settings">
            <X size={15} />
          </button>
        </div>

        <div className="banner-note">
          Server env key status: <strong>{props.serverConfigured ? "Configured" : "Not set (local mode)"}</strong>.
          Optional keys entered below stay in memory for this browser tab and are sent only in the{" "}
          <code>X-Clothsy-Key</code> request header.
        </div>

        <div className="form-field" style={{ marginTop: "0.85rem" }}>
          <label htmlFor="byo-clothsy-key">Clothsy API Key (optional BYO key)</label>
          <input
            id="byo-clothsy-key"
            type="password"
            placeholder="clothsy_live_..."
            value={props.byoApiKey}
            onChange={(e) => props.setByoApiKey(e.target.value)}
          />
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginTop: "0.85rem", fontSize: "0.84rem" }}>
          <input
            type="checkbox"
            checked={props.preferRemote}
            onChange={(e) => props.setPreferRemote(e.target.checked)}
          />
          Use Clothsy remote API when key and photo URLs are present (falls back to local mesh compositor otherwise)
        </label>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "1.1rem" }}>
          {props.byoApiKey && (
            <button type="button" className="btn" onClick={() => props.setByoApiKey("")}>
              Clear key
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={props.onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export function CustomModelModal(props: {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: Omit<ModelProfile, "id">) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [heightCm, setHeightCm] = useState(170);
  const [chestCm, setChestCm] = useState(94);
  const [waistCm, setWaistCm] = useState(76);
  const [hipCm, setHipCm] = useState(98);
  const [shoulderCm, setShoulderCm] = useState(42);
  const [inseamCm, setInseamCm] = useState(77);
  const [skinHex, setSkinHex] = useState("#B98462");
  const [pose, setPose] = useState<PoseType>("front-neutral");
  const [fitPreference, setFitPreference] = useState<FitPreference>("tailored");
  const [needs, setNeeds] = useState<AccessibilityTag[]>([]);
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  if (!props.open) return null;

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageUrl(await readFileAsDataUrl(file));
  };

  const toggleNeed = (tag: AccessibilityTag) => {
    setNeeds((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await props.onCreate({
        name: name.trim(),
        tagline: `${heightCm} cm · ${fitPreference} fit`,
        heightCm,
        chestCm,
        waistCm,
        hipCm,
        shoulderCm,
        inseamCm,
        skinHex,
        pose,
        fitPreference,
        accessibilityNeeds: needs,
        imageUrl
      });
      setName("");
      setImageUrl(undefined);
      props.onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Create custom model">
      <div className="modal-card">
        <div className="panel-header">
          <h2 className="panel-title">Add custom model profile</h2>
          <button type="button" className="btn btn-sm" onClick={props.onClose} aria-label="Close modal">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="model-name">Display name</label>
              <input id="model-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya S." />
            </div>
            <div className="form-field">
              <label htmlFor="model-height">Height (cm)</label>
              <input id="model-height" type="number" min={130} max={220} value={heightCm} onChange={(e) => setHeightCm(Number(e.target.value))} />
            </div>
            <div className="form-field">
              <label htmlFor="model-shoulder">Shoulder (cm)</label>
              <input id="model-shoulder" type="number" min={30} max={65} value={shoulderCm} onChange={(e) => setShoulderCm(Number(e.target.value))} />
            </div>
            <div className="form-field">
              <label htmlFor="model-chest">Chest (cm)</label>
              <input id="model-chest" type="number" min={65} max={160} value={chestCm} onChange={(e) => setChestCm(Number(e.target.value))} />
            </div>
            <div className="form-field">
              <label htmlFor="model-waist">Waist (cm)</label>
              <input id="model-waist" type="number" min={50} max={150} value={waistCm} onChange={(e) => setWaistCm(Number(e.target.value))} />
            </div>
            <div className="form-field">
              <label htmlFor="model-hip">Hip (cm)</label>
              <input id="model-hip" type="number" min={70} max={165} value={hipCm} onChange={(e) => setHipCm(Number(e.target.value))} />
            </div>
            <div className="form-field">
              <label htmlFor="model-inseam">Inseam (cm)</label>
              <input id="model-inseam" type="number" min={55} max={105} value={inseamCm} onChange={(e) => setInseamCm(Number(e.target.value))} />
            </div>
            <div className="form-field">
              <label htmlFor="model-skin">Skin tone hex</label>
              <input id="model-skin" type="color" value={skinHex} onChange={(e) => setSkinHex(e.target.value)} style={{ height: 36, padding: 2 }} />
            </div>
            <div className="form-field">
              <label htmlFor="model-fit">Fit preference</label>
              <select id="model-fit" value={fitPreference} onChange={(e) => setFitPreference(e.target.value as FitPreference)}>
                <option value="compression">Compression</option>
                <option value="tailored">Tailored</option>
                <option value="relaxed">Relaxed</option>
                <option value="oversized">Oversized</option>
              </select>
            </div>
            <div className="form-field" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="model-pose">Pose</label>
              <select id="model-pose" value={pose} onChange={(e) => setPose(e.target.value as PoseType)}>
                <option value="front-neutral">Standing neutral</option>
                <option value="relaxed-three-quarter">Relaxed three-quarter</option>
                <option value="seated-accessible">Seated / wheelchair fit</option>
              </select>
            </div>
            <div className="form-field" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="model-photo">Optional shopper portrait photo</label>
              <input id="model-photo" type="file" accept="image/*" onChange={handleFile} />
            </div>
          </div>

          <div style={{ marginTop: "0.75rem" }}>
            <div className="muted" style={{ marginBottom: "0.35rem" }}>Accessibility needs</div>
            <div className="chip-row">
              {ACCESSIBILITY_OPTIONS.map((opt) => (
                <button
                  key={opt.tag}
                  type="button"
                  className={`chip ${needs.includes(opt.tag) ? "acc-active" : ""}`}
                  onClick={() => toggleNeed(opt.tag)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "1rem" }}>
            <button type="button" className="btn" onClick={props.onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Saving..." : "Save model"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CustomGarmentModal(props: {
  open: boolean;
  onClose: () => void;
  onCreate: (payload: {
    name: string;
    brand: string;
    category: GarmentItem["category"];
    primaryHex: string;
    fabric: GarmentItem["fabric"];
    stretchPct: number;
    formality: GarmentItem["formality"];
    seasons: SeasonTag[];
    priceUsd: number;
    resaleCircular: boolean;
    accessibilityFeatures: AccessibilityTag[];
    accessibilityNotes: string;
    imageUrl?: string;
    chestCm: number;
    waistCm: number;
    hipCm: number;
    shoulderCm: number;
    lengthCm: number;
  }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("Personal Closet");
  const [category, setCategory] = useState<GarmentItem["category"]>("top");
  const [primaryHex, setPrimaryHex] = useState("#2D5A5B");
  const [fabric, setFabric] = useState<GarmentItem["fabric"]>("poplin");
  const [stretchPct, setStretchPct] = useState(4);
  const [formality, setFormality] = useState<GarmentItem["formality"]>("smart-casual");
  const [resaleCircular, setResaleCircular] = useState(true);
  const [features, setFeatures] = useState<AccessibilityTag[]>([]);
  const [notes, setNotes] = useState("Custom garment uploaded by user.");
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);

  if (!props.open) return null;

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageUrl(await readFileAsDataUrl(file));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await props.onCreate({
        name: name.trim(),
        brand: brand.trim() || "Personal Closet",
        category,
        primaryHex,
        fabric,
        stretchPct,
        formality,
        seasons: ["spring", "summer", "fall"],
        priceUsd: 75,
        resaleCircular,
        accessibilityFeatures: features,
        accessibilityNotes: notes,
        imageUrl,
        chestCm: 102,
        waistCm: 88,
        hipCm: 100,
        shoulderCm: 44,
        lengthCm: category === "bottom" ? 100 : 71
      });
      setName("");
      setImageUrl(undefined);
      props.onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Add custom garment">
      <div className="modal-card">
        <div className="panel-header">
          <h2 className="panel-title">Add garment to wardrobe</h2>
          <button type="button" className="btn btn-sm" onClick={props.onClose} aria-label="Close modal">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="garment-name">Garment name</label>
              <input id="garment-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Teal Overshirt" />
            </div>
            <div className="form-field">
              <label htmlFor="garment-brand">Brand</label>
              <input id="garment-brand" value={brand} onChange={(e) => setBrand(e.target.value)} />
            </div>
            <div className="form-field">
              <label htmlFor="garment-cat">Category</label>
              <select id="garment-cat" value={category} onChange={(e) => setCategory(e.target.value as GarmentItem["category"])}>
                <option value="top">Top</option>
                <option value="bottom">Bottom</option>
                <option value="outerwear">Outerwear</option>
                <option value="dress">Dress</option>
                <option value="footwear">Footwear</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="garment-color">Primary color</label>
              <input id="garment-color" type="color" value={primaryHex} onChange={(e) => setPrimaryHex(e.target.value)} style={{ height: 36, padding: 2 }} />
            </div>
            <div className="form-field">
              <label htmlFor="garment-fabric">Fabric</label>
              <select id="garment-fabric" value={fabric} onChange={(e) => setFabric(e.target.value as GarmentItem["fabric"])}>
                <option value="poplin">Poplin</option>
                <option value="denim">Denim</option>
                <option value="knit">Knit</option>
                <option value="linen">Linen</option>
                <option value="wool">Wool</option>
                <option value="technical">Technical</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="garment-stretch">Stretch %</label>
              <input id="garment-stretch" type="number" min={0} max={35} value={stretchPct} onChange={(e) => setStretchPct(Number(e.target.value))} />
            </div>
            <div className="form-field">
              <label htmlFor="garment-formality">Formality</label>
              <select id="garment-formality" value={formality} onChange={(e) => setFormality(e.target.value as GarmentItem["formality"])}>
                <option value="casual">Casual</option>
                <option value="smart-casual">Smart-casual</option>
                <option value="formal">Formal</option>
                <option value="athleisure">Athleisure</option>
              </select>
            </div>
            <div className="form-field" style={{ gridColumn: "1 / -1" }}>
              <label htmlFor="garment-photo">Optional garment photo</label>
              <input id="garment-photo" type="file" accept="image/*" onChange={handleFile} />
            </div>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginTop: "0.75rem", fontSize: "0.82rem" }}>
            <input type="checkbox" checked={resaleCircular} onChange={(e) => setResaleCircular(e.target.checked)} />
            Circular / resale item
          </label>

          <div style={{ marginTop: "0.75rem" }}>
            <div className="muted" style={{ marginBottom: "0.35rem" }}>Accessibility features</div>
            <div className="chip-row">
              {ACCESSIBILITY_OPTIONS.map((opt) => (
                <button
                  key={opt.tag}
                  type="button"
                  className={`chip ${features.includes(opt.tag) ? "acc-active" : ""}`}
                  onClick={() =>
                    setFeatures((prev) =>
                      prev.includes(opt.tag) ? prev.filter((x) => x !== opt.tag) : [...prev, opt.tag]
                    )
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field" style={{ marginTop: "0.75rem" }}>
            <label htmlFor="garment-notes">Construction / sensory note</label>
            <input id="garment-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "1rem" }}>
            <button type="button" className="btn" onClick={props.onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? "Adding..." : "Add piece"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
