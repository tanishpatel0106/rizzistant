// Adapted from Aceternity UI: Multi Step Loader. https://ui.aceternity.com/components/multi-step-loader
// The original plays a timed loop over the whole screen. This one sits in the page and shows the real step.
import { IconCircleCheckFilled, IconCircleDashed, IconLoader2 } from "@tabler/icons-react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export function StepLoader({ steps, value, done }: { steps: string[]; value: number; done?: boolean }) {
  return (
    <ol className="space-y-3">
      {steps.map((text, index) => {
        const finished = index < value || (done && index === value);
        const current = index === value && !done;
        return (
          <motion.li
            key={text}
            aria-current={current ? "step" : undefined}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: finished || current ? 1 : 0.55, y: 0 }}
            transition={{ duration: 0.35, delay: index * 0.04 }}
            className={cn("flex items-center gap-3", current ? "text-xl font-semibold" : "text-base")}
          >
            {finished && <IconCircleCheckFilled className="size-6 shrink-0 text-sent" aria-label="Done" />}
            {current && <IconLoader2 className="size-6 shrink-0 animate-spin text-action motion-reduce:animate-none" aria-hidden />}
            {!finished && !current && <IconCircleDashed className="size-6 shrink-0" aria-hidden />}
            {text}
          </motion.li>
        );
      })}
    </ol>
  );
}
