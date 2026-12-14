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
  category: string;
  consentGranted: boolean;
}

export interface ClothsyTryOnResult {
  remoteJobId: string;
  resultUrl: string;
}

export class ClothsyClientError extends Error {
  readonly statusCode: number;
  readonly retryable: boolean;

  constructor(message: string, statusCode = 500, retryable = false) {
    super(message);
    this.name = "ClothsyClientError";
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

const DEFAULT_BASE_URL = "https://api.clothsyai.fabricvton.com/api/v1";

export class ClothsyClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly pollIntervalMs: number;
  private readonly maxPollAttempts: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: ClothsyConfig = {}) {
    this.apiKey = (config.apiKey ?? "").trim();
    this.baseUrl = (config.baseUrl ?? process.env.CLOTHSY_API_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.pollIntervalMs = config.pollIntervalMs ?? 900;
    this.maxPollAttempts = config.maxPollAttempts ?? 12;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  hasCredentials(): boolean {
    return this.apiKey.length > 0;
  }

  private authHeaders(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.apiKey}`,
      "Content-Type": "application/json"
    };
  }

  /**
   * Optional upload helper for data-URI shopper photos via POST /images.
   */
  async uploadImageIfDataUrl(imageUrl: string): Promise<string> {
    if (!imageUrl.startsWith("data:")) {
      return imageUrl;
    }

    const res = await this.fetchImpl(`${this.baseUrl}/images`, {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify({ image: imageUrl })
    });

    if (!res.ok) {
      throw new ClothsyClientError(
        `Clothsy image upload failed (${res.status})`,
        res.status,
        res.status >= 500 || res.status === 429
      );
    }

    const payload = (await res.json()) as { id?: string; url?: string; imageId?: string };
    const resolved = payload.url ?? payload.id ?? payload.imageId;
    if (!resolved) {
      throw new ClothsyClientError("Clothsy /images response missing reference id or url", 502, false);
    }
    return resolved;
  }

  async submitTryOn(input: ClothsyTryOnInput): Promise<{ id: string; status: string; resultUrl?: string }> {
    if (!this.hasCredentials()) {
      throw new ClothsyClientError("Missing CLOTHSY_API_KEY", 401, false);
    }

    const shopperRef = await this.uploadImageIfDataUrl(input.modelImageUrl);
    const garmentRef = await this.uploadImageIfDataUrl(input.garmentImageUrl);

    const res = await this.fetchImpl(`${this.baseUrl}/tryons`, {
      method: "POST",
      headers: this.authHeaders(),
      body: JSON.stringify({
        personImageUrl: shopperRef,
        garmentImageUrl: garmentRef,
        category: input.category,
        consent: input.consentGranted
      })
    });

    if (!res.ok) {
      throw new ClothsyClientError(
        `Clothsy /tryons rejected request (${res.status})`,
        res.status,
        res.status >= 500 || res.status === 429
      );
    }

    const payload = (await res.json()) as { id?: string; jobId?: string; status?: string; resultUrl?: string };
    const id = payload.id ?? payload.jobId;
    if (!id) {
      throw new ClothsyClientError("Clothsy /tryons response missing job id", 502, false);
    }
    return { id, status: payload.status ?? "pending", resultUrl: payload.resultUrl };
  }

  async pollTryOn(remoteJobId: string): Promise<ClothsyTryOnResult> {
    let delayMs = this.pollIntervalMs;

    for (let attempt = 1; attempt <= this.maxPollAttempts; attempt++) {
      const res = await this.fetchImpl(`${this.baseUrl}/tryons/${encodeURIComponent(remoteJobId)}`, {
        method: "GET",
        headers: this.authHeaders()
      });

      if (!res.ok) {
        throw new ClothsyClientError(
          `Clothsy status check failed (${res.status})`,
          res.status,
          res.status >= 500 || res.status === 429
        );
      }

      const payload = (await res.json()) as {
        status?: string;
        resultUrl?: string;
        error?: string;
      };
      const status = (payload.status ?? "").toLowerCase();

      if ((status === "success" || status === "succeeded" || status === "completed") && payload.resultUrl) {
        return { remoteJobId, resultUrl: payload.resultUrl };
      }
      if (status === "failed" || status === "error") {
        throw new ClothsyClientError(payload.error ?? "Clothsy remote try-on failed", 502, false);
      }

      if (attempt < this.maxPollAttempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        delayMs = Math.min(5000, Math.round(delayMs * 1.4));
      }
    }

    throw new ClothsyClientError("Clothsy try-on polling timed out", 504, true);
  }

  async runTryOn(
    input: ClothsyTryOnInput,
    onRemoteCreated?: (remoteId: string) => void
  ): Promise<ClothsyTryOnResult> {
    const initial = await this.submitTryOn(input);
    onRemoteCreated?.(initial.id);
    if (
      (initial.status.toLowerCase() === "success" || initial.status.toLowerCase() === "succeeded") &&
      initial.resultUrl
    ) {
      return { remoteJobId: initial.id, resultUrl: initial.resultUrl };
    }
    return this.pollTryOn(initial.id);
  }
}
