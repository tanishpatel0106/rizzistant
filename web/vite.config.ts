import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `npm run dev` serves the page on :5173 and forwards API calls to tools/ui.py.
const api = `http://127.0.0.1:${process.env.HINGE_UI_PORT ?? 8766}`;
const routes = ["/state", "/frame.png", "/start", "/answer", "/stop", "/prompts", "/ai"];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { proxy: Object.fromEntries(routes.map((r) => [r, api])) },
});
