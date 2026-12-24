function formatDate(date = new Date()) {
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

function getDayAndFormattedDateFr(dateStr = null) {
  let d;
  if (dateStr) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, day] = dateStr.split("-").map(Number);
      d = new Date(y, m - 1, day);
    } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) {
      const [day, m, y] = dateStr.split("/").map(Number);
      d = new Date(y, m - 1, day);
    } else {
      d = new Date(dateStr);
    }
  } else {
    d = new Date();
  }
  if (isNaN(d.getTime())) d = new Date();

  const daysFr = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
  const dayName = daysFr[d.getDay()];
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();

  const dateFormatted = `${dd}/${mm}/${yyyy}`;
  const dayFull = `${dayName} ${dateFormatted}`;
  const dateIso = `${yyyy}-${mm}-${dd}`;
  const dateFile = `${dd}-${mm}-${yyyy}`;
  return { dayName, dateFormatted, dayFull, dateIso, dateFile };
}

function parseIsoDateOrNull(dateStr = null) {
  if (!dateStr || typeof dateStr !== "string") return null;
  const s = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  const frMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (frMatch) return `${frMatch[3]}-${frMatch[2]}-${frMatch[1]}`;
  return null;
}

function toIsoDateStr(dateStr = null) {
  const explicit = parseIsoDateOrNull(dateStr);
  if (explicit) return explicit;
  if (dateStr) {
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, "0");
      const d = String(parsed.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }
  }
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function filterParcelsForDayAndTournee(parcels, targetIso, targetTourneeId = null) {
  const tIso = parseIsoDateOrNull(targetIso);
  const tTid = targetTourneeId && targetTourneeId !== "N/A" ? String(targetTourneeId).trim() : "";
  return (Array.isArray(parcels) ? parcels : []).filter((p) => {
    if (!p) return false;
    const pIso = parseIsoDateOrNull(p.date);
    if (tIso && pIso && pIso !== tIso) return false;
    const pTid = p.tourneeId && p.tourneeId !== "N/A" ? String(p.tourneeId).trim() : "";
    if (tTid && pTid && pTid !== tTid) return false;
    return true;
  });
}

function isNonDeliveredEntryForDate(entry, targetIso, expectedTourneeId = null, fromTargetHist = false, knownTourneeIds = null) {
  if (!entry || typeof entry !== "object") return false;
  const tIso = parseIsoDateOrNull(targetIso);
  if (!tIso) return false;

  const eTid = entry.tourneeId && entry.tourneeId !== "N/A" ? String(entry.tourneeId).trim() : "";
  const expTid = expectedTourneeId && expectedTourneeId !== "N/A" ? String(expectedTourneeId).trim() : "";
  if (expTid && eTid && expTid !== eTid) return false;

  const eIso = parseIsoDateOrNull(entry.dateIso) || parseIsoDateOrNull(entry.date);
  if (eIso && eIso !== tIso) return false;

  const rawParcels = Array.isArray(entry.parcels) ? entry.parcels : [];
  if (rawParcels.length > 0) {
    const validForDay = filterParcelsForDayAndTournee(rawParcels, tIso, expTid || eTid);
    if (validForDay.length === 0) return false;
  }

  if (eIso === tIso) return true;
  if (fromTargetHist) return true;
  if (eTid && expTid && eTid === expTid) return true;
  if (eTid && knownTourneeIds && knownTourneeIds.has(eTid)) return true;
  return false;
}

function classifyParcelAjournAnnule(parcel) {
  const st = String(parcel?.statut || "").toLowerCase();
  const rs = String(parcel?.raisonAnnulation || "").toLowerCase();
  if (st.includes("annul") || st.includes("refus")) return "annule";
  if (st.includes("ajourn") || st.includes("report")) return "ajourne";
  if (rs.includes("annul") || rs.includes("refus")) return "annule";
  if (rs.includes("ajourn") || rs.includes("report") || rs.includes("injoignable") || rs.includes("absent") || rs.includes("pas chez")) return "ajourne";
  return "ajourne";
}

function buildRiderSlaDefenseComment({ totalC, livC, ajourneC, annuleC, retNonRec = 0, parcels = [], focusCat = "all" }) {
  const tCol = Number(totalC) || 0;
  const liv = Number(livC) || 0;
  const aj = Number(ajourneC) || 0;
  const an = Number(annuleC) || 0;
  if (tCol === 0 && (!parcels || parcels.length === 0)) {
    return "Aucune tournée / 0 colis assigné";
  }

  let grcCancel = 0;
  let badOrderData = 0;
  let clientRefusal = 0;
  let clientUnreach = 0;
  let otherCancel = 0;
  const orderGroups = {};

  (parcels || []).forEach((p) => {
    const code = String(p?.colis || "").trim().toUpperCase();
    const baseMatch = code.match(/^([A-Z]{2,4}\d{8,9})/i);
    const groupKey = baseMatch ? baseMatch[1] : null;

    if (classifyParcelAjournAnnule(p) === "annule") {
      const txt = `${p?.raisonAnnulation || ""} ${p?.statut || ""}`.toLowerCase();
      if (txt.includes("edl 6") || txt.includes("edl\u00a06") || txt.includes("grc") || txt.includes("app") || txt.includes("déjà demand") || txt.includes("deja demand")) {
        grcCancel++;
      } else if (txt.includes("edl 9") || txt.includes("edl\u00a09") || txt.includes("edl 3") || txt.includes("edl\u00a03") || txt.includes("téléphone") || txt.includes("telephone") || txt.includes("adresse")) {
        badOrderData++;
      } else if (txt.includes("edl 1") || txt.includes("edl\u00a01") || txt.includes("edl 2") || txt.includes("edl\u00a02") || txt.includes("absent") || txt.includes("indisponible") || txt.includes("injoignable") || txt.includes("répond") || txt.includes("repond")) {
        clientUnreach++;
      } else if (txt.includes("edl 5") || txt.includes("edl\u00a05") || txt.includes("refus") || txt.includes("prix") || txt.includes("cher")) {
        clientRefusal++;
      } else {
        otherCancel++;
      }
      if (groupKey) {
        orderGroups[groupKey] = (orderGroups[groupKey] || 0) + 1;
      }
    }
  });

  const multiOrders = Object.values(orderGroups).filter((c) => c >= 2);
  const multiParcelSum = multiOrders.reduce((s, c) => s + c, 0);
  const multiNote =
    multiOrders.length > 0
      ? ` (dont ${multiParcelSum} colis groupés sur ${multiOrders.length} commande(s) client)`
      : "";

  const extParts = [];
  if (clientRefusal > 0) extParts.push(`${clientRefusal} refus client [EDL 5]`);
  if (grcCancel > 0) extParts.push(`${grcCancel} déjà annulé(s) sur GRC/APP [EDL 6]`);
  if (badOrderData > 0) extParts.push(`${badOrderData} erreur tél/changement adresse [EDL 3/9]`);
  if (clientUnreach > 0) extParts.push(`${clientUnreach} client absent/injoignable [EDL 1/2]`);
  if (otherCancel > 0) extParts.push(`${otherCancel} autre(s) annulation(s)`);
  const extText = extParts.length > 0 ? extParts.join(", ") : `${an} annulation(s) client`;

  const externalTotal = parcels && parcels.length > 0
    ? grcCancel + badOrderData + clientRefusal + clientUnreach + otherCancel
    : an;
  const deliverableBase = Math.max(liv, tCol - externalTotal);
  const rawRate = tCol > 0 ? (liv / tCol) * 100 : 0;
  const adjRate = deliverableBase > 0 ? (liv / deliverableBase) * 100 : rawRate;
  const retTxt = retNonRec > 0 ? ` • ${retNonRec} retour(s) non récupéré(s)` : "";

  if (tCol === 0) {
    return {
      analyse: `${aj} ajourné(s), ${an} annulé(s) (${extText})${multiNote}`,
      comment: `Tournée incomplète (${aj} ajourné(s), ${an} annulé(s)) liée à ${extText}.`,
    };
  }

  const gapColis = Math.max(1, Math.ceil(tCol * 0.8) - liv);
  const analyse = `${liv}/${tCol} livrés (${rawRate.toFixed(1)}%) • ${aj} ajourné(s), ${an} annulé(s) [${extText}] • Taux corrigé : ${adjRate.toFixed(1)}%${retTxt}`;

  let comment = "";
  if (rawRate >= 80) {
    const label = rawRate >= 90 ? "Objectif ≥80% largement dépassé" : "Objectif 80% atteint";
    if (focusCat === "ajourne") {
      comment = `${label} (${rawRate.toFixed(1)}%). Les ${aj} colis ajournés restent en relance J+1 pendant le pic Black Friday ; taux réel hors annulations client : ${adjRate.toFixed(1)}%.`;
    } else if (focusCat === "annule") {
      comment = `${label} (${rawRate.toFixed(1)}%). Les ${an} annulations (${extText}${multiNote}) sont imputables aux clients/GRC ; taux opérationnel réel : ${adjRate.toFixed(1)}%.`;
    } else {
      comment = `${label} (${rawRate.toFixed(1)}%). Malgré ${an} annulation(s) client/GRC (${extText}), la performance réelle sur colis livrables atteint ${adjRate.toFixed(1)}%.`;
    }
  } else {
    const validatedTxt = adjRate >= 80
      ? ` — preuve que l'objectif ≥80% est respecté dès retrait des causes externes`
      : ` — écart fortement réduit sans les refus/erreurs client`;
    if (focusCat === "ajourne") {
      comment = `Sous le seuil de 80% (à ${gapColis} colis en pic Black Friday) : ${aj} colis reportés en relance J+1 et ${an} annulation(s) hors contrôle (${extText}${multiNote}). Taux réel corrigé : ${adjRate.toFixed(1)}%${validatedTxt}.`;
    } else {
      comment = `Sous le seuil de 80% (à ${gapColis} colis en pic Black Friday) à cause de ${an} annulation(s) hors responsabilité livreur (${extText}${multiNote})${aj > 0 ? ` et de ${aj} colis ajourné(s) en relance J+1` : ""}. Hors facteurs client/GRC, le livreur réalise ${adjRate.toFixed(1)}%${validatedTxt}.`;
    }
  }

  return { analyse, comment };
}

async function fetchAiRiderSlaComments(riderPayloads) {
  try {
    const { gofleet_gemini_api_key = "", gofleet_use_ai_comments = undefined } = await chrome.storage.local.get({
      gofleet_gemini_api_key: "",
      gofleet_use_ai_comments: undefined,
    });
    let envGemKey = "";
    try {
      const envResp = await fetch(chrome.runtime.getURL("env.json"));
      if (envResp && envResp.ok) {
        const ej = await envResp.json();
        envGemKey = String(ej?.GEMINI_API_KEY || ej?.geminiApiKey || "").trim();
      }
    } catch (_) {}

    const apiKey = String(envGemKey || gofleet_gemini_api_key || "").trim();
    const isEnabled =
      typeof gofleet_use_ai_comments === "boolean" ? gofleet_use_ai_comments : Boolean(envGemKey);
    if (!isEnabled || !apiKey || !Array.isArray(riderPayloads) || riderPayloads.length === 0) {
      return {};
    }

    const prompt =
      "Tu es responsable des opérations de livraison partenaire de Marjane Mall pendant le Black Friday (cible SLA : 80%). " +
      "Pour chaque livreur dans le JSON ci-dessous, rédige un commentaire professionnel et convaincant en français (1 à 2 phrases max, ton factuel pour défendre le livreur auprès de Marjane Mall) " +
      "expliquant pourquoi le seuil de 80% n'a pas été atteint (ou comment la performance est solide) en citant les vrais chiffres (EDL 5 refus client, EDL 6 déjà annulé GRC/APP, EDL 3/9 adresse ou téléphone erroné, EDL 1/2 absent/injoignable, colis ajournés en relance J+1, commandes multi-colis et taux hors facteurs client). " +
      "Retourne UNIQUEMENT un objet JSON { \"NOM_LIVREUR\": \"commentaire\" }.\nDonnées :\n" +
      JSON.stringify(riderPayloads);

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.3 },
      }),
    });
    if (!resp.ok) return {};
    const json = await resp.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (err) {
    console.warn("[GoFleet AI] Repli sur le moteur local (Gemini indisponible):", err);
    return {};
  }
}

