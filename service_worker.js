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
        (item) =>
          item.colis &&
          ["GOF", "GMK", "GFS", "GTG", "GRB"].some((prefix) =>
            item.colis.startsWith(prefix)
          )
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
            if (p && p.colis) parcelsMap.set(p.colis.toUpperCase(), p);
          });
          parcels.forEach((p) => {
            if (p && p.colis) {
              const key = p.colis.toUpperCase();
              parcelsMap.set(key, { ...parcelsMap.get(key), ...p, date: parseIsoDateOrNull(p.date) === dateIso ? p.date : dateFr });
            }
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
      }
    );
  }
});

// One-time test data seed from test-seed-data.json when extension storage is empty
async function seedExtensionTestDataIfNeeded() {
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
      gofleet_crossday_cleanup_v1_done: false,
      gofleet_non_delivered_history: {},
      gofleet_non_delivered_by_rider: {},
      caissier_history: {},
      deliveryBoys: [],
      deliveryBoysDate: "",
    });
    if (res.gofleet_crossday_cleanup_v1_done) return false;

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

async function initServiceWorkerStorage() {
  await seedExtensionTestDataIfNeeded();
  await sanitizeStorageCrossDayPollution();
}

chrome.runtime.onInstalled.addListener(() => {
  initServiceWorkerStorage();
});

initServiceWorkerStorage();
