import { HUB_META } from "./hub_meta.js";
import {
  getSupabaseConfig,
  saveSupabaseConfig,
  testSupabaseConnection,
  saveRidersDayToSupabase,
  saveNonDeliveredToSupabase,
  searchMarjaneInSupabase,
  deduplicateMarjaneInSupabase,
  fetchDayArchiveFromSupabase,
  mapMarjaneRowsToDeliveryBoys,
  mapMarjaneRowsToNonDeliveredMap,
  isParcelCodeAllowedForHub,
} from "./supabase_db.js";
import {
  checkForExtensionUpdate,
  getStoredUpdateState,
  downloadExtensionUpdateZip,
  acknowledgeUpdateAndReload,
} from "./updater.js";

let expeditionData = [];

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "EXPEDITIONS_DATA") {
    expeditionData = message.data;
  }

  if (message.type === "GET_EXPEDITIONS") {
    sendResponse({ data: expeditionData });
  }
});

// Track current tab ID for data extraction
let currentTabId = null;

// Listen for tab updates
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (
    changeInfo.status === "complete" &&
    tab.url &&
    tab.url.toLowerCase().includes("traitementlivreurexcute")
  ) {
    currentTabId = tabId;
  }
});

function localTodayIso() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function parseIsoDateOrNull(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const s = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const frMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (frMatch) return `${frMatch[3]}-${frMatch[2]}-${frMatch[1]}`;
  return null;
}

