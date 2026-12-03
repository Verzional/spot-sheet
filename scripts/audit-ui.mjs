import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const DEV_URL = "http://localhost:1420";
const OUTPUT_DIR = path.join(os.tmpdir(), "spot-sheet-ui-audit");

const VIEWPORTS = [
  { name: "default-380x840", width: 380, height: 840 },
  { name: "min-360x520", width: 360, height: 520 },
];

async function isServerReady(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isServerReady(url)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for Vite dev server at ${url}`);
}

function startDevServer() {
  const child = spawn("pnpm", ["dev", "--port", "1420", "--strictPort"], {
    stdio: "ignore",
    detached: false,
  });
  return child;
}

async function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  let serverProcess = null;
  if (!(await isServerReady(DEV_URL))) {
    serverProcess = startDevServer();
  }

  const cleanup = () => {
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill("SIGTERM");
    }
  };
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);

  let browser;
  try {
    await waitForServer(DEV_URL);
    browser = await chromium.launch({ headless: true });

    const failures = [];
    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        colorScheme: "dark",
      });
      const page = await context.newPage();

      const runtimeErrors = [];
      page.on("pageerror", (err) => runtimeErrors.push(`pageerror: ${err.message}`));
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          runtimeErrors.push(`console.error: ${msg.text()}`);
        }
      });

      await page.goto(DEV_URL, { waitUntil: "networkidle" });

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));

      const screenshotPath = path.join(OUTPUT_DIR, `${vp.name}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true });
      await context.close();

      if (overflow.scrollWidth > overflow.innerWidth) {
        failures.push(
          `${vp.name}: horizontal overflow (${overflow.scrollWidth}px > ${overflow.innerWidth}px)`,
        );
      }
      if (runtimeErrors.length > 0) {
        failures.push(`${vp.name}: ${runtimeErrors.join("; ")}`);
      }
      console.log(`Captured ${vp.name} -> ${screenshotPath}`);
    }

    if (failures.length > 0) {
      console.error("UI audit failed:\n" + failures.map((f) => `- ${f}`).join("\n"));
      process.exitCode = 1;
    } else {
      console.log("UI audit passed with zero runtime errors or horizontal overflow.");
    }
  } finally {
    if (browser) {
      await browser.close();
    }
    cleanup();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
