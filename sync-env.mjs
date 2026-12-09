import fs from "fs";
import path from "path";

// Generates gitignored env.json from .env so the Chrome MV3 extension loads hardcoded local credentials safely.
const root = process.cwd();
const envPath = path.join(root, ".env");
const outPath = path.join(root, "env.json");

if (!fs.existsSync(envPath)) {
  console.error("Missing .env file. Copy .env.example to .env and set SUPABASE_URL & SUPABASE_KEY.");
  process.exit(1);
}

const raw = fs.readFileSync(envPath, "utf8");
const parsed = {};

for (const line of raw.split(/\r?\n/)) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const eq = trimmed.indexOf("=");
  if (eq === -1) continue;
  const k = trimmed.slice(0, eq).trim();
  let v = trimmed.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1);
  }
  parsed[k] = v;
}

const out = {
  SUPABASE_URL: String(parsed.SUPABASE_URL || "").trim(),
  SUPABASE_KEY: String(parsed.SUPABASE_KEY || "").trim(),
  SUPABASE_AUTO_SYNC: String(parsed.SUPABASE_AUTO_SYNC ?? "true").toLowerCase() !== "false",
  GEMINI_API_KEY: String(parsed.GEMINI_API_KEY || "").trim(),
};

fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n", "utf8");
console.log(`Synced .env -> env.json (SUPABASE_URL: ${out.SUPABASE_URL ? "configured" : "empty"}, GEMINI_API_KEY: ${out.GEMINI_API_KEY ? "configured" : "empty"})`);