function isoToFrDate(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

chrome.runtime.onMessage.addListener((request, sender) => {
  if (request.action === "storeRefusedColis") {
    chrome.storage.local.get({ refusedColis: [] }, (result) => {
      const filteredData = request.data.filter(
        (item) => item.colis && isParcelCodeAllowedForHub(item.colis, HUB_META?.city)
      );

      const existingColisNumbers = new Set(
        result.refusedColis.map((item) => item.colis)
      );
      const uniqueNewData = filteredData.filter(
        (item) => !existingColisNumbers.has(item.colis)
      );

      if (uniqueNewData.length > 0) {
        const updatedData = [...result.refusedColis, ...uniqueNewData];
        chrome.storage.local.set({ refusedColis: updatedData });
      }
    });
  }

  if (request.action === "storeNonDeliveredParcels" && request.data) {
    chrome.storage.local.get(
      { gofleet_non_delivered_by_rider: {}, gofleet_non_delivered_history: {}, caissier_history: {} },
      (result) => {
        const currentMap = result.gofleet_non_delivered_by_rider || {};
        const historyMap = result.gofleet_non_delivered_history || {};
        const caissierHistory = result.caissier_history || {};
        const { livreur, tourneeId, date, parcels } = request.data;
        if (!livreur || !Array.isArray(parcels)) return;

        let dateIso = parseIsoDateOrNull(date);
        const tidStr = tourneeId && tourneeId !== "N/A" ? String(tourneeId).trim() : "";
        if (!dateIso && tidStr) {
          for (const [dKey, hVal] of Object.entries(caissierHistory)) {
            const boys = hVal?.deliveryBoys || [];
            if (boys.some((b) => b?.tourneeId && String(b.tourneeId).trim() === tidStr)) {
              dateIso = parseIsoDateOrNull(dKey) || dateIso;
              break;
            }
          }
        }
        if (!dateIso) dateIso = localTodayIso();
        const dateFr = isoToFrDate(dateIso) || date || "";

        const mergeRider = (existingEntry) => {
          const exIso = parseIsoDateOrNull(existingEntry?.dateIso || existingEntry?.date);
          const exTid = existingEntry?.tourneeId && existingEntry.tourneeId !== "N/A"
            ? String(existingEntry.tourneeId).trim()
            : "";
          const sameContext =
            existingEntry &&
            (!exIso || exIso === dateIso) &&
            (!tidStr || !exTid || tidStr === exTid);

          const baseData = sameContext
            ? existingEntry
            : { livreur, tourneeId: tidStr || "N/A", date: dateFr, parcels: [] };

          const parcelsMap = new Map();
          (baseData.parcels || []).forEach((p) => {
            if (!p || !p.colis) return;
            const pIso = parseIsoDateOrNull(p.date);
            if (pIso && pIso !== dateIso) return;
            const pTid = p.tourneeId && p.tourneeId !== "N/A" ? String(p.tourneeId).trim() : "";
            if (tidStr && pTid && pTid !== tidStr) return;
            parcelsMap.set(p.colis.toUpperCase(), p);
          });
          parcels.forEach((p) => {
            if (!p || !p.colis) return;
            if (!isParcelCodeAllowedForHub(p.colis, HUB_META?.city)) return;
            const pIso = parseIsoDateOrNull(p.date);
            if (pIso && pIso !== dateIso) return; // Never re-stamp another day's parcel onto dateIso
            const pTid = p.tourneeId && p.tourneeId !== "N/A" ? String(p.tourneeId).trim() : "";
            if (tidStr && pTid && pTid !== tidStr) return;
            const key = p.colis.toUpperCase();
            parcelsMap.set(key, {
              ...parcelsMap.get(key),
              ...p,
              date: pIso === dateIso ? p.date : dateFr,
              tourneeId: pTid || tidStr || "N/A",
            });
          });
          return {
            livreur,
            tourneeId: tidStr || baseData.tourneeId || "N/A",
            date: dateFr,
            dateIso,
            lastUpdated: new Date().toISOString(),
            parcels: Array.from(parcelsMap.values()),
          };
        };

        const exGlobal = currentMap[livreur];
        const exGlobalIso = parseIsoDateOrNull(exGlobal?.dateIso || exGlobal?.date);
        if (!exGlobalIso || dateIso >= exGlobalIso) {
          currentMap[livreur] = mergeRider(exGlobal);
        }
        const dayMap = historyMap[dateIso] || {};
        dayMap[livreur] = mergeRider(dayMap[livreur]);
        historyMap[dateIso] = dayMap;

        chrome.storage.local.set({
          gofleet_non_delivered_by_rider: currentMap,
          gofleet_non_delivered_history: historyMap,
        });

        saveNonDeliveredToSupabase(dateIso, { [livreur]: dayMap[livreur] }, { requireAutoSync: true }).catch(() => {});
      }
    );
  }
});

const SUPABASE_SYNC_SIGNATURES_KEY = "gofleet_supabase_synced_signatures";

function buildArchiveDateSignature(boys, ndMap) {
  const safeBoys = Array.isArray(boys)
    ? boys.map((b) => ({
        name: b?.name || "",
        tourneeId: b?.tourneeId || "",
        totalColis: Number(b?.totalColis) || 0,
        livree: Number(b?.livree) || 0,
        nonLivree: Number(b?.nonLivree) || 0,
        ajourne: Number(b?.ajourne) || 0,
        annule: Number(b?.annule) || 0,
        retourRecupere: Number(b?.retourRecupere) || 0,
        retourNonRecupere: Number(b?.retourNonRecupere) || 0,
      }))
    : [];
  const safeNd = {};
  if (ndMap && typeof ndMap === "object") {
    for (const [k, v] of Object.entries(ndMap).sort(([a], [b]) => a.localeCompare(b))) {
      if (!v || typeof v !== "object") continue;
      const parcels = Array.isArray(v.parcels)
        ? v.parcels.map((p) => `${p?.code || p?.colis || ""}|${p?.statut || ""}|${p?.edl || ""}|${p?.commentaire || p?.raisonAnnulation || ""}`)
        : [];
      safeNd[k] = {
        name: v.name || v.livreur || "",
        tourneeId: v.tourneeId || "",
        parcels,
      };
    }
  }
  return JSON.stringify({ boys: safeBoys, nd: safeNd });
}

let activeArchiveSyncPromise = null;

async function syncLocalArchiveToSupabase({ requireAutoSync = false, force = false, targetDates = null } = {}) {
  if (activeArchiveSyncPromise) {
    return activeArchiveSyncPromise;
  }

  activeArchiveSyncPromise = (async () => {
    try {
      const cfg = await getSupabaseConfig();
      if (!cfg.url || !cfg.key) {
        return { ok: false, skipped: true, reason: "no_config", message: "Configurez d'abord l'URL et la clé API Supabase." };
      }
      if (requireAutoSync && cfg.autoSync === false) {
        return { ok: false, skipped: true, reason: "autosync_disabled" };
      }

      const stored = await chrome.storage.local.get({
        caissier_history: {},
        gofleet_non_delivered_history: {},
        [SUPABASE_SYNC_SIGNATURES_KEY]: {},
      });
      const caissierHist = stored.caissier_history || {};
      const ndHist = stored.gofleet_non_delivered_history || {};
      const signatures = { ...(stored[SUPABASE_SYNC_SIGNATURES_KEY] || {}) };

      let dateKeys = Array.from(new Set([...Object.keys(caissierHist), ...Object.keys(ndHist)])).sort();
      if (Array.isArray(targetDates) && targetDates.length > 0) {
        const targetSet = new Set(targetDates.map((d) => parseIsoDateOrNull(d)).filter(Boolean));
        dateKeys = dateKeys.filter((d) => targetSet.has(parseIsoDateOrNull(d)));
      }

      let syncedDays = 0;
      let skippedDays = 0;
      let syncedRiders = 0;
      let syncedParcels = 0;
      let failedDays = 0;
      let signaturesDirty = false;

      for (const dKey of dateKeys) {
        const iso = parseIsoDateOrNull(dKey);
        if (!iso) continue;
        const boys = caissierHist[dKey]?.deliveryBoys || [];
        const ndMap = ndHist[dKey] || {};
        if (boys.length === 0 && Object.keys(ndMap).length === 0) continue;

        const sig = buildArchiveDateSignature(boys, ndMap);
        if (!force && signatures[iso] === sig) {
          skippedDays++;
          continue;
        }

        let touched = false;
        let hadError = false;

        if (boys.length > 0) {
          const rRes = await saveRidersDayToSupabase(iso, boys, {
            ridersMap: ndMap,
            requireAutoSync: false,
            forceOverwrite: Boolean(force),
          });
          if (rRes.ok) {
            if (rRes.skipped) {
              skippedDays++;
              if (rRes.reason === "already_saved_in_db") {
                signatures[iso] = sig;
                signaturesDirty = true;
              }
            } else {
              syncedRiders += rRes.count || 0;
              syncedParcels += rRes.parcelCount || 0;
              touched = true;
            }
          } else {
            hadError = true;
          }
        } else if (Object.keys(ndMap).length > 0) {
          const cleanNd = {};
          for (const [k, v] of Object.entries(ndMap)) {
            if (v && typeof v === "object") cleanNd[k] = { ...v, fromCache: false };
          }
          const pRes = await saveNonDeliveredToSupabase(iso, cleanNd, {
            requireAutoSync: false,
            forceOverwrite: Boolean(force),
          });
          if (pRes.ok) {
            if (pRes.count === 0 && (pRes.skippedAlreadySaved || 0) > 0) {
              skippedDays++;
              signatures[iso] = sig;
              signaturesDirty = true;
            } else {
              syncedRiders += pRes.count || 0;
              syncedParcels += pRes.parcelCount || 0;
              touched = true;
            }
          } else {
            hadError = true;
          }
        }

        if (touched && !hadError) {
          syncedDays++;
          signatures[iso] = sig;
          signaturesDirty = true;
        } else if (hadError) {
          failedDays++;
        }
      }

      if (signaturesDirty) {
        await chrome.storage.local.set({ [SUPABASE_SYNC_SIGNATURES_KEY]: signatures });
      }

      return { ok: true, syncedDays, skippedDays, syncedRiders, syncedParcels, failedDays };
    } finally {
      activeArchiveSyncPromise = null;
    }
  })();

  return activeArchiveSyncPromise;
}

// Async Supabase Database & Auto-Update Message Handlers (used by content.js, popup.js & dashboard.js)
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (
    !request ||
    typeof request.action !== "string" ||
    (!request.action.startsWith("db") && !request.action.startsWith("update"))
  ) {
    return false;
  }

  (async () => {
    try {
      switch (request.action) {
        case "dbGetConfig": {
          const cfg = await getSupabaseConfig();
          sendResponse({ ok: true, config: cfg, configured: !!(cfg.url && cfg.key) });
          return;
        }
        case "dbSaveAndTestConfig": {
          const nextCfg = request.config || {};
          await saveSupabaseConfig(nextCfg);
          const effectiveCfg = await getSupabaseConfig();
          const testRes = await testSupabaseConnection(effectiveCfg);
          let backfill = null;
          if (testRes.ok && effectiveCfg.autoSync !== false) {
            await ensureDbDeduplicatedOnce().catch(() => null);
            backfill = await syncLocalArchiveToSupabase({ requireAutoSync: true, force: false });
          }
          sendResponse({ ...testRes, saved: true, config: effectiveCfg, backfill });
          return;
        }
        case "dbTestConnection": {
          const testRes = await testSupabaseConnection(request.config || null);
          sendResponse(testRes);
          return;
        }
        case "dbSaveRidersDay": {
          const res = await saveRidersDayToSupabase(request.dateIso, request.deliveryBoys, {
            ridersMap: request.ridersMap || null,
            requireAutoSync: request.requireAutoSync !== false,
            city: request.city || "",
          });
          sendResponse(res);
          return;
        }
        case "dbSaveNonDelivered": {
          const res = await saveNonDeliveredToSupabase(request.dateIso, request.ridersMap, {
            requireAutoSync: request.requireAutoSync !== false,
            city: request.city || "",
          });
          sendResponse(res);
          return;
        }
        case "dbSetCity": {
          const curr = await getSupabaseConfig();
          const targetCity = HUB_META?.city || request.city;
          const saved = await saveSupabaseConfig({ ...curr, city: targetCity });
          sendResponse({ ok: true, config: saved });
          return;
        }
        case "dbSyncAllLocalHistory": {
          const syncRes = await syncLocalArchiveToSupabase({ requireAutoSync: false, force: true });
          sendResponse(syncRes);
          return;
        }
        case "dbAutoBackfillArchive": {
          const syncRes = await syncLocalArchiveToSupabase({ requireAutoSync: true, force: false });
          sendResponse(syncRes);
          return;
        }
        case "dbSyncDate": {
          const syncRes = await syncLocalArchiveToSupabase({
            requireAutoSync: true,
            force: false,
            targetDates: request.dateIso ? [request.dateIso] : null,
          });
          sendResponse(syncRes);
          return;
        }
        case "dbSearchRiders": {
          const rows = await searchMarjaneInSupabase(request.filters || {});
          const deliveryBoys = mapMarjaneRowsToDeliveryBoys(rows);
          const ridersMap = mapMarjaneRowsToNonDeliveredMap(rows);
          sendResponse({ ok: true, rows, deliveryBoys, ridersMap });
          return;
        }
        case "dbFetchNonDeliveredParcels": {
          const rows = await searchMarjaneInSupabase(request.filters || {});
          const ridersMap = mapMarjaneRowsToNonDeliveredMap(rows);
          const deliveryBoys = mapMarjaneRowsToDeliveryBoys(rows);
          sendResponse({ ok: true, rows, ridersMap, deliveryBoys });
          return;
        }
        case "dbDeduplicateMarjane": {
          const res = await deduplicateMarjaneInSupabase();
          if (res?.ok) {
            await chrome.storage.local.set({ gofleet_db_dedup_v8_done: true });
          }
          sendResponse(res);
          return;
        }
        case "dbFetchDayForCaissier": {
          const dateIso = parseIsoDateOrNull(request.dateIso);
          if (!dateIso) {
            sendResponse({ ok: true, found: false });
            return;
          }
          const arch = await fetchDayArchiveFromSupabase(dateIso, { city: request.city || "" });
          if (!arch.found) {
            sendResponse({ ok: true, found: false });
            return;
          }
          const existing = await chrome.storage.local.get({
            caissier_history: {},
            gofleet_non_delivered_history: {},
          });
          const nextCaissier = { ...(existing.caissier_history || {}) };
          if (arch.deliveryBoys.length > 0) {
            nextCaissier[dateIso] = {
              date: dateIso,
              updatedAt: new Date().toISOString(),
              deliveryBoys: arch.deliveryBoys,
              cardsHtml: nextCaissier[dateIso]?.cardsHtml || [],
              fromCloud: true,
            };
          }
          const nextNdHist = { ...(existing.gofleet_non_delivered_history || {}) };
          if (Object.keys(arch.nonDeliveredMap || {}).length > 0) {
            nextNdHist[dateIso] = {
              ...(nextNdHist[dateIso] || {}),
              ...arch.nonDeliveredMap,
            };
          }
          await chrome.storage.local.set({
            caissier_history: nextCaissier,
            gofleet_non_delivered_history: nextNdHist,
          });
          sendResponse({
            ok: true,
            found: true,
            dateIso,
            saved: nextCaissier[dateIso] || null,
            nonDeliveredMap: arch.nonDeliveredMap,
          });
          return;
        }
        case "dbLoadResultsIntoLocal": {
          const rows = Array.isArray(request.rows) ? request.rows : [];
          const boys =
            rows.length > 0
              ? mapMarjaneRowsToDeliveryBoys(rows)
              : Array.isArray(request.deliveryBoys)
                ? request.deliveryBoys
                : [];
          const existing = await chrome.storage.local.get({
            caissier_history: {},
            gofleet_non_delivered_history: {},
          });
          const nextCaissier = { ...(existing.caissier_history || {}) };
          const nextNdHist = { ...(existing.gofleet_non_delivered_history || {}) };

          const boysByDate = new Map();
          boys.forEach((b) => {
            const d = parseIsoDateOrNull(b.workDate);
            if (!d) return;
            if (!boysByDate.has(d)) boysByDate.set(d, []);
            boysByDate.get(d).push(b);
          });
          for (const [d, list] of boysByDate.entries()) {
            const existingDay = nextCaissier[d]?.deliveryBoys || [];
            const mergedMap = new Map();
            existingDay.forEach((b) => mergedMap.set(`${b.name.toLowerCase()}::${b.tourneeId || "NONE"}`, b));
            list.forEach((b) => mergedMap.set(`${b.name.toLowerCase()}::${b.tourneeId || "NONE"}`, b));
            nextCaissier[d] = {
              date: d,
              updatedAt: new Date().toISOString(),
              deliveryBoys: Array.from(mergedMap.values()),
              cardsHtml: nextCaissier[d]?.cardsHtml || [],
              fromCloud: true,
            };

            // Also rebuild nonDeliveredMap for date d from nonDeliveredParcels on rows
            const dayRows = rows.filter((r) => parseIsoDateOrNull(r.work_date) === d);
            if (dayRows.length > 0) {
              const dNdMap = mapMarjaneRowsToNonDeliveredMap(dayRows);
              if (Object.keys(dNdMap).length > 0) {
                nextNdHist[d] = { ...(nextNdHist[d] || {}), ...dNdMap };
              }
            }
          }

          await chrome.storage.local.set({
            caissier_history: nextCaissier,
            gofleet_non_delivered_history: nextNdHist,
          });
          sendResponse({ ok: true, restoredDates: Array.from(boysByDate.keys()).sort() });
          return;
        }
        case "updateGetStatus": {
          const state = await getStoredUpdateState();
          const localVersion = String(chrome.runtime?.getManifest?.()?.version || "1.2").trim();
          sendResponse({ ok: true, state: state || { ok: true, hasUpdate: false, localVersion, remoteVersion: localVersion } });
          return;
        }
        case "updateCheckNow": {
          const res = await checkForExtensionUpdate({ force: true, notify: false });
          sendResponse(res);
          return;
        }
        case "updateDownloadZip": {
          const res = await downloadExtensionUpdateZip();
          sendResponse(res);
          return;
        }
        case "updateReloadExtension": {
          const res = await acknowledgeUpdateAndReload();
          sendResponse(res);
          return;
        }
        default:
          sendResponse({ ok: false, message: `Action inconnue: ${request.action}` });
      }
    } catch (err) {
      sendResponse({ ok: false, message: err?.message || String(err) });
    }
  })();

  return true;
});

