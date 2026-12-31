// tests/e2e/debug.spec.ts — E2E test to capture browser console errors.
import { test, expect } from "@playwright/test";

test("capture browser console errors", async ({ page }) => {
  const errors: string[] = [];
  const logs: string[] = [];
  const warnings: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
    else if (msg.type() === "warning") warnings.push(msg.text());
    else logs.push(msg.text());
  });

  page.on("pageerror", (err) => {
    errors.push(`PAGE ERROR: ${err.message}`);
  });

  await page.goto("http://localhost:5173", { waitUntil: "networkidle", timeout: 15000 });
  await page.waitForTimeout(3000); // Let render loop run

  console.log("\n=== CONSOLE LOGS ===");
  logs.forEach(l => console.log("LOG:", l));

  console.log("\n=== CONSOLE WARNINGS ===");
  warnings.forEach(w => console.log("WARN:", w));

  console.log("\n=== CONSOLE ERRORS ===");
  errors.forEach(e => console.log("ERROR:", e));

  // Screenshot for visual inspection
  await page.screenshot({ path: "debug-screenshot.png" });
  console.log("\n=== SCREENSHOT SAVED: debug-screenshot.png ===");
});
