import type { AiCheck, AiInfo, ModelProvider, Provider } from "../api";

export const PROVIDERS: { value: Provider; label: string; hint: string }[] = [
  { value: "claude-cli", label: "Claude Code", hint: "Uses your Claude Code login. No key needed." },
  { value: "anthropic", label: "Anthropic API", hint: "Uses your own Anthropic key." },
  { value: "openai", label: "OpenAI API", hint: "Uses your own OpenAI key." },
  { value: "auto", label: "Pick for me", hint: "First one that's set up: Anthropic, OpenAI, Claude Code." },
];

export function providerName(p: string | null | undefined) {
  for (let i = 0; i < PROVIDERS.length; i++) {
    if (PROVIDERS[i].value === p) return PROVIDERS[i].label;
  }
  return p || "none";
}

export type Tone = "good" | "bad" | "busy" | "idle";
export type AiState = { tone: Tone; title: string; detail: string; quote?: string };

function ago(at: number) {
  const s = Math.max(0, Math.round(Date.now() / 1000 - at));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

/** One reading of the AI's health for the whole page. */
export function aiState(info: AiInfo | null, check: AiCheck | null, checking: boolean): AiState {
  if (!info) return { tone: "idle", title: "Loading AI settings", detail: "" };
  if (checking || info.checking) {
    return { tone: "busy", title: "Testing the AI", detail: "Sending it a drawn picture. This takes 5 to 15 seconds." };
  }
  if (info.resolve_error) return { tone: "bad", title: "No AI set up", detail: info.resolve_error };
  if (!check) return { tone: "idle", title: "AI not tested yet", detail: "Run a test to make sure it answers." };

  const now: ModelProvider | null = info.resolved;
  if (now && (check.provider !== now || check.model !== info.models?.[now])) {
    return { tone: "idle", title: "AI settings changed", detail: "Test it again with the new settings." };
  }
  if (!check.ok) return { tone: "bad", title: "AI isn't answering", detail: check.error || "It gave no reason." };

  const seconds = Number.isFinite(check.ms) ? `${(check.ms / 1000).toFixed(1)} s` : "";
  const parts = [providerName(check.provider), check.model, seconds, ago(check.at)];
  let detail = "";
  for (let i = 0; i < parts.length; i++) {
    if (parts[i]) detail += (detail ? ", " : "") + parts[i];
  }
  return { tone: "good", title: "AI is working", detail, quote: check.comment };
}