// One-time test data seed from test-seed-data.json when Mohammedia extension storage is empty
async function seedExtensionTestDataIfNeeded() {
  if (HUB_META?.city && HUB_META.city !== "mohammedia") return false;
  try {
    const existing = await chrome.storage.local.get({
      gofleet_test_seed_20261125_v2_done: false,
      deliveryBoys: [],
      deliveryBoysDate: "",
      caissier_history: {},
      gofleet_non_delivered_by_rider: {},
      gofleet_non_delivered_history: {},
    });
    if (existing.gofleet_test_seed_20261125_v2_done) return false;

    const resp = await fetch(chrome.runtime.getURL("test-seed-data.json"));
    if (!resp.ok) return false;
    const seed = await resp.json();
    if (!seed || !Array.isArray(seed.deliveryBoys) || !seed.nonDeliveredMap) return false;

    const mergedByRider = {
      ...seed.nonDeliveredMap,
      ...(existing.gofleet_non_delivered_by_rider || {}),
    };
    const nextNdHistory = { ...(existing.gofleet_non_delivered_history || {}) };
    nextNdHistory["2026-11-25"] = {
      ...(nextNdHistory["2026-11-25"] || {}),
      ...seed.nonDeliveredMap,
    };

    const nextCaissierHistory = { ...(existing.caissier_history || {}) };
    nextCaissierHistory["2026-11-25"] = {
      date: "2026-11-25",
      updatedAt: new Date().toISOString(),
      deliveryBoys: seed.deliveryBoys,
      cardsHtml: nextCaissierHistory["2026-11-25"]?.cardsHtml || [],
    };

    const hasExistingBoys = Array.isArray(existing.deliveryBoys) && existing.deliveryBoys.length > 0;

    await chrome.storage.local.set({
      gofleet_test_seed_20261125_v2_done: true,
      deliveryBoys: hasExistingBoys ? existing.deliveryBoys : seed.deliveryBoys,
      deliveryBoysDate: hasExistingBoys ? existing.deliveryBoysDate : "2026-11-25",
      caissier_history: nextCaissierHistory,
      gofleet_non_delivered_by_rider: mergedByRider,
      gofleet_non_delivered_history: nextNdHistory,
    });
    console.log("[GoFleet Seed] Données de test du 25/11/2026 chargées (4 livreurs, 35 colis non livrés).");
    return true;
  } catch (err) {
    console.warn("[GoFleet Seed] Erreur initialisation seed de test:", err);
    return false;
  }
}

