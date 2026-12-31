// Adapted from Aceternity UI: Text Generate Effect. https://ui.aceternity.com/components/text-generate-effect
// Faster, takes its colour and size from the parent, and replays when the words change.
import { motion } from "motion/react";

export function TextGenerateEffect({ words, className }: { words: string; className?: string }) {
  const list = words.split(" ");
  return (
    <span key={words} className={className}>
      <span className="sr-only">{words}</span>
      <span aria-hidden>
        {list.map((word, i) => (
          <motion.span
            key={word + i}
            initial={{ opacity: 0, filter: "blur(8px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            transition={{ duration: 0.35, delay: i * 0.05 }}
          >
            {word}{" "}
          </motion.span>
        ))}
      </span>
    </span>
  );
}
