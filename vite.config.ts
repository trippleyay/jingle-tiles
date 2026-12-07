import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  // Hot reload (`npm run dev:web`) forwards the game socket to `netlify dev`.
  server: { proxy: { "/api": { target: "http://localhost:8888", ws: true } } },
});
