import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3198";
const authURL = "http://127.0.0.1:3199";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  use: { channel: "chrome", baseURL },
  webServer: [
    { command: "node tests/mock-auth.mjs", url: authURL + "/get-session" },
    {
      command: "npm run start -- -H 127.0.0.1 -p 3198",
      url: baseURL,
      // Override local credentials even if an API request escapes a test's route stub.
      env: {
        NEON_AUTH_BASE_URL: authURL,
        NEON_AUTH_COOKIE_SECRET: "playwright-local-session-secret-for-tests-only",
        DATABASE_URL: "disabled-for-browser-tests",
        OPENAI_API_KEY: "",
        OPEN_AI_API_KEY: "",
        SPEAKING_BUCKET: "",
      },
    },
  ],
});
