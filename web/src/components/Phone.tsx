import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { api } from "@/api";
import { MovingBorder } from "@/components/ui/moving-border";

export type Frame = { src: string | null; error: string | null };

/** The emulator's screen, refreshed about every 1.5 s. */
export function useFrame(): Frame {
  const [frame, setFrame] = useState<Frame>({ src: null, error: null });

  useEffect(() => {
    let alive = true;
    let last: string | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const url = await api.frame();
        if (!alive) return URL.revokeObjectURL(url);
        const old = last;
        last = url;
        setFrame({ src: url, error: null });
        if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
      } catch (e) {
        if (alive) setFrame({ src: null, error: (e as Error).message || "no reason given" });
      }
      if (alive) timer = setTimeout(tick, 1500);
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
      if (last) URL.revokeObjectURL(last);
    };
  }, []);

  return frame;
}

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the command is still on screen to select
    }
  }
  return (
    <span className="flex w-full items-center gap-1 rounded-xl bg-white/10 py-1 pr-1 pl-3 text-left">
      <code className="min-w-0 flex-1 font-mono text-sm break-words select-all">{command}</code>
      <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy command"} className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-white/15">
        {copied ? <IconCheck className="size-4" aria-hidden /> : <IconCopy className="size-4" aria-hidden />}
      </button>
    </span>
  );
}

export function Phone({ frame, working, offline }: { frame: Frame; working: boolean; offline: boolean }) {
  const still = useReducedMotion();
  return (
    <div className="relative aspect-[1080/2400] h-full overflow-hidden rounded-[2.4rem] bg-[#05070f] p-1.5 shadow-2xl shadow-black/30">
      {working && !still && (
        <MovingBorder duration={4200} rx="38" ry="38">
          <div className="size-44 bg-[radial-gradient(#ffffff_20%,transparent_65%)]" />
        </MovingBorder>
      )}
      <div className="relative h-full w-full overflow-hidden rounded-[2.05rem] bg-[#10152a] text-white">
        {frame.src ? (
          <img src={frame.src} alt="Live view of the phone" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full flex-col items-start justify-center gap-3 p-5">
            <p className="font-display text-xl leading-tight font-semibold">{offline ? "Waiting for the server" : frame.error ? "The phone is off" : "Connecting to the phone"}</p>
            {frame.error && !offline && (
              <>
                <p className="text-sm text-white/80">Start the emulator, then open Hinge on the Discover tab.</p>
                <CopyCommand command="./run-hinge.sh" />
                <details className="text-xs text-white/70">
                  <summary>Error details</summary>
                  <p className="mt-1 break-words">{frame.error}</p>
                </details>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
