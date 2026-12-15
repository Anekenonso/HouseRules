import { defineConfig, devices } from "@playwright/test";
export default defineConfig({ testDir: "./tests/e2e", use: { ...devices["Pixel 7"], baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000" } });
