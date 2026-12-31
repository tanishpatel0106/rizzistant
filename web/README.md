# web

The page `tools/ui.py` serves: React and TypeScript, built with Vite, styled with Tailwind CSS.

```bash
npm install
npm run build   # writes dist/, which ui.py serves at /
npm run dev     # live reload on :5173, API calls go to ui.py on :8766 (HINGE_UI_PORT)
```

| Path | What it holds |
| --- | --- |
| `src/brand.ts` | The app's name and tagline |
| `src/styles.css` | Colours and fonts for the right side, light and dark |
| `src/components/Stage.tsx` | The phone side, with one colour per state |
| `src/components/*View.tsx` | The three views: Now, Settings, My lines |
| `src/components/ui/` | Components from [Aceternity UI](https://ui.aceternity.com), some adapted; each file links its original |
| `src/lib/run.ts` | Run state worked out from the log, and `useAnswer` |
| `src/api.ts` | Every call to `ui.py` |

`ui.py` queues answers, so a second press would answer the next question. Always answer through
`useAnswer`, which sends one answer per question. To quit at any point use `/stop`: at the comment
step, the answer "q" would be sent as the comment.
