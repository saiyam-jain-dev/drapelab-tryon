import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, X } from "lucide-react";
import type { GarmentItem, TryOnPhotos } from "@shared/types";

async function readPhoto(file: File): Promise<string> {
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 4_000_000) {
    throw new Error("Choose a JPEG or PNG no larger than 4 MB.");
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the photo. Choose another file."));
    reader.readAsDataURL(file);
  });
}

export function PhotoTryOn({ garments, configured, onClose, onRun }: {
  garments: GarmentItem[];
  configured: boolean;
  onClose: () => void;
  onRun: (photos: TryOnPhotos) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!configured || !consent || reading) return;
    const form = new FormData(e.currentTarget);
    setReading(true);
    try {
      const [modelImageUrl, garmentImageUrl] = await Promise.all([
        readPhoto(form.get("person") as File),
        readPhoto(form.get("garment") as File)
      ]);
      if (!dialog.current?.open) return;
      onRun({ modelImageUrl, garmentImageUrl, garmentId: String(form.get("garmentId")), consentGranted: consent });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load these photos.");
      setReading(false);
    }
  }

  return (
    <dialog ref={dialog} className="modal-card photo-dialog" onCancel={onClose} aria-labelledby="photo-title">
      <div className="panel-header">
        <h2 id="photo-title" className="panel-title">Photo try-on with Clothsy AI</h2>
        <button className="btn btn-sm" onClick={onClose} aria-label="Close photo try-on"><X size={15} /></button>
      </div>
      <p className="muted">Choose one piece from this outfit. Use a full-length photo facing the camera and a clear picture of that garment. The fit chart uses your selected profile, independently of the photo.</p>
      {!configured && <p className="banner-note banner-warn">Photo try-on needs a Clothsy key on the server. You can still compare sizes and save sketches in this preview.</p>}
      <form onSubmit={submit} onChange={() => setError("")}>
        <label className="form-field">Piece to preview
          <select name="garmentId" onChange={() => setConsent(false)}>
            {garments.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <fieldset disabled={!configured || reading}>
          <label className="form-field">Shopper photo
            <input name="person" type="file" required accept="image/jpeg,image/png" onChange={() => setConsent(false)} />
          </label>
          <label className="form-field">Garment photo
            <input name="garment" type="file" required accept="image/jpeg,image/png" onChange={() => setConsent(false)} />
          </label>
          <p className="muted">JPEG or PNG, up to 4 MB each. DrapeLab sends both photos to Clothsy for this request. The image IDs and result link work for 24 hours. Saved looks keep only the sketch.</p>
          <label className="consent-row">
            <input type="checkbox" required checked={consent} onChange={e => setConsent(e.target.checked)} />
            I have permission to use both images. The only person pictured is an adult who agreed to this AI try-on.
          </label>
          {error && <p role="alert" className="banner-note banner-warn">{error}</p>}
          <button className="btn btn-accent" disabled={!consent} type="submit">
            <Camera size={16} /> {reading ? "Loading photos..." : "Generate preview (1 credit)"}
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}
