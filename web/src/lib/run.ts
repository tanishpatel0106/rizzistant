import { useRef, useState } from "react";
import { api, type RunOptions, type RunState } from "../api";

export const MIN_CAP = 1;
export const MAX_CAP = 50;

const DEFAULTS: RunOptions = { cap: 5, auto: false, full: false, source: "model", fallback: false, solo: true };

/** Saved run settings. Anything missing or damaged falls back to its default. */
export function loadOptions(): RunOptions {
  const o = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem("hinge.run") ?? "{}") ?? {};
    if (typeof saved.auto === "boolean") o.auto = saved.auto;
    if (typeof saved.full === "boolean") o.full = saved.full;
    if (typeof saved.fallback === "boolean") o.fallback = saved.fallback;
    if (typeof saved.solo === "boolean") o.solo = saved.solo;
    if (saved.source === "model" || saved.source === "list" || saved.source === "none") o.source = saved.source;
    if (Number.isFinite(saved.cap)) o.cap = clampCap(saved.cap);
  } catch {
    // keep the defaults
  }
  return o;
}

export function saveOptions(o: RunOptions) {
  try {
    localStorage.setItem("hinge.run", JSON.stringify(o));
  } catch {
    // private browsing: the settings last until the page closes
  }
}

export function clampCap(n: number) {
  return Math.max(MIN_CAP, Math.min(MAX_CAP, Math.round(n) || MIN_CAP));
}

export type Mood = "offline" | "idle" | "working" | "ask" | "sent";

export type LogLine = { time: string; text: string };

export function parseLine(line: string): LogLine {
  const m = /^(\d\d:\d\d:\d\d)\s+([\s\S]*)$/.exec(line);
  if (!m) return { time: "", text: line };
  return { time: m[1], text: m[2] };
}

export type Progress = {
  step: number;
  sent: boolean;
  stopping: boolean;
  /** Photos the AI has counted people in on this profile. */
  photos: { name: string; people: number }[];
};

export function stepNames(auto: boolean) {
  if (auto) return ["Read the profile", "Pause, like a reader", "Pick a photo", "Write the comment", "Send the like"];
  return ["Read the profile", "Get your answer", "Pick a photo", "Agree the comment", "Send the like"];
}

/** Where the current profile has got to, worked out from the log since the last scan began. */
export function progress(run: RunState): Progress {
  const p: Progress = { step: 0, sent: false, stopping: false, photos: [] };
  let answers = 0;
  const log = run.log ?? [];
  for (let i = 0; i < log.length; i++) {
    const { text } = parseLine(log[i]);
    if (text.startsWith("scanning profile")) {
      p.step = 0;
      p.sent = false;
      p.photos = [];
      answers = 0;
    } else if (text === "run ended") {
      p.stopping = false;
    } else if (text.startsWith("Stop pressed")) {
      p.stopping = true;
    } else if (text.endsWith("auto: yes")) {
      p.step = 1;
    } else if (text.startsWith("answer:")) {
      answers += 1;
      p.step = answers === 1 ? 2 : 4;
    } else if (/^liking the /.test(text)) {
      p.step = 4;
    } else if (/^sent \(/.test(text)) {
      p.step = 4;
      p.sent = true;
    } else {
      const m = /^(.+) photo: (\d+) (?:person|people)/.exec(text);
      if (m) {
        p.step = 2;
        p.photos.push({ name: m[1], people: Number(m[2]) });
      }
    }
  }
  if (run.pending?.kind === "decide") p.step = 1;
  if (run.pending?.kind === "comment") p.step = 3;
  return p;
}

export function moodOf(run: RunState | null, offline: boolean): Mood {
  if (offline) return "offline";
  if (!run) return "idle";
  if (run.pending) return "ask";
  if (!run.running) return "idle";
  return progress(run).sent ? "sent" : "working";
}

/** Why the last run ended, in the log's own words, or null if nothing has run yet. */
export function lastOutcome(run: RunState): string | null {
  const log = run.log ?? [];
  if (run.running || log.length === 0) return null;
  for (let i = log.length - 1; i >= 0; i--) {
    const { text } = parseLine(log[i]);
    if (text !== "run ended") return text;
  }
  return null;
}

/**
 * Sends the answer to the question on screen, once.
 *
 * The server queues answers, so a second press would answer the *next* question: a double click on
 * Like would become the comment "y". Each question gets one answer, and the buttons stay locked
 * until the server moves on.
 */
export function useAnswer(run: RunState | null) {
  const stamp = run?.pending ? JSON.stringify([run.pending, run.log[run.log.length - 1] ?? ""]) : "";
  const sent = useRef("");
  const [locked, setLocked] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function send(answer: string) {
    if (!stamp || sent.current === stamp) return;
    sent.current = stamp;
    setLocked(stamp);
    setError(null);
    try {
      await api.answer(answer);
    } catch (e) {
      sent.current = "";
      setLocked("");
      setError(`Your answer didn't reach the server (${(e as Error).message}). Try again.`);
    }
  }

  return { send, busy: stamp !== "" && locked === stamp, error };
}

/** What the emulator can type: printable ASCII. Curly quotes and long dashes are swapped for plain ones. */
export function plain(text: string) {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\r\n\t\u00a0]+/g, " ");
}

/** The first character the emulator can't type, or null. */
export function untypeable(text: string): string | null {
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    if (!/^[\x20-\x7e]$/.test(chars[i])) return chars[i];
  }
  return null;
}
