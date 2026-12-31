import { MotionConfig } from "motion/react";
import { useEffect, useState } from "react";
import { api, type AiInfo, type RunOptions, type RunState } from "./api";
import { BRAND } from "./brand";
import { LinesView, type LinesState } from "./components/LinesView";
import { NowView } from "./components/NowView";
import { useFrame } from "./components/Phone";
import { SettingsView } from "./components/SettingsView";
import { Stage, headline } from "./components/Stage";
import { PillNav } from "./components/ui/pill-tabs";
import { aiState } from "./lib/ai";
import { loadOptions, moodOf, progress, saveOptions, useAnswer } from "./lib/run";

type View = "now" | "settings" | "lines";

export default function App() {
  const [run, setRun] = useState<RunState | null>(null);
  const [offline, setOffline] = useState(false);
  const [ai, setAi] = useState<AiInfo | null>(null);
  const [opts, setAllOpts] = useState<RunOptions>(loadOptions);
  const [view, setView] = useState<View>("now");
  const [lines, setLines] = useState<LinesState>(null);
  const frame = useFrame();
  const answer = useAnswer(run);

  // One request at a time, so a slow reply can never overwrite a newer one.
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const s = await api.state();
        if (alive) {
          setRun(s);
          setOffline(false);
        }
      } catch {
        if (alive) setOffline(true);
      }
      if (alive) timer = setTimeout(tick, 800);
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, []);

  // AI settings load once, and again after the server comes back.
  useEffect(() => {
    if (!offline) api.ai().then(setAi, () => {});
  }, [offline]);

  function setOpts(o: Partial<RunOptions>) {
    const next = { ...opts, ...o };
    setAllOpts(next);
    saveOptions(next);
  }

  const mood = moodOf(run, offline);
  const p = run ? progress(run) : null;
  const running = !!run?.running;
  const waiting = mood === "ask";

  useEffect(() => {
    document.title = waiting ? `Your turn - ${BRAND.name}` : `${headline(mood, run, p)} - ${BRAND.name}`;
  }, [waiting, mood, p?.step, p?.stopping]);

  return (
    <MotionConfig reducedMotion="user">
      <div className="lg:grid lg:min-h-dvh lg:grid-cols-[minmax(24rem,5fr)_6fr]">
        <Stage mood={mood} run={run} progress={p} cap={running ? (run?.cap ?? opts.cap) : opts.cap} frame={frame} answering={waiting && view !== "now"} onAnswer={() => setView("now")} />
        <main className="mx-auto w-full max-w-3xl px-5 py-5 sm:px-8 sm:py-7 lg:px-12">
          <div className="mb-6 lg:mb-14">
            <PillNav<View>
              value={view}
              onChange={setView}
              items={[
                {
                  value: "now",
                  label: (
                    <>
                      Now
                      {waiting && view !== "now" && <span className="size-2.5 rounded-full bg-ask" role="img" aria-label="needs your answer" />}
                    </>
                  ),
                },
                { value: "settings", label: "Settings" },
                { value: "lines", label: "My lines" },
              ]}
            />
          </div>
          {view === "now" && <NowView mood={mood} run={run} progress={p} opts={opts} frame={frame} ai={aiState(ai, run?.ai ?? null, false)} answer={answer} goSettings={() => setView("settings")} />}
          {view === "settings" && <SettingsView opts={opts} setOpts={setOpts} running={running} info={ai} setInfo={setAi} check={run?.ai ?? null} />}
          {view === "lines" && <LinesView state={lines} setState={setLines} />}
        </main>
      </div>
    </MotionConfig>
  );
}
