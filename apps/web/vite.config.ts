// Vite runs the website in development and bundles it for production.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API = "http://localhost:3000";

export default defineConfig({
  plugins: [react()],
  server: {
    // Forwards API calls to the API server (npm run dev:api), so the page and
    // the API share one address in development. The first matching rule wins.
    proxy: {
      // Sign-in keeps its /api/auth path, which Google redirects back to.
      "/api/auth": { target: API },
      "/api": { target: API, rewrite: (path) => path.replace(/^\/api/, "") },
    },
  },
});
