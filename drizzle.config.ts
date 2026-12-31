import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: [".env.local", ".env"], quiet: true });

// Migrations need a direct connection even when runtime traffic uses a pooler.
const connection = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
const direct = connection ? new URL(connection) : undefined;
if (direct?.hostname.endsWith(".neon.tech")) {
  direct.hostname = direct.hostname.replace(/-pooler\./, ".");
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  ...(direct && { dbCredentials: { url: direct.href } }),
});