async function generateDeliveryExcel(customData = null, targetDateStr = null) {
  try {
    let deliveryBoys = customData;
    let effectiveDateStr = targetDateStr;
    const requestedIso = toIsoDateStr(effectiveDateStr);
    const stored = await chrome.storage.local.get({
      deliveryBoys: [],
      deliveryBoysDate: "",
      caissier_history: {},
      gofleet_non_delivered_by_rider: {},
      gofleet_non_delivered_history: {},
    });
    if (!deliveryBoys || !deliveryBoys.length) {
      const histBoys = (stored.caissier_history || {})[requestedIso]?.deliveryBoys;
      if (histBoys && histBoys.length > 0) {
        deliveryBoys = histBoys;
      } else if (stored.deliveryBoys && stored.deliveryBoys.length > 0) {
        const storedDateIso = parseIsoDateOrNull(stored.deliveryBoysDate);
        if (!effectiveDateStr && storedDateIso) {
          effectiveDateStr = storedDateIso;
          deliveryBoys = stored.deliveryBoys;
        } else if (!storedDateIso || storedDateIso === requestedIso) {
          deliveryBoys = stored.deliveryBoys;
        } else {
          deliveryBoys = [];
        }
      }
    }

    if (!deliveryBoys || !deliveryBoys.length) {
      alert(`Aucune donnée de livreur disponible pour l'export (${requestedIso}).`);
      return;
    }

    const rowUniqueDates = Array.from(
      new Set(deliveryBoys.map((b) => parseIsoDateOrNull(b?.workDate)).filter(Boolean))
    ).sort();
    const isMultiDate =
      (targetDateStr === "MULTI" && rowUniqueDates.length > 1) ||
      (!targetDateStr && rowUniqueDates.length > 1);
    if (targetDateStr === "MULTI" && rowUniqueDates.length === 1) {
      effectiveDateStr = rowUniqueDates[0];
    }

    const { dayName, dateFormatted, dayFull, dateIso } = getDayAndFormattedDateFr(
      isMultiDate ? rowUniqueDates[0] : effectiveDateStr
    );
    const displayPeriodLabel = isMultiDate
      ? `Du ${rowUniqueDates[0]} au ${rowUniqueDates[rowUniqueDates.length - 1]}`
      : dayFull;
    const allNdHistory = stored.gofleet_non_delivered_history || {};
    const historyForDate = allNdHistory[dateIso] || {};
    const byRiderMap = stored.gofleet_non_delivered_by_rider || {};
    const normalizeRiderKey = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    const knownTourneeIds = new Set(
      deliveryBoys.map((b) => b?.tourneeId && String(b.tourneeId).trim()).filter((id) => id && id !== "N/A")
    );
    const tourneeByRiderName = new Map();
    deliveryBoys.forEach((b) => {
      if (b?.name && b?.tourneeId && b.tourneeId !== "N/A") {
        tourneeByRiderName.set(normalizeRiderKey(b.name), String(b.tourneeId).trim());
      }
    });

    const nonDeliveredByRider = new Map();
    const nonDeliveredByTournee = new Map();
    const registerEntry = (k, v, fromHist, targetIso) => {
      const expectedTid = tourneeByRiderName.get(normalizeRiderKey(v?.livreur || k)) || null;
      if (!isNonDeliveredEntryForDate(v, targetIso, expectedTid, fromHist, knownTourneeIds)) return;
      const cleanParcels = filterParcelsForDayAndTournee(v.parcels || [], targetIso, v.tourneeId || expectedTid);
      if (Array.isArray(v.parcels) && v.parcels.length > 0 && cleanParcels.length === 0) return;
      const cleanEntry = { ...v, parcels: cleanParcels, __fromDateHistory: fromHist };
      const rKey = normalizeRiderKey(v.livreur || k);
      if (!nonDeliveredByRider.has(`${targetIso}::${rKey}`) || fromHist) nonDeliveredByRider.set(`${targetIso}::${rKey}`, cleanEntry);
      if (!nonDeliveredByRider.has(rKey) || fromHist) nonDeliveredByRider.set(rKey, cleanEntry);
      if (v.tourneeId && v.tourneeId !== "N/A" && (!nonDeliveredByTournee.has(String(v.tourneeId)) || fromHist)) {
        nonDeliveredByTournee.set(String(v.tourneeId), cleanEntry);
      }
    };
    Object.entries(byRiderMap).forEach(([k, v]) => registerEntry(k, v, false, dateIso));
    const datesToLoad = isMultiDate ? rowUniqueDates : [dateIso];
    datesToLoad.forEach((dKey) => {
      Object.entries(allNdHistory[dKey] || {}).forEach(([k, v]) => registerEntry(k, v, true, dKey));
    });
    const wb = await XlsxPopulate.fromBlankAsync();
    const ws = wb.sheet(0);
    ws.name(isMultiDate ? "SYNTHESE_RECHERCHE" : `SYNTHESE_${dateIso}`);
    ws.gridLinesVisible(true);

    // Column Widths (10 columns A to J)
    const colWidths = {
      A: 6,   // N°
      B: 22,  // Date / Jour
      C: 28,  // Livreur / Tournée
      D: 15,  // Total Colis
      E: 15,  // Livrés
      F: 15,  // Ajourné
      G: 18,  // Annulé
      H: 19,  // Retours Récupérés
      I: 21,  // Retours Non Récupérés
      J: 24   // Taux de Livraison (%)
    };
    for (const [col, w] of Object.entries(colWidths)) {
      ws.column(col).width(w);
    }

    // Row 1: Header Banner
    ws.row(1).height(38);
    ws.range("A1:J1").merged(true).value("MARJANE MALL • SUIVI QUOTIDIEN DE LIVRAISON & CONTRÔLE DE CAISSE")
      .style({
        fill: "0F172A",
        fontColor: "FFFFFF",
        bold: true,
        fontSize: 14,
        fontFamily: "Segoe UI",
        horizontalAlignment: "center",
        verticalAlignment: "center"
      });

    // Row 2: Subtitle Metadata (updated after multi-day consolidation if needed)
    const riderCountTarget = isMultiDate
      ? new Set(deliveryBoys.map((b) => normalizeRiderKey(b.name))).size
      : deliveryBoys.length;
    ws.row(2).height(20);
    ws.range("A2:J2").merged(true).value(
      `📅 Période : ${displayPeriodLabel} | 🛵 ${riderCountTarget} livreur(s)${isMultiDate ? ` (${rowUniqueDates.length} jours cumulés)` : ""} | Export mis à jour automatiquement via GoFleet Enhancer`
    ).style({
      fill: "1E293B",
      fontColor: "94A3B8",
      italic: true,
      fontSize: 9.5,
      fontFamily: "Segoe UI",
      horizontalAlignment: "center",
      verticalAlignment: "center"
    });

    // Row 3: Spacer
    ws.row(3).height(8);

    // Rows 4-6: KPI Cards
    ws.row(4).height(22);
    ws.row(5).height(22);
    ws.row(6).height(22);

    const startRow = 9;
    const endRow = startRow + riderCountTarget - 1;

    function styleCard(colStart, colEnd, title, titleFill, titleColor, formulaOrVal, valColor, borderColor, isPct = false, isDate = false, isBig = false) {
      const titleTarget = colStart === colEnd
        ? ws.cell(colStart + "4")
        : ws.range(colStart + "4:" + colEnd + "4").merged(true);
      titleTarget.value(title)
        .style({
          fill: titleFill,
          fontColor: titleColor,
          bold: true,
          fontSize: isBig ? 10.5 : 8.5,
          fontFamily: "Segoe UI",
          horizontalAlignment: "center",
          verticalAlignment: "center",
          topBorder: isBig ? "medium" : "thin",
          leftBorder: isBig ? "medium" : "thin",
          rightBorder: isBig ? "medium" : "thin",
          bottomBorder: "none",
          borderColor: borderColor
        });
      const valRange = ws.range(colStart + "5:" + colEnd + "6").merged(true);
      if (typeof formulaOrVal === "string" && (formulaOrVal.startsWith("=") || formulaOrVal.includes("("))) {
        valRange.formula(formulaOrVal.startsWith("=") ? formulaOrVal.slice(1) : formulaOrVal);
      } else {
        valRange.value(formulaOrVal);
      }
      valRange.style({
        fill: "FFFFFF",
        fontColor: valColor,
        bold: true,
        fontSize: isBig ? 22 : (isDate ? 11 : 16),
        fontFamily: "Segoe UI",
        horizontalAlignment: "center",
        verticalAlignment: "center",
        bottomBorder: isBig ? "medium" : "thin",
        leftBorder: isBig ? "medium" : "thin",
        rightBorder: isBig ? "medium" : "thin",
        topBorder: "none",
        borderColor: borderColor,
        numberFormat: isDate ? "dddd dd/mm/yyyy" : (isPct ? "0.0%" : "#,##0")
      });
    }

    styleCard("A", "B", isMultiDate ? "📅 PÉRIODE DE L'EXPORT" : "📅 JOUR DE L'EXPORT", "F1F5F9", "334155", displayPeriodLabel, "0F172A", "CBD5E1", false, !isMultiDate, false);
    styleCard("C", "D", "📦 TOTAL COLIS ASSIGNÉS", "F1F5F9", "475569", `SUM(D${startRow}:D${endRow})`, "0F172A", "CBD5E1", false, false, false);
    styleCard("E", "F", "✅ TOTAL COLIS LIVRÉS", "ECFDF5", "065F46", `SUM(E${startRow}:E${endRow})`, "059669", "A7F3D0", false, false, false);
    styleCard("G", "G", "⏸️ COLIS AJOURNÉ", "FFFBEB", "B45309", `SUM(F${startRow}:F${endRow})`, "D97706", "FDE68A", false, false, false);
    styleCard("H", "H", "❌ COLIS ANNULÉ", "FFF1F2", "9F1239", `SUM(G${startRow}:G${endRow})`, "E11D48", "FECDD3", false, false, false);
    styleCard("I", "J", "🎯 TAUX LIVRAISON GLOBAL", "EFF6FF", "1E40AF", "IF(C5>0, E5/C5, 0)", "2563EB", "2563EB", true, false, true);

    // Row 7: Spacer
    ws.row(7).height(10);

    // Row 8: Table Headers
    ws.row(8).height(28);
    const headers = [
      { col: "A", text: "N°" },
      { col: "B", text: isMultiDate ? "Période / Jours" : "Date / Jour" },
      { col: "C", text: "Livreur / Tournée" },
      { col: "D", text: "Total Colis" },
      { col: "E", text: "Livrés" },
      { col: "F", text: "Ajourné" },
      { col: "G", text: "Annulé" },
      { col: "H", text: "Retours Récupérés" },
      { col: "I", text: "Retours Non Récupérés" },
      { col: "J", text: "Taux de Livraison (%)" },
    ];

    headers.forEach((h) => {
      ws.cell(h.col + "8").value(h.text).style({
        fill: "1E293B",
        fontColor: "FFFFFF",
        bold: true,
        fontSize: 9.5,
        fontFamily: "Segoe UI",
        horizontalAlignment: "center",
        verticalAlignment: "center",
        border: "thin",
        borderColor: "0F172A"
      });
    });

    const isValidParcelItem = (p) => {
      if (!p) return false;
      const st = String(p.statut || "").toLowerCase();
      const code = String(p.colis || "").trim().toUpperCase();
      if (code.startsWith("RET")) return false;
      return !(
        st.includes("retour") ||
        st.includes("récupér") ||
        st.includes("recupere") ||
        st.includes("reçu hub") ||
        st.includes("recu hub") ||
        st.includes("reçu au hub") ||
        st.includes("recu au hub") ||
        st.includes("affecté") ||
        st.includes("affecte") ||
        st.includes("assigné") ||
        st.includes("assigne") ||
        st.includes("ramassage")
      );
    };

    const resolvedRows = deliveryBoys.map((entry) => {
      const totalC = Number(entry.totalColis) || 0;
      const livC = Number(entry.livree) || 0;
      const nonLivC = Number(entry.nonLivree) || 0;
      const retRec = Number(entry.retourRecupere) || 0;
      const retNonRec = Number(entry.retourNonRecupere) || 0;

      // Resolve Ajourné & Annulé strictly from same-day + same-tournee parcels (zero cross-day mixing)
      const entryIso = parseIsoDateOrNull(entry.workDate) || dateIso;
      const entryDayLabel = entry.workDate ? getDayAndFormattedDateFr(entryIso).dayFull : dayFull;
      const rawCached =
        (entry.tourneeId && nonDeliveredByTournee.get(String(entry.tourneeId))) ||
        nonDeliveredByRider.get(`${entryIso}::${normalizeRiderKey(entry.name)}`) ||
        nonDeliveredByRider.get(normalizeRiderKey(entry.name));
      const cachedND =
        rawCached &&
        isNonDeliveredEntryForDate(rawCached, entryIso, entry.tourneeId, !!rawCached.__fromDateHistory, knownTourneeIds)
          ? rawCached
          : null;

      let ajourneC = nonLivC === 0 ? 0 : typeof entry.ajourne === "number" ? entry.ajourne : null;
      let annuleC = nonLivC === 0 ? 0 : typeof entry.annule === "number" ? entry.annule : null;

      const validCachedParcels =
        nonLivC > 0 && cachedND && Array.isArray(cachedND.parcels)
          ? filterParcelsForDayAndTournee(cachedND.parcels, entryIso, entry.tourneeId).filter(isValidParcelItem)
          : [];

      if (validCachedParcels.length > 0) {
        let aCnt = 0;
        let cCnt = 0;
        validCachedParcels.forEach((p) => {
          if (classifyParcelAjournAnnule(p) === "annule") cCnt++;
          else aCnt++;
        });
        ajourneC = aCnt;
        annuleC = cCnt;
      }
      if (ajourneC === null) ajourneC = 0;
      if (annuleC === null) annuleC = 0;

      return {
        name: entry.name,
        workDate: entryIso,
        entryDayLabel,
        totalC,
        livC,
        ajourneC,
        annuleC,
        retRec,
        retNonRec,
      };
    });

    let displayRows = resolvedRows;
    if (isMultiDate) {
      const byRider = new Map();
      resolvedRows.forEach((row) => {
        const key = normalizeRiderKey(row.name);
        if (!byRider.has(key)) {
          byRider.set(key, {
            name: row.name,
            datesSet: new Set(),
            totalC: 0,
            livC: 0,
            ajourneC: 0,
            annuleC: 0,
            retRec: 0,
            retNonRec: 0,
          });
        }
        const agg = byRider.get(key);
        if (row.workDate) agg.datesSet.add(row.workDate);
        agg.totalC += row.totalC;
        agg.livC += row.livC;
        agg.ajourneC += row.ajourneC;
        agg.annuleC += row.annuleC;
        agg.retRec += row.retRec;
        agg.retNonRec += row.retNonRec;
      });
      displayRows = Array.from(byRider.values())
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((agg) => {
          const rDates = Array.from(agg.datesSet).sort();
          const periodLabel =
            rDates.length <= 1
              ? getDayAndFormattedDateFr(rDates[0] || dateIso).dayFull
              : `${getDayAndFormattedDateFr(rDates[0]).dateFormatted} - ${getDayAndFormattedDateFr(rDates[rDates.length - 1]).dateFormatted} (${rDates.length}j)`;
          return { ...agg, entryDayLabel: periodLabel };
        });
    }

    displayRows.forEach((row, index) => {
      const r = startRow + index;
      const bg = (index % 2 === 0) ? "FFFFFF" : "F8FAFC";
      ws.row(r).height(24);
      ws.cell("A" + r).value(index + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell("B" + r).value(row.entryDayLabel).style({ fill: bg, fontColor: "475569", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell("C" + r).value(row.name).style({ fill: bg, fontColor: "1E293B", bold: true, horizontalAlignment: "left", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      ws.cell("D" + r).value(row.totalC).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell("E" + r).value(row.livC).style({ fill: "F0FDF4", fontColor: "059669", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell("F" + r).value(row.ajourneC).style({ fill: "FFFBEB", fontColor: "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell("G" + r).value(row.annuleC).style({ fill: "FFF1F2", fontColor: "E11D48", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell("H" + r).value(row.retRec).style({ fill: bg, fontColor: "0D9488", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell("I" + r).value(row.retNonRec).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
      ws.cell("J" + r).formula(`IF(D${r}>0, E${r}/D${r}, 0)`).style({ fill: bg, fontColor: "2563EB", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "0.0%" });
    });

    // Total row
    const totalRow = startRow + displayRows.length;
    ws.row(totalRow).height(28);
    ws.range(`A${totalRow}:C${totalRow}`).merged(true).value(`TOTAL GÉNÉRAL (${displayRows.length} livreurs)`)
      .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 10, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
    ws.cell(`D${totalRow}`).formula(`SUM(D${startRow}:D${endRow})`).style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
    ws.cell(`E${totalRow}`).formula(`SUM(E${startRow}:E${endRow})`).style({ fill: "0F172A", fontColor: "34D399", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
    ws.cell(`F${totalRow}`).formula(`SUM(F${startRow}:F${endRow})`).style({ fill: "0F172A", fontColor: "FBBF24", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
    ws.cell(`G${totalRow}`).formula(`SUM(G${startRow}:G${endRow})`).style({ fill: "0F172A", fontColor: "F87171", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
    ws.cell(`H${totalRow}`).formula(`SUM(H${startRow}:H${endRow})`).style({ fill: "0F172A", fontColor: "2DD4BF", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
    ws.cell(`I${totalRow}`).formula(`SUM(I${startRow}:I${endRow})`).style({ fill: "0F172A", fontColor: "CBD5E1", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
    ws.cell(`J${totalRow}`).formula(`IF(D${totalRow}>0, E${totalRow}/D${totalRow}, 0)`).style({ fill: "0F172A", fontColor: "60A5FA", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "0.0%" });

    if (isMultiDate) {
      const wsDet = wb.addSheet("DETAIL_PAR_JOUR");
      for (const [col, w] of Object.entries(colWidths)) {
        wsDet.column(col).width(w);
      }
      wsDet.row(1).height(34);
      wsDet.range("A1:J1").merged(true).value("DÉTAIL JOURNALIER PAR LIVREUR")
        .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 13, fontFamily: "Segoe UI", horizontalAlignment: "center", verticalAlignment: "center" });
      wsDet.row(3).height(24);
      headers.forEach((h) => {
        wsDet.cell(h.col + "3").value(h.col === "B" ? "Date / Jour" : h.text).style({
          fill: "1E293B", fontColor: "FFFFFF", bold: true, fontSize: 9.5, fontFamily: "Segoe UI",
          horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A"
        });
      });
      resolvedRows.forEach((row, idx) => {
        const rn = 4 + idx;
        const bg = (idx % 2 === 0) ? "FFFFFF" : "F8FAFC";
        wsDet.row(rn).height(22);
        wsDet.cell("A" + rn).value(idx + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsDet.cell("B" + rn).value(row.entryDayLabel).style({ fill: bg, fontColor: "475569", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsDet.cell("C" + rn).value(row.name).style({ fill: bg, fontColor: "1E293B", bold: true, horizontalAlignment: "left", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsDet.cell("D" + rn).value(row.totalC).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell("E" + rn).value(row.livC).style({ fill: "F0FDF4", fontColor: "059669", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell("F" + rn).value(row.ajourneC).style({ fill: "FFFBEB", fontColor: "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell("G" + rn).value(row.annuleC).style({ fill: "FFF1F2", fontColor: "E11D48", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell("H" + rn).value(row.retRec).style({ fill: bg, fontColor: "0D9488", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell("I" + rn).value(row.retNonRec).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDet.cell("J" + rn).formula(`IF(D${rn}>0, E${rn}/D${rn}, 0)`).style({ fill: bg, fontColor: "2563EB", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "0.0%" });
      });
    }

    const blob = await wb.outputAsync("blob");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = isMultiDate
      ? `EXPORT_LIVREURS_${rowUniqueDates[0]}_AU_${rowUniqueDates[rowUniqueDates.length - 1]}.xlsx`
      : `EXPORT_LIVREURS_${dayName.toUpperCase()}_${dateIso}.xlsx`;
    document.body.appendChild(a);
    a.click();

    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  } catch (error) {
    console.error("Excel generation failed:", error);
    alert("Erreur de génération Excel: " + error.message);
  }
}

const button = document.getElementById("colisInfoInSourceView");
const targetUrl =
  "https://tms.marjanemall.ma/Hub/Consultation/ZoneColisList?zoneId=4";

button.addEventListener("click", async () => {
  try {
    button.disabled = true;
    const originalContent = button.innerHTML;

    // Show spinner while loading
    button.innerHTML = `
      <span class="button-spinner-wrapper">
        <span class="spinner"></span>
        <span>Chargement...</span>
      </span>
    `;

    // Fetch the raw HTML
    const response = await fetch(targetUrl, { credentials: "include" });
    let html = await response.text();

    // Clean HTML (remove scripts and stylesheets)
    html = html.replace(
      /<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi,
      ""
    );
    html = html.replace(/<link[^>]*rel=["']stylesheet["'][^>]*>/gi, "");

    // Wrap in basic HTML structure to ensure compatibility
    const finalHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8">
          <title>Colis Info</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 20px; }
            table { border-collapse: collapse; width: 100%; }
            td, th { border: 1px solid #ccc; padding: 6px; text-align: left; }
          </style>
        </head>
        <body>
          ${html}
        </body>
      </html>
    `;

    // Create a blob with cleaned HTML
    const blob = new Blob([finalHtml], { type: "text/html" });
    const blobUrl = URL.createObjectURL(blob);

    // Open tab AFTER everything is ready
    chrome.tabs.create({ url: blobUrl });

    // Restore button content
    button.innerHTML = originalContent;
    button.disabled = false;
  } catch (error) {
    console.error("Failed to open source view:", error);
    button.disabled = false;
    button.innerHTML = "Erreur ! Réessayer";
  }
});

async function generateExcel() {
  try {
    const { expeditions = [] } = await chrome.storage.local.get("expeditions");

    const templatePath = chrome.runtime.getURL(
      "dummy-content/ECHEC-RETOUR_CLIENT-CASABLANCA.xlsx"
    );
    const templateBuffer = await fetch(templatePath).then((r) =>
      r.arrayBuffer()
    );

    const workbook = await XlsxPopulate.fromDataAsync(templateBuffer);

    const processData = (suffix) =>
      expeditions.flatMap((exp) =>
        exp.palettes
          .filter((p) => p.number.endsWith(suffix))
          .map((p) => ({
            paletteNumber: p.number,
            expeditionNumber: exp.number.replace("N° ", ""),
            tourneeNumber: exp.tourneeNumber,
            colisCount: p.colisCount,
            colis: p.colis,
          }))
      );

    function formatDate(date = new Date()) {
      const d = date;
      const month = `${d.getMonth() + 1}`.padStart(2, "0");
      const day = `${d.getDate()}`.padStart(2, "0");
      const year = d.getFullYear();
      return `${year}-${month}-${day}`;
    }

    // Update sheet
    const updateSheet = (sheetName, data) => {
      const sheet = workbook.sheet(sheetName);
      sheet.cell("I2").value(formatDate());

      data.forEach((item) => {
        sheet.cell("J4").value(item.expeditionNumber);
        sheet.cell("J5").value(item.tourneeNumber);
        sheet.cell("J9").value(item.colisCount);

        ["A", "B", "C", "D", "E"].forEach((col) => {
          sheet.cell(`${col}12`).value(item.paletteNumber);
        });

        const cols = ["F", "G", "H", "I", "J"];
        for (const col of cols) {
          for (let row = 12; row <= 30; row++) {
            const cell = sheet.cell(`${col}${row}`);
            cell.clear();
          }
        }

        let colisIndex = 0;
        for (const col of cols) {
          for (let row = 12; row <= 30; row++) {
            if (colisIndex < item.colis.length) {
              const colis = item.colis[colisIndex];
              sheet.cell(`${col}${row}`).value(colis.number);
              colisIndex++;
            }
          }
        }
      });
    };

    const findSheetByKeyword = (kw, fallbackName) => {
      const sheets = typeof workbook.sheets === "function" ? workbook.sheets() : [];
      const found = sheets.find((s) => String(s?.name?.() || "").toLowerCase().includes(kw));
      return found ? found.name() : fallbackName;
    };
    updateSheet(findSheetByKeyword("echec", "ECHEC CASA"), processData("001"));
    updateSheet(findSheetByKeyword("rtc", "RTC CASA"), processData("002"));

    const blob = await workbook.outputAsync("blob");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ECHEC DE LIVRAISON _RETOUR CLIENT_${formatDate()}.xlsx`;
    document.body.appendChild(a);
    a.click();

    await chrome.storage.local.remove("expeditions");

    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  } catch (error) {
    console.error("Excel generation failed:", error);
    alert("Erreur de génération Excel: " + error.message);
  }
}

async function generateExcelHorsCasa() {
  try {
    const cities = ["tanger", "meknes", "fes", "rabat"];
    const storedData = await chrome.storage.local.get(
      cities.map((c) => `expeditions_${c}`)
    );

    const templatePath = chrome.runtime.getURL(
      "dummy-content/ECHEC-RETOUR_CLIENT-HORS-CASA.xlsx"
    );
    const templateBuffer = await fetch(templatePath).then((r) =>
      r.arrayBuffer()
    );
    const workbook = await XlsxPopulate.fromDataAsync(templateBuffer);

    function formatDate(date = new Date()) {
      const month = `${date.getMonth() + 1}`.padStart(2, "0");
      const day = `${date.getDate()}`.padStart(2, "0");
      const year = date.getFullYear();
      return `${year}-${month}-${day}`;
    }

    const updateSheet = (sheetName, data) => {
      const sheet = workbook.sheet(sheetName);
      sheet.cell("I2").value(formatDate());

      let startRow = 12;
      data.forEach((item) => {
        sheet.cell("J4").value(item.expeditionNumber);
        sheet.cell("J5").value(item.tourneeNumber);
        sheet.cell("J9").value(item.colisCount);

        ["A", "B", "C", "D", "E"].forEach((col) => {
          sheet.cell(`${col}${startRow}`).value(item.paletteNumber);
        });

        const cols = ["F", "G", "H", "I", "J"];
        for (const col of cols) {
          for (let row = startRow; row <= 30; row++) {
            sheet.cell(`${col}${row}`).clear();
          }
        }

        let colisIndex = 0;
        for (const col of cols) {
          for (let row = startRow; row <= 30; row++) {
            if (colisIndex < item.colis.length) {
              const colis = item.colis[colisIndex];
              sheet.cell(`${col}${row}`).value(colis.number);
              colisIndex++;
            }
          }
        }
      });
    };

    for (const city of cities) {
      const expeditions = storedData[`expeditions_${city}`] || [];

      const processData = (suffix) =>
        expeditions.flatMap((exp) =>
          exp.palettes
            .filter((p) => p.number.endsWith(suffix))
            .map((p) => ({
              paletteNumber: p.number,
              expeditionNumber: exp.number.replace("N° ", ""),
              tourneeNumber: exp.tourneeNumber,
              colisCount: p.colisCount,
              colis: p.colis,
            }))
        );

      updateSheet(`ECHEC ${city.toUpperCase()}`, processData("001"));
      updateSheet(`RTC ${city.toUpperCase()}`, processData("002"));
    }

    const blob = await workbook.outputAsync("blob");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ECHEC-RETOUR_CLIENT-HORS-CASA_${formatDate()}.xlsx`;
    document.body.appendChild(a);
    a.click();

    await chrome.storage.local.remove(cities.map((c) => `expeditions_${c}`));

    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  } catch (error) {
    console.error("Excel generation failed:", error);
    alert("Erreur de génération Excel: " + error.message);
  }
}

/**
 * Envoie un message à l'onglet avec injection automatique de secours
 * si le content script a été déconnecté (rechargement de l'extension / onglet orphelin).
 */
async function sendTabMessageWithFallback(tabId, message, tabUrl = "") {
  if (!tabId) {
    throw new Error("Aucun onglet actif détecté.");
  }

  async function trySend() {
    return await chrome.tabs.sendMessage(tabId, message);
  }

  try {
    return await trySend();
  } catch (err) {
    const isConnErr =
      err &&
      err.message &&
      (err.message.includes("Receiving end does not exist") ||
        err.message.includes("Could not establish connection") ||
        err.message.includes("The message port closed"));

    if (!isConnErr) {
      throw err;
    }

    console.warn(
      `[GoFleet] Extension déconnectée de l'onglet ${tabId}. Tentative de réinjection automatique...`,
      err
    );

    // Vérifier si l'URL est injectable (doit être http:// ou https://)
    const url = (tabUrl || "").toLowerCase();
    const isInjectable = url.startsWith("http://") || url.startsWith("https://");

    if (!isInjectable || !chrome.scripting || !chrome.scripting.executeScript) {
      throw new Error(
        "Impossible de communiquer avec cet onglet.\nVeuillez actualiser la page TMS (F5) pour activer l'extension."
      );
    }

    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ["hub_config.js", "xlsx-populate.min.js", "xlsx.full.min.js", "content.js"],
      });

      // Attente courte pour initialiser les listeners
      await new Promise((resolve) => setTimeout(resolve, 350));

      // Deuxième essai
      return await trySend();
    } catch (injectErr) {
      console.error("[GoFleet] Échec de l'injection automatique:", injectErr);
      throw new Error(
        "Connexion avec la page TMS interrompue.\n\n" +
        "Veuillez rafraîchir la page TMS (F5) dans votre navigateur, puis réessayez l'export."
      );
    }
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  // Optional Gemini AI Comments settings initialization (supports env.json + chrome.storage fallback)
  const enableAiCheckbox = document.getElementById("enableAiComments");
  const geminiEnvNote = document.getElementById("geminiEnvNote");
  const geminiKeyRow = document.getElementById("geminiKeyRow");
  const geminiApiInput = document.getElementById("geminiApiKeyInput");
  const saveGeminiBtn = document.getElementById("saveGeminiKeyBtn");
  const aiModeBadge = document.getElementById("aiModeBadge");
  let envGeminiKey = "";

  function updateAiUi(enabled, hasKey, fromEnv = false) {
    if (geminiEnvNote) geminiEnvNote.style.display = enabled && fromEnv ? "block" : "none";
    if (geminiKeyRow) geminiKeyRow.style.display = enabled && !fromEnv ? "flex" : "none";
    if (aiModeBadge) {
      if (enabled && (hasKey || fromEnv)) {
        aiModeBadge.textContent = fromEnv ? "IA Active (ENV)" : "IA Active";
        aiModeBadge.style.background = "#e0e7ff";
        aiModeBadge.style.color = "#4338ca";
      } else if (enabled) {
        aiModeBadge.textContent = "Clé requise";
        aiModeBadge.style.background = "#fef3c7";
        aiModeBadge.style.color = "#b45309";
      } else {
        aiModeBadge.textContent = "Mode Local";
        aiModeBadge.style.background = "#f1f5f9";
        aiModeBadge.style.color = "#475569";
      }
    }
  }

  if (enableAiCheckbox) {
    const aiCfg = await chrome.storage.local.get({
      gofleet_gemini_api_key: "",
      gofleet_use_ai_comments: undefined,
    });
    const resolvedEnabled =
      typeof aiCfg.gofleet_use_ai_comments === "boolean" ? aiCfg.gofleet_use_ai_comments : false;
    enableAiCheckbox.checked = resolvedEnabled;
    if (geminiApiInput && aiCfg.gofleet_gemini_api_key) {
      geminiApiInput.value = aiCfg.gofleet_gemini_api_key;
    }
    updateAiUi(resolvedEnabled, !!(aiCfg.gofleet_gemini_api_key || "").trim(), false);

    enableAiCheckbox.addEventListener("change", async () => {
      const checked = enableAiCheckbox.checked;
      await chrome.storage.local.set({ gofleet_use_ai_comments: checked });
      updateAiUi(checked, !!(envGeminiKey || geminiApiInput?.value || "").trim(), Boolean(envGeminiKey));
    });
  }

  if (saveGeminiBtn && geminiApiInput) {
    saveGeminiBtn.addEventListener("click", async () => {
      const val = geminiApiInput.value.trim();
      await chrome.storage.local.set({ gofleet_gemini_api_key: val });
      updateAiUi(!!enableAiCheckbox?.checked, !!(envGeminiKey || val), Boolean(envGeminiKey));
      saveGeminiBtn.textContent = "✓";
      setTimeout(() => { saveGeminiBtn.textContent = "OK"; }, 1200);
    });
  }

  document.getElementById("printRetour").addEventListener("click", async () => {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab) {
      try {
        await sendTabMessageWithFallback(tab.id, { action: "printRetourIframes" }, tab.url);
      } catch (err) {
        console.warn("Could not print retour:", err);
      }
    }
  });

  const searchBtn = document.getElementById("searchTrackingBtn");
  const input = document.getElementById("trackingInput");
  const startBtn = document.getElementById("startSearchBtn");

  let isVisible = false;

  searchBtn.addEventListener("click", () => {
    isVisible = !isVisible;

    if (isVisible) {
      input.style.display = "block";
      startBtn.style.display = "block";

      // Auto focus input after showing it
      setTimeout(() => input.focus(), 50);
    } else {
      input.style.display = "none";
      startBtn.style.display = "none";
    }
  });

  startBtn.addEventListener("click", async () => {
    const trackingToFind = input.value.trim();
    if (!trackingToFind) {
      alert("Veuillez entrer un code tracking.");
      input.focus(); // Keep focus if empty
      return;
    }

    startBtn.innerHTML = `
      <span class="button-spinner-wrapper">
        <span class="spinner"></span>
        <span>Chargement...</span>
      </span>
    `;
    startBtn.disabled = true;

    console.log("Envoi du tracking au content script:", trackingToFind);

    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tab = tabs[0];
      if (!tab) return;
      try {
        const response = await sendTabMessageWithFallback(
          tab.id,
          { action: "searchTracking", trackingToFind },
          tab.url
        );
        console.log("Réponse du content script:", response);

        if (response && response.found) {
          alert(`✅ Tracking trouvé: ${response.trackingCode}`);
        } else {
          alert("❌ Tracking introuvable dans cette page.");
        }
      } catch (err) {
        console.warn("searchTracking error:", err);
        alert(err.message || "Erreur de communication avec la page.");
      } finally {
        // Reset UI
        startBtn.innerHTML = "Valider";
        startBtn.disabled = false;
        input.value = "";

        input.style.display = "none";
        startBtn.style.display = "none";
        isVisible = false;
      }
    });
  });

  // Populate livreur history dates dropdown
  const livreurSelect = document.getElementById("livreurDateSelect");
  const historyBadge = document.getElementById("historyBadge");

  function refreshHistoryDropdown() {
    chrome.storage.local.get({ caissier_history: {} }, (res) => {
      const history = res.caissier_history || {};
      if (!livreurSelect) return;

      const prevVal = livreurSelect.value;
      livreurSelect.innerHTML = `<option value="CURRENT">⚡ Date actuelle / Page ouverte</option>`;

      const dates = Object.keys(history).sort().reverse();
      if (dates.length > 0) {
        if (historyBadge && prevVal === "CURRENT") historyBadge.textContent = `${dates.length} date(s)`;
        dates.forEach((d) => {
          const opt = document.createElement("option");
          opt.value = d;
          const count = history[d]?.deliveryBoys?.length || 0;
          opt.textContent = `📅 ${d} (${count} livreurs)`;
          livreurSelect.appendChild(opt);
        });
      }
      if (prevVal && Array.from(livreurSelect.options || []).some((o) => o.value === prevVal)) {
        livreurSelect.value = prevVal;
      }
    });
  }
  refreshHistoryDropdown();

  if (livreurSelect) {
    livreurSelect.addEventListener("change", () => {
      if (livreurSelect.value === "CURRENT") {
        if (historyBadge) {
          historyBadge.textContent = "⚡ En direct";
          historyBadge.style.background = "#e0e7ff";
          historyBadge.style.color = "#4338ca";
        }
      } else {
        if (historyBadge) {
          historyBadge.textContent = "📂 Archive";
          historyBadge.style.background = "#fef3c7";
          historyBadge.style.color = "#92400e";
        }
      }
      if (typeof updateNonDeliveredBadge === "function") {
        updateNonDeliveredBadge();
      }
    });
  }

  const exportLivreurBtn = document.getElementById("exportLivreur");
  if (exportLivreurBtn) {
    exportLivreurBtn.addEventListener("click", async () => {
      const originalHtml = exportLivreurBtn.innerHTML;
      try {
        exportLivreurBtn.disabled = true;
        exportLivreurBtn.innerHTML = `
          <div class="button-content" style="flex-direction: row; align-items: center; justify-content: center; width: 100%; gap: 10px;">
            <span class="spinner"></span>
            <span style="font-weight: 600;">Extraction Caissier & Traitement...</span>
          </div>
        `;

        const selectedDate = livreurSelect?.value || "CURRENT";

        // If user selected a specific historical date from dropdown
        if (selectedDate !== "CURRENT") {
          sendSwDbMessage({ action: "dbSyncDate", dateIso: selectedDate });
          const { caissier_history = {} } = await chrome.storage.local.get(
            "caissier_history"
          );
          const historyItem = caissier_history[selectedDate];
          if (
            historyItem &&
            historyItem.deliveryBoys &&
            historyItem.deliveryBoys.length > 0
          ) {
            await generateDeliveryExcel(historyItem.deliveryBoys, selectedDate);
            alert(
              `Export Excel réussi depuis l'historique pour le ${selectedDate} (${historyItem.deliveryBoys.length} livreurs) !`
            );
            return;
          } else {
            alert(
              `Aucune donnée trouvée dans l'historique pour le ${selectedDate}.`
            );
            return;
          }
        }

        // Default: Collect from active tab
        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });

        if (!tab) {
          alert("Aucun onglet actif trouvé.");
          return;
        }

        const result = await sendTabMessageWithFallback(
          tab.id,
          { action: "collectDeliveryBoyData" },
          tab.url
        );

        if (result?.status === "ok") {
          const msg = result.fromHistory
            ? `Données livreur récupérées depuis l'historique (${result.date}) !`
            : "Données livreur & statuts TraitementLivreur récupérés avec succès !";
          alert(msg);
          console.log(result.deliveryBoys);
          await generateDeliveryExcel(result.deliveryBoys, result.date);
        } else {
          alert(result?.message || "Échec de la récupération des données.");
        }
      } catch (err) {
        console.error("exportLivreur failed:", err);
        alert(err.message || "Échec de l'exportation des livreurs.");
      } finally {
        exportLivreurBtn.disabled = false;
        exportLivreurBtn.innerHTML = originalHtml;
      }
    });
  }

  document
    .getElementById("exportEchecCasa")
    .addEventListener("click", async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });

      // Store original URL at start
      const originalUrl = tab.url;
      let currentUrl = originalUrl;

      // Configuration - Adjust these values as needed
      const config = {
        navigationTimeout: 5000, // Increased from 2000 to 5000ms
        retryDelay: 3000, // Increased from 1000 to 3000ms
        maxRetries: 5, // Increased from 3 to 5 attempts
        dataCollectionDelay: 5000, // Added delay after page loads
        betweenExpeditionDelay: 5000, // Delay between processing expeditions
      };

      // Enhanced navigation with timeout and retry
      async function navigateWithRetry(url, maxAttempts = config.maxRetries) {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            await chrome.tabs.update(tab.id, { url });

            // Wait for page to load with timeout
            await new Promise((resolve, reject) => {
              const timeout = setTimeout(
                () => reject(new Error(`Navigation timeout for ${url}`)),
                config.navigationTimeout
              );

              const checkComplete = async () => {
                const newUrl = (await chrome.tabs.get(tab.id)).url;
                if (newUrl === url) {
                  clearTimeout(timeout);
                  currentUrl = newUrl;
                  resolve();
                }
              };

              // Check every 500ms
              const interval = setInterval(checkComplete, 500);
            });

            // Additional delay after successful navigation
            await new Promise((r) => setTimeout(r, config.dataCollectionDelay));
            return true;
          } catch (error) {
            console.warn(`Navigation attempt ${attempt} failed:`, error);
            if (attempt === maxAttempts) throw error;
            await new Promise((r) =>
              setTimeout(r, attempt * config.retryDelay)
            );
          }
        }
      }

      // Enhanced data collection with status checks
      async function processPalette(palette, expedition) {
        const paletteUrl = new URL(palette.link, expedition.link).href;

        // Navigate to palette page with enhanced retry
        await navigateWithRetry(paletteUrl);

        // Collect data with multiple retries and validation
        let colisData;
        for (let attempt = 1; attempt <= config.maxRetries; attempt++) {
          try {
            colisData = await chrome.tabs.sendMessage(tab.id, {
              action: "collectFullExpeditionData",
            });

            // Validate the collected data
            if (colisData?.colisList?.length) {
              console.log(
                `Successfully collected ${colisData.colisList.length} items from palette ${palette.number}`
              );
              break;
            } else {
              throw new Error("Empty or invalid colis data");
            }
          } catch (error) {
            console.warn(
              `Attempt ${attempt} failed for palette ${palette.number}:`,
              error
            );
            if (attempt === config.maxRetries) throw error;
            await new Promise((r) =>
              setTimeout(r, attempt * config.retryDelay)
            );
          }
        }

        // Return to expedition edit page
        await navigateWithRetry(expedition.link);

        return colisData.colisList;
      }

      // Main processing function with enhanced error handling
      async function processExpeditions() {
        try {
          // --- INITIAL DATA COLLECTION ---
          console.log("Starting initial data collection...");
          const initialData = await chrome.tabs.sendMessage(tab.id, {
            action: "collectFullExpeditionData",
          });

          if (!initialData?.expeditions) {
            throw new Error("No expedition data found on the initial page");
          }

          // --- FILTER EXPEDITIONS ---
          const allowedStatuses = [
            "en cours de creation",
            "en cours d'expedition mm",
          ];

          const validExpeditions = initialData.expeditions.filter((exp) => {
            const cleanedStatus = exp.status
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/[’‘`´]/g, "'")
              .toLowerCase()
              .trim();

            return allowedStatuses.includes(cleanedStatus);
          });

          if (validExpeditions.length === 0) {
            const total = initialData.expeditions.length;
            throw new Error(
              total > 0
                ? `${total} expeditions found, none with required status`
                : "No expeditions found in the list"
            );
          }

          console.log(
            `Found ${validExpeditions.length} valid expeditions to process`
          );

          // --- PROCESS EACH EXPEDITION ---
          const processedExpeditions = [];
          let processedCount = 0;

          for (const expedition of validExpeditions) {
            try {
              console.log(
                `Processing expedition ${processedCount + 1}/${
                  validExpeditions.length
                }: ${expedition.number}`
              );

              // Navigate to expedition edit page
              await navigateWithRetry(expedition.link);

              // Collect expedition details
              let detailData;
              try {
                detailData = await chrome.tabs.sendMessage(tab.id, {
                  action: "collectFullExpeditionData",
                });
              } catch (error) {
                console.error("Failed to collect expedition data:", error);
                continue;
              }

              // Process each palette
              const processedPalettes = [];
              for (const palette of detailData.palettes) {
                try {
                  console.log(`Processing palette ${palette.number}`);
                  const colisList = await processPalette(palette, expedition);

                  processedPalettes.push({
                    ...palette,
                    colis: colisList,
                    colisCount: colisList.length,
                    collectedAt: new Date().toISOString(),
                  });

                  console.log(
                    `Completed palette ${palette.number} with ${colisList.length} colis`
                  );
                } catch (error) {
                  console.error(
                    `Failed to process palette ${palette.number}:`,
                    error
                  );
                  processedPalettes.push({
                    ...palette,
                    error: error.message,
                    colis: [],
                    colisCount: 0,
                  });
                }
              }

              processedExpeditions.push({
                ...expedition,
                tourneeNumber: detailData.tourneeNumber,
                plombNumber: detailData.plombNumber,
                palettes: processedPalettes,
                processedAt: new Date().toISOString(),
              });

              processedCount++;

              // Return to list page between expeditions
              await navigateWithRetry(originalUrl);

              // Add delay between expeditions
              if (processedCount < validExpeditions.length) {
                await new Promise((r) =>
                  setTimeout(r, config.betweenExpeditionDelay)
                );
              }
            } catch (error) {
              console.error(
                `Failed to process expedition ${expedition.number}:`,
                error
              );
              processedExpeditions.push({
                ...expedition,
                error: error.message,
                palettes: [],
              });
            }
          }

          // --- FINALIZE PROCESSING ---
          console.log("Processing complete, saving results...");
          await chrome.storage.local.set({
            expeditions: processedExpeditions,
            lastExport: new Date().toISOString(),
          });

          await generateExcel();
          console.log("Exportation terminé pour Zone CASA");
        } catch (error) {
          console.error("Export failed:", error);
          await navigateWithRetry(originalUrl);
          alert(`Export failed: ${error.message}`);
          throw error;
        }
      }

      // Execute the main process
      await processExpeditions();
    });

  document
    .getElementById("exportEchecHorsCasa")
    .addEventListener("click", async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      const { city } = await chrome.tabs.sendMessage(tab.id, {
        action: "detectCity",
      });

      if (!["tanger", "meknes", "fes", "rabat"].includes(city)) {
        alert("City not recognized or not supported.");
        return;
      }

      const originalUrl = tab.url;
      let currentUrl = originalUrl;

      const config = {
        navigationTimeout: 5000,
        retryDelay: 3000,
        maxRetries: 5,
        dataCollectionDelay: 5000,
        betweenExpeditionDelay: 5000,
      };

      async function navigateWithRetry(url, maxAttempts = config.maxRetries) {
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          try {
            await chrome.tabs.update(tab.id, { url });
            await new Promise((resolve, reject) => {
              const timeout = setTimeout(
                () => reject(new Error(`Navigation timeout for ${url}`)),
                config.navigationTimeout
              );
              const checkComplete = async () => {
                const newUrl = (await chrome.tabs.get(tab.id)).url;
                if (newUrl === url) {
                  clearTimeout(timeout);
                  resolve();
                }
              };
              const interval = setInterval(checkComplete, 500);
            });
            await new Promise((r) => setTimeout(r, config.dataCollectionDelay));
            return true;
          } catch (error) {
            console.warn(`Navigation attempt ${attempt} failed:`, error);
            if (attempt === maxAttempts) throw error;
            await new Promise((r) =>
              setTimeout(r, attempt * config.retryDelay)
            );
          }
        }
      }

      async function processPalette(palette, expedition) {
        const paletteUrl = new URL(palette.link, expedition.link).href;
        await navigateWithRetry(paletteUrl);

        let colisData;
        for (let attempt = 1; attempt <= config.maxRetries; attempt++) {
          try {
            colisData = await chrome.tabs.sendMessage(tab.id, {
              action: "collectFullExpeditionData",
            });
            if (colisData?.colisList?.length) break;
            throw new Error("Empty or invalid colis data");
          } catch (error) {
            console.warn(
              `Attempt ${attempt} failed for palette ${palette.number}:`,
              error
            );
            if (attempt === config.maxRetries) throw error;
            await new Promise((r) =>
              setTimeout(r, attempt * config.retryDelay)
            );
          }
        }

        await navigateWithRetry(expedition.link);
        return colisData.colisList;
      }

      async function runExportLogic(tab, city) {
        const initialData = await chrome.tabs.sendMessage(tab.id, {
          action: "collectFullExpeditionData",
        });

        if (!initialData?.expeditions)
          throw new Error("No expedition data found on the initial page");

        const allowedStatuses = [
          "en cours de creation",
          "en cours d'expedition mm",
        ];
        const validExpeditions = initialData.expeditions.filter((exp) => {
          const cleanedStatus = exp.status
            .normalize("NFD")
            .replace(/[̀-ͯ]/g, "")
            .replace(/[’‘`´]/g, "'")
            .toLowerCase()
            .trim();
          return allowedStatuses.includes(cleanedStatus);
        });

        const processedExpeditions = [];
        for (const expedition of validExpeditions) {
          try {
            await navigateWithRetry(expedition.link);
            const detailData = await chrome.tabs.sendMessage(tab.id, {
              action: "collectFullExpeditionData",
            });
            const processedPalettes = [];

            for (const palette of detailData.palettes || []) {
              try {
                const colisList = await processPalette(palette, expedition);
                processedPalettes.push({
                  ...palette,
                  colis: colisList,
                  colisCount: colisList.length,
                });
              } catch (error) {
                processedPalettes.push({
                  ...palette,
                  error: error.message,
                  colis: [],
                  colisCount: 0,
                });
              }
            }

            processedExpeditions.push({
              ...expedition,
              tourneeNumber: detailData.tourneeNumber,
              plombNumber: detailData.plombNumber,
              palettes: processedPalettes,
            });

            await navigateWithRetry(originalUrl);
            await new Promise((r) =>
              setTimeout(r, config.betweenExpeditionDelay)
            );
          } catch (error) {
            console.error(
              `Failed to process expedition ${expedition.number}:`,
              error
            );
            processedExpeditions.push({
              ...expedition,
              error: error.message,
              palettes: [],
            });
          }
        }

        return processedExpeditions;
      }

      const collectedData = await runExportLogic(tab, city);
      const storageKey = `expeditions_${city}`;
      await chrome.storage.local.set({ [storageKey]: collectedData });

      const keys = await chrome.storage.local.get([
        "expeditions_tanger",
        "expeditions_meknes",
        "expeditions_fes",
        "expeditions_rabat",
      ]);

      const completed = Object.values(keys).filter(Boolean).length;

      if (completed === 4) {
        await generateExcelHorsCasa();
        alert("Exportation terminé pour toutes les Zones hors CASA !");
      } else {
        alert(`Ville ${city.toUpperCase()} terminée. Passez à la suivante.`);
      }
    });

  function formatDateForFilename(date = new Date()) {
    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const year = date.getFullYear();

    return `${day}-${month}-${year}`;
  }

  document
    .getElementById("exportRefused")
    .addEventListener("click", async () => {
      try {
        // Get all refused colis from storage
        const { refusedColis = [] } = await chrome.storage.local.get({
          refusedColis: [],
        });

        // Prepare data for export
        const cleanData = refusedColis.map((item) => ({
          Date: item.date,
          Colis: item.colis,
          "Raison Annulation": item.raisonAnnulation,
          Livreur: item.livreur,
          Description: "",
        }));

        // Create workbook and worksheet
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.json_to_sheet(cleanData);

        // Set column widths
        ws["!cols"] = [
          { wch: 15 }, // Date
          { wch: 25 }, // Colis
          { wch: 35 }, // Raison Annulation
          { wch: 30 }, // Livreur
          { wch: 20 }, // Description
        ];

        // Add headers with styling
        const headerStyle = {
          font: { bold: true, color: { rgb: "FFFFFF" } },
          fill: { fgColor: { rgb: "4A6CF7" } },
          alignment: { horizontal: "center" },
        };

        const headerRow = [
          "Date",
          "Colis",
          "Raison Annulation",
          "Livreur",
          "Description",
        ];
        XLSX.utils.sheet_add_aoa(ws, [headerRow], { origin: "A1" });

        for (let col = 0; col < headerRow.length; col++) {
          const cellRef = XLSX.utils.encode_cell({ r: 0, c: col });
          if (!ws[cellRef]) ws[cellRef] = {};
          if (!ws[cellRef].s) ws[cellRef].s = {};
          Object.assign(ws[cellRef].s, headerStyle);
        }

        // Add sheet to workbook
        XLSX.utils.book_append_sheet(wb, ws, "Colis Refusés");

        // ✅ Create a Blob from workbook and download it manually
        const wbArrayBuffer = XLSX.write(wb, {
          bookType: "xlsx",
          type: "array",
        });
        const blob = new Blob([wbArrayBuffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        });

        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Colis_refusés_${formatDateForFilename()}.xlsx`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        // Clear data
        await chrome.storage.local.remove("refusedColis");

        console.log(
          `✅ Exportation réussie: ${refusedColis.length} colis refusés exportés`
        );
      } catch (error) {
        console.error("Export échoué:", error);
        alert(`Erreur: ${error.message}`);
      }
    });

  // --- Module Export Colis Non Livrés (Par Livreur & Analytique) ---
  function sanitizeExcelSheetName(name, existingSet = new Set()) {
    if (!name || typeof name !== "string") name = "Livreur";
    let clean = name.replace(/[\\/?*[\]:]/g, "_").trim();
    if (clean.length > 28) {
      clean = clean.substring(0, 28).trim();
    }
    if (!clean) clean = "Livreur";

    let candidate = clean;
    let idx = 1;
    while (existingSet.has(candidate.toLowerCase())) {
      candidate = `${clean.substring(0, 25)}_${idx}`;
      idx++;
    }
    existingSet.add(candidate.toLowerCase());
    return candidate;
  }

  async function buildSleekNonDeliveredWorkbook(map, deliveryBoys = [], targetDateStr = null) {
    const riderNames = Object.keys(map || {});
    if (riderNames.length === 0) {
      alert("Aucun colis non livré (ajourné ou annulé) n'a été trouvé.");
      return { success: false };
    }

    // Resolve export date / multi-day period from explicit targetDateStr or dates inside map
    const collectedIsoDates = new Set();
    riderNames.forEach((n) => {
      const r = map[n] || {};
      if (Array.isArray(r.dates)) {
        r.dates.forEach((d) => {
          const iso = parseIsoDateOrNull(d);
          if (iso) collectedIsoDates.add(iso);
        });
      }
      const rIso = parseIsoDateOrNull(r.dateIso || r.date);
      if (rIso) collectedIsoDates.add(rIso);
      (Array.isArray(r.parcels) ? r.parcels : []).forEach((p) => {
        const pIso = parseIsoDateOrNull(p?.dateIso || p?.date);
        if (pIso) collectedIsoDates.add(pIso);
      });
    });
    const sortedCollectedDates = Array.from(collectedIsoDates).sort();
    const explicitIso = targetDateStr && targetDateStr !== "MULTI" ? parseIsoDateOrNull(targetDateStr) : null;
    const isMultiPeriod = Boolean(targetDateStr === "MULTI" || (!explicitIso && sortedCollectedDates.length > 1));

    let exportDateIso = explicitIso;
    if (!exportDateIso) {
      const dateCounts = {};
      riderNames.forEach((n) => {
        const r = map[n] || {};
        const rIso = parseIsoDateOrNull(r.dateIso || r.date);
        if (rIso) dateCounts[rIso] = (dateCounts[rIso] || 0) + 1;
      });
      const sortedDates = Object.entries(dateCounts).sort((a, b) => b[1] - a[1]);
      exportDateIso = sortedDates.length > 0 ? sortedDates[0][0] : (sortedCollectedDates[0] || toIsoDateStr());
    }

    const normalizeKey = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    const deliveryByRider = new Map();
    const deliveryByTournee = new Map();
    const deliveryAggByRider = new Map();
    (deliveryBoys || []).forEach((b) => {
      if (!b) return;
      const nKey = b.name ? normalizeKey(b.name) : "";
      if (nKey) {
        deliveryByRider.set(nKey, b);
        if (!deliveryAggByRider.has(nKey)) {
          deliveryAggByRider.set(nKey, { name: b.name, totalColis: 0, livree: 0, retourNonRecupere: 0 });
        }
        const agg = deliveryAggByRider.get(nKey);
        agg.totalColis += Number(b.totalColis) || 0;
        agg.livree += Number(b.livree) || 0;
        agg.retourNonRecupere += Number(b.retourNonRecupere) || 0;
      }
      if (b.tourneeId && b.tourneeId !== "N/A") deliveryByTournee.set(String(b.tourneeId).trim(), b);
    });

    const isReturnParcel = (p) => {
      const st = String(p?.statut || "").toLowerCase();
      const code = String(p?.colis || "").trim().toUpperCase();
      return (
        code.startsWith("RET") ||
        st.includes("retour") ||
        st.includes("récupér") ||
        st.includes("recupere") ||
        st.includes("reçu hub") ||
        st.includes("recu hub") ||
        st.includes("reçu au hub") ||
        st.includes("recu au hub") ||
        st.includes("affecté") ||
        st.includes("affecte") ||
        st.includes("assigné") ||
        st.includes("assigne") ||
        st.includes("ramassage")
      );
    };

    // 1. Gather all parcels & compute separated Ajourné vs Annulé analytics
    let totalParcelsCount = 0;
    let totalAjournes = 0;
    let totalAnnules = 0;
    const repartitionCounts = {};
    const riderStats = [];

    riderNames.forEach((name) => {
      const r = map[name] || {};
      const rTid = r.tourneeId && r.tourneeId !== "N/A" ? String(r.tourneeId).trim() : "";
      const rIso = parseIsoDateOrNull(r.dateIso || r.date) || exportDateIso;

      const entryIsMulti = Boolean(isMultiPeriod || r.isMultiDate || (Array.isArray(r.dates) && r.dates.length > 1));
      let dbMatch = null;
      let validParcels = [];
      if (entryIsMulti) {
        dbMatch = deliveryAggByRider.get(normalizeKey(name)) || null;
        validParcels = (Array.isArray(r.parcels) ? r.parcels : []).filter((p) => p && !isReturnParcel(p));
      } else {
        dbMatch = rTid ? deliveryByTournee.get(rTid) : null;
        if (!dbMatch) {
          const cand = deliveryByRider.get(normalizeKey(name));
          if (cand) {
            const cTid = cand.tourneeId && cand.tourneeId !== "N/A" ? String(cand.tourneeId).trim() : "";
            if (!rTid || !cTid || rTid === cTid) dbMatch = cand;
          }
        }
        validParcels =
          r.fromCache && dbMatch && Number(dbMatch.nonLivree) === 0
            ? []
            : filterParcelsForDayAndTournee(r.parcels || [], rIso, rTid).filter((p) => p && !isReturnParcel(p));
      }
      totalParcelsCount += validParcels.length;

      const ajournesList = [];
      const annulesList = [];
      const rAjourneMotifs = {};
      const rAnnuleMotifs = {};

      validParcels.forEach((p) => {
        const cat = classifyParcelAjournAnnule(p);
        const rawMotif = (p.raisonAnnulation || "").trim();
        if (cat === "annule") {
          const motif = rawMotif || "Annulé / Refusé (Motif non renseigné)";
          annulesList.push({ ...p, _resolvedMotif: motif });
          const repKey = `annule::${motif}`;
          if (!repartitionCounts[repKey]) repartitionCounts[repKey] = { label: motif, cat: "annule", count: 0 };
          repartitionCounts[repKey].count++;
          rAnnuleMotifs[motif] = (rAnnuleMotifs[motif] || 0) + 1;
          totalAnnules++;
        } else {
          const ajLabel = rawMotif || (p.statut || "Colis Ajourné").trim();
          ajournesList.push({ ...p, _resolvedMotif: rawMotif || "-" });
          const repKey = `ajourne::${ajLabel}`;
          if (!repartitionCounts[repKey]) repartitionCounts[repKey] = { label: ajLabel, cat: "ajourne", count: 0 };
          repartitionCounts[repKey].count++;
          rAjourneMotifs[ajLabel] = (rAjourneMotifs[ajLabel] || 0) + 1;
          totalAjournes++;
        }
      });

      const getTopMotif = (countsObj) => {
        let best = "-";
        let max = 0;
        for (const [m, c] of Object.entries(countsObj)) {
          if (c > max) {
            max = c;
            best = m;
          }
        }
        return best;
      };

      const topAjourneMotif = getTopMotif(rAjourneMotifs);
      const topAnnuleMotif = getTopMotif(rAnnuleMotifs);

      const totalColis =
        dbMatch && Number(dbMatch.totalColis) > 0
          ? Number(dbMatch.totalColis)
          : typeof r.totalCount === "number" && r.totalCount > 0
            ? r.totalCount
            : null;
      const ratePct =
        totalColis && totalColis >= validParcels.length
          ? ((totalColis - validParcels.length) / totalColis) * 100
          : null;

      const ajInfo = buildRiderSlaDefenseComment({
        totalC: totalColis || 0,
        livC: totalColis ? Math.max(0, totalColis - validParcels.length) : 0,
        ajourneC: ajournesList.length,
        annuleC: annulesList.length,
        retNonRec: dbMatch ? Number(dbMatch.retourNonRecupere) || 0 : 0,
        parcels: validParcels,
        focusCat: "ajourne",
      });
      const anInfo = buildRiderSlaDefenseComment({
        totalC: totalColis || 0,
        livC: totalColis ? Math.max(0, totalColis - validParcels.length) : 0,
        ajourneC: ajournesList.length,
        annuleC: annulesList.length,
        retNonRec: dbMatch ? Number(dbMatch.retourNonRecupere) || 0 : 0,
        parcels: validParcels,
        focusCat: "annule",
      });
      const allInfo = buildRiderSlaDefenseComment({
        totalC: totalColis || 0,
        livC: totalColis ? Math.max(0, totalColis - validParcels.length) : 0,
        ajourneC: ajournesList.length,
        annuleC: annulesList.length,
        retNonRec: dbMatch ? Number(dbMatch.retourNonRecupere) || 0 : 0,
        parcels: validParcels,
        focusCat: "all",
      });

      const riderDisplayStr = entryIsMulti
        ? (r.date || "")
        : (r.date ? getDayAndFormattedDateFr(r.date).dayFull : "");

      riderStats.push({
        livreur: name,
        tourneeId: r.tourneeId || "N/A",
        date: riderDisplayStr,
        count: validParcels.length,
        ajournes: ajournesList.length,
        annules: annulesList.length,
        ajournesList,
        annulesList,
        totalColis,
        ratePct,
        topAjourneMotif,
        topAnnuleMotif,
        ajourneAnalyse: ajInfo.analyse,
        ajourneComment: ajInfo.comment,
        annuleAnalyse: anInfo.analyse,
        annuleComment: anInfo.comment,
        summaryDesc: `${allInfo.analyse} | ${allInfo.comment}`,
        parcels: validParcels,
      });
    });

    if (totalParcelsCount === 0) {
      alert("Tous les colis trouvés sont marqués comme livrés. Aucun colis ajourné/annulé à exporter.");
      return { success: false };
    }

    const aiCommentsMap = await fetchAiRiderSlaComments(
      riderStats.map((rs) => ({
        livreur: rs.livreur,
        total: rs.totalColis || 0,
        livres: rs.totalColis ? Math.max(0, rs.totalColis - rs.count) : 0,
        ajournes: rs.ajournes,
        annules: rs.annules,
        motifs: (rs.parcels || []).map((x) => ({ statut: x.statut, motif: x.raisonAnnulation || "" })),
      }))
    );
    riderStats.forEach((rs) => {
      const aiText = aiCommentsMap[rs.livreur] || aiCommentsMap[normalizeKey(rs.livreur)];
      if (aiText && String(aiText).trim()) {
        const cleanAi = String(aiText).trim();
        rs.ajourneComment = cleanAi;
        rs.annuleComment = cleanAi;
        rs.summaryDesc = cleanAi;
      }
    });

    const sortedRepartition = Object.values(repartitionCounts).sort((a, b) => b.count - a.count);
    const ajournePct = totalParcelsCount > 0 ? ((totalAjournes / totalParcelsCount) * 100).toFixed(1) : "0.0";
    const annulePct = totalParcelsCount > 0 ? ((totalAnnules / totalParcelsCount) * 100).toFixed(1) : "0.0";
    const singleDayInfo = getDayAndFormattedDateFr(exportDateIso);
    const dayName = isMultiPeriod && sortedCollectedDates.length > 1 ? "MULTI_JOURS" : singleDayInfo.dayName;
    const dayFull =
      isMultiPeriod && sortedCollectedDates.length > 1
        ? `Du ${getDayAndFormattedDateFr(sortedCollectedDates[0]).dateFormatted} au ${getDayAndFormattedDateFr(sortedCollectedDates[sortedCollectedDates.length - 1]).dateFormatted} (${sortedCollectedDates.length} jours)`
        : singleDayInfo.dayFull;
    const dateFile =
      isMultiPeriod && sortedCollectedDates.length > 1
        ? `${sortedCollectedDates[0]}_AU_${sortedCollectedDates[sortedCollectedDates.length - 1]}`
        : singleDayInfo.dateFile;

    // A) XlsxPopulate Rich Modern Export
    if (typeof XlsxPopulate !== "undefined") {
      const wb = await XlsxPopulate.fromBlankAsync();

      // === SHEET 1: DASHBOARD ANALYTICS ===
      const wsDash = wb.sheet(0);
      wsDash.name("TABLEAU_DE_BORD");
      wsDash.gridLinesVisible(true);

      const dashWidths = { A: 6, B: 30, C: 15, D: 18, E: 20, F: 26, G: 48, H: 74 };
      for (const [c, w] of Object.entries(dashWidths)) {
        wsDash.column(c).width(w);
      }

      // Row 1: Header Banner
      wsDash.row(1).height(38);
      wsDash.range("A1:H1").merged(true).value("GOFLEET • TABLEAU DE BORD ANALYTIQUE DES COLIS NON LIVRÉS (AJOURNÉS & ANNULÉS)")
        .style({
          fill: "0F172A",
          fontColor: "FFFFFF",
          bold: true,
          fontSize: 13,
          fontFamily: "Segoe UI",
          horizontalAlignment: "center",
          verticalAlignment: "center",
        });

      // Row 2: Subtitle
      wsDash.row(2).height(20);
      wsDash.range("A2:H2").merged(true).value(
        `📅 Jour d'analyse : ${dayFull} | 🛵 ${riderNames.length} tournée(s) analysée(s) | 📦 ${totalParcelsCount} colis non livrés (${totalAjournes} Ajourné(s) • ${totalAnnules} Annulé(s))`
      ).style({
        fill: "1E293B",
        fontColor: "94A3B8",
        italic: true,
        fontSize: 9.5,
        fontFamily: "Segoe UI",
        horizontalAlignment: "center",
        verticalAlignment: "center",
      });

      // Row 3: Spacer
      wsDash.row(3).height(8);

      // Rows 4-6: KPI Cards (NO CRBT)
      wsDash.row(4).height(20);
      wsDash.row(5).height(20);
      wsDash.row(6).height(20);

      function createCard(c1, c2, title, tFill, tColor, valText, vColor, bColor, fontSz = 14) {
        wsDash.range(`${c1}4:${c2}4`).merged(true).value(title).style({
          fill: tFill,
          fontColor: tColor,
          bold: true,
          fontSize: 8.5,
          fontFamily: "Segoe UI",
          horizontalAlignment: "center",
          verticalAlignment: "center",
          topBorder: "thin",
          leftBorder: "thin",
          rightBorder: "thin",
          bottomBorder: "none",
          borderColor: bColor,
        });
        wsDash.range(`${c1}5:${c2}6`).merged(true).value(valText).style({
          fill: "FFFFFF",
          fontColor: vColor,
          bold: true,
          fontSize: fontSz,
          fontFamily: "Segoe UI",
          horizontalAlignment: "center",
          verticalAlignment: "center",
          wrapText: true,
          bottomBorder: "thin",
          leftBorder: "thin",
          rightBorder: "thin",
          topBorder: "none",
          borderColor: bColor,
        });
      }

      createCard("A", "B", "📅 JOUR D'ANALYSE", "F1F5F9", "334155", dayFull, "0F172A", "CBD5E1", 11);
      createCard("C", "D", "⏸️ TOTAL COLIS AJOURNÉS", "FFFBEB", "92400E", `${totalAjournes} (${ajournePct}%)`, "B45309", "FDE68A", 14);
      createCard("E", "E", "❌ TOTAL COLIS ANNULÉS", "FFF1F2", "9F1239", `${totalAnnules} (${annulePct}%)`, "E11D48", "FECDD3", 14);
      createCard("F", "H", "🛵 TOURNÉES & NON LIVRÉS", "F0FDFA", "115E59", `${totalParcelsCount} Colis (${riderNames.length} Livreurs)`, "0D9488", "99F6E4", 13);

      // Row 7: Spacer
      wsDash.row(7).height(12);

      const sectionHeaderStyle = {
        fontColor: "FFFFFF",
        bold: true,
        fontSize: 10,
        fontFamily: "Segoe UI",
        horizontalAlignment: "left",
        verticalAlignment: "center",
        indent: 1,
      };
      const tableColHeaderStyle = {
        fill: "1E293B",
        fontColor: "FFFFFF",
        bold: true,
        fontSize: 9,
        fontFamily: "Segoe UI",
        horizontalAlignment: "center",
        verticalAlignment: "center",
        wrapText: true,
        border: "thin",
        borderColor: "0F172A",
      };

      let curRow = 8;
      // Section 1: Single Unified Répartition Table (Statuts Ajournés & Motifs Annulés)
      wsDash.row(curRow).height(24);
      wsDash.range(`A${curRow}:H${curRow}`).merged(true).value("📊 RÉPARTITION GLOBALE DES STATUTS & MOTIFS (AJOURNÉS & ANNULÉS)")
        .style({ ...sectionHeaderStyle, fill: "1E293B" });

      curRow++;
      wsDash.row(curRow).height(24);
      wsDash.cell(`A${curRow}`).value("N°").style(tableColHeaderStyle);
      wsDash.range(`B${curRow}:C${curRow}`).merged(true).value("Statut / Motif").style(tableColHeaderStyle);
      wsDash.cell(`D${curRow}`).value("Nb Colis").style(tableColHeaderStyle);
      wsDash.cell(`E${curRow}`).value("% Total Non Livrés").style(tableColHeaderStyle);
      wsDash.cell(`F${curRow}`).value("Catégorie").style(tableColHeaderStyle);
      wsDash.range(`G${curRow}:H${curRow}`).merged(true).value("Action Recommandée (Dispatch / Caisse)").style(tableColHeaderStyle);

      const repStartR = curRow + 1;
      sortedRepartition.forEach((item, idx) => {
        curRow++;
        wsDash.row(curRow).height(23);
        const bg = idx % 2 === 0 ? "FFFFFF" : "F8FAFC";
        const pctAll = totalParcelsCount > 0 ? item.count / totalParcelsCount : 0;
        const isAnn = item.cat === "annule";

        let action = isAnn ? "📦 Retour stock Hub & contrôle caisse" : "🔄 Reprogrammer livraison / Relancer client";
        const lm = item.label.toLowerCase();
        if (lm.includes("injoignable") || lm.includes("répond")) action = "📞 Relance Téléphone / SMS client & reprogrammation";
        else if (lm.includes("absent") || lm.includes("pas chez")) action = "🔄 Reprogrammer livraison J+1";
        else if (lm.includes("refus") || lm.includes("prix") || lm.includes("cher")) action = "📦 Retour immédiat au Hub (Contrôle stock)";
        else if (lm.includes("report") || lm.includes("demande") || lm.includes("date")) action = "📅 Reprogrammer à la date convenue";
        else if (lm.includes("adresse") || lm.includes("incompl") || lm.includes("trouv")) action = "📍 Valider localisation GPS avec client";
        else if (lm.includes("annul")) action = "❌ Annulation définitive (Retour stock Hub)";

        wsDash.cell(`A${curRow}`).value(idx + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsDash.range(`B${curRow}:C${curRow}`).merged(true).value(item.label).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "left", verticalAlignment: "center", wrapText: true, border: "thin", borderColor: "E2E8F0" });
        wsDash.cell(`D${curRow}`).value(item.count).style({ fill: bg, fontColor: isAnn ? "E11D48" : "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
        wsDash.cell(`E${curRow}`).value(pctAll).style({ fill: bg, fontColor: "2563EB", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "0.0%" });
        wsDash.cell(`F${curRow}`).value(isAnn ? "❌ Annulé / Refusé" : "⏸️ Ajourné").style({ fill: isAnn ? "FFF1F2" : "FFFBEB", fontColor: isAnn ? "9F1239" : "92400E", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
        wsDash.range(`G${curRow}:H${curRow}`).merged(true).value(action).style({ fill: bg, fontColor: "334155", italic: true, horizontalAlignment: "left", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
      });

      curRow++;
      wsDash.row(curRow).height(24);
      wsDash.range(`A${curRow}:C${curRow}`).merged(true).value("TOTAL GÉNÉRAL RÉPARTITION").style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
      wsDash.cell(`D${curRow}`).formula(`SUM(D${repStartR}:D${curRow - 1})`).style({ fill: "0F172A", fontColor: "34D399", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
      wsDash.cell(`E${curRow}`).value(1).style({ fill: "0F172A", fontColor: "60A5FA", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "0.0%" });
      wsDash.range(`F${curRow}:H${curRow}`).merged(true).value(`${totalAjournes} Ajourné(s) • ${totalAnnules} Annulé(s)`).style({ fill: "0F172A", fontColor: "CBD5E1", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
      curRow += 2;

      // Helper to render the 2 separate Rider Summary Tables (Analyse + Commentaire)
      function renderRiderTable(title, headerFill, rowsList, countField, motifField, analyseField, commentField, countColTitle, isAnnuleTbl) {
        wsDash.row(curRow).height(24);
        wsDash.range(`A${curRow}:H${curRow}`).merged(true).value(title).style({ ...sectionHeaderStyle, fill: headerFill });

        curRow++;
        wsDash.row(curRow).height(26);
        const cols = ["A", "B", "C", "D", "E", "F", "G", "H"];
        const hdrs = ["N°", "Nom Livreur", "N° Tournée", "Taux Livraison", countColTitle, isAnnuleTbl ? "Motif Dominant" : "Statut Dominant", "Analyse des Écarts", "Commentaire (Défense SLA 80%)"];
        hdrs.forEach((h, idx) => wsDash.cell(`${cols[idx]}${curRow}`).value(h).style(tableColHeaderStyle));

        if (rowsList.length === 0) {
          curRow++;
          wsDash.row(curRow).height(22);
          wsDash.range(`A${curRow}:H${curRow}`).merged(true).value(`✅ Aucun livreur n'a de colis ${isAnnuleTbl ? "annulé" : "ajourné"}.`)
            .style({ fill: "F0FDF4", fontColor: "059669", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "A7F3D0" });
          curRow += 2;
          return;
        }

        const startR = curRow + 1;
        rowsList.forEach((r, idx) => {
          curRow++;
          const aStr = String(r[analyseField] || "");
          const cStr = String(r[commentField] || "");
          const neededLines = Math.max(Math.ceil(aStr.length / 42), Math.ceil(cStr.length / 66));
          wsDash.row(curRow).height(Math.max(34, neededLines * 15 + 10));
          const bg = idx % 2 === 0 ? "FFFFFF" : "F8FAFC";
          const rateLabel = r.ratePct !== null ? `${r.ratePct.toFixed(1)}% (${Math.max(0, r.totalColis - r.count)}/${r.totalColis})` : "N/A";
          const rateColor = r.ratePct === null ? "64748B" : r.ratePct >= 90 ? "059669" : r.ratePct >= 80 ? "D97706" : "E11D48";
          const descColor = r.ratePct !== null && r.ratePct >= 90 ? "065F46" : r.ratePct !== null && r.ratePct >= 80 ? "92400E" : "9F1239";

          wsDash.cell(`A${curRow}`).value(idx + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
          wsDash.cell(`B${curRow}`).value(r.livreur).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "left", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
          wsDash.cell(`C${curRow}`).value(r.tourneeId).style({ fill: bg, fontColor: "334155", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
          wsDash.cell(`D${curRow}`).value(rateLabel).style({ fill: bg, fontColor: rateColor, bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
          wsDash.cell(`E${curRow}`).value(r[countField]).style({ fill: isAnnuleTbl ? "FFF1F2" : "FFFBEB", fontColor: isAnnuleTbl ? "E11D48" : "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
          wsDash.cell(`F${curRow}`).value(r[motifField]).style({ fill: bg, fontColor: "2563EB", italic: true, horizontalAlignment: "left", verticalAlignment: "center", wrapText: true, border: "thin", borderColor: "E2E8F0" });
          wsDash.cell(`G${curRow}`).value(aStr).style({ fill: bg, fontColor: "334155", fontSize: 9, horizontalAlignment: "left", verticalAlignment: "center", wrapText: true, border: "thin", borderColor: "E2E8F0" });
          wsDash.cell(`H${curRow}`).value(cStr).style({ fill: bg, fontColor: descColor, fontSize: 9, bold: r.ratePct !== null && r.ratePct < 80, horizontalAlignment: "left", verticalAlignment: "center", wrapText: true, border: "thin", borderColor: "E2E8F0" });
        });

        curRow++;
        wsDash.row(curRow).height(25);
        wsDash.range(`A${curRow}:D${curRow}`).merged(true).value(isAnnuleTbl ? "TOTAL COLIS ANNULÉS" : "TOTAL COLIS AJOURNÉS")
          .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
        wsDash.cell(`E${curRow}`).formula(`SUM(E${startR}:E${curRow - 1})`)
          .style({ fill: "0F172A", fontColor: isAnnuleTbl ? "F87171" : "FBBF24", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
        wsDash.range(`F${curRow}:H${curRow}`).merged(true).value(`Synthèse du ${dayFull}`)
          .style({ fill: "0F172A", fontColor: "94A3B8", italic: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
        curRow += 2;
      }

      const ajourneRiders = riderStats.filter((r) => r.ajournes > 0).sort((a, b) => b.ajournes - a.ajournes);
      const annuleRiders = riderStats.filter((r) => r.annules > 0).sort((a, b) => b.annules - a.annules);

      // Section 2A & 2B: Two separate Rider Summary Tables
      renderRiderTable("⏸️ SYNTHÈSE PAR LIVREUR — COLIS AJOURNÉS", "B45309", ajourneRiders, "ajournes", "topAjourneMotif", "ajourneAnalyse", "ajourneComment", "Colis Ajournés", false);
      renderRiderTable("❌ SYNTHÈSE PAR LIVREUR — COLIS ANNULÉS / REFUSÉS", "9F1239", annuleRiders, "annules", "topAnnuleMotif", "annuleAnalyse", "annuleComment", "Colis Annulés", true);

      // === SHEETS 2..N: INDIVIDUAL RIDER SHEETS (Ajournés & Annulés separated, 6 clean columns) ===
      const existingSheets = new Set(["tableau_de_bord"]);

      riderNames.forEach((riderName, rIdx) => {
        const rData = map[riderName] || {};
        const rStat = riderStats[rIdx] || {};
        const safeSheetName = sanitizeExcelSheetName(riderName, existingSheets);
        const wsRider = wb.addSheet(safeSheetName);
        wsRider.gridLinesVisible(true);

        const rCols = { A: 6, B: 24, C: 24, D: 58, E: 15, F: 24 };
        for (const [col, w] of Object.entries(rCols)) {
          wsRider.column(col).width(w);
        }

        const riderDisplayDate = rStat.date || dayFull;

        // Banner
        wsRider.row(1).height(34);
        wsRider.range("A1:F1").merged(true).value(`TOURNÉE LIVREUR : ${riderName.toUpperCase()}`)
          .style({ fill: "0D9488", fontColor: "FFFFFF", bold: true, fontSize: 13, fontFamily: "Segoe UI", horizontalAlignment: "center", verticalAlignment: "center" });

        wsRider.row(2).height(20);
        wsRider.range("A2:F2").merged(true).value(
          `N° Tournée : ${rData.tourneeId || "N/A"} | Date : ${riderDisplayDate} | Ajournés : ${rStat.ajournes} | Annulés : ${rStat.annules} | Total Non Livrés : ${rStat.count}`
        ).style({ fill: "1E293B", fontColor: "94A3B8", italic: true, fontSize: 9.5, fontFamily: "Segoe UI", horizontalAlignment: "center", verticalAlignment: "center" });

        wsRider.row(3).height(8);

        let rCur = 4;
        const rHeaders = ["N°", "Code Colis / Tracking", "Statut Colis", "Motif / Raison", "N° Tournée", "Date / Jour"];
        const rColKeys = ["A", "B", "C", "D", "E", "F"];

        function renderRiderParcelBlock(blockTitle, blockFill, list, isAnnuleBlk) {
          wsRider.row(rCur).height(24);
          wsRider.range(`A${rCur}:F${rCur}`).merged(true).value(blockTitle)
            .style({ fill: blockFill, fontColor: "FFFFFF", bold: true, fontSize: 10, fontFamily: "Segoe UI", horizontalAlignment: "left", verticalAlignment: "center", indent: 1 });

          rCur++;
          wsRider.row(rCur).height(25);
          rHeaders.forEach((h, i) => {
            wsRider.cell(`${rColKeys[i]}${rCur}`).value(h).style({ fill: "1E293B", fontColor: "FFFFFF", bold: true, fontSize: 9.5, fontFamily: "Segoe UI", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
          });

          if (list.length > 0) {
            list.forEach((p, idx) => {
              rCur++;
              const motifVal = isAnnuleBlk ? (p._resolvedMotif || p.raisonAnnulation || "-") : (p.raisonAnnulation || "-");
              wsRider.row(rCur).height(motifVal.length > 52 ? 32 : 22);
              const bg = idx % 2 === 0 ? "FFFFFF" : "F8FAFC";
              const pDay = p.date ? getDayAndFormattedDateFr(p.date).dayFull : riderDisplayDate;

              wsRider.cell(`A${rCur}`).value(idx + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
              wsRider.cell(`B${rCur}`).value(p.colis || "-").style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
              wsRider.cell(`C${rCur}`).value(p.statut || (isAnnuleBlk ? "Annulé" : "Ajourné")).style({ fill: bg, fontColor: isAnnuleBlk ? "E11D48" : "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
              wsRider.cell(`D${rCur}`).value(motifVal).style({ fill: bg, fontColor: motifVal === "-" ? "94A3B8" : "334155", horizontalAlignment: motifVal === "-" ? "center" : "left", verticalAlignment: "center", wrapText: true, border: "thin", borderColor: "E2E8F0" });
              wsRider.cell(`E${rCur}`).value(p.tourneeId || rData.tourneeId || "-").style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
              wsRider.cell(`F${rCur}`).value(pDay).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
            });

            rCur++;
            wsRider.row(rCur).height(24);
            wsRider.range(`A${rCur}:F${rCur}`).merged(true).value(
              `SOUS-TOTAL ${isAnnuleBlk ? "ANNULÉS / REFUSÉS" : "AJOURNÉS"} : ${list.length} COLIS`
            ).style({ fill: "0F172A", fontColor: isAnnuleBlk ? "F87171" : "FBBF24", bold: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
          } else {
            rCur++;
            wsRider.row(rCur).height(22);
            wsRider.range(`A${rCur}:F${rCur}`).merged(true).value(`✅ Aucun colis ${isAnnuleBlk ? "annulé / refusé" : "ajourné"} pour ce livreur.`)
              .style({ fill: "F0FDF4", fontColor: "059669", bold: true, fontSize: 10, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "A7F3D0" });
          }
          rCur += 2;
        }

        renderRiderParcelBlock(`⏸️ COLIS AJOURNÉS (${rStat.ajournes})`, "B45309", rStat.ajournesList, false);
        renderRiderParcelBlock(`❌ COLIS ANNULÉS / REFUSÉS (${rStat.annules})`, "9F1239", rStat.annulesList, true);

        // Rider Diagnostic Footer
        wsRider.row(rCur).height(28);
        wsRider.range(`A${rCur}:F${rCur}`).merged(true).value(`📊 Synthèse Livreur : ${rStat.summaryDesc}`)
          .style({ fill: "F1F5F9", fontColor: "0F172A", bold: true, fontSize: 9.5, horizontalAlignment: "center", verticalAlignment: "center", wrapText: true, border: "thin", borderColor: "CBD5E1" });
      });

      const blob = await wb.outputAsync("blob");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const filename = riderNames.length === 1
        ? `COLIS_NON_LIVRES_${riderNames[0].replace(/\s+/g, "_")}_${dayName.toUpperCase()}_${dateFile}.xlsx`
        : `COLIS_NON_LIVRES_${riderNames.length}_LIVREURS_${dayName.toUpperCase()}_${dateFile}.xlsx`;

      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 150);
      return { success: true, count: totalParcelsCount, ajournes: totalAjournes, annules: totalAnnules, filename, totalRiders: riderNames.length };
    } else {
      // B) SheetJS Fallback (Ajourné vs Annulé separated, NO CRBT)
      const wb = XLSX.utils.book_new();
      const existingSheets = new Set();

      const summaryRows = [];
      sortedRepartition.forEach((item) => {
        summaryRows.push({
          "Date / Jour": dayFull,
          "Type": item.cat === "annule" ? "Motif Annulé" : "Statut Ajourné",
          "Libellé": item.label,
          "Nb Colis": item.count,
          "% Total": `${totalParcelsCount > 0 ? ((item.count / totalParcelsCount) * 100).toFixed(1) : "0.0"}%`,
          "Analyse des Écarts": "-",
          "Commentaire (Défense SLA 80%)": "-",
        });
      });
      riderStats.filter((r) => r.ajournes > 0).forEach((r) => {
        summaryRows.push({
          "Date / Jour": r.date || dayFull,
          "Type": "Livreur (Ajournés)",
          "Libellé": `${r.livreur} (Tournée ${r.tourneeId})`,
          "Nb Colis": r.ajournes,
          "% Total": r.ratePct !== null ? `${r.ratePct.toFixed(1)}%` : "-",
          "Analyse des Écarts": r.ajourneAnalyse,
          "Commentaire (Défense SLA 80%)": r.ajourneComment,
        });
      });
      riderStats.filter((r) => r.annules > 0).forEach((r) => {
        summaryRows.push({
          "Date / Jour": r.date || dayFull,
          "Type": "Livreur (Annulés)",
          "Libellé": `${r.livreur} (Tournée ${r.tourneeId})`,
          "Nb Colis": r.annules,
          "% Total": r.ratePct !== null ? `${r.ratePct.toFixed(1)}%` : "-",
          "Analyse des Écarts": r.annuleAnalyse,
          "Commentaire (Défense SLA 80%)": r.annuleComment,
        });
      });

      const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
      wsSummary["!cols"] = [{ wch: 22 }, { wch: 20 }, { wch: 36 }, { wch: 12 }, { wch: 14 }, { wch: 52 }];
      XLSX.utils.book_append_sheet(wb, wsSummary, "TABLEAU_DE_BORD");
      existingSheets.add("tableau_de_bord");

      riderNames.forEach((riderName, rIdx) => {
        const rData = map[riderName] || {};
        const rStat = riderStats[rIdx] || {};
        const combined = [
          ...(rStat.ajournesList || []).map((p) => ({ ...p, _catLabel: "AJOURNÉ" })),
          ...(rStat.annulesList || []).map((p) => ({ ...p, _catLabel: "ANNULÉ" })),
        ];
        const sheetData = combined.map((item, idx) => ({
          "N°": idx + 1,
          "Catégorie": item._catLabel,
          "Colis": item.colis || "",
          "Statut": item.statut || item._catLabel,
          "Motif / Raison": item._resolvedMotif || item.raisonAnnulation || "-",
          "Destinataire": item.client || "-",
          "Téléphone": item.telephone || "-",
          "Adresse": item.adresse || "-",
          "N° Tournée": item.tourneeId || rData.tourneeId || "-",
          "Date / Jour": item.date ? getDayAndFormattedDateFr(item.date).dayFull : dayFull,
          "Livreur": riderName,
        }));
        const ws = XLSX.utils.json_to_sheet(sheetData);
        ws["!cols"] = [{ wch: 6 }, { wch: 14 }, { wch: 22 }, { wch: 16 }, { wch: 32 }, { wch: 26 }, { wch: 18 }, { wch: 38 }, { wch: 14 }, { wch: 22 }, { wch: 24 }];

        const safeSheetName = sanitizeExcelSheetName(riderName, existingSheets);
        XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
      });

      const wbArrayBuffer = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      const blob = new Blob([wbArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const filename = riderNames.length === 1
        ? `COLIS_NON_LIVRES_${riderNames[0].replace(/\s+/g, "_")}_${dayName.toUpperCase()}_${dateFile}.xlsx`
        : `COLIS_NON_LIVRES_${riderNames.length}_LIVREURS_${dayName.toUpperCase()}_${dateFile}.xlsx`;

      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 150);
      return { success: true, count: totalParcelsCount, ajournes: totalAjournes, annules: totalAnnules, filename, totalRiders: riderNames.length };
    }
  }

  function getSingleDayNonDeliveredMap(targetIso, byRider, history, caissierHistory = {}) {
    const tIso = parseIsoDateOrNull(targetIso);
    if (!tIso) return {};
    const rawDayHist = (history && history[tIso]) || {};
    const caissierDay = (caissierHistory && caissierHistory[tIso]?.deliveryBoys) || [];
    const normK = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    const knownTids = new Set(
      caissierDay.map((b) => b?.tourneeId && String(b.tourneeId).trim()).filter((id) => id && id !== "N/A")
    );
    const tidByRiderName = new Map();
    caissierDay.forEach((b) => {
      if (b?.name && b?.tourneeId && b.tourneeId !== "N/A") {
        tidByRiderName.set(normK(b.name), String(b.tourneeId).trim());
      }
    });

    const scoped = {};
    const tryAdd = (k, v, fromHist) => {
      if (!v || typeof v !== "object") return;
      const expectedTid = tidByRiderName.get(normK(v.livreur || k)) || null;
      if (!isNonDeliveredEntryForDate(v, tIso, expectedTid, fromHist, knownTids)) return;
      const cleanParcels = filterParcelsForDayAndTournee(v.parcels || [], tIso, v.tourneeId || expectedTid);
      if (Array.isArray(v.parcels) && v.parcels.length > 0 && cleanParcels.length === 0) return;
      scoped[k] = { ...v, parcels: cleanParcels };
    };
    Object.entries(rawDayHist).forEach(([k, v]) => tryAdd(k, v, true));
    Object.entries(byRider || {}).forEach(([k, v]) => {
      if (!scoped[k]) tryAdd(k, v, false);
    });
    return scoped;
  }

  function updateNonDeliveredBadge() {
    const label = document.getElementById("nonDeliveredCountLabel");
    if (!label) return;

    chrome.storage.local.get(
      { gofleet_non_delivered_by_rider: {}, gofleet_non_delivered_history: {}, caissier_history: {} },
      (res) => {
        const history = res.gofleet_non_delivered_history || {};
        const byRider = res.gofleet_non_delivered_by_rider || {};
        const selectedDate = livreurSelect?.value;

        let targetIso =
          selectedDate && selectedDate !== "CURRENT" ? parseIsoDateOrNull(selectedDate) : null;
        if (!targetIso) {
          const histDates = Object.keys(history).sort().reverse();
          const byRiderDates = Object.values(byRider)
            .map((v) => parseIsoDateOrNull(v?.dateIso || v?.date))
            .filter(Boolean)
            .sort()
            .reverse();
          const today = toIsoDateStr();
          targetIso = histDates[0] || byRiderDates[0] || today;
        }

        const data = getSingleDayNonDeliveredMap(targetIso, byRider, history, res.caissier_history || {});
        const riders = Object.keys(data);
        let totalParcels = 0;
        riders.forEach((r) => {
          totalParcels += (data[r]?.parcels || []).length;
        });

        label.innerHTML = `
          <i class="fa-solid fa-layer-group" style="color: #0d9488;"></i>
          <span><strong>${riders.length}</strong> livreur(s) • <strong>${totalParcels}</strong> colis (${targetIso})</span>
        `;
      }
    );
  }

  // Update badge on load
  updateNonDeliveredBadge();

  // Reset button
  const clearNonDeliveredBtn = document.getElementById("clearNonDeliveredBtn");
  if (clearNonDeliveredBtn) {
    clearNonDeliveredBtn.addEventListener("click", async () => {
      if (confirm("Voulez-vous réinitialiser tous les colis non livrés mémorisés pour tous les livreurs ?")) {
        await chrome.storage.local.remove(["gofleet_non_delivered_by_rider", "gofleet_non_delivered_history"]);
        updateNonDeliveredBadge();
        alert("Mémoire des colis non livrés réinitialisée.");
      }
    });
  }

  // Main Export Button
  const exportNonDeliveredBtn = document.getElementById("exportNonDeliveredRiders");
  if (exportNonDeliveredBtn) {
    exportNonDeliveredBtn.addEventListener("click", async () => {
      const originalHtml = exportNonDeliveredBtn.innerHTML;
      try {
        exportNonDeliveredBtn.disabled = true;
        exportNonDeliveredBtn.innerHTML = `
          <div class="button-content" style="flex-direction: row; align-items: center; justify-content: center; width: 100%; gap: 10px;">
            <span class="spinner"></span>
            <span style="font-weight: 600;">Génération de l'Excel...</span>
          </div>
        `;

        const selectedDate = livreurSelect?.value || "CURRENT";
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const activeUrl = (activeTab?.url || "").toLowerCase();
        let caissierResp = null;
        let caissierErrDate = null;
        let traitementResp = null;

        // If user explicitly chose a historical date in dropdown, export strictly from that date's archive
        if (selectedDate === "CURRENT") {
          if (activeUrl.includes("/caissier/caissier") && !activeUrl.includes("traitementlivreurexcute")) {
            const isSingleEncaissement = activeUrl.includes("tourneeencaisement");
            exportNonDeliveredBtn.innerHTML = `
              <div class="button-content" style="flex-direction: row; align-items: center; justify-content: center; width: 100%; gap: 10px;">
                <span class="spinner"></span>
                <span style="font-weight: 600;">${isSingleEncaissement ? "Extraction de la tournée..." : "Extraction de toutes les tournées..."}</span>
              </div>
            `;
            try {
              const response = await sendTabMessageWithFallback(
                activeTab.id,
                { action: "collectAllCaissierRidersParcels" },
                activeTab?.url
              );
              if (response?.status === "ok" && response.data) {
                caissierResp = response;
                console.log("Données de tous les livreurs collectées depuis Caissier:", response.data);
              } else if (response?.status === "error") {
                console.warn("Avertissement renvoyé par Caissier:", response.message);
                if (response.date) caissierErrDate = parseIsoDateOrNull(response.date);
              }
            } catch (e) {
              console.warn("Could not query Caissier page for riders (fallback to storage):", e);
            }
          } else if (activeUrl.includes("traitementlivreurexcute")) {
            exportNonDeliveredBtn.innerHTML = `
              <div class="button-content" style="flex-direction: row; align-items: center; justify-content: center; width: 100%; gap: 10px;">
                <span class="spinner"></span>
                <span style="font-weight: 600;">Extraction des colis de la tournée...</span>
              </div>
            `;
            try {
              const response = await sendTabMessageWithFallback(
                activeTab.id,
                { action: "collectNonDeliveredParcels" },
                activeTab?.url
              );
              if (response?.status === "ok" && response.data) {
                traitementResp = response;
                console.log("Données collectées en direct depuis l'onglet actif:", response.data);
              } else if (response?.status === "error") {
                console.warn("Avertissement renvoyé par TraitementLivreur:", response.message);
              }
            } catch (e) {
              console.warn("Could not query active tab for live non-delivered parcels (fallback to storage):", e);
            }
          }
        }

        // Rafraîchir le badge du compteur
        updateNonDeliveredBadge();

        const {
          gofleet_non_delivered_by_rider = {},
          gofleet_non_delivered_history = {},
          caissier_history = {},
          deliveryBoys = [],
          deliveryBoysDate = "",
        } = await chrome.storage.local.get({
          gofleet_non_delivered_by_rider: {},
          gofleet_non_delivered_history: {},
          caissier_history: {},
          deliveryBoys: [],
          deliveryBoysDate: "",
        });

        let targetDateIso =
          selectedDate !== "CURRENT"
            ? parseIsoDateOrNull(selectedDate)
            : parseIsoDateOrNull(caissierResp?.date) ||
              caissierErrDate ||
              parseIsoDateOrNull(traitementResp?.date || traitementResp?.data?.dateIso || traitementResp?.data?.date);

        if (!targetDateIso) {
          const histDates = Object.keys(gofleet_non_delivered_history).sort().reverse();
          targetDateIso = histDates[0] || toIsoDateStr();
        }

        let ridersParcelSource = {};
        if (caissierResp?.data && Object.keys(caissierResp.data).length > 0) {
          ridersParcelSource = caissierResp.data;
        } else {
          ridersParcelSource = getSingleDayNonDeliveredMap(
            targetDateIso,
            gofleet_non_delivered_by_rider,
            gofleet_non_delivered_history,
            caissier_history
          );
          if (traitementResp?.data?.livreur) {
            ridersParcelSource[traitementResp.data.livreur] = traitementResp.data;
          }
        }

        if (selectedDate !== "CURRENT") {
          sendSwDbMessage({ action: "dbSyncDate", dateIso: selectedDate });
        }

        const histDeliveryBoys = caissier_history[targetDateIso]?.deliveryBoys || [];
        const sameDateStoredBoys =
          parseIsoDateOrNull(deliveryBoysDate) === targetDateIso ? deliveryBoys : [];
        const resolvedDeliveryBoys =
          caissierResp?.deliveryBoys && caissierResp.deliveryBoys.length > 0
            ? caissierResp.deliveryBoys
            : histDeliveryBoys.length > 0
              ? histDeliveryBoys
              : sameDateStoredBoys;

        const res = await buildSleekNonDeliveredWorkbook(ridersParcelSource, resolvedDeliveryBoys, targetDateIso);
        if (res && res.success) {
          updateNonDeliveredBadge();
          alert(
            `✅ Export Analytique Excel Réussi !\n\n` +
            `• Total Colis Non Livrés : ${res.count}\n` +
            `• Colis Ajournés : ${res.ajournes}\n` +
            `• Colis Annulés / Refusés : ${res.annules}\n` +
            `• Tournées / Livreurs : ${res.totalRiders}\n` +
            `• Fichier : ${res.filename}\n\n` +
            `📊 Tableau de bord généré avec séparation Ajournés / Annulés et onglets individuels par livreur.`
          );
        }
      } catch (err) {
        console.error("Export non livrés échoué:", err);
        alert(`Erreur d'exportation : ${err.message}`);
      } finally {
        exportNonDeliveredBtn.disabled = false;
        exportNonDeliveredBtn.innerHTML = originalHtml;
      }
    });
  }

  const HUB_CFG = (typeof self !== "undefined" && self.GOFLEET_HUB_CONFIG) || {
    city: "mohammedia",
    prefix: "GMH",
    label: "Mohammedia (GMH)",
    shortBadge: "GMH · Mohammedia",
  };
  const LOCKED_CITY = HUB_CFG.city === "casablanca" ? "casablanca" : "mohammedia";
  const popupHubBadge = document.getElementById("popupHubBadge");
  if (popupHubBadge) {
    popupHubBadge.textContent = HUB_CFG.shortBadge || HUB_CFG.label;
    popupHubBadge.style.background = LOCKED_CITY === "casablanca" ? "rgba(16, 185, 129, 0.2)" : "rgba(56, 189, 248, 0.2)";
    popupHubBadge.style.borderColor = LOCKED_CITY === "casablanca" ? "rgba(52, 211, 153, 0.45)" : "rgba(56, 189, 248, 0.4)";
    popupHubBadge.style.color = LOCKED_CITY === "casablanca" ? "#6ee7b7" : "#7dd3fc";
  }

  // --- Supabase Cloud Database Config & Lookup Module ---
  const dbStatusBadge = document.getElementById("dbStatusBadge");
  const dbBoxTitle = document.getElementById("dbBoxTitle");
  const dbCitySelect = document.getElementById("dbCitySelect");
  const openDbDashboardBtn = document.getElementById("openDbDashboardBtn");
  const toggleDbSearchBtn = document.getElementById("toggleDbSearchBtn");
  const toggleDbConfigBtn = document.getElementById("toggleDbConfigBtn");
  const dbConfigPanel = document.getElementById("dbConfigPanel");
  const dbEnvBanner = document.getElementById("dbEnvBanner");
  const dbManualInputsWrap = document.getElementById("dbManualInputsWrap");
  const dbSearchPanel = document.getElementById("dbSearchPanel");
  const supabaseUrlInput = document.getElementById("supabaseUrlInput");
  const supabaseKeyInput = document.getElementById("supabaseKeyInput");
  const supabaseAutoSyncCheckbox = document.getElementById("supabaseAutoSyncCheckbox");
  const saveDbConfigBtn = document.getElementById("saveDbConfigBtn");
  const copySqlSchemaBtn = document.getElementById("copySqlSchemaBtn");
  const syncLocalToDbBtn = document.getElementById("syncLocalToDbBtn");
  const dbConfigFeedback = document.getElementById("dbConfigFeedback");
  const dbDateFromInput = document.getElementById("dbDateFrom");
  const dbDateToInput = document.getElementById("dbDateTo");
  const dbRiderQueryInput = document.getElementById("dbRiderQuery");
  const dbTourneeQueryInput = document.getElementById("dbTourneeQuery");
  const dbSearchBtn = document.getElementById("dbSearchBtn");
  const dbClearSearchBtn = document.getElementById("dbClearSearchBtn");
  const dbSearchSummary = document.getElementById("dbSearchSummary");
  const dbSearchResults = document.getElementById("dbSearchResults");
  const dbSearchActions = document.getElementById("dbSearchActions");
  const dbExportRidersBtn = document.getElementById("dbExportRidersBtn");
  const dbExportNonDeliveredBtn = document.getElementById("dbExportNonDeliveredBtn");
  const dbRestoreLocalBtn = document.getElementById("dbRestoreLocalBtn");

  let lastDbSearchState = { rows: [], deliveryBoys: [], ridersMap: {}, filters: {} };

  function escHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sendSwDbMessage(payload) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(payload, (resp) => {
        if (chrome.runtime?.lastError) {
          return resolve({ ok: false, message: chrome.runtime.lastError.message });
        }
        resolve(resp || { ok: false, message: "Pas de réponse du service worker." });
      });
    });
  }

  function setDbStatusBadge(mode, text) {
    if (!dbStatusBadge) return;
    dbStatusBadge.textContent = text;
    if (mode === "ok") {
      dbStatusBadge.style.background = "#dcfce7";
      dbStatusBadge.style.color = "#166534";
    } else if (mode === "err") {
      dbStatusBadge.style.background = "#fee2e2";
      dbStatusBadge.style.color = "#991b1b";
    } else {
      dbStatusBadge.style.background = "#f1f5f9";
      dbStatusBadge.style.color = "#475569";
    }
  }

  function showDbConfigMsg(ok, msg) {
    if (!dbConfigFeedback) return;
    dbConfigFeedback.style.display = "block";
    dbConfigFeedback.style.background = ok ? "#f0fdf4" : "#fef2f2";
    dbConfigFeedback.style.color = ok ? "#166534" : "#991b1b";
    dbConfigFeedback.style.border = `1px solid ${ok ? "#bbf7d0" : "#fecaca"}`;
    dbConfigFeedback.textContent = msg;
  }

  let envModeActive = false;

  async function initDbUiState() {
    const resp = await sendSwDbMessage({ action: "dbGetConfig" });
    if (resp?.ok && resp.config) {
      envModeActive = Boolean(resp.config.envConfigured);
      if (dbEnvBanner) dbEnvBanner.style.display = envModeActive ? "block" : "none";
      if (dbManualInputsWrap) dbManualInputsWrap.style.display = envModeActive ? "none" : "flex";
      if (saveDbConfigBtn) saveDbConfigBtn.textContent = envModeActive ? "Tester connexion (ENV)" : "Tester & Sauvegarder";

      if (supabaseUrlInput && !envModeActive) supabaseUrlInput.value = resp.config.url || "";
      if (supabaseKeyInput && !envModeActive) supabaseKeyInput.value = resp.config.key || "";
      if (supabaseAutoSyncCheckbox) supabaseAutoSyncCheckbox.checked = resp.config.autoSync !== false;
      const activeCity = LOCKED_CITY;
      if (dbCitySelect) {
        dbCitySelect.innerHTML = `<option value="${escHtml(LOCKED_CITY)}">${escHtml(HUB_CFG.label)}</option>`;
        dbCitySelect.value = activeCity;
        dbCitySelect.disabled = true;
        dbCitySelect.title = `Cette extension est dédiée à ${HUB_CFG.label}`;
      }
      if (dbBoxTitle) {
        const cityLbl = activeCity === "casablanca" ? "Casablanca (GOF)" : "Mohammedia (GMH)";
        dbBoxTitle.innerHTML = `<i class="fa-solid fa-database" style="color: #10b981;"></i> Base Cloud (marjane • ${cityLbl})`;
      }

      if (resp.config.geminiApiKey) {
        envGeminiKey = resp.config.geminiApiKey;
        const aiStored = await chrome.storage.local.get({ gofleet_use_ai_comments: undefined });
        const enabledByUserOrEnv =
          typeof aiStored.gofleet_use_ai_comments === "boolean" ? aiStored.gofleet_use_ai_comments : true;
        if (enableAiCheckbox) enableAiCheckbox.checked = enabledByUserOrEnv;
        updateAiUi(enabledByUserOrEnv, true, true);
      }

      if (resp.configured) {
        setDbStatusBadge("ok", envModeActive ? "Connecté (ENV)" : "Connecté");
        if (resp.config.autoSync !== false) {
          sendSwDbMessage({ action: "dbAutoBackfillArchive" }).then((bf) => {
            if (bf?.ok && bf.syncedDays > 0) {
              setDbStatusBadge("ok", `${envModeActive ? "Connecté (ENV)" : "Connecté"} (+${bf.syncedDays}j)`);
            }
          });
        }
      } else {
        setDbStatusBadge("idle", "Non configuré");
      }
    }
  }
  await initDbUiState();

  if (toggleDbConfigBtn && dbConfigPanel) {
    toggleDbConfigBtn.addEventListener("click", () => {
      const open = dbConfigPanel.style.display === "flex";
      dbConfigPanel.style.display = open ? "none" : "flex";
      if (!open && dbSearchPanel) dbSearchPanel.style.display = "none";
    });
  }

  if (toggleDbSearchBtn && dbSearchPanel) {
    toggleDbSearchBtn.addEventListener("click", () => {
      const open = dbSearchPanel.style.display === "flex";
      dbSearchPanel.style.display = open ? "none" : "flex";
      if (!open && dbConfigPanel) dbConfigPanel.style.display = "none";
    });
  }

  if (saveDbConfigBtn) {
    saveDbConfigBtn.addEventListener("click", async () => {
      const orig = saveDbConfigBtn.textContent;
      saveDbConfigBtn.disabled = true;
      saveDbConfigBtn.textContent = "Test...";
      try {
        const selectedCity = LOCKED_CITY;
        const payloadCfg = envModeActive
          ? { autoSync: supabaseAutoSyncCheckbox ? supabaseAutoSyncCheckbox.checked : true, city: selectedCity }
          : {
              url: supabaseUrlInput?.value || "",
              key: supabaseKeyInput?.value || "",
              autoSync: supabaseAutoSyncCheckbox ? supabaseAutoSyncCheckbox.checked : true,
              city: selectedCity,
            };
        const res = await sendSwDbMessage({
          action: "dbSaveAndTestConfig",
          config: payloadCfg,
        });
        if (dbBoxTitle) {
          const cityLbl = (res?.config?.city || selectedCity) === "casablanca" ? "Casablanca (GOF)" : "Mohammedia (GMH)";
          dbBoxTitle.innerHTML = `<i class="fa-solid fa-database" style="color: #10b981;"></i> Base Cloud (marjane • ${cityLbl})`;
        }
        if (res?.ok) {
          setDbStatusBadge("ok", res?.config?.envConfigured || envModeActive ? "Connecté (ENV)" : "Connecté");
          const bf = res.backfill;
          const bfNote =
            bf?.ok && bf.syncedDays > 0
              ? ` • ${bf.syncedDays} jour(s) d'archive locale synchronisé(s) automatiquement (${bf.syncedRiders} ligne(s)).`
              : "";
          showDbConfigMsg(true, `✅ ${res.message}${bfNote}`);
        } else {
          setDbStatusBadge("err", res?.needsSchema ? "SQL requis" : "Erreur");
          showDbConfigMsg(false, `❌ ${res?.message || "Échec de connexion"}`);
        }
      } finally {
        saveDbConfigBtn.disabled = false;
        saveDbConfigBtn.textContent = orig;
      }
    });
  }

  if (copySqlSchemaBtn) {
    copySqlSchemaBtn.addEventListener("click", async () => {
      try {
        const resp = await fetch(chrome.runtime.getURL("supabase_schema.sql"));
        const sqlText = await resp.text();
        await navigator.clipboard.writeText(sqlText);
        showDbConfigMsg(true, "📋 Script SQL copié ! Collez-le dans Supabase > SQL Editor > Run.");
      } catch (err) {
        showDbConfigMsg(false, `Impossible de copier le SQL : ${err.message}`);
      }
    });
  }

  if (syncLocalToDbBtn) {
    syncLocalToDbBtn.addEventListener("click", async () => {
      const orig = syncLocalToDbBtn.textContent;
      syncLocalToDbBtn.disabled = true;
      syncLocalToDbBtn.textContent = "⏳ Synchronisation en cours...";
      try {
        const res = await sendSwDbMessage({ action: "dbSyncAllLocalHistory" });
        if (res?.ok) {
          setDbStatusBadge("ok", "Connecté");
          showDbConfigMsg(
            true,
            `✅ Synchronisé : ${res.syncedDays} jour(s), ${res.syncedRiders} ligne(s) livreurs, ${res.syncedParcels} colis non livrés.`
          );
        } else {
          showDbConfigMsg(false, `❌ ${res?.message || "Synchronisation impossible"}`);
        }
      } finally {
        syncLocalToDbBtn.disabled = false;
        syncLocalToDbBtn.textContent = orig;
      }
    });
  }

  if (dbCitySelect) {
    dbCitySelect.innerHTML = `<option value="${escHtml(LOCKED_CITY)}">${escHtml(HUB_CFG.label)}</option>`;
    dbCitySelect.value = LOCKED_CITY;
    dbCitySelect.disabled = true;
  }

  if (openDbDashboardBtn) {
    openDbDashboardBtn.addEventListener("click", () => {
      const qs = new URLSearchParams();
      if (dbCitySelect?.value) qs.set("city", dbCitySelect.value);
      if (dbDateFromInput?.value) qs.set("dateFrom", dbDateFromInput.value);
      if (dbDateToInput?.value) qs.set("dateTo", dbDateToInput.value);
      if (dbRiderQueryInput?.value) qs.set("rider", dbRiderQueryInput.value.trim());
      if (dbTourneeQueryInput?.value) qs.set("tournee", dbTourneeQueryInput.value.trim());
      const url = chrome.runtime.getURL(`dashboard.html${qs.toString() ? `?${qs.toString()}` : ""}`);
      chrome.tabs.create({ url });
    });
  }

  function renderDbSearchResults(rows) {
    if (!dbSearchSummary || !dbSearchResults || !dbSearchActions) return;
    if (!rows || rows.length === 0) {
      dbSearchSummary.style.display = "block";
      dbSearchSummary.style.background = "#fffbeb";
      dbSearchSummary.style.color = "#92400e";
      dbSearchSummary.style.borderColor = "#fde68a";
      dbSearchSummary.textContent = "Aucun enregistrement trouvé dans 'marjane'.";
      dbSearchResults.style.display = "none";
      dbSearchActions.style.display = "none";
      return;
    }

    let totC = 0;
    let totLiv = 0;
    const uniqueDates = new Set();
    const riderGroups = new Map();
    rows.forEach((r) => {
      totC += Number(r.total_colis) || 0;
      totLiv += Number(r.livree) || 0;
      if (r.work_date) uniqueDates.add(r.work_date);
      const rKey = String(r.rider_name || "").toLowerCase().replace(/\s+/g, " ").trim();
      if (!riderGroups.has(rKey)) riderGroups.set(rKey, { name: r.rider_name, days: [] });
      riderGroups.get(rKey).days.push(r);
    });
    const avgRate = totC > 0 ? ((totLiv / totC) * 100).toFixed(1) : "0.0";

    dbSearchSummary.style.display = "block";
    dbSearchSummary.style.background = "#f0fdf4";
    dbSearchSummary.style.color = "#166534";
    dbSearchSummary.style.borderColor = "#bbf7d0";
    dbSearchSummary.textContent = `${riderGroups.size} livreur(s) • ${uniqueDates.size} jour(s) • ${totLiv}/${totC} livrés (${avgRate}%)`;

    dbSearchResults.innerHTML = Array.from(riderGroups.values())
      .map((grp, gIdx) => {
        let gTot = 0, gLiv = 0, gAj = 0, gAn = 0;
        const allParcels = [];
        grp.days.forEach((d) => {
          gTot += Number(d.total_colis) || 0;
          gLiv += Number(d.livree) || 0;
          gAj += Number(d.ajourne) || 0;
          gAn += Number(d.annule) || 0;
          (Array.isArray(d.non_delivered_parcels) ? d.non_delivered_parcels : []).forEach((p) => {
            allParcels.push({ ...p, _workDate: d.work_date });
          });
        });
        const rate = gTot > 0 ? (gLiv / gTot) * 100 : 0;
        const rateColor = rate >= 90 ? "#059669" : rate >= 80 ? "#d97706" : "#e11d48";
        const rateBg = rate >= 90 ? "#ecfdf5" : rate >= 80 ? "#fffbeb" : "#fff1f2";
        const daysHtml = grp.days
          .map((d) => {
            const dRate = d.total_colis > 0 ? ((Number(d.livree) / Number(d.total_colis)) * 100).toFixed(1) : "0.0";
            return `<div style="display:flex;justify-content:space-between;font-size:10px;color:#475569;padding:2px 0;border-bottom:1px dashed #e2e8f0;">
              <span>📅 ${escHtml(d.work_date)}${d.tournee_id ? ` (#${escHtml(d.tournee_id)})` : ""}</span>
              <span><strong>${Number(d.livree) || 0}/${Number(d.total_colis) || 0}</strong> (${dRate}%) • ⏸${Number(d.ajourne) || 0} ❌${Number(d.annule) || 0}</span>
            </div>`;
          })
          .join("");
        const parcelsHtml =
          allParcels.length > 0
            ? allParcels
                .slice(0, 12)
                .map((p) => {
                  const isAnn = p.category === "annule" || /annul|refus/i.test(p.statut || "");
                  const meta = [p.client, p.telephone, p.prix].filter(Boolean).join(" • ");
                  return `<div style="font-size:9.5px;color:${isAnn ? "#9f1239" : "#92400e"};background:${isAnn ? "#fff1f2" : "#fffbeb"};padding:2px 5px;border-radius:4px;margin-top:2px;">
                    <strong>${escHtml(p.colis)}</strong> (${escHtml(p._workDate)}) • ${escHtml(p.statut)}${p.raisonAnnulation ? ` — ${escHtml(p.raisonAnnulation)}` : ""}${meta ? `<br/><span style="color:#334155;">👤 ${escHtml(meta)}</span>` : ""}
                  </div>`;
                })
                .join("") + (allParcels.length > 12 ? `<div style="font-size:9.5px;color:#64748b;margin-top:2px;">+${allParcels.length - 12} autre(s)... (ouvrir Vue Multi-Jours)</div>` : "")
            : `<div style="font-size:9.5px;color:#059669;margin-top:3px;">✅ 100% livré sur la période</div>`;

        return `
          <div style="background:white;padding:6px 8px;border-radius:7px;border:1px solid #e2e8f0;font-size:11px;">
            <div class="db-rider-toggle" data-idx="${gIdx}" style="display:flex;align-items:center;justify-content:space-between;gap:6px;cursor:pointer;">
              <div style="min-width:0;flex:1;">
                <div style="font-weight:700;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">▸ ${escHtml(grp.name)}</div>
                <div style="font-size:10px;color:#64748b;">${grp.days.length} jour(s) • ✅ ${gLiv}/${gTot} livrés • ⏸ ${gAj} / ❌ ${gAn}</div>
              </div>
              <span style="font-weight:700;font-size:10.5px;color:${rateColor};background:${rateBg};padding:2px 6px;border-radius:6px;white-space:nowrap;">${rate.toFixed(1)}%</span>
            </div>
            <div id="db-rider-det-${gIdx}" style="display:none;margin-top:5px;padding-top:4px;border-top:1px solid #f1f5f9;">
              ${daysHtml}
              <div style="margin-top:4px;">${parcelsHtml}</div>
            </div>
          </div>
        `;
      })
      .join("");

    dbSearchResults.querySelectorAll(".db-rider-toggle").forEach((el) => {
      el.addEventListener("click", () => {
        const idx = el.getAttribute("data-idx");
        const det = document.getElementById(`db-rider-det-${idx}`);
        if (det) det.style.display = det.style.display === "none" ? "block" : "none";
      });
    });

    dbSearchResults.style.display = "flex";
    dbSearchActions.style.display = "flex";
  }

  async function runDbSearch() {
    if (!dbSearchBtn) return;
    const orig = dbSearchBtn.textContent;
    dbSearchBtn.disabled = true;
    dbSearchBtn.textContent = "⏳ Recherche...";
    try {
      const filters = {
        city: LOCKED_CITY,
        dateFrom: dbDateFromInput?.value || "",
        dateTo: dbDateToInput?.value || "",
        riderQuery: dbRiderQueryInput?.value || "",
        tourneeQuery: dbTourneeQueryInput?.value || "",
      };
      const res = await sendSwDbMessage({ action: "dbSearchRiders", filters });
      if (!res?.ok) {
        if (dbSearchSummary) {
          dbSearchSummary.style.display = "block";
          dbSearchSummary.style.background = "#fef2f2";
          dbSearchSummary.style.color = "#991b1b";
          dbSearchSummary.style.borderColor = "#fecaca";
          dbSearchSummary.textContent = `❌ ${res?.message || "Erreur de recherche"}`;
        }
        return;
      }
      setDbStatusBadge("ok", "Connecté");
      lastDbSearchState = {
        rows: res.rows || [],
        deliveryBoys: res.deliveryBoys || [],
        ridersMap: res.ridersMap || {},
        filters,
      };
      renderDbSearchResults(lastDbSearchState.rows);
    } finally {
      dbSearchBtn.disabled = false;
      dbSearchBtn.textContent = orig;
    }
  }

  if (dbSearchBtn) dbSearchBtn.addEventListener("click", runDbSearch);
  [dbRiderQueryInput, dbTourneeQueryInput].forEach((inp) => {
    if (inp) {
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          runDbSearch();
        }
      });
    }
  });

  if (dbClearSearchBtn) {
    dbClearSearchBtn.addEventListener("click", () => {
      if (dbDateFromInput) dbDateFromInput.value = "";
      if (dbDateToInput) dbDateToInput.value = "";
      if (dbRiderQueryInput) dbRiderQueryInput.value = "";
      if (dbTourneeQueryInput) dbTourneeQueryInput.value = "";
      lastDbSearchState = { rows: [], deliveryBoys: [], ridersMap: {}, filters: {} };
      if (dbSearchSummary) dbSearchSummary.style.display = "none";
      if (dbSearchResults) {
        dbSearchResults.innerHTML = "";
        dbSearchResults.style.display = "none";
      }
      if (dbSearchActions) dbSearchActions.style.display = "none";
    });
  }

  if (dbExportRidersBtn) {
    dbExportRidersBtn.addEventListener("click", async () => {
      if (!lastDbSearchState.deliveryBoys || lastDbSearchState.deliveryBoys.length === 0) {
        alert("Effectuez d'abord une recherche.");
        return;
      }
      const orig = dbExportRidersBtn.textContent;
      dbExportRidersBtn.disabled = true;
      dbExportRidersBtn.textContent = "⏳ Export...";
      try {
        if (Array.isArray(lastDbSearchState.rows) && lastDbSearchState.rows.length > 0) {
          await sendSwDbMessage({
            action: "dbLoadResultsIntoLocal",
            rows: lastDbSearchState.rows,
            deliveryBoys: lastDbSearchState.deliveryBoys,
          });
        }
        const uniqueDates = Array.from(
          new Set(lastDbSearchState.deliveryBoys.map((b) => parseIsoDateOrNull(b.workDate)).filter(Boolean))
        ).sort();
        const dateArg = uniqueDates.length === 1 ? uniqueDates[0] : "MULTI";
        await generateDeliveryExcel(lastDbSearchState.deliveryBoys, dateArg);
      } finally {
        dbExportRidersBtn.disabled = false;
        dbExportRidersBtn.textContent = orig;
      }
    });
  }

  if (dbExportNonDeliveredBtn) {
    dbExportNonDeliveredBtn.addEventListener("click", async () => {
      const orig = dbExportNonDeliveredBtn.textContent;
      dbExportNonDeliveredBtn.disabled = true;
      dbExportNonDeliveredBtn.textContent = "⏳ Export...";
      try {
        let ridersMap = lastDbSearchState.ridersMap;
        let deliveryBoys = lastDbSearchState.deliveryBoys;
        let rows = lastDbSearchState.rows;
        if (!rows || rows.length === 0) {
          const res = await sendSwDbMessage({
            action: "dbFetchNonDeliveredParcels",
            filters: lastDbSearchState.filters,
          });
          if (!res?.ok) {
            alert(`Erreur : ${res?.message || "Impossible de lire les colis depuis Supabase."}`);
            return;
          }
          ridersMap = res.ridersMap || {};
          deliveryBoys = res.deliveryBoys || [];
          rows = res.rows || [];
        }
        if (!ridersMap || Object.keys(ridersMap).length === 0) {
          alert("Aucun colis non livré trouvé dans 'marjane' pour ces critères.");
          return;
        }
        const uniqueDates = Array.from(
          new Set(rows.filter((r) => (r.non_delivered_parcels || []).length > 0).map((r) => parseIsoDateOrNull(r.work_date)).filter(Boolean))
        ).sort();
        const targetDate = uniqueDates.length === 1 ? uniqueDates[0] : "MULTI";
        await buildSleekNonDeliveredWorkbook(ridersMap, deliveryBoys || [], targetDate);
      } finally {
        dbExportNonDeliveredBtn.disabled = false;
        dbExportNonDeliveredBtn.textContent = orig;
      }
    });
  }

  if (dbRestoreLocalBtn) {
    dbRestoreLocalBtn.addEventListener("click", async () => {
      if (!lastDbSearchState.rows || lastDbSearchState.rows.length === 0) {
        alert("Effectuez d'abord une recherche.");
        return;
      }
      const orig = dbRestoreLocalBtn.textContent;
      dbRestoreLocalBtn.disabled = true;
      dbRestoreLocalBtn.textContent = "⏳ Chargement...";
      try {
        const loadRes = await sendSwDbMessage({
          action: "dbLoadResultsIntoLocal",
          rows: lastDbSearchState.rows,
          deliveryBoys: lastDbSearchState.deliveryBoys,
        });
        if (loadRes?.ok) {
          refreshHistoryDropdown();
          updateNonDeliveredBadge();
          alert(`✅ ${(loadRes.restoredDates || []).length} date(s) chargée(s) dans l'historique local !`);
        } else {
          alert(`❌ ${loadRes?.message || "Impossible de charger l'historique."}`);
        }
      } finally {
        dbRestoreLocalBtn.disabled = false;
        dbRestoreLocalBtn.textContent = orig;
      }
    });
  }

  // Auto-update status & actions
  const updateBanner = document.getElementById("updateBanner");
  const updateBannerTitle = document.getElementById("updateBannerTitle");
  const updateBannerDetail = document.getElementById("updateBannerDetail");
  const downloadUpdateBtn = document.getElementById("downloadUpdateBtn");
  const reloadExtensionBtn = document.getElementById("reloadExtensionBtn");
  const checkUpdateBtn = document.getElementById("checkUpdateBtn");
  const updateStatusMsg = document.getElementById("updateStatusMsg");
  const popupVersionLabel = document.getElementById("popupVersionLabel");
  try {
    const ver = chrome.runtime?.getManifest?.()?.version;
    if (ver && popupVersionLabel) popupVersionLabel.textContent = `Shadow Of Leaf • v${ver}`;
  } catch (_) {}

  function applyPopupUpdateState(st) {
    if (!st || !updateBanner) return;
    if (st.hasUpdate) {
      updateBanner.style.display = "block";
      if (updateBannerTitle) {
        updateBannerTitle.textContent = `🚀 Mise à jour disponible (v${st.remoteVersion || st.localVersion}${st.latestSha ? ` • ${st.latestSha}` : ""})`;
      }
      if (updateBannerDetail) {
        updateBannerDetail.textContent = st.commitMessage
          ? `${st.commitMessage} — Cliquez Télécharger ZIP ou lancez update-gofleet.bat`
          : "Nouvelle version disponible sur GitHub (mohammedia).";
      }
    } else {
      updateBanner.style.display = "none";
    }
  }

  sendSwDbMessage({ action: "updateGetStatus" }).then((res) => {
    if (res?.ok && res.state) applyPopupUpdateState(res.state);
  });

  if (checkUpdateBtn) {
    checkUpdateBtn.addEventListener("click", async () => {
      checkUpdateBtn.disabled = true;
      if (updateStatusMsg) updateStatusMsg.textContent = "⏳...";
      const res = await sendSwDbMessage({ action: "updateCheckNow" });
      checkUpdateBtn.disabled = false;
      if (res?.ok && res.state) {
        applyPopupUpdateState(res.state);
        if (updateStatusMsg) {
          updateStatusMsg.textContent = res.state.hasUpdate ? "🚀 MàJ prête!" : "✅ À jour";
        }
      } else if (updateStatusMsg) {
        updateStatusMsg.textContent = "⚠️ Hors-ligne";
      }
    });
  }
  if (downloadUpdateBtn) {
    downloadUpdateBtn.addEventListener("click", async () => {
      downloadUpdateBtn.disabled = true;
      downloadUpdateBtn.textContent = "⏳ Téléchargement...";
      const res = await sendSwDbMessage({ action: "updateDownloadZip" });
      downloadUpdateBtn.disabled = false;
      downloadUpdateBtn.textContent = res?.ok ? "✅ ZIP téléchargé" : "❌ Erreur";
    });
  }
  if (reloadExtensionBtn) {
    reloadExtensionBtn.addEventListener("click", () => {
      sendSwDbMessage({ action: "updateReloadExtension" });
    });
  }
});
