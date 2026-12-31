import { IconPlayerStopFilled } from "@tabler/icons-react";
import { useReducedMotion } from "motion/react";
import { useState } from "react";
import { api, type RunState } from "@/api";
import { BRAND } from "@/brand";
import { Phone, type Frame } from "@/components/Phone";
import { DottedGlowBackground } from "@/components/ui/dotted-glow-background";
import { TextGenerateEffect } from "@/components/ui/text-generate-effect";
import type { Mood, Progress } from "@/lib/run";

// The stage is one flat colour per mood, so a glance from across the room says whether you're needed.
const MOODS: Record<Mood, { bg: string; fg: string }> = {
  offline: { bg: "#3b4152", fg: "#ffffff" },
  idle: { bg: "#17213b", fg: "#f2f5ff" },
  working: { bg: "#2447e0", fg: "#ffffff" },
  ask: { bg: "#ff4d6d", fg: "#2b0710" },
  sent: { bg: "#0e7c5a", fg: "#ffffff" },
};

/** The app's mark: an opening quote cut out of a speech bubble. */
function Mark({ bg, cut }: { bg: string; cut: string }) {
  return (
    <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
      <path d="M9 2h14a7 7 0 0 1 7 7v9a7 7 0 0 1-7 7H14l-7 5v-5.4A7 7 0 0 1 2 18V9a7 7 0 0 1 7-7Z" fill={bg} />
      <path d="M9.5 17.5c0-4.6 1.500-7.200 4.700-8.700l.8 1.500c-1.500.8-2.300 1.900-2.400 3.200h2.200v4Zm7.700 0c0-4.600 1.500-7.200 4.700-8.700l.8 1.500c-1.500.8-2.300 1.900-2.400 3.200h2.200v4Z" fill={cut} />
    </svg>
  );
}

export function headline(mood: Mood, run: RunState | null, p: Progress | null) {
  if (mood === "offline") return "Not connected";
  if (!run) return "Connecting";
  if (mood === "idle") return "Ready when you are";
  if (p?.stopping) return "Stopping";
  if (mood === "ask") return run?.pending?.kind === "comment" ? "Check the line" : "Like this one?";
  if (mood === "sent") return "Like sent";
  if (p && p.step >= 4) return "Sending the like";
  if (p && p.step >= 2) return "Picking a photo";
  return "Reading the profile";
}

export function Stage({
  mood,
  run,
  progress,
  cap,
  frame,
  onAnswer,
  answering,
}: {
  mood: Mood;
  run: RunState | null;
  progress: Progress | null;
  cap: number;
  frame: Frame;
  onAnswer: () => void;
  answering: boolean;
}) {
  const [stopError, setStopError] = useState<string | null>(null);
  const still = useReducedMotion();
  const { bg, fg } = MOODS[mood];
  const today = run?.today ?? 0;
  const title = headline(mood, run, progress);
  const running = !!run?.running && mood !== "offline";

  function stop() {
    setStopError(null);
    api.stop().catch((e) => setStopError(`Stop didn't reach the server (${(e as Error).message}). Press Ctrl+C in its terminal.`));
  }

  const pips = [];
  for (let i = 0; i < Math.min(cap, 12); i++) {
    pips.push(<span key={i} className="size-2.5 rounded-full border-2 border-current" style={{ background: i < today ? "currentColor" : "transparent" }} />);
  }

  return (
    <section
      aria-label="Phone"
      style={{ background: bg, color: fg }}
      className="@container relative isolate flex flex-col overflow-hidden transition-colors duration-500 lg:sticky lg:top-0 lg:h-dvh"
    >
      {!still && (
        <DottedGlowBackground className="-z-10 [mask-image:radial-gradient(closest-side,transparent_35%,black)]" gap={26} radius={1.6} color={fg} glowColor={fg} opacity={0.28} speedMin={0.2} speedMax={0.8} />
      )}

      <div className="flex items-center justify-between gap-4 px-5 pt-5 sm:px-8 sm:pt-7">
        <p className="flex items-center gap-2.5 font-display text-xl font-bold">
          <Mark bg={mood === "idle" || mood === "offline" ? "#ff4d6d" : fg} cut={bg} />
          {BRAND.name}
        </p>
        {running && (
          <button
            type="button"
            onClick={stop}
            disabled={progress?.stopping}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-current px-5 font-semibold hover:bg-black/10 focus-visible:outline-current disabled:opacity-60"
          >
            <IconPlayerStopFilled className="size-4" aria-hidden />
            {progress?.stopping ? "Stopping" : "Stop"}
          </button>
        )}
      </div>

      <div className="px-5 pt-5 sm:px-8 lg:pt-7">
        <h1 aria-live="polite" className="text-[clamp(1.75rem,9cqw,4.75rem)] leading-[0.95] font-extrabold tracking-tight">
          <TextGenerateEffect words={title} />
        </h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 font-medium">
          {run && mood !== "offline" && (
            <span className="flex gap-1.5" aria-hidden>
              {pips}
            </span>
          )}
          {mood === "offline" || !run ? BRAND.tagline : `${today} of ${cap} likes sent today`}
          {answering && (
            <button type="button" onClick={onAnswer} className="ml-auto min-h-11 rounded-full bg-[#2b0710] px-5 font-semibold text-white">
              Answer
            </button>
          )}
        </div>
        {stopError && (
          <p role="alert" className="mt-3 max-w-[50ch] rounded-xl bg-black/25 px-4 py-2 text-white">
            {stopError}
          </p>
        )}
      </div>

      <div className="flex h-[36vh] min-h-64 justify-center px-5 py-4 sm:px-8 lg:h-auto lg:min-h-0 lg:flex-1">
        <Phone frame={frame} working={mood === "working"} offline={mood === "offline"} />
      </div>
    </section>
  );
}
