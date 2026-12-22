import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    strictPort: true,
    proxy: { "/dogking": "http://127.0.0.1:8100" },
  },
  build: { outDir: "build", license: { fileName: "third-party-licenses.md" } },
  test: { include: ["src/**/*.test.ts"] },
})
