import { IconAlertTriangleFilled, IconCircleCheckFilled, IconCircleDashed } from "@tabler/icons-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type RunOptions, type RunState } from "@/api";
import { Activity } from "@/components/Activity";
import { CopyCommand, type Frame } from "@/components/Phone";
import { StepLoader } from "@/components/ui/step-loader";
import type { AiState } from "@/lib/ai";
import { lastOutcome, plain, stepNames, untypeable, type Mood, type Progress } from "@/lib/run";
import { cn } from "@/lib/utils";

type Answer = { send: (a: string) => void; busy: boolean; error: string | null };

export function NowView({
  mood,
  run,
  progress,
  opts,
  frame,
  ai,
  answer,
  goSettings,
}: {
  mood: Mood;
  run: RunState | null;
  progress: Progress | null;
  opts: RunOptions;
  frame: Frame;
  ai: AiState;
  answer: Answer;
  goSettings: () => void;
}) {
  const pending = run?.pending ?? null;
  let body: ReactNode = null;
  if (mood === "offline") body = <Offline />;
  else if (!run) body = null; // first reply is still on its way
  else if (pending?.kind === "comment") body = <Comment key={pending.suggestion} suggestion={pending.suggestion ?? ""} origin={pending.origin ?? ""} answer={answer} />;
  else if (pending?.kind === "decide") body = <Decide question={pending.question ?? ""} opts={opts} answer={answer} />;
  else if (run.running && progress) body = <Working progress={progress} auto={opts.auto} />;
  else body = <Ready run={run} opts={opts} frame={frame} ai={ai} goSettings={goSettings} />;

  return (
    <>
      {body}
      {answer.error && (
        <p role="alert" className="mt-4 font-medium text-bad">
          {answer.error}
        </p>
      )}
      {mood !== "offline" && <Activity lines={run?.log ?? []} />}
    </>
  );
}

function Offline() {
  return (
    <div>
      <h2 className="text-3xl font-bold">Start the server to connect</h2>
      <p className="mt-3 max-w-[52ch] text-soft">This page talks to a small program on your computer, and it isn't answering. Run this in the project folder. The page reconnects by itself.</p>
      <div className="mt-5 max-w-md rounded-2xl bg-[#17213b] p-2 text-white">
        <CopyCommand command={`uv run python tools/ui.py --no-browser --port ${location.port || "8765"}`} />
      </div>
    </div>
  );
}

function summary(o: RunOptions) {
  const likes = o.cap === 1 ? "1 like" : `${o.cap} likes`;
  const who = o.auto ? "like every profile without asking" : "ask you before each like";
  const words = { model: "write the comment with AI", list: "use one of your lines", none: "send no comment" }[o.source];
  const photo = o.solo ? "only like photos with just them in it" : "like any photo";
  return `Scroll each profile, ${who}, ${words}, and ${photo}. Stop at ${likes} today.`;
}

function Check({ ok, title, children }: { ok: boolean | null; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3 py-3">
      {ok === true && <IconCircleCheckFilled className="mt-0.5 size-6 shrink-0 text-sent" aria-label="Ready" />}
      {ok === false && <IconAlertTriangleFilled className="mt-0.5 size-6 shrink-0 text-bad" aria-label="Needs attention" />}
      {ok === null && <IconCircleDashed className="mt-0.5 size-6 shrink-0 text-wait" aria-label="Not checked" />}
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {children && <div className="break-words text-soft">{children}</div>}
      </div>
    </li>
  );
}

