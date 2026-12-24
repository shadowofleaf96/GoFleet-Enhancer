// Unified Supabase PostgREST client for GoFleet Enhancer ("marjane" table, MV3 ES module)
import { HUB_META } from "./hub_meta.js";

export const SUPABASE_TABLE = "marjane";
export const DEFAULT_CITY = HUB_META?.city === "casablanca" ? "casablanca" : "mohammedia";
export const ACTIVE_HUB_PREFIX = HUB_META?.prefix === "GOF" ? "GOF" : "GMH";
export const HUB_LOCKED = Boolean(HUB_META?.city);

export const SUPABASE_CONFIG_KEYS = {
  url: "gofleet_supabase_url",
  key: "gofleet_supabase_anon_key",
  autoSync: "gofleet_supabase_auto_sync",
  city: "gofleet_city",
};

export function normalizeCity(rawCity, { allowAll = false, fallback = DEFAULT_CITY } = {}) {
  const s = String(rawCity || "").trim().toLowerCase();
  if (allowAll && (s === "all" || s === "toutes" || s === "tous" || s === "*")) return "ALL";
  if (s === "casablanca" || s === "casa" || s === "gof") return "casablanca";
  if (s === "mohammedia" || s === "mh" || s === "gmh") return "mohammedia";
  return fallback;
}

export function formatCityLabel(city) {
  const c = normalizeCity(city, { allowAll: true });
  if (c === "ALL") return "Toutes les villes";
  return c === "casablanca" ? "Casablanca (GOF)" : "Mohammedia (GMH)";
}

export function isParcelCodeAllowedForHub(code, activeCity = DEFAULT_CITY) {
  const clean = String(code || "").trim().toUpperCase();
  if (!clean) return false;
  const targetPrefix = normalizeCity(activeCity) === "casablanca" ? "GOF" : "GMH";
  if (clean.startsWith(targetPrefix)) return true;
  const foreignPrefixes = ["GOF", "GMH", "GMK", "GFS", "GTG", "GRB"].filter((p) => p !== targetPrefix);
  if (foreignPrefixes.some((p) => clean.startsWith(p))) return false;
  if (/^G[A-Z]{2}\d/i.test(clean)) return false;
  return true;
}

export function detectCityFromParcels(parcelsOrMap, fallbackCity = DEFAULT_CITY) {
  const fb = fallbackCity === "" ? "" : normalizeCity(fallbackCity);
  const parcels = [];
  if (Array.isArray(parcelsOrMap)) {
    parcels.push(...parcelsOrMap);
  } else if (parcelsOrMap && typeof parcelsOrMap === "object") {
    for (const v of Object.values(parcelsOrMap)) {
      if (v && Array.isArray(v.parcels)) parcels.push(...v.parcels);
    }
  }
  let gofCount = 0;
  let gmhCount = 0;
  for (const p of parcels) {
    const code = String(p?.colis || p || "").trim().toUpperCase();
    if (!code) continue;
    if (code.startsWith("GOF")) gofCount++;
    else if (code.startsWith("GMH")) gmhCount++;
  }
  if (gofCount > 0 && gmhCount === 0) return "casablanca";
  if (gmhCount > 0 && gofCount === 0) return "mohammedia";
  return fb;
}

const cityColumnSupportCache = new Map();

export function resetSchemaProbeCache() {
  cityColumnSupportCache.clear();
}

export async function hasMarjaneCityColumn(cfg) {
  if (!cfg?.url || !cfg?.key) return false;
  if (cityColumnSupportCache.has(cfg.url)) {
    return cityColumnSupportCache.get(cfg.url);
  }
  try {
    await supabaseRequest(cfg, `${SUPABASE_TABLE}?select=city&limit=1`, { method: "GET" });
    cityColumnSupportCache.set(cfg.url, true);
    return true;
  } catch (err) {
    const msg = String(err?.message || err).toLowerCase();
    if (msg.includes("city") && (msg.includes("does not exist") || msg.includes("schema cache") || msg.includes("400"))) {
      cityColumnSupportCache.set(cfg.url, false);
      return false;
    }
    return false;
  }
}

export function normalizeSupabaseUrl(rawUrl) {
  let u = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) {
    u = `https://${u}`;
  }
  return u;
}

