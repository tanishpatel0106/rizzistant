import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { parseLine } from "@/lib/run";

function dot(text: string) {
  if (/^sent \(/.test(text)) return "bg-sent";
  if (/^error|failed|^stopped: /.test(text)) return "bg-bad";
  if (/^answer:|^liking /.test(text)) return "bg-ask";
  return "bg-line";
}

export function Activity({ lines }: { lines: string[] }) {
  const box = useRef<HTMLOListElement>(null);
  const [copied, setCopied] = useState(false);
  const last = lines[lines.length - 1] ?? "";

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [last]);

  if (lines.length === 0) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section aria-label="Activity" className="mt-10 border-t border-line pt-6">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 className="text-xl font-bold">Activity</h2>
        <button type="button" onClick={copy} className="min-h-9 rounded-full px-3 text-sm font-semibold text-action hover:bg-line">
          {copied ? "Copied" : "Copy log"}
        </button>
      </div>
      <ol ref={box} tabIndex={0} aria-label="Run log" className="max-h-64 overflow-y-auto pr-2 text-sm">
        {lines.map((line, i) => {
          const { time, text } = parseLine(line);
          return (
            <li key={i + line} className="grid grid-cols-[auto_4.5rem_1fr] items-baseline gap-x-2 py-1">
              <span aria-hidden className={cn("size-2 rounded-full", dot(text))} />
              <time className="text-soft tabular-nums">{time}</time>
              <span className="min-w-0 break-words">{text}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
