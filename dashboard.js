function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function localIsoOffset(daysDelta = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysDelta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&apos;/gi, "'");
}

function cleanAddressDisplay(raw) {
  const s = decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (/^(?:prix|montant|crbt|client|t[ée]l(?:[ée]phone)?|phone|livreur|statut|motif|raison)\s*[:：]/i.test(s)) {
    return "";
  }
  return s;
}

function cleanPhoneDisplay(raw) {
  const s = decodeHtmlEntities(raw).replace(/\s+/g, " ").trim();
  if (!s) return "";
  const m = s.match(/(?:\+212|00212|0)[\s.-]*[5-7](?:[\s.-]*\d){8}/);
  if (m) return m[0].replace(/[\s.-]+/g, "");
  return s.replace(/^(?:📞|t[ée]l(?:[ée]phone)?|phone)\s*[:：]?\s*/gi, "").trim();
}

function formatFrDay(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso || "");
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const days = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
  return `${days[d.getDay()]} ${m[3]}/${m[2]}/${m[1]}`;
}

function sendSwMessage(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      if (chrome.runtime?.lastError) {
        return resolve({ ok: false, message: chrome.runtime.lastError.message });
      }
      resolve(resp || { ok: false, message: "Pas de réponse du service worker." });
    });
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  const HUB_CFG = (typeof self !== "undefined" && self.GOFLEET_HUB_CONFIG) || {
    city: "mohammedia",
    prefix: "GMH",
    label: "Mohammedia (GMH)",
    shortBadge: "GMH · Mohammedia",
  };
  const LOCKED_HUB_CITY = HUB_CFG.city === "casablanca" ? "casablanca" : "mohammedia";
  const LOCKED_HUB_PREFIX = HUB_CFG.prefix === "GOF" ? "GOF" : "GMH";
  const hubBadgeTop = document.getElementById("hubBadgeTop");
  if (hubBadgeTop) {
    hubBadgeTop.textContent = HUB_CFG.shortBadge || HUB_CFG.label;
    if (LOCKED_HUB_CITY === "casablanca") {
      hubBadgeTop.style.background = "rgba(16, 185, 129, 0.2)";
      hubBadgeTop.style.color = "#6ee7b7";
      hubBadgeTop.style.borderColor = "rgba(52, 211, 153, 0.45)";
    }
  }
  document.title = `GoFleet Enhancer — ${HUB_CFG.label} • Dashboard`;

  const dbConnSubtitle = document.getElementById("dbConnSubtitle");
  const queryCountLabel = document.getElementById("queryCountLabel");
  const statusNotice = document.getElementById("statusNotice");
  const contentContainer = document.getElementById("contentContainer");

  const citySelect = document.getElementById("citySelect");
  const singleDateInput = document.getElementById("singleDate");
  const dateFromInput = document.getElementById("dateFrom");
  const dateToInput = document.getElementById("dateTo");
  const enrichParcelsBtn = document.getElementById("enrichParcelsBtn");
  const dedupeDbBtn = document.getElementById("dedupeDbBtn");
  const riderInput = document.getElementById("riderInput");
  const tourneeInput = document.getElementById("tourneeInput");
  const parcelInput = document.getElementById("parcelInput");
  const sortSelect = document.getElementById("sortSelect");
  const riderSuggestions = document.getElementById("riderSuggestions");

  const tabByRider = document.getElementById("tabByRider");
  const tabAnalytics = document.getElementById("tabAnalytics");
  const tabByParcel = document.getElementById("tabByParcel");
  const tabByStatus = document.getElementById("tabByStatus");
  const tabByDate = document.getElementById("tabByDate");
  const insightsBar = document.getElementById("insightsBar");
  const aiKeyBadge = document.getElementById("aiKeyBadge");
  const runAiDashboardBtn = document.getElementById("runAiDashboardBtn");
  const askAiDashboardBtn = document.getElementById("askAiDashboardBtn");
  const analyzeAiTopBtn = document.getElementById("analyzeAiTopBtn");
  const aiQuestionInput = document.getElementById("aiQuestionInput");
  const aiReportContainer = document.getElementById("aiReportContainer");
  const copyAiReportBtn = document.getElementById("copyAiReportBtn");
  const analyticsChartsOverview = document.getElementById("analyticsChartsOverview");
  const riderExpandControls = document.getElementById("riderExpandControls");
  const presetBtns = Array.from(document.querySelectorAll(".btn-preset"));

  const state = {
    viewMode: "byRider", // "byRider" | "analytics" | "byParcel" | "byStatus" | "byDate"
    rows: [],
    deliveryBoys: [],
    ridersMap: {},
    envGeminiKey: "",
    geminiSource: "none",
    loadSeq: 0,
    aiSeq: 0,
    lastAiDatasetSig: "",
    lastAnalytics: null,
    lastAiReport: null,
    expandedRiders: new Set(),
    expandedStatusKeys: new Set(),
    parcelFilterCat: "all", // "all" | "ajourne" | "annule" | "repeat"
    parcelFilterRider: "",
    parcelFilterStatus: "",
    parcelSearchText: "",
    parcelLimit: 100,
  };

  function showNotice(kind, text) {
    if (!text) {
      statusNotice.style.display = "none";
      return;
    }
    statusNotice.style.display = "block";
    if (kind === "error") {
      statusNotice.style.background = "#fef2f2";
      statusNotice.style.color = "#991b1b";
      statusNotice.style.border = "1px solid #fecaca";
    } else if (kind === "warn") {
      statusNotice.style.background = "#fffbeb";
      statusNotice.style.color = "#92400e";
      statusNotice.style.border = "1px solid #fde68a";
    } else {
      statusNotice.style.background = "#eff6ff";
      statusNotice.style.color = "#1e40af";
      statusNotice.style.border = "1px solid #bfdbfe";
    }
    statusNotice.textContent = text;
  }

  function syncSingleDateField() {
    if (!singleDateInput) return;
    if (dateFromInput.value && dateFromInput.value === dateToInput.value) {
      singleDateInput.value = dateFromInput.value;
    } else {
      singleDateInput.value = "";
    }
  }

  // Apply URL query parameters if opened from Popup
  const qs = new URLSearchParams(window.location.search);
  const hasExplicitDates = qs.has("dateFrom") || qs.has("dateTo");
  if (hasExplicitDates) {
    dateFromInput.value = qs.get("dateFrom") || "";
    dateToInput.value = qs.get("dateTo") || "";
    syncSingleDateField();
    const todayIso = localIsoOffset(0);
    const yestIso = localIsoOffset(-1);
    presetBtns.forEach((b) =>
      b.classList.toggle(
        "active",
        (dateFromInput.value === dateToInput.value && dateFromInput.value === todayIso && b.dataset.days === "TODAY") ||
          (dateFromInput.value === dateToInput.value && dateFromInput.value === yestIso && b.dataset.days === "YESTERDAY")
      )
    );
  } else {
    dateFromInput.value = localIsoOffset(-14);
    dateToInput.value = localIsoOffset(0);
    syncSingleDateField();
  }
  if (qs.get("rider")) riderInput.value = qs.get("rider");
  if (qs.get("tournee")) tourneeInput.value = qs.get("tournee");
  if (citySelect) {
    citySelect.innerHTML = `<option value="${escHtml(LOCKED_HUB_CITY)}">${escHtml(HUB_CFG.label)}</option>`;
    citySelect.value = LOCKED_HUB_CITY;
    citySelect.disabled = true;
    citySelect.title = `Extension dédiée uniquement à ${HUB_CFG.label}`;
  }

  function setPresetDays(daysVal) {
    presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.days === String(daysVal)));
    if (daysVal === "ALL") {
      dateFromInput.value = "";
      dateToInput.value = "";
    } else if (daysVal === "TODAY") {
      const todayIso = localIsoOffset(0);
      dateFromInput.value = todayIso;
      dateToInput.value = todayIso;
    } else if (daysVal === "YESTERDAY") {
      const yestIso = localIsoOffset(-1);
      dateFromInput.value = yestIso;
      dateToInput.value = yestIso;
    } else {
      const n = Number(daysVal) || 14;
      dateFromInput.value = localIsoOffset(-n);
      dateToInput.value = localIsoOffset(0);
    }
    syncSingleDateField();
    loadFromDatabase();
  }

  presetBtns.forEach((b) => {
    b.addEventListener("click", () => setPresetDays(b.dataset.days));
  });

  function computeAnalytics(rows) {
    const datesMap = new Map();
    const ridersMap = new Map();
    const allParcels = [];
    const codeCounts = new Map();
    const statusMap = new Map();
    const motifMap = new Map();

    let total = 0;
    let livree = 0;
    let nonLivree = 0;
    let ajourne = 0;
    let annule = 0;
    let retRec = 0;
    let retNon = 0;
    let clientAnnulTotal = 0;

    const classifyParcel = (p) => {
      const st = String(p?.statut || "").toLowerCase();
      const rs = String(p?.raisonAnnulation || "").toLowerCase();
      if (p?.category === "annule" || st.includes("annul") || st.includes("refus") || rs.includes("annul") || rs.includes("refus")) {
        return "annule";
      }
      return "ajourne";
    };

    const isClientOutOfControl = (p) => {
      const txt = `${p?.statut || ""} ${p?.raisonAnnulation || ""}`.toLowerCase();
      return /edl\s*[1256]|refus|injoignable|absent|annul|grc|demande|pas chez/.test(txt);
    };

    const extractEdlTag = (p) => {
      const txt = `${p?.raisonAnnulation || ""} ${p?.statut || ""}`.replace(/\u00a0/g, " ");
      const m = txt.match(/EDL\s*(\d+)/i);
      if (m) return `EDL ${m[1]}`;
      return null;
    };

    const isPlaceholderRiderName = (name) => {
      const s = String(name || "").replace(/\s+/g, " ").trim();
      if (!s) return true;
      return /^(?:n[°o]?\s*tourn[eé]+e?(?:\s*[:#-]?\s*\S.*)?|tourn[eé]+e?\s*[:#-]?\s*\d+.*|livreur[_\s-]*(?:inconnu|tournee|\d+).*|#?\d{4,})$/i.test(s);
    };

    // Track which (work_date, rider_key) pairs have at least one real tournee_key
    // and which (work_date, tournee_key) pairs already have a real (non-placeholder) rider name
    const hasRealTourneeByDateRider = new Set();
    const hasRealRiderByDateTournee = new Set();
    (rows || []).forEach((r) => {
      if (!r) return;
      const wDate = r.work_date || "";
      const rName = String(r.rider_name || "Livreur").replace(/\s+/g, " ").trim();
      const rKey = String(r.rider_key || rName).toLowerCase().replace(/\s+/g, " ").trim();
      const tKey = String(r.tournee_key || r.tournee_id || "NONE").trim() || "NONE";
      if (tKey !== "NONE") {
        hasRealTourneeByDateRider.add(`${wDate}::${rKey}`);
        if (!isPlaceholderRiderName(rName)) {
          hasRealRiderByDateTournee.add(`${wDate}::${tKey}`);
        }
      }
    });

    // Deduplicate incoming DB rows defensively by (work_date, rider_key, tournee_key),
    // dropping 'NONE' placeholder rows and "N° Tournee : ..." placeholder rows when a real row exists
    const uniqueRowsMap = new Map();
    (rows || []).forEach((r) => {
      if (!r) return;
      const wDate = r.work_date || "";
      const rName = String(r.rider_name || "Livreur").replace(/\s+/g, " ").trim();
      const rKey = String(r.rider_key || rName).toLowerCase().replace(/\s+/g, " ").trim();
      const tKey = String(r.tournee_key || r.tournee_id || "NONE").trim() || "NONE";
      if (tKey === "NONE" && hasRealTourneeByDateRider.has(`${wDate}::${rKey}`)) {
        return;
      }
      if (isPlaceholderRiderName(rName)) {
        return;
      }
      const dk = `${wDate}::${rKey}::${tKey}`;
      const prev = uniqueRowsMap.get(dk);
      if (!prev || String(r.updated_at || "") >= String(prev.updated_at || "")) {
        uniqueRowsMap.set(dk, r);
      }
    });

    let unclassifiedTotal = 0;
    let missingDetailsRowsCount = 0;

    Array.from(uniqueRowsMap.values()).forEach((r) => {
      const wDate = r.work_date || "";
      const rName = String(r.rider_name || "Livreur").replace(/\s+/g, " ").trim();
      const rKey = String(r.rider_key || rName).toLowerCase().replace(/\s+/g, " ").trim();

      const tC = Number(r.total_colis) || 0;
      const rawNonLiv = Number(r.non_livree) || 0;
      const rrC = Number(r.retour_recupere) || 0;
      const rnC = Number(r.retour_non_recupere) || 0;
      const parcels = Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels : [];

      let ajC = Number(r.ajourne) || 0;
      let anC = Number(r.annule) || 0;
      if (parcels.length > 0 && ((ajC === 0 && anC === 0) || (rawNonLiv > 0 && parcels.length >= ajC + anC))) {
        let pa = 0;
        let pc = 0;
        parcels.forEach((p) => {
          if (classifyParcel(p) === "annule") pc++;
          else pa++;
        });
        ajC = pa;
        anC = pc;
      }

      const nC = rawNonLiv > 0 ? rawNonLiv : Math.max(ajC + anC, parcels.length);
      let lC = Number(r.livree) || 0;
      if (tC > 0 && rawNonLiv > 0 && lC + rawNonLiv > tC) {
        lC = Math.max(0, tC - rawNonLiv);
      }
      const rowUnclass = Math.max(0, nC - (ajC + anC));
      if (nC > 0 && parcels.length === 0) {
        missingDetailsRowsCount++;
      }

      total += tC;
      livree += lC;
      nonLivree += nC;
      ajourne += ajC;
      annule += anC;
      unclassifiedTotal += rowUnclass;
      retRec += rrC;
      retNon += rnC;

      if (wDate) {
        if (!datesMap.has(wDate)) {
          datesMap.set(wDate, { date: wDate, total: 0, livree: 0, nonLivree: 0, ajourne: 0, annule: 0, unclassified: 0, retRec: 0, retNon: 0, riders: new Set() });
        }
        const dAgg = datesMap.get(wDate);
        dAgg.total += tC;
        dAgg.livree += lC;
        dAgg.nonLivree += nC;
        dAgg.ajourne += ajC;
        dAgg.annule += anC;
        dAgg.unclassified += rowUnclass;
        dAgg.retRec += rrC;
        dAgg.retNon += rnC;
        if (rKey) dAgg.riders.add(rKey);
      }

      if (!ridersMap.has(rKey)) {
        ridersMap.set(rKey, {
          key: rKey,
          name: rName,
          days: [],
          dayRateByDate: new Map(),
          tournees: new Set(),
          total: 0,
          livree: 0,
          nonLivree: 0,
          ajourne: 0,
          annule: 0,
          unclassified: 0,
          retRec: 0,
          retNon: 0,
          clientOutOfControl: 0,
          parcels: [],
        });
      }
      const rAgg = ridersMap.get(rKey);
      rAgg.days.push({ ...r, _resolvedAj: ajC, _resolvedAn: anC, _resolvedNonLiv: nC, _resolvedUnclass: rowUnclass });
      if (r.tournee_id) rAgg.tournees.add(String(r.tournee_id));
      rAgg.total += tC;
      rAgg.livree += lC;
      rAgg.nonLivree += nC;
      rAgg.ajourne += ajC;
      rAgg.annule += anC;
      rAgg.unclassified += rowUnclass;
      rAgg.retRec += rrC;
      rAgg.retNon += rnC;
      if (wDate) {
        const curDay = rAgg.dayRateByDate.get(wDate) || { total: 0, livree: 0 };
        curDay.total += tC;
        curDay.livree += lC;
        rAgg.dayRateByDate.set(wDate, curDay);
      }

      let rowClientCount = 0;
      parcels.forEach((p) => {
        const cat = classifyParcel(p);
        const rawStatut = String(p?.statut || (cat === "annule" ? "Annulé" : "Ajourné")).replace(/\s+/g, " ").trim();
        const rawMotif = String(p?.raisonAnnulation || "").replace(/\s+/g, " ").trim();
        const edlTag = extractEdlTag(p);
        const codeStr = String(p?.colis || "").trim();
        if (codeStr) codeCounts.set(codeStr, (codeCounts.get(codeStr) || 0) + 1);
        if (cat === "annule" && isClientOutOfControl(p)) {
          rowClientCount++;
        }

        const item = {
          ...p,
          _workDate: wDate,
          _riderName: rName,
          _riderKey: rKey,
          _tourneeId: p?.tourneeId || r.tournee_id || "-",
          _cat: cat,
          _statutClean: rawStatut,
          _motifClean: rawMotif || "-",
          _edlTag: edlTag,
        };
        allParcels.push(item);
        rAgg.parcels.push(item);

        const stKey = rawStatut || (cat === "annule" ? "Annulé" : "Ajourné");
        if (!statusMap.has(stKey)) {
          statusMap.set(stKey, { key: stKey, cat, count: 0, riders: new Set(), parcels: [] });
        }
        const stEntry = statusMap.get(stKey);
        stEntry.count++;
        stEntry.riders.add(rName);
        stEntry.parcels.push(item);

        const motifLabel = rawMotif || rawStatut || "Non spécifié";
        const mKey = `${cat}::${motifLabel}`;
        if (!motifMap.has(mKey)) {
          motifMap.set(mKey, { key: mKey, label: motifLabel, cat, edlTag, count: 0, riders: new Set(), parcels: [] });
        }
        const mEntry = motifMap.get(mKey);
        mEntry.count++;
        mEntry.riders.add(rName);
        mEntry.parcels.push(item);
      });

      const cappedClient = Math.min(nC, rowClientCount);
      clientAnnulTotal += cappedClient;
      rAgg.clientOutOfControl += cappedClient;
    });

    allParcels.forEach((p) => {
      p._occurrences = p.colis ? (codeCounts.get(String(p.colis).trim()) || 1) : 1;
    });

    const dailySeries = Array.from(datesMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((d) => ({ ...d, rate: d.total > 0 ? (d.livree / d.total) * 100 : 0 }));

    const riderList = Array.from(ridersMap.values()).map((g) => {
      const rate = g.total > 0 ? (g.livree / g.total) * 100 : 0;
      const denomCorr = Math.max(g.livree, g.total - g.clientOutOfControl);
      const correctedRate = denomCorr > 0 ? Math.min(100, (g.livree / denomCorr) * 100) : rate;
      const neededFor80 = Math.max(0, Math.ceil(g.total * 0.8) - g.livree);
      return { ...g, rate, correctedRate, neededFor80 };
    });

    const rate = total > 0 ? (livree / total) * 100 : 0;
    const correctedDenom = Math.max(livree, total - clientAnnulTotal);
    const correctedRate = correctedDenom > 0 ? Math.min(100, (livree / correctedDenom) * 100) : rate;

    const statusList = Array.from(statusMap.values()).sort((a, b) => b.count - a.count);
    const motifList = Array.from(motifMap.values()).sort((a, b) => b.count - a.count);

    const eligibleTop = riderList.filter((r) => r.total > 0).sort((a, b) => b.rate - a.rate || b.total - a.total);
    const topRider = eligibleTop[0] || null;
    const underSlaRiders = riderList.filter((r) => r.total > 0 && r.rate < 80);
    const bestDay = dailySeries.length ? [...dailySeries].sort((a, b) => b.rate - a.rate)[0] : null;
    const busiestDay = dailySeries.length ? [...dailySeries].sort((a, b) => b.total - a.total)[0] : null;
    const repeatParcelsCount = Array.from(codeCounts.values()).filter((c) => c >= 2).length;

    return {
      total,
      livree,
      nonLivree: Math.max(nonLivree, ajourne + annule),
      ajourne,
      annule,
      unclassifiedNonDelivered: unclassifiedTotal,
      missingDetailsRowsCount,
      retRec,
      retNon,
      rate,
      correctedRate,
      clientAnnulTotal,
      dailySeries,
      riderList,
      allParcels,
      statusList,
      motifList,
      topRider,
      underSlaRiders,
      bestDay,
      busiestDay,
      repeatParcelsCount,
    };
  }

  function updateKpis(analytics) {
    const { dailySeries, riderList, total, livree, nonLivree, ajourne, annule, unclassifiedNonDelivered, retRec, retNon, rate, correctedRate, clientAnnulTotal } = analytics;
    document.getElementById("kpiDays").textContent = `${dailySeries.length} jour(s)`;
    document.getElementById("kpiRidersCount").textContent = `${riderList.length} livreur(s) • ${state.rows.length} tournée(s)`;
    document.getElementById("kpiTotal").textContent = total.toLocaleString("fr-FR");
    document.getElementById("kpiDelivered").textContent = livree.toLocaleString("fr-FR");
    document.getElementById("kpiRetours").textContent = `Retours récupérés : ${retRec} • Non récup. : ${retNon}`;
    document.getElementById("kpiNonDelivered").textContent = nonLivree.toLocaleString("fr-FR");
    document.getElementById("kpiAjAnnSplit").textContent =
      unclassifiedNonDelivered > 0
        ? `${ajourne} aj. • ${annule} ann. • ${unclassifiedNonDelivered} sans détail`
        : `${ajourne} ajourné(s) • ${annule} annulé(s)`;
    const kpiRate = document.getElementById("kpiRate");
    kpiRate.textContent = `${rate.toFixed(1)}%`;
    kpiRate.style.color = total === 0 ? "#64748b" : rate >= 80 ? "#059669" : "#e11d48";
    document.getElementById("kpiSlaNote").textContent =
      total === 0
        ? "Aucune donnée"
        : rate >= 80
          ? `✅ Objectif 80% atteint (+${(rate - 80).toFixed(1)} pts)`
          : `⚠️ Écart de ${(80 - rate).toFixed(1)} pts sous 80%`;

    const kpiCorr = document.getElementById("kpiCorrectedRate");
    if (kpiCorr) {
      kpiCorr.textContent = `${correctedRate.toFixed(1)}%`;
      kpiCorr.style.color = total === 0 ? "#64748b" : correctedRate >= 80 ? "#059669" : "#d97706";
    }
    const kpiAvg = document.getElementById("kpiDailyAvg");
    if (kpiAvg) {
      const avgVol = dailySeries.length > 0 ? Math.round(total / dailySeries.length) : 0;
      kpiAvg.textContent = `Moy. ${avgVol} colis/j • ${clientAnnulTotal} refus/EDL exclus`;
    }
  }

  function renderDailyTrendSvg(dailySeries) {
    if (!dailySeries || dailySeries.length === 0) {
      return `<div style="padding:26px;text-align:center;color:#94a3b8;font-size:12.5px;">Aucune donnée journalière à tracer.</div>`;
    }
    const maxVol = Math.max(10, ...dailySeries.map((d) => d.total));
    const W = Math.max(520, dailySeries.length * 56 + 70);
    const H = 210;
    const padL = 42;
    const padR = 42;
    const padT = 20;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const stepX = plotW / dailySeries.length;
    const barW = Math.min(30, Math.max(12, stepX * 0.54));

    const y80 = padT + plotH * (1 - 0.8);
    let barsSvg = "";
    const linePts = [];

    dailySeries.forEach((d, idx) => {
      const cx = padL + stepX * idx + stepX / 2;
      const x = cx - barW / 2;
      const totH = (d.total / maxVol) * plotH;
      const livH = (d.livree / maxVol) * plotH;
      const ajH = (d.ajourne / maxVol) * plotH;
      const anH = Math.max(0, totH - livH - ajH);

      const yLiv = padT + plotH - livH;
      const yAj = yLiv - ajH;
      const yAn = yAj - anH;

      barsSvg += `<rect x="${x.toFixed(1)}" y="${yLiv.toFixed(1)}" width="${barW.toFixed(1)}" height="${livH.toFixed(1)}" rx="2" fill="#10b981"><title>${d.date} • Livrés: ${d.livree}</title></rect>`;
      if (ajH > 0) barsSvg += `<rect x="${x.toFixed(1)}" y="${yAj.toFixed(1)}" width="${barW.toFixed(1)}" height="${ajH.toFixed(1)}" fill="#f59e0b"><title>${d.date} • Ajournés: ${d.ajourne}</title></rect>`;
      if (anH > 0) barsSvg += `<rect x="${x.toFixed(1)}" y="${yAn.toFixed(1)}" width="${barW.toFixed(1)}" height="${anH.toFixed(1)}" rx="2" fill="#ef4444"><title>${d.date} • Annulés: ${d.annule}</title></rect>`;

      const shortLbl = d.date.slice(8, 10) + "/" + d.date.slice(5, 7);
      barsSvg += `<text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10" fill="#64748b" font-weight="600">${shortLbl}</text>`;
      barsSvg += `<text x="${cx.toFixed(1)}" y="${Math.max(12, yAn - 4).toFixed(1)}" text-anchor="middle" font-size="9.5" fill="#334155" font-weight="700">${d.total}</text>`;

      const ry = padT + plotH * (1 - Math.min(100, d.rate) / 100);
      linePts.push({ cx, ry, rate: d.rate, date: d.date });
    });

    const polylineStr = linePts.map((p) => `${p.cx.toFixed(1)},${p.ry.toFixed(1)}`).join(" ");
    const dotsSvg = linePts
      .map((p) => {
        const col = p.rate >= 80 ? "#2563eb" : "#e11d48";
        return `
          <circle cx="${p.cx.toFixed(1)}" cy="${p.ry.toFixed(1)}" r="4" fill="#ffffff" stroke="${col}" stroke-width="2.5"><title>${p.date} • Taux: ${p.rate.toFixed(1)}%</title></circle>
          <text x="${p.cx.toFixed(1)}" y="${Math.max(11, p.ry - 7).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${col}">${p.rate.toFixed(0)}%</text>
        `;
      })
      .join("");

    return `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;min-width:${Math.min(W, 480)}px;height:210px;display:block;">
        <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#cbd5e1" stroke-width="1" />
        <line x1="${padL}" y1="${y80.toFixed(1)}" x2="${W - padR}" y2="${y80.toFixed(1)}" stroke="#2563eb" stroke-dasharray="5,4" stroke-width="1.3" opacity="0.7" />
        <text x="${W - padR + 4}" y="${(y80 + 3).toFixed(1)}" font-size="9.5" fill="#2563eb" font-weight="700">80%</text>
        <text x="${padL - 6}" y="${padT + 8}" text-anchor="end" font-size="9.5" fill="#94a3b8">${maxVol}</text>
        <text x="${padL - 6}" y="${padT + plotH}" text-anchor="end" font-size="9.5" fill="#94a3b8">0</text>
        ${barsSvg}
        ${linePts.length > 1 ? `<polyline fill="none" stroke="#1d4ed8" stroke-width="2.2" points="${polylineStr}" opacity="0.85" />` : ""}
        ${dotsSvg}
      </svg>
    `;
  }

  function renderStatusDonutSvg(analytics) {
    const { total, livree, ajourne, annule, unclassifiedNonDelivered, rate } = analytics;
    if (total === 0) {
      return `<div style="padding:26px;text-align:center;color:#94a3b8;font-size:12.5px;">Aucune donnée disponible.</div>`;
    }
    const radius = 58;
    const circ = 2 * Math.PI * radius;
    const unclass = Math.max(0, unclassifiedNonDelivered || (total - livree - ajourne - annule));
    const segments = [
      { label: "Livrés", val: livree, color: "#10b981", pct: (livree / total) * 100 },
      { label: "Ajournés", val: ajourne, color: "#f59e0b", pct: (ajourne / total) * 100 },
      { label: "Annulés / Refus", val: annule, color: "#ef4444", pct: (annule / total) * 100 },
    ];
    if (unclass > 0) segments.push({ label: "Non détaillés", val: unclass, color: "#94a3b8", pct: (unclass / total) * 100 });

    let offsetAcc = 0;
    const circlesSvg = segments
      .filter((s) => s.val > 0)
      .map((s) => {
        const len = (s.val / total) * circ;
        const dashArray = `${len.toFixed(2)} ${(circ - len).toFixed(2)}`;
        const dashOffset = (-offsetAcc).toFixed(2);
        offsetAcc += len;
        return `<circle cx="76" cy="76" r="${radius}" fill="transparent" stroke="${s.color}" stroke-width="20" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 76 76)"></circle>`;
      })
      .join("");

    const legendHtml = segments
      .map(
        (s) => `
          <div class="legend-item">
            <span><span class="dot" style="background:${s.color};"></span><strong>${escHtml(s.label)}</strong></span>
            <span><strong>${s.val.toLocaleString("fr-FR")}</strong> <span style="color:#64748b;">(${s.pct.toFixed(1)}%)</span></span>
          </div>
        `
      )
      .join("");

    return `
      <div class="donut-wrap">
        <svg width="152" height="152" viewBox="0 0 152 152" style="flex-shrink:0;">
          <circle cx="76" cy="76" r="${radius}" fill="transparent" stroke="#f1f5f9" stroke-width="20"></circle>
          ${circlesSvg}
          <text x="76" y="72" text-anchor="middle" font-size="20" font-weight="800" fill="${rate >= 80 ? "#059669" : "#e11d48"}">${rate.toFixed(1)}%</text>
          <text x="76" y="90" text-anchor="middle" font-size="10.5" font-weight="600" fill="#64748b">SLA Global</text>
        </svg>
        <div class="donut-legend">${legendHtml}</div>
      </div>
    `;
  }

  function renderSlaGaugeArcSvg(pct, label, accentColor) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    const r = 40;
    const semiCirc = Math.PI * r;
    const filled = (clamped / 100) * semiCirc;
    const angle80Rad = Math.PI * (1 - 0.8);
    const x80 = 56 + r * Math.cos(angle80Rad);
    const y80 = 56 - r * Math.sin(angle80Rad);
    return `
      <svg width="112" height="74" viewBox="0 0 112 74" style="display:block;">
        <path d="M 16 56 A ${r} ${r} 0 0 1 96 56" fill="none" stroke="#e2e8f0" stroke-width="10" stroke-linecap="round" />
        <path d="M 16 56 A ${r} ${r} 0 0 1 96 56" fill="none" stroke="${accentColor}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${filled.toFixed(1)} ${semiCirc.toFixed(1)}" />
        <circle cx="${x80.toFixed(1)}" cy="${y80.toFixed(1)}" r="2.8" fill="#0f172a" />
        <text x="56" y="48" text-anchor="middle" font-size="15" font-weight="800" fill="${accentColor}">${clamped.toFixed(1)}%</text>
        <text x="56" y="68" text-anchor="middle" font-size="9.5" font-weight="700" fill="#64748b">${escHtml(label)}</text>
      </svg>
    `;
  }

  function renderSlaFlowFunnelSvg(analytics) {
    const { total, livree, ajourne, annule, rate, correctedRate, clientAnnulTotal } = analytics;
    if (total === 0) {
      return `<div style="padding:26px;text-align:center;color:#94a3b8;font-size:12.5px;">Aucune donnée pour le schéma flux.</div>`;
    }
    const brCol = rate >= 80 ? "#10b981" : "#ef4444";
    const crCol = correctedRate >= 80 ? "#059669" : "#d97706";
    const livPct = ((livree / total) * 100).toFixed(1);
    const ajPct = ((ajourne / total) * 100).toFixed(1);
    const anPct = ((annule / total) * 100).toFixed(1);
    return `
      <div style="display:flex;flex-direction:column;gap:10px;">
        <div style="display:flex;justify-content:space-around;align-items:center;background:#f8fafc;border-radius:10px;padding:6px 8px;border:1px solid #e2e8f0;">
          ${renderSlaGaugeArcSvg(rate, "Taux Brut", brCol)}
          <div style="font-size:18px;font-weight:800;color:#4f46e5;">➔</div>
          ${renderSlaGaugeArcSvg(correctedRate, "Hors Refus/EDL", crCol)}
        </div>
        <svg viewBox="0 0 430 92" style="width:100%;height:92px;display:block;">
          <rect x="2" y="18" width="90" height="54" rx="8" fill="#eff6ff" stroke="#93c5fd" />
          <text x="47" y="40" text-anchor="middle" font-size="14" font-weight="800" fill="#1e3a8a">${total}</text>
          <text x="47" y="57" text-anchor="middle" font-size="9.5" font-weight="700" fill="#3b82f6">ASSIGNÉS</text>

          <line x1="94" y1="45" x2="116" y2="20" stroke="#10b981" stroke-width="2" />
          <line x1="94" y1="45" x2="116" y2="45" stroke="#f59e0b" stroke-width="2" />
          <line x1="94" y1="45" x2="116" y2="72" stroke="#ef4444" stroke-width="2" />

          <rect x="118" y="4" width="142" height="25" rx="6" fill="#ecfdf5" stroke="#6ee7b7" />
          <text x="189" y="20" text-anchor="middle" font-size="10.5" font-weight="800" fill="#047857">✅ ${livree} Livrés (${livPct}%)</text>

          <rect x="118" y="33" width="142" height="25" rx="6" fill="#fffbeb" stroke="#fcd34d" />
          <text x="189" y="49" text-anchor="middle" font-size="10.5" font-weight="800" fill="#b45309">⏸ ${ajourne} Ajournés (${ajPct}%)</text>

          <rect x="118" y="62" width="142" height="25" rx="6" fill="#fff1f2" stroke="#fda4af" />
          <text x="189" y="78" text-anchor="middle" font-size="10.5" font-weight="800" fill="#be123c">❌ ${annule} Annulés (${anPct}%)</text>

          <line x1="262" y1="74" x2="294" y2="46" stroke="#6366f1" stroke-width="2" stroke-dasharray="3,2" />
          <line x1="262" y1="16" x2="294" y2="42" stroke="#10b981" stroke-width="2" />

          <rect x="296" y="16" width="130" height="58" rx="9" fill="${correctedRate >= 80 ? "#f0fdf4" : "#fff1f2"}" stroke="${correctedRate >= 80 ? "#34d399" : "#fda4af"}" />
          <text x="361" y="38" text-anchor="middle" font-size="14" font-weight="800" fill="${crCol}">${correctedRate.toFixed(1)}%</text>
          <text x="361" y="53" text-anchor="middle" font-size="9" font-weight="700" fill="#334155">SLA CORRIGÉ</text>
          <text x="361" y="66" text-anchor="middle" font-size="8.5" font-weight="600" fill="#64748b">(-${clientAnnulTotal} EDL clients)</text>
        </svg>
      </div>
    `;
  }

  function renderInsightsAndCharts(analytics) {
    if (insightsBar) {
      if (state.rows.length === 0) {
        insightsBar.innerHTML = "";
      } else {
        const topR = analytics.topRider;
        const underCount = analytics.underSlaRiders.length;
        const deficitSum = analytics.underSlaRiders.reduce((s, r) => s + r.neededFor80, 0);
        const topM = analytics.motifList[0];
        const bDay = analytics.bestDay;
        const busDay = analytics.busiestDay;

        insightsBar.innerHTML = `
          <div class="insight-chip" style="border-left-color:#10b981;">
            <div class="insight-title">🏆 Top Livreur</div>
            <div class="insight-value">${topR ? `${escHtml(topR.name)} • ${topR.rate.toFixed(1)}%` : "-"}</div>
          </div>
          <div class="insight-chip" style="border-left-color:${underCount > 0 ? "#ef4444" : "#10b981"};">
            <div class="insight-title">⚠️ Sous Cible 80%</div>
            <div class="insight-value">${underCount > 0 ? `${underCount} livreur(s) (-${deficitSum} colis)` : "✅ 0 sous 80%"}</div>
          </div>
          <div class="insight-chip" style="border-left-color:#f59e0b;">
            <div class="insight-title">🚫 Motif #1</div>
            <div class="insight-value">${topM ? `${escHtml(topM.edlTag || topM.label.slice(0, 22))} (${topM.count}x)` : "Aucun"}</div>
          </div>
          <div class="insight-chip" style="border-left-color:#6366f1;">
            <div class="insight-title">📅 Pic / Top Jour</div>
            <div class="insight-value">${bDay ? `Top ${bDay.date.slice(5)} (${bDay.rate.toFixed(0)}%) • Pic ${busDay.date.slice(5)} (${busDay.total})` : "-"}</div>
          </div>
        `;
      }
    }

    if (analyticsChartsOverview) {
      if (state.rows.length === 0) {
        analyticsChartsOverview.innerHTML = "";
      } else {
        analyticsChartsOverview.innerHTML = `
          <div class="analytics-panel">
            <div class="panel-header">
              <div>
                <div class="panel-title">🔀 Schéma Flux &amp; Jauges SLA 80%</div>
                <div class="panel-sub">Brut vs Corrigé (hors refus / EDL)</div>
              </div>
              <span class="pill ${analytics.correctedRate >= 80 ? "pill-green" : "pill-amber"}">Cible 80%</span>
            </div>
            ${renderSlaFlowFunnelSvg(analytics)}
          </div>
          <div class="analytics-panel">
            <div class="panel-header">
              <div>
                <div class="panel-title">📈 Tendance Journalière (Volume &amp; Taux SLA 80%)</div>
                <div class="panel-sub">Barres : Statuts • Courbe : Taux %</div>
              </div>
              <span class="pill pill-slate">${analytics.dailySeries.length} jour(s)</span>
            </div>
            <div class="chart-box">${renderDailyTrendSvg(analytics.dailySeries)}</div>
          </div>
          <div class="analytics-panel">
            <div class="panel-header">
              <div>
                <div class="panel-title">🍩 Répartition Globale des Colis</div>
                <div class="panel-sub">${analytics.total.toLocaleString("fr-FR")} colis • ${analytics.repeatParcelsCount} récurent(s) ≥2j</div>
              </div>
              <span class="pill ${analytics.rate >= 80 ? "pill-green" : "pill-rose"}">${analytics.rate.toFixed(1)}%</span>
            </div>
            ${renderStatusDonutSvg(analytics)}
          </div>
        `;
      }
    }
  }

  function renderAnalyticsView(analytics) {
    if (state.rows.length === 0) {
      contentContainer.innerHTML = `<div class="card" style="padding:36px;text-align:center;color:#64748b;">Aucune donnée trouvée dans <strong>marjane</strong> pour ces filtres.</div>`;
      return;
    }

    const ridersSorted = [...analytics.riderList].sort((a, b) => b.rate - a.rate || b.total - a.total);
    const riderBarsHtml = ridersSorted
      .map((r) => {
        const col = r.rate >= 90 ? "#10b981" : r.rate >= 80 ? "#0ea5e9" : "#ef4444";
        return `
          <div class="hbar-row">
            <div class="hbar-meta">
              <span><strong>🛵 ${escHtml(r.name)}</strong> <span style="color:#64748b;font-size:11px;">(${r.days.length}j • ${r.livree}/${r.total})</span></span>
              <span>
                <strong style="color:${col};">${r.rate.toFixed(1)}%</strong>
                <span style="color:#64748b;font-size:11px;">(Corrigé: ${r.correctedRate.toFixed(1)}%)</span>
              </span>
            </div>
            <div class="hbar-track">
              <div class="hbar-fill" style="width:${Math.min(100, r.rate).toFixed(1)}%;background:${col};"></div>
              <div class="sla-marker" title="Cible SLA 80%"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const maxMotif = Math.max(1, ...(analytics.motifList.slice(0, 10).map((m) => m.count)));
    const totalNd = Math.max(1, analytics.allParcels.length);
    const motifBarsHtml =
      analytics.motifList.length === 0
        ? `<div style="padding:20px;color:#059669;font-weight:600;">✅ Aucun colis non livré sur cette sélection.</div>`
        : analytics.motifList
            .slice(0, 10)
            .map((m) => {
              const pctNd = ((m.count / totalNd) * 100).toFixed(1);
              const wPct = (m.count / maxMotif) * 100;
              const col = m.cat === "annule" ? "#ef4444" : "#f59e0b";
              return `
                <div class="hbar-row">
                  <div class="hbar-meta">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escHtml(m.label)}">${m.cat === "annule" ? "❌" : "⏸️"} <strong>${escHtml(m.label)}</strong></span>
                    <span style="white-space:nowrap;"><strong>${m.count}</strong> <span style="color:#64748b;font-size:11px;">(${pctNd}%)</span></span>
                  </div>
                  <div class="hbar-track">
                    <div class="hbar-fill" style="width:${wPct.toFixed(1)}%;background:${col};"></div>
                  </div>
                </div>
              `;
            })
            .join("");

    // Rider x Day SLA Heatmap Matrix
    const datesAsc = analytics.dailySeries.map((d) => d.date);
    const matrixHeaders = datesAsc
      .map((d) => `<th class="num" style="white-space:nowrap;">${escHtml(d.slice(8, 10) + "/" + d.slice(5, 7))}</th>`)
      .join("");
    const matrixRowsHtml = [...analytics.riderList]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((r) => {
        const dayCells = datesAsc
          .map((d) => {
            const st = r.dayRateByDate.get(d);
            if (!st || st.total === 0) {
              return `<td class="num" style="color:#cbd5e1;">—</td>`;
            }
            const pct = (st.livree / st.total) * 100;
            const style =
              pct >= 90
                ? "background:#dcfce7;color:#166534;"
                : pct >= 80
                  ? "background:#fef9c3;color:#854d0e;"
                  : "background:#ffe4e6;color:#9f1239;";
            return `<td><div class="heatmap-cell" style="${style}" title="${escHtml(r.name)} (${d}) : ${st.livree}/${st.total}">${pct.toFixed(0)}%</div></td>`;
          })
          .join("");
        const totStyle =
          r.rate >= 90
            ? "background:#ecfdf5;color:#059669;"
            : r.rate >= 80
              ? "background:#fffbeb;color:#b45309;"
              : "background:#fff1f2;color:#e11d48;";
        return `
          <tr>
            <td style="white-space:nowrap;"><strong>${escHtml(r.name)}</strong></td>
            ${dayCells}
            <td class="num"><div class="heatmap-cell" style="${totStyle}">${r.rate.toFixed(1)}% (${r.livree}/${r.total})</div></td>
          </tr>
        `;
      })
      .join("");

    contentContainer.innerHTML = `
      <div class="analytics-grid" style="margin-bottom:14px;">
        <div class="analytics-panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">🏁 Classement Performance Livreurs vs Cible 80% SLA</div>
              <div class="panel-sub">Barre noire verticale = Seuil contractuel Marjane Mall (80%)</div>
            </div>
            <span class="pill pill-slate">${ridersSorted.length} livreurs</span>
          </div>
          <div>${riderBarsHtml}</div>
        </div>
        <div class="analytics-panel">
          <div class="panel-header">
            <div>
              <div class="panel-title">🔎 Pareto Top 10 Motifs &amp; Statuts d'Échec</div>
              <div class="panel-sub">Sur ${analytics.allParcels.length} colis non livrés détaillés</div>
            </div>
            <span class="pill pill-rose">${analytics.motifList.length} motif(s)</span>
          </div>
          <div>${motifBarsHtml}</div>
        </div>
      </div>

      <div class="card" style="padding:16px 18px;overflow-x:auto;">
        <div class="panel-header" style="margin-bottom:10px;">
          <div>
            <div class="panel-title">🗓️ Matrice Livreur × Jour (Taux SLA %)</div>
            <div class="panel-sub">Vert ≥ 90% • Jaune 80–89% • Rouge &lt; 80%</div>
          </div>
          <span class="pill pill-slate">${datesAsc.length} jour(s) × ${analytics.riderList.length} livreur(s)</span>
        </div>
        <table>
          <thead>
            <tr>
              <th>Livreur</th>
              ${matrixHeaders}
              <th class="num">Total Période</th>
            </tr>
          </thead>
          <tbody>${matrixRowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderByParcel(analytics) {
    const allP = analytics.allParcels;
    if (allP.length === 0) {
      contentContainer.innerHTML = `<div class="card" style="padding:36px;text-align:center;color:#059669;font-weight:700;">🎉 Aucun colis non livré enregistré dans la base pour ces filtres.</div>`;
      return;
    }

    const riderOptions = Array.from(new Set(allP.map((p) => p._riderName).filter(Boolean))).sort();
    const statusOptions = Array.from(new Set(allP.map((p) => p._statutClean).filter(Boolean))).sort();
    const qTxt = state.parcelSearchText.toLowerCase().trim();

    const filtered = allP.filter((p) => {
      if (state.parcelFilterCat === "ajourne" && p._cat !== "ajourne") return false;
      if (state.parcelFilterCat === "annule" && p._cat !== "annule") return false;
      if (state.parcelFilterCat === "repeat" && (p._occurrences || 1) < 2) return false;
      if (state.parcelFilterRider && p._riderName !== state.parcelFilterRider) return false;
      if (state.parcelFilterStatus && p._statutClean !== state.parcelFilterStatus) return false;
      if (qTxt) {
        const hay = `${p.colis || ""} ${p._riderName} ${p._statutClean} ${p._motifClean} ${p.client || ""} ${p.telephone || ""} ${p.prix || ""} ${p.adresse || ""} ${p._tourneeId}`.toLowerCase();
        if (!hay.includes(qTxt)) return false;
      }
      return true;
    });

    const sorted = filtered.slice().sort((a, b) => String(b._workDate).localeCompare(String(a._workDate)) || String(a._riderName).localeCompare(String(b._riderName)));
    const shown = state.parcelLimit > 0 ? sorted.slice(0, state.parcelLimit) : sorted;

    const rowsHtml = shown
      .map((p, idx) => {
        const isAnn = p._cat === "annule";
        const badgeStyle = isAnn ? "background:#fff1f2;color:#be123c;" : "background:#fffbeb;color:#b45309;";
        const repeatBadge =
          p._occurrences >= 2
            ? `<span style="margin-left:5px;padding:1px 6px;border-radius:5px;font-size:10px;font-weight:700;background:#ede9fe;color:#5b21b6;" title="Ce code colis apparaît ${p._occurrences} fois sur la période">🔁 ${p._occurrences}j</span>`
            : "";
        const phoneRaw = cleanPhoneDisplay(p.telephone);
        const phoneHtml = phoneRaw
          ? `<a href="tel:${escHtml(phoneRaw)}" style="color:#2563eb;text-decoration:none;font-weight:600;white-space:nowrap;">${escHtml(phoneRaw)}</a>`
          : "-";
        const priceHtml = p.prix
          ? `<strong style="color:#0f172a;white-space:nowrap;">${escHtml(p.prix)}</strong>`
          : "-";
        return `
          <tr>
            <td class="num" style="color:#64748b;">${idx + 1}</td>
            <td style="white-space:nowrap;">${escHtml(p._workDate || p.date || "-")}</td>
            <td style="font-weight:700;color:#0f172a;white-space:nowrap;">${escHtml(p.colis || "-")}${repeatBadge}</td>
            <td><strong>${escHtml(p._riderName)}</strong></td>
            <td class="num">${escHtml(p._tourneeId)}</td>
            <td><span style="padding:2px 7px;border-radius:6px;font-size:11px;font-weight:700;${badgeStyle}">${isAnn ? "❌ Annulé" : "⏸️ Ajourné"}</span></td>
            <td>${escHtml(p._statutClean)}</td>
            <td style="color:#334155;">${escHtml(p._motifClean)}</td>
            <td style="color:#0f172a;font-size:12px;">${escHtml(p.client || "-")}</td>
            <td style="font-size:12px;white-space:nowrap;">${phoneHtml}</td>
            <td class="num" style="font-size:12px;white-space:nowrap;">${priceHtml}</td>
          </tr>
        `;
      })
      .join("");

    const missingInfoCount = allP.filter((p) => p && p.colis && (!p.client || !cleanPhoneDisplay(p.telephone) || !p.prix)).length;
    contentContainer.innerHTML = `
      <div class="subtoolbar">
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="badge-btn p-cat-btn ${state.parcelFilterCat === "all" ? "active" : ""}" data-cat="all">Tous (${allP.length})</button>
          <button type="button" class="badge-btn p-cat-btn ${state.parcelFilterCat === "ajourne" ? "active" : ""}" data-cat="ajourne">⏸️ Ajournés (${allP.filter((x) => x._cat === "ajourne").length})</button>
          <button type="button" class="badge-btn p-cat-btn ${state.parcelFilterCat === "annule" ? "active" : ""}" data-cat="annule">❌ Annulés (${allP.filter((x) => x._cat === "annule").length})</button>
          <button type="button" class="badge-btn p-cat-btn ${state.parcelFilterCat === "repeat" ? "active" : ""}" data-cat="repeat">🔁 Récidives ≥2j (${analytics.repeatParcelsCount})</button>
          ${missingInfoCount > 0 ? `<button type="button" class="badge-btn" id="pEnrichMissingBtn" style="background:#eef2ff;color:#4338ca;border-color:#a5b4fc;">👤 Charger ${missingInfoCount} infos GoFleet</button>` : ""}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <input type="text" id="pQuickSearch" value="${escHtml(state.parcelSearchText)}" placeholder="Filtrer code colis, client, EDL..." style="padding:6px 10px;border-radius:8px;border:1px solid #cbd5e1;font-size:12px;min-width:190px;" />
          <select id="pRiderSelect" style="padding:6px 8px;border-radius:8px;border:1px solid #cbd5e1;font-size:12px;">
            <option value="">Tous les livreurs</option>
            ${riderOptions.map((rn) => `<option value="${escHtml(rn)}" ${state.parcelFilterRider === rn ? "selected" : ""}>${escHtml(rn)}</option>`).join("")}
          </select>
          <select id="pStatusSelect" style="padding:6px 8px;border-radius:8px;border:1px solid #cbd5e1;font-size:12px;">
            <option value="">Tous les statuts</option>
            ${statusOptions.map((st) => `<option value="${escHtml(st)}" ${state.parcelFilterStatus === st ? "selected" : ""}>${escHtml(st)}</option>`).join("")}
          </select>
          <select id="pLimitSelect" style="padding:6px 8px;border-radius:8px;border:1px solid #cbd5e1;font-size:12px;">
            <option value="100" ${state.parcelLimit === 100 ? "selected" : ""}>100 lignes</option>
            <option value="500" ${state.parcelLimit === 500 ? "selected" : ""}>500 lignes</option>
            <option value="0" ${state.parcelLimit === 0 ? "selected" : ""}>Tout (${filtered.length})</option>
          </select>
        </div>
      </div>

      <div class="card" style="overflow-x:auto;">
        <div style="padding:10px 16px;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:12px;color:#475569;display:flex;justify-content:space-between;">
          <span><strong>${filtered.length}</strong> colis correspondant(s) ${shown.length < filtered.length ? `(affichage des ${shown.length} premiers)` : ""}</span>
          <span>Trié du plus récent au plus ancien</span>
        </div>
        <table>
          <thead>
            <tr>
              <th class="num">N°</th>
              <th>Date</th>
              <th>Code Colis</th>
              <th>Livreur</th>
              <th class="num">Tournée</th>
              <th>Catégorie</th>
              <th>Statut</th>
              <th>Motif / Raison</th>
              <th>Client</th>
              <th>Téléphone</th>
              <th class="num">Prix</th>
            </tr>
          </thead>
          <tbody>${rowsHtml || `<tr><td colspan="11" style="text-align:center;padding:24px;color:#64748b;">Aucun colis ne correspond à ce filtre.</td></tr>`}</tbody>
        </table>
      </div>
    `;

    contentContainer.querySelectorAll(".p-cat-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.parcelFilterCat = btn.getAttribute("data-cat") || "all";
        renderByParcel(analytics);
      });
    });
    const pSearch = document.getElementById("pQuickSearch");
    if (pSearch) {
      pSearch.addEventListener("input", () => {
        state.parcelSearchText = pSearch.value;
        renderByParcel(analytics);
        const refocused = document.getElementById("pQuickSearch");
        if (refocused) {
          refocused.focus();
          refocused.setSelectionRange(refocused.value.length, refocused.value.length);
        }
      });
    }
    const pRiderSel = document.getElementById("pRiderSelect");
    if (pRiderSel) {
      pRiderSel.addEventListener("change", () => {
        state.parcelFilterRider = pRiderSel.value;
        renderByParcel(analytics);
      });
    }
    const pStatusSel = document.getElementById("pStatusSelect");
    if (pStatusSel) {
      pStatusSel.addEventListener("change", () => {
        state.parcelFilterStatus = pStatusSel.value;
        renderByParcel(analytics);
      });
    }
    const pLimSel = document.getElementById("pLimitSelect");
    if (pLimSel) {
      pLimSel.addEventListener("change", () => {
        state.parcelLimit = Number(pLimSel.value);
        renderByParcel(analytics);
      });
    }
    const pEnrichBtn = document.getElementById("pEnrichMissingBtn");
    if (pEnrichBtn) {
      pEnrichBtn.addEventListener("click", () => {
        enrichLoadedRowsFromGoFleet({ auto: false });
      });
    }
  }

  function renderByStatus(analytics) {
    if (state.rows.length === 0) {
      contentContainer.innerHTML = `<div class="card" style="padding:36px;text-align:center;color:#64748b;">Aucune donnée trouvée dans <strong>marjane</strong> pour ces filtres.</div>`;
      return;
    }

    const totalNd = Math.max(1, analytics.allParcels.length);

    const statusRowsHtml = analytics.statusList
      .map((s) => {
        const pct = ((s.count / totalNd) * 100).toFixed(1);
        const isAnn = s.cat === "annule";
        return `
          <tr>
            <td><span style="padding:2px 7px;border-radius:6px;font-size:11px;font-weight:700;${isAnn ? "background:#fff1f2;color:#be123c;" : "background:#fffbeb;color:#b45309;"}">${isAnn ? "❌ Annulé" : "⏸️ Ajourné"}</span></td>
            <td><strong>${escHtml(s.key)}</strong></td>
            <td class="num"><strong>${s.count}</strong></td>
            <td class="num" style="color:#2563eb;font-weight:700;">${pct}%</td>
            <td style="font-size:11.5px;color:#475569;">${Array.from(s.riders).sort().map(escHtml).join(", ")}</td>
          </tr>
        `;
      })
      .join("");

    const recommendedAction = (m) => {
      const lm = String(m.label || "").toLowerCase();
      if (m.cat === "annule") {
        if (lm.includes("edl 5") || lm.includes("refus") || lm.includes("prix")) return "📦 Retour Hub immédiat (Motif client — Défense SLA)";
        if (lm.includes("edl 6") || lm.includes("grc")) return "🛡️ Déjà annulé GRC/APP (Hors responsabilité livreur)";
        return "❌ Retour stock Hub & contrôle caisse";
      }
      if (lm.includes("injoignable") || lm.includes("absent") || lm.includes("edl 1") || lm.includes("edl 2")) return "📞 Relance téléphone / SMS & reprogrammation J+1";
      if (lm.includes("report") || lm.includes("date")) return "📅 Reprogrammer à la date demandée par le client";
      return "🔄 Relance J+1 / suivi caisse";
    };

    const motifCardsHtml = analytics.motifList
      .map((m) => {
        const isOpen = state.expandedStatusKeys.has(m.key);
        const pct = ((m.count / totalNd) * 100).toFixed(1);
        const isAnn = m.cat === "annule";
        return `
          <div class="rider-card ${isOpen ? "open" : ""}" data-status-key="${escHtml(m.key)}">
            <div class="rider-header status-card-header" style="grid-template-columns:1.5fr auto auto auto;">
              <div>
                <div class="rider-title">
                  <span>${isOpen ? "▾" : "▸"}</span>
                  <span>${isAnn ? "❌" : "⏸️"} ${escHtml(m.label)}</span>
                  ${m.edlTag ? `<span class="pill pill-slate" style="font-size:10.5px;">${escHtml(m.edlTag)}</span>` : ""}
                </div>
                <div class="rider-meta">${escHtml(recommendedAction(m))} • Livreurs : ${Array.from(m.riders).map(escHtml).join(", ")}</div>
              </div>
              <span class="pill ${isAnn ? "pill-rose" : "pill-amber"}">${m.count} colis</span>
              <div class="rate-badge" style="background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;">${pct}%</div>
              <span class="pill pill-slate">${m.riders.size} livreur(s)</span>
            </div>
            <div class="rider-body" style="overflow-x:auto;">
              ${renderParcelTable(m.parcels)}
            </div>
          </div>
        `;
      })
      .join("");

    contentContainer.innerHTML = `
      <div class="card" style="padding:16px 18px;margin-bottom:14px;overflow-x:auto;">
        <div class="panel-header" style="margin-bottom:10px;">
          <div>
            <div class="panel-title">🏷️ Synthèse par Statut Colis (Sur ${analytics.allParcels.length} Non-Livrés)</div>
            <div class="panel-sub">Volume global : ${analytics.livree} Livrés (${analytics.rate.toFixed(1)}%) • ${analytics.ajourne} Ajournés • ${analytics.annule} Annulés • ${analytics.retRec + analytics.retNon} Retours</div>
          </div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Catégorie</th>
              <th>Statut Colis</th>
              <th class="num">Nb Colis</th>
              <th class="num">% Non Livrés</th>
              <th>Livreurs concernés</th>
            </tr>
          </thead>
          <tbody>${statusRowsHtml || `<tr><td colspan="5" style="text-align:center;padding:20px;color:#059669;">✅ 100% livré — aucun statut d'échec</td></tr>`}</tbody>
        </table>
      </div>

      <div style="margin-bottom:8px;font-size:13.5px;font-weight:800;color:#0f172a;">📋 Détail par Motif / Code EDL (Cliquer pour voir les colis)</div>
      ${motifCardsHtml || `<div class="card" style="padding:24px;text-align:center;color:#059669;font-weight:600;">✅ Aucun motif d'échec ou d'ajournement.</div>`}
    `;

    contentContainer.querySelectorAll(".status-card-header").forEach((hdr) => {
      hdr.addEventListener("click", () => {
        const card = hdr.closest(".rider-card");
        const key = card.getAttribute("data-status-key");
        if (state.expandedStatusKeys.has(key)) {
          state.expandedStatusKeys.delete(key);
          card.classList.remove("open");
        } else {
          state.expandedStatusKeys.add(key);
          card.classList.add("open");
        }
      });
    });
  }

  function renderParcelTable(parcels, expectedNonLivree = 0) {
    if (!parcels || parcels.length === 0) {
      if (expectedNonLivree > 0) {
        return `<div style="padding:14px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;color:#92400e;font-weight:600;font-size:12.5px;">⚠️ ${expectedNonLivree} colis non livré(s) enregistré(s) sur Caissier — détail des codes colis non encore extrait pour cette journée.</div>`;
      }
      return `<div style="padding:14px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;color:#065f46;font-weight:600;font-size:12.5px;">🎉 100% des colis assignés ont été livrés sur cette sélection — aucun échec ou annulation.</div>`;
    }
    const rowsHtml = parcels
      .map((p) => {
        const isAnn = p.category === "annule" || /annul|refus/i.test(p.statut || "");
        const badgeStyle = isAnn
          ? "background:#fff1f2;color:#be123c;"
          : "background:#fffbeb;color:#b45309;";
        const badgeLabel = isAnn ? "❌ Annulé" : "⏸️ Ajourné";
        const phoneRaw = cleanPhoneDisplay(p.telephone);
        const phoneHtml = phoneRaw
          ? `<a href="tel:${escHtml(phoneRaw)}" style="color:#2563eb;text-decoration:none;font-weight:600;white-space:nowrap;">${escHtml(phoneRaw)}</a>`
          : "-";
        const priceHtml = p.prix
          ? `<strong style="color:#0f172a;white-space:nowrap;">${escHtml(p.prix)}</strong>`
          : "-";
        return `
          <tr>
            <td style="white-space:nowrap;">${escHtml(p._workDate || p.date || "-")}</td>
            <td style="font-weight:700;color:#0f172a;white-space:nowrap;">${escHtml(p.colis || "-")}</td>
            <td><span style="padding:2px 7px;border-radius:6px;font-size:11px;font-weight:700;${badgeStyle}">${badgeLabel}</span></td>
            <td>${escHtml(p.statut || "-")}</td>
            <td style="color:#334155;">${escHtml(p.raisonAnnulation || "-")}</td>
            <td style="color:#0f172a;font-size:12px;">${escHtml(p.client || "-")}</td>
            <td style="font-size:12px;white-space:nowrap;">${phoneHtml}</td>
            <td class="num" style="font-size:12px;white-space:nowrap;">${priceHtml}</td>
          </tr>
        `;
      })
      .join("");

    return `
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Code Colis</th>
            <th>Catégorie</th>
            <th>Statut</th>
            <th>Motif / Raison</th>
            <th>Client</th>
            <th>Téléphone</th>
            <th class="num">Prix</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  }

  function renderByRider(analytics = null) {
    const a = analytics || state.lastAnalytics || computeAnalytics(state.rows);
    const list = [...(a.riderList || [])];

    const sortMode = sortSelect.value;
    list.sort((aItem, bItem) => {
      if (sortMode === "rateAsc") return aItem.rate - bItem.rate;
      if (sortMode === "rateDesc") return bItem.rate - aItem.rate;
      if (sortMode === "volumeDesc") return bItem.total - aItem.total;
      return aItem.name.localeCompare(bItem.name);
    });

    if (list.length === 0) {
      contentContainer.innerHTML = `<div class="card" style="padding:36px;text-align:center;color:#64748b;">Aucune donnée trouvée dans <strong>marjane</strong> pour ces filtres.</div>`;
      return;
    }

    // Auto-expand first rider if none expanded yet
    if (state.expandedRiders.size === 0 && list.length <= 4) {
      list.forEach((g) => state.expandedRiders.add(g.key));
    } else if (state.expandedRiders.size === 0) {
      state.expandedRiders.add(list[0].key);
    }

    contentContainer.innerHTML = list
      .map((g) => {
        const isOpen = state.expandedRiders.has(g.key);
        const delivPct = g.total > 0 ? (g.livree / g.total) * 100 : 0;
        const ajPct = g.total > 0 ? (g.ajourne / g.total) * 100 : 0;
        const anPct = g.total > 0 ? (g.annule / g.total) * 100 : 0;
        const unclassPct = g.total > 0 ? Math.max(0, 100 - delivPct - ajPct - anPct) : 0;

        const rateStyle =
          g.rate >= 90
            ? "background:#ecfdf5;color:#059669;border:1px solid #a7f3d0;"
            : g.rate >= 80
              ? "background:#fffbeb;color:#b45309;border:1px solid #fde68a;"
              : "background:#fff1f2;color:#e11d48;border:1px solid #fecdd3;";

        const tourneesList = Array.from(g.tournees).slice(0, 4).map((t) => `#${t}`).join(", ");
        const daysRowsHtml = g.days
          .slice()
          .sort((aRow, bRow) => String(bRow.work_date).localeCompare(String(aRow.work_date)))
          .map((d) => {
            const dTot = Number(d.total_colis) || 0;
            const dRawNon = Number(d.non_livree) || 0;
            let dLiv = Number(d.livree) || 0;
            if (dTot > 0 && dRawNon > 0 && dLiv + dRawNon > dTot) dLiv = Math.max(0, dTot - dRawNon);
            const dr = dTot > 0 ? ((dLiv / dTot) * 100).toFixed(1) : "0.0";
            const drCol = Number(dr) >= 80 ? "#059669" : "#e11d48";
            const dAj = typeof d._resolvedAj === "number" ? d._resolvedAj : (Number(d.ajourne) || 0);
            const dAn = typeof d._resolvedAn === "number" ? d._resolvedAn : (Number(d.annule) || 0);
            const dUnclass = typeof d._resolvedUnclass === "number" ? d._resolvedUnclass : 0;
            return `
              <tr>
                <td><strong>${escHtml(formatFrDay(d.work_date))}</strong></td>
                <td class="num">${escHtml(d.tournee_id || "-")}</td>
                <td class="num"><strong>${dTot}</strong></td>
                <td class="num" style="color:#059669;font-weight:700;">${dLiv}</td>
                <td class="num" style="color:#b45309;font-weight:700;">${dAj}${dUnclass > 0 ? ` <span style="font-size:10px;color:#64748b;" title="${dUnclass} non classé(s)">(+${dUnclass}?)</span>` : ""}</td>
                <td class="num" style="color:#e11d48;font-weight:700;">${dAn}</td>
                <td class="num">${Number(d.retour_recupere) || 0} / ${Number(d.retour_non_recupere) || 0}</td>
                <td class="num" style="color:${drCol};font-weight:700;">${dr}%</td>
              </tr>
            `;
          })
          .join("");

        return `
          <div class="rider-card ${isOpen ? "open" : ""}" data-rider-key="${escHtml(g.key)}">
            <div class="rider-header">
              <div>
                <div class="rider-title">
                  <span>${isOpen ? "▾" : "▸"}</span>
                  <span>🛵 ${escHtml(g.name)}</span>
                </div>
                <div class="rider-meta">
                  📅 <strong>${g.days.length}</strong> jour(s) archivé(s) ${tourneesList ? `• Tournées : ${escHtml(tourneesList)}` : ""}
                </div>
              </div>

              <div class="progress-wrap">
                <div class="progress-bar" title="Livrés / Ajournés / Annulés">
                  <div class="bar-deliv" style="width:${delivPct.toFixed(1)}%"></div>
                  <div class="bar-aj" style="width:${ajPct.toFixed(1)}%"></div>
                  <div class="bar-an" style="width:${anPct.toFixed(1)}%"></div>
                  ${unclassPct > 0.1 ? `<div style="width:${unclassPct.toFixed(1)}%;height:100%;background:#94a3b8;" title="Non détaillés"></div>` : ""}
                </div>
                <div class="progress-legend">
                  <span>🟢 Livrés: <strong>${g.livree}</strong></span>
                  <span>🟡 Ajournés: <strong>${g.ajourne}</strong></span>
                  <span>🔴 Annulés: <strong>${g.annule}</strong></span>
                  ${g.unclassified > 0 ? `<span style="color:#64748b;">⚪ Sans détail: <strong>${g.unclassified}</strong></span>` : ""}
                  <span>📦 Total: <strong>${g.total}</strong></span>
                </div>
              </div>

              <div class="pill-row">
                <span class="pill pill-green">✅ ${g.livree} livrés</span>
                <span class="pill pill-amber">⏸ ${g.ajourne} aj.</span>
                <span class="pill pill-rose">❌ ${g.annule} ann.</span>
              </div>

              <div class="rate-badge" style="${rateStyle}">${g.rate.toFixed(1)}%</div>
            </div>

            <div class="rider-body">
              <div class="split-grid">
                <div class="subpanel">
                  <h4>
                    <span>✅ Résumé Livraisons (${g.days.length} jour(s))</span>
                    <span class="pill pill-green">${g.livree} / ${g.total}</span>
                  </h4>
                  <div style="display:flex;flex-direction:column;gap:8px;font-size:12.5px;color:#334155;">
                    <div>• <strong>Colis Livrés :</strong> <span style="color:#059669;font-weight:700;">${g.livree}</span> (${g.rate.toFixed(1)}% • Corrigé : ${g.correctedRate.toFixed(1)}%)</div>
                    <div>• <strong>Colis Non Livrés :</strong> ${g.ajourne} ajourné(s) + ${g.annule} annulé(s)${g.unclassified > 0 ? ` + ${g.unclassified} sans détail` : ""}</div>
                    <div>• <strong>Retours :</strong> ${g.retRec} récupéré(s), ${g.retNon} non récupéré(s)</div>
                    <div>• <strong>Objectif SLA 80% :</strong> ${g.rate >= 80 ? "✅ Respecté sur la période" : `⚠️ Manque ${Math.max(1, Math.ceil(g.total * 0.8) - g.livree)} colis pour 80%`}</div>
                  </div>
                </div>

                <div class="subpanel" style="overflow-x:auto;">
                  <h4>
                    <span>📅 Détail Jour par Jour</span>
                    <span class="pill pill-slate">${g.days.length} tournée(s)</span>
                  </h4>
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th class="num">Tournée</th>
                        <th class="num">Total</th>
                        <th class="num">Livrés</th>
                        <th class="num">Ajourné</th>
                        <th class="num">Annulé</th>
                        <th class="num">Ret. (R/NR)</th>
                        <th class="num">Taux</th>
                      </tr>
                    </thead>
                    <tbody>${daysRowsHtml}</tbody>
                  </table>
                </div>
              </div>

              <div class="subpanel" style="overflow-x:auto;">
                <h4>
                  <span>📋 Colis Non Livrés (Ce qui n'a pas été livré &amp; Motifs)</span>
                  <span class="pill pill-rose">${g.parcels.length} colis détaillé(s)</span>
                </h4>
                ${renderParcelTable(g.parcels, g.nonLivree)}
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    contentContainer.querySelectorAll(".rider-header").forEach((hdr) => {
      hdr.addEventListener("click", () => {
        const card = hdr.closest(".rider-card");
        const key = card.getAttribute("data-rider-key");
        if (state.expandedRiders.has(key)) {
          state.expandedRiders.delete(key);
          card.classList.remove("open");
        } else {
          state.expandedRiders.add(key);
          card.classList.add("open");
        }
      });
    });
  }

  function renderByDate() {
    const byDate = new Map();
    state.rows.forEach((r) => {
      const d = r.work_date || "Inconnu";
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d).push(r);
    });

    const sortedDates = Array.from(byDate.keys()).sort().reverse();
    if (sortedDates.length === 0) {
      contentContainer.innerHTML = `<div class="card" style="padding:36px;text-align:center;color:#64748b;">Aucune donnée trouvée pour ces filtres.</div>`;
      return;
    }

    const resolveRowCounts = (r) => {
      const parcels = Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels : [];
      let aj = Number(r.ajourne) || 0;
      let an = Number(r.annule) || 0;
      const rawNon = Number(r.non_livree) || 0;
      if (parcels.length > 0 && ((aj === 0 && an === 0) || (rawNon > 0 && parcels.length >= aj + an))) {
        let pa = 0;
        let pc = 0;
        parcels.forEach((p) => {
          const st = String(p?.statut || "").toLowerCase();
          const rs = String(p?.raisonAnnulation || "").toLowerCase();
          if (p?.category === "annule" || st.includes("annul") || st.includes("refus") || rs.includes("annul") || rs.includes("refus")) pc++;
          else pa++;
        });
        aj = pa;
        an = pc;
      }
      return { aj, an, parcels };
    };

    contentContainer.innerHTML = sortedDates
      .map((dateIso) => {
        const dayRows = byDate.get(dateIso);
        let dTot = 0, dLiv = 0, dAj = 0, dAn = 0;
        dayRows.forEach((r) => {
          const { aj, an } = resolveRowCounts(r);
          const rTot = Number(r.total_colis) || 0;
          const rRawNon = Number(r.non_livree) || 0;
          let rLiv = Number(r.livree) || 0;
          if (rTot > 0 && rRawNon > 0 && rLiv + rRawNon > rTot) rLiv = Math.max(0, rTot - rRawNon);
          dTot += rTot;
          dLiv += rLiv;
          dAj += aj;
          dAn += an;
        });
        const dRate = dTot > 0 ? ((dLiv / dTot) * 100).toFixed(1) : "0.0";

        const rowsHtml = dayRows
          .map((r, idx) => {
            const rTot = Number(r.total_colis) || 0;
            const rRawNon = Number(r.non_livree) || 0;
            let rLiv = Number(r.livree) || 0;
            if (rTot > 0 && rRawNon > 0 && rLiv + rRawNon > rTot) rLiv = Math.max(0, rTot - rRawNon);
            const rr = rTot > 0 ? ((rLiv / rTot) * 100).toFixed(1) : "0.0";
            const { aj, an, parcels } = resolveRowCounts(r);
            const uid = `day_${dateIso}_${idx}`;
            const parcelChips = parcels.length > 0
              ? parcels
                  .map((p) => {
                    const meta = [p.client, cleanPhoneDisplay(p.telephone), p.prix].filter(Boolean).join(" • ");
                    return `<span style="display:inline-block;margin:2px;padding:3px 7px;border-radius:5px;font-size:10.5px;background:#fff1f2;color:#9f1239;border:1px solid #fecdd3;"><strong>${escHtml(p.colis)}</strong>: ${escHtml(p.raisonAnnulation || p.statut || "-")}${meta ? ` <span style="color:#334155;">(${escHtml(meta)})</span>` : ""}</span>`;
                  })
                  .join("")
              : Number(r.non_livree) > 0
                ? `<span style="color:#b45309;font-size:11px;font-weight:600;">⚠️ ${Number(r.non_livree)} non livré(s) — détails non extraits</span>`
                : `<span style="color:#059669;font-size:11px;font-weight:600;">✅ 100% livré</span>`;

            return `
              <tr>
                <td><strong>${escHtml(r.rider_name)}</strong></td>
                <td class="num">${escHtml(r.tournee_id || "-")}</td>
                <td class="num"><strong>${rTot}</strong></td>
                <td class="num" style="color:#059669;font-weight:700;">${rLiv}</td>
                <td class="num" style="color:#b45309;font-weight:700;">${aj}</td>
                <td class="num" style="color:#e11d48;font-weight:700;">${an}</td>
                <td class="num" style="font-weight:700;color:${Number(rr) >= 80 ? "#059669" : "#e11d48"};">${rr}%</td>
                <td id="${uid}">${parcelChips}</td>
              </tr>
            `;
          })
          .join("");

        return `
          <div class="card" style="margin-bottom:14px;overflow:hidden;">
            <div style="background:#1e293b;color:#ffffff;padding:11px 18px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <strong>📅 ${escHtml(formatFrDay(dateIso))} (${escHtml(dateIso)})</strong>
              <span style="font-size:12.5px;color:#cbd5e1;">
                ${dayRows.length} livreur(s) • ✅ <strong style="color:#34d399;">${dLiv}/${dTot}</strong> livrés (${dRate}%) • ⏸ ${dAj} aj. • ❌ ${dAn} ann.
              </span>
            </div>
            <div style="overflow-x:auto;">
              <table>
                <thead>
                  <tr>
                    <th>Livreur</th>
                    <th class="num">Tournée</th>
                    <th class="num">Total</th>
                    <th class="num">Livrés</th>
                    <th class="num">Ajourné</th>
                    <th class="num">Annulé</th>
                    <th class="num">Taux %</th>
                    <th>Colis Non Livrés &amp; Motifs</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>
        `;
      })
      .join("");
  }

  async function resolveDashboardGeminiKey() {
    if (state.envGeminiKey) {
      state.geminiSource = "env";
      return state.envGeminiKey;
    }
    try {
      const envResp = await fetch(chrome.runtime.getURL("env.json"));
      if (envResp && envResp.ok) {
        const ej = await envResp.json();
        const ek = String(ej?.GEMINI_API_KEY || ej?.geminiApiKey || "").trim();
        if (ek) {
          state.envGeminiKey = ek;
          state.geminiSource = "env";
          return ek;
        }
      }
    } catch (_) {}
    try {
      const st = await chrome.storage.local.get({ gofleet_gemini_api_key: "" });
      const sk = String(st?.gofleet_gemini_api_key || "").trim();
      if (sk) {
        state.geminiSource = "storage";
        return sk;
      }
    } catch (_) {}
    state.geminiSource = "none";
    return "";
  }

  async function refreshAiBadge() {
    if (!aiKeyBadge) return;
    const key = await resolveDashboardGeminiKey();
    if (key) {
      aiKeyBadge.textContent = state.geminiSource === "env" ? "🔑 Gemini Prêt (env.json)" : "🔑 Gemini Prêt";
      aiKeyBadge.className = "pill pill-green";
    } else {
      aiKeyBadge.textContent = "⚠️ Clé Gemini absente (Mode Local)";
      aiKeyBadge.className = "pill pill-amber";
    }
  }

  function buildDashboardAiPayload(analytics) {
    const datesAsc = analytics.dailySeries.map((d) => d.date);
    return {
      period: {
        dateFrom: datesAsc[0] || "",
        dateTo: datesAsc[datesAsc.length - 1] || "",
        daysCount: datesAsc.length,
        ridersCount: analytics.riderList.length,
      },
      kpis: {
        totalColis: analytics.total,
        livres: analytics.livree,
        ajournes: analytics.ajourne,
        annules: analytics.annule,
        retoursRecuperes: analytics.retRec,
        retoursNonRecuperes: analytics.retNon,
        tauxBrutPct: Number(analytics.rate.toFixed(2)),
        tauxCorrigeHorsFacteursClientPct: Number(analytics.correctedRate.toFixed(2)),
        clientOutOfControlCount: analytics.clientAnnulTotal,
        repeatParcelsCount: analytics.repeatParcelsCount,
        slaTargetPct: 80,
      },
      dailyTrend: analytics.dailySeries.map((d) => ({
        date: d.date,
        total: d.total,
        livree: d.livree,
        ajourne: d.ajourne,
        annule: d.annule,
        ratePct: Number(d.rate.toFixed(1)),
      })),
      riders: [...analytics.riderList]
        .sort((a, b) => a.rate - b.rate)
        .map((r) => {
          const mCounts = new Map();
          r.parcels.forEach((p) => {
            const lbl = p._motifClean && p._motifClean !== "-" ? p._motifClean : p._statutClean;
            mCounts.set(lbl, (mCounts.get(lbl) || 0) + 1);
          });
          const topMotifs = Array.from(mCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([m, c]) => `${m} (${c})`);
          return {
            rider: r.name,
            daysWorked: r.days.length,
            total: r.total,
            livree: r.livree,
            ajourne: r.ajourne,
            annule: r.annule,
            ratePct: Number(r.rate.toFixed(1)),
            correctedRatePct: Number(r.correctedRate.toFixed(1)),
            neededFor80: r.neededFor80,
            topMotifs,
          };
        }),
      topStatuses: analytics.statusList.slice(0, 10).map((s) => ({
        status: s.key,
        category: s.cat,
        count: s.count,
      })),
      topMotifsEdl: analytics.motifList.slice(0, 12).map((m) => ({
        motif: m.label,
        edl: m.edlTag || null,
        category: m.cat,
        count: m.count,
        riders: Array.from(m.riders),
      })),
      repeatFailedParcels: Array.from(
        analytics.allParcels
          .filter((p) => (p._occurrences || 1) >= 2)
          .reduce((map, p) => {
            const k = p.colis;
            if (!map.has(k)) {
              map.set(k, { colis: k, occurrences: p._occurrences, rider: p._riderName, motif: p._motifClean });
            }
            return map;
          }, new Map())
          .values()
      ).slice(0, 15),
    };
  }

  function buildLocalFallbackAiReport(analytics, userQuestion = "") {
    const under = analytics.underSlaRiders;
    const topM = analytics.motifList[0];
    const totalNd = Math.max(1, analytics.allParcels.length);

    return {
      _engine: "local",
      headline: userQuestion
        ? `Réponse Schéma : "${userQuestion}"`
        : `${analytics.rate.toFixed(1)}% Brut ➔ ${analytics.correctedRate.toFixed(1)}% Corrigé (Cible 80%)`,
      answerSchema: {
        title: userQuestion ? `Analyse visuelle : ${userQuestion}` : "Chaîne Causale SLA",
        kpiChips: [
          { label: "Taux Brut", value: `${analytics.rate.toFixed(1)}%`, tone: analytics.rate >= 80 ? "ok" : "danger" },
          { label: "Taux Corrigé", value: `${analytics.correctedRate.toFixed(1)}%`, tone: analytics.correctedRate >= 80 ? "ok" : "warn" },
          { label: "Sous 80%", value: `${under.length} livreur(s)`, tone: under.length > 0 ? "danger" : "ok" },
          { label: "Motif #1", value: topM ? `${topM.edlTag || topM.label.slice(0, 14)} (${topM.count})` : "Aucun", tone: "warn" },
        ],
        flowSteps: [
          { title: `${analytics.total} Colis`, sub: `${analytics.dailySeries.length} jour(s)`, tone: "info" },
          { title: `${analytics.livree} Livrés`, sub: `${analytics.rate.toFixed(1)}% brut`, tone: analytics.rate >= 80 ? "ok" : "warn" },
          { title: `${analytics.ajourne} Ajournés`, sub: "Relance J+1", tone: "warn" },
          { title: `${analytics.annule} Annulés EDL`, sub: `-${analytics.clientAnnulTotal} clients`, tone: "danger" },
          { title: `${analytics.correctedRate.toFixed(1)}%`, sub: "SLA Corrigé", tone: analytics.correctedRate >= 80 ? "ok" : "warn" },
        ],
      },
      riderBadges: [...analytics.riderList]
        .sort((a, b) => a.rate - b.rate)
        .map((r) => ({
          rider: r.name,
          ratePct: Number(r.rate.toFixed(1)),
          correctedPct: Number(r.correctedRate.toFixed(1)),
          tag: `${r.ajourne} aj • ${r.annule} ann`,
          status: r.rate >= 80 ? "ok" : r.correctedRate >= 80 ? "watch" : "critical",
        })),
      statusFocus: analytics.motifList.slice(0, 6).map((m) => ({
        label: m.edlTag ? `${m.edlTag} • ${m.label}` : m.label,
        count: m.count,
        pct: Math.round((m.count / totalNd) * 100),
        action: m.cat === "annule" ? "Retour Hub" : "Relance J+1",
        tone: m.cat === "annule" ? "danger" : "warn",
      })),
      actionChips: [
        {
          priority: "P1",
          target: under.length > 0 ? `Coach ${under.length} livreur(s)` : "Maintien SLA ≥80%",
          metric: under.length > 0 ? `+${under.reduce((s, r) => s + r.neededFor80, 0)} colis` : "✅ OK",
        },
        {
          priority: "P2",
          target: topM ? (topM.edlTag || topM.label.slice(0, 22)) : "Suivi J+1",
          metric: topM ? `${topM.count} colis` : "0",
        },
        {
          priority: "P3",
          target: "Récidives ≥2j",
          metric: `${analytics.repeatParcelsCount} colis`,
        },
      ],
      defenseSummaryText: `Partenariat Marjane Mall : taux brut ${analytics.rate.toFixed(1)}% (${analytics.livree}/${analytics.total}), taux corrigé hors facteurs clients (EDL 5/6, refus, injoignables) à ${analytics.correctedRate.toFixed(1)}%. ${analytics.ajourne} ajournés en relance J+1, ${analytics.annule} annulés clients.`,
    };
  }

  function renderAiReport(report) {
    if (!aiReportContainer || !report) return;
    state.lastAiReport = report;
    aiReportContainer.style.display = "block";
    if (copyAiReportBtn) copyAiReportBtn.style.display = "inline-flex";

    const engineBadge =
      report._engine === "gemini"
        ? `<span class="pill pill-green" style="background:#e0e7ff;color:#4338ca;">✨ Gemini 2.5 (Schéma)</span>`
        : `<span class="pill pill-amber">⚙️ Schéma Local${report._fallbackReason ? ` (${escHtml(report._fallbackReason)})` : ""}</span>`;

    const schema = report.answerSchema || {};
    const kpiChips = Array.isArray(schema.kpiChips) ? schema.kpiChips : [];
    const flowSteps = Array.isArray(schema.flowSteps) ? schema.flowSteps : [];
    const riderBadges = Array.isArray(report.riderBadges)
      ? report.riderBadges
      : Array.isArray(report.riderInsights)
        ? report.riderInsights.map((x) => ({
            rider: x.rider,
            ratePct: parseFloat(String(x.analysis || "").match(/([\d.]+)%/)?.[1] || "0") || 0,
            tag: String(x.analysis || "").slice(0, 28),
            status: x.status || "watch",
          }))
        : [];
    const statusFocus = Array.isArray(report.statusFocus) ? report.statusFocus : [];
    const actionChips = Array.isArray(report.actionChips)
      ? report.actionChips
      : Array.isArray(report.actionPlan)
        ? report.actionPlan.map((a, i) => ({ priority: `P${i + 1}`, target: String(a).slice(0, 42), metric: "Action" }))
        : [];

    const toneColor = (t) =>
      t === "ok" ? "#059669" : t === "danger" ? "#e11d48" : t === "warn" ? "#d97706" : "#2563eb";

    const chipsHtml = kpiChips
      .map(
        (c) => `
          <div class="schema-kpi-chip" style="border-top:3px solid ${toneColor(c.tone)};">
            <div class="lbl">${escHtml(c.label || "-")}</div>
            <div class="val" style="color:${toneColor(c.tone)};">${escHtml(c.value || "-")}</div>
          </div>
        `
      )
      .join("");

    const flowHtml = flowSteps
      .map(
        (st, i) => `
          ${i > 0 ? `<div class="schema-arrow">➔</div>` : ""}
          <div class="schema-node ${escHtml(st.tone || "info")}">
            <div style="font-size:13px;font-weight:800;color:#0f172a;">${escHtml(st.title || "-")}</div>
            <div style="font-size:10.5px;font-weight:600;color:#475569;">${escHtml(st.sub || "")}</div>
          </div>
        `
      )
      .join("");

    const riderBarsHtml = riderBadges
      .map((r) => {
        const pct = Math.max(0, Math.min(100, Number(r.ratePct) || 0));
        const col = r.status === "ok" || pct >= 80 ? "#10b981" : r.status === "watch" ? "#f59e0b" : "#ef4444";
        return `
          <div class="hbar-row" style="margin-bottom:7px;">
            <div class="hbar-meta">
              <span><strong>🛵 ${escHtml(r.rider || "-")}</strong></span>
              <span>
                <strong style="color:${col};">${pct.toFixed(1)}%</strong>
                <span class="pill pill-slate" style="padding:1px 6px;font-size:10px;margin-left:4px;">${escHtml(r.tag || "")}</span>
              </span>
            </div>
            <div class="hbar-track" style="height:8px;">
              <div class="hbar-fill" style="width:${pct.toFixed(1)}%;background:${col};"></div>
              <div class="sla-marker"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const maxSt = Math.max(1, ...statusFocus.map((s) => Number(s.count) || 0));
    const statusBarsHtml = statusFocus
      .map((s) => {
        const w = Math.min(100, ((Number(s.count) || 0) / maxSt) * 100);
        const col = s.tone === "danger" ? "#ef4444" : "#f59e0b";
        return `
          <div class="hbar-row" style="margin-bottom:7px;">
            <div class="hbar-meta">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escHtml(s.label || "-")}</span>
              <span style="white-space:nowrap;"><strong>${Number(s.count) || 0}</strong> <span style="color:#64748b;font-size:10.5px;">(${Number(s.pct) || 0}% • ${escHtml(s.action || "")})</span></span>
            </div>
            <div class="hbar-track" style="height:8px;">
              <div class="hbar-fill" style="width:${w.toFixed(1)}%;background:${col};"></div>
            </div>
          </div>
        `;
      })
      .join("");

    const actionsHtml = actionChips
      .map(
        (a) => `
          <div class="action-chip">
            <span><span class="pill pill-slate" style="background:#e0e7ff;color:#3730a3;margin-right:6px;">${escHtml(a.priority || "P")}</span><strong>${escHtml(a.target || "")}</strong></span>
            <span class="pill pill-green">${escHtml(a.metric || "")}</span>
          </div>
        `
      )
      .join("");

    const fullTextFallback = report.defenseSummaryText || report.defenseArgumentaire || report.slaVerdict || "";

    aiReportContainer.innerHTML = `
      <div style="background:#ffffff;border:1px solid #c7d2fe;border-radius:10px;padding:9px 13px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
        <div style="font-size:13px;font-weight:800;color:#0f172a;">⚡ ${escHtml(report.headline || "Schéma Analytique")}</div>
        ${engineBadge}
      </div>

      ${chipsHtml ? `<div class="schema-kpi-strip" style="margin-bottom:10px;">${chipsHtml}</div>` : ""}

      ${
        flowHtml
          ? `<div class="schema-flow-wrap" style="margin-bottom:10px;">
              <div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;margin-bottom:7px;">🔀 ${escHtml(schema.title || "Schéma Causal & Flux")}</div>
              <div class="schema-flow-row">${flowHtml}</div>
            </div>`
          : ""
      }

      <div class="ai-report-grid">
        <div class="ai-subcard">
          <h4>👥 Livreurs vs SLA 80%</h4>
          <div>${riderBarsHtml || `<span style="color:#64748b;">-</span>`}</div>
        </div>
        <div class="ai-subcard">
          <h4>🏷️ Statuts / Codes EDL</h4>
          <div>${statusBarsHtml || `<span style="color:#059669;">✅ 0 échec</span>`}</div>
          <h4 style="margin-top:4px;">🎯 Priorités</h4>
          <div style="display:flex;flex-direction:column;gap:6px;">${actionsHtml}</div>
        </div>
      </div>

      ${
        fullTextFallback
          ? `<details class="ai-details-collapse"><summary>📄 Voir résumé texte / Argumentaire Marjane</summary><div style="margin-top:6px;line-height:1.45;">${escHtml(fullTextFallback)}</div></details>`
          : ""
      }
    `;
  }

  async function runDashboardGeminiAnalysis(userQuestion = "") {
    const myAiSeq = ++state.aiSeq;
    const analytics = state.lastAnalytics || computeAnalytics(state.rows);
    if (state.rows.length === 0) {
      showNotice("warn", "⚠️ Chargez d'abord des données depuis la table marjane avant de lancer l'analyse IA.");
      return;
    }

    const triggerBtn = userQuestion ? askAiDashboardBtn : runAiDashboardBtn;
    const origText = triggerBtn ? triggerBtn.textContent : "";
    if (runAiDashboardBtn) runAiDashboardBtn.disabled = true;
    if (askAiDashboardBtn) askAiDashboardBtn.disabled = true;
    if (triggerBtn) triggerBtn.textContent = "⏳ Génération Schéma...";
    if (aiReportContainer) {
      aiReportContainer.style.display = "block";
      aiReportContainer.innerHTML = `<div style="padding:14px;text-align:center;color:#4338ca;font-weight:700;font-size:12.5px;">🤖 Gemini génère les schémas visuels sur ${analytics.total} colis...</div>`;
    }

    try {
      const apiKey = await resolveDashboardGeminiKey();
      if (myAiSeq !== state.aiSeq) return;
      await refreshAiBadge();
      if (myAiSeq !== state.aiSeq) return;
      if (!apiKey) {
        const localRep = buildLocalFallbackAiReport(analytics, userQuestion);
        localRep._fallbackReason = "Clé absente";
        renderAiReport(localRep);
        return;
      }

      const payload = buildDashboardAiPayload(analytics);
      const questionLine = userQuestion
        ? `\nQuestion précise à traduire en KPI chips + flowSteps : "${userQuestion}"\n`
        : "";
      const activeHub = citySelect?.value || "mohammedia";
      const hubContextLabel =
        activeHub === "ALL"
          ? "Casablanca (GOF) + Mohammedia (GMH)"
          : activeHub === "casablanca"
            ? "Casablanca (GOF)"
            : "Mohammedia (GMH)";
      const prompt =
        `Tu es analyste visuel BI pour Marjane Mall — Hub ${hubContextLabel} (SLA 80%). L'utilisateur VEUT DES SCHÉMAS VISUELS CONCIS (zéro longs paragraphes ! Labels courts <= 5 mots, chiffres précis).` +
        questionLine +
        "\nAnalyse TOUT le JSON ci-dessous et retourne UNIQUEMENT ce JSON compact :\n" +
        '{\n  "headline": "string <= 10 mots (verdict chiffré)",\n  "answerSchema": {\n    "title": "string <= 6 mots",\n    "kpiChips": [ { "label": "2-3 mots", "value": "chiffre/%", "tone": "ok|warn|danger|info" } ],\n    "flowSteps": [ { "title": "chiffre + mot", "sub": "2-4 mots", "tone": "info|ok|warn|danger" } ]\n  },\n  "riderBadges": [ { "rider": "NOM", "ratePct": 77.1, "tag": "3-5 mots chiffrés", "status": "ok|watch|critical" } ],\n  "statusFocus": [ { "label": "EDL / Motif court", "count": 10, "pct": 30, "action": "2-3 mots", "tone": "warn|danger" } ],\n  "actionChips": [ { "priority": "P1|P2|P3", "target": "3-5 mots", "metric": "chiffre" } ],\n  "defenseSummaryText": "1-2 phrases courtes factuelles pour copier-coller"\n}\n' +
        "Données :\n" +
        JSON.stringify(payload);

      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
        }),
      });
      if (myAiSeq !== state.aiSeq) return;

      if (!resp.ok) {
        const localRep = buildLocalFallbackAiReport(analytics, userQuestion);
        localRep._fallbackReason = `HTTP ${resp.status}`;
        renderAiReport(localRep);
        return;
      }
      const json = await resp.json();
      if (myAiSeq !== state.aiSeq) return;
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        const localRep = buildLocalFallbackAiReport(analytics, userQuestion);
        localRep._fallbackReason = "Réponse vide";
        renderAiReport(localRep);
        return;
      }
      const parsed = JSON.parse(text);
      renderAiReport({ ...parsed, _engine: "gemini" });
    } catch (err) {
      if (myAiSeq !== state.aiSeq) return;
      const localRep = buildLocalFallbackAiReport(analytics, userQuestion);
      localRep._fallbackReason = "Erreur réseau/JSON";
      renderAiReport(localRep);
    } finally {
      if (myAiSeq === state.aiSeq) {
        if (runAiDashboardBtn) runAiDashboardBtn.disabled = false;
        if (askAiDashboardBtn) askAiDashboardBtn.disabled = false;
        if (triggerBtn) triggerBtn.textContent = origText;
      }
    }
  }

  function render() {
    const analytics = computeAnalytics(state.rows);
    state.lastAnalytics = analytics;
    updateKpis(analytics);
    renderInsightsAndCharts(analytics);
    if (riderExpandControls) {
      riderExpandControls.style.display = state.viewMode === "byRider" ? "flex" : "none";
    }
    if (state.viewMode === "byRider") renderByRider(analytics);
    else if (state.viewMode === "analytics") renderAnalyticsView(analytics);
    else if (state.viewMode === "byParcel") renderByParcel(analytics);
    else if (state.viewMode === "byStatus") renderByStatus(analytics);
    else renderByDate();
  }

  async function loadFromDatabase() {
    const mySeq = ++state.loadSeq;
    showNotice(null, "");
    const cfgRes = await sendSwMessage({ action: "dbGetConfig" });
    if (mySeq !== state.loadSeq) return;

    state.envGeminiKey = String(cfgRes?.config?.geminiApiKey || "").trim();
    refreshAiBadge();
    if (!cfgRes?.configured) {
      dbConnSubtitle.textContent = "Base Supabase non configurée";
      showNotice("warn", "⚠️ Configurez d'abord votre URL et clé API Supabase dans le popup GoFleet (Base Cloud -> Config).");
      state.rows = [];
      render();
      return;
    }

    if (citySelect) {
      citySelect.value = LOCKED_HUB_CITY;
    }
    const activeCity = LOCKED_HUB_CITY;
    const cityLabel = activeCity === "casablanca" ? "Casablanca (GOF)" : "Mohammedia (GMH)";
    dbConnSubtitle.textContent = `Connecté à ${cfgRes.config.url} (table marjane • ${cityLabel})`;
    if (cfgRes.config?.autoSync !== false) {
      await sendSwMessage({ action: "dbAutoBackfillArchive" }).catch(() => null);
      if (mySeq !== state.loadSeq) return;
    }
    const filters = {
      city: activeCity,
      dateFrom: dateFromInput.value || "",
      dateTo: dateToInput.value || "",
      riderQuery: riderInput.value.trim(),
      tourneeQuery: tourneeInput.value.trim(),
      parcelQuery: parcelInput.value.trim(),
      limit: 2000,
    };

    const res = await sendSwMessage({ action: "dbSearchRiders", filters });
    if (mySeq !== state.loadSeq) return;

    if (!res?.ok) {
      showNotice("error", `❌ Erreur Supabase : ${res?.message || "Impossible de lire la table marjane."}`);
      return;
    }

    state.rows = res.rows || [];
    state.deliveryBoys = res.deliveryBoys || [];
    state.ridersMap = res.ridersMap || {};
    const analyticsNow = computeAnalytics(state.rows);
    state.lastAnalytics = analyticsNow;
    queryCountLabel.textContent = `${state.rows.length} tournée(s) chargée(s) depuis marjane${analyticsNow.missingDetailsRowsCount > 0 ? ` • ⚠️ ${analyticsNow.missingDetailsRowsCount} sans détail colis` : ""}`;

    // Populate datalist of riders
    const uniqueNames = Array.from(new Set(state.rows.map((r) => r.rider_name).filter(Boolean))).sort();
    riderSuggestions.innerHTML = uniqueNames.map((n) => `<option value="${escHtml(n)}"></option>`).join("");

    render();

    // Silently enrich missing Client / Téléphone / Prix from GoFleet (TraitementLivreurList / ZoneColisList / GetColisHistorique)
    enrichLoadedRowsFromGoFleet({ auto: true }).catch(() => null);

    if (state.rows.length > 0) {
      const gKey = await resolveDashboardGeminiKey();
      if (mySeq !== state.loadSeq) return;
      const sig = `${filters.city}|${filters.dateFrom}|${filters.dateTo}|${filters.riderQuery}|${filters.tourneeQuery}|${filters.parcelQuery}|${state.rows.length}|${state.lastAnalytics?.total || 0}|${gKey ? "ai" : "local"}`;
      if (sig !== state.lastAiDatasetSig) {
        state.lastAiDatasetSig = sig;
        if (gKey) {
          await runDashboardGeminiAnalysis("");
        } else {
          renderAiReport(buildLocalFallbackAiReport(state.lastAnalytics, ""));
        }
      }
    } else if (aiReportContainer) {
      aiReportContainer.style.display = "none";
    }
  }

  function switchViewTab(mode, activeBtn) {
    state.viewMode = mode;
    [tabByRider, tabAnalytics, tabByParcel, tabByStatus, tabByDate].forEach((btn) => {
      if (btn) btn.classList.toggle("active", btn === activeBtn);
    });
    render();
  }

  if (tabByRider) tabByRider.addEventListener("click", () => switchViewTab("byRider", tabByRider));
  if (tabAnalytics) tabAnalytics.addEventListener("click", () => switchViewTab("analytics", tabAnalytics));
  if (tabByParcel) tabByParcel.addEventListener("click", () => switchViewTab("byParcel", tabByParcel));
  if (tabByStatus) tabByStatus.addEventListener("click", () => switchViewTab("byStatus", tabByStatus));
  if (tabByDate) tabByDate.addEventListener("click", () => switchViewTab("byDate", tabByDate));

  if (runAiDashboardBtn) {
    runAiDashboardBtn.addEventListener("click", () => runDashboardGeminiAnalysis(""));
  }
  if (askAiDashboardBtn) {
    askAiDashboardBtn.addEventListener("click", () => runDashboardGeminiAnalysis(aiQuestionInput?.value?.trim() || ""));
  }
  if (aiQuestionInput) {
    aiQuestionInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runDashboardGeminiAnalysis(aiQuestionInput.value.trim());
      }
    });
  }
  if (analyzeAiTopBtn) {
    analyzeAiTopBtn.addEventListener("click", () => {
      document.getElementById("aiStudioPanel")?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      runDashboardGeminiAnalysis(aiQuestionInput?.value?.trim() || "");
    });
  }
  if (copyAiReportBtn) {
    copyAiReportBtn.addEventListener("click", async () => {
      if (!state.lastAiReport) return;
      const r = state.lastAiReport;
      const txt = [
        `📌 ${r.headline || ""}`,
        r.directAnswer ? `\n💬 Réponse : ${r.directAnswer}` : "",
        `\n🛡️ Verdict SLA : ${r.slaVerdict || ""}`,
        `\n📄 Défense Marjane Mall :\n${r.defenseArgumentaire || ""}`,
        `\n📦 Colis & Statuts :\n${r.parcelAndStatusAnalysis || ""}`,
        `\n👥 Livreurs :\n${(r.riderInsights || []).map((x) => `- ${x.rider} [${x.status}]: ${x.analysis}`).join("\n")}`,
        `\n🎯 Plan d'action :\n${(r.actionPlan || []).map((a, i) => `${i + 1}. ${a}`).join("\n")}`,
      ]
        .filter(Boolean)
        .join("\n");
      await navigator.clipboard?.writeText?.(txt);
      const orig = copyAiReportBtn.textContent;
      copyAiReportBtn.textContent = "✅ Copié !";
      setTimeout(() => { copyAiReportBtn.textContent = orig; }, 1400);
    });
  }

  document.getElementById("expandAllBtn").addEventListener("click", () => {
    state.rows.forEach((r) => {
      if (r.rider_key) state.expandedRiders.add(r.rider_key);
    });
    renderByRider();
  });
  document.getElementById("collapseAllBtn").addEventListener("click", () => {
    state.expandedRiders.clear();
    renderByRider();
  });

  // =========================================================================
  // GoFleet Parcel Info Fetcher (ported from TraitementLivreurList / ZoneColisList / GetColisHistorique)
  // =========================================================================
  function getOrderRootPrefix(colisCode) {
    const m = String(colisCode || "").trim().toUpperCase().match(/^((?:GOF|GMH|GMK|GFS|GTG|GRB)\d{9})/);
    return m ? m[1] : "";
  }

  function findFieldCaseInsensitive(obj, keys, depth = 0) {
    if (!obj || typeof obj !== "object" || depth > 3) return null;
    if (Array.isArray(obj)) {
      for (const item of obj.slice(0, 5)) {
        const found = findFieldCaseInsensitive(item, keys, depth + 1);
        if (found !== null) return found;
      }
      return null;
    }
    const lowerMap = new Map();
    for (const [k, v] of Object.entries(obj)) {
      lowerMap.set(k.toLowerCase(), v);
    }
    for (const k of keys) {
      if (lowerMap.has(k)) {
        const val = lowerMap.get(k);
        if (val !== null && val !== undefined && String(val).trim() !== "" && typeof val !== "object") {
          return val;
        }
      }
    }
    for (const nestKey of [
      "colis", "info", "clientinfo", "customer", "destinataire", "data",
      "client", "livraison", "expedition", "commande", "order", "parcel", "detail", "details",
    ]) {
      const sub = lowerMap.get(nestKey);
      if (sub && typeof sub === "object") {
        const found = findFieldCaseInsensitive(sub, keys, depth + 1);
        if (found !== null) return found;
      }
    }
    return null;
  }

  function extractClientFromGoFleetItem(rootItem) {
    const val = findFieldCaseInsensitive(rootItem, [
      "client", "nomclient", "nom_client", "destinataire", "nomdestinataire",
      "nom_destinataire", "customername", "customer", "clientname",
      "receivername", "consignee", "nom", "nomcomplet", "fullname",
      "clientnom", "destinatairenom", "recipient", "recipientname", "nomprenom", "clt",
    ]);
    return val ? decodeHtmlEntities(String(val)).replace(/\s+/g, " ").trim() : "";
  }

  function extractPriceFromGoFleetItem(rootItem) {
    const val = findFieldCaseInsensitive(rootItem, [
      "prix", "montant", "crbt", "montantcrbt", "price", "total", "valeur",
      "montanttotal", "prixtotal", "codamount", "amount", "montantcod", "cod", "crbtmontant",
    ]);
    if (val === null) return "";
    const num = parseFloat(String(val).replace(/[^\d.,]/g, "").replace(",", "."));
    return !isNaN(num) ? `${num.toFixed(2)} DH` : String(val).trim();
  }

  function extractPhoneFromGoFleetItem(rootItem) {
    const val = findFieldCaseInsensitive(rootItem, [
      "telephone", "telephoneclient", "telephone_client", "tel", "phone",
      "clientphone", "customerphone", "receiverphone", "mobile", "gsm",
      "numerotelephone", "telephone1", "tel1", "tel2", "portable", "numero",
    ]);
    return val ? cleanPhoneDisplay(val) : "";
  }

  function extractAddressFromGoFleetItem(rootItem) {
    const val = findFieldCaseInsensitive(rootItem, [
      "adresse", "adresseclient", "adresse_client", "adressedestinataire",
      "adresse_destinataire", "address", "customeraddress", "deliveryaddress",
      "destination",
    ]);
    return val ? cleanAddressDisplay(val) : "";
  }

  function indexParcelCardsFromHtml(html, targetMap) {
    if (!html || typeof html !== "string") return 0;
    let added = 0;
    const isFieldLabelOnly = (val) =>
      /^(?:prix|montant|crbt|client|t[ée]l(?:[ée]phone)?|phone|adresse|livreur|statut|motif|raison)\s*[:：]/i.test(String(val || "").trim());
    const addItem = (colisNum, client, price, address, phone) => {
      if (!colisNum) return;
      const cleanCode = String(colisNum).trim().toUpperCase();
      if (!cleanCode) return;
      const baseCode = cleanCode.replace(/A$/, "");
      let fmtPrice = String(price || "").trim();
      if (fmtPrice) {
        const num = parseFloat(fmtPrice.replace(/[^\d.,]/g, "").replace(",", "."));
        if (!isNaN(num)) fmtPrice = `${num.toFixed(2)} DH`;
      }
      const clClean = decodeHtmlEntities(client || "").replace(/\s+/g, " ").trim();
      const safeClient = clClean && !isFieldLabelOnly(clClean) ? clClean : "";
      const safeAddr = cleanAddressDisplay(address);
      const safePhone = cleanPhoneDisplay(phone);
      if (!safeClient && !safePhone && !fmtPrice && !safeAddr) return;
      const prev = targetMap[cleanCode] || targetMap[baseCode] || targetMap[`${baseCode}A`] || {};
      const item = {
        colis: cleanCode,
        client: safeClient || prev.client || "",
        phone: safePhone || prev.phone || "",
        price: fmtPrice || prev.price || "",
        address: safeAddr || prev.address || "",
      };
      targetMap[cleanCode] = item;
      targetMap[baseCode] = item;
      if (!/[A-Z]$/i.test(baseCode)) targetMap[`${baseCode}A`] = item;
      added++;
    };

    if (typeof DOMParser !== "undefined") {
      try {
        const doc = new DOMParser().parseFromString(html, "text/html");
        const cards = Array.from(
          doc.querySelectorAll(".js-colis-details-row, .js-colis-data, #js-colis-list-infos .card, .card-custom")
        );
        cards.forEach((card) => {
          const hEl = card.querySelector(".text-green, h6.style-87, .card-header");
          const hTxt = hEl ? hEl.textContent || "" : "";
          const fullTxt = card.textContent || "";
          const matchCode = (s) =>
            s.match(/(?:Colis\s*N°|N°\s*Colis)\s*[:：]?\s*([A-Za-z0-9]+)/i) ||
            s.match(/\b((?:GOF|GMH|GMK|GFS|GTG|GRB)[0-9A-Z]{6,})\b/i);
          const cm = matchCode(hTxt) || matchCode(fullTxt);
          if (!cm) return;
          let client = "", phone = "", address = "", price = "";
          const nodes = Array.from(card.querySelectorAll(".card-body div, div.mb-1, div, p, span, li, td, th, dt, dd, label, strong, b"));
          nodes.forEach((d) => {
            const t = (d.textContent || "").replace(/\s+/g, " ").trim();
            if (!client && /^(?:client|destinataire)\s*(?:[:：]|$)/i.test(t)) {
              const v = t.replace(/^(?:client|destinataire)\s*[:：]?\s*/i, "").trim() || (d.nextElementSibling?.textContent || "").replace(/\s+/g, " ").trim();
              if (v && !isFieldLabelOnly(v)) client = v;
            } else if (!phone && /^T[ée]l(?:[ée]phone)?\s*(?:[:：]|$)/i.test(t)) {
              const v = t.replace(/^T[ée]l(?:[ée]phone)?\s*[:：]?\s*/i, "").trim() || (d.nextElementSibling?.textContent || "").replace(/\s+/g, " ").trim();
              if (v && !isFieldLabelOnly(v)) phone = cleanPhoneDisplay(v);
            } else if (!address && /^Adresse\s*(?:[:：]|$)/i.test(t)) {
              const v = t.replace(/^Adresse\s*[:：]?\s*/i, "").trim() || (d.nextElementSibling?.textContent || "").replace(/\s+/g, " ").trim();
              address = cleanAddressDisplay(v);
            } else if (!price && /^(?:Prix|Montant|CRBT)\s*(?:[:：]|$)/i.test(t)) {
              const v = t.replace(/^(?:Prix|Montant|CRBT)\s*[:：]?\s*/i, "").trim() || (d.nextElementSibling?.textContent || "").replace(/\s+/g, " ").trim();
              if (v && !isFieldLabelOnly(v)) price = v;
            }
          });
          if (!phone) {
            const phEl = card.querySelector("a[href^='tel:']");
            if (phEl) phone = cleanPhoneDisplay(phEl.getAttribute("href")?.replace(/^tel:/i, "") || phEl.textContent);
          }
          addItem(cm[1], client, price, address, phone);
        });

        // Table fallback (DataTables / tabular views on TraitementLivreurList, TraitementRetour or ZoneColisList)
        const tables = Array.from(doc.querySelectorAll("table"));
        for (const table of tables) {
          const rows = Array.from(table.querySelectorAll("tr"));
          if (rows.length < 2) continue;
          let headerRowIdx = -1;
          const colMap = { colis: -1, client: -1, price: -1, address: -1, phone: -1 };
          for (let r = 0; r < Math.min(rows.length, 6); r++) {
            const cells = Array.from(rows[r].querySelectorAll("th, td"));
            const cleanTexts = cells.map((c) =>
              (c.textContent || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            );
            const colisIdx = cleanTexts.findIndex((t) =>
              t.includes("colis") || t.includes("code barre") || t.includes("cab") || t.includes("tracking") || t.includes("envoi") || t.includes("expedition") || t === "code" || t.includes("code ")
            );
            if (colisIdx !== -1) {
              headerRowIdx = r;
              colMap.colis = colisIdx;
              colMap.client = cleanTexts.findIndex((t) => t.includes("client") || t.includes("destinataire") || t.includes("nom"));
              colMap.price = cleanTexts.findIndex((t) => t.includes("prix") || t.includes("montant") || t.includes("crbt") || t.includes("total"));
              colMap.address = cleanTexts.findIndex((t) => t.includes("adresse") || t.includes("destination") || t.includes("ville"));
              colMap.phone = cleanTexts.findIndex((t) => t.includes("tel") || t.includes("phone") || t.includes("contact") || t.includes("gsm") || t.includes("mobile"));
              break;
            }
          }
          if (headerRowIdx === -1) continue;
          for (const row of rows.slice(headerRowIdx + 1)) {
            const cells = Array.from(row.querySelectorAll("td, th"));
            let code = colMap.colis !== -1 && cells[colMap.colis] ? cells[colMap.colis].textContent.trim() : "";
            const cm = code.match(/\b((?:GOF|GMH|GMK|GFS|GTG|GRB)[0-9A-Z]+)\b/i) || code.match(/\b(\d{10,24})\b/);
            if (cm) code = cm[1];
            if (!code) continue;
            addItem(
              code,
              colMap.client !== -1 && cells[colMap.client] ? cells[colMap.client].textContent : "",
              colMap.price !== -1 && cells[colMap.price] ? cells[colMap.price].textContent : "",
              colMap.address !== -1 && cells[colMap.address] ? cells[colMap.address].textContent : "",
              colMap.phone !== -1 && cells[colMap.phone] ? cells[colMap.phone].textContent : ""
            );
          }
        }
      } catch (_) {}
    }

    // Regex fallback for raw HTML card snippets — keep inline tags (<b>Client :</b> <span>...</span>) on the same line,
    // break only on block tags so empty fields still NEVER swallow the next line!
    const normalizedText = decodeHtmlEntities(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, "\n")
        .replace(/<style[\s\S]*?<\/style>/gi, "\n")
        .replace(/<\/?(?:div|p|tr|li|br|hr|h[1-6]|section|article|header|footer|table|tbody|thead|dt|dd)\b[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
    ).replace(/[ \t]+/g, " ");

    const cardRegex = /(?:Colis\s*N°|N°\s*Colis)\s*[:：]?\s*([A-Za-z0-9]+)([\s\S]{0,1800}?)(?=(?:Colis\s*N°|N°\s*Colis)|$)/gi;
    let m;
    while ((m = cardRegex.exec(normalizedText)) !== null) {
      const block = m[2];
      const cl = block.match(/(?:Client|Destinataire)[ \t]*[:：][ \t]*([^\r\n]+)/i);
      const tl = block.match(/T[ée]l(?:[ée]phone)?[ \t]*[:：][ \t]*([^\r\n]+)/i);
      const ad = block.match(/Adresse[ \t]*[:：][ \t]*([^\r\n]+)/i);
      const pr = block.match(/(?:Prix|Montant|CRBT)[ \t]*[:：][ \t]*([\d \t.,]+)/i);
      if (cl || tl || ad || pr) {
        addItem(m[1], cl?.[1], pr?.[1], ad?.[1], tl?.[1]);
      }
    }
    return added;
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
    if (typeof AbortController === "undefined") {
      return fetch(url, options);
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  const DEAD_URL_TTL_MS = 15 * 60 * 1000;
  const deadGoFleetUrls = new Map();
  function isDeadGoFleetUrl(url) {
    const exp = deadGoFleetUrls.get(url);
    if (exp && Date.now() < exp) return true;
    try {
      const stored = sessionStorage?.getItem?.(`gof_dead_url:${url}`);
      if (stored && Date.now() < Number(stored)) {
        deadGoFleetUrls.set(url, Number(stored));
        return true;
      }
    } catch (_) {}
    return false;
  }
  function markDeadGoFleetUrl(url, status) {
    if (status !== 404 && status !== 410 && status !== 400) return;
    const until = Date.now() + DEAD_URL_TTL_MS;
    deadGoFleetUrls.set(url, until);
    try {
      sessionStorage?.setItem?.(`gof_dead_url:${url}`, String(until));
    } catch (_) {}
  }

  function clearDeadGoFleetUrl(url) {
    deadGoFleetUrls.delete(url);
    try {
      sessionStorage?.removeItem?.(`gof_dead_url:${url}`);
    } catch (_) {}
  }

  let dashZoneCache = { at: 0, map: {}, diag: null };
  async function fetchGoFleetBulkParcelMap({ forceFresh = false, tourneeIds = [], dates = [] } = {}) {
    if (!forceFresh && Date.now() - dashZoneCache.at < 3 * 60 * 1000 && Object.keys(dashZoneCache.map).length > 0) {
      return { ok: true, loginRequired: false, map: dashZoneCache.map, diag: dashZoneCache.diag };
    }
    const map = {};
    let loginRequired = false;
    const preFetchedZones = new Set(["8", "4"]);
    const discoveredZoneIds = new Set(["8", "4"]);
    const discoveredTourneeIds = new Set(
      (Array.isArray(tourneeIds) ? tourneeIds : [])
        .map((id) => String(id || "").trim())
        .filter((id) => /^\d+$/.test(id))
    );
    const baseUrls = [
      "https://tms.marjanemall.ma/Caissier/Caissier/TraitementLivreurList",
      "https://tms.marjanemall.ma/Hub/Consultation/ZoneColisList?zoneId=8",
      "https://tms.marjanemall.ma/Hub/Consultation/ZoneColisList?zoneId=4",
      "https://tms.marjanemall.ma/Hub/TraitementRetour",
    ];
    if (forceFresh && Array.isArray(dates) && dates.length > 0) {
      const uniqueDates = Array.from(new Set(dates.map((d) => String(d || "").trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))).slice(0, 10);
      for (const dIso of uniqueDates) {
        baseUrls.push(`https://tms.marjanemall.ma/Caissier/Caissier/TraitementLivreurList?dateFilter=${encodeURIComponent(dIso)}`);
      }
    }
    let listCards = 0;
    let bCursor = 0;
    const baseWorker = async () => {
      while (bCursor < baseUrls.length && !loginRequired) {
        const url = baseUrls[bCursor++];
        if (!forceFresh && isDeadGoFleetUrl(url)) continue;
        try {
          const resp = await fetchWithTimeout(url, { credentials: "include" }, 10000);
          if ((resp.url || "").toLowerCase().includes("/account/login")) {
            loginRequired = true;
            break;
          }
          if (!resp.ok) {
            markDeadGoFleetUrl(url, resp.status);
            continue;
          }
          clearDeadGoFleetUrl(url);
          const html = await resp.text();
          if (/input[^>]+type=["']password["']/i.test(html)) {
            loginRequired = true;
            break;
          }
          listCards += indexParcelCardsFromHtml(html, map);
          // Discover all available zoneIds from links, attributes, JS config & <select> options
          for (const zm of html.matchAll(/(?:zoneId|zone_id|ZoneId)["']?\s*[:=]\s*["']?(\d+)/gi)) {
            if (zm[1]) discoveredZoneIds.add(String(zm[1]));
          }
          const zSel = html.match(/<select[^>]*(?:zone)[^>]*>([\s\S]*?)<\/select>/i);
          if (zSel && zSel[1]) {
            for (const om of zSel[1].matchAll(/value=["']?(\d+)["']?/gi)) {
              if (om[1]) discoveredZoneIds.add(String(om[1]));
            }
          }
          // Discover TraitementLivreurExcute?TourneeId=... links on TraitementLivreurList
          for (const tm of html.matchAll(/(?:TournneId|TourneeId)=(\d+)/gi)) {
            if (tm[1]) discoveredTourneeIds.add(String(tm[1]));
          }
        } catch (_) {}
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, baseUrls.length) }, () => baseWorker()));

    let zonesScanned = [];
    let zoneCards = 0;
    if (!loginRequired) {
      zonesScanned = Array.from(discoveredZoneIds)
        .filter((zId) => !preFetchedZones.has(zId))
        .slice(0, 30);
      await Promise.all(
        zonesScanned.map(async (zId) => {
          const zUrl = `https://tms.marjanemall.ma/Hub/Consultation/ZoneColisList?zoneId=${encodeURIComponent(zId)}`;
          if (!forceFresh && isDeadGoFleetUrl(zUrl)) return;
          try {
            const resp = await fetchWithTimeout(zUrl, { credentials: "include" }, 10000);
            if ((resp.url || "").toLowerCase().includes("/account/login")) return;
            if (!resp.ok) {
              markDeadGoFleetUrl(zUrl, resp.status);
              return;
            }
            clearDeadGoFleetUrl(zUrl);
            const html = await resp.text();
            if (/input[^>]+type=["']password["']/i.test(html)) return;
            zoneCards += indexParcelCardsFromHtml(html, map);
          } catch (_) {}
        })
      );
      zonesScanned = [...Array.from(preFetchedZones), ...zonesScanned];
    }

    let tourneesScanned = 0;
    let tourneeCards = 0;
    if (!loginRequired && discoveredTourneeIds.size > 0) {
      const tList = Array.from(discoveredTourneeIds).slice(0, forceFresh ? 100 : 6);
      let tCursor = 0;
      const tWorker = async () => {
        while (tCursor < tList.length) {
          const tid = tList[tCursor++];
          try {
            const resp = await fetchWithTimeout(
              `https://tms.marjanemall.ma/Caissier/Caissier/TraitementLivreurExcute?TourneeId=${encodeURIComponent(tid)}`,
              { credentials: "include" },
              10000
            );
            if (!resp.ok || (resp.url || "").toLowerCase().includes("/account/login")) continue;
            const html = await resp.text();
            if (/input[^>]+type=["']password["']/i.test(html)) continue;
            tourneesScanned++;
            tourneeCards += indexParcelCardsFromHtml(html, map);
          } catch (_) {}
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, tList.length) }, () => tWorker()));
    }

    const diag = {
      listCards,
      zoneCards,
      zonesScanned: zonesScanned.length,
      tourneesScanned,
      tourneeCards,
      indexedCodes: Object.keys(map).length,
    };
    if (Object.keys(map).length > 0) {
      dashZoneCache = { at: Date.now(), map, diag };
    }
    return { ok: !loginRequired, loginRequired, map, diag };
  }

  async function fetchParcelDetailFromGoFleetApi(colisCode) {
    const rawCode = String(colisCode || "").trim().toUpperCase();
    if (!rawCode) return { ok: false };
    // Send exact code for multi-parcel letters (B/C/D/E); only append A if code ends with a digit
    const apiCode = /[A-Z]$/i.test(rawCode) ? rawCode : `${rawCode}A`;
    try {
      const resp = await fetchWithTimeout(
        `https://tms.marjanemall.ma/AffectationLivreur/Affectation/GetColisHistorique?cab=${encodeURIComponent(apiCode)}`,
        { credentials: "include" },
        8000
      );
      if ((resp.url || "").toLowerCase().includes("/account/login")) {
        return { ok: false, loginRequired: true };
      }
      if (!resp.ok) return { ok: false };
      const json = await resp.json();
      const rawData = json ? (json.data ?? json.Data) : null;
      const isSuccess = Boolean(json && (json.Success || json.success || rawData));
      if (!isSuccess || !rawData) return { ok: false };
      let rootItem = null;
      if (Array.isArray(rawData)) {
        rootItem =
          rawData.find(
            (d) =>
              (d.ColisNum || d.colisNum || "").trim().toUpperCase() === apiCode ||
              (d.TrackingCode || d.trackingCode || "").trim().toUpperCase() === apiCode ||
              (d.ColisNum || d.colisNum || "").trim().toUpperCase() === rawCode ||
              (d.TrackingCode || d.trackingCode || "").trim().toUpperCase() === rawCode
          ) || rawData[0];
      } else if (typeof rawData === "object") {
        rootItem = rawData;
      }
      if (!rootItem) return { ok: false };
      return {
        ok: true,
        client: extractClientFromGoFleetItem(rootItem),
        telephone: extractPhoneFromGoFleetItem(rootItem),
        prix: extractPriceFromGoFleetItem(rootItem),
        adresse: extractAddressFromGoFleetItem(rootItem),
      };
    } catch (_) {
      return { ok: false };
    }
  }

  let enrichPromise = null;
  async function enrichLoadedRowsFromGoFleet({ auto = false } = {}) {
    if (enrichPromise) {
      if (!auto) await enrichPromise;
      else return;
    }
    const targetRows = state.rows;
    if (targetRows.length === 0) return;
    const missingTargets = [];
    const missingTourneeIds = new Set();
    const missingDates = new Set();
    targetRows.forEach((row, rIdx) => {
      const rowCityVal = String(row.city || "").toLowerCase();
      if (rowCityVal && rowCityVal !== LOCKED_HUB_CITY) return;
      const list = Array.isArray(row.non_delivered_parcels) ? row.non_delivered_parcels : [];
      list.forEach((p, pIdx) => {
        if (!p || !p.colis) return;
        const code = String(p.colis).trim().toUpperCase();
        // Only query GoFleet for this extension's own hub parcels (GMH in Mohammedia, GOF in Casa)
        if (/^G[A-Z]{2}\d/i.test(code) && !code.startsWith(LOCKED_HUB_PREFIX)) return;
        if (!p.client || !cleanPhoneDisplay(p.telephone) || !p.prix) {
          missingTargets.push({ rIdx, row, parcel: p, pIdx, code });
          if (row.tournee_id && /^\d+$/.test(String(row.tournee_id).trim())) {
            missingTourneeIds.add(String(row.tournee_id).trim());
          }
          if (row.work_date) missingDates.add(String(row.work_date).trim());
        }
      });
    });
    if (missingTargets.length === 0) {
      if (!auto) showNotice("info", "✅ Tous les colis affichés ont déjà Client, Téléphone et Prix.");
      return;
    }

    const run = async () => {
    const origBtnText = enrichParcelsBtn ? enrichParcelsBtn.textContent : "";
    if (enrichParcelsBtn && !auto) {
      enrichParcelsBtn.disabled = true;
      enrichParcelsBtn.textContent = "⏳ GoFleet...";
    }
    try {
      if (!auto) {
        showNotice("info", `🔄 Connexion à GoFleet (TraitementLivreurList / ZoneColisList / Tournées) pour enrichir ${missingTargets.length} colis...`);
      }

      // Step 0: Collect already-known parcel info across ALL loaded rows so duplicate codes & same-order siblings propagate
      const knownByCode = {};
      const knownByOrderRoot = {};
      const recordOrderRoot = (codeStr, cl, ph, ad) => {
        const root = getOrderRootPrefix(codeStr);
        if (!root || (!cl && !ph && !ad)) return;
        const prev = knownByOrderRoot[root] || {};
        knownByOrderRoot[root] = {
          client: prev.client || cl || "",
          phone: prev.phone || ph || "",
          address: prev.address || ad || "",
        };
      };
      targetRows.forEach((row) => {
        (Array.isArray(row.non_delivered_parcels) ? row.non_delivered_parcels : []).forEach((p) => {
          if (!p || !p.colis) return;
          const code = String(p.colis).trim().toUpperCase();
          const base = code.replace(/A$/, "");
          const cl = decodeHtmlEntities(p.client || "").trim();
          const ph = cleanPhoneDisplay(p.telephone);
          const pr = String(p.prix || "").trim();
          const ad = cleanAddressDisplay(p.adresse);
          if (cl || ph || pr || ad) {
            const prev = knownByCode[base] || {};
            knownByCode[base] = {
              client: prev.client || cl,
              phone: prev.phone || ph,
              price: prev.price || pr,
              address: prev.address || ad,
            };
            recordOrderRoot(code, cl, ph, ad);
          }
        });
      });

      const bulk = await fetchGoFleetBulkParcelMap({
        forceFresh: !auto,
        tourneeIds: Array.from(missingTourneeIds),
        dates: Array.from(missingDates),
      });
      if (bulk.loginRequired) {
        if (!auto) {
          showNotice("warn", "⚠️ Session GoFleet expirée — connectez-vous d'abord sur tms.marjanemall.ma puis réessayez.");
        }
        return;
      }
      // Also index bulk HTML results by order root (client/phone/address only, never price)
      Object.values(bulk.map || {}).forEach((bItem) => {
        if (bItem && bItem.colis) {
          recordOrderRoot(bItem.colis, bItem.client, bItem.phone, bItem.address);
        }
      });

      const dirtyRows = new Set();
      let enrichedCount = 0;

      // Also sanitize any HTML-encoded phones ("&#x2B;212...") or newline-bleed addresses ("Prix : ...")
      targetRows.forEach((row) => {
        (Array.isArray(row.non_delivered_parcels) ? row.non_delivered_parcels : []).forEach((p) => {
          if (!p) return;
          if (p.telephone) {
            const cleanedTel = cleanPhoneDisplay(p.telephone);
            if (cleanedTel && cleanedTel !== String(p.telephone)) {
              p.telephone = cleanedTel;
              dirtyRows.add(row);
            }
          }
          if (p.adresse) {
            const cleanedAddr = cleanAddressDisplay(p.adresse);
            if (cleanedAddr !== String(p.adresse)) {
              p.adresse = cleanedAddr;
              dirtyRows.add(row);
            }
          }
        });
      });

      // Step 1: fast bulk match from knownByCode + TraitementLivreurList + ALL ZoneColisList zones + TraitementLivreurExcute + order-root siblings
      const stillMissingByCode = new Map();
      for (const t of missingTargets) {
        const p = t.parcel;
        const baseCode = t.code.replace(/A$/, "");
        const exactInfo =
          bulk.map[t.code] ||
          bulk.map[baseCode] ||
          (!/[A-Z]$/i.test(baseCode) ? bulk.map[`${baseCode}A`] : null) ||
          knownByCode[baseCode] ||
          null;
        const rootInfo = knownByOrderRoot[getOrderRootPrefix(t.code)] || null;
        let changed = false;
        if (exactInfo) {
          const ic = decodeHtmlEntities(exactInfo.client || "").trim();
          const ip = cleanPhoneDisplay(exactInfo.phone || "");
          const ipr = String(exactInfo.price || "").trim();
          const ia = cleanAddressDisplay(exactInfo.address || "");
          if (!p.client && ic) { p.client = ic; changed = true; }
          if (!cleanPhoneDisplay(p.telephone) && ip) { p.telephone = ip; changed = true; }
          if (!p.prix && ipr) { p.prix = ipr; changed = true; }
          if (!cleanAddressDisplay(p.adresse) && ia) { p.adresse = ia; changed = true; }
        }
        if (rootInfo) {
          const rc = decodeHtmlEntities(rootInfo.client || "").trim();
          const rp = cleanPhoneDisplay(rootInfo.phone || "");
          const ra = cleanAddressDisplay(rootInfo.address || "");
          if (!p.client && rc) { p.client = rc; changed = true; }
          if (!cleanPhoneDisplay(p.telephone) && rp) { p.telephone = rp; changed = true; }
          if (!cleanAddressDisplay(p.adresse) && ra) { p.adresse = ra; changed = true; }
        }
        if (changed) {
          dirtyRows.add(t.row);
          enrichedCount++;
        }
        if (!p.client || !cleanPhoneDisplay(p.telephone) || !p.prix) {
          if (!stillMissingByCode.has(baseCode)) stillMissingByCode.set(baseCode, []);
          stillMissingByCode.get(baseCode).push(t);
        }
      }

      // Render Step 1 bulk & order-sibling hits immediately without waiting for per-parcel API queue
      if ((enrichedCount > 0 || dirtyRows.size > 0) && targetRows === state.rows) {
        render();
      }

      // Step 2: per-unique-parcel lookup via GetColisHistorique?cab=... (exact code, propagated to ALL rows sharing that code!)
      const uniqueCodes = Array.from(stillMissingByCode.keys());
      const cap = auto ? Math.min(25, uniqueCodes.length) : uniqueCodes.length;
      const queue = uniqueCodes.slice(0, cap);
      let done = 0;
      let apiHits = 0;
      let loginAborted = false;
      let cursor = 0;
      const worker = async () => {
        while (cursor < queue.length && !loginAborted) {
          const baseCode = queue[cursor++];
          const d = await fetchParcelDetailFromGoFleetApi(baseCode);
          done++;
          if (d.loginRequired) {
            loginAborted = true;
            break;
          }
          if (d.ok && (d.client || d.telephone || d.prix || d.adresse)) {
            apiHits++;
            recordOrderRoot(baseCode, d.client, d.telephone, d.adresse);
            const targets = stillMissingByCode.get(baseCode) || [];
            for (const t of targets) {
              const p = t.parcel;
              let changed = false;
              const dc = decodeHtmlEntities(d.client || "").trim();
              const dp = cleanPhoneDisplay(d.telephone || "");
              const da = cleanAddressDisplay(d.adresse || "");
              if (!p.client && dc) { p.client = dc; changed = true; }
              if (!cleanPhoneDisplay(p.telephone) && dp) { p.telephone = dp; changed = true; }
              if (!p.prix && d.prix) { p.prix = d.prix; changed = true; }
              if (!cleanAddressDisplay(p.adresse) && da) { p.adresse = da; changed = true; }
              if (changed) {
                dirtyRows.add(t.row);
                enrichedCount++;
              }
            }
          }
          if (!auto && done % 5 === 0) {
            showNotice("info", `⏳ Enrichissement GoFleet : ${done} / ${queue.length} codes uniques (${enrichedCount} colis mis à jour)...`);
          }
        }
      };
      if (queue.length > 0) {
        await Promise.all(Array.from({ length: Math.min(5, queue.length) }, () => worker()));
      }

      // Step 2b: Apply newly discovered order-root client/phone info to any remaining sibling parcels
      for (const t of missingTargets) {
        const p = t.parcel;
        const rootInfo = knownByOrderRoot[getOrderRootPrefix(t.code)] || null;
        if (!rootInfo) continue;
        let changed = false;
        if (!p.client && rootInfo.client) { p.client = rootInfo.client; changed = true; }
        if (!cleanPhoneDisplay(p.telephone) && rootInfo.phone) { p.telephone = rootInfo.phone; changed = true; }
        if (!cleanAddressDisplay(p.adresse) && rootInfo.address) { p.adresse = rootInfo.address; changed = true; }
        if (changed) {
          dirtyRows.add(t.row);
          enrichedCount++;
        }
      }

      if (loginAborted && !auto) {
        showNotice("warn", "⚠️ Session GoFleet requise — connectez-vous sur tms.marjanemall.ma puis cliquez sur 👤 Infos Colis GoFleet.");
      }

      // Step 3: persist enriched rows back to Supabase (non-destructive merge)
      for (const row of dirtyRows) {
        await sendSwMessage({
          action: "dbSaveNonDelivered",
          dateIso: row.work_date,
          city: row.city || LOCKED_HUB_CITY,
          ridersMap: {
            [row.rider_name]: {
              livreur: row.rider_name,
              tourneeId: row.tournee_id || "N/A",
              dateIso: row.work_date,
              deliveredCount: Number(row.livree) || 0,
              totalCount: Number(row.total_colis) || 0,
              parcels: row.non_delivered_parcels,
              fromCache: false,
            },
          },
          requireAutoSync: false,
        }).catch(() => null);
      }

      const dInfo = bulk.diag || {};
      const diagTxt = `Sources GoFleet : ${dInfo.listCards || 0} fiches listes, ${dInfo.zoneCards || 0} fiches zones (${dInfo.zonesScanned || 0} zones), ${dInfo.tourneeCards || 0} fiches tournées (${dInfo.tourneesScanned || 0} tournées), API ${apiHits}/${queue.length}`;

      if (enrichedCount > 0 || dirtyRows.size > 0) {
        const remainingMissing = targetRows.reduce(
          (acc, row) =>
            acc +
            (Array.isArray(row.non_delivered_parcels)
              ? row.non_delivered_parcels.filter((p) => p && p.colis && (!p.client || !cleanPhoneDisplay(p.telephone) || !p.prix)).length
              : 0),
          0
        );
        if (targetRows === state.rows) render();
        showNotice(
          "info",
          `✅ ${enrichedCount} colis enrichi(s) sauvegardé(s) (${dirtyRows.size} ligne(s)) • ${diagTxt}${remainingMissing > 0 ? ` • ${remainingMissing} non exposés par GoFleet (colis refusés/clôturés ou autre hub)` : ""}.`
        );
      } else if (!auto && !loginAborted) {
        showNotice(
          "warn",
          `ℹ️ Aucune nouvelle info trouvée (${diagTxt}). Les colis restants sont déjà clôturés/retournés ou appartiennent à un autre compte GoFleet (ex: Casa vs Mohammedia).`
        );
      }
    } finally {
      enrichPromise = null;
      if (enrichParcelsBtn && !auto) {
        enrichParcelsBtn.disabled = false;
        enrichParcelsBtn.textContent = origBtnText;
      }
    }
    };
    enrichPromise = run();
    return enrichPromise;
  }

  document.getElementById("applyFiltersBtn").addEventListener("click", loadFromDatabase);
  document.getElementById("refreshBtn").addEventListener("click", loadFromDatabase);
  if (enrichParcelsBtn) {
    enrichParcelsBtn.addEventListener("click", () => enrichLoadedRowsFromGoFleet({ auto: false }));
  }
  if (dedupeDbBtn) {
    dedupeDbBtn.addEventListener("click", async () => {
      const origText = dedupeDbBtn.textContent;
      dedupeDbBtn.disabled = true;
      dedupeDbBtn.textContent = "⏳ Nettoyage DB...";
      try {
        const res = await sendSwMessage({ action: "dbDeduplicateMarjane" });
        if (!res || res.ok === false) {
          showNotice("error", `❌ Échec nettoyage doublons : ${res?.error || "Erreur inconnue"}`);
        } else {
          state.lastAiDatasetSig = "";
          showNotice(
            "info",
            `🧹 Nettoyage DB terminé : ${res.deletedDuplicates || 0} doublon(s) supprimé(s) sur ${res.scannedRows || 0} lignes (${res.mergedGroups || 0} groupe(s) fusionné(s)).`
          );
          await loadFromDatabase();
        }
      } catch (e) {
        showNotice("error", `❌ Erreur nettoyage doublons : ${e.message}`);
      } finally {
        dedupeDbBtn.disabled = false;
        dedupeDbBtn.textContent = origText;
      }
    });
  }
  if (singleDateInput) {
    singleDateInput.addEventListener("change", () => {
      const d = singleDateInput.value || "";
      if (d) {
        dateFromInput.value = d;
        dateToInput.value = d;
        const todayIso = localIsoOffset(0);
        const yestIso = localIsoOffset(-1);
        presetBtns.forEach((b) =>
          b.classList.toggle("active", (d === todayIso && b.dataset.days === "TODAY") || (d === yestIso && b.dataset.days === "YESTERDAY"))
        );
      } else {
        dateFromInput.value = "";
        dateToInput.value = "";
        presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.days === "ALL"));
      }
      return loadFromDatabase();
    });
  }
  if (citySelect) {
    citySelect.value = LOCKED_HUB_CITY;
    citySelect.disabled = true;
  }
  [dateFromInput, dateToInput].forEach((inp) => {
    inp.addEventListener("change", () => {
      syncSingleDateField();
      presetBtns.forEach((b) => b.classList.remove("active"));
    });
  });
  document.getElementById("clearFiltersBtn").addEventListener("click", () => {
    if (singleDateInput) singleDateInput.value = "";
    dateFromInput.value = "";
    dateToInput.value = "";
    riderInput.value = "";
    tourneeInput.value = "";
    parcelInput.value = "";
    presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.days === "ALL"));
    loadFromDatabase();
  });
  [riderInput, tourneeInput, parcelInput].forEach((inp) => {
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") loadFromDatabase();
    });
  });
  sortSelect.addEventListener("change", render);

  // Clean 10-column Riders Excel export directly from dashboard results
  // Multi-day selections aggregate each rider into ONE consolidated row across the period (+ DETAIL_PAR_JOUR sheet)
  document.getElementById("exportRidersExcelBtn").addEventListener("click", async () => {
    if (!state.rows.length) return alert("Aucune donnée à exporter.");
    const wb = await XlsxPopulate.fromBlankAsync();
    const ws = wb.sheet(0);
    const dates = Array.from(new Set(state.rows.map((r) => r.work_date).filter(Boolean))).sort();
    const isMultiDay = dates.length > 1;
    const periodLabel = !isMultiDay ? formatFrDay(dates[0]) : `${dates[0]} au ${dates[dates.length - 1]}`;
    ws.name(!isMultiDay ? `SYNTHESE_${dates[0]}` : "SYNTHESE_MULTI_JOURS");

    const formatShortFr = (iso) => {
      const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "");
    };

    let exportRows = state.rows;
    if (isMultiDay) {
      const byRider = new Map();
      for (const r of state.rows) {
        const rName = String(r.rider_name || "Livreur").replace(/\s+/g, " ").trim();
        const key = String(r.rider_key || rName).toLowerCase().replace(/\s+/g, " ").trim();
        if (!byRider.has(key)) {
          byRider.set(key, {
            rider_name: rName,
            datesSet: new Set(),
            total_colis: 0,
            livree: 0,
            ajourne: 0,
            annule: 0,
            retour_recupere: 0,
            retour_non_recupere: 0,
          });
        }
        const agg = byRider.get(key);
        if (r.work_date) agg.datesSet.add(r.work_date);
        const rTot = Number(r.total_colis) || 0;
        const rRawNon = Number(r.non_livree) || 0;
        let rLiv = Number(r.livree) || 0;
        if (rTot > 0 && rRawNon > 0 && rLiv + rRawNon > rTot) rLiv = Math.max(0, rTot - rRawNon);
        agg.total_colis += rTot;
        agg.livree += rLiv;
        agg.ajourne += Number(r.ajourne) || 0;
        agg.annule += Number(r.annule) || 0;
        agg.retour_recupere += Number(r.retour_recupere) || 0;
        agg.retour_non_recupere += Number(r.retour_non_recupere) || 0;
      }
      exportRows = Array.from(byRider.values())
        .sort((a, b) => a.rider_name.localeCompare(b.rider_name))
        .map((agg) => {
          const rDates = Array.from(agg.datesSet).sort();
          const dateText =
            rDates.length <= 1
              ? formatFrDay(rDates[0] || dates[0])
              : `${formatShortFr(rDates[0])} - ${formatShortFr(rDates[rDates.length - 1])} (${rDates.length}j)`;
          return { ...agg, _dateLabel: dateText };
        });
    }

    const colWidths = { A: 6, B: isMultiDay ? 30 : 24, C: 28, D: 14, E: 14, F: 14, G: 16, H: 19, I: 21, J: 22 };
    Object.entries(colWidths).forEach(([c, w]) => ws.column(c).width(w));

    ws.row(1).height(36);
    ws.range("A1:J1").merged(true).value("MARJANE MALL • SUIVI MULTI-JOURS DES LIVREURS (TABLE MARJANE)")
      .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 13.5, horizontalAlignment: "center", verticalAlignment: "center" });

    ws.row(2).height(20);
    ws.range("A2:J2").merged(true).value(
      `📅 Période : ${periodLabel} | 🛵 ${exportRows.length} livreur(s)${isMultiDay ? ` (${dates.length} jours cumulés)` : ""} | Export GoFleet Enhancer`
    ).style({ fill: "1E293B", fontColor: "94A3B8", italic: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center" });

    const headers = ["N°", isMultiDay ? "Période / Jours" : "Date / Jour", "Livreur / Tournée", "Total Colis", "Livrés", "Ajourné", "Annulé", "Retours Récupérés", "Retours Non Récupérés", "Taux de Livraison (%)"];
    const cols = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];
    ws.row(4).height(26);
    headers.forEach((h, i) => {
      ws.cell(`${cols[i]}4`).value(h).style({ fill: "1E293B", fontColor: "FFFFFF", bold: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
    });

    const startRow = 5;
    exportRows.forEach((r, idx) => {
      const rowNum = startRow + idx;
      const bg = idx % 2 === 0 ? "FFFFFF" : "F8FAFC";
      ws.row(rowNum).height(23);
      ws.cell(`A${rowNum}`).value(idx + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`B${rowNum}`).value(r._dateLabel || formatFrDay(r.work_date)).style({ fill: bg, fontColor: "475569", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`C${rowNum}`).value(r.rider_name).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "left", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`D${rowNum}`).value(Number(r.total_colis) || 0).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell(`E${rowNum}`).value(Number(r.livree) || 0).style({ fill: "F0FDF4", fontColor: "059669", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell(`F${rowNum}`).value(Number(r.ajourne) || 0).style({ fill: "FFFBEB", fontColor: "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell(`G${rowNum}`).value(Number(r.annule) || 0).style({ fill: "FFF1F2", fontColor: "E11D48", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell(`H${rowNum}`).value(Number(r.retour_recupere) || 0).style({ fill: bg, fontColor: "0D9488", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell(`I${rowNum}`).value(Number(r.retour_non_recupere) || 0).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell(`J${rowNum}`).formula(`IF(D${rowNum}>0, E${rowNum}/D${rowNum}, 0)`).style({ fill: bg, fontColor: "2563EB", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "0.0%" });
    });

    const endRow = startRow + exportRows.length - 1;
    const totRow = endRow + 1;
    ws.row(totRow).height(26);
    ws.range(`A${totRow}:C${totRow}`).merged(true).value(`TOTAL (${exportRows.length} livreur${exportRows.length > 1 ? "s" : ""})`)
      .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, horizontalAlignment: "center", verticalAlignment: "center" });
    ws.cell(`D${totRow}`).formula(`SUM(D${startRow}:D${endRow})`).style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, horizontalAlignment: "center", verticalAlignment: "center", numberFormat: "#,##0" });
    ws.cell(`E${totRow}`).formula(`SUM(E${startRow}:E${endRow})`).style({ fill: "0F172A", fontColor: "34D399", bold: true, horizontalAlignment: "center", verticalAlignment: "center", numberFormat: "#,##0" });
    ws.cell(`F${totRow}`).formula(`SUM(F${startRow}:F${endRow})`).style({ fill: "0F172A", fontColor: "FBBF24", bold: true, horizontalAlignment: "center", verticalAlignment: "center", numberFormat: "#,##0" });
    ws.cell(`G${totRow}`).formula(`SUM(G${startRow}:G${endRow})`).style({ fill: "0F172A", fontColor: "F87171", bold: true, horizontalAlignment: "center", verticalAlignment: "center", numberFormat: "#,##0" });
    ws.cell(`H${totRow}`).formula(`SUM(H${startRow}:H${endRow})`).style({ fill: "0F172A", fontColor: "2DD4BF", bold: true, horizontalAlignment: "center", verticalAlignment: "center", numberFormat: "#,##0" });
    ws.cell(`I${totRow}`).formula(`SUM(I${startRow}:I${endRow})`).style({ fill: "0F172A", fontColor: "CBD5E1", bold: true, horizontalAlignment: "center", verticalAlignment: "center", numberFormat: "#,##0" });
    ws.cell(`J${totRow}`).formula(`IF(D${totRow}>0, E${totRow}/D${totRow}, 0)`).style({ fill: "0F172A", fontColor: "60A5FA", bold: true, horizontalAlignment: "center", verticalAlignment: "center", numberFormat: "0.0%" });

    // Optional second sheet with daily breakdown when exporting multiple days
    if (isMultiDay) {
      const wsDet = wb.addSheet("DETAIL_PAR_JOUR");
      Object.entries({ A: 6, B: 24, C: 28, D: 14, E: 14, F: 14, G: 16, H: 19, I: 21, J: 22 }).forEach(([c, w]) => wsDet.column(c).width(w));
      wsDet.row(1).height(34);
      wsDet.range("A1:J1").merged(true).value("DÉTAIL JOURNALIER PAR LIVREUR")
        .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 13, horizontalAlignment: "center", verticalAlignment: "center" });
      const dHdrs = ["N°", "Date / Jour", "Livreur / Tournée", "Total Colis", "Livrés", "Ajourné", "Annulé", "Retours Récupérés", "Retours Non Récupérés", "Taux de Livraison (%)"];
      wsDet.row(3).height(24);
      dHdrs.forEach((h, i) => {
        wsDet.cell(`${cols[i]}3`).value(h).style({ fill: "1E293B", fontColor: "FFFFFF", bold: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
      });
      state.rows.forEach((r, idx) => {
        const rn = 4 + idx;
        const bg = idx % 2 === 0 ? "FFFFFF" : "F8FAFC";
        wsDet.row(rn).height(22);
        wsDet.cell(`A${rn}`).value(idx + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsDet.cell(`B${rn}`).value(formatFrDay(r.work_date)).style({ fill: bg, fontColor: "475569", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsDet.cell(`C${rn}`).value(r.rider_name).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "left", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsDet.cell(`D${rn}`).value(Number(r.total_colis) || 0).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell(`E${rn}`).value(Number(r.livree) || 0).style({ fill: "F0FDF4", fontColor: "059669", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell(`F${rn}`).value(Number(r.ajourne) || 0).style({ fill: "FFFBEB", fontColor: "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell(`G${rn}`).value(Number(r.annule) || 0).style({ fill: "FFF1F2", fontColor: "E11D48", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell(`H${rn}`).value(Number(r.retour_recupere) || 0).style({ fill: bg, fontColor: "0D9488", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell(`I${rn}`).value(Number(r.retour_non_recupere) || 0).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell(`J${rn}`).formula(`IF(D${rn}>0, E${rn}/D${rn}, 0)`).style({ fill: bg, fontColor: "2563EB", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "0.0%" });
      });
    }

    const blob = await wb.outputAsync("blob");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = dates.length === 1 ? `EXPORT_LIVREURS_${dates[0]}.xlsx` : `EXPORT_LIVREURS_${dates[0]}_AU_${dates[dates.length - 1]}.xlsx`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 100);
  });

  // Clean Non-Delivered Parcels multi-day Excel export directly from dashboard results
  document.getElementById("exportNonDeliveredExcelBtn").addEventListener("click", async () => {
    const allParcels = [];
    state.rows.forEach((r) => {
      (Array.isArray(r.non_delivered_parcels) ? r.non_delivered_parcels : []).forEach((p) => {
        allParcels.push({ ...p, work_date: r.work_date, rider_name: r.rider_name, tournee_id: p.tourneeId || r.tournee_id || "N/A" });
      });
    });
    if (allParcels.length === 0) return alert("Aucun colis non livré sur la sélection actuelle.");

    const wb = await XlsxPopulate.fromBlankAsync();
    const ws = wb.sheet(0);
    ws.name("NON_LIVRES_MULTI_JOURS");
    const wMap = { A: 6, B: 14, C: 26, D: 13, E: 22, F: 14, G: 22, H: 46 };
    Object.entries(wMap).forEach(([c, w]) => ws.column(c).width(w));

    ws.row(1).height(34);
    ws.range("A1:H1").merged(true).value("GOFLEET • COLIS NON LIVRÉS MULTI-JOURS (AJOURNÉS & ANNULÉS)")
      .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 13, horizontalAlignment: "center", verticalAlignment: "center" });

    const headers = ["N°", "Date", "Livreur", "Tournée", "Code Colis", "Catégorie", "Statut", "Motif / Raison"];
    const cols = ["A", "B", "C", "D", "E", "F", "G", "H"];
    ws.row(3).height(24);
    headers.forEach((h, i) => {
      ws.cell(`${cols[i]}3`).value(h).style({ fill: "1E293B", fontColor: "FFFFFF", bold: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
    });

    allParcels.forEach((p, idx) => {
      const r = 4 + idx;
      const bg = idx % 2 === 0 ? "FFFFFF" : "F8FAFC";
      const isAnn = p.category === "annule" || /annul|refus/i.test(p.statut || "");
      ws.row(r).height(22);
      ws.cell(`A${r}`).value(idx + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`B${r}`).value(p.work_date).style({ fill: bg, fontColor: "475569", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`C${r}`).value(p.rider_name).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "left", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`D${r}`).value(p.tournee_id).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`E${r}`).value(p.colis).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`F${r}`).value(isAnn ? "❌ Annulé" : "⏸️ Ajourné").style({ fill: isAnn ? "FFF1F2" : "FFFBEB", fontColor: isAnn ? "9F1239" : "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`G${r}`).value(p.statut || "-").style({ fill: bg, fontColor: isAnn ? "E11D48" : "B45309", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell(`H${r}`).value(p.raisonAnnulation || "-").style({ fill: bg, fontColor: "334155", horizontalAlignment: "left", verticalAlignment: "center", wrapText: true, border: "thin", borderColor: "E2E8F0" });
    });

    const dates = Array.from(new Set(allParcels.map((p) => p.work_date).filter(Boolean))).sort();

    // Add ONE consolidated sheet per rider with ALL their parcels across all selected days
    function sanitizeSheetName(name, existingSet) {
      let base = String(name || "Livreur")
        .replace(/[:\\/?*\[\]]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 31);
      if (!base) base = "Livreur";
      let candidate = base;
      let i = 2;
      while (existingSet.has(candidate.toLowerCase())) {
        const suffix = ` (${i})`;
        candidate = base.slice(0, 31 - suffix.length) + suffix;
        i++;
      }
      existingSet.add(candidate.toLowerCase());
      return candidate;
    }

    const existingSheets = new Set(["non_livres_multi_jours"]);
    const byRiderParcels = new Map();
    allParcels.forEach((p) => {
      const rName = String(p.rider_name || "Livreur").replace(/\s+/g, " ").trim();
      const key = rName.toLowerCase();
      if (!byRiderParcels.has(key)) byRiderParcels.set(key, { name: rName, parcels: [] });
      byRiderParcels.get(key).parcels.push(p);
    });

    const periodText = dates.length === 1 ? formatFrDay(dates[0]) : `${dates[0]} au ${dates[dates.length - 1]}`;
    for (const riderGroup of Array.from(byRiderParcels.values()).sort((a, b) => a.name.localeCompare(b.name))) {
      const rParcels = riderGroup.parcels.sort((a, b) => String(a.work_date || "").localeCompare(String(b.work_date || "")));
      const wsRider = wb.addSheet(sanitizeSheetName(riderGroup.name, existingSheets));
      const rWidths = { A: 6, B: 14, C: 13, D: 22, E: 14, F: 22, G: 46 };
      Object.entries(rWidths).forEach(([c, w]) => wsRider.column(c).width(w));

      const ajCount = rParcels.filter((p) => !(p.category === "annule" || /annul|refus/i.test(p.statut || ""))).length;
      const anCount = rParcels.length - ajCount;

      wsRider.row(1).height(32);
      wsRider.range("A1:G1").merged(true).value(`LIVREUR : ${riderGroup.name.toUpperCase()} • COLIS NON LIVRÉS`)
        .style({ fill: "0D9488", fontColor: "FFFFFF", bold: true, fontSize: 12.5, horizontalAlignment: "center", verticalAlignment: "center" });

      wsRider.row(2).height(20);
      wsRider.range("A2:G2").merged(true).value(`Période : ${periodText} | Ajournés : ${ajCount} | Annulés : ${anCount} | Total : ${rParcels.length} colis`)
        .style({ fill: "1E293B", fontColor: "94A3B8", italic: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center" });

      const rHeaders = ["N°", "Date", "Tournée", "Code Colis", "Catégorie", "Statut", "Motif / Raison"];
      const rCols = ["A", "B", "C", "D", "E", "F", "G"];
      wsRider.row(3).height(24);
      rHeaders.forEach((h, i) => {
        wsRider.cell(`${rCols[i]}3`).value(h).style({ fill: "1E293B", fontColor: "FFFFFF", bold: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
      });

      rParcels.forEach((p, idx) => {
        const rr = 4 + idx;
        const bg = idx % 2 === 0 ? "FFFFFF" : "F8FAFC";
        const isAnn = p.category === "annule" || /annul|refus/i.test(p.statut || "");
        wsRider.row(rr).height(22);
        wsRider.cell(`A${rr}`).value(idx + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsRider.cell(`B${rr}`).value(p.work_date || "-").style({ fill: bg, fontColor: "475569", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsRider.cell(`C${rr}`).value(p.tournee_id || "-").style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsRider.cell(`D${rr}`).value(p.colis || "-").style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsRider.cell(`E${rr}`).value(isAnn ? "❌ Annulé" : "⏸️ Ajourné").style({ fill: isAnn ? "FFF1F2" : "FFFBEB", fontColor: isAnn ? "9F1239" : "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsRider.cell(`F${rr}`).value(p.statut || "-").style({ fill: bg, fontColor: isAnn ? "E11D48" : "B45309", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsRider.cell(`G${rr}`).value(p.raisonAnnulation || "-").style({ fill: bg, fontColor: "334155", horizontalAlignment: "left", verticalAlignment: "center", wrapText: true, border: "thin", borderColor: "E2E8F0" });
      });
    }

    const blob = await wb.outputAsync("blob");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = dates.length === 1 ? `COLIS_NON_LIVRES_${dates[0]}.xlsx` : `COLIS_NON_LIVRES_${dates[0]}_AU_${dates[dates.length - 1]}.xlsx`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 100);
  });

  document.getElementById("restoreLocalBtn").addEventListener("click", async () => {
    if (!state.rows.length) return alert("Aucune donnée à charger.");
    const res = await sendSwMessage({
      action: "dbLoadResultsIntoLocal",
      rows: state.rows,
      deliveryBoys: state.deliveryBoys,
    });
    if (res?.ok) {
      alert(`✅ ${(res.restoredDates || []).length} date(s) restaurée(s) dans l'historique local !`);
    } else {
      alert(`❌ ${res?.message || "Erreur lors du chargement."}`);
    }
  });

  // Auto-update status & controls
  const updateBanner = document.getElementById("updateBanner");
  const updateBannerTitle = document.getElementById("updateBannerTitle");
  const updateBannerDetail = document.getElementById("updateBannerDetail");
  const checkUpdateDashBtn = document.getElementById("checkUpdateDashBtn");
  const downloadUpdateDashBtn = document.getElementById("downloadUpdateDashBtn");
  const reloadExtensionDashBtn = document.getElementById("reloadExtensionDashBtn");

  function applyDashboardUpdateState(st) {
    if (!st || !updateBanner) return;
    if (st.hasUpdate) {
      updateBanner.style.display = "flex";
      if (updateBannerTitle) {
        updateBannerTitle.textContent = `🚀 Mise à jour GoFleet disponible (v${st.remoteVersion || st.localVersion}${st.latestSha ? ` • ${st.latestSha}` : ""})`;
      }
      if (updateBannerDetail) {
        updateBannerDetail.textContent = st.commitMessage
          ? `${st.commitMessage} — Téléchargez le ZIP ou lancez update-gofleet.bat puis rechargez l'extension.`
          : `Nouvelle version disponible sur GitHub (${st.branch || HUB_CFG.branch || "mohammedia"}).`;
      }
    } else {
      updateBanner.style.display = "none";
    }
  }

  sendSwMessage({ action: "updateGetStatus" }).then((res) => {
    if (res?.ok && res.state) applyDashboardUpdateState(res.state);
  });

  if (checkUpdateDashBtn) {
    checkUpdateDashBtn.addEventListener("click", async () => {
      const orig = checkUpdateDashBtn.textContent;
      checkUpdateDashBtn.disabled = true;
      checkUpdateDashBtn.textContent = "⏳ Vérif...";
      const res = await sendSwMessage({ action: "updateCheckNow" });
      checkUpdateDashBtn.disabled = false;
      checkUpdateDashBtn.textContent = orig;
      if (res?.ok && res.state) {
        applyDashboardUpdateState(res.state);
        if (!res.state.hasUpdate) {
          showNotice("info", `✅ GoFleet Enhancer v${res.state.localVersion} est à jour (${res.state.latestSha || res.state.branch || HUB_CFG.branch || "mohammedia"}).`);
        }
      } else {
        showNotice("warn", `⚠️ Impossible de vérifier les mises à jour : ${res?.error || "Hors-ligne"}`);
      }
    });
  }
  if (downloadUpdateDashBtn) {
    downloadUpdateDashBtn.addEventListener("click", async () => {
      downloadUpdateDashBtn.disabled = true;
      downloadUpdateDashBtn.textContent = "⏳ Téléchargement...";
      const res = await sendSwMessage({ action: "updateDownloadZip" });
      downloadUpdateDashBtn.disabled = false;
      downloadUpdateDashBtn.textContent = res?.ok ? "✅ ZIP téléchargé" : "❌ Erreur";
    });
  }
  if (reloadExtensionDashBtn) {
    reloadExtensionDashBtn.addEventListener("click", () => {
      sendSwMessage({ action: "updateReloadExtension" });
    });
  }

  await loadFromDatabase();
});
