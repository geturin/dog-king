import { defineConfig } from "@playwright/test"
import { existsSync } from "node:fs"

const executablePath =
  process.env.CHROMIUM_PATH || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
const python = process.env.PYTHON || (existsSync(".venv/bin/python") ? ".venv/bin/python" : "python")

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:3175",
    locale: "zh-CN",
    actionTimeout: 7000,
    launchOptions: { executablePath },
    viewport: { width: 1366, height: 850 },
    screenshot: "only-on-failure",
  },
  webServer: [
    { command: python + " tests/preview.py --port 3175", url: "http://127.0.0.1:3175/dogking/session" },
    {
      command: python + " tests/preview.py --port 3176 --empty --locked",
      url: "http://127.0.0.1:3176/dogking/session",
    },
  ],
})
