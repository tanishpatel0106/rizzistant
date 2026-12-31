// Adapted from Aceternity UI: Placeholders And Vanish Input.
// https://ui.aceternity.com/components/placeholders-and-vanish-input
// The original clears the box whatever happens. This one asks onAdd first and keeps your text if it says no.
import { IconPlus } from "@tabler/icons-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type FormEvent } from "react";

type Dot = { x: number; y: number; r: number };

export function VanishInput({
  label,
  placeholders,
  onAdd,
  disabled,
}: {
  label: string;
  placeholders: string[];
  onAdd: (value: string) => boolean;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("");
  const [turn, setTurn] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const still = useReducedMotion();

  useEffect(() => {
    if (still || placeholders.length < 2) return;
    const id = setInterval(() => setTurn((t) => (t + 1) % placeholders.length), 3500);
    return () => clearInterval(id);
  }, [placeholders.length, still]);

  function vanish(text: string) {
    const c = canvas.current;
    const box = input.current;
    const ctx = c?.getContext("2d", { willReadFrequently: true });
    if (!c || !box || !ctx || still) return;
    c.width = box.clientWidth;
    c.height = box.clientHeight;
    const style = getComputedStyle(box);
    ctx.font = `${style.fontSize} ${style.fontFamily}`;
    ctx.fillStyle = style.color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, parseFloat(style.paddingLeft) || 0, c.height / 2);
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    let dots: Dot[] = [];
    let edge = 0;
    for (let y = 0; y < c.height; y += 2) {
      for (let x = 0; x < c.width; x += 2) {
        if (pixels[(y * c.width + x) * 4 + 3] > 100) {
          dots.push({ x, y, r: 1.6 });
          edge = Math.max(edge, x);
        }
      }
    }
    const frame = () => {
      ctx.clearRect(0, 0, c.width, c.height);
      const left: Dot[] = [];
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        if (d.x >= edge) {
          d.x += Math.random() * 2 - 1;
          d.y += Math.random() * 2 - 1;
          d.r -= 0.12 * Math.random();
        }
        if (d.r > 0.2) {
          ctx.fillRect(d.x, d.y, d.r, d.r);
          left.push(d);
        }
      }
      dots = left;
      edge -= 14;
      if (dots.length > 0) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, c.width, c.height);
    };
    requestAnimationFrame(frame);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const text = value.trim();
    if (!text || !onAdd(text)) return;
    vanish(text);
    setValue("");
  }

  return (
    <form onSubmit={submit} className="relative h-13 rounded-full border border-line bg-panel focus-within:border-action">
      <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0" />
      <input
        ref={input}
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => setValue(e.target.value)}
        className="relative h-full w-full rounded-full bg-transparent pr-16 pl-6 text-base outline-none"
      />
      <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden pr-16 pl-6 text-soft">
        <AnimatePresence mode="wait">
          {!value && (
            <motion.span key={turn} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -12, opacity: 0 }} transition={{ duration: 0.25 }} className="truncate">
              {placeholders[turn] ?? ""}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      <button type="submit" aria-label="Add line" disabled={disabled || !value.trim()} className="absolute top-1/2 right-1.5 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-action text-on-action disabled:bg-line disabled:text-soft">
        <IconPlus className="size-5" aria-hidden />
      </button>
    </form>
  );
}
