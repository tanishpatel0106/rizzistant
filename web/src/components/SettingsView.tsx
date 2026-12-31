import { IconMinus, IconPlus } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, type AiCheck, type AiInfo, type ModelProvider, type Provider, type RunOptions } from "@/api";
import { GlowingEffect } from "@/components/ui/glowing-effect";
import { PillChoice } from "@/components/ui/pill-tabs";
import { StatefulButton } from "@/components/ui/stateful-button";
import { PROVIDERS, aiState, providerName } from "@/lib/ai";
import { MAX_CAP, MIN_CAP, clampCap } from "@/lib/run";
import { cn } from "@/lib/utils";

export function SettingsView(props: {
  opts: RunOptions;
  setOpts: (o: Partial<RunOptions>) => void;
  running: boolean;
  info: AiInfo | null;
  setInfo: (i: AiInfo) => void;
  check: AiCheck | null;
}) {
  return (
    <>
      {props.running && <p className="mb-6 rounded-2xl border border-line bg-panel px-5 py-4 font-medium">A run is going, so settings are locked. Stop it to change them.</p>}
      <RunSettings {...props} />
      <AiSettings {...props} />
    </>
  );
}

function RunSettings({ opts, setOpts, running }: { opts: RunOptions; setOpts: (o: Partial<RunOptions>) => void; running: boolean }) {
  return (
    <section>
      <h2 className="mb-4 text-3xl font-bold">How it runs</h2>
      <PillChoice name="mode" legend="Who decides" hint={opts.auto ? "Every profile it scans gets a like, without asking you, until the daily limit." : "It stops on each profile and waits for you."} items={[{ value: false, label: "I do" }, { value: true, label: "Auto" }]} value={opts.auto} onChange={(auto) => setOpts({ auto })} disabled={running} />
      <PillChoice name="source" legend="Comment" hint={{ model: "The AI looks at the photo and writes one line about it.", list: "A random line from My lines.", none: "The like goes out on its own." }[opts.source]} items={[{ value: "model", label: "AI" }, { value: "list", label: "My lines" }, { value: "none", label: "None" }]} value={opts.source} onChange={(source) => setOpts({ source })} disabled={running} />
      {opts.source === "model" && (
        <PillChoice name="fallback" legend="If the AI fails" hint={opts.fallback ? "It uses a random line from My lines instead." : "The run stops and nothing is sent."} items={[{ value: false, label: "Stop" }, { value: true, label: "Use my lines" }]} value={opts.fallback} onChange={(fallback) => setOpts({ fallback })} disabled={running} />
      )}
      <PillChoice name="solo" legend="Photo to like" hint={opts.solo ? "The AI counts the people first. Group photos are passed over, and a profile with none in 4 checks is skipped." : "Any photo, group shots included."} items={[{ value: true, label: "Just them" }, { value: false, label: "Any" }]} value={opts.solo} onChange={(solo) => setOpts({ solo })} disabled={running} />
      <PillChoice name="full" legend="How far to scroll" hint={opts.full ? "Reads to the end every time. Slower." : "Stops at a random point, as people do."} items={[{ value: false, label: "Some" }, { value: true, label: "All of it" }]} value={opts.full} onChange={(full) => setOpts({ full })} disabled={running} />
      <Cap value={opts.cap} onChange={(cap) => setOpts({ cap })} disabled={running} />
    </section>
  );
}

function Cap({ value, onChange, disabled }: { value: number; onChange: (n: number) => void; disabled: boolean }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  function commit() {
    const n = clampCap(Number(draft));
    setDraft(String(n));
    onChange(n);
  }

  const step = "grid size-10 place-items-center rounded-full hover:bg-line disabled:opacity-40";
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-y border-line py-4", disabled && "opacity-60")}>
      <label htmlFor="cap">
        <span className="block font-semibold">Daily limit</span>
        <span className="text-sm text-soft">Likes per day, counted across runs. Lower is safer for your account.</span>
      </label>
      <div className="flex items-center rounded-full border border-line bg-page p-0.5">
        <button type="button" aria-label="Lower the limit" className={step} disabled={disabled || value <= MIN_CAP} onClick={() => onChange(clampCap(value - 1))}>
          <IconMinus className="size-4" aria-hidden />
        </button>
        <input id="cap" inputMode="numeric" value={draft} disabled={disabled} onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 2))} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} className="w-10 bg-transparent text-center text-lg font-semibold tabular-nums outline-none" />
        <button type="button" aria-label="Raise the limit" className={step} disabled={disabled || value >= MAX_CAP} onClick={() => onChange(clampCap(value + 1))}>
          <IconPlus className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

type Keys = { anthropic: string; openai: string };
const NO_KEYS: Keys = { anthropic: "", openai: "" };
const TONES = { good: "bg-sent", bad: "bg-bad", busy: "bg-action animate-pulse motion-reduce:animate-none", idle: "bg-wait" };

