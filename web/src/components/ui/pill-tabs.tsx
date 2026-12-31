// Adapted from Aceternity UI: Tabs. https://ui.aceternity.com/components/tabs
// Keeps the sliding pill. The page decides which one is active, so it can move you between views.
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type PillItem<T> = { value: T; label: ReactNode };

function Pill({ id }: { id: string }) {
  return (
    <motion.span
      layoutId={id}
      transition={{ type: "spring", bounce: 0.2, duration: 0.45 }}
      className="absolute inset-0 rounded-full bg-ink"
    />
  );
}

export function PillNav<T extends string>({ items, value, onChange }: { items: PillItem<T>[]; value: T; onChange: (v: T) => void }) {
  return (
    <nav aria-label="Main" className="flex gap-1">
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-current={item.value === value ? "page" : undefined}
          onClick={() => onChange(item.value)}
          className={cn("relative rounded-full px-4 py-2 font-medium", item.value === value ? "text-page" : "text-ink hover:bg-line")}
        >
          {item.value === value && <Pill id="nav-pill" />}
          <span className="relative flex items-center gap-2">{item.label}</span>
        </button>
      ))}
    </nav>
  );
}

export function PillChoice<T extends string | boolean>({
  name,
  legend,
  hint,
  items,
  value,
  onChange,
  disabled,
}: {
  name: string;
  legend: string;
  hint?: ReactNode;
  items: PillItem<T>[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="grid gap-x-6 gap-y-2 border-t border-line py-4 disabled:opacity-60 sm:grid-cols-[1fr_auto] sm:items-center">
      <legend className="contents">
        <span className="min-w-0">
          <span className="block font-semibold">{legend}</span>
          {hint && <span className="mt-0.5 block max-w-[46ch] text-sm font-normal text-soft">{hint}</span>}
        </span>
      </legend>
      <div className="flex w-fit rounded-full border border-line bg-page p-1">
        {items.map((item) => (
          <label key={String(item.value)} className={cn("relative cursor-pointer rounded-full px-3.5 py-1.5 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-action", item.value === value ? "text-page" : "text-ink", disabled && "cursor-default")}>
            <input type="radio" name={name} className="sr-only" checked={item.value === value} onChange={() => onChange(item.value)} />
            {item.value === value && <Pill id={`choice-${name}`} />}
            <span className="relative whitespace-nowrap">{item.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
