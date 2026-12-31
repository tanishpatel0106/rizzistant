// Calls to tools/ui.py. Every route is on the same origin as the page.

export type Provider = "auto" | "claude-cli" | "anthropic" | "openai";
export type ModelProvider = Exclude<Provider, "auto">;

export type AiCheck = {
  ok: boolean;
  provider: string;
  model: string;
  ms: number;
  comment?: string;
  error?: string;
  people?: number | null;
  at: number; // unix seconds
  source: "test" | "run";
};

export type Pending =
  | { kind: "decide"; question: string }
  | { kind: "comment"; origin: string; suggestion: string };

export type RunState = {
  running: boolean;
  pending: Pending | null;
  log: string[];
  cap: number;
  today: number;
  ai: AiCheck | null;
};

export type AiInfo = {
  provider: Provider;
  resolved: ModelProvider | null;
  resolve_error: string | null;
  models: Record<ModelProvider, string>;
  keys: { anthropic: string | null; openai: string | null };
  cli: boolean;
  checking: boolean;
};

export type RunOptions = {
  cap: number;
  auto: boolean;
  full: boolean;
  source: "model" | "list" | "none";
  fallback: boolean;
  solo: boolean;
};

async function json<T>(r: Response): Promise<T> {
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `${r.status} ${r.statusText}`);
  return body as T;
}

const post = <T,>(path: string, body: unknown = {}) =>
  fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(
    (r) => json<T>(r),
  );

export const api = {
  state: () => fetch("/state", { cache: "no-store" }).then((r) => json<RunState>(r)),
  ai: () => fetch("/ai", { cache: "no-store" }).then((r) => json<AiInfo>(r)),
  saveAi: (body: { provider?: Provider; models?: Partial<Record<ModelProvider, string>>; keys?: Partial<Record<"anthropic" | "openai", string>> }) =>
    post<AiInfo>("/ai", body),
  checkAi: () => post<AiCheck>("/ai/check"),
  start: (o: RunOptions) => post("/start", o),
  stop: () => post("/stop"),
  answer: (answer: string) => post("/answer", { answer }),
  prompts: () => fetch("/prompts").then((r) => json<{ text: string }>(r)),
  savePrompts: (text: string) => post("/prompts", { text }),
  async frame(): Promise<string> {
    const r = await fetch(`/frame.png?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `${r.status}`);
    return URL.createObjectURL(await r.blob());
  },
};
