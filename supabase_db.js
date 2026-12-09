// Unified Supabase PostgREST client for GoFleet Enhancer ("marjane" table, MV3 ES module)

export const SUPABASE_TABLE = "marjane";

export const SUPABASE_CONFIG_KEYS = {
  url: "gofleet_supabase_url",
  key: "gofleet_supabase_anon_key",
  autoSync: "gofleet_supabase_auto_sync",
};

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

function cleanParcelsArray(parcels, targetIso, targetTourneeId) {
  const list = Array.isArray(parcels) ? parcels : [];
  const tKey = normalizeTourneeKey(targetTourneeId);
  const frDate = isoToFr(targetIso);
  const seen = new Map();

  for (const p of list) {
    if (!p || !p.colis) continue;
    const code = String(p.colis).trim().toUpperCase();
    if (!code || code.startsWith("RET")) continue;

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
      telephone: String(p.telephone || "").trim(),
      adresse: String(p.adresse || "").trim(),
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
            geminiApiKey: String(json.GEMINI_API_KEY || json.geminiApiKey || "").trim(),
          };
        }
      }
    }
  } catch (_) {}
  return { url: "", key: "", autoSync: true, geminiApiKey: "" };
}

export async function getSupabaseConfig() {
  const [envCfg, res] = await Promise.all([
    getLocalEnvConfig(),
    chrome.storage.local.get({
      [SUPABASE_CONFIG_KEYS.url]: "",
      [SUPABASE_CONFIG_KEYS.key]: "",
      [SUPABASE_CONFIG_KEYS.autoSync]: null,
    }),
  ]);

  const envReady = Boolean(envCfg.url && envCfg.key);
  const storedAuto = res[SUPABASE_CONFIG_KEYS.autoSync];
  if (envReady) {
    return {
      url: envCfg.url,
      key: envCfg.key,
      autoSync: typeof storedAuto === "boolean" ? storedAuto : envCfg.autoSync !== false,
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
    source: sUrl && sKey ? "storage" : "none",
    envConfigured: false,
    geminiApiKey: envCfg.geminiApiKey || "",
    geminiFromEnv: Boolean(envCfg.geminiApiKey),
  };
}

export async function saveSupabaseConfig({ url, key, autoSync } = {}) {
  const envCfg = await getLocalEnvConfig();
  if (envCfg.url && envCfg.key) {
    await chrome.storage.local.set({
      [SUPABASE_CONFIG_KEYS.autoSync]: autoSync !== false,
    });
    return {
      url: envCfg.url,
      key: envCfg.key,
      autoSync: autoSync !== false,
      source: "env",
      envConfigured: true,
    };
  }

  const cleanUrl = normalizeSupabaseUrl(url);
  const cleanKey = String(key || "").trim();
  await chrome.storage.local.set({
    [SUPABASE_CONFIG_KEYS.url]: cleanUrl,
    [SUPABASE_CONFIG_KEYS.key]: cleanKey,
    [SUPABASE_CONFIG_KEYS.autoSync]: autoSync !== false,
  });
  return {
    url: cleanUrl,
    key: cleanKey,
    autoSync: autoSync !== false,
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
    return { ok: true, message: "Connexion réussie ! Table 'marjane' prête." };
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

export function buildMarjaneRows(workDate, deliveryBoys, ridersMap = null) {
  const isoDate = parseIsoOrNull(workDate);
  if (!isoDate || !Array.isArray(deliveryBoys)) return [];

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
    const livree = Number(boy.livree) || 0;
    const nonLivree = Number(boy.nonLivree) || 0;

    let ajourne = nonLivree === 0 ? 0 : Number(boy.ajourne) || 0;
    let annule = nonLivree === 0 ? 0 : Number(boy.annule) || 0;

    const row = {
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
            ? cleanParcelsArray(ndMatch.parcels || [], isoDate, boy.tourneeId)
            : [];

      if (parcels.length > 0) {
        let a = 0;
        let c = 0;
        parcels.forEach((p) => {
          if (p.category === "annule") c++;
          else a++;
        });
        row.ajourne = a;
        row.annule = c;
      }
      row.non_delivered_parcels = parcels;
    }

    deduped.set(`${isoDate}::${riderKey}::${tKey}`, row);
  }

  return Array.from(deduped.values());
}

export async function saveRidersDayToSupabase(workDate, deliveryBoys, { ridersMap = null, requireAutoSync = true } = {}) {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) return { ok: false, skipped: true, reason: "unconfigured" };
  if (requireAutoSync && !cfg.autoSync) return { ok: false, skipped: true, reason: "autosync_disabled" };

  const rows = buildMarjaneRows(workDate, deliveryBoys, ridersMap);
  if (rows.length === 0) return { ok: true, count: 0 };

  await supabaseRequest(cfg, `${SUPABASE_TABLE}?on_conflict=work_date,rider_key,tournee_key`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows),
  });

  const parcelCount = rows.reduce(
    (s, r) => s + (Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels.length : 0),
    0
  );
  return { ok: true, count: rows.length, parcelCount, workDate: rows[0].work_date };
}

