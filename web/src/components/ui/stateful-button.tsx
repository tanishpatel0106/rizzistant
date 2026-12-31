// Adapted from Aceternity UI: Stateful Button. https://ui.aceternity.com/components/stateful-button
// The original always ends on a tick. Here the tick appears only when onRun resolves to true.
import { IconCheck, IconLoader2 } from "@tabler/icons-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function StatefulButton({
  children,
  onRun,
  busy,
  disabled,
  className,
}: {
  children: ReactNode;
  onRun: () => Promise<boolean>;
  busy?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<"rest" | "busy" | "done">("rest");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const working = busy || state === "busy";

  async function click() {
    if (working) return;
    clearTimeout(timer.current);
    setState("busy");
    let ok = false;
    try {
      ok = await onRun();
    } finally {
      setState(ok ? "done" : "rest");
      if (ok) timer.current = setTimeout(() => setState("rest"), 2000);
    }
  }

  return (
    <button type="button" onClick={click} disabled={disabled || working} aria-busy={working} className={cn("btn", className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        {(working || state === "done") && (
          <motion.span
            key={working ? "busy" : "done"}
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.4 }}
            transition={{ duration: 0.18 }}
          >
            {working ? <IconLoader2 className="size-5 animate-spin" aria-hidden /> : <IconCheck className="size-5" aria-hidden />}
          </motion.span>
        )}
      </AnimatePresence>
      {children}
    </button>
  );
}