// One-time repair for cross-day polluted cache written by earlier mixed-date logic
async function sanitizeStorageCrossDayPollution() {
  try {
    const res = await chrome.storage.local.get({
      gofleet_crossday_cleanup_v2_done: false,
      gofleet_non_delivered_history: {},
      gofleet_non_delivered_by_rider: {},
      caissier_history: {},
      deliveryBoys: [],
      deliveryBoysDate: "",
    });
    if (res.gofleet_crossday_cleanup_v2_done) return false;

    const nextHistory = {};
    for (const [dateKey, rawDayMap] of Object.entries(res.gofleet_non_delivered_history || {})) {
      const targetIso = parseIsoDateOrNull(dateKey);
      if (!targetIso || !rawDayMap || typeof rawDayMap !== "object") continue;
      const cleanDay = {};
      for (const [rName, entry] of Object.entries(rawDayMap)) {
        if (!entry || typeof entry !== "object") continue;
        const entryIso = parseIsoDateOrNull(entry.dateIso || entry.date);
        if (entryIso && entryIso !== targetIso) continue;
        const eTid = entry.tourneeId && entry.tourneeId !== "N/A" ? String(entry.tourneeId).trim() : "";
        const rawParcels = Array.isArray(entry.parcels) ? entry.parcels : [];
        const cleanParcels = rawParcels.filter((p) => {
          if (!p) return false;
          const pIso = parseIsoDateOrNull(p.date);
          if (pIso && pIso !== targetIso) return false;
          const pTid = p.tourneeId && p.tourneeId !== "N/A" ? String(p.tourneeId).trim() : "";
          if (eTid && pTid && eTid !== pTid) return false;
          return true;
        });
        if (rawParcels.length > 0 && cleanParcels.length === 0) continue;
        cleanDay[rName] = { ...entry, parcels: cleanParcels };
      }
      if (Object.keys(cleanDay).length > 0) {
        nextHistory[targetIso] = cleanDay;
      }
    }

    const nextByRider = {};
    for (const [rName, entry] of Object.entries(res.gofleet_non_delivered_by_rider || {})) {
      if (!entry || typeof entry !== "object") continue;
      const entryIso = parseIsoDateOrNull(entry.dateIso || entry.date);
      const eTid = entry.tourneeId && entry.tourneeId !== "N/A" ? String(entry.tourneeId).trim() : "";
      const rawParcels = Array.isArray(entry.parcels) ? entry.parcels : [];
      const cleanParcels = rawParcels.filter((p) => {
        if (!p) return false;
        const pIso = parseIsoDateOrNull(p.date);
        if (entryIso && pIso && pIso !== entryIso) return false;
        const pTid = p.tourneeId && p.tourneeId !== "N/A" ? String(p.tourneeId).trim() : "";
        if (eTid && pTid && eTid !== pTid) return false;
        return true;
      });
      if (rawParcels.length > 0 && cleanParcels.length === 0) continue;
      nextByRider[rName] = { ...entry, parcels: cleanParcels };
    }

    const sanitizeBoys = (boys) =>
      (Array.isArray(boys) ? boys : []).map((b) =>
        b && Number(b.nonLivree) === 0 ? { ...b, ajourne: 0, annule: 0 } : b
      );

    const nextCaissier = {};
    for (const [dKey, hVal] of Object.entries(res.caissier_history || {})) {
      if (!hVal || typeof hVal !== "object") continue;
      const isoKey = parseIsoDateOrNull(dKey) || dKey;
      nextCaissier[isoKey] = {
        ...hVal,
        date: isoKey,
        deliveryBoys: sanitizeBoys(hVal.deliveryBoys),
      };
    }

    await chrome.storage.local.set({
      gofleet_crossday_cleanup_v1_done: true,
      gofleet_crossday_cleanup_v2_done: true,
      gofleet_non_delivered_history: nextHistory,
      gofleet_non_delivered_by_rider: nextByRider,
      caissier_history: nextCaissier,
      deliveryBoys: sanitizeBoys(res.deliveryBoys),
    });
    console.log("[GoFleet Cleanup] Assainissement anti-mélange multi-jours terminé.");
    return true;
  } catch (err) {
    console.warn("[GoFleet Cleanup] Erreur nettoyage cache:", err);
    return false;
  }
}