function Ready({ run, opts, frame, ai, goSettings }: { run: RunState; opts: RunOptions; frame: Frame; ai: AiState; goSettings: () => void }) {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = run.today ?? 0;
  const capped = today >= opts.cap;
  const phoneOn = !!frame.src;
  const needsAi = opts.source === "model" || opts.solo;
  const outcome = lastOutcome(run);

  async function start() {
    setStarting(true);
    setError(null);
    try {
      await api.start(opts);
      setTimeout(() => setStarting(false), 2500); // the next poll replaces this screen
    } catch (e) {
      setStarting(false);
      setError(`The run didn't start (${(e as Error).message}).`);
    }
  }

  return (
    <div>
      {outcome && (
        <p className="mb-6 rounded-2xl border border-line bg-panel px-5 py-4">
          <span className="font-semibold">Last run: </span>
          <span className="break-words">{outcome}</span>
        </p>
      )}
      <h2 className="text-3xl font-bold">This run will</h2>
      <p className="mt-3 max-w-[40ch] text-xl leading-relaxed">{summary(opts)}</p>
      <button type="button" onClick={goSettings} className="mt-2 min-h-9 font-semibold text-action underline-offset-4 hover:underline">
        Change settings
      </button>

      <ul className="mt-6 divide-y divide-line border-y border-line">
        <Check ok={phoneOn} title={phoneOn ? "Phone is on" : "Phone is off"}>
          {phoneOn ? "Check that Hinge is open on the Discover tab." : "Start the emulator with ./run-hinge.sh."}
        </Check>
        {needsAi && (
          <Check ok={ai.tone === "good" ? true : ai.tone === "bad" ? false : null} title={ai.title}>
            {ai.detail}{" "}
            {ai.tone !== "good" && (
              <button type="button" onClick={goSettings} className="font-semibold text-action underline-offset-4 hover:underline">
                Open AI settings
              </button>
            )}
          </Check>
        )}
        {capped && (
          <Check ok={false} title={`Today's limit of ${opts.cap} is reached`}>
            Raise the daily limit in settings, or come back tomorrow.
          </Check>
        )}
      </ul>

      {opts.auto && <p className="mt-5 max-w-[52ch] font-medium text-wait">Auto is on: every profile it scans gets a like, without asking you.</p>}
      <button type="button" onClick={start} disabled={starting || capped || !phoneOn} className="btn btn-main mt-6 min-h-14 w-full px-10 text-lg sm:w-auto">
        {starting ? "Starting" : opts.auto ? "Start auto run" : "Start"}
      </button>
      {error && (
        <p role="alert" className="mt-4 font-medium text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

function PhotoChecks({ progress }: { progress: Progress }) {
  if (progress.photos.length === 0) return null;
  return (
    <ul aria-label="Photos checked" className="mt-8 flex flex-wrap gap-2">
      {progress.photos.map((p, i) => (
        <li key={i} className={cn("rounded-full border px-4 py-1.5 text-sm font-medium", p.people === 1 ? "border-sent text-sent" : "border-line text-soft")}>
          {p.name.charAt(0).toUpperCase() + p.name.slice(1)} photo: {p.people === 1 ? "just them" : p.people === 0 ? "nobody in it, passed" : `${p.people} people, passed`}
        </li>
      ))}
    </ul>
  );
}

function Working({ progress, auto }: { progress: Progress; auto: boolean }) {
  return (
    <div>
      <h2 className="mb-6 text-3xl font-bold">{progress.stopping ? "Finishing the current step" : progress.sent ? "Moving to the next profile" : "On this profile"}</h2>
      <StepLoader steps={stepNames(auto)} value={progress.step} done={progress.sent} />
      <PhotoChecks progress={progress} />
      <p className="mt-8 max-w-[48ch] text-soft">
        {progress.stopping ? "Nothing more will be sent." : auto ? "Reading a profile takes up to a minute." : "Reading a profile takes up to a minute. You can look away: the phone side turns pink when it needs you."}
      </p>
    </div>
  );
}

function Key({ children }: { children: string }) {
  return (
    <kbd aria-hidden className="grid size-6 place-items-center rounded-md border border-current font-sans text-xs uppercase opacity-80">
      {children}
    </kbd>
  );
}

function Decide({ question, opts, answer }: { question: string; opts: RunOptions; answer: Answer }) {
  const send = useRef(answer.send);
  send.current = answer.send;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      const k = e.key.toLowerCase();
      if (k === "y" || k === "n") send.current(k);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const m = /(\d+) photo/.exec(question);
  const count = m ? Number(m[1]) : null;
  const next = opts.source === "none" && !opts.solo ? "Like sends it straight away, with no comment." : opts.source === "none" ? "Like sends it, with no comment, once a photo of just them is found." : "Next you'll see the comment, and nothing is sent until you say so.";

  return (
    <div>
      <h2 className="text-3xl font-bold">Like or skip?</h2>
      <p className="mt-3 max-w-[48ch] text-lg text-soft">
        {count !== null && `It found ${count} ${count === 1 ? "photo" : "photos"} it can like. `}
        {next}
      </p>
      <div className="mt-7 grid max-w-lg grid-cols-2 gap-3">
        <button type="button" disabled={answer.busy} onClick={() => answer.send("y")} className="btn btn-ask min-h-20 text-2xl">
          Like <Key>y</Key>
        </button>
        <button type="button" disabled={answer.busy} onClick={() => answer.send("n")} className="btn min-h-20 text-2xl">
          Skip <Key>n</Key>
        </button>
      </div>
    </div>
  );
}

function Comment({ suggestion, origin, answer }: { suggestion: string; origin: string; answer: Answer }) {
  const [text, setText] = useState(suggestion);
  const clean = text.trim();
  const bad = untypeable(clean);
  const edited = clean !== suggestion.trim();
  // A lone "-" means "no comment" to the server, so it can't be sent as a comment.
  const blocked = !clean || clean === "-" || bad !== null;

  function submit() {
    if (blocked) return;
    answer.send(edited ? clean : "");
  }

  const fromAi = origin === "AI";
  const source = edited ? "Edited by you" : fromAi ? "Written by AI" : origin.includes("AI failed") ? "From your list, because the AI failed" : "From your list";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label htmlFor="comment" className="font-display text-3xl leading-tight font-bold">
        Your comment
      </label>
      <textarea
        id="comment"
        autoFocus
        rows={3}
        value={text}
        disabled={answer.busy}
        aria-describedby="comment-note"
        onChange={(e) => setText(plain(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        className="mt-4 w-full resize-none rounded-2xl border-2 border-ask bg-panel p-5 text-2xl leading-snug font-medium outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ask"
      />
      <p id="comment-note" className="mt-2 flex flex-wrap justify-between gap-x-4 text-sm">
        <span className={cn("font-medium", bad || clean === "-" ? "text-bad" : "text-soft")}>
          {bad ? `The phone can't type "${bad}". Use plain letters, numbers and punctuation.` : clean === "-" ? "Write a comment, or send without one." : source}
        </span>
        <span className="text-soft tabular-nums">{clean.length} characters</span>
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="submit" disabled={answer.busy || blocked} className="btn btn-ask min-h-14 px-8 text-lg">
          {answer.busy ? "Sending" : "Send like"}
        </button>
        <button type="button" disabled={answer.busy} onClick={() => answer.send("-")} className="btn min-h-14 px-6">
          Send without a comment
        </button>
        {edited && (
          <button type="button" disabled={answer.busy} onClick={() => setText(suggestion)} className="min-h-11 rounded-full px-4 font-semibold text-action hover:bg-line">
            Undo edits
          </button>
        )}
      </div>
      <p className="mt-5 text-sm text-soft">Changed your mind? Press Stop beside the phone. Nothing is sent.</p>
    </form>
  );
}