function AiSettings({ info, setInfo, check, running }: { info: AiInfo | null; setInfo: (i: AiInfo) => void; check: AiCheck | null; running: boolean }) {
  const [provider, setProvider] = useState<Provider>("auto");
  const [model, setModel] = useState("");
  const [keys, setKeys] = useState<Keys>(NO_KEYS);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!info) return;
    setProvider(info.provider);
    const p = info.provider === "auto" ? info.resolved : info.provider;
    setModel(p ? (info.models?.[p] ?? "") : "");
  }, [info]);

  if (!info) return <p className="mt-12 text-soft">Loading AI settings</p>;

  const used: ModelProvider | null = provider === "auto" ? info.resolved : provider;
  const savedModel = used ? (info.models?.[used] ?? "") : "";
  const keyFor = provider === "anthropic" || provider === "openai" ? provider : null;
  const typedKey = keyFor ? keys[keyFor].trim() : "";
  const missingKey = keyFor !== null && !info.keys?.[keyFor] && !typedKey;
  const dirty = provider !== info.provider || (!!used && model.trim() !== savedModel) || !!typedKey;
  const state = aiState(info, check, checking);

  function pick(p: Provider) {
    if (!info) return;
    setProvider(p);
    setError(null);
    const m = p === "auto" ? info.resolved : p;
    setModel(m ? (info.models?.[m] ?? "") : "");
  }

  async function save(): Promise<boolean> {
    setError(null);
    try {
      const body: Parameters<typeof api.saveAi>[0] = { provider };
      if (used && model.trim()) body.models = { [used]: model.trim() };
      if (keyFor && typedKey) body.keys = { [keyFor]: typedKey };
      setInfo(await api.saveAi(body));
      setKeys(NO_KEYS);
      return true;
    } catch (e) {
      setError(`Not saved: ${(e as Error).message}`);
      return false;
    }
  }

  async function test(): Promise<boolean> {
    if (dirty && !(await save())) return false;
    setChecking(true);
    setError(null);
    try {
      const result = await api.checkAi();
      return result.ok;
    } catch (e) {
      setError(`The test didn't run: ${(e as Error).message}`);
      return false;
    } finally {
      setChecking(false);
      api.ai().then(setInfo, () => {});
    }
  }

  return (
    <section id="ai" className="mt-14">
      <h2 className="text-3xl font-bold">The AI</h2>
      <p className="mt-2 max-w-[56ch] text-soft">It counts the people in a photo and writes the comment. Each photo it checks is sent to the provider you pick as a screenshot.</p>

      <div role="status" className="mt-5 flex gap-3 rounded-2xl border border-line bg-panel px-5 py-4">
        <span aria-hidden className={cn("mt-1.5 size-3 shrink-0 rounded-full", TONES[dirty ? "idle" : state.tone])} />
        <div className="min-w-0">
          <p className="font-semibold">{dirty ? "Unsaved changes" : state.title}</p>
          <p className="break-words text-soft">{dirty ? "Save and test to check the new settings." : state.detail}</p>
          {!dirty && state.quote && <p className="mt-2 text-lg font-medium break-words">"{state.quote}"</p>}
        </div>
      </div>

      <fieldset disabled={running} className="mt-6 disabled:opacity-60">
        <legend className="mb-3 font-semibold">Provider</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {PROVIDERS.map((p) => {
            const missing = p.value === "claude-cli" && !info.cli;
            const on = provider === p.value;
            return (
              <label key={p.value} className={cn("relative block rounded-2xl border-2 bg-panel p-4 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action", on ? "border-action" : "border-line", missing || running ? "cursor-default" : "cursor-pointer")}>
                <GlowingEffect disabled={running || missing} proximity={48} spread={36} inactiveZone={0.2} borderWidth={2} movementDuration={0.8} />
                <input type="radio" name="provider" className="sr-only" checked={on} disabled={missing} onChange={() => pick(p.value)} />
                <span className="flex items-center justify-between gap-2 font-semibold">
                  {p.label}
                  <span aria-hidden className={cn("size-4 rounded-full border-2", on ? "border-[5px] border-action" : "border-soft")} />
                </span>
                <span className="mt-1 block text-sm text-soft">{missing ? "Not installed on this computer." : p.hint}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-6 grid gap-5 sm:grid-cols-2">
        {used && (
          <label className="block">
            <span className="mb-1.5 block font-semibold">Model{provider === "auto" && ` for ${providerName(used)}`}</span>
            <input value={model} onChange={(e) => setModel(e.target.value)} spellCheck={false} autoCapitalize="off" disabled={running} className="field" />
          </label>
        )}
        {keyFor && (
          <label className="block">
            <span className="mb-1.5 block font-semibold">{providerName(keyFor)} key</span>
            <input type="password" autoComplete="off" disabled={running} value={keys[keyFor]} onChange={(e) => setKeys({ ...keys, [keyFor]: e.target.value })} placeholder={info.keys?.[keyFor] ? `Saved, ends ${info.keys[keyFor]}` : "Paste your key"} className="field" />
          </label>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-4 font-medium break-words text-bad">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-wrap gap-3">
        <StatefulButton onRun={test} busy={checking || info.checking} disabled={missingKey || (running && dirty)} className="btn-main">
          {dirty ? "Save and test" : "Test the AI"}
        </StatefulButton>
        {dirty && (
          <button type="button" onClick={save} disabled={running} className="btn">
            Save only
          </button>
        )}
      </div>
      <p className="mt-4 max-w-[60ch] text-sm text-soft">Settings and keys are saved on this computer, in the project's .env file. The test sends a drawn picture, never someone's photo.</p>
    </section>
  );
}