export function normalizeRiderKey(name) {
  return String(name || "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function normalizeTourneeKey(tourneeId) {
  const s = tourneeId === null || tourneeId === undefined ? "" : String(tourneeId).trim();
  if (!s || s.toUpperCase() === "N/A") return "NONE";
  return s;
}

export function isPlaceholderRiderName(name) {
  const s = String(name || "").replace(/\s+/g, " ").trim();
  if (!s) return true;
  return /^(?:n[°o]?\s*tourn[eé]+e?(?:\s*[:#-]?\s*\S.*)?|tourn[eé]+e?\s*[:#-]?\s*\d+.*|livreur[_\s-]*(?:inconnu|tournee|\d+).*|#?\d{4,})$/i.test(s);
}

function parseIsoOrNull(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const s = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const fr = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (fr) return `${fr[3]}-${fr[2]}-${fr[1]}`;
  return null;
}

function isoToFr(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "");
}

function classifyParcelCat(parcel) {
  const st = String(parcel?.statut || "").toLowerCase();
  const rs = String(parcel?.raison_annulation || parcel?.raisonAnnulation || "").toLowerCase();
  if (st.includes("annul") || st.includes("refus") || rs.includes("annul") || rs.includes("refus")) {
    return "annule";
  }
  return "ajourne";
}

function cleanPhoneNumber(raw) {
  const s = String(raw || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";
  const m = s.match(/(?:\+212|00212|0)[\s.-]*[5-7](?:[\s.-]*\d){8}/);
  if (m) return m[0].replace(/[\s.-]+/g, "");
  return s.replace(/^(?:📞|t[ée]l(?:[ée]phone)?|phone)\s*[:：]?\s*/gi, "").trim();
}

function cleanAddressValue(raw) {
  const s = String(raw || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";
  if (/^(?:prix|montant|crbt|client|t[ée]l(?:[ée]phone)?|phone|livreur|statut|motif|raison)\s*[:：]/i.test(s)) {
    return "";
  }
  return s;
}

function parcelInfoEnrichesExisting(incParcels, dbParcels) {
  if (!Array.isArray(incParcels) || incParcels.length === 0) return false;
  const dbMap = new Map();
  (Array.isArray(dbParcels) ? dbParcels : []).forEach((p) => {
    if (p && p.colis) dbMap.set(String(p.colis).trim().toUpperCase(), p);
  });
  for (const p of incParcels) {
    if (!p || !p.colis) continue;
    const prev = dbMap.get(String(p.colis).trim().toUpperCase());
    if (!prev) return true;
    const incClient = String(p.client || "").trim();
    const prevClient = String(prev.client || "").trim();
    const incPhone = cleanPhoneNumber(p.telephone);
    const prevPhone = cleanPhoneNumber(prev.telephone);
    const incPrix = String(p.prix || "").trim();
    const prevPrix = String(prev.prix || "").trim();
    const incAddr = cleanAddressValue(p.adresse);
    const prevAddr = cleanAddressValue(prev.adresse);
    if ((incClient && !prevClient) || (incPhone && !prevPhone) || (incPrix && !prevPrix) || (incAddr && !prevAddr)) {
      return true;
    }
  }
  return false;
}

function mergeParcelListsPreservingDetails(dbParcels, incParcels) {
  const out = new Map();
  const ingest = (list) => {
    (Array.isArray(list) ? list : []).forEach((p) => {
      if (!p || !p.colis) return;
      const code = String(p.colis).trim().toUpperCase();
      const prev = out.get(code) || {};
      const nextPhone = cleanPhoneNumber(p.telephone) || cleanPhoneNumber(prev.telephone);
      out.set(code, {
        ...prev,
        ...p,
        colis: code,
        client: String(p.client || "").trim() || String(prev.client || "").trim(),
        telephone: nextPhone,
        prix: String(p.prix || "").trim() || String(prev.prix || "").trim(),
        adresse: cleanAddressValue(p.adresse) || cleanAddressValue(prev.adresse),
        raisonAnnulation: String(p.raisonAnnulation || "").trim() || String(prev.raisonAnnulation || "").trim(),
      });
    });
  };
  ingest(dbParcels);
  ingest(incParcels);
  return Array.from(out.values());
}

function cleanParcelsArray(parcels, targetIso, targetTourneeId, activeCity = DEFAULT_CITY) {
  const list = Array.isArray(parcels) ? parcels : [];
  const tKey = normalizeTourneeKey(targetTourneeId);
  const frDate = isoToFr(targetIso);
  const seen = new Map();

  for (const p of list) {
    if (!p || !p.colis) continue;
    const code = String(p.colis).trim().toUpperCase();
    if (!code || code.startsWith("RET")) continue;
    if (!isParcelCodeAllowedForHub(code, activeCity)) continue;

    const st = String(p.statut || "").toLowerCase();
    if (
      st.includes("retour") || st.includes("récupér") || st.includes("recupere") ||
      st.includes("reçu hub") || st.includes("recu hub") || st.includes("reçu au hub") || st.includes("recu au hub") ||
      st.includes("affecté") || st.includes("affecte") || st.includes("assigné") ||
      st.includes("assigne") || st.includes("ramassage")
    ) {
      continue;
    }

    const pIso = parseIsoOrNull(p.date) || targetIso;
    if (targetIso && pIso !== targetIso) continue;
    const pTid = normalizeTourneeKey(p.tourneeId || targetTourneeId);
    if (tKey !== "NONE" && pTid !== "NONE" && tKey !== pTid) continue;

    seen.set(code, {
      colis: code,
      statut: String(p.statut || "").trim() || (classifyParcelCat(p) === "annule" ? "Annulé" : "Ajourné"),
      raisonAnnulation: String(p.raisonAnnulation || p.raison_annulation || "").trim(),
      category: classifyParcelCat(p),
      date: frDate || String(p.date || "").trim(),
      tourneeId: pTid !== "NONE" ? pTid : (tKey !== "NONE" ? tKey : "N/A"),
      livreur: String(p.livreur || "").trim(),
      client: String(p.client || "").trim(),
      telephone: cleanPhoneNumber(p.telephone),
      adresse: cleanAddressValue(p.adresse),
      prix: String(p.prix || "").trim(),
    });
  }
  return Array.from(seen.values());
}

export async function getLocalEnvConfig() {
  try {
    if (typeof chrome !== "undefined" && chrome.runtime?.getURL && typeof fetch === "function") {
      const resp = await fetch(chrome.runtime.getURL("env.json"));
      if (resp && resp.ok) {
        const json = await resp.json();
        if (json && typeof json === "object") {
          return {
            url: normalizeSupabaseUrl(json.SUPABASE_URL || json.url || ""),
            key: String(json.SUPABASE_KEY || json.SUPABASE_ANON_KEY || json.key || "").trim(),
            autoSync: json.SUPABASE_AUTO_SYNC !== false,
            city: normalizeCity(json.CITY || json.GOFLEET_CITY || json.city || "", { fallback: "" }),
            geminiApiKey: String(json.GEMINI_API_KEY || json.geminiApiKey || "").trim(),
          };
        }
      }
    }
  } catch (_) {}
  return { url: "", key: "", autoSync: true, city: "", geminiApiKey: "" };
}

export async function getSupabaseConfig() {
  const [envCfg, res] = await Promise.all([
    getLocalEnvConfig(),
    chrome.storage.local.get({
      [SUPABASE_CONFIG_KEYS.url]: "",
      [SUPABASE_CONFIG_KEYS.key]: "",
      [SUPABASE_CONFIG_KEYS.autoSync]: null,
      [SUPABASE_CONFIG_KEYS.city]: "",
    }),
  ]);

  const envReady = Boolean(envCfg.url && envCfg.key);
  const storedAuto = res[SUPABASE_CONFIG_KEYS.autoSync];
  const storedCity = normalizeCity(res[SUPABASE_CONFIG_KEYS.city], { fallback: "" });
  const resolvedCity = HUB_LOCKED ? DEFAULT_CITY : normalizeCity(storedCity || envCfg.city || DEFAULT_CITY);
  if (envReady) {
    return {
      url: envCfg.url,
      key: envCfg.key,
      autoSync: typeof storedAuto === "boolean" ? storedAuto : envCfg.autoSync !== false,
      city: resolvedCity,
      source: "env",
      envConfigured: true,
      geminiApiKey: envCfg.geminiApiKey || "",
      geminiFromEnv: Boolean(envCfg.geminiApiKey),
    };
  }

  const sUrl = normalizeSupabaseUrl(res[SUPABASE_CONFIG_KEYS.url]);
  const sKey = String(res[SUPABASE_CONFIG_KEYS.key] || "").trim();
  return {
    url: sUrl,
    key: sKey,
    autoSync: storedAuto !== false,
    city: resolvedCity,
    source: sUrl && sKey ? "storage" : "none",
    envConfigured: false,
    geminiApiKey: envCfg.geminiApiKey || "",
    geminiFromEnv: Boolean(envCfg.geminiApiKey),
  };
}

export async function saveSupabaseConfig({ url, key, autoSync, city } = {}) {
  const envCfg = await getLocalEnvConfig();
  const nextCity = city ? normalizeCity(city) : normalizeCity(envCfg.city || DEFAULT_CITY);
  if (envCfg.url && envCfg.key) {
    const toStore = { [SUPABASE_CONFIG_KEYS.autoSync]: autoSync !== false };
    if (city) toStore[SUPABASE_CONFIG_KEYS.city] = nextCity;
    await chrome.storage.local.set(toStore);
    return {
      url: envCfg.url,
      key: envCfg.key,
      autoSync: autoSync !== false,
      city: nextCity,
      source: "env",
      envConfigured: true,
    };
  }

  const cleanUrl = normalizeSupabaseUrl(url);
  const cleanKey = String(key || "").trim();
  const toStore = {
    [SUPABASE_CONFIG_KEYS.url]: cleanUrl,
    [SUPABASE_CONFIG_KEYS.key]: cleanKey,
    [SUPABASE_CONFIG_KEYS.autoSync]: autoSync !== false,
  };
  if (city) toStore[SUPABASE_CONFIG_KEYS.city] = nextCity;
  await chrome.storage.local.set(toStore);
  return {
    url: cleanUrl,
    key: cleanKey,
    autoSync: autoSync !== false,
    city: nextCity,
    source: cleanUrl && cleanKey ? "storage" : "none",
    envConfigured: false,
  };
}

function buildHeaders(apiKey, extra = {}) {
  const headers = {
    apikey: apiKey,
    "Content-Type": "application/json",
    ...extra,
  };
  if (apiKey && !apiKey.startsWith("sb_")) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

async function supabaseRequest(cfg, pathAndQuery, options = {}) {
  if (!cfg?.url || !cfg?.key) {
    throw new Error("Supabase non configuré (URL ou clé API manquante).");
  }
  const resp = await fetch(`${cfg.url}/rest/v1/${pathAndQuery}`, {
    ...options,
    headers: buildHeaders(cfg.key, options.headers || {}),
  });
  if (!resp.ok) {
    const bodyText = await resp.text().catch(() => "");
    let parsedMsg = bodyText;
    try {
      const j = JSON.parse(bodyText);
      parsedMsg = j?.message || j?.error_description || j?.hint || bodyText;
    } catch (_) {}
    throw new Error(`Supabase HTTP ${resp.status}: ${parsedMsg || resp.statusText}`);
  }
  if (resp.status === 204) return null;
  const txt = await resp.text();
  return txt ? JSON.parse(txt) : null;
}

export async function testSupabaseConnection(overrideCfg = null) {
  const cfg = overrideCfg?.url && overrideCfg?.key
    ? { url: normalizeSupabaseUrl(overrideCfg.url), key: String(overrideCfg.key).trim() }
    : await getSupabaseConfig();

  if (!cfg.url || !cfg.key) {
    return { ok: false, message: "Veuillez renseigner l'URL et la clé API Supabase." };
  }

  try {
    await supabaseRequest(cfg, `${SUPABASE_TABLE}?select=id&limit=1`, { method: "GET" });
    resetSchemaProbeCache();
    const hasCityCol = await hasMarjaneCityColumn(cfg);
    return {
      ok: true,
      hasCityColumn: hasCityCol,
      needsCityMigration: !hasCityCol,
      message: hasCityCol
        ? "Connexion réussie ! Table 'marjane' (Mohammedia & Casablanca) prête."
        : "Connexion OK, mais ajoutez la colonne 'city' via 📋 SQL pour séparer Mohammedia / Casablanca.",
    };
  } catch (err) {
    const msg = String(err.message || err);
    if (msg.includes("404") || msg.toLowerCase().includes("does not exist") || msg.toLowerCase().includes("could not find the table")) {
      return {
        ok: false,
        needsSchema: true,
        message: "Connexion Supabase OK, mais la table 'marjane' n'existe pas encore. Copiez et exécutez le script SQL dans Supabase.",
      };
    }
    return { ok: false, message: msg };
  }
}

export function buildMarjaneRows(workDate, deliveryBoys, ridersMap = null, { city = "", includeCity = false } = {}) {
  const isoDate = parseIsoOrNull(workDate);
  if (!isoDate || !Array.isArray(deliveryBoys)) return [];

  const dayCity = HUB_LOCKED
    ? DEFAULT_CITY
    : detectCityFromParcels(ridersMap, city || DEFAULT_CITY);

  const ndByTournee = new Map();
  const ndByRider = new Map();
  const hasRidersMap = ridersMap && typeof ridersMap === "object";
  if (hasRidersMap) {
    Object.entries(ridersMap).forEach(([k, v]) => {
      if (!v || typeof v !== "object") return;
      const vIso = parseIsoOrNull(v.dateIso || v.date);
      if (vIso && vIso !== isoDate) return;
      const tKey = normalizeTourneeKey(v.tourneeId);
      if (tKey !== "NONE") ndByTournee.set(tKey, v);
      ndByRider.set(normalizeRiderKey(v.livreur || k), v);
    });
  }

  const deduped = new Map();
  const nowIso = new Date().toISOString();

  for (const boy of deliveryBoys) {
    if (!boy || !boy.name) continue;
    const riderName = String(boy.name).replace(/\s+/g, " ").trim();
    const riderKey = normalizeRiderKey(riderName);
    if (!riderKey) continue;

    const tKey = normalizeTourneeKey(boy.tourneeId);
    const totalColis = Number(boy.totalColis) || 0;
    let livree = Number(boy.livree) || 0;
    const nonLivree = Number(boy.nonLivree) || 0;
    if (totalColis > 0 && nonLivree > 0 && livree + nonLivree > totalColis) {
      livree = Math.max(0, totalColis - nonLivree);
    }
    const hasExplicitCounts = typeof boy.ajourne === "number" && typeof boy.annule === "number";

    let ajourne = nonLivree === 0 ? 0 : Number(boy.ajourne) || 0;
    let annule = nonLivree === 0 ? 0 : Number(boy.annule) || 0;

    const row = {
      ...(includeCity ? { city: dayCity } : {}),
      work_date: isoDate,
      rider_name: riderName,
      rider_key: riderKey,
      tournee_id: tKey === "NONE" ? null : tKey,
      tournee_key: tKey,
      total_colis: totalColis,
      livree,
      non_livree: nonLivree,
      ajourne,
      annule,
      retour_recupere: Number(boy.retourRecupere) || 0,
      retour_non_recupere: Number(boy.retourNonRecupere) || 0,
      delivery_rate: totalColis > 0 ? Number(((livree / totalColis) * 100).toFixed(2)) : 0,
      updated_at: nowIso,
    };

    if (hasRidersMap) {
      const ndMatch =
        (tKey !== "NONE" && ndByTournee.get(tKey)) ||
        (() => {
          const cand = ndByRider.get(riderKey);
          if (!cand) return null;
          const cTid = normalizeTourneeKey(cand.tourneeId);
          if (tKey !== "NONE" && cTid !== "NONE" && tKey !== cTid) return null;
          return cand;
        })();

      const parcels =
        nonLivree === 0
          ? []
          : ndMatch
            ? cleanParcelsArray(ndMatch.parcels || [], isoDate, boy.tourneeId, dayCity)
            : null;

      if (Array.isArray(parcels)) {
        if (parcels.length > 0) {
          let a = 0;
          let c = 0;
          parcels.forEach((p) => {
            if (p.category === "annule") c++;
            else a++;
          });
          row.ajourne = a;
          row.annule = c;
          row._hasFullParcels = true;
        } else if (nonLivree === 0 || (ndMatch && !ndMatch.fromCache)) {
          row.ajourne = 0;
          row.annule = 0;
          row._hasFullParcels = true;
        }
        if (row._hasFullParcels) {
          row.non_delivered_parcels = parcels;
          if (includeCity && parcels.length > 0) {
            row.city = detectCityFromParcels(parcels, dayCity);
          }
        }
      }
    } else if (nonLivree > 0 && !hasExplicitCounts) {
      row._summaryOnlyPreserveDetails = true;
    }

    deduped.set(`${includeCity ? `${row.city}::` : ""}${isoDate}::${riderKey}::${tKey}`, row);
  }

  return Array.from(deduped.values());
}

export async function saveRidersDayToSupabase(workDate, deliveryBoys, { ridersMap = null, requireAutoSync = true, forceOverwrite = false, city = "" } = {}) {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) return { ok: false, skipped: true, reason: "unconfigured" };
  if (requireAutoSync && !cfg.autoSync) return { ok: false, skipped: true, reason: "autosync_disabled" };

  // Dedicated hub safety guard: Mohammedia extension only writes 'mohammedia' (GMH); Casa extension only writes 'casablanca' (GOF).
  const detectedFromParcels = detectCityFromParcels(ridersMap, "");
  if (HUB_LOCKED && detectedFromParcels && detectedFromParcels !== DEFAULT_CITY) {
    return { ok: false, skipped: true, reason: "foreign_hub_parcels", detectedCity: detectedFromParcels };
  }
  const requestedCity = city ? normalizeCity(city, { fallback: "" }) : "";
  if (HUB_LOCKED && requestedCity && requestedCity !== DEFAULT_CITY) {
    return { ok: false, skipped: true, reason: "foreign_hub_city", requestedCity };
  }

  const hasCityCol = await hasMarjaneCityColumn(cfg);
  const resolvedCity = HUB_LOCKED
    ? DEFAULT_CITY
    : normalizeCity(city || detectCityFromParcels(ridersMap, cfg.city || DEFAULT_CITY));
  const rawRows = buildMarjaneRows(workDate, deliveryBoys, ridersMap, { city: resolvedCity, includeCity: hasCityCol });
  if (rawRows.length === 0) return { ok: true, count: 0 };

  const isoDate = rawRows[0].work_date;

  // Cross-city tournee collision guard: check whether any incoming tournee_key already belongs to the OTHER hub on isoDate
  const otherCityTourneeKeys = new Set();
  if (hasCityCol && HUB_LOCKED) {
    try {
      const oq = new URLSearchParams();
      oq.set("select", "city,tournee_key,tournee_id");
      oq.append("city", `neq.${resolvedCity}`);
      oq.append("work_date", `eq.${isoDate}`);
      const oRes = await supabaseRequest(cfg, `${SUPABASE_TABLE}?${oq.toString()}`, { method: "GET" });
      if (Array.isArray(oRes)) {
        for (const oRow of oRes) {
          const otk = normalizeTourneeKey(oRow.tournee_key || oRow.tournee_id);
          if (otk !== "NONE") otherCityTourneeKeys.add(otk);
        }
      }
    } catch (_) {}
  }

  // Multi-user duplicate & overwrite protection: fetch existing DB state for isoDate (+ city) before writing
  let existingDbRows = [];
  if (!forceOverwrite) {
    try {
      const q = new URLSearchParams();
      q.set(
        "select",
        `${hasCityCol ? "city," : ""}work_date,rider_key,rider_name,tournee_key,tournee_id,total_colis,livree,non_livree,ajourne,annule,non_delivered_parcels`
      );
      if (hasCityCol) q.append("city", `eq.${resolvedCity}`);
      q.append("work_date", `eq.${isoDate}`);
      const res = await supabaseRequest(cfg, `${SUPABASE_TABLE}?${q.toString()}`, { method: "GET" });
      if (Array.isArray(res)) existingDbRows = res;
    } catch (_) {}
  }

  const dbByComposite = new Map();
  const dbByRider = new Map();
  for (const ex of existingDbRows) {
    const rk = normalizeRiderKey(ex.rider_key || ex.rider_name);
    const tk = normalizeTourneeKey(ex.tournee_key || ex.tournee_id);
    dbByComposite.set(`${isoDate}::${rk}::${tk}`, ex);
    if (!dbByRider.has(rk)) dbByRider.set(rk, []);
    dbByRider.get(rk).push(ex);
  }

  const upsertRows = [];
  const summaryOnlyRows = [];
  let parcelCount = 0;
  let skippedAlreadySaved = 0;
  let skippedForeignTournee = 0;

  for (const r of rawRows) {
    if (r.tournee_key !== "NONE" && otherCityTourneeKeys.has(r.tournee_key)) {
      skippedForeignTournee++;
      continue;
    }
    const clean = { ...r };
    const preserve = Boolean(clean._summaryOnlyPreserveDetails);
    delete clean._summaryOnlyPreserveDetails;
    delete clean._hasFullParcels;

    if (!forceOverwrite && existingDbRows.length > 0) {
      const compKey = `${clean.work_date}::${clean.rider_key}::${clean.tournee_key}`;
      let existing = dbByComposite.get(compKey) || null;
      if (!existing) {
        const sameRiderList = dbByRider.get(clean.rider_key) || [];
        if (sameRiderList.length > 0) {
          // Another user already saved this rider on this day — avoid duplicate row (e.g. NONE vs tourneeId)
          existing = sameRiderList[0];
          if (clean.tournee_key === "NONE" && existing.tournee_key && existing.tournee_key !== "NONE") {
            skippedAlreadySaved++;
            continue;
          }
        }
      }

      if (existing) {
        const dbParcelsLen = Array.isArray(existing.non_delivered_parcels) ? existing.non_delivered_parcels.length : 0;
        const dbHasDetails =
          Number(existing.non_livree) === 0 ||
          dbParcelsLen > 0 ||
          (Number(existing.ajourne) || 0) + (Number(existing.annule) || 0) > 0;
        const incParcelsLen = Array.isArray(clean.non_delivered_parcels) ? clean.non_delivered_parcels.length : 0;
        const incAdvancesProgress =
          clean.livree > (Number(existing.livree) || 0) ||
          clean.total_colis > (Number(existing.total_colis) || 0);
        const incFillsMissingDetails =
          (Number(existing.non_livree) || 0) > 0 && dbParcelsLen === 0 && incParcelsLen > 0;
        const incEnrichesParcelInfo =
          incParcelsLen > 0 && parcelInfoEnrichesExisting(clean.non_delivered_parcels, existing.non_delivered_parcels);

        if (incEnrichesParcelInfo && Array.isArray(existing.non_delivered_parcels) && existing.non_delivered_parcels.length > 0) {
          clean.non_delivered_parcels = mergeParcelListsPreservingDetails(
            existing.non_delivered_parcels,
            clean.non_delivered_parcels
          );
        }

        if (!incAdvancesProgress && !incFillsMissingDetails && !incEnrichesParcelInfo) {
          // Day already saved in DB (by current user or teammate) — skip without duplicating or overwriting
          if (dbHasDetails || (clean.total_colis <= (Number(existing.total_colis) || 0) && clean.livree <= (Number(existing.livree) || 0))) {
            skippedAlreadySaved++;
            continue;
          }
        }
      }
    }

    if (Array.isArray(clean.non_delivered_parcels)) {
      parcelCount += clean.non_delivered_parcels.length;
    }
    if (preserve) summaryOnlyRows.push(clean);
    else upsertRows.push(clean);
  }

  if (upsertRows.length === 0 && summaryOnlyRows.length === 0) {
    return {
      ok: true,
      count: 0,
      parcelCount: 0,
      skipped: true,
      skippedAlreadySaved,
      skippedForeignTournee,
      reason: skippedForeignTournee > 0 ? "tournee_belongs_to_other_city" : "already_saved_in_db",
      workDate: isoDate,
    };
  }

  // Group upsertRows by uniform key shape (with vs without non_delivered_parcels) as required by PostgREST bulk POST
  const withParcels = upsertRows.filter((r) => Array.isArray(r.non_delivered_parcels));
  const withoutParcels = upsertRows.filter((r) => !Array.isArray(r.non_delivered_parcels));

  const upsertBatchWithCityFallback = async (batch) => {
    const conflictCols = hasCityCol ? "city,work_date,rider_key,tournee_key" : "work_date,rider_key,tournee_key";
    try {
      await supabaseRequest(cfg, `${SUPABASE_TABLE}?on_conflict=${conflictCols}`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(batch),
      });
    } catch (err) {
      if (hasCityCol && String(err?.message || err).includes("on_conflict")) {
        await supabaseRequest(cfg, `${SUPABASE_TABLE}?on_conflict=work_date,rider_key,tournee_key`, {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(batch),
        });
      } else {
        throw err;
      }
    }
  };

  for (const batch of [withParcels, withoutParcels]) {
    if (batch.length === 0) continue;
    await upsertBatchWithCityFallback(batch);
  }

  // For summary-only rows where non_livree > 0 and ajourne/annule weren't parsed yet, PATCH existing row without wiping ajourne/annule/parcels
  for (const r of summaryOnlyRows) {
    const params = new URLSearchParams();
    if (hasCityCol) params.append("city", `eq.${resolvedCity}`);
    params.append("work_date", `eq.${r.work_date}`);
    params.append("rider_key", `eq.${r.rider_key}`);
    params.append("tournee_key", `eq.${r.tournee_key}`);
    const patched = await supabaseRequest(cfg, `${SUPABASE_TABLE}?${params.toString()}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        rider_name: r.rider_name,
        tournee_id: r.tournee_id,
        total_colis: r.total_colis,
        livree: r.livree,
        non_livree: r.non_livree,
        retour_recupere: r.retour_recupere,
        retour_non_recupere: r.retour_non_recupere,
        delivery_rate: r.delivery_rate,
        updated_at: r.updated_at,
      }),
    });
    if (!Array.isArray(patched) || patched.length === 0) {
      await upsertBatchWithCityFallback([r]);
    }
  }

  return {
    ok: true,
    count: upsertRows.length + summaryOnlyRows.length,
    parcelCount,
    skippedAlreadySaved,
    workDate: isoDate,
    city: resolvedCity,
  };
}

export async function saveNonDeliveredToSupabase(workDate, ridersMap, { requireAutoSync = true, forceOverwrite = false, city = "" } = {}) {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) return { ok: false, skipped: true, reason: "unconfigured" };
  if (requireAutoSync && !cfg.autoSync) return { ok: false, skipped: true, reason: "autosync_disabled" };

  const hasCityCol = await hasMarjaneCityColumn(cfg);
  const fallbackCity = normalizeCity(city || cfg.city || DEFAULT_CITY);
  const fallbackIso = parseIsoOrNull(workDate);
  let updatedCount = 0;
  let parcelCount = 0;
  let skippedAlreadySaved = 0;
  const nowIso = new Date().toISOString();

  // Group lookups by (city, workDate) to avoid redundant queries
  const existingByDateCache = new Map();
  const getDbRowsForDate = async (dIso, cVal) => {
    const cacheKey = `${cVal}::${dIso}`;
    if (existingByDateCache.has(cacheKey)) return existingByDateCache.get(cacheKey);
    try {
      const q = new URLSearchParams();
      q.set("select", `${hasCityCol ? "city," : ""}work_date,rider_key,tournee_key,tournee_id,total_colis,livree,non_livree,non_delivered_parcels`);
      if (hasCityCol) q.append("city", `eq.${cVal}`);
      q.append("work_date", `eq.${dIso}`);
      const res = await supabaseRequest(cfg, `${SUPABASE_TABLE}?${q.toString()}`, { method: "GET" });
      const arr = Array.isArray(res) ? res : [];
      existingByDateCache.set(cacheKey, arr);
      return arr;
    } catch (_) {
      existingByDateCache.set(cacheKey, []);
      return [];
    }
  };

  for (const [keyName, entry] of Object.entries(ridersMap || {})) {
    if (!entry || typeof entry !== "object" || entry.fromCache) continue;
    const rIso = parseIsoOrNull(entry.dateIso || entry.date) || fallbackIso;
    let riderName = String(entry.livreur || keyName || "").replace(/\s+/g, " ").trim();
    let rKey = normalizeRiderKey(riderName);
    let tKey = normalizeTourneeKey(entry.tourneeId);
    if (!rIso || !rKey) continue;

    const entryCity = HUB_LOCKED
      ? DEFAULT_CITY
      : normalizeCity(entry.city || detectCityFromParcels(entry.parcels, fallbackCity));
    const detectedEntryCity = detectCityFromParcels(entry.parcels, "");
    if (HUB_LOCKED && detectedEntryCity && detectedEntryCity !== DEFAULT_CITY) {
      skippedAlreadySaved++;
      continue;
    }

    // Check existing DB row for (entryCity, rIso, rKey) or (entryCity, rIso, tKey) to resolve placeholders & prevent duplicates
    const dbRows = !forceOverwrite || isPlaceholderRiderName(riderName) ? await getDbRowsForDate(rIso, entryCity) : [];
    if (isPlaceholderRiderName(riderName)) {
      const realByTournee =
        tKey !== "NONE"
          ? dbRows.find((row) => normalizeTourneeKey(row.tournee_key || row.tournee_id) === tKey && !isPlaceholderRiderName(row.rider_name || row.rider_key))
          : null;
      if (realByTournee) {
        riderName = String(realByTournee.rider_name || realByTournee.rider_key).replace(/\s+/g, " ").trim();
        rKey = normalizeRiderKey(riderName);
      } else {
        // Never insert fake "N° Tournee : ..." rows into DB
        continue;
      }
    }

    let cleanParcels = cleanParcelsArray(entry.parcels || [], rIso, entry.tourneeId, entryCity);
    if (Array.isArray(entry.parcels) && entry.parcels.length > 0 && cleanParcels.length === 0) {
      // All parcels belonged to foreign hub or returns — skip polluting this hub's DB row
      continue;
    }

    const sameRiderRows = dbRows.filter((row) => normalizeRiderKey(row.rider_key || row.rider_name) === rKey);
    const exactMatch =
      sameRiderRows.find((row) => normalizeTourneeKey(row.tournee_key || row.tournee_id) === tKey) ||
      (sameRiderRows.length > 0 && tKey === "NONE" ? sameRiderRows[0] : null);

    if (exactMatch) {
      const hadExplicitTournee = tKey !== "NONE";
      if (tKey === "NONE" && exactMatch.tournee_key && exactMatch.tournee_key !== "NONE") {
        tKey = exactMatch.tournee_key;
      }
      const dbParcels = Array.isArray(exactMatch.non_delivered_parcels) ? exactMatch.non_delivered_parcels : [];
      const dbSig = dbParcels.map((p) => `${p.colis}:${p.statut}:${p.raisonAnnulation || ""}`).sort().join("|");
      const incSig = cleanParcels.map((p) => `${p.colis}:${p.statut}:${p.raisonAnnulation || ""}`).sort().join("|");
      const enrichesInfo = parcelInfoEnrichesExisting(cleanParcels, dbParcels);
      const isStaleLowerDelivered =
        typeof entry.deliveredCount === "number" &&
        entry.deliveredCount < (Number(exactMatch.livree) || 0);
      const emptyBlock =
        cleanParcels.length === 0 &&
        dbParcels.length > 0 &&
        (!hadExplicitTournee || isStaleLowerDelivered);

      if (!forceOverwrite && dbParcels.length > 0 && ((dbSig === incSig && !enrichesInfo) || emptyBlock)) {
        skippedAlreadySaved++;
        continue;
      }
      if (dbParcels.length > 0 && cleanParcels.length > 0) {
        cleanParcels = mergeParcelListsPreservingDetails(dbParcels, cleanParcels);
      }
    } else if (!forceOverwrite && sameRiderRows.length > 0 && tKey !== "NONE") {
      const noneRow = sameRiderRows.find((row) => normalizeTourneeKey(row.tournee_key || row.tournee_id) === "NONE");
      if (noneRow) {
        // Same rider already exists on that day with NONE -> check if identical parcels
        const dbParcels = Array.isArray(noneRow.non_delivered_parcels) ? noneRow.non_delivered_parcels : [];
        if (dbParcels.length > 0 && cleanParcels.length <= dbParcels.length) {
          skippedAlreadySaved++;
          continue;
        }
      }
    }

    let a = 0;
    let c = 0;
    cleanParcels.forEach((p) => {
      if (p.category === "annule") c++;
      else a++;
    });

    const params = new URLSearchParams();
    if (hasCityCol) params.append("city", `eq.${entryCity}`);
    params.append("work_date", `eq.${rIso}`);
    params.append("rider_key", `eq.${rKey}`);
    params.append("tournee_key", `eq.${tKey}`);

    // Patch existing marjane row first so Caissier summary fields (total_colis, livree, retours) are preserved
    const patched = await supabaseRequest(cfg, `${SUPABASE_TABLE}?${params.toString()}`, {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        ajourne: a,
        annule: c,
        non_delivered_parcels: cleanParcels,
        updated_at: nowIso,
      }),
    });

    if (!Array.isArray(patched) || patched.length === 0) {
      const deliveredCount = Number(entry.deliveredCount) || 0;
      const totalCount =
        typeof entry.totalCount === "number" && entry.totalCount > 0
          ? entry.totalCount
          : deliveredCount + cleanParcels.length;
      const nonLivree = cleanParcels.length;
      const rate = totalCount > 0 ? Number(((deliveredCount / totalCount) * 100).toFixed(2)) : 0;

      const conflictCols = hasCityCol ? "city,work_date,rider_key,tournee_key" : "work_date,rider_key,tournee_key";
      const insertRow = {
        ...(hasCityCol ? { city: entryCity } : {}),
        work_date: rIso,
        rider_name: riderName,
        rider_key: rKey,
        tournee_id: tKey === "NONE" ? null : tKey,
        tournee_key: tKey,
        total_colis: totalCount,
        livree: deliveredCount,
        non_livree: nonLivree,
        ajourne: a,
        annule: c,
        retour_recupere: 0,
        retour_non_recupere: 0,
        delivery_rate: rate,
        non_delivered_parcels: cleanParcels,
        updated_at: nowIso,
      };
      try {
        await supabaseRequest(cfg, `${SUPABASE_TABLE}?on_conflict=${conflictCols}`, {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify([insertRow]),
        });
      } catch (err) {
        if (hasCityCol && String(err?.message || err).includes("on_conflict")) {
          await supabaseRequest(cfg, `${SUPABASE_TABLE}?on_conflict=work_date,rider_key,tournee_key`, {
            method: "POST",
            headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify([insertRow]),
          });
        } else {
          throw err;
        }
      }
    }

    updatedCount++;
    parcelCount += cleanParcels.length;
  }

  return { ok: true, count: updatedCount, parcelCount, skippedAlreadySaved };
}

export async function searchMarjaneInSupabase({ city = "", dateFrom = "", dateTo = "", riderQuery = "", tourneeQuery = "", parcelQuery = "", limit = 500 } = {}) {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) {
    throw new Error("Configurez d'abord Supabase (URL + clé API).");
  }

  const hasCityCol = await hasMarjaneCityColumn(cfg);
  const targetCity = HUB_LOCKED
    ? DEFAULT_CITY
    : normalizeCity(city || cfg.city || DEFAULT_CITY, { allowAll: true, fallback: cfg.city || DEFAULT_CITY });

  const params = new URLSearchParams();
  params.set(
    "select",
    `${hasCityCol ? "city," : ""}work_date,rider_name,rider_key,tournee_id,tournee_key,total_colis,livree,non_livree,ajourne,annule,retour_recupere,retour_non_recupere,delivery_rate,non_delivered_parcels,updated_at`
  );
  if (hasCityCol && targetCity !== "ALL") {
    params.append("city", `eq.${targetCity}`);
  }
  const fromIso = parseIsoOrNull(dateFrom);
  const toIso = parseIsoOrNull(dateTo);
  if (fromIso) params.append("work_date", `gte.${fromIso}`);
  if (toIso) params.append("work_date", `lte.${toIso}`);

  const rClean = String(riderQuery || "").trim().replace(/[*()]/g, "");
  if (rClean) {
    params.append("rider_name", `ilike.*${rClean}*`);
  }
  const tClean = String(tourneeQuery || "").trim().replace(/[*()]/g, "");
  if (tClean) {
    params.append("tournee_id", `ilike.*${tClean}*`);
  }
  params.set("order", "work_date.desc,rider_name.asc");

  const maxTotal = Math.max(1, Number(limit) || 500);
  const pageSize = Math.min(1000, maxTotal);
  let rows = [];
  let offset = 0;
  while (rows.length < maxTotal) {
    const pParams = new URLSearchParams(params);
    const take = Math.min(pageSize, maxTotal - rows.length);
    pParams.set("limit", String(take));
    if (offset > 0) pParams.set("offset", String(offset));
    const chunk = await supabaseRequest(cfg, `${SUPABASE_TABLE}?${pParams.toString()}`, { method: "GET" });
    const list = Array.isArray(chunk) ? chunk : [];
    rows = rows.concat(list);
    if (list.length < take) break;
    offset += list.length;
  }

  // Client-side city guard for un-migrated tables or mis-tagged rows when GOF/GMH parcels explicitly indicate another city
  if (targetCity !== "ALL") {
    rows = rows.filter((r) => {
      if (hasCityCol && r.city) return normalizeCity(r.city) === targetCity;
      const detected = detectCityFromParcels(r.non_delivered_parcels, targetCity);
      return detected === targetCity;
    });
  }

  // Deduplicate exact (city, work_date, rider_key, tournee_key) AND collapse same-day 'NONE' rows when a real tournee exists
  const rowCityKey = (r) => normalizeCity(r.city || detectCityFromParcels(r.non_delivered_parcels, targetCity === "ALL" ? DEFAULT_CITY : targetCity));
  const seenKeyMap = new Map();
  for (const r of rows) {
    const dk = `${rowCityKey(r)}::${parseIsoOrNull(r.work_date) || r.work_date}::${normalizeRiderKey(r.rider_key || r.rider_name)}::${normalizeTourneeKey(r.tournee_key || r.tournee_id)}`;
    const prev = seenKeyMap.get(dk);
    if (!prev || String(r.updated_at || "") >= String(prev.updated_at || "")) {
      seenKeyMap.set(dk, r);
    }
  }
  const byDayRider = new Map();
  for (const r of seenKeyMap.values()) {
    const dayRk = `${rowCityKey(r)}::${parseIsoOrNull(r.work_date) || r.work_date}::${normalizeRiderKey(r.rider_key || r.rider_name)}`;
    if (!byDayRider.has(dayRk)) byDayRider.set(dayRk, []);
    byDayRider.get(dayRk).push(r);
  }
  const afterRiderPass = [];
  for (const list of byDayRider.values()) {
    if (list.length <= 1) {
      afterRiderPass.push(...list);
      continue;
    }
    const realTourneeRows = list.filter((x) => normalizeTourneeKey(x.tournee_key || x.tournee_id) !== "NONE");
    if (realTourneeRows.length > 0) {
      afterRiderPass.push(...realTourneeRows);
    } else {
      afterRiderPass.push(list[0]);
    }
  }
  // Also collapse same (city, work_date, tournee_key !== 'NONE') where a real rider name exists alongside a placeholder like "N° Tournee : ..."
  const byDayTournee = new Map();
  const dedupedRows = [];
  for (const r of afterRiderPass) {
    const tKey = normalizeTourneeKey(r.tournee_key || r.tournee_id);
    if (tKey === "NONE") {
      dedupedRows.push(r);
      continue;
    }
    const dtKey = `${rowCityKey(r)}::${parseIsoOrNull(r.work_date) || r.work_date}::${tKey}`;
    if (!byDayTournee.has(dtKey)) byDayTournee.set(dtKey, []);
    byDayTournee.get(dtKey).push(r);
  }
  for (const list of byDayTournee.values()) {
    if (list.length <= 1) {
      dedupedRows.push(...list);
      continue;
    }
    const realNameRows = list.filter((x) => !isPlaceholderRiderName(x.rider_name || x.rider_key));
    dedupedRows.push(...(realNameRows.length > 0 ? realNameRows : [list[0]]));
  }
  rows = dedupedRows;

  const normSearch = (s) => String(s || "").replace(/\s+/g, " ").trim().toLowerCase();
  const pQ = normSearch(parcelQuery);
  if (!pQ) return rows;

  return rows.filter((r) => {
    const list = Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels : [];
    return list.some((p) => {
      const hay = normSearch(`${p.colis || ""} ${p.statut || ""} ${p.raisonAnnulation || ""}`);
      return hay.includes(pQ);
    });
  });
}

export function mapMarjaneRowsToDeliveryBoys(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => ({
    name: r.rider_name,
    tourneeId: r.tournee_id || null,
    totalColis: Number(r.total_colis) || 0,
    livree: Number(r.livree) || 0,
    nonLivree: Number(r.non_livree) || 0,
    ajourne: Number(r.ajourne) || 0,
    annule: Number(r.annule) || 0,
    retourRecupere: Number(r.retour_recupere) || 0,
    retourNonRecupere: Number(r.retour_non_recupere) || 0,
    workDate: r.work_date,
    nonDeliveredParcels: Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels : [],
    timestamp: r.updated_at || new Date().toISOString(),
  }));
}

export function mapMarjaneRowsToNonDeliveredMap(rows) {
  const list = Array.isArray(rows) ? [...rows] : [];
  list.sort((a, b) => {
    const da = parseIsoOrNull(a?.work_date) || "";
    const db = parseIsoOrNull(b?.work_date) || "";
    if (da !== db) return da.localeCompare(db);
    return String(a?.rider_name || "").localeCompare(String(b?.rider_name || ""));
  });

  const byRider = new Map();
  for (const r of list) {
    const riderName = String(r.rider_name || "Livreur").replace(/\s+/g, " ").trim();
    const rKey = normalizeRiderKey(r.rider_key || riderName);
    if (!rKey) continue;

    if (!byRider.has(rKey)) {
      byRider.set(rKey, {
        livreur: riderName,
        tourneeIds: new Set(),
        dates: new Set(),
        deliveredCount: 0,
        totalCount: 0,
        retourNonRecupere: 0,
        lastUpdated: "",
        parcels: [],
      });
    }

    const agg = byRider.get(rKey);
    const iso = parseIsoOrNull(r.work_date) || "";
    const fr = isoToFr(iso);
    const tid = r.tournee_id && r.tournee_id !== "N/A" ? String(r.tournee_id).trim() : "";

    if (iso) agg.dates.add(iso);
    if (tid) agg.tourneeIds.add(tid);
    agg.deliveredCount += Number(r.livree) || 0;
    agg.totalCount += Number(r.total_colis) || 0;
    agg.retourNonRecupere += Number(r.retour_non_recupere) || 0;
    if (r.updated_at && (!agg.lastUpdated || r.updated_at > agg.lastUpdated)) {
      agg.lastUpdated = r.updated_at;
    }

    const parcels = Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels : [];
    for (const p of parcels) {
      agg.parcels.push({
        date: p.date || fr,
        dateIso: iso,
        colis: p.colis,
        statut: p.statut || (p.category === "annule" ? "Annulé" : "Ajourné"),
        raisonAnnulation: p.raisonAnnulation || "",
        client: p.client || "",
        telephone: p.telephone || "",
        adresse: p.adresse || "",
        prix: p.prix || "",
        tourneeId: p.tourneeId || tid || "N/A",
        livreur: p.livreur || riderName,
      });
    }
  }

  const out = {};
  for (const agg of byRider.values()) {
    if (agg.parcels.length === 0) continue;
    const datesSorted = Array.from(agg.dates).sort();
    const isMultiDate = datesSorted.length > 1;
    const tourneeList = Array.from(agg.tourneeIds);
    const displayDate =
      datesSorted.length === 1
        ? isoToFr(datesSorted[0])
        : datesSorted.length > 1
          ? `${isoToFr(datesSorted[0])} au ${isoToFr(datesSorted[datesSorted.length - 1])}`
          : "";

    out[agg.livreur] = {
      livreur: agg.livreur,
      tourneeId: tourneeList.length > 0 ? tourneeList.join(", ") : "N/A",
      date: displayDate,
      dateIso: datesSorted.length === 1 ? datesSorted[0] : "",
      dates: datesSorted,
      isMultiDate,
      deliveredCount: agg.deliveredCount,
      totalCount: agg.totalCount,
      retourNonRecupere: agg.retourNonRecupere,
      lastUpdated: agg.lastUpdated || new Date().toISOString(),
      parcels: agg.parcels,
    };
  }
  return out;
}

export async function fetchDayArchiveFromSupabase(dateIso, { city = "" } = {}) {
  const targetIso = parseIsoOrNull(dateIso);
  if (!targetIso) return { found: false };
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) return { found: false, skipped: true };

  const targetCity = HUB_LOCKED ? DEFAULT_CITY : normalizeCity(city || cfg.city || DEFAULT_CITY);
  const rows = await searchMarjaneInSupabase({ city: targetCity, dateFrom: targetIso, dateTo: targetIso, limit: 200 });
  if (rows.length === 0) return { found: false };

  return {
    found: true,
    dateIso: targetIso,
    city: targetCity,
    rows,
    deliveryBoys: mapMarjaneRowsToDeliveryBoys(rows),
    nonDeliveredMap: mapMarjaneRowsToNonDeliveredMap(rows),
  };
}

export async function deduplicateMarjaneInSupabase() {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) {
    return { ok: false, skipped: true, reason: "unconfigured", message: "Configurez Supabase d'abord." };
  }

  const hasCityCol = await hasMarjaneCityColumn(cfg);
  const rowCity = (r) =>
    normalizeCity(r.city || detectCityFromParcels(r.non_delivered_parcels, cfg.city || DEFAULT_CITY));

  const rows = [];
  let offset = 0;
  const pageSize = 1000;
  for (let page = 0; page < 10; page++) {
    const p = new URLSearchParams();
    p.set(
      "select",
      `id,${hasCityCol ? "city," : ""}work_date,rider_name,rider_key,tournee_id,tournee_key,total_colis,livree,non_livree,ajourne,annule,retour_recupere,retour_non_recupere,delivery_rate,non_delivered_parcels,updated_at`
    );
    if (HUB_LOCKED && hasCityCol) {
      p.append("city", `eq.${DEFAULT_CITY}`);
    }
    p.set("order", "work_date.asc,updated_at.desc");
    p.set("limit", String(pageSize));
    if (offset > 0) p.set("offset", String(offset));
    const chunk = await supabaseRequest(cfg, `${SUPABASE_TABLE}?${p.toString()}`, { method: "GET" });
    const list = Array.isArray(chunk) ? chunk : [];
    for (const item of list) {
      if (HUB_LOCKED && hasCityCol && item.city && normalizeCity(item.city) !== DEFAULT_CITY) continue;
      rows.push(item);
    }
    if (list.length < pageSize) break;
    offset += list.length;
  }

  const rowScore = (r) => {
    const realNameBonus = !isPlaceholderRiderName(r.rider_name || r.rider_key) ? 100000 : 0;
    const tReal = normalizeTourneeKey(r.tournee_key || r.tournee_id) !== "NONE" ? 10000 : 0;
    const pLen = Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels.length : 0;
    return realNameBonus + tReal + pLen * 50 + (Number(r.total_colis) || 0) + (Number(r.livree) || 0) + (Number(r.ajourne) || 0) + (Number(r.annule) || 0);
  };

  const buildRowPatchQuery = (r) => {
    const p = new URLSearchParams();
    if (r.id !== undefined && r.id !== null) {
      p.append("id", `eq.${r.id}`);
    } else {
      p.append("work_date", `eq.${parseIsoOrNull(r.work_date) || r.work_date}`);
      p.append("rider_key", `eq.${normalizeRiderKey(r.rider_key || r.rider_name)}`);
      p.append("tournee_key", `eq.${normalizeTourneeKey(r.tournee_key || r.tournee_id)}`);
    }
    return p.toString();
  };

  const mergeWinnerFields = (winner, allInGroup, forceWinnerDateIso = null) => {
    const targetIso = forceWinnerDateIso || parseIsoOrNull(winner.work_date) || winner.work_date;
    const targetTid = winner.tournee_id || (winner.tournee_key !== "NONE" ? winner.tournee_key : null);
    const wCity = rowCity(winner);

    let maxTotal = Number(winner.total_colis) || 0;
    let maxLivree = Number(winner.livree) || 0;
    let maxRetRec = Number(winner.retour_recupere) || 0;
    let maxRetNon = Number(winner.retour_non_recupere) || 0;

    const parcelsByCode = new Map();
    const ingestParcels = (list) => {
      const cleaned = cleanParcelsArray(list || [], targetIso, targetTid, wCity);
      for (const cp of cleaned) {
        if (!cp?.colis) continue;
        const k = cp.colis.toUpperCase();
        const prev = parcelsByCode.get(k) || {};
        parcelsByCode.set(k, {
          ...prev,
          ...cp,
          client: cp.client || prev.client || "",
          telephone: cp.telephone || prev.telephone || "",
          prix: cp.prix || prev.prix || "",
          adresse: cp.adresse || prev.adresse || "",
          raisonAnnulation: cp.raisonAnnulation || prev.raisonAnnulation || "",
        });
      }
    };

    ingestParcels(winner.non_delivered_parcels);
    for (const r of allInGroup) {
      if (r === winner) continue;
      maxTotal = Math.max(maxTotal, Number(r.total_colis) || 0);
      maxLivree = Math.max(maxLivree, Number(r.livree) || 0);
      maxRetRec = Math.max(maxRetRec, Number(r.retour_recupere) || 0);
      maxRetNon = Math.max(maxRetNon, Number(r.retour_non_recupere) || 0);
      ingestParcels(r.non_delivered_parcels);
    }

    const mergedParcels = Array.from(parcelsByCode.values());
    let aj = Number(winner.ajourne) || 0;
    let an = Number(winner.annule) || 0;
    if (mergedParcels.length > 0) {
      aj = 0;
      an = 0;
      mergedParcels.forEach((p) => {
        if (p.category === "annule") an++;
        else aj++;
      });
    } else {
      for (const r of allInGroup) {
        aj = Math.max(aj, Number(r.ajourne) || 0);
        an = Math.max(an, Number(r.annule) || 0);
      }
    }
    const rawMaxNonLiv = Math.max(
      Number(winner.non_livree) || 0,
      ...allInGroup.map((r) => Number(r.non_livree) || 0)
    );
    const maxNonLiv = rawMaxNonLiv > 0 ? rawMaxNonLiv : Math.max(mergedParcels.length, aj + an);
    if (maxTotal > 0 && rawMaxNonLiv > 0 && maxLivree + rawMaxNonLiv > maxTotal) {
      maxLivree = Math.max(0, maxTotal - rawMaxNonLiv);
    }
    const rate = maxTotal > 0 ? Number(((maxLivree / maxTotal) * 100).toFixed(2)) : 0;

    return {
      total_colis: maxTotal,
      livree: maxLivree,
      non_livree: maxNonLiv,
      ajourne: aj,
      annule: an,
      retour_recupere: maxRetRec,
      retour_non_recupere: maxRetNon,
      delivery_rate: rate,
      non_delivered_parcels: mergedParcels,
      updated_at: new Date().toISOString(),
    };
  };

  let deletedDuplicates = 0;
  let mergedGroups = 0;
  const deletedKeys = new Set();
  const rowIdentity = (r) =>
    r.id !== undefined && r.id !== null
      ? `id:${r.id}`
      : `${rowCity(r)}::${parseIsoOrNull(r.work_date)}::${normalizeRiderKey(r.rider_key || r.rider_name)}::${normalizeTourneeKey(r.tournee_key || r.tournee_id)}`;

  // Pass 0: Collapse same-day identical tournee_key rows across different rider_keys within the same city
  const byDayTournee = new Map();
  const rowsAfterPass0 = [];
  for (const r of rows) {
    const wIso = parseIsoOrNull(r.work_date) || r.work_date;
    const tKey = normalizeTourneeKey(r.tournee_key || r.tournee_id);
    if (!wIso || tKey === "NONE") {
      rowsAfterPass0.push(r);
      continue;
    }
    const gKey = `${rowCity(r)}::${wIso}::${tKey}`;
    if (!byDayTournee.has(gKey)) byDayTournee.set(gKey, []);
    byDayTournee.get(gKey).push(r);
  }
  for (const group of byDayTournee.values()) {
    if (group.length <= 1) {
      rowsAfterPass0.push(...group);
      continue;
    }
    const sorted = [...group].sort((a, b) => rowScore(b) - rowScore(a));
    const winner = sorted[0];
    const patchData = mergeWinnerFields(winner, sorted);
    await supabaseRequest(cfg, `${SUPABASE_TABLE}?${buildRowPatchQuery(winner)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(patchData),
    });
    rowsAfterPass0.push({ ...winner, ...patchData });

    for (let i = 1; i < sorted.length; i++) {
      const loser = sorted[i];
      await supabaseRequest(cfg, `${SUPABASE_TABLE}?${buildRowPatchQuery(loser)}`, {
        method: "DELETE",
        headers: { Prefer: "return=minimal" },
      });
      deletedKeys.add(rowIdentity(loser));
      deletedDuplicates++;
    }
    mergedGroups++;
  }

  // Pass 1: Collapse same-day rider duplicates within the same city (e.g. 'NONE' vs real tournee_id, or multiple teammate inserts)
  const byDayRider = new Map();
  for (const r of rowsAfterPass0) {
    if (deletedKeys.has(rowIdentity(r))) continue;
    const wIso = parseIsoOrNull(r.work_date) || r.work_date;
    const rk = normalizeRiderKey(r.rider_key || r.rider_name);
    if (!wIso || !rk) continue;
    const gKey = `${rowCity(r)}::${wIso}::${rk}`;
    if (!byDayRider.has(gKey)) byDayRider.set(gKey, []);
    byDayRider.get(gKey).push(r);
  }

  const survivors = [];
  for (const group of byDayRider.values()) {
    if (group.length <= 1) {
      survivors.push(...group);
      continue;
    }
    const sorted = [...group].sort((a, b) => rowScore(b) - rowScore(a));
    const winner = sorted[0];
    const patchData = mergeWinnerFields(winner, sorted);
    await supabaseRequest(cfg, `${SUPABASE_TABLE}?${buildRowPatchQuery(winner)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(patchData),
    });
    const updatedWinner = { ...winner, ...patchData };
    survivors.push(updatedWinner);

    for (let i = 1; i < sorted.length; i++) {
      const loser = sorted[i];
      await supabaseRequest(cfg, `${SUPABASE_TABLE}?${buildRowPatchQuery(loser)}`, {
        method: "DELETE",
        headers: { Prefer: "return=minimal" },
      });
      deletedKeys.add(rowIdentity(loser));
      deletedDuplicates++;
    }
    mergedGroups++;
  }

  // Pass 2: Collapse cross-day identical tournee_id leaks within the same city
  const byRiderTournee = new Map();
  for (const r of survivors) {
    if (deletedKeys.has(rowIdentity(r))) continue;
    const rk = normalizeRiderKey(r.rider_key || r.rider_name);
    const tk = normalizeTourneeKey(r.tournee_key || r.tournee_id);
    if (!rk || !tk || tk === "NONE") continue;
    const k = `${rowCity(r)}::${rk}::${tk}`;
    if (!byRiderTournee.has(k)) byRiderTournee.set(k, []);
    byRiderTournee.get(k).push(r);
  }

  for (const group of byRiderTournee.values()) {
    if (group.length <= 1) continue;
    // Check if counts are identical across dates OR parcels point to one clear date
    const first = group[0];
    const sameCounts = group.every(
      (x) =>
        Number(x.total_colis) === Number(first.total_colis) &&
        Number(x.livree) === Number(first.livree) &&
        Number(x.non_livree) === Number(first.non_livree)
    );
    const explicitParcelIsoCounts = new Map();
    group.forEach((x) => {
      (Array.isArray(x.non_delivered_parcels) ? x.non_delivered_parcels : []).forEach((p) => {
        const pi = parseIsoOrNull(p?.dateIso || p?.date);
        if (pi) explicitParcelIsoCounts.set(pi, (explicitParcelIsoCounts.get(pi) || 0) + 1);
      });
    });
    if (!sameCounts && explicitParcelIsoCounts.size !== 1) continue;

    let preferredIso = Array.from(explicitParcelIsoCounts.keys())[0] || null;
    const sorted = [...group].sort((a, b) => {
      const aMatch = preferredIso && parseIsoOrNull(a.work_date) === preferredIso ? 1 : 0;
      const bMatch = preferredIso && parseIsoOrNull(b.work_date) === preferredIso ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;
      // Otherwise prefer earliest date (original tournee day before leak on next day)
      const da = parseIsoOrNull(a.work_date) || "";
      const db = parseIsoOrNull(b.work_date) || "";
      if (da !== db) return da.localeCompare(db);
      return rowScore(b) - rowScore(a);
    });

    const winner = sorted[0];
    const winIso = parseIsoOrNull(winner.work_date) || winner.work_date;
    const patchData = mergeWinnerFields(winner, sorted, winIso);
    await supabaseRequest(cfg, `${SUPABASE_TABLE}?${buildRowPatchQuery(winner)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(patchData),
    });
    const winIdx = survivors.indexOf(winner);
    if (winIdx !== -1) survivors[winIdx] = { ...winner, ...patchData };

    for (let i = 1; i < sorted.length; i++) {
      const loser = sorted[i];
      await supabaseRequest(cfg, `${SUPABASE_TABLE}?${buildRowPatchQuery(loser)}`, {
        method: "DELETE",
        headers: { Prefer: "return=minimal" },
      });
      deletedKeys.add(rowIdentity(loser));
      deletedDuplicates++;
    }
    mergedGroups++;
  }

  // Use post-merge survivors for Pass 3 so rows merged in Pass 0/1/2 don't wait for a second run
  const activeRows = survivors.filter((r) => !deletedKeys.has(rowIdentity(r)));

  // Build cross-row known parcel info index (client, phone, price, clean address) so duplicate codes
  // AND same-order root siblings (client/phone/address only, never price) propagate everywhere
  const getOrderRootKey = (colis) => {
    const m = String(colis || "").trim().toUpperCase().match(/^((?:GOF|GMH|GMK|GFS|GTG|GRB)\d{9})/);
    return m ? m[1] : "";
  };
  const globalKnownByCode = new Map();
  const globalKnownByOrderRoot = new Map();
  for (const r of activeRows) {
    if (deletedKeys.has(rowIdentity(r))) continue;
    const rawParcels = Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels : [];
    for (const p of rawParcels) {
      if (!p || !p.colis) continue;
      const base = String(p.colis).trim().toUpperCase().replace(/A$/, "");
      if (!base) continue;
      const cl = String(p.client || "").trim();
      const ph = cleanPhoneNumber(p.telephone);
      const pr = String(p.prix || "").trim();
      const ad = cleanAddressValue(p.adresse);
      if (!cl && !ph && !pr && !ad) continue;
      const prev = globalKnownByCode.get(base) || {};
      globalKnownByCode.set(base, {
        client: prev.client || cl,
        telephone: prev.telephone || ph,
        prix: prev.prix || pr,
        adresse: prev.adresse || ad,
      });
      const rootKey = getOrderRootKey(p.colis);
      if (rootKey && (cl || ph || ad)) {
        const prevRoot = globalKnownByOrderRoot.get(rootKey) || {};
        globalKnownByOrderRoot.set(rootKey, {
          client: prevRoot.client || cl,
          telephone: prevRoot.telephone || ph,
          adresse: prevRoot.adresse || ad,
        });
      }
    }
  }

  // Pass 3: Delete any remaining orphan placeholder rows ("N° Tournee : ...") that had no real rider match,
  // repair livree + non_livree > total_colis, retag city, clean corrupted phone/address values,
  // and propagate known client/phone/price across duplicate parcel codes in marjane
  let repairedRows = 0;
  for (const r of activeRows) {
    if (deletedKeys.has(rowIdentity(r))) continue;
    if (isPlaceholderRiderName(r.rider_name || r.rider_key)) {
      await supabaseRequest(cfg, `${SUPABASE_TABLE}?${buildRowPatchQuery(r)}`, {
        method: "DELETE",
        headers: { Prefer: "return=minimal" },
      });
      deletedKeys.add(rowIdentity(r));
      deletedDuplicates++;
      continue;
    }
    const tC = Number(r.total_colis) || 0;
    const rawNonLiv = Number(r.non_livree) || 0;
    const lC = Number(r.livree) || 0;
    const detectedParcelCity = detectCityFromParcels(r.non_delivered_parcels, "");
    const needsCityFix = hasCityCol && detectedParcelCity && normalizeCity(r.city, { fallback: "" }) !== detectedParcelCity;
    const needsCountFix = tC > 0 && rawNonLiv > 0 && lC + rawNonLiv > tC;
    const rawParcels = Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels : [];
    let parcelsChanged = false;
    const fixedParcels = rawParcels.map((p) => {
      if (!p || !p.colis) return p;
      const base = String(p.colis).trim().toUpperCase().replace(/A$/, "");
      const known = globalKnownByCode.get(base) || {};
      const rootKnown = globalKnownByOrderRoot.get(getOrderRootKey(p.colis)) || {};
      const nextTel = cleanPhoneNumber(p.telephone) || known.telephone || rootKnown.telephone || "";
      const nextAddr = cleanAddressValue(p.adresse) || known.adresse || rootKnown.adresse || "";
      const nextClient = String(p.client || "").trim() || known.client || rootKnown.client || "";
      const nextPrix = String(p.prix || "").trim() || known.prix || "";
      if (
        nextTel !== String(p.telephone || "") ||
        nextAddr !== String(p.adresse || "") ||
        nextClient !== String(p.client || "") ||
        nextPrix !== String(p.prix || "")
      ) {
        parcelsChanged = true;
        return {
          ...p,
          client: nextClient,
          telephone: nextTel,
          prix: nextPrix,
          adresse: nextAddr,
        };
      }
      return p;
    });

    if (needsCountFix || needsCityFix || parcelsChanged) {
      const patchPayload = { updated_at: new Date().toISOString() };
      if (needsCountFix) {
        const fixedLivree = Math.max(0, tC - rawNonLiv);
        patchPayload.livree = fixedLivree;
        patchPayload.non_livree = rawNonLiv;
        patchPayload.delivery_rate = Number(((fixedLivree / tC) * 100).toFixed(2));
      }
      if (needsCityFix) {
        patchPayload.city = detectedParcelCity;
      }
      if (parcelsChanged) {
        patchPayload.non_delivered_parcels = fixedParcels;
      }
      await supabaseRequest(cfg, `${SUPABASE_TABLE}?${buildRowPatchQuery(r)}`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(patchPayload),
      });
      repairedRows++;
    }
  }

  return {
    ok: true,
    scannedRows: rows.length,
    mergedGroups,
    deletedDuplicates,
    repairedRows,
  };
}
