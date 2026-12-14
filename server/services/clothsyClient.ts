import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

export interface ClothsyConfig {
  apiKey?: string;
  baseUrl?: string;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  fetchImpl?: typeof fetch;
}

export interface ClothsyTryOnInput {
  modelImageUrl: string;
  garmentImageUrl: string;
  title: string;
  consentGranted: boolean;
  idempotencyKey?: string;
}

export interface ClothsyTryOnResult {
  remoteJobId: string;
  resultUrl: string;
}

export class ClothsyClientError extends Error {
  constructor(message: string, readonly statusCode = 500, readonly retryable = false) {
    super(message);
    this.name = "ClothsyClientError";
  }
}

const DEFAULT_BASE_URL = "https://api.clothsyai.fabricvton.com/api/v1";
const PNG_HEADER = Buffer.from("89504e470d0a1a0a", "hex");
const JPEG_HEADER = Buffer.from("ffd8ff", "hex");

export function parsePhoto(data: string): Blob | null {
  const match = /^data:(image\/(?:jpeg|png));base64,/.exec(data);
  if (!match || data.length > 5_600_000) return null;
  const encoded = data.slice(match[0].length);
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > 4_000_000 || bytes.toString("base64") !== encoded) return null;
  const signature = match[1] === "image/png" ? PNG_HEADER : JPEG_HEADER;
  if (!bytes.subarray(0, signature.length).equals(signature)) return null;
  return new Blob([bytes], { type: match[1] });
}

const help: Record<string, string> = {
  INVALID_API_KEY: "Check the server's Clothsy key.",
  INSUFFICIENT_CREDITS: "The Clothsy account is out of credits.",
  PERSON_PHOTO_REJECTED: "Choose a clear, full-length photo of one adult.",
  IMAGE_REJECTED: "Try a different photo.",
  GARMENT_REJECTED: "Choose a clear photo of one garment.",
  UNSUPPORTED_IMAGE: "Use JPEG or PNG files.",
  IMAGE_TOO_LARGE: "Choose photos smaller than 4 MB.",
  RATE_LIMITED: "Wait a minute before trying again."
};

type ResponseBody = { id?: string; status?: string; resultUrl?: string; code?: string };

export class ClothsyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly pollIntervalMs: number;
  private readonly maxPollAttempts: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: ClothsyConfig = {}) {
    this.apiKey = (config.apiKey ?? "").trim();
    this.baseUrl = (config.baseUrl ?? process.env.CLOTHSY_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.pollIntervalMs = config.pollIntervalMs ?? 2500;
    this.maxPollAttempts = config.maxPollAttempts ?? 48;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private async request(path: string, init: RequestInit, signal: AbortSignal): Promise<ResponseBody> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.apiKey}`);
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetchImpl(this.baseUrl + path, {
        ...init,
        headers,
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      });
      const body = (await res.json().catch(() => ({}))) as ResponseBody;
      if (res.ok) return body;

      // Only retry reads or creates with the same provider idempotency key.
      const retryable = res.status === 429 || res.status >= 500;
      if (attempt === 0 && retryable && path !== "/images") {
        const retryAfter = Number(res.headers.get("Retry-After")) * 1000;
        const wait = Math.max(this.pollIntervalMs, retryAfter || 0);
        if (wait <= 60_000) {
          await delay(wait, undefined, { signal });
          continue;
        }
      }
      const hint = help[body?.code ?? ""] ?? "Please try again later.";
      throw new ClothsyClientError(`Clothsy returned ${res.status}. ${hint}`, res.status, retryable);
    }
  }

  private async uploadPhoto(photo: Blob, signal: AbortSignal): Promise<string> {
    const form = new FormData();
    form.set("file", photo, photo.type === "image/png" ? "image.png" : "image.jpg");
    const payload = await this.request("/images", { method: "POST", body: form }, signal);
    if (!payload.id?.startsWith("img_")) throw new ClothsyClientError("Clothsy did not return an image ID.", 502);
    return payload.id;
  }

  async submitTryOn(input: ClothsyTryOnInput, signal = AbortSignal.timeout(60_000)): Promise<string> {
    if (!this.apiKey) throw new ClothsyClientError("Missing CLOTHSY_API_KEY", 401);
    if (input.consentGranted !== true) throw new ClothsyClientError("Confirm adult consent before uploading.", 403);
    const shopper = parsePhoto(input.modelImageUrl);
    const garment = parsePhoto(input.garmentImageUrl);
    if (!shopper || !garment) throw new ClothsyClientError("Use JPEG or PNG files up to 4 MB each.", 400);

    const [personImageId, garmentImageId] = await Promise.all([
      this.uploadPhoto(shopper, signal),
      this.uploadPhoto(garment, signal)
    ]);
    const payload = await this.request("/tryons", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": input.idempotencyKey ?? randomUUID()
      },
      body: JSON.stringify({ personImageId, garmentImageId, title: input.title, consent: input.consentGranted })
    }, signal);
    if (!payload.id) throw new ClothsyClientError("Clothsy did not return a try-on ID.", 502);
    return payload.id;
  }

  async pollTryOn(remoteJobId: string, signal = AbortSignal.timeout(150_000)): Promise<ClothsyTryOnResult> {
    for (let i = 0; i < this.maxPollAttempts; i++) {
      await delay(this.pollIntervalMs, undefined, { signal });
      const data = await this.request(`/tryons/${encodeURIComponent(remoteJobId)}`, { method: "GET" }, signal);
      if (data.status === "pending") continue;
      if (data.status === "success") {
        const preview = typeof data.resultUrl === "string" ? URL.parse(data.resultUrl) : null;
        if (preview?.protocol !== "https:" || preview.username || preview.password) {
          throw new ClothsyClientError("Clothsy returned an invalid preview link.", 502);
        }
        return { remoteJobId, resultUrl: preview.href };
      }
      throw new ClothsyClientError("Clothsy could not finish this preview. Try a clearer photo.", 502);
    }
    throw new ClothsyClientError("Clothsy took too long. This preview may still finish.", 504, true);
  }

  async runTryOn(input: ClothsyTryOnInput, onRemoteCreated?: (id: string) => void): Promise<ClothsyTryOnResult> {
    const signal = AbortSignal.timeout(150_000);
    const id = await this.submitTryOn(input, signal);
    onRemoteCreated?.(id);
    return this.pollTryOn(id, signal);
  }
}
