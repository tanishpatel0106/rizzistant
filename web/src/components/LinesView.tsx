import { IconTrash } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api } from "@/api";
import { VanishInput } from "@/components/ui/vanish-input";
import { plain, untypeable } from "@/lib/run";

export type LinesState = { saved: string[]; lines: string[] } | null;

const IDEAS = ["okay i need the story behind this photo", "where was this taken?", "Add a line that sounds like you"];

function split(text: string) {
  const out: string[] = [];
  const rows = text.split("\n");
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].trim()) out.push(rows[i].trim());
  }
  return out;
}

/** The list lives in App, so switching tabs doesn't lose edits. */
export function LinesView({ state, setState }: { state: LinesState; setState: (s: LinesState) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");

  function load() {
    setError(null);
    api.prompts().then(
      (p) => {
        const lines = split(p?.text ?? "");
        setState({ saved: lines, lines });
      },
      (e) => setError(`Your lines didn't load (${(e as Error).message}).`),
    );
  }

  useEffect(() => {
    if (!state) load();
  }, []);

  if (!state) {
    return (
      <div>
        <h2 className="text-3xl font-bold">My lines</h2>
        <p className="mt-3 text-soft">{error ?? "Loading your lines"}</p>
        {error && (
          <button type="button" className="btn mt-4" onClick={load}>
            Try again
          </button>
        )}
      </div>
    );
  }

  const { saved, lines } = state;
  const dirty = lines.join("\n") !== saved.join("\n");
  const kept = split(lines.join("\n"));

  function change(next: string[]) {
    setNote("");
    setError(null);
    setState({ saved, lines: next });
  }

  function add(raw: string) {
    const text = plain(raw).trim();
    const bad = untypeable(text);
    if (bad) {
      setError(`The phone can't type "${bad}". Use plain letters, numbers and punctuation.`);
      return false;
    }
    if (lines.includes(text)) {
      setError("That line is already in the list.");
      return false;
    }
    change([text, ...lines]);
    return true;
  }

  async function save() {
    for (let i = 0; i < kept.length; i++) {
      const bad = untypeable(kept[i]);
      if (bad) {
        setError(`The phone can't type "${bad}" in "${kept[i]}".`);
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      await api.savePrompts(kept.join("\n"));
      setState({ saved: kept, lines: kept });
      setNote("Saved");
    } catch (e) {
      setError(`Not saved: ${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <h2 className="text-3xl font-bold">My lines</h2>
      <p className="mt-2 mb-6 max-w-[56ch] text-soft">Used when the comment is set to My lines, or when the AI fails and you've told it to use them. One is picked at random.</p>
      <VanishInput label="New line" placeholders={IDEAS} onAdd={add} disabled={saving} />
      {error && (
        <p role="alert" className="mt-3 px-2 font-medium break-words text-bad">
          {error}
        </p>
      )}

      <div className="sticky top-0 z-10 mt-6 flex min-h-16 flex-wrap items-center gap-3 border-b border-line bg-page py-2">
        <p role="status" className="mr-auto font-semibold">
          {kept.length} {kept.length === 1 ? "line" : "lines"}
          {(dirty || note) && <span className="font-medium text-soft">, {dirty ? "not saved yet" : note.toLowerCase()}</span>}
        </p>
        {dirty && (
          <>
            <button type="button" className="btn" disabled={saving} onClick={() => change(saved)}>
              Discard
            </button>
            <button type="button" className="btn btn-main" disabled={saving || kept.length === 0} onClick={save}>
              {saving ? "Saving" : "Save lines"}
            </button>
          </>
        )}
      </div>
      {kept.length === 0 && <p className="py-6 text-soft">Your list is empty. Add at least one line to save it.</p>}
      <ul>
        {lines.map((line, i) => (
          <li key={i} className="flex items-center gap-2 border-b border-line">
            <input
              aria-label={`Line ${i + 1}`}
              value={line}
              onChange={(e) => {
                const next = lines.slice();
                next[i] = plain(e.target.value);
                change(next);
              }}
              className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-3 outline-none focus:bg-panel focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action"
            />
            <button
              type="button"
              aria-label={`Remove: ${line}`}
              onClick={() => {
                const next = lines.slice();
                next.splice(i, 1);
                change(next);
              }}
              className="grid size-10 shrink-0 place-items-center rounded-full text-soft hover:bg-line hover:text-bad"
            >
              <IconTrash className="size-5" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
