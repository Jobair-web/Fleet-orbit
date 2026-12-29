/**
 * AI model gateway — SERVER ONLY. Import this only from route handlers /
 * server services, never from a client component. API keys are read from
 * server env vars (never NEXT_PUBLIC_*, never logged, never returned).
 *
 * Providers are a fixed allowlist of OpenAI-compatible chat-completions
 * endpoints. The client can never choose a URL, model or key. One call per
 * agent run; a second (fallback) provider is tried ONLY on a transient
 * failure (network error / timeout / provider 5xx). Quota (429), billing
 * (402) and auth (401/403) failures are never bypassed via another
 * provider — the caller falls back to deterministic verified facts.
 */

export type AiProviderName = "openrouter" | "groq" | "gemini";

export interface AiProviderConfig {
  provider: AiProviderName;
  url: string;
  model: string;
  apiKey: string;
}

export interface AiChatResult {
  text: string;
  provider: AiProviderName;
  model: string;
}

export type AiFailureKind =
  | "disabled" // feature flag off
  | "config" // provider/key/model not configured
  | "transient" // network / timeout / 5xx — fallback provider allowed
  | "quota" // 429 / 402 — never bypass
  | "auth" // 401 / 403 — never bypass
  | "invalid"; // unusable provider payload

export class AiGatewayError extends Error {
  kind: AiFailureKind;
  provider?: AiProviderName;
  constructor(kind: AiFailureKind, message: string, provider?: AiProviderName) {
    super(message);
    this.kind = kind;
    this.provider = provider;
  }
  /** Only transient failures may try the optional second provider. */
  get retryable(): boolean {
    return this.kind === "transient";
  }
}

type Env = Record<string, string | undefined>;

/**
 * Feature flag. Enabled by default so that adding one free key is enough;
 * set AI_AGENTS_ENABLED=false to switch every agent to its deterministic
 * fallback. With no key configured the agents still work (fallback mode).
 */
export function aiAgentsEnabled(env: Env = process.env): boolean {
  return (env.AI_AGENTS_ENABLED ?? "true").toLowerCase() !== "false";
}

const PROVIDERS: Record<
  AiProviderName,
  { url: string; keyEnv: string; modelEnv: string; defaultModel: string }
> = {
  openrouter: {
    url: "https://openrouter.ai/api/v1/chat/completions",
    keyEnv: "OPENROUTER_API_KEY",
    modelEnv: "OPENROUTER_MODEL",
    defaultModel: "openrouter/free",
  },
  groq: {
    url: "https://api.groq.com/openai/v1/chat/completions",
    keyEnv: "GROQ_API_KEY",
    modelEnv: "GROQ_MODEL",
    defaultModel: "",
  },
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    keyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    defaultModel: "gemini-3.5-flash-lite",
  },
};

export function providerConfig(
  name: string | undefined,
  env: Env = process.env,
): AiProviderConfig | null {
  if (!name || !(name in PROVIDERS)) return null;
  const provider = name as AiProviderName;
  const spec = PROVIDERS[provider];
  const apiKey = env[spec.keyEnv]?.trim();
  const model = env[spec.modelEnv]?.trim() || spec.defaultModel;
  if (!apiKey || !model) return null;
  return { provider, url: spec.url, model, apiKey };
}

/** The configured primary provider, or null when AI cannot run live. */
export function primaryProvider(env: Env = process.env): AiProviderConfig | null {
  if (!aiAgentsEnabled(env)) return null;
  return providerConfig(env.AI_PROVIDER?.trim() || "openrouter", env);
}

export function aiConfigured(env: Env = process.env): boolean {
  return primaryProvider(env) !== null;
}

const TIMEOUT_MS = 8000;
const MAX_OUTPUT_TOKENS = 450;
const MAX_PROMPT_CHARS = 12000;
const MAX_RESPONSE_CHARS = 10000;

type Fetcher = typeof fetch;

async function callProvider(
  config: AiProviderConfig,
  system: string,
  user: string,
  fetcher: Fetcher,
): Promise<AiChatResult> {
  let response: Response;
  try {
    response = await fetcher(config.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.2,
        stream: false,
      }),
    });
  } catch {
    // Network failure or our own 8s timeout — transient by definition.
    throw new AiGatewayError("transient", "AI provider unreachable", config.provider);
  }

  if (!response.ok) {
    const status = response.status;
    const kind: AiFailureKind =
      status === 429 || status === 402
        ? "quota"
        : status === 401 || status === 403
          ? "auth"
          : status >= 500
            ? "transient"
            : "invalid";
    // Status only — never surface the provider body (may echo request data).
    throw new AiGatewayError(kind, `AI provider request failed (${status})`, config.provider);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AiGatewayError("invalid", "AI provider returned invalid JSON", config.provider);
  }
  const body = payload as {
    model?: unknown;
    choices?: { message?: { content?: unknown } }[];
  };
  const text = body.choices?.[0]?.message?.content;
  if (typeof text !== "string" || !text.trim() || text.length > MAX_RESPONSE_CHARS) {
    throw new AiGatewayError("invalid", "AI provider returned no usable text", config.provider);
  }
  return {
    text,
    provider: config.provider,
    model: typeof body.model === "string" && body.model ? body.model : config.model,
  };
}

/**
 * One bounded model call. Throws AiGatewayError on any failure; the agent
 * layer turns that into the labelled deterministic fallback.
 */
export async function completeChat(
  args: { system: string; user: string },
  env: Env = process.env,
  fetcher: Fetcher = fetch,
): Promise<AiChatResult> {
  if (!aiAgentsEnabled(env)) {
    throw new AiGatewayError("disabled", "AI agents are disabled");
  }
  if (args.system.length + args.user.length > MAX_PROMPT_CHARS) {
    throw new AiGatewayError("invalid", "AI prompt too large");
  }
  const primary = primaryProvider(env);
  if (!primary) {
    throw new AiGatewayError("config", "AI provider is not configured");
  }
  try {
    return await callProvider(primary, args.system, args.user, fetcher);
  } catch (err) {
    const backupName = env.AI_FALLBACK_PROVIDER?.trim();
    const backup = backupName ? providerConfig(backupName, env) : null;
    if (
      !(err instanceof AiGatewayError) ||
      !err.retryable ||
      !backup ||
      backup.provider === primary.provider
    ) {
      throw err;
    }
    return callProvider(backup, args.system, args.user, fetcher);
  }
}