export async function saveNonDeliveredToSupabase(workDate, ridersMap, { requireAutoSync = true } = {}) {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) return { ok: false, skipped: true, reason: "unconfigured" };
  if (requireAutoSync && !cfg.autoSync) return { ok: false, skipped: true, reason: "autosync_disabled" };

  const fallbackIso = parseIsoOrNull(workDate);
  let updatedCount = 0;
  let parcelCount = 0;
  const nowIso = new Date().toISOString();

  for (const [keyName, entry] of Object.entries(ridersMap || {})) {
    if (!entry || typeof entry !== "object" || entry.fromCache) continue;
    const rIso = parseIsoOrNull(entry.dateIso || entry.date) || fallbackIso;
    const riderName = String(entry.livreur || keyName || "").replace(/\s+/g, " ").trim();
    const rKey = normalizeRiderKey(riderName);
    const tKey = normalizeTourneeKey(entry.tourneeId);
    if (!rIso || !rKey) continue;

    const cleanParcels = cleanParcelsArray(entry.parcels || [], rIso, entry.tourneeId);
    let a = 0;
    let c = 0;
    cleanParcels.forEach((p) => {
      if (p.category === "annule") c++;
      else a++;
    });

    const params = new URLSearchParams();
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

      await supabaseRequest(cfg, `${SUPABASE_TABLE}?on_conflict=work_date,rider_key,tournee_key`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify([
          {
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
          },
        ]),
      });
    }

    updatedCount++;
    parcelCount += cleanParcels.length;
  }

  return { ok: true, count: updatedCount, parcelCount };
}

export async function searchMarjaneInSupabase({ dateFrom = "", dateTo = "", riderQuery = "", tourneeQuery = "", parcelQuery = "", limit = 500 } = {}) {
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) {
    throw new Error("Configurez d'abord Supabase (URL + clé API).");
  }

  const params = new URLSearchParams();
  params.set(
    "select",
    "work_date,rider_name,rider_key,tournee_id,tournee_key,total_colis,livree,non_livree,ajourne,annule,retour_recupere,retour_non_recupere,delivery_rate,non_delivered_parcels,updated_at"
  );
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
  params.set("limit", String(limit));

  const rawRows = await supabaseRequest(cfg, `${SUPABASE_TABLE}?${params.toString()}`, { method: "GET" });
  const rows = Array.isArray(rawRows) ? rawRows : [];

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

export async function fetchDayArchiveFromSupabase(dateIso) {
  const targetIso = parseIsoOrNull(dateIso);
  if (!targetIso) return { found: false };
  const cfg = await getSupabaseConfig();
  if (!cfg.url || !cfg.key) return { found: false, skipped: true };

  const rows = await searchMarjaneInSupabase({ dateFrom: targetIso, dateTo: targetIso, limit: 200 });
  if (rows.length === 0) return { found: false };

  return {
    found: true,
    dateIso: targetIso,
    rows,
    deliveryBoys: mapMarjaneRowsToDeliveryBoys(rows),
    nonDeliveredMap: mapMarjaneRowsToNonDeliveredMap(rows),
  };
}