async function ensureDbDeduplicatedOnce() {
  try {
    const st = await chrome.storage.local.get({ gofleet_db_dedup_v8_done: false });
    if (st.gofleet_db_dedup_v8_done) return { skipped: true };
    const res = await deduplicateMarjaneInSupabase();
    if (res?.ok) {
      await chrome.storage.local.set({ gofleet_db_dedup_v8_done: true });
    }
    return res;
  } catch (err) {
    return { ok: false, message: err?.message || String(err) };
  }
}

async function initServiceWorkerStorage() {
  await seedExtensionTestDataIfNeeded();
  await sanitizeStorageCrossDayPollution();
  await ensureDbDeduplicatedOnce().catch(() => {});
  await syncLocalArchiveToSupabase({ requireAutoSync: true, force: false }).catch(() => {});
  await checkForExtensionUpdate({ force: false, notify: true }).catch(() => {});
}

if (chrome.alarms?.create) {
  try {
    chrome.alarms.create("gofleet_auto_update_check", { periodInMinutes: 360 });
  } catch (_) {}
}
if (chrome.alarms?.onAlarm?.addListener) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm?.name === "gofleet_auto_update_check") {
      checkForExtensionUpdate({ force: false, notify: true }).catch(() => {});
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  initServiceWorkerStorage();
});

initServiceWorkerStorage();
