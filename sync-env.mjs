import fs from "fs";
import path from "path";

// Syncs .env (or root env.json) into:
// - mohammedia/env.json & casa/env.json (when in the multi-hub workspace)
// - env.json at root (when on a standalone branch checkout like mohammedia or casa-main)
const root = process.cwd();
const envPath = path.join(root, ".env");
const rootEnvJsonPath = path.join(root, "env.json");

let envFileCfg = {};
if (fs.existsSync(envPath)) {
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
  envFileCfg = {
    SUPABASE_URL: String(parsed.SUPABASE_URL || "").trim(),
    SUPABASE_KEY: String(parsed.SUPABASE_KEY || "").trim(),
    SUPABASE_AUTO_SYNC: String(parsed.SUPABASE_AUTO_SYNC ?? "true").toLowerCase() !== "false",
    GEMINI_API_KEY: String(parsed.GEMINI_API_KEY || "").trim(),
  };
}

let rootJsonCfg = {};
if (fs.existsSync(rootEnvJsonPath)) {
  const ej = JSON.parse(fs.readFileSync(rootEnvJsonPath, "utf8"));
  rootJsonCfg = {
    SUPABASE_URL: String(ej.SUPABASE_URL || "").trim(),
    SUPABASE_KEY: String(ej.SUPABASE_KEY || "").trim(),
    SUPABASE_AUTO_SYNC: ej.SUPABASE_AUTO_SYNC !== false,
    GEMINI_API_KEY: String(ej.GEMINI_API_KEY || "").trim(),
    CITY: ej.CITY || "",
  };
}

if (!fs.existsSync(envPath) && !fs.existsSync(rootEnvJsonPath)) {
  console.error("Missing .env and root env.json. Copy .env.example to .env and fill credentials.");
  process.exit(1);
}

const base = {
  SUPABASE_URL: envFileCfg.SUPABASE_URL || rootJsonCfg.SUPABASE_URL || "",
  SUPABASE_KEY: envFileCfg.SUPABASE_KEY || rootJsonCfg.SUPABASE_KEY || "",
  SUPABASE_AUTO_SYNC:
    typeof envFileCfg.SUPABASE_AUTO_SYNC === "boolean"
      ? envFileCfg.SUPABASE_AUTO_SYNC
      : rootJsonCfg.SUPABASE_AUTO_SYNC !== false,
  GEMINI_API_KEY: envFileCfg.GEMINI_API_KEY || rootJsonCfg.GEMINI_API_KEY || "",
};

const isMultiHubWorkspace = fs.existsSync(path.join(root, "shared")) && fs.existsSync(path.join(root, "build-hubs.mjs"));

if (isMultiHubWorkspace) {
  const targets = [
    { folder: "mohammedia", city: "mohammedia" },
    { folder: "casa", city: "casablanca" },
  ];
  for (const t of targets) {
    const dir = path.join(root, t.folder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "env.json"), JSON.stringify({ ...base, CITY: t.city }, null, 2) + "\n", "utf8");
  }
  console.log(
    `Synced credentials -> mohammedia/env.json & casa/env.json (SUPABASE_URL: ${base.SUPABASE_URL ? "configured" : "empty"}, GEMINI_API_KEY: ${base.GEMINI_API_KEY ? "configured" : "empty"})`
  );
} else {
  let detectedCity = rootJsonCfg.CITY || "";
  if (!detectedCity && fs.existsSync(path.join(root, "hub_meta.js"))) {
    const metaTxt = fs.readFileSync(path.join(root, "hub_meta.js"), "utf8");
    const m = metaTxt.match(/"city"\s*:\s*"([^"]+)"/);
    if (m) detectedCity = m[1];
  }
  const out = detectedCity ? { ...base, CITY: detectedCity } : base;
  fs.writeFileSync(rootEnvJsonPath, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(
    `Synced credentials -> env.json (CITY: ${detectedCity || "default"}, SUPABASE_URL: ${base.SUPABASE_URL ? "configured" : "empty"})`
  );
}
