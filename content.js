var notificationCooldown = false;
var lastCopyTime = 0;
var lastNotificationMessage = null;
var lastClickTime = 0;
var clickCount = 0;

var barcodeInput = document.getElementById("js-barcode-input");
if (barcodeInput) {
  // State variables
  let allowBlur = false;
  let selectionActive = false;
  let lastSelection = "";
  let isAutoFocusing = false;

  // Toast system variables
  let toastHideTimeout = null;
  let currentToast = null;
  let toastQueue = [];
  let isToastActive = false;

  // Initialize focus
  setTimeout(() => {
    isAutoFocusing = true;
    barcodeInput.focus();
    isAutoFocusing = false;
  }, 100);

  // Track selection
  document.addEventListener("selectionchange", () => {
    const selection = window.getSelection();
    const selectedText = selection.toString().trim();
    if (selectedText.length > 0) {
      selectionActive = true;
      lastSelection = selectedText;
    } else {
      selectionActive = false;
    }
  });

  document.addEventListener("click", (e) => {
    clickCount++;

    if (clickCount === 1) {
      clickTimeout = setTimeout(() => {
        // Single click behavior (just selection)
        clickCount = 0;
      }, 300); // Double-click detection window
    } else if (clickCount === 2) {
      // Double click behavior (copy operation)
      clearTimeout(clickTimeout);
      clickCount = 0;

      if (selectionActive && lastSelection) {
        handleCopyOperation();
      }
    }
  });

  // Focus management
  barcodeInput.addEventListener("blur", () => {
    if (!allowBlur && !isAutoFocusing) {
      isAutoFocusing = true;
      setTimeout(() => {
        if (!selectionActive) barcodeInput.focus();
        isAutoFocusing = false;
      }, 50);
    }
  });

  function handleCopyOperation() {
    if (selectionActive && lastSelection && !isAutoFocusing) {
      navigator.clipboard
        .writeText(lastSelection)
        .then(() => {
          showToast("Copié !", { type: "success", duration: 800 });
          selectionActive = false;
          setTimeout(() => {
            isAutoFocusing = true;
            barcodeInput.focus();
            isAutoFocusing = false;
          }, 200);
        })
        .catch((err) => {
          console.error("Copy failed:", err);
          showToast("Échec de la copie", { type: "error", duration: 1500 });
        });
    }
  }

  // Click-outside handler
  document.addEventListener("mousedown", (e) => {
    if (!barcodeInput.contains(e.target)) {
      allowBlur = true;
      setTimeout(() => {
        allowBlur = false;
        if (!selectionActive) barcodeInput.focus();
      }, 1000);
    }
  });

  barcodeInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      lastNotificationMessage = null;

      setTimeout(() => {
        checkForNotification();
      }, 500);
    }
  });

  // Modal system for messages with 80% black transparent background and OK button
  function showExpeditionModal(message) {
    // If modal already exists, remove it
    const existingModal = document.getElementById("custom-modal-overlay");
    if (existingModal) existingModal.remove();

    // Create overlay
    const overlay = document.createElement("div");
    overlay.id = "custom-modal-overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      top: 0,
      left: 0,
      width: "100vw",
      height: "100vh",
      backgroundColor: "rgba(0, 0, 0, 0.8)", // 80% black transparent
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 11000,
    });

    // Create modal box
    const modalBox = document.createElement("div");
    Object.assign(modalBox.style, {
      backgroundColor: "#fff",
      borderRadius: "8px",
      padding: "24px 32px",
      maxWidth: "400px",
      width: "90%",
      boxShadow: "0 4px 20px rgba(0,0,0,0.3)",
      textAlign: "center",
      fontFamily: "Inter, sans-serif",
    });

    // Message text
    const messageEl = document.createElement("p");
    messageEl.textContent = message;
    messageEl.style.marginBottom = "24px";
    messageEl.style.fontSize = "16px";
    messageEl.style.color = "#222";

    // OK button
    const okBtn = document.createElement("button");
    okBtn.textContent = "OK";
    Object.assign(okBtn.style, {
      backgroundColor: "#4CAF50",
      color: "#fff",
      border: "none",
      padding: "10px 20px",
      borderRadius: "5px",
      fontSize: "16px",
      cursor: "pointer",
    });

    okBtn.addEventListener("click", () => {
      overlay.remove();
    });

    // Assemble modal
    modalBox.appendChild(messageEl);
    modalBox.appendChild(okBtn);
    overlay.appendChild(modalBox);

    document.body.appendChild(overlay);
  }

  function waitForSpinnerThenShowModal(message) {
    const spinner = document.querySelector(".fullscreen-loading-spinner");
    if (!spinner) {
      if (
        window.location.href.startsWith(
          "https://tms.marjanemall.ma/TourneeMM/Expedition/EditPaletteWithColis"
        )
      ) {
        // No spinner found, just show modal immediately
        showExpeditionModal(message);
        return;
      }
    }

    function checkSpinner() {
      const style = getComputedStyle(spinner);
      if (style.display === "none") {
        // Spinner is hidden, show modal now
        if (
          window.location.href.startsWith(
            "https://tms.marjanemall.ma/TourneeMM/Expedition/EditPaletteWithColis"
          )
        ) {
          showExpeditionModal(message);
        }
      } else {
        // Spinner still visible, check again after 100ms
        setTimeout(checkSpinner, 100);
      }
    }

    checkSpinner();
  }

  // ✅ Get all current colis from DOM
  function getVisibleColisCodes() {
    return Array.from(
      document.querySelectorAll(
        ".js-colis-details-row .card-header div.text-right"
      )
    )
      .map((el) => {
        const match = el.textContent.match(/Colis\s*N°\s*(\w+)/i);
        return match ? match[1] : null;
      })
      .filter(Boolean);
  }

  // ✅ Save all visible colis into chrome.storage.local
  function saveVisibleColisToStorage() {
    const codes = getVisibleColisCodes();
    chrome.storage.local.set({ scannedColisCodes: codes }, () => {
      console.log("✅ Visible colis codes saved to extension storage:", codes);
    });
  }

  // ✅ Add one colis code to storage
  function addColisToStorage(code) {
    chrome.storage.local.get(["scannedColisCodes"], (result) => {
      const scanned = result.scannedColisCodes || [];
      if (!scanned.includes(code)) {
        scanned.push(code);
        chrome.storage.local.set({ scannedColisCodes: scanned }, () => {
          if (
            window.location.href.startsWith(
              "https://tms.marjanemall.ma/TourneeMM/Expedition/EditPaletteWithColis"
            )
          ) {
            showExpeditionModal("✅ Colis ajouté avec succès.");
          }
        });
      } else {
        if (
          window.location.href.startsWith(
            "https://tms.marjanemall.ma/TourneeMM/Expedition/EditPaletteWithColis"
          )
        ) {
          showExpeditionModal("⚠️ Ce colis a déjà été scanné.");
        }
      }
    });
  }

  // ✅ Handler on scan
  barcodeInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const value = barcodeInput.value.trim().toUpperCase();
      if (!value) return;

      try {
        const spinner = document.querySelector(".fullscreen-loading-spinner");
        if (spinner) {
          spinner.style.display = "flex";
        }
      } catch (err) {
        console.warn("Spinner access failed: ", err.message);
      }

      setTimeout(() => {
        // Hide spinner
        document.querySelector(".fullscreen-loading-spinner").style.display =
          "none";

        const currentCodes = getVisibleColisCodes();
        const isInDOM = currentCodes.includes(value);

        chrome.storage.local.get(["scannedColisCodes"], (result) => {
          const scanned = result.scannedColisCodes || [];

          if (isInDOM && !scanned.includes(value)) {
            scanned.push(value);
            chrome.storage.local.set({ scannedColisCodes: scanned }, () => {
              if (
                window.location.href.startsWith(
                  "https://tms.marjanemall.ma/TourneeMM/Expedition/EditPaletteWithColis"
                )
              ) {
                showExpeditionModal("✅ Colis ajouté avec succès.");
              }
            });
          } else if (isInDOM && scanned.includes(value)) {
            if (
              window.location.href.startsWith(
                "https://tms.marjanemall.ma/TourneeMM/Expedition/EditPaletteWithColis"
              )
            ) {
              showExpeditionModal("⚠️ Ce colis a déjà été scanné.");
            }
          } else {
            if (
              window.location.href.startsWith(
                "https://tms.marjanemall.ma/TourneeMM/Expedition/EditPaletteWithColis"
              )
            ) {
              showExpeditionModal(
                "❌ Le numéro de suivi du colis est invalide."
              );
            }
          }
        });
      }, 500);
    }
  });

  function parseDateTime(dateStr) {
    const [datePart, timePart] = dateStr.split(" à ");
    const [day, month, year] = datePart.split("/").map(Number);
    const [hour, minute] = timePart.split(":").map(Number);
    return new Date(year, month - 1, day, hour, minute);
  }

  // Debounce function to limit rapid calls
  function debounce(func, wait) {
    let timeout;
    return function () {
      const context = this,
        args = arguments;
      clearTimeout(timeout);
      timeout = setTimeout(() => func.apply(context, args), wait);
    };
  }

  function addStatusIcons() {
    const historiqueEl = document.getElementById("historique-content");
    if (!historiqueEl) return;

    const timelineItems = Array.from(document.querySelectorAll(".timeline li"));
    const deliveryAttempts = [];
    let currentAttempt = null;

    // Group statuses by delivery attempt
    timelineItems.forEach((item) => {
      const text = item.textContent;

      // Start new attempt on "Pris en charge livreur"
      if (text.includes("Pris en charge livreur")) {
        currentAttempt = {
          prisEnChargeItem: item,
          prisEnChargeDate: null,
          injoignableItems: [],
        };
        deliveryAttempts.push(currentAttempt);

        // Get date for the delivery attempt
        const dateEl = item.querySelector(".dateh-timeline");
        if (dateEl) {
          const dateText = dateEl.textContent.trim();
          try {
            currentAttempt.prisEnChargeDate = parseDateTime(dateText);
          } catch (e) {
            console.error("Error parsing date:", dateText, e);
          }
        }
      }

      // Add to current attempt on "Injoignable"
      if (text.includes("Injoignable") && currentAttempt) {
        const dateEl = item.querySelector(".dateh-timeline");
        if (dateEl) {
          const dateText = dateEl.textContent.trim();
          try {
            const date = parseDateTime(dateText);
            currentAttempt.injoignableItems.push({ el: item, date });
          } catch (e) {
            console.error("Error parsing date:", dateText, e);
          }
        }
      }
    });

    // Process each delivery attempt
    deliveryAttempts.forEach((attempt) => {
      const injoignableItems = attempt.injoignableItems;
      if (injoignableItems.length < 2) return;

      // Clear existing icons
      injoignableItems.forEach((item) => {
        const badge = item.el.querySelector(".statut-colis-88");
        if (badge) {
          const existingIcons = badge.querySelectorAll(".status-icon");
          existingIcons.forEach((icon) => icon.remove());
        }
      });

      // Check all injoignable statuses beyond the first one
      for (let i = 1; i < injoignableItems.length; i++) {
        const current = injoignableItems[i];
        const previous = injoignableItems[i - 1];
        const timeDiff = (current.date - previous.date) / 60000;

        // Determine required threshold: 45 min for second status, 90 min for others
        const requiredThreshold = i === 1 ? 90 : 90;
        const icon = timeDiff >= requiredThreshold ? "✅" : "❌";
        const statusType = i === 1 ? "second" : "subsequent";

        // Add icon to current status
        const badge = current.el.querySelector(".statut-colis-88");
        if (badge) {
          const iconSpan = document.createElement("span");
          iconSpan.className = `status-icon ${statusType}`;
          iconSpan.style.cssText =
            "display:inline-block;margin-right:8px;font-size:1.2em";
          iconSpan.textContent = icon;
          badge.prepend(iconSpan);
        }
      }
    });
  }

  // Initialize status icon observer
  function initStatusIconObserver() {
    const historiqueEl = document.getElementById("historique-content");

    if (historiqueEl && historiqueEl instanceof Node) {
      // Debounced version of addStatusIcons
      const debouncedAddIcons = debounce(addStatusIcons, 300);

      const observer = new MutationObserver(() => {
        debouncedAddIcons();
      });

      observer.observe(historiqueEl, {
        childList: true,
        subtree: true,
      });

      // Run immediately
      debouncedAddIcons();
    } else {
      // Retry if element doesn't exist yet
      setTimeout(initStatusIconObserver, 500);
    }
  }

  // Start status icon functionality
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initStatusIconObserver);
  } else {
    initStatusIconObserver();
  }

  // Improved toast notification system with queue
  function showToast(message, options = {}) {
    // Default options
    const {
      type = "info", // 'info', 'success', 'error', 'warning'
      duration = 2000,
      position = "bottom-right",
    } = options;

    // Add to queue
    toastQueue.push({ message, type, duration, position });

    // If no toast is active, show the next one
    if (!isToastActive) {
      processToastQueue();
    }
  }

  function processToastQueue() {
    if (toastQueue.length === 0) {
      isToastActive = false;
      return;
    }

    isToastActive = true;
    const { message, type, duration, position } = toastQueue.shift();

    // Color mapping
    const colors = {
      info: "#2196F3",
      success: "#4CAF50",
      error: "#F44336",
      warning: "#FFC107",
    };

    // Remove current toast if exists
    if (currentToast) {
      clearTimeout(toastHideTimeout);
      currentToast.remove();
      currentToast = null;
    }

    // Create new toast element
    currentToast = document.createElement("div");

    // Simple notification style for copy feedback
    if (type === "success" && message === "Copié !") {
      currentToast.textContent = message;
      Object.assign(currentToast.style, {
        backgroundColor: colors.success,
        padding: "12px 24px",
        borderRadius: "8px",
        boxShadow: "0 2px 10px rgba(0,0,0,0.2)",
      });
    }
    // Detailed notification style for other messages
    else {
      currentToast.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="${colors[type]}" viewBox="0 0 24 24">
            <path d="M12 2a10 10 0 1 0 10 10A10.011 10.011 0 0 0 12 2zm-.25 5h.5a.75.75 0 0 1 .75.75v5.5a.75.75 0 0 1-1.5 0V7.75A.75.75 0 0 1 11.75 7zm.75 10a1.25 1.25 0 1 1 1.25-1.25A1.252 1.252 0 0 1 12.5 17z"/>
          </svg>
          <div style="flex:1;font-weight:500;line-height:1.4;">${message}</div>
        </div>
      `;
      Object.assign(currentToast.style, {
        background: "rgba(33,33,33,0.85)",
        padding: "12px 16px",
        borderRadius: "10px",
        backdropFilter: "blur(5px)",
        maxWidth: "320px",
        wordBreak: "break-word",
      });
    }

    // Common styles
    Object.assign(currentToast.style, {
      position: "fixed",
      color: "#FFF",
      fontFamily: "Inter, sans-serif",
      fontSize: "14px",
      lineHeight: "1.5",
      opacity: "0",
      transition: "opacity 0.3s ease, transform 0.3s ease",
      zIndex: "10000",
      transform: "translateY(20px)",
    });

    // Position styles
    switch (position) {
      case "top-right":
        Object.assign(currentToast.style, { top: "24px", right: "12px" });
        break;
      case "top-left":
        Object.assign(currentToast.style, { top: "24px", left: "12px" });
        break;
      case "bottom-left":
        Object.assign(currentToast.style, { bottom: "24px", left: "12px" });
        break;
      default: // bottom-right
        Object.assign(currentToast.style, { bottom: "24px", right: "12px" });
    }

    document.body.appendChild(currentToast);

    // Animate in
    requestAnimationFrame(() => {
      if (currentToast) {
        currentToast.style.opacity = "1";
        currentToast.style.transform = "translateY(0)";
      }
    });

    // Auto-dismiss after delay
    toastHideTimeout = setTimeout(() => {
      currentToast.style.opacity = "0";
      setTimeout(() => {
        if (currentToast && document.body.contains(currentToast)) {
          currentToast.remove();
          currentToast = null;
        }
        // Process next toast in queue
        processToastQueue();
      }, 300);
    }, duration);
  }
}

(function () {
  if (!document || !document.body || !(document.body instanceof Node)) return;

  function extractAllColisCodesFromHTML() {
    const nodes = document.querySelectorAll(
      ".js-colis-details-row .card-header div.text-right"
    );
    const codes = [];

    nodes.forEach((node) => {
      const match = node.textContent.match(
        /Colis\s*N°\s*((?:GOF|GMH|GMK|GFS|GTG|GRB)[0-9A-Z]+|\d{6}[0-9A-Z]{6,})/i
      );
      if (match) {
        codes.push(match[1]);
      }
    });

    return codes;
  }

  function saveColisToExtensionStorage() {
    const allColisCodes = extractAllColisCodesFromHTML();
    chrome.storage.local.set({ scannedColisCodes: allColisCodes }, () => {
      console.log(
        "✅ All existing colis saved to scannedColisCodes:",
        allColisCodes
      );
    });
  }

  function waitForColisAndSave() {
    if (!document.body || !(document.body instanceof Node)) return;
    const observer = new MutationObserver((mutations, obs) => {
      const colisNodes = document.querySelectorAll(".js-colis-details-row");
      if (colisNodes.length > 0) {
        obs.disconnect(); // stop observing
        saveColisToExtensionStorage();
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  function setupEnterKeyToCloseModal() {
    document.addEventListener("keydown", function (event) {
      if (event.key === "Enter") {
        const activeModal = document.querySelector(".modal.show"); // or whatever class your modal uses
        if (activeModal) {
          // Option 1: click close button inside modal
          const closeBtn = activeModal.querySelector(".modal-close");
          if (closeBtn) {
            closeBtn.click();
          } else {
            // Option 2: hide modal directly
            activeModal.classList.remove("show");
            activeModal.classList.add("hidden");
          }
        }
      }
    });
  }

  waitForColisAndSave();
  setupEnterKeyToCloseModal();
})();

(function () {
  window.addEventListener("load", () => {
    const path = window.location.pathname.replace(/\/$/, "");

    if (path === "/Hub/TraitementRetour") {
      function showToastWithCopy(colisList) {
        const existingToast = document.getElementById("gof-toast");
        if (existingToast) existingToast.remove();

        const toast = document.createElement("div");
        toast.id = "gof-toast";
        Object.assign(toast.style, {
          position: "fixed",
          bottom: "20px",
          right: "20px",
          background: "#2c3e50",
          color: "#ecf0f1",
          fontFamily: "Arial, sans-serif",
          fontSize: "14px",
          padding: "16px",
          borderRadius: "10px",
          boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
          zIndex: "10000",
          maxWidth: "300px",
          opacity: "0",
          transition: "opacity 0.3s ease",
        });

        toast.innerHTML = `
          <div style="margin-bottom: 10px;">
            <strong style="font-size: 16px; color: #1abc9c;">${colisList.length}</strong> colis <span style="opacity: 0.8;">"Assigné livreur"</span>
          </div>
          <div style="display: flex; gap: 10px;">
            <button id="gof-copy-colis" style="flex:1; padding:8px 10px; background:#3498db; color:white; border:none; border-radius:6px; cursor:pointer; transition: background 0.3s;">Copier</button>
            <button id="gof-dismiss-toast" style="flex:1; padding:8px 10px; background:#7f8c8d; color:white; border:none; border-radius:6px; cursor:pointer; transition: background 0.3s;">Fermer</button>
          </div>
        `;

        document.body.appendChild(toast);

        setTimeout(() => {
          toast.style.opacity = "1";
        }, 10);

        document
          .getElementById("gof-copy-colis")
          .addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(colisList.join("\n"));
              const copyBtn = document.getElementById("gof-copy-colis");
              copyBtn.textContent = "Copié !";
              copyBtn.style.background = "#27ae60";
              setTimeout(() => {
                copyBtn.textContent = "Copier";
                copyBtn.style.background = "#3498db";
              }, 2000);
            } catch (err) {
              console.error("Clipboard error:", err);
              alert("Erreur lors de la copie");
            }
          });

        document
          .getElementById("gof-dismiss-toast")
          .addEventListener("click", () => {
            toast.remove();
          });
      }

      function showEmptyToast() {
        const existingToast = document.getElementById("gof-toast");
        if (existingToast) existingToast.remove();

        const toast = document.createElement("div");
        toast.id = "gof-toast";
        Object.assign(toast.style, {
          position: "fixed",
          bottom: "20px",
          right: "20px",
          background: "#2c3e50",
          color: "#ecf0f1",
          fontFamily: "Arial, sans-serif",
          fontSize: "14px",
          padding: "16px",
          borderRadius: "10px",
          boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
          zIndex: "10000",
          maxWidth: "300px",
          opacity: "0",
          transition: "opacity 0.3s ease",
          textAlign: "center",
        });

        toast.innerHTML = `
          <div style="margin-bottom: 10px; font-size: 16px;">
            Aucun retour <span style="opacity: 0.8;">"Assigné livreur"</span> trouvé
          </div>
          <button id="gof-dismiss-toast" style="padding:8px 10px; background:#7f8c8d; color:white; border:none; border-radius:6px; cursor:pointer; transition: background 0.3s;">Fermer</button>
        `;

        document.body.appendChild(toast);

        setTimeout(() => {
          toast.style.opacity = "1";
        }, 10);

        document
          .getElementById("gof-dismiss-toast")
          .addEventListener("click", () => {
            toast.remove();
          });
      }

      function checkAssignedLivreurAndNotifyOnce() {
        try {
          const table = document.querySelector("table.table");
          if (!table) return;

          const rows = table.querySelectorAll("tbody tr");
          const assignedColis = [];

          rows.forEach((row) => {
            const cells = row.querySelectorAll("td");
            if (cells.length < 6) return;

            const statusCell = cells[5];
            const statusText = (
              statusCell.querySelector(".badge, p, span, div") || statusCell
            ).textContent
              .trim()
              .toLowerCase();

            if (statusText.includes("assigné livreur")) {
              const colisNumber = cells[0].textContent.trim();
              assignedColis.push(colisNumber);
            }
          });

          if (assignedColis.length > 0) {
            showToastWithCopy(assignedColis);
          } else {
            showEmptyToast();
          }
        } catch (e) {
          console.error("[GOF] Error in notification logic", e);
        }
      }

      checkAssignedLivreurAndNotifyOnce();
    } else {
      console.log("Not on /Hub/TraitementRetour page, script skipped.");
    }
  });
})();

// Notification check logic
function checkForNotification() {
  if (notificationCooldown) return;

  const tourneeStates = document.querySelectorAll(".tournee-state");
  let assignCount = 0;
  let refusedFound = false;

  for (const state of tourneeStates) {
    const stateText = state.textContent.trim().toLowerCase();

    if (stateText === "refusé") {
      refusedFound = true;
      break;
    }

    if (!refusedFound && stateText === "assigné livreur") {
      assignCount++;
      if (assignCount >= 3) break;
    }
  }

  const reasonElements = document.querySelectorAll(".text-red.txt-zone-l99");
  let cancellationReason = "Raison non spécifiée";

  for (const el of reasonElements) {
    if (el.textContent.includes("Motif:")) {
      cancellationReason = el.textContent.replace("Motif:", "").trim();
      break;
    }
  }

  let currentMessage = null;

  if (refusedFound) {
    currentMessage = "Attention : Ce colis a été annulé: " + cancellationReason;
  } else if (assignCount === 2) {
    currentMessage =
      "Attention : 2 fois « Assignée Livreur » – veuillez procéder au cachet du colis « 3 tentatives »";
  } else if (assignCount >= 3) {
    currentMessage = `Attention : Assignée Livreur ${assignCount} fois – veuillez procéder à annuler ce colis`;
  }

  // Only show if it's a new message
  if (currentMessage && currentMessage !== lastNotificationMessage) {
    showToast(currentMessage, {
      type: refusedFound ? "error" : assignCount >= 3 ? "error" : "warning",
      duration: 2000,
    });
    lastNotificationMessage = currentMessage;
    notificationCooldown = true;
    setTimeout(() => (notificationCooldown = false), 2000);
  }
}

// Debounce and observe changes
var debouncedCheck = debounce(checkForNotification, 500);
var observer = null;
if (
  document.body &&
  document.body instanceof Node &&
  (window.location.pathname.includes("/Hub/TraitementRetour") ||
    document.querySelector(".tournee-state") ||
    document.getElementById("js-barcode-input"))
) {
  observer = new MutationObserver(debouncedCheck);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: false,
    characterData: false,
  });
}

function debounce(func, wait) {
  let timeout;
  return function () {
    const context = this,
      args = arguments;
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(context, args), wait);
  };
}

function detectCurrentCity() {
  const hubText =
    document.querySelector(".user-top-btn .ml-2")?.textContent || "";
  const normalized = hubText
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();

  if (normalized.includes("FES")) return "fes";
  if (normalized.includes("TANGER")) return "tanger";
  if (normalized.includes("RABAT")) return "rabat";
  if (normalized.includes("MEKNES")) return "meknes";
  return "unknown";
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "detectCity") {
    const city = detectCurrentCity();
    sendResponse({ city });
  }
});

// Add debug logs and improve page detection
function handleExpeditionRequests(request, sender, sendResponse) {
  if (request.action === "collectFullExpeditionData") {
    // Main expedition list page
    if (window.location.pathname.endsWith("/TourneeMM/Expedition")) {
      const expeditions = Array.from(
        document.querySelectorAll(".tournee-card-info")
      ).map((card) => ({
        number: card.querySelector(".tournee-num")?.textContent.trim() || "N/A",
        link: card.href,
        type: card.querySelector(".tournee-type")?.textContent.trim() || "N/A",
        city:
          card.querySelector(".tournee-dist-city")?.textContent.trim() || "N/A",
        status:
          card.querySelector(".tournee-state")?.textContent.trim() || "Unknown",
        pallets:
          card.querySelector(".small.text-dark")?.textContent.trim() || "0",
        timestamp: new Date().toISOString(),
      }));

      sendResponse({ expeditions });
    } else if (
      window.location.pathname.includes(
        "/TourneeMM/Expedition/EditPaletteWithColis"
      )
    ) {
      // Debug container element
      const container = document.getElementById("js-colis-list-info");

      // Initial element check
      const initialElements = document.querySelectorAll(
        ".js-colis-details-row"
      );

      const observer = new MutationObserver((mutations) => {
        const currentElements = document.querySelectorAll(
          ".js-colis-details-row"
        );

        if (currentElements.length > 0) {
          processColisElements(currentElements);
          observer.disconnect();
        }
      });

      const targetContainer = container || document.body;
      if (targetContainer && targetContainer instanceof Node) {
        observer.observe(targetContainer, {
          childList: true,
          subtree: true,
        });
      }

      function processColisElements(elements) {
        const colisList = Array.from(elements).map((colis) => {
          // Debug numcolis extraction
          const numcolisElement = colis.querySelector("[data-numcolis]");
          const numColis = numcolisElement?.dataset.numcolis;

          // Debug text content extraction
          const numberElement = colis.querySelector(".text-green");
          const displayedNumber = numberElement?.textContent
            ?.replace("Colis N°", "")
            ?.trim();

          // Debug zone extraction
          const zoneElement = colis.querySelector(".card-body div");
          const zoneText = zoneElement?.textContent;
          const zone = zoneText?.split("Zone :")[1]?.trim();

          return {
            number: numColis || displayedNumber || "N/A",
            zone: zone || "N/A",
            timestamp: new Date().toISOString(),
          };
        });

        sendResponse({ colisList });
      }

      // Immediate check
      if (initialElements.length > 0) {
        processColisElements(initialElements);
      }

      // Fallback timeout
      setTimeout(() => {
        const finalElements = document.querySelectorAll(
          ".js-colis-details-row"
        );

        if (finalElements.length > 0) {
          processColisElements(finalElements);
        } else {
          console.warn("No colis elements found after timeout");
          sendResponse({ colisList: [] });
        }
        observer.disconnect();
      }, 5000);
    }
    // Expedition detail page
    else if (window.location.pathname.includes("/TourneeMM/Expedition/Edit")) {
      // Tournee Number (with enhanced selector)
      const tourneeInput = document.querySelector(
        'input[type="text"][readonly]:not([placeholder])'
      );
      const tourneeNumber = tourneeInput?.value || "N/A";

      // Plomb Number (hardcoded as per requirement)
      const plombNumber = "1230";

      // Palettes
      const palettes = Array.from(
        document.querySelectorAll(".js-palette-details-row")
      ).map((palette) => ({
        number:
          palette
            .querySelector(".text-green")
            ?.textContent.replace("Palette N°", "")
            .trim() || "N/A",
        link: palette.href,
        colisCount:
          parseInt(
            palette
              .querySelector(".card-body  .p-3")
              ?.textContent.replace("Colis :", "")
              .trim()
          ) || 0,
      }));
      sendResponse({ tourneeNumber, plombNumber, palettes });
    }
  }
}

chrome.runtime.onMessage.addListener(handleExpeditionRequests);

// --- Start Caissier History & Snapshot Module ---
function isCaissierPage() {
  const path = window.location.pathname.toLowerCase();
  return (
    path.includes("/caissier/caissier") &&
    !path.includes("/traitementlivreuxexcute") &&
    !path.includes("/traitementlivreurexcute")
  );
}

function getCaissierDateFilter() {
  const selectors = [
    "input[name='dateFilter']",
    "input#dateFilter",
    "input[name*='date' i]",
    "input#Date",
    "input[type='date']",
  ];
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && el.value && parseIsoDateOrNull(el.value)) {
      return el.value.trim();
    }
  }
  try {
    const qs = new URLSearchParams(window.location.search || "");
    const uDate = qs.get("dateFilter") || qs.get("date") || qs.get("Date");
    if (uDate && parseIsoDateOrNull(uDate)) {
      return uDate.trim();
    }
  } catch (_) {}
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const d = String(today.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getTourneeIdFromStr(str) {
  if (!str || typeof str !== "string") return null;
  const m = str.match(/(?:TournneId|TourneeId|tourneeId|tournneId)=(\d+)/i);
  if (m && m[1]) return m[1];
  const mAlt = str.match(/TourneeEncaisement[^\d]*?(\d{4,})/i);
  if (mAlt && mAlt[1]) return mAlt[1];
  return null;
}

function extractTourneeIdFromCard(card) {
  if (!card) return null;
  const links = Array.from(card.querySelectorAll("a, button, [onclick], [data-href], [data-url], [data-tourneeid], [data-tournneid]"));
  for (const el of links) {
    const tid =
      el.getAttribute("data-tourneeid") ||
      el.getAttribute("data-tournneid") ||
      getTourneeIdFromStr(el.getAttribute("href")) ||
      getTourneeIdFromStr(el.href) ||
      getTourneeIdFromStr(el.getAttribute("onclick")) ||
      getTourneeIdFromStr(el.getAttribute("data-href")) ||
      getTourneeIdFromStr(el.getAttribute("data-url"));
    if (tid) return tid;
  }
  return getTourneeIdFromStr(card.outerHTML);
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
    const { gofleet_gemini_api_key = "", gofleet_use_ai_comments = undefined } = await new Promise((res) => {
      chrome.storage.local.get({ gofleet_gemini_api_key: "", gofleet_use_ai_comments: undefined }, res);
    });
    let envGemKey = "";
    try {
      const dbCfg = await sendDbMessage({ action: "dbGetConfig" });
      envGemKey = String(dbCfg?.config?.geminiApiKey || "").trim();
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

function parseDeliveryBoyRow(row) {
  const name =
    row.querySelector(".text-dark-75")?.textContent?.trim() ||
    row.getAttribute("data-livreurname")?.trim() ||
    "N/A";
  const tourneeId = extractTourneeIdFromCard(row);

  let livree = 0;
  let nonLivree = 0;
  let retourRecupere = 0;
  let retourNonRecupere = 0;

  // Cibler spécifiquement les éléments span pour ne pas capturer les conteneurs div parents
  const spans = Array.from(row.querySelectorAll("span"));

  for (const span of spans) {
    const text = span.textContent.replace(/\s+/g, " ").trim().toLowerCase();

    // 1. Non Livrés (ex: "Non livrés", "Non Livrées")
    if (text.includes("non") && (text.includes("livré") || text.includes("livree"))) {
      const prev = span.previousElementSibling?.textContent?.match(/\d+/);
      const next = span.nextElementSibling?.textContent?.match(/\d+/);
      const self = span.textContent?.match(/\d+/);
      const parent = span.parentElement?.textContent?.match(/\d+/);
      nonLivree = prev ? parseInt(prev[0], 10) : next ? parseInt(next[0], 10) : self ? parseInt(self[0], 10) : parent ? parseInt(parent[0], 10) : 0;
    }
    // 2. Livrés (en excluant strictement "non")
    else if (!text.includes("non") && (text === "livrés" || text === "livrées" || text === "livré" || text === "livrée" || text.startsWith("livré"))) {
      const prev = span.previousElementSibling?.textContent?.match(/\d+/);
      const next = span.nextElementSibling?.textContent?.match(/\d+/);
      const self = span.textContent?.match(/\d+/);
      const parent = span.parentElement?.textContent?.match(/\d+/);
      livree = prev ? parseInt(prev[0], 10) : next ? parseInt(next[0], 10) : self ? parseInt(self[0], 10) : parent ? parseInt(parent[0], 10) : 0;
    }
    // 3. Non Récupérés (ex: "Non Récupérés")
    else if (text.includes("non") && (text.includes("récupéré") || text.includes("recupere"))) {
      const prev = span.previousElementSibling?.textContent?.match(/\d+/);
      const next = span.nextElementSibling?.textContent?.match(/\d+/);
      const self = span.textContent?.match(/\d+/);
      const parent = span.parentElement?.textContent?.match(/\d+/);
      retourNonRecupere = prev ? parseInt(prev[0], 10) : next ? parseInt(next[0], 10) : self ? parseInt(self[0], 10) : parent ? parseInt(parent[0], 10) : 0;
    }
    // 4. Retours récupérés (en excluant strictement "non")
    else if (!text.includes("non") && (text.includes("récupéré") || text.includes("recupere"))) {
      const prev = span.previousElementSibling?.textContent?.match(/\d+/);
      const next = span.nextElementSibling?.textContent?.match(/\d+/);
      const self = span.textContent?.match(/\d+/);
      const parent = span.parentElement?.textContent?.match(/\d+/);
      retourRecupere = prev ? parseInt(prev[0], 10) : next ? parseInt(next[0], 10) : self ? parseInt(self[0], 10) : parent ? parseInt(parent[0], 10) : 0;
    }
  }

  const totalColis = livree + nonLivree;

  return {
    name,
    tourneeId,
    totalColis,
    livree,
    nonLivree,
    retourRecupere,
    retourNonRecupere,
    timestamp: new Date().toISOString(),
  };
}

function isCardEncaisse(card) {
  if (!card) return false;
  if (card.id === "gofleet-restored-card" || card.classList?.contains("gofleet-history-card-item")) return true;
  const statusLabels = Array.from(card.querySelectorAll("h6.label, .label.label-inline, [class*='label-inline']"))
    .filter((el) => String(el.textContent || "").trim().length > 0);
  if (statusLabels.length === 0) return true;
  return statusLabels.some((el) => {
    const t = String(el.textContent || "").replace(/\s+/g, " ").trim();
    return /\bencaiss[ée]/i.test(t) && !/non[\s-]*encaiss[ée]/i.test(t);
  });
}

function parseRidersFromDOM() {
  const rows = document.querySelectorAll(
    ".js-tournee-info-container:not(#gofleet-restored-card):not(#gofleet-history-cards-wrapper .js-tournee-info-container)"
  );
  const deliveryBoys = [];
  const cardsHtml = [];

  rows.forEach((row) => {
    try {
      if (!isCardEncaisse(row)) return;
      const boy = parseDeliveryBoyRow(row);
      deliveryBoys.push(boy);
      cardsHtml.push(row.outerHTML);
    } catch (e) {
      console.warn("Failed to parse row", e);
    }
  });

  return { deliveryBoys, cardsHtml };
}

function renderRiderCardHtml(boy) {
  return `
    <div class="col-xl-4 col-lg-6 col-md-6 col-sm-12 mb-4 js-tournee-info-container" id="gofleet-restored-card" data-tournee-id="${boy.tourneeId || ""}" data-livreurname="${boy.name || ""}">
      <div class="card card-custom card-stretch gutter-b" style="border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #ebedf2; background: #fff;">
        <div class="card-body pt-5 pb-5">
          <div class="d-flex align-items-center mb-3">
            <div class="symbol symbol-40 symbol-light-primary mr-3" style="width: 42px; height: 42px; border-radius: 10px; background: #e1f0ff; display: flex; align-items: center; justify-content: center; font-size: 18px; margin-right: 12px;">
              🛵
            </div>
            <div class="d-flex flex-column flex-grow-1">
              <span class="text-dark-75 font-weight-bolder font-size-h6" style="font-weight: 700; color: #181c32; font-size: 15px;">
                ${boy.name}
              </span>
              <span class="text-muted font-size-sm" style="font-size: 12px; color: #7e8299;">Total colis : <strong style="color: #3f4254;">${boy.totalColis}</strong></span>
            </div>
          </div>
          <div class="separator separator-dashed my-3" style="border-bottom: 1px dashed #ebedf2; margin: 10px 0;"></div>
          <div class="d-flex justify-content-between align-items-center mb-2" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span class="text-muted font-weight-bold" style="color: #7e8299; font-weight: 600;">Livrées :</span>
            <span class="text-success font-weight-bold" style="font-size:25px; color: #1bc5bd !important; font-weight: 700;">${boy.livree}</span>
          </div>
          <div class="d-flex justify-content-between align-items-center mb-2" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span class="text-muted font-weight-bold" style="color: #7e8299; font-weight: 600;">Non Livrées :</span>
            <span class="font-weight-bold" style="font-size:25px; color: #D70073 !important; font-weight: 700;">${boy.nonLivree}</span>
          </div>
          <div class="separator separator-dashed my-2" style="border-bottom: 1px dashed #ebedf2; margin: 8px 0;"></div>
          <div class="d-flex justify-content-between align-items-center font-size-sm" style="display: flex; justify-content: space-between; align-items: center; font-size: 13px;">
            <span class="font-weight-bold" style="color: #3f4254; font-weight: 600;">Retours récupérés :</span>
            <span class="text-success font-weight-bold" style="font-size:13px; color: #1bc5bd !important; font-weight: 700;">${boy.retourRecupere}</span>
          </div>
          <div class="d-flex justify-content-between align-items-center font-size-sm mt-1" style="display: flex; justify-content: space-between; align-items: center; font-size: 13px; margin-top: 4px;">
            <span class="font-weight-500" style="color: #7e8299;">Non Récupérés :</span>
            <span class="text-danger font-weight-bold" style="font-size:13px; color: #f64e60 !important; font-weight: 700;">${boy.retourNonRecupere}</span>
          </div>
        </div>
      </div>
    </div>
  `;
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

async function getSavedNonDeliveredForDate(targetDateStr = null) {
  const targetIso = toIsoDateStr(targetDateStr);
  const res = await new Promise((resolve) => {
    chrome.storage.local.get(
      {
        gofleet_non_delivered_history: {},
        gofleet_non_delivered_by_rider: {},
        caissier_history: {},
      },
      resolve
    );
  });
  const historyMap = res.gofleet_non_delivered_history || {};
  const rawDayHist = historyMap[targetIso] || {};
  const byRider = res.gofleet_non_delivered_by_rider || {};
  const caissierDay = (res.caissier_history || {})[targetIso]?.deliveryBoys || [];

  const normK = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const knownTourneeIds = new Set(
    caissierDay.map((b) => b?.tourneeId && String(b.tourneeId).trim()).filter((id) => id && id !== "N/A")
  );
  const tourneeByRiderName = new Map();
  caissierDay.forEach((b) => {
    if (b?.name && b?.tourneeId && String(b.tourneeId) !== "N/A") {
      tourneeByRiderName.set(normK(b.name), String(b.tourneeId).trim());
    }
  });

  const merged = {};
  const tryAccept = (k, v, fromTargetHist) => {
    if (!v || typeof v !== "object") return;
    const expectedTid = tourneeByRiderName.get(normK(v.livreur || k)) || null;
    if (!isNonDeliveredEntryForDate(v, targetIso, expectedTid, fromTargetHist, knownTourneeIds)) {
      return;
    }
    const cleanParcels = filterParcelsForDayAndTournee(v.parcels || [], targetIso, v.tourneeId || expectedTid);
    if (Array.isArray(v.parcels) && v.parcels.length > 0 && cleanParcels.length === 0) {
      return;
    }
    merged[k] = { ...v, parcels: cleanParcels };
  };

  Object.entries(rawDayHist).forEach(([k, v]) => tryAccept(k, v, true));
  Object.entries(byRider).forEach(([k, v]) => {
    if (!merged[k]) tryAccept(k, v, false);
  });
  return merged;
}

async function buildDeliveryExcelWorkbook(customData = null, targetDateStr = null) {
  let deliveryBoys = customData;
  let effectiveDateStr = targetDateStr;
  const targetIso = toIsoDateStr(effectiveDateStr);
  const stored = await new Promise((resolve) => {
    chrome.storage.local.get(
      {
        deliveryBoys: [],
        deliveryBoysDate: "",
        caissier_history: {},
        gofleet_non_delivered_by_rider: {},
        gofleet_non_delivered_history: {},
      },
      resolve
    );
  });
  if (!deliveryBoys || !deliveryBoys.length) {
    const histDeliveryBoys = (stored.caissier_history || {})[targetIso]?.deliveryBoys;
    if (histDeliveryBoys && histDeliveryBoys.length > 0) {
      deliveryBoys = histDeliveryBoys;
    } else if (stored.deliveryBoys && stored.deliveryBoys.length > 0) {
      const storedDateIso = parseIsoDateOrNull(stored.deliveryBoysDate);
      if (!effectiveDateStr && storedDateIso) {
        effectiveDateStr = storedDateIso;
        deliveryBoys = stored.deliveryBoys;
      } else if (!storedDateIso || storedDateIso === targetIso) {
        deliveryBoys = stored.deliveryBoys;
      } else {
        deliveryBoys = [];
      }
    }
  }
  if (!deliveryBoys || !deliveryBoys.length) {
    alert(`Aucune donnée de livreur disponible pour l'export (${targetIso}).`);
    return false;
  }

  const { dayName, dateFormatted, dayFull, dateIso } = getDayAndFormattedDateFr(effectiveDateStr);

  if (typeof XlsxPopulate === "undefined") {
    downloadQuickExcel(deliveryBoys, dateIso);
    return true;
  }

  const histMap = (stored.gofleet_non_delivered_history || {})[dateIso] || {};
  const byRiderMap = stored.gofleet_non_delivered_by_rider || {};
  const normalizeRiderKey = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const knownTourneeIds = new Set(
    deliveryBoys.map((b) => b?.tourneeId && String(b.tourneeId).trim()).filter((id) => id && id !== "N/A")
  );
  const tourneeByRiderName = new Map();
  deliveryBoys.forEach((b) => {
    if (b?.name && b?.tourneeId && String(b.tourneeId) !== "N/A") {
      tourneeByRiderName.set(normalizeRiderKey(b.name), String(b.tourneeId).trim());
    }
  });

  const nonDeliveredByRider = new Map();
  const nonDeliveredByTournee = new Map();
  const registerEntry = (k, v, fromHist) => {
    const expectedTid = tourneeByRiderName.get(normalizeRiderKey(v?.livreur || k)) || null;
    if (!isNonDeliveredEntryForDate(v, dateIso, expectedTid, fromHist, knownTourneeIds)) return;
    const cleanParcels = filterParcelsForDayAndTournee(v.parcels || [], dateIso, v.tourneeId || expectedTid);
    if (Array.isArray(v.parcels) && v.parcels.length > 0 && cleanParcels.length === 0) return;
    const cleanEntry = { ...v, parcels: cleanParcels, __fromDateHistory: fromHist };
    const rKey = normalizeRiderKey(v.livreur || k);
    if (!nonDeliveredByRider.has(rKey) || fromHist) nonDeliveredByRider.set(rKey, cleanEntry);
    if (v.tourneeId && v.tourneeId !== "N/A" && (!nonDeliveredByTournee.has(String(v.tourneeId)) || fromHist)) {
      nonDeliveredByTournee.set(String(v.tourneeId), cleanEntry);
    }
  };
  Object.entries(byRiderMap).forEach(([k, v]) => registerEntry(k, v, false));
  Object.entries(histMap).forEach(([k, v]) => registerEntry(k, v, true));

  const wb = await XlsxPopulate.fromBlankAsync();
  const ws = wb.sheet(0);
  ws.name(`SYNTHESE_${dateIso}`);
  ws.gridLinesVisible(true);

  const colWidths = { A: 6, B: 22, C: 28, D: 15, E: 15, F: 15, G: 18, H: 19, I: 21, J: 24 };
  for (const [col, w] of Object.entries(colWidths)) {
    ws.column(col).width(w);
  }

  ws.row(1).height(38);
  ws.range("A1:J1").merged(true).value("MARJANE MALL • SUIVI QUOTIDIEN DE LIVRAISON & CONTRÔLE DE CAISSE")
    .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 14, fontFamily: "Segoe UI", horizontalAlignment: "center", verticalAlignment: "center" });

  ws.row(2).height(20);
  ws.range("A2:J2").merged(true).value(
    `📅 Jour d'activité : ${dayFull} | 🛵 ${deliveryBoys.length} livreur(s) actif(s) | Export mis à jour automatiquement via GoFleet Enhancer`
  ).style({ fill: "1E293B", fontColor: "94A3B8", italic: true, fontSize: 9.5, fontFamily: "Segoe UI", horizontalAlignment: "center", verticalAlignment: "center" });

  ws.row(3).height(8);
  ws.row(4).height(22);
  ws.row(5).height(22);
  ws.row(6).height(22);

  const startRow = 9;
  const endRow = startRow + deliveryBoys.length - 1;

  function styleCard(colStart, colEnd, title, titleFill, titleColor, formulaOrVal, valColor, borderColor, isPct = false, isDate = false, isBig = false) {
    const titleTarget = colStart === colEnd
      ? ws.cell(colStart + "4")
      : ws.range(colStart + "4:" + colEnd + "4").merged(true);
    titleTarget.value(title)
      .style({
        fill: titleFill, fontColor: titleColor, bold: true, fontSize: isBig ? 10.5 : 8.5, fontFamily: "Segoe UI",
        horizontalAlignment: "center", verticalAlignment: "center",
        topBorder: isBig ? "medium" : "thin", leftBorder: isBig ? "medium" : "thin", rightBorder: isBig ? "medium" : "thin", bottomBorder: "none",
        borderColor: borderColor
      });
    const valRange = ws.range(colStart + "5:" + colEnd + "6").merged(true);
    if (typeof formulaOrVal === "string" && (formulaOrVal.startsWith("=") || formulaOrVal.includes("("))) {
      valRange.formula(formulaOrVal.startsWith("=") ? formulaOrVal.slice(1) : formulaOrVal);
    } else {
      valRange.value(formulaOrVal);
    }
    valRange.style({
      fill: "FFFFFF", fontColor: valColor, bold: true, fontSize: isBig ? 22 : (isDate ? 11 : 16), fontFamily: "Segoe UI",
      horizontalAlignment: "center", verticalAlignment: "center",
      bottomBorder: isBig ? "medium" : "thin", leftBorder: isBig ? "medium" : "thin", rightBorder: isBig ? "medium" : "thin", topBorder: "none",
      borderColor: borderColor,
      numberFormat: isDate ? "dddd dd/mm/yyyy" : (isPct ? "0.0%" : "#,##0")
    });
  }

  styleCard("A", "B", "📅 JOUR DE L'EXPORT", "F1F5F9", "334155", dayFull, "0F172A", "CBD5E1", false, true, false);
  styleCard("C", "D", "📦 TOTAL COLIS ASSIGNÉS", "F1F5F9", "475569", `SUM(D${startRow}:D${endRow})`, "0F172A", "CBD5E1", false, false, false);
  styleCard("E", "F", "✅ TOTAL COLIS LIVRÉS", "ECFDF5", "065F46", `SUM(E${startRow}:E${endRow})`, "059669", "A7F3D0", false, false, false);
  styleCard("G", "G", "⏸️ COLIS AJOURNÉ", "FFFBEB", "B45309", `SUM(F${startRow}:F${endRow})`, "D97706", "FDE68A", false, false, false);
  styleCard("H", "H", "❌ COLIS ANNULÉ", "FFF1F2", "9F1239", `SUM(G${startRow}:G${endRow})`, "E11D48", "FECDD3", false, false, false);
  styleCard("I", "J", "🎯 TAUX LIVRAISON GLOBAL", "EFF6FF", "1E40AF", "IF(C5>0, E5/C5, 0)", "2563EB", "2563EB", true, false, true);

  ws.row(7).height(10);
  ws.row(8).height(28);
  const headers = [
    { col: "A", text: "N°" },
    { col: "B", text: "Date / Jour" },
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
      fill: "1E293B", fontColor: "FFFFFF", bold: true, fontSize: 9.5, fontFamily: "Segoe UI",
      horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A"
    });
  });

  const isValidParcelItem = (p) => {
    if (!p) return false;
    const st = String(p.statut || "").toLowerCase();
    const code = String(p.colis || "").trim().toUpperCase();
    if (code.startsWith("RET")) return false;
    return !(
      st.includes("retour") || st.includes("récupér") || st.includes("recupere") ||
      st.includes("reçu hub") || st.includes("recu hub") || st.includes("reçu au hub") || st.includes("recu au hub") ||
      st.includes("affecté") || st.includes("affecte") || st.includes("assigné") ||
      st.includes("assigne") || st.includes("ramassage")
    );
  };

  deliveryBoys.forEach((entry, index) => {
    const r = startRow + index;
    const bg = (index % 2 === 0) ? "FFFFFF" : "F8FAFC";
    const totalC = Number(entry.totalColis) || 0;
    const livC = Number(entry.livree) || 0;
    const nonLivC = Number(entry.nonLivree) || 0;
    const retRec = Number(entry.retourRecupere) || 0;
    const retNonRec = Number(entry.retourNonRecupere) || 0;

    const rawCached =
      (entry.tourneeId && nonDeliveredByTournee.get(String(entry.tourneeId))) ||
      nonDeliveredByRider.get(normalizeRiderKey(entry.name));
    const cachedND =
      rawCached &&
      isNonDeliveredEntryForDate(rawCached, dateIso, entry.tourneeId, !!rawCached.__fromDateHistory, knownTourneeIds)
        ? rawCached
        : null;

    let ajourneC = nonLivC === 0 ? 0 : typeof entry.ajourne === "number" ? entry.ajourne : null;
    let annuleC = nonLivC === 0 ? 0 : typeof entry.annule === "number" ? entry.annule : null;
    const validCachedParcels =
      nonLivC > 0 && cachedND && Array.isArray(cachedND.parcels)
        ? filterParcelsForDayAndTournee(cachedND.parcels, dateIso, entry.tourneeId).filter(isValidParcelItem)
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

    ws.row(r).height(24);
    ws.cell("A" + r).value(index + 1).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
    ws.cell("B" + r).value(dayFull).style({ fill: bg, fontColor: "475569", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
    ws.cell("C" + r).value(entry.name).style({ fill: bg, fontColor: "1E293B", bold: true, horizontalAlignment: "left", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0" });
    ws.cell("D" + r).value(totalC).style({ fill: bg, fontColor: "0F172A", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
    ws.cell("E" + r).value(livC).style({ fill: "F0FDF4", fontColor: "059669", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
    ws.cell("F" + r).value(ajourneC).style({ fill: "FFFBEB", fontColor: "B45309", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
    ws.cell("G" + r).value(annuleC).style({ fill: "FFF1F2", fontColor: "E11D48", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
    ws.cell("H" + r).value(retRec).style({ fill: bg, fontColor: "0D9488", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
    ws.cell("I" + r).value(retNonRec).style({ fill: bg, fontColor: "64748B", horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "#,##0" });
    ws.cell("J" + r).formula(`IF(D${r}>0, E${r}/D${r}, 0)`).style({ fill: bg, fontColor: "2563EB", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "E2E8F0", numberFormat: "0.0%" });
  });

  const totalRow = endRow + 1;
  ws.row(totalRow).height(28);
  ws.range(`A${totalRow}:C${totalRow}`).merged(true).value(`TOTAL GÉNÉRAL (${deliveryBoys.length} livreurs)`)
    .style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, fontSize: 10, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A" });
  ws.cell(`D${totalRow}`).formula(`SUM(D${startRow}:D${endRow})`).style({ fill: "0F172A", fontColor: "FFFFFF", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
  ws.cell(`E${totalRow}`).formula(`SUM(E${startRow}:E${endRow})`).style({ fill: "0F172A", fontColor: "34D399", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
  ws.cell(`F${totalRow}`).formula(`SUM(F${startRow}:F${endRow})`).style({ fill: "0F172A", fontColor: "FBBF24", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
  ws.cell(`G${totalRow}`).formula(`SUM(G${startRow}:G${endRow})`).style({ fill: "0F172A", fontColor: "F87171", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
  ws.cell(`H${totalRow}`).formula(`SUM(H${startRow}:H${endRow})`).style({ fill: "0F172A", fontColor: "2DD4BF", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
  ws.cell(`I${totalRow}`).formula(`SUM(I${startRow}:I${endRow})`).style({ fill: "0F172A", fontColor: "CBD5E1", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "#,##0" });
  ws.cell(`J${totalRow}`).formula(`IF(D${totalRow}>0, E${totalRow}/D${totalRow}, 0)`).style({ fill: "0F172A", fontColor: "60A5FA", bold: true, horizontalAlignment: "center", verticalAlignment: "center", border: "thin", borderColor: "0F172A", numberFormat: "0.0%" });

  const blob = await wb.outputAsync("blob");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `EXPORT_LIVREURS_${dayName.toUpperCase()}_${dateIso}.xlsx`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
  return true;
}

function downloadQuickExcel(deliveryBoys, dateStr) {
  let table = `<table border="1">
    <tr style="background:#4A6CF7;color:white;font-weight:bold;">
      <th>Livreur</th><th>Total Colis</th><th>Livrées</th><th>Non Livrées</th><th>Retours Récupérés</th><th>Retours Non Récupérés</th>
    </tr>`;
  let tot = 0, liv = 0, nliv = 0, ret = 0, nret = 0;
  deliveryBoys.forEach((d) => {
    tot += Number(d.totalColis) || 0;
    liv += Number(d.livree) || 0;
    nliv += Number(d.nonLivree) || 0;
    ret += Number(d.retourRecupere) || 0;
    nret += Number(d.retourNonRecupere) || 0;
    table += `<tr>
      <td>${d.name}</td><td>${d.totalColis}</td><td>${d.livree}</td><td>${d.nonLivree}</td><td>${d.retourRecupere}</td><td>${d.retourNonRecupere}</td>
    </tr>`;
  });
  table += `<tr style="font-weight:bold;background:#f2f2f2;">
    <td>TOTAL</td><td>${tot}</td><td>${liv}</td><td>${nliv}</td><td>${ret}</td><td>${nret}</td>
  </tr></table>`;

  const blob = new Blob([`\uFEFF${table}`], {
    type: "application/vnd.ms-excel;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `EXPORT_LIVREUR_${dateStr}.xls`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 100);
}

function findTourneeMountPoint() {
  const existingRows = document.querySelectorAll(
    ".js-tournee-info-container:not(#gofleet-restored-card)"
  );
  if (existingRows.length > 0) {
    return existingRows[0].parentElement;
  }

  let mount = document.getElementById("gofleet-tournee-mount");
  if (mount) return mount;

  // 1. Try to find the filter card/container containing the date input or search input
  const dateInput = document.querySelector(
    "input[name='dateFilter'], input#dateFilter, input[type='date']"
  );
  const searchInput = document.querySelector(
    "input[placeholder*='Cherch'], input[name*='search'], input[type='search']"
  );
  const filterEl = dateInput || searchInput;
  if (filterEl) {
    const filterCard = filterEl.closest(".card, .card-custom, form, .row");
    if (filterCard && filterCard.parentElement) {
      mount = document.createElement("div");
      mount.id = "gofleet-tournee-mount";
      mount.className = "w-100 mt-4";
      filterCard.insertAdjacentElement("afterend", mount);
      return mount;
    }
  }

  // 2. Try form
  const form = document.querySelector(
    "form[action*='/Caissier/Caissier'], form"
  );
  if (form) {
    const card = form.closest(".card") || form;
    if (card && card.parentElement) {
      mount = document.createElement("div");
      mount.id = "gofleet-tournee-mount";
      mount.className = "w-100 mt-4";
      card.insertAdjacentElement("afterend", mount);
      return mount;
    }
  }

  // 3. Main content container (BEFORE footer)
  const footer = document.querySelector("#kt_footer, .footer, footer");
  const mainContent = document.querySelector(
    "#kt_content .container, #kt_content .container-fluid, .content .container, .content, #kt_content"
  );

  mount = document.createElement("div");
  mount.id = "gofleet-tournee-mount";
  mount.className = "w-100 mt-4";

  if (mainContent) {
    mainContent.appendChild(mount);
  } else if (footer && footer.parentElement) {
    footer.parentElement.insertBefore(mount, footer);
  } else {
    document.body.appendChild(mount);
  }
  return mount;
}

function showAutoSaveBadge(count, dateStr) {
  let badge = document.getElementById("gofleet-auto-save-badge");
  if (!badge) {
    badge = document.createElement("div");
    badge.id = "gofleet-auto-save-badge";
    badge.style.cssText = `
      position: fixed;
      bottom: 24px;
      right: 24px;
      background: linear-gradient(135deg, #1bc5bd 0%, #0bb7af 100%);
      color: white;
      padding: 10px 20px;
      border-radius: 30px;
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 4px 15px rgba(27, 197, 189, 0.4);
      z-index: 99999;
      display: flex;
      align-items: center;
      gap: 8px;
      transition: opacity 0.5s ease, transform 0.5s ease;
    `;
    document.body.appendChild(badge);
  }
  badge.innerHTML = `✅ GoFleet : <strong>${count} livreur(s)</strong> archivé(s) (${dateStr})`;
  setTimeout(() => {
    if (badge) {
      badge.style.opacity = "0";
      badge.style.transform = "translateY(10px)";
      setTimeout(() => badge.remove(), 500);
    }
  }, 4500);
}

function restoreRidersOnPage(saved) {
  const mount = findTourneeMountPoint();
  if (!mount) return;

  // Scoped styles to enforce 100% full-width cards and clean vertical layout
  const styleId = "gofleet-history-styles";
  if (!document.getElementById(styleId)) {
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      #gofleet-tournee-mount {
        width: 100% !important;
        margin-top: 15px !important;
        margin-bottom: 30px !important;
        display: block !important;
      }
      #gofleet-history-cards-wrapper {
        display: flex !important;
        flex-direction: column !important;
        gap: 14px !important;
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      #gofleet-history-cards-wrapper .gofleet-history-card-item {
        width: 100% !important;
        max-width: 100% !important;
        display: block !important;
        clear: both !important;
        box-sizing: border-box !important;
      }
      #gofleet-history-cards-wrapper .js-tournee-info-container {
        width: 100% !important;
        max-width: 100% !important;
        display: block !important;
        margin-left: 0 !important;
        margin-right: 0 !important;
        margin-bottom: 0 !important;
        box-sizing: border-box !important;
      }
      #gofleet-history-cards-wrapper .js-tournee-info-container > * {
        box-sizing: border-box !important;
      }
    `;
    document.head.appendChild(style);
  }

  document.getElementById("gofleet-history-banner")?.remove();
  document.getElementById("gofleet-history-cards-wrapper")?.remove();
  document.getElementById("gofleet-history-notice")?.remove();

  const banner = document.createElement("div");
  banner.id = "gofleet-history-banner";
  banner.style.cssText = `
    width: 100%;
    background: linear-gradient(135deg, #1e3c72 0%, #2a5298 100%);
    color: white;
    padding: 14px 22px;
    border-radius: 12px;
    margin-bottom: 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 12px;
    box-shadow: 0 4px 15px rgba(30, 60, 114, 0.25);
    font-family: inherit;
    box-sizing: border-box;
    z-index: 10;
  `;

  banner.innerHTML = `
    <div style="display: flex; align-items: center; gap: 14px;">
      <span style="font-size: 26px;">📦</span>
      <div>
        <div style="font-weight: 700; font-size: 15px; letter-spacing: 0.3px;">
          Historique GoFleet Enhancer restauré${saved?.fromCloud ? " (☁️ Base Supabase)" : ""}
        </div>
        <div style="font-size: 13px; opacity: 0.9; margin-top: 2px;">
          Date : <strong>${saved.date}</strong> &nbsp;•&nbsp; <strong>${saved.deliveryBoys.length} livreur(s)</strong> sauvegardé(s)
        </div>
      </div>
    </div>
    <div id="gofleet-banner-actions" style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;"></div>
  `;

  const cardsWrapper = document.createElement("div");
  cardsWrapper.id = "gofleet-history-cards-wrapper";

  if (saved.cardsHtml && saved.cardsHtml.length > 0) {
    cardsWrapper.innerHTML = saved.cardsHtml
      .map(
        (html) => `<div class="gofleet-history-card-item">${html}</div>`
      )
      .join("");
  } else {
    cardsWrapper.innerHTML = `
      <div class="row w-100 m-0">
        ${saved.deliveryBoys.map((boy) => renderRiderCardHtml(boy)).join("")}
      </div>
    `;
  }

  mount.appendChild(banner);
  mount.appendChild(cardsWrapper);

  chrome.storage.local.set({ deliveryBoys: saved.deliveryBoys, deliveryBoysDate: toIsoDateStr(saved.date) });

  if (typeof mountCaissierExportButton === "function") {
    mountCaissierExportButton();
  }
}

function showEmptyHistoryNotice(dateStr) {
  const mount = findTourneeMountPoint();
  if (!mount) return;

  document.getElementById("gofleet-history-banner")?.remove();
  document.getElementById("gofleet-history-cards-wrapper")?.remove();
  document.getElementById("gofleet-history-notice")?.remove();

  const notice = document.createElement("div");
  notice.id = "gofleet-history-notice";
  notice.style.cssText = `
    width: 100%;
    background: #fff8dd;
    color: #b58105;
    border: 1px solid #ffeeba;
    padding: 16px 20px;
    border-radius: 12px;
    margin-top: 15px;
    margin-bottom: 20px;
    display: flex;
    align-items: flex-start;
    gap: 14px;
    font-size: 13.5px;
    box-sizing: border-box;
  `;
  notice.innerHTML = `
    <span style="font-size: 24px; line-height: 1;">ℹ️</span>
    <div>
      <div style="font-weight: 700; font-size: 14.5px; margin-bottom: 4px;">
        Aucune donnée archivée pour le ${dateStr}
      </div>
      <div>
        Le serveur TMS n'affiche pas les tournées déjà clôturées pour cette date.<br/>
        GoFleet Enhancer enregistre automatiquement les données chaque jour dès que vous ouvrez la page pendant la tournée.
      </div>
    </div>
  `;
  mount.appendChild(notice);
}

var caissierProcessedDate = null;
var caissierDbFetchedDates = new Set();
var caissierDbPendingDates = new Set();
var dbSyncSignatureMap = new Map();
var caissierTransitionHoldUntil = 0;
var caissierBgFetchInFlight = new Set();
var caissierBgDoneSig = new Map();
var caissierObserverTimer = null;

function sendDbMessage(payload) {
  return new Promise((resolve) => {
    try {
      if (!chrome?.runtime?.sendMessage) return resolve(null);
      chrome.runtime.sendMessage(payload, (resp) => {
        if (chrome.runtime?.lastError) return resolve(null);
        resolve(resp || null);
      });
    } catch (_) {
      resolve(null);
    }
  });
}

const LOCKED_HUB_CFG =
  (typeof self !== "undefined" && self.GOFLEET_HUB_CONFIG) ||
  (typeof window !== "undefined" && window.GOFLEET_HUB_CONFIG) || {
    city: "mohammedia",
    prefix: "GMH",
    otherCity: "casablanca",
    otherPrefix: "GOF",
    folder: "mohammedia",
    label: "Mohammedia (GMH)",
    shortBadge: "GMH · Mohammedia",
  };

function isParcelAllowedForHub(code, hubCfg = LOCKED_HUB_CFG) {
  if (!code || typeof code !== "string") return false;
  const clean = code.trim().toUpperCase();
  const activePrefix = String(hubCfg?.prefix || "GMH").toUpperCase();
  if (clean.startsWith(activePrefix)) return true;
  const foreignPrefixes = ["GOF", "GMH", "GMK", "GFS", "GTG", "GRB"].filter((p) => p !== activePrefix);
  if (foreignPrefixes.some((p) => clean.startsWith(p))) return false;
  if (/^G[A-Z]{2}\d/i.test(clean)) return false;
  return true;
}

const GO_HUB_CONFIG = {
  mohammedia: { key: "mohammedia", prefix: "GMH", label: "Mohammedia (GMH)" },
  casablanca: { key: "casablanca", prefix: "GOF", label: "Casablanca (GOF)" },
};

function normalizeGoCity(raw, fallback = "") {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "casablanca" || s === "casa" || s === "gof") return "casablanca";
  if (s === "mohammedia" || s === "mh" || s === "gmh") return "mohammedia";
  return fallback;
}

function detectCityFromParcelsList(parcelsOrMap, fallback = "") {
  const list = [];
  if (Array.isArray(parcelsOrMap)) {
    list.push(...parcelsOrMap);
  } else if (parcelsOrMap && typeof parcelsOrMap === "object") {
    Object.values(parcelsOrMap).forEach((entry) => {
      if (entry && Array.isArray(entry.parcels)) list.push(...entry.parcels);
    });
  }
  let gofCount = 0;
  let gmhCount = 0;
  for (const p of list) {
    const code = String(p?.colis || p || "").trim().toUpperCase();
    if (!code) continue;
    if (code.startsWith("GOF")) gofCount++;
    else if (code.startsWith("GMH")) gmhCount++;
  }
  if (gofCount > 0 && gmhCount === 0) return "casablanca";
  if (gmhCount > 0 && gofCount === 0) return "mohammedia";
  if (gofCount > gmhCount) return "casablanca";
  if (gmhCount > gofCount) return "mohammedia";
  return fallback;
}

function detectCityFromPageDom(root = document) {
  if (!root || typeof root.querySelectorAll !== "function") return "";
  try {
    // 1. Check explicit parcel prefixes present on the page (most reliable signal)
    const bodyText = String(root.body?.innerText || root.body?.textContent || "");
    const gmhMatches = bodyText.match(/\bGMH[0-9A-Z]{5,}\b/gi);
    const gofMatches = bodyText.match(/\bGOF[0-9A-Z]{5,}\b/gi);
    const gmhN = gmhMatches ? gmhMatches.length : 0;
    const gofN = gofMatches ? gofMatches.length : 0;
    if (gofN > 0 && gmhN === 0) return "casablanca";
    if (gmhN > 0 && gofN === 0) return "mohammedia";

    // 2. Check hub/agency header labels (avoid matching full body text where "Hors Casa" might appear)
    const headerNodes = root.querySelectorAll(
      ".user-top-btn, .user-top-btn .ml-2, #kt_header, .subheader, .page-title, .card-header, .tournee-dist-city, .breadcrumb, .topbar, header, nav, .dropdown-menu, [class*='station' i], [class*='agence' i], h1, h2, h3"
    );
    let hubTxt = "";
    for (const el of headerNodes) {
      hubTxt += " " + (el.textContent || "");
    }
    const cleanHub = hubTxt.replace(/\s+/g, " ").toLowerCase();
    const hasMh = /\bmohammedia\b|\bgrand\s+mohammedia\b|\b(?:station|agence|hub)?\s*gmh\b/i.test(cleanHub);
    const hasCasa = /\bcasablanca\b|\bhub\s+casa\b|\bagence\s+casa\b|\b(?:station|agence|hub)?\s*gof\b/i.test(cleanHub) && !/\bhors[\s-]*casa\b/i.test(cleanHub);
    if (hasCasa && !hasMh) return "casablanca";
    if (hasMh && !hasCasa) return "mohammedia";
    if (gofN > gmhN && gofN > 0) return "casablanca";
    if (gmhN > gofN && gmhN > 0) return "mohammedia";
  } catch (_) {}
  return "";
}

const verifiedHubByTourneeKey = new Map();
async function verifyCaissierHubForTournees(deliveryBoys = []) {
  const domCity = detectCityFromPageDom(document);
  if (domCity) return domCity;

  const list = Array.isArray(deliveryBoys) ? deliveryBoys : [];
  const candidates = list
    .map((b) => (b?.tourneeId && b.tourneeId !== "N/A" ? String(b.tourneeId).trim() : ""))
    .filter((id) => /^\d+$/.test(id));
  if (candidates.length === 0) return "";

  for (const tid of candidates) {
    if (verifiedHubByTourneeKey.has(tid)) {
      return verifiedHubByTourneeKey.get(tid);
    }
  }

  for (const tid of candidates.slice(0, 2)) {
    try {
      const url = `https://tms.marjanemall.ma/Caissier/Caissier/TraitementLivreurExcute?TourneeId=${encodeURIComponent(tid)}`;
      const resp = await fetch(url, { credentials: "include" });
      if (!resp || !resp.ok) continue;
      if ((resp.url || "").toLowerCase().includes("/account/login")) continue;
      const html = await resp.text();
      if (!html || typeof html !== "string") continue;
      if (/input[^>]+type=["']password["']/i.test(html)) continue;
      const gmhN = (html.match(/\bGMH[0-9A-Z]{5,}\b/gi) || []).length;
      const gofN = (html.match(/\bGOF[0-9A-Z]{5,}\b/gi) || []).length;
      let detected = "";
      if (gmhN > 0 && gofN === 0) detected = "mohammedia";
      else if (gofN > 0 && gmhN === 0) detected = "casablanca";
      else if (gmhN > gofN) detected = "mohammedia";
      else if (gofN > gmhN) detected = "casablanca";
      if (detected) {
        candidates.forEach((cTid) => verifiedHubByTourneeKey.set(cTid, detected));
        return detected;
      }
    } catch (_) {}
  }
  return "";
}

let lastPersistedAutoCity = "";
function persistDetectedCityIfUnambiguous(city) {
  const norm = normalizeGoCity(city);
  if (!norm || norm === lastPersistedAutoCity) return;
  lastPersistedAutoCity = norm;
  try {
    chrome?.storage?.local?.get({ gofleet_city: "" }, (res) => {
      if (res?.gofleet_city !== norm) {
        chrome?.storage?.local?.set({ gofleet_city: norm });
      }
    });
  } catch (_) {}
}

function syncCaissierDayToDb(dateIso, deliveryBoys, ridersMap = null) {
  if (!dateIso || !Array.isArray(deliveryBoys) || deliveryBoys.length === 0) return;
  const hasNd = ridersMap && typeof ridersMap === "object" && Object.keys(ridersMap).length > 0;
  let cachedTourneeHub = "";
  for (const b of deliveryBoys) {
    const tid = b?.tourneeId && b.tourneeId !== "N/A" ? String(b.tourneeId).trim() : "";
    if (tid && verifiedHubByTourneeKey.has(tid)) {
      cachedTourneeHub = verifiedHubByTourneeKey.get(tid);
      break;
    }
  }
  const detectedForeignCity =
    detectCityFromParcelsList(ridersMap, "") ||
    detectCityFromPageDom(document) ||
    cachedTourneeHub ||
    "";
  if (detectedForeignCity && detectedForeignCity !== LOCKED_HUB_CFG.city) {
    console.warn(
      `[GoFleet ${LOCKED_HUB_CFG.label}] Page ${detectedForeignCity} détectée — synchronisation ignorée pour protéger la séparation des hubs.`
    );
    return;
  }
  const ndSig = hasNd
    ? Object.entries(ridersMap)
        .filter(([, v]) => v && typeof v === "object" && !v.fromCache)
        .map(([k, v]) => [k, v.tourneeId || "", (v.parcels || []).map((p) => `${p.colis}:${p.statut}`).join(",")])
    : null;
  const sig = JSON.stringify({
    city: LOCKED_HUB_CFG.city,
    boys: deliveryBoys.map((b) => [
      b.name,
      b.tourneeId || "",
      b.totalColis || 0,
      b.livree || 0,
      b.nonLivree || 0,
      typeof b.ajourne === "number" ? b.ajourne : null,
      typeof b.annule === "number" ? b.annule : null,
      b.retourRecupere || 0,
      b.retourNonRecupere || 0,
    ]),
    ndSig,
  });
  if (dbSyncSignatureMap.get(`r:${dateIso}`) === sig) return;
  dbSyncSignatureMap.set(`r:${dateIso}`, sig);
  sendDbMessage({
    action: "dbSaveRidersDay",
    dateIso,
    deliveryBoys,
    ...(hasNd ? { ridersMap } : {}),
    city: LOCKED_HUB_CFG.city,
    requireAutoSync: true,
  });
}

function syncNonDeliveredToDb(dateIso, ridersMap) {
  if (!dateIso || !ridersMap || typeof ridersMap !== "object") return;
  const entries = Object.entries(ridersMap).filter(([, v]) => v && typeof v === "object" && !v.fromCache);
  if (entries.length === 0) return;
  const cleanPayload = Object.fromEntries(entries);
  const detectedForeignCity =
    detectCityFromParcelsList(cleanPayload, "") ||
    detectCityFromPageDom(document) ||
    "";
  if (detectedForeignCity && detectedForeignCity !== LOCKED_HUB_CFG.city) {
    console.warn(
      `[GoFleet ${LOCKED_HUB_CFG.label}] Colis ${detectedForeignCity} détectés — sauvegarde non-livrés ignorée par ce hub.`
    );
    return;
  }
  const sig = JSON.stringify({
    city: LOCKED_HUB_CFG.city,
    rows: entries.map(([k, v]) => [k, v.tourneeId || "", (v.parcels || []).map((p) => `${p.colis}:${p.statut}`).join(",")]),
  });
  if (dbSyncSignatureMap.get(`nd:${dateIso}`) === sig) return;
  dbSyncSignatureMap.set(`nd:${dateIso}`, sig);
  sendDbMessage({
    action: "dbSaveNonDelivered",
    dateIso,
    ridersMap: cleanPayload,
    city: LOCKED_HUB_CFG.city,
    requireAutoSync: true,
  });
}

async function triggerBackgroundParcelSync(dateFilter, deliveryBoys) {
  if (!dateFilter || !Array.isArray(deliveryBoys) || deliveryBoys.length === 0) return;
  if (typeof fetchAllRidersNonDeliveredParcels !== "function") return;
  if (caissierBgFetchInFlight.has(dateFilter)) return;

  const hasTourneeLinks = deliveryBoys.some((b) => b?.tourneeId && b.tourneeId !== "N/A");
  if (!hasTourneeLinks) return;

  const bgSig = JSON.stringify(
    deliveryBoys.map((b) => [b.name, b.tourneeId || "", b.livree || 0, b.nonLivree || 0])
  );
  if (caissierBgDoneSig.get(dateFilter) === bgSig) return;

  caissierBgFetchInFlight.add(dateFilter);
  try {
    const results = await fetchAllRidersNonDeliveredParcels(null, dateFilter);
    const activeNow = toIsoDateStr(getCaissierDateFilter());
    if (activeNow !== dateFilter) {
      // User changed dateFilter while background fetch ran — abort saving to wrong date
      return;
    }

    const normK = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
    const byTid = new Map();
    const byName = new Map();
    Object.entries(results || {}).forEach(([k, v]) => {
      if (!v || typeof v !== "object") return;
      if (v.tourneeId && v.tourneeId !== "N/A") byTid.set(String(v.tourneeId).trim(), v);
      byName.set(normK(v.livreur || k), v);
    });

    const enrichedBoys = deliveryBoys.map((boy) => {
      if (Number(boy.nonLivree) === 0) return { ...boy, ajourne: 0, annule: 0 };
      const cand = (boy.tourneeId && byTid.get(String(boy.tourneeId).trim())) || byName.get(normK(boy.name));
      const match =
        cand && isNonDeliveredEntryForDate(cand, dateFilter, boy.tourneeId, true) ? cand : null;
      if (!match) return boy;
      const validP = filterParcelsForDayAndTournee(match.parcels || [], dateFilter, boy.tourneeId);
      if (validP.length > 0) {
        let ajourne = 0;
        let annule = 0;
        validP.forEach((p) => {
          if (classifyParcelAjournAnnule(p) === "annule") annule++;
          else ajourne++;
        });
        return { ...boy, ajourne, annule };
      }
      if (!match.fromCache) {
        return { ...boy, ajourne: 0, annule: 0 };
      }
      return boy;
    });

    await new Promise((res) => {
      chrome.storage.local.get({ caissier_history: {} }, (st) => {
        const hist = st.caissier_history || {};
        if (hist[dateFilter]) {
          hist[dateFilter] = {
            ...hist[dateFilter],
            updatedAt: new Date().toISOString(),
            deliveryBoys: enrichedBoys,
          };
        }
        chrome.storage.local.set({ caissier_history: hist, deliveryBoys: enrichedBoys, deliveryBoysDate: dateFilter }, res);
      });
    });

    caissierBgDoneSig.set(dateFilter, bgSig);
    syncCaissierDayToDb(dateFilter, enrichedBoys, results);
  } catch (err) {
    console.warn(`[GoFleet Enhancer] Auto-fetch colis en arrière-plan ignoré (${dateFilter}):`, err?.message || err);
  } finally {
    caissierBgFetchInFlight.delete(dateFilter);
  }
}

function handleCaissierPage() {
  if (!isCaissierPage()) return;
  if (Date.now() < caissierTransitionHoldUntil) return;

  const rawDateFilter = getCaissierDateFilter();
  const dateFilter = toIsoDateStr(rawDateFilter);
  const rows = document.querySelectorAll(
    ".js-tournee-info-container:not(#gofleet-restored-card):not(#gofleet-history-cards-wrapper .js-tournee-info-container)"
  );

  if (rows.length > 0) {
    // Live riders on page -> Clean up any restored banner or cards from prior history view
    document.getElementById("gofleet-history-banner")?.remove();
    document.getElementById("gofleet-history-cards-wrapper")?.remove();
    document.getElementById("gofleet-history-notice")?.remove();

    if (typeof mountCaissierExportButton === "function") {
      mountCaissierExportButton();
    }

    // Auto-archive live riders (preserving only strictly matching same-day & same-tournee enriched counts)
    const { deliveryBoys: rawDeliveryBoys, cardsHtml } = parseRidersFromDOM();
    if (rawDeliveryBoys.length > 0) {
      chrome.storage.local.get(
        { caissier_history: {}, gofleet_non_delivered_history: {}, gofleet_non_delivered_by_rider: {} },
        async (res) => {
          const verifiedHub = await verifyCaissierHubForTournees(rawDeliveryBoys);
          if (verifiedHub && verifiedHub !== LOCKED_HUB_CFG.city) {
            console.warn(
              `[GoFleet ${LOCKED_HUB_CFG.label}] Tournées ${verifiedHub} détectées sur Caissier — sauvegarde locale & Supabase bloquée.`
            );
            return;
          }
          const history = res.caissier_history || {};

          // Cross-day guard: if live DOM tourneeIds ALREADY belong strictly to another date (e.g. during slow AJAX page refresh between 11/12 & 12/12), skip overwriting dateFilter!
          const liveTids = rawDeliveryBoys
            .map((b) => (b?.tourneeId && b.tourneeId !== "N/A" ? String(b.tourneeId).trim() : ""))
            .filter(Boolean);
          if (liveTids.length > 0) {
            const matchedDatesOther = new Set();
            let matchedCurrentCount = 0;
            for (const [dKey, hVal] of Object.entries(history)) {
              const isoK = parseIsoDateOrNull(dKey);
              if (!isoK || !Array.isArray(hVal?.deliveryBoys)) continue;
              const hTids = new Set(hVal.deliveryBoys.map((b) => String(b?.tourneeId || "").trim()).filter(Boolean));
              const overlap = liveTids.filter((t) => hTids.has(t)).length;
              if (overlap > 0) {
                if (isoK === dateFilter) matchedCurrentCount += overlap;
                else matchedDatesOther.add(isoK);
              }
            }
            if (matchedCurrentCount === 0 && matchedDatesOther.size > 0) {
              console.warn(
                `[GoFleet Enhancer] Garde anti-mélange : les tournées DOM (${liveTids.join(",")}) appartiennent déjà à [${Array.from(matchedDatesOther).join(",")}] et non à ${dateFilter}. Sauvegarde annulée.`
              );
              return;
            }
          }
          const prevBoys = history[dateFilter]?.deliveryBoys || [];
          const normK = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
          const knownTids = new Set(
            rawDeliveryBoys.map((b) => b?.tourneeId && String(b.tourneeId).trim()).filter((id) => id && id !== "N/A")
          );
          const tidByName = new Map();
          rawDeliveryBoys.forEach((b) => {
            if (b?.name && b?.tourneeId && b.tourneeId !== "N/A") {
              tidByName.set(normK(b.name), String(b.tourneeId).trim());
            }
          });

          const prevByKey = new Map();
          prevBoys.forEach((b) => {
            if (b?.tourneeId) prevByKey.set(`id:${b.tourneeId}`, b);
            if (b?.name) prevByKey.set(`nm:${normK(b.name)}`, b);
          });

          const ndByKey = new Map();
          const addNdIfValid = (v, fromHist) => {
            if (!v || typeof v !== "object") return;
            const expTid = tidByName.get(normK(v.livreur)) || null;
            if (!isNonDeliveredEntryForDate(v, dateFilter, expTid, fromHist, knownTids)) return;
            const cleanParcels = filterParcelsForDayAndTournee(v.parcels || [], dateFilter, v.tourneeId || expTid);
            if (Array.isArray(v.parcels) && v.parcels.length > 0 && cleanParcels.length === 0) return;
            const clean = { ...v, parcels: cleanParcels };
            if (v.tourneeId && v.tourneeId !== "N/A" && (!ndByKey.has(`id:${v.tourneeId}`) || fromHist)) {
              ndByKey.set(`id:${v.tourneeId}`, clean);
            }
            if (v.livreur && (!ndByKey.has(`nm:${normK(v.livreur)}`) || fromHist)) {
              ndByKey.set(`nm:${normK(v.livreur)}`, clean);
            }
          };
          Object.values(res.gofleet_non_delivered_by_rider || {}).forEach((v) => addNdIfValid(v, false));
          Object.values((res.gofleet_non_delivered_history || {})[dateFilter] || {}).forEach((v) => addNdIfValid(v, true));

          const deliveryBoys = rawDeliveryBoys.map((boy) => {
            if (Number(boy.nonLivree) === 0) {
              return { ...boy, ajourne: 0, annule: 0 };
            }
            const candPrev = (boy.tourneeId && prevByKey.get(`id:${boy.tourneeId}`)) || prevByKey.get(`nm:${normK(boy.name)}`);
            const prevSameTournee =
              candPrev &&
              (!boy.tourneeId || !candPrev.tourneeId || String(boy.tourneeId) === String(candPrev.tourneeId))
                ? candPrev
                : null;
            const candNd = (boy.tourneeId && ndByKey.get(`id:${boy.tourneeId}`)) || ndByKey.get(`nm:${normK(boy.name)}`);
            const ndMatch =
              candNd &&
              (!boy.tourneeId || !candNd.tourneeId || candNd.tourneeId === "N/A" || String(boy.tourneeId) === String(candNd.tourneeId))
                ? candNd
                : null;

            let ajourne = prevSameTournee?.ajourne;
            let annule = prevSameTournee?.annule;
            if (ndMatch && Array.isArray(ndMatch.parcels) && ndMatch.parcels.length > 0) {
              let a = 0;
              let c = 0;
              ndMatch.parcels.forEach((p) => {
                if (classifyParcelAjournAnnule(p) === "annule") c++;
                else a++;
              });
              ajourne = a;
              annule = c;
            }
            return {
              ...boy,
              ...(typeof ajourne === "number" ? { ajourne } : {}),
              ...(typeof annule === "number" ? { annule } : {}),
            };
          });

          history[dateFilter] = {
            date: dateFilter,
            updatedAt: new Date().toISOString(),
            deliveryBoys,
            cardsHtml,
          };
          chrome.storage.local.set({ caissier_history: history, deliveryBoys, deliveryBoysDate: dateFilter }, () => {
            console.log(
              `[GoFleet Enhancer] Sauvegarde automatique : ${deliveryBoys.length} livreurs pour le ${dateFilter}`
            );
            syncCaissierDayToDb(dateFilter, deliveryBoys);
            triggerBackgroundParcelSync(dateFilter, deliveryBoys);
            if (caissierProcessedDate !== dateFilter) {
              caissierProcessedDate = dateFilter;
              showAutoSaveBadge(deliveryBoys.length, dateFilter);
            }
          });
        }
      );
    }
  } else {
    // 0 riders returned by server -> Check local history first, then Supabase cloud archive!
    chrome.storage.local.get({ caissier_history: {} }, async (res) => {
      const history = res.caissier_history || {};
      const saved = history[dateFilter] || history[rawDateFilter];
      if (saved && saved.deliveryBoys && saved.deliveryBoys.length > 0) {
        console.log(
          `[GoFleet Enhancer] Restauration de ${saved.deliveryBoys.length} livreurs pour le ${dateFilter}`
        );
        if (!saved.fromCloud) {
          sendDbMessage({ action: "dbSyncDate", dateIso: dateFilter });
        }
        restoreRidersOnPage(saved);
        return;
      }

      if (!caissierDbFetchedDates.has(dateFilter) && !caissierDbPendingDates.has(dateFilter)) {
        caissierDbPendingDates.add(dateFilter);
        const cloudResp = await sendDbMessage({ action: "dbFetchDayForCaissier", dateIso: dateFilter });
        caissierDbPendingDates.delete(dateFilter);
        caissierDbFetchedDates.add(dateFilter);

        const stillSameDate = toIsoDateStr(getCaissierDateFilter()) === dateFilter;
        const liveNow = document.querySelectorAll(
          ".js-tournee-info-container:not(#gofleet-restored-card):not(#gofleet-history-cards-wrapper .js-tournee-info-container)"
        ).length;
        if (stillSameDate && liveNow === 0 && cloudResp?.ok && cloudResp?.found && cloudResp?.saved?.deliveryBoys?.length > 0) {
          console.log(`[GoFleet Enhancer] Restauration cloud Supabase : ${cloudResp.saved.deliveryBoys.length} livreurs (${dateFilter})`);
          restoreRidersOnPage(cloudResp.saved);
          return;
        }
      }

      if (!caissierDbPendingDates.has(dateFilter)) {
        showEmptyHistoryNotice(dateFilter);
      }
    });
  }
}

if (isCaissierPage()) {
  setTimeout(handleCaissierPage, 600);
  setTimeout(handleCaissierPage, 1800);
  setTimeout(handleCaissierPage, 3500);

  document.addEventListener("change", (e) => {
    if (
      isCaissierPage() &&
      e.target &&
      (e.target.matches("input[name='dateFilter'], input#dateFilter, input[name*='date' i], input#Date, input[type='date']") ||
        e.target.closest("input[name='dateFilter'], input#dateFilter, input[name*='date' i], input#Date, input[type='date']"))
    ) {
      caissierTransitionHoldUntil = Date.now() + 1300;
      document.getElementById("gofleet-history-banner")?.remove();
      document.getElementById("gofleet-history-cards-wrapper")?.remove();
      document.getElementById("gofleet-history-notice")?.remove();
      setTimeout(handleCaissierPage, 1400);
      setTimeout(handleCaissierPage, 2500);
    }
  });

  if (document.body && document.body instanceof Node) {
    var caissierObserver = new MutationObserver(() => {
      if (Date.now() < caissierTransitionHoldUntil) return;
      if (
        !document.getElementById("gofleet-history-cards-wrapper") &&
        !document.getElementById("gofleet-history-notice")
      ) {
        clearTimeout(caissierObserverTimer);
        caissierObserverTimer = setTimeout(handleCaissierPage, 250);
      }
    });
    caissierObserver.observe(document.body, { childList: true, subtree: true });
  }
}
// --- End Caissier History & Snapshot Module ---

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "collectDeliveryBoyData") {
    (async () => {
      try {
        const rows = document.querySelectorAll(
          ".js-tournee-info-container:not(#gofleet-restored-card):not(#gofleet-history-cards-wrapper .js-tournee-info-container)"
        );
        let deliveryBoys = [];

        rows.forEach((row) => {
          try {
            const boy = parseDeliveryBoyRow(row);
            deliveryBoys.push(boy);
          } catch (e) {
            console.warn("Failed to parse row", e);
          }
        });

        const currentDate = isCaissierPage()
          ? toIsoDateStr(getCaissierDateFilter())
          : toIsoDateStr();

        if (deliveryBoys.length === 0) {
          // Fallback to history for current selected date
          const result = await new Promise((res) => chrome.storage.local.get({ caissier_history: {} }, res));
          const history = result.caissier_history || {};
          const saved = history[currentDate];
          if (saved && saved.deliveryBoys && saved.deliveryBoys.length > 0) {
            // Enrich restored boys strictly with same-day & same-tournee non-delivered history
            const savedND = await getSavedNonDeliveredForDate(currentDate);
            const normK = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
            const ndByT = new Map();
            const ndByN = new Map();
            Object.entries(savedND || {}).forEach(([k, rData]) => {
              if (!rData) return;
              if (rData.tourneeId && rData.tourneeId !== "N/A") ndByT.set(String(rData.tourneeId), rData);
              ndByN.set(normK(rData.livreur || k), rData);
            });
            const enrichedSaved = saved.deliveryBoys.map((boy) => {
              if (Number(boy.nonLivree) === 0) return { ...boy, ajourne: 0, annule: 0 };
              const cand = (boy.tourneeId && ndByT.get(String(boy.tourneeId))) || ndByN.get(normK(boy.name));
              const m =
                cand &&
                (!boy.tourneeId || !cand.tourneeId || cand.tourneeId === "N/A" || String(boy.tourneeId) === String(cand.tourneeId))
                  ? cand
                  : null;
              if (m) {
                const validP = filterParcelsForDayAndTournee(m.parcels || [], currentDate, boy.tourneeId);
                if (validP.length > 0) {
                  let ajourne = 0;
                  let annule = 0;
                  validP.forEach((p) => {
                    if (classifyParcelAjournAnnule(p) === "annule") annule++;
                    else ajourne++;
                  });
                  return { ...boy, ajourne, annule };
                }
              }
              return boy;
            });
            history[currentDate].deliveryBoys = enrichedSaved;
            await new Promise((res) =>
              chrome.storage.local.set({ deliveryBoys: enrichedSaved, deliveryBoysDate: currentDate, caissier_history: history }, res)
            );
            sendResponse({
              status: "ok",
              deliveryBoys: enrichedSaved,
              date: currentDate,
              fromHistory: true,
            });
          } else {
            console.error("No data found for delivery boys.");
            sendResponse({
              status: "error",
              message: `Aucune donnée trouvée pour le ${currentDate}.`,
            });
          }
          return;
        }

        const verifiedLiveHub = await verifyCaissierHubForTournees(deliveryBoys);
        if (verifiedLiveHub && verifiedLiveHub !== LOCKED_HUB_CFG.city) {
          sendResponse({
            status: "error",
            message: `Ces tournées appartiennent à ${verifiedLiveHub.toUpperCase()}, pas à ${LOCKED_HUB_CFG.label}. Utilisez l'extension correspondante.`,
          });
          return;
        }

        // Enrich each rider with Ajourné & Annulé counts from TraitementLivreurExcute (strictly same day + tourneeId)
        try {
          let nonDeliveredByRider = {};
          if (isCaissierPage() && typeof fetchAllRidersNonDeliveredParcels === "function") {
            nonDeliveredByRider = await fetchAllRidersNonDeliveredParcels();
          } else {
            nonDeliveredByRider = await getSavedNonDeliveredForDate(currentDate);
          }

          const normName = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
          const byTournee = new Map();
          const byName = new Map();
          Object.entries(nonDeliveredByRider || {}).forEach(([k, rData]) => {
            if (!rData) return;
            if (rData.tourneeId && rData.tourneeId !== "N/A") byTournee.set(String(rData.tourneeId), rData);
            byName.set(normName(rData.livreur || k), rData);
          });

          deliveryBoys = deliveryBoys.map((boy) => {
            if (Number(boy.nonLivree) === 0) {
              return { ...boy, ajourne: 0, annule: 0 };
            }
            const cand =
              (boy.tourneeId && byTournee.get(String(boy.tourneeId))) ||
              byName.get(normName(boy.name));
            const match =
              cand &&
              isNonDeliveredEntryForDate(cand, currentDate, boy.tourneeId, true)
                ? cand
                : null;
            if (match) {
              const validP = filterParcelsForDayAndTournee(match.parcels || [], currentDate, boy.tourneeId);
              if (validP.length > 0) {
                let ajourne = 0;
                let annule = 0;
                validP.forEach((p) => {
                  if (classifyParcelAjournAnnule(p) === "annule") annule++;
                  else ajourne++;
                });
                return { ...boy, ajourne, annule };
              }
              if (!match.fromCache) {
                return { ...boy, ajourne: 0, annule: 0 };
              }
            }
            return boy;
          });
        } catch (enrichErr) {
          console.warn("[GoFleet Enhancer] Impossible d'enrichir Ajourné/Annulé depuis TraitementLivreur:", enrichErr);
        }

        // Save enriched deliveryBoys + sync into history for currentDate
        const histRes = await new Promise((res) => chrome.storage.local.get({ caissier_history: {} }, res));
        const history = histRes.caissier_history || {};
        if (history[currentDate]) {
          history[currentDate].deliveryBoys = deliveryBoys;
        }
        await new Promise((res) => chrome.storage.local.set({ deliveryBoys, deliveryBoysDate: currentDate, caissier_history: history }, res));
        syncCaissierDayToDb(currentDate, deliveryBoys);
        console.log("Delivery data saved (enriched):", deliveryBoys);
        sendResponse({ status: "ok", deliveryBoys, date: currentDate });
      } catch (err) {
        sendResponse({ status: "error", message: err.message });
      }
    })();
    return true; // Keep channel open for async response
  }
});

function extractRefusedColis() {
  // Get today's date in DD/MM/YYYY format
  const today = new Date();
  const formattedDate = `${String(today.getDate()).padStart(2, "0")}/${String(
    today.getMonth() + 1
  ).padStart(2, "0")}/${today.getFullYear()}`;

  // Extract livreur name
  const livreurElement = document.querySelector(".caissier-style label.ml-3");
  const livreur = livreurElement
    ? livreurElement.textContent.trim()
    : "Unknown";

  // First get existing data to check for duplicates
  chrome.storage.local.get({ refusedColis: [] }, function (result) {
    const existingColis = result.refusedColis;
    const existingColisNumbers = new Set(
      existingColis.map((item) => item.colis)
    );

    // Extract refused colis data
    const newRefusedColis = [];

    document.querySelectorAll(".js-colis-data").forEach((card) => {
      const status = card.querySelector(".js-statut-info");
      if (status && status.textContent.includes("Refusé")) {
        // Extract colis number
        const colisElement = card.querySelector("h6.style-87");
        const colisNumber = colisElement
          ? colisElement.textContent.replace("Colis N°", "").trim()
          : "Unknown";

        // Only add if this colis isn't already stored
        if (!existingColisNumbers.has(colisNumber)) {
          // Extract reason
          const reasonElement = card.querySelector(".redo");
          const reason = reasonElement
            ? reasonElement.textContent.trim()
            : "Unknown";

          newRefusedColis.push({
            date: formattedDate,
            colis: colisNumber,
            raisonAnnulation: reason,
            livreur: livreur,
            description: "", // Empty as per requirement
          });
        }
      }
    });

    if (newRefusedColis.length > 0) {
      chrome.runtime.sendMessage({
        action: "storeRefusedColis",
        data: newRefusedColis,
      });
    }
  });
}

setTimeout(extractRefusedColis, 2000);

// =========================================================================
// --- Start TraitementLivreurExcute Non-Delivered Parcels Export Module ---
// Extracts all non-delivered parcels (cancelled, refused, failure, etc.)
// on TraitementLivreurExcute, stores them grouped by rider, and exports
// an Excel file with one sheet per rider.
// =========================================================================

function isTraitementLivreurPage() {
  const path = (window.location.pathname || "").toLowerCase();
  const href = (window.location.href || "").toLowerCase();
  return (
    path.includes("traitementlivreurexcute") ||
    href.includes("traitementlivreurexcute") ||
    path.includes("traitementlivreuxexcute") ||
    href.includes("traitementlivreuxexcute")
  );
}

function isPlaceholderRiderName(name) {
  const s = String(name || "").replace(/\s+/g, " ").trim();
  if (!s) return true;
  return /^(?:n[°o]?\s*tourn[eé]+e?(?:\s*[:#-]?\s*\S.*)?|tourn[eé]+e?\s*[:#-]?\s*\d+.*|livreur[_\s-]*(?:inconnu|tournee|\d+).*|#?\d{4,})$/i.test(s);
}

function extractPageLivreurName(root = document) {
  const labelEls = root.querySelectorAll(".caissier-style label.ml-3, .caissier-style label");
  for (const el of labelEls) {
    const raw = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (!raw) continue;
    // Skip "N° Tournee : 220071629" labels when looking for the rider's actual name
    if (/n[°o]?\s*tourn[eé]+e?\s*[:：]/i.test(raw)) continue;
    const clean = raw.replace(/^livreur\s*[:：]?\s*/i, "").trim();
    if (clean && !isPlaceholderRiderName(clean)) return clean;
  }
  const caissierStyle = root.querySelector(".caissier-style");
  if (caissierStyle) {
    const text = caissierStyle.textContent.trim();
    const m = text.match(/livreur\s*[:：]?\s*([A-Za-zÀ-ÿ\s'-]+?)(?:\s*[-–•|]|\s*tourn|\s*$)/i);
    if (m && m[1].trim() && !isPlaceholderRiderName(m[1].trim())) return m[1].trim();
  }
  const headers = root.querySelectorAll(".card-title, h1, h2, h3, h4, h5, h6, .subheader, .breadcrumb, .caissier-style span, .caissier-style strong");
  for (const h of headers) {
    const text = h.textContent.trim();
    const m = text.match(/livreur\s*[:：]?\s*([A-Za-zÀ-ÿ\s'-]+?)(?:\s*[-–•|]|\s*$)/i);
    if (m && m[1].trim() && !isPlaceholderRiderName(m[1].trim())) return m[1].trim();
  }
  const urlParams = new URLSearchParams(window.location.search);
  const tourneeId = urlParams.get("TourneeId") || urlParams.get("tourneeId") || urlParams.get("TournneId") || urlParams.get("tournneId");
  if (tourneeId) return `Livreur_Tournee_${tourneeId}`;
  return "Livreur_Inconnu";
}

function extractPageTourneeId(root = document) {
  const urlParams = new URLSearchParams(window.location.search);
  let id = urlParams.get("TourneeId") || urlParams.get("tourneeId") || urlParams.get("TournneId") || urlParams.get("tournneId");
  if (id) return id;
  const m = window.location.href.match(/(?:TournneId|TourneeId|tourneeId|tournneId)=([0-9]+)/i);
  if (m) return m[1];
  return "N/A";
}

function extractPageDateIso(root = document) {
  try {
    if (typeof window !== "undefined" && window.location?.search) {
      const qs = new URLSearchParams(window.location.search);
      const qd = qs.get("dateFilter") || qs.get("date") || qs.get("Date");
      const qIso = parseIsoDateOrNull(qd);
      if (qIso) return qIso;
    }
    const sel = root.querySelector("input[name='dateFilter'], input#dateFilter, input[name*='date' i], input#Date, input[type='date']");
    if (sel && sel.value) {
      const iIso = parseIsoDateOrNull(sel.value);
      if (iIso) return iIso;
    }
    const hdrText = root.querySelector(".caissier-style, .subheader, .page-title, .card-header")?.textContent || "";
    const fr = hdrText.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
    if (fr) return parseIsoDateOrNull(fr[1]);
    const isoM = hdrText.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (isoM) return isoM[1];
  } catch (_) {}
  return "";
}

function extractNonDeliveredParcelsFromDOM(root = document, fallbackLivreurName = null, tourneeId = null, targetDateStr = null) {
  const livreurName = fallbackLivreurName || extractPageLivreurName(root);
  const resolvedTourneeId = tourneeId || extractPageTourneeId(root);
  const explicitTargetIso = parseIsoDateOrNull(targetDateStr);
  const pageDetectedIso = explicitTargetIso || extractPageDateIso(root) || "";
  const formattedDate = pageDetectedIso ? getDayAndFormattedDateFr(pageDetectedIso).dateFormatted : "";

  const cardSelector =
    ".js-colis-data, .js-colis-details-row, [data-colinum], [data-numcolis], .caissier-card";
  let rawCards = Array.from(root.querySelectorAll(cardSelector));
  let cards = rawCards.filter(
    (card) => !card.parentElement?.closest(".js-colis-data, .js-colis-details-row")
  );

  if (cards.length === 0) {
    cards = Array.from(root.querySelectorAll("table tbody tr, table tr")).filter((row) => {
      return (
        !row.querySelector("th") &&
        (row.getAttribute("data-colinum") || row.querySelector("td"))
      );
    });
  }

  const nonDeliveredList = [];
  const seenCodes = new Set();
  const seenDeliveredCodes = new Set();
  let deliveredAnonymousCount = 0;

  cards.forEach((card) => {
    // 0. Skip return cards / return sections completely (only count delivery parcels, never returns)
    const enclosingCardHeader = card.closest(".card")?.querySelector(":scope > .card-header")?.textContent?.toLowerCase() || "";
    if (
      card.classList.contains("retour") ||
      card.querySelector("a[href*='PrintRetourTicket']") ||
      card.closest("[id*='retour' i], [data-tab*='retour' i]") ||
      (enclosingCardHeader.includes("retour") && !card.closest(".card").classList.contains("js-colis-data"))
    ) {
      return;
    }

    // 1. Status extraction
    let status = "";
    const statusEl = card.querySelector(
      ".js-statut-info, .statut-colis-88, .badge, [class*='statut'], [class*='status']"
    );
    if (statusEl) {
      status = statusEl.textContent.trim();
    } else {
      status = card.getAttribute("data-statut") || card.getAttribute("data-status") || "";
    }
    status = status.replace(/\s+/g, " ").trim();
    const lowerStatus = status.toLowerCase();

    // Exclude return statuses explicitly
    const headerBadgeText = (card.querySelector("h6.style-87, .card-title, h6, h5")?.textContent || "").trim();
    if (
      /^retour\b|retour\s*n°/i.test(headerBadgeText) ||
      lowerStatus.includes("retour") ||
      lowerStatus.includes("récupér") ||
      lowerStatus.includes("recupere") ||
      lowerStatus.includes("reçu hub") ||
      lowerStatus.includes("recu hub") ||
      lowerStatus.includes("reçu au hub") ||
      lowerStatus.includes("recu au hub") ||
      lowerStatus.includes("affecté") ||
      lowerStatus.includes("affecte") ||
      lowerStatus.includes("assigné") ||
      lowerStatus.includes("assigne") ||
      lowerStatus.includes("ramassage")
    ) {
      return;
    }

    // 2. Reason extraction
    const reasonEl = card.querySelector(
      ".redo, .js-redo, .js-motif, .motif, .raison, .js-raison, [data-motif], [class*='motif'], [class*='raison']"
    );
    let reason = reasonEl ? reasonEl.textContent.replace(/^(?:motif|raison)\s*[:：]?\s*/i, "").trim() : "";
    if (!reason) {
      const mText = (card.textContent || "").match(/(?:Motif|Raison|Commentaire)\s*[:：]\s*([^\n\r|]+)/i);
      if (mText && mText[1]) reason = mText[1].trim();
    }

    // Determine if parcel is delivered
    const isDelivered = (
      (lowerStatus.includes("livr") || lowerStatus.includes("delivered")) &&
      !lowerStatus.includes("non") &&
      !lowerStatus.includes("échec") &&
      !lowerStatus.includes("echec") &&
      !lowerStatus.includes("annul") &&
      !lowerStatus.includes("refus") &&
      !lowerStatus.includes("ajourn") &&
      !lowerStatus.includes("report") &&
      !lowerStatus.includes("retour")
    );

    // Track delivered count for delivery rate analytics, then skip adding to non-delivered list
    if (isDelivered) {
      let delivCode =
        card.getAttribute("data-colinum") ||
        card.getAttribute("data-numcolis") ||
        card.getAttribute("data-tracking") ||
        card.getAttribute("data-trackingcode") ||
        card.getAttribute("data-barcode") ||
        card.getAttribute("data-cab") ||
        "";
      if (!delivCode) {
        const headerEl = card.querySelector("h6.style-87, .card-title, h6, .text-green");
        if (headerEl) delivCode = headerEl.textContent.replace(/Colis\s*N°/i, "").trim();
      }
      if (delivCode) {
        const cleanDeliv = delivCode.trim().toUpperCase();
        if (!cleanDeliv.startsWith("RET")) {
          seenDeliveredCodes.add(cleanDeliv);
        }
      } else {
        deliveredAnonymousCount++;
      }
      return;
    }

    // If status is empty, infer from reason or text (and skip returns)
    if (!status && reason) {
      status = "Non livré";
    }

    if (!status) {
      const cardText = card.textContent || "";
      if (/retour|récupér|recupere/i.test(cardText)) return;
      if (/refus/i.test(cardText)) status = "Refusé";
      else if (/annul/i.test(cardText)) status = "Annulé";
      else if (/ajourn/i.test(cardText)) status = "Ajourné";
      else if (/report/i.test(cardText)) status = "Reporté";
      else if (/non\s*livr/i.test(cardText)) status = "Non livré";
      else if (/échec|echec/i.test(cardText)) status = "Echec";
      else {
        return;
      }
    }

    // 3. Colis / Tracking code
    let colisNumber =
      card.getAttribute("data-colinum") ||
      card.getAttribute("data-numcolis") ||
      card.getAttribute("data-tracking") ||
      card.getAttribute("data-trackingcode") ||
      card.getAttribute("data-barcode") ||
      card.getAttribute("data-cab") ||
      "";

    if (!colisNumber) {
      const headerEl = card.querySelector("h6.style-87, .card-title, h6, .text-green");
      if (headerEl) {
        colisNumber = headerEl.textContent.replace(/Colis\s*N°/i, "").trim();
      }
    }

    if (!colisNumber) {
      const text = card.textContent || "";
      const match =
        text.match(/\b((?:GOF|GMK|GMH|GFS|GTG|GRB)[A-Za-z0-9]+)\b/i) ||
        text.match(/\b\d{10,24}\b/);
      if (match) colisNumber = match[0].trim();
    }

    if (!colisNumber) return;
    colisNumber = colisNumber.trim().toUpperCase();
    if (colisNumber.startsWith("RET")) return;
    if (!isParcelAllowedForHub(colisNumber)) return;

    if (seenCodes.has(colisNumber)) return;
    seenCodes.add(colisNumber);

    // 4. Client name
    let clientName = "";
    if (typeof extractClientName === "function") {
      clientName = extractClientName(null, card) || "";
    } else {
      const clientEl = card.querySelector(".js-client-name, .client, .destinataire, .customer");
      if (clientEl) clientName = clientEl.textContent.replace(/^client\s*[:：]?\s*/i, "").trim();
    }

    // 5. Price
    let price = "";
    if (typeof extractPrice === "function") {
      price = extractPrice(null, card) || "";
    } else {
      const priceEl = card.querySelector(".js-prix, .prix, .montant, .crbt");
      if (priceEl) price = priceEl.textContent.trim();
    }

    // 6. Address
    let address = "";
    if (typeof extractAddress === "function") {
      address = extractAddress(null, card) || "";
    } else {
      const addrEl = card.querySelector(".js-adresse, .adresse, .address");
      if (addrEl) address = addrEl.textContent.replace(/^adresse\s*[:：]?\s*/i, "").trim();
    }

    // 7. Phone
    let phone = "";
    const phoneEl = card.querySelector("a[href^='tel:'], .js-phone, .phone, [class*='tel'], [class*='phone']");
    if (phoneEl) {
      const telHref = phoneEl.getAttribute?.("href") || "";
      phone = (phoneEl.textContent || "").trim() || telHref.replace(/^tel:\s*/i, "").trim();
      phone = cleanPhoneText(phone);
    }
    if (!phone) {
      const cardTxt = (card.textContent || "").replace(/\s+/g, " ");
      const phoneMatch =
        cardTxt.match(/(?:\+212|00212|0)[\s.-]*[5-7](?:[\s.-]*\d){8}\b/);
      if (phoneMatch) phone = phoneMatch[0].replace(/[\s.-]+/g, "");
    }

    nonDeliveredList.push({
      date: formattedDate,
      ...(pageDetectedIso ? { dateIso: pageDetectedIso } : {}),
      colis: colisNumber,
      statut: status,
      raisonAnnulation: reason,
      client: clientName,
      telephone: phone,
      adresse: address,
      prix: price,
      tourneeId: resolvedTourneeId,
      livreur: livreurName,
    });
  });

  const deliveredCount = seenDeliveredCodes.size + deliveredAnonymousCount;

  return {
    livreur: livreurName,
    tourneeId: resolvedTourneeId,
    ...(pageDetectedIso ? { date: formattedDate, dateIso: pageDetectedIso } : {}),
    deliveredCount,
    totalCount: deliveredCount + nonDeliveredList.length,
    parcels: nonDeliveredList,
  };
}

function cleanPhoneText(raw) {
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

function extractPhoneFromApiItem(rootItem) {
  if (!rootItem || typeof rootItem !== "object") return "";
  const nested = rootItem.Colis && typeof rootItem.Colis === "object" ? rootItem.Colis : {};
  const candidates = [
    rootItem.Telephone,
    rootItem.TelephoneClient,
    rootItem.Telephone_Client,
    rootItem.Tel,
    rootItem.Phone,
    rootItem.ClientPhone,
    rootItem.CustomerPhone,
    rootItem.ReceiverPhone,
    rootItem.Mobile,
    rootItem.GSM,
    rootItem.NumeroTelephone,
    nested.Telephone,
    nested.Tel,
    nested.Phone,
    nested.Mobile,
  ];
  for (const c of candidates) {
    if (c !== null && c !== undefined && String(c).trim()) {
      return cleanPhoneText(c);
    }
  }
  return "";
}

function enrichParcelsWithZoneData(parcels, zoneData) {
  if (!Array.isArray(parcels) || !zoneData || typeof zoneData !== "object") return parcels || [];
  return parcels.map((p) => {
    if (!p || !p.colis) return p;
    const cleanCode = String(p.colis).trim().toUpperCase();
    const baseCode = cleanCode.replace(/A$/, "");
    const info = zoneData[cleanCode] || zoneData[baseCode] || zoneData[`${baseCode}A`] || null;
    if (!info) return p;
    return {
      ...p,
      client: p.client || info.client || "",
      telephone: cleanPhoneText(p.telephone) || cleanPhoneText(info.phone) || "",
      prix: p.prix || info.price || "",
      adresse: p.adresse || info.address || "",
    };
  });
}

async function enrichParcelsWithHistoryApi(parcels, { maxCount = 40, concurrency = 4 } = {}) {
  if (!Array.isArray(parcels) || parcels.length === 0) return parcels || [];
  if (typeof window === "undefined" || !/tms\.marjanemall\.ma/i.test(window.location?.hostname || "")) {
    return parcels;
  }
  const missingIdx = [];
  for (let i = 0; i < parcels.length; i++) {
    const p = parcels[i];
    if (p && p.colis && (!p.client || !cleanPhoneText(p.telephone) || !p.prix)) {
      missingIdx.push(i);
      if (missingIdx.length >= maxCount) break;
    }
  }
  if (missingIdx.length === 0) return parcels;

  const out = parcels.slice();
  let cursor = 0;
  const worker = async () => {
    while (cursor < missingIdx.length) {
      const idx = missingIdx[cursor++];
      const p = out[idx];
      const rawCode = String(p.colis || "").trim().toUpperCase();
      if (!rawCode) continue;
      const apiCode = /[A-Z]$/i.test(rawCode) ? rawCode : `${rawCode}A`;
      try {
        const resp = await fetch(
          `https://tms.marjanemall.ma/AffectationLivreur/Affectation/GetColisHistorique?cab=${encodeURIComponent(apiCode)}`,
          { credentials: "include" }
        );
        if (!resp.ok) continue;
        const json = await resp.json();
        if (!json || !json.Success || !json.data) continue;
        let rootItem = null;
        if (Array.isArray(json.data)) {
          rootItem =
            json.data.find(
              (d) =>
                (d.ColisNum || "").trim().toUpperCase() === apiCode ||
                (d.TrackingCode || "").trim().toUpperCase() === apiCode ||
                (d.ColisNum || "").trim().toUpperCase() === rawCode ||
                (d.TrackingCode || "").trim().toUpperCase() === rawCode
            ) || json.data[0];
        } else if (typeof json.data === "object") {
          rootItem = json.data;
        }
        if (!rootItem) continue;
        const cName = typeof extractClientName === "function" ? extractClientName(rootItem, null) : "";
        const pr = typeof extractPrice === "function" ? extractPrice(rootItem, null) : "";
        const addr = typeof extractAddress === "function" ? extractAddress(rootItem, null) : "";
        const ph = extractPhoneFromApiItem(rootItem);
        out[idx] = {
          ...p,
          client: p.client || cName || "",
          telephone: cleanPhoneText(p.telephone) || ph || "",
          prix: p.prix || pr || "",
          adresse: p.adresse || addr || "",
        };
      } catch (_) {}
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, missingIdx.length) }, () => worker()));
  return out;
}

let missingInfoBackfillStarted = false;
async function backfillMissingParcelInfoInDb() {
  if (missingInfoBackfillStarted) return;
  if (typeof window === "undefined" || !/tms\.marjanemall\.ma/i.test(window.location?.hostname || "")) return;
  if (typeof sendDbMessage !== "function") return;
  missingInfoBackfillStarted = true;
  try {
    const today = new Date();
    const fromD = new Date(today.getTime() - 14 * 86400000);
    const fmtIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const res = await sendDbMessage({
      action: "dbSearchRiders",
      filters: { dateFrom: fmtIso(fromD), dateTo: fmtIso(today), limit: 300 },
    });
    if (!res?.ok || !Array.isArray(res.rows) || res.rows.length === 0) return;

    let zoneData = null;
    if (typeof getCombinedZoneColisData === "function") {
      try {
        zoneData = await getCombinedZoneColisData();
      } catch (_) {}
    } else if (typeof getZoneColisData === "function") {
      try {
        const zId = typeof getActiveZoneId === "function" ? getActiveZoneId() : 4;
        zoneData = await getZoneColisData(zId);
      } catch (_) {}
    }

    let remainingBudget = 60;
    for (const row of res.rows) {
      if (remainingBudget <= 0) break;
      const list = Array.isArray(row.non_delivered_parcels) ? row.non_delivered_parcels : [];
      if (list.length === 0) continue;
      const hasMissing = list.some((p) => p && p.colis && (!p.client || !cleanPhoneText(p.telephone) || !p.prix));
      if (!hasMissing) continue;

      let updated = zoneData ? enrichParcelsWithZoneData(list, zoneData) : list.slice();
      updated = await enrichParcelsWithHistoryApi(updated, { maxCount: Math.min(remainingBudget, 20), concurrency: 4 });
      remainingBudget -= Math.min(remainingBudget, list.filter((p) => p && (!p.client || !p.telephone || !p.prix)).length);

      const gainedInfo = updated.some((p, i) => {
        const o = list[i] || {};
        return (p.client && !o.client) || (p.telephone && cleanPhoneText(p.telephone) !== cleanPhoneText(o.telephone)) || (p.prix && !o.prix);
      });
      if (!gainedInfo) continue;

      await sendDbMessage({
        action: "dbSaveNonDelivered",
        dateIso: row.work_date,
        city: row.city || "",
        ridersMap: {
          [row.rider_name]: {
            livreur: row.rider_name,
            tourneeId: row.tournee_id || "N/A",
            dateIso: row.work_date,
            deliveredCount: Number(row.livree) || 0,
            totalCount: Number(row.total_colis) || 0,
            parcels: updated,
            fromCache: false,
          },
        },
        requireAutoSync: true,
      });
    }
  } catch (_) {}
}

function saveNonDeliveredParcelsToStorage(data) {
  return new Promise((resolve) => {
    if (!data || !data.livreur) return resolve({ saved: false });

    const prepareAndSave = async () => {
      let incomingParcels = Array.isArray(data.parcels) ? data.parcels : [];
      const needsEnrich = incomingParcels.some(
        (p) => p && p.colis && (!p.client || !cleanPhoneText(p.telephone) || !p.prix)
      );
      if (needsEnrich && (typeof getCombinedZoneColisData === "function" || typeof getZoneColisData === "function")) {
        try {
          const zoneData =
            typeof getCombinedZoneColisData === "function"
              ? await getCombinedZoneColisData()
              : await getZoneColisData(typeof getActiveZoneId === "function" ? getActiveZoneId() : 4);
          incomingParcels = enrichParcelsWithZoneData(incomingParcels, zoneData);
        } catch (_) {}
      }
      if (incomingParcels.some((p) => p && p.colis && (!p.client || !cleanPhoneText(p.telephone) || !p.prix))) {
        incomingParcels = await enrichParcelsWithHistoryApi(incomingParcels, { maxCount: 30, concurrency: 4 });
      }

      chrome.storage.local.get(
      { gofleet_non_delivered_by_rider: {}, gofleet_non_delivered_history: {}, caissier_history: {} },
      (res) => {
        const currentMap = res.gofleet_non_delivered_by_rider || {};
        const historyMap = res.gofleet_non_delivered_history || {};
        const caissierHistory = res.caissier_history || {};

        const tidStr = data.tourneeId && data.tourneeId !== "N/A" ? String(data.tourneeId).trim() : "";
        let resolvedDateIso = parseIsoDateOrNull(data.dateIso);
        // Priority: resolve exact TourneeId from archived Caissier days before defaulting to today (prevents saving 11/12 tournee under 12/12!)
        if (!resolvedDateIso && tidStr) {
          const histDatesDesc = Object.keys(caissierHistory).sort().reverse();
          for (const dKey of histDatesDesc) {
            const boys = caissierHistory[dKey]?.deliveryBoys || [];
            if (boys.some((b) => b?.tourneeId && String(b.tourneeId).trim() === tidStr)) {
              resolvedDateIso = parseIsoDateOrNull(dKey) || resolvedDateIso;
              break;
            }
          }
        }
        if (!resolvedDateIso && typeof isCaissierPage === "function" && isCaissierPage()) {
          resolvedDateIso = toIsoDateStr(getCaissierDateFilter());
        }
        if (!resolvedDateIso) {
          resolvedDateIso = toIsoDateStr(data.date);
        }

        const formattedResolvedDate = getDayAndFormattedDateFr(resolvedDateIso).dateFormatted;

        // If extracted page name was a placeholder like "N° Tournee : 220071629", resolve real rider name via caissierHistory + tourneeId
        let resolvedLivreur = String(data.livreur || "").replace(/\s+/g, " ").trim();
        if (isPlaceholderRiderName(resolvedLivreur) && tidStr) {
          const histDates = [resolvedDateIso, ...Object.keys(caissierHistory).sort().reverse()].filter(Boolean);
          for (const dKey of histDates) {
            const boys = caissierHistory[dKey]?.deliveryBoys || [];
            const matchBoy = boys.find((b) => b?.tourneeId && String(b.tourneeId).trim() === tidStr && !isPlaceholderRiderName(b.name));
            if (matchBoy) {
              resolvedLivreur = String(matchBoy.name).replace(/\s+/g, " ").trim();
              break;
            }
          }
        }
        // Never save/sync fake "N° Tournee : ..." placeholder rows when real rider name could not be resolved
        if (isPlaceholderRiderName(resolvedLivreur)) {
          return resolve({ saved: false, skippedPlaceholder: true, tourneeId: tidStr || null });
        }

        const dateMap = historyMap[resolvedDateIso] || {};

        const mergeEntry = (existingEntry) => {
          const exIso = parseIsoDateOrNull(existingEntry?.dateIso || existingEntry?.date);
          const exTid = existingEntry?.tourneeId && existingEntry.tourneeId !== "N/A"
            ? String(existingEntry.tourneeId).trim()
            : "";
          const sameContext =
            existingEntry &&
            (!exIso || exIso === resolvedDateIso) &&
            (!tidStr || !exTid || tidStr === exTid);

          const rawIncoming = incomingParcels
            .filter((p) => {
              if (!p || !p.colis) return false;
              const pIso = parseIsoDateOrNull(p.dateIso || p.date);
              if (pIso && pIso !== resolvedDateIso) return false; // Never re-label another day's parcel as resolvedDateIso!
              const pTid = p.tourneeId && p.tourneeId !== "N/A" ? String(p.tourneeId).trim() : "";
              if (tidStr && pTid && pTid !== tidStr) return false;
              return true;
            })
            .map((p) => ({
              ...p,
              livreur: resolvedLivreur,
              date: parseIsoDateOrNull(p.date) === resolvedDateIso ? p.date : formattedResolvedDate,
              dateIso: resolvedDateIso,
              tourneeId: (p.tourneeId && p.tourneeId !== "N/A") ? p.tourneeId : (tidStr || "N/A"),
            }));

          const isFullLiveScrape =
            rawIncoming.length > 0 || (typeof data.deliveredCount === "number" && data.deliveredCount > 0);

          const parcelsMap = new Map();
          if (sameContext && !isFullLiveScrape) {
            filterParcelsForDayAndTournee(existingEntry.parcels || [], resolvedDateIso, tidStr || exTid).forEach((p) => {
              if (p && p.colis) parcelsMap.set(p.colis.toUpperCase(), p);
            });
          }

          rawIncoming.forEach((p) => {
            const key = p.colis.toUpperCase();
            const prev = parcelsMap.get(key) || {};
            parcelsMap.set(key, {
              ...prev,
              ...p,
              client: p.client || prev.client || "",
              telephone: p.telephone || prev.telephone || "",
              prix: p.prix || prev.prix || "",
              adresse: p.adresse || prev.adresse || "",
              raisonAnnulation: p.raisonAnnulation || prev.raisonAnnulation || "",
            });
          });

          const mergedParcels = Array.from(parcelsMap.values());
          const resolvedDelivered =
            typeof data.deliveredCount === "number"
              ? data.deliveredCount
              : sameContext
                ? existingEntry?.deliveredCount
                : undefined;
          const resolvedTotal =
            typeof resolvedDelivered === "number"
              ? resolvedDelivered + mergedParcels.length
              : data.totalCount ?? (sameContext ? existingEntry?.totalCount : undefined);

          return {
            livreur: resolvedLivreur,
            tourneeId: tidStr || (sameContext ? exTid : "") || "N/A",
            date: formattedResolvedDate,
            dateIso: resolvedDateIso,
            deliveredCount: resolvedDelivered,
            totalCount: resolvedTotal,
            lastUpdated: new Date().toISOString(),
            parcels: mergedParcels,
          };
        };

        const nextForDate = mergeEntry(dateMap[resolvedLivreur]);
        const exGlobal = currentMap[resolvedLivreur];
        const exGlobalIso = parseIsoDateOrNull(exGlobal?.dateIso || exGlobal?.date);
        if (!exGlobalIso || resolvedDateIso >= exGlobalIso) {
          currentMap[resolvedLivreur] = mergeEntry(exGlobal);
        }
        dateMap[resolvedLivreur] = nextForDate;
        historyMap[resolvedDateIso] = dateMap;

        chrome.storage.local.set(
          {
            gofleet_non_delivered_by_rider: currentMap,
            gofleet_non_delivered_history: historyMap,
          },
          () => {
            syncNonDeliveredToDb(resolvedDateIso, { [resolvedLivreur]: nextForDate });
            resolve({ saved: true, dateIso: resolvedDateIso, entry: nextForDate });
          }
        );
      }
      );
    };
    prepareAndSave().catch(() => resolve({ saved: false }));
  });
}

// Find all riders and their Tournee IDs from the Caissier page
function findRidersOnCaissierPage(root = document) {
  const riders = [];
  const seenTournees = new Set();

  // 1. Look for cards with .js-tournee-info-container
  const cards = Array.from(root.querySelectorAll(".js-tournee-info-container:not(#gofleet-restored-card)"));
  for (const card of cards) {
    if (!isCardEncaisse(card)) continue;
    let name =
      card.querySelector(".text-dark-75")?.textContent?.trim() ||
      card.getAttribute("data-livreurname")?.trim() ||
      card.querySelector("h4, h5, h6, strong, b")?.textContent?.trim() ||
      "Livreur";
    name = name.replace(/\s+/g, " ").trim();

    const tourneeId = extractTourneeIdFromCard(card);

    if (tourneeId && !seenTournees.has(tourneeId)) {
      seenTournees.add(tourneeId);
      riders.push({ name, tourneeId });
    }
  }

  // 2. If no cards found, check all links & buttons across the entire page
  if (riders.length === 0) {
    const allLinks = Array.from(root.querySelectorAll("a, button, [onclick]"));
    for (const el of allLinks) {
      const tourneeId =
        getTourneeIdFromStr(el.getAttribute("href")) ||
        getTourneeIdFromStr(el.href) ||
        getTourneeIdFromStr(el.getAttribute("onclick"));

      if (tourneeId && !seenTournees.has(tourneeId)) {
        seenTournees.add(tourneeId);
        const container = el.closest(".card, tr, .row, li, div.col, div[class*='col-']") || el;
        const name =
          container.querySelector(".text-dark-75, [data-livreurname], h4, h5, h6, strong")?.textContent?.trim() ||
          el.textContent?.trim() ||
          `Livreur_${tourneeId}`;
        riders.push({
          name: name.replace(/\s+/g, " ").trim(),
          tourneeId
        });
      }
    }
  }

  // 2b. Check restored history cards if website removed live cards (>24h cleanup)
  if (riders.length === 0) {
    const restoredCards = Array.from(
      root.querySelectorAll("#gofleet-history-cards-wrapper .js-tournee-info-container, .gofleet-history-card-item")
    );
    for (const card of restoredCards) {
      let name =
        card.querySelector(".text-dark-75")?.textContent?.trim() ||
        card.getAttribute("data-livreurname")?.trim() ||
        card.querySelector("h4, h5, h6, strong, b")?.textContent?.trim() ||
        "Livreur";
      name = name.replace(/\s+/g, " ").trim();
      const tourneeId = extractTourneeIdFromCard(card) || card.getAttribute("data-tournee-id")?.trim();
      if (tourneeId && !seenTournees.has(tourneeId)) {
        seenTournees.add(tourneeId);
        riders.push({ name, tourneeId });
      }
    }
  }

  // 3. Fallback: check if the current page itself has a tournee in its URL (e.g. TourneeEncaisement?TournneId=66668)
  if (riders.length === 0 && typeof window !== "undefined" && window.location) {
    const pageTourneeId = getTourneeIdFromStr(window.location.href);
    if (pageTourneeId && !seenTournees.has(pageTourneeId)) {
      seenTournees.add(pageTourneeId);
      let pageName = extractPageLivreurName(root);
      if (!pageName || pageName === "Livreur_Inconnu") {
        const titleEl = root.querySelector("h1, h2, h3, h4, .page-title, .subheader-title, [class*='livreur']");
        if (titleEl) {
          const txt = titleEl.textContent.replace(/tourn[ée]+|encaissement|détail|traitement/gi, "").trim();
          if (txt) pageName = txt;
        }
      }
      riders.push({
        name: pageName || `Livreur_${pageTourneeId}`,
        tourneeId: pageTourneeId,
      });
    }
  }

  return riders;
}

// Fetch TraitementLivreurExcute page for every rider on the Caissier page,
// strictly isolating data to activeDateIso + rider.tourneeId (with >24h same-day fallback).
async function fetchAllRidersNonDeliveredParcels(onProgress, explicitDateStr = null) {
  const activeDateIso =
    parseIsoDateOrNull(explicitDateStr) ||
    (typeof isCaissierPage === "function" && isCaissierPage()
      ? toIsoDateStr(getCaissierDateFilter())
      : toIsoDateStr());
  const activeDateFr = getDayAndFormattedDateFr(activeDateIso).dateFormatted;
  const riders = findRidersOnCaissierPage();
  const savedForDate = await getSavedNonDeliveredForDate(activeDateIso);
  const {
    gofleet_non_delivered_by_rider = {},
    gofleet_non_delivered_history = {},
    caissier_history = {},
  } = await new Promise((res) => {
    chrome.storage.local.get(
      { gofleet_non_delivered_by_rider: {}, gofleet_non_delivered_history: {}, caissier_history: {} },
      res
    );
  });

  const normalizeRiderKey = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const liveBoys = typeof parseRidersFromDOM === "function" ? parseRidersFromDOM().deliveryBoys : [];
  const caissierDayBoys = liveBoys.length > 0 ? liveBoys : (caissier_history[activeDateIso]?.deliveryBoys || []);
  const caissierByTournee = new Map();
  const caissierByName = new Map();
  caissierDayBoys.forEach((b) => {
    if (b?.tourneeId && b.tourneeId !== "N/A") caissierByTournee.set(String(b.tourneeId).trim(), b);
    if (b?.name) caissierByName.set(normalizeRiderKey(b.name), b);
  });

  const findCachedRiderEntry = (rider) => {
    if (!rider || !savedForDate || typeof savedForDate !== "object") return null;
    const tId = rider.tourneeId && rider.tourneeId !== "N/A" ? String(rider.tourneeId).trim() : "";
    const rName = normalizeRiderKey(rider.name);
    if (tId) {
      for (const v of Object.values(savedForDate)) {
        if (!v || typeof v !== "object") continue;
        if (v.tourneeId && String(v.tourneeId).trim() === tId && isNonDeliveredEntryForDate(v, activeDateIso, tId, true)) {
          return v;
        }
      }
    }
    if (rName) {
      for (const [k, v] of Object.entries(savedForDate)) {
        if (!v || typeof v !== "object") continue;
        const vTid = v.tourneeId && v.tourneeId !== "N/A" ? String(v.tourneeId).trim() : "";
        if (tId && vTid && tId !== vTid) continue;
        if ((normalizeRiderKey(k) === rName || normalizeRiderKey(v.livreur) === rName) && isNonDeliveredEntryForDate(v, activeDateIso, tId, true)) {
          return v;
        }
      }
    }
    return null;
  };

  if (riders.length === 0) {
    if (savedForDate && Object.keys(savedForDate).length > 0) {
      const cachedRes = { ...savedForDate };
      Object.defineProperty(cachedRes, "__fromCache", { value: true, enumerable: false });
      return cachedRes;
    }
    throw new Error(`Aucune tournée de livreur trouvée pour le ${activeDateIso} (ni dans la mémoire de l'extension).`);
  }

  console.log(`[GoFleet] Extraction de ${riders.length} tournée(s) (${activeDateIso})...`, riders);

  const results = {};
  let usedCacheCount = 0;

  // Fetch ZoneColisList once (including zone 4 & zone 8) to enrich non-delivered parcels with client name, phone, price, address
  let zoneData = null;
  if (typeof getCombinedZoneColisData === "function") {
    try {
      zoneData = await getCombinedZoneColisData();
    } catch (_) {
      zoneData = null;
    }
  } else if (typeof getZoneColisData === "function") {
    try {
      const zId = typeof getActiveZoneId === "function" ? getActiveZoneId() : 4;
      zoneData = await getZoneColisData(zId);
    } catch (_) {
      zoneData = null;
    }
  }

  for (let i = 0; i < riders.length; i++) {
    const r = riders[i];
    if (typeof onProgress === "function") {
      onProgress(i + 1, riders.length, r.name);
    }

    const rTid = r.tourneeId && r.tourneeId !== "N/A" ? String(r.tourneeId).trim() : "";
    const caissierBoy = (rTid && caissierByTournee.get(rTid)) || caissierByName.get(normalizeRiderKey(r.name)) || null;
    const caissierNonLiv = caissierBoy && typeof caissierBoy.nonLivree === "number" ? caissierBoy.nonLivree : null;

    let fetchedValid = false;
    try {
      const url = `https://tms.marjanemall.ma/Caissier/Caissier/TraitementLivreurExcute?TourneeId=${r.tourneeId}`;
      const resp = await fetch(url, { credentials: "include" });
      const redirectedToLogin = (resp.url || "").toLowerCase().includes("/account/login");
      if (resp.ok && !redirectedToLogin) {
        const html = await resp.text();
        const doc = new DOMParser().parseFromString(html, "text/html");
        const isLoginHtml = !!doc.querySelector("form[action*='Login' i], input[type='password']");
        if (!isLoginHtml) {
          const extracted = extractNonDeliveredParcelsFromDOM(doc, r.name, r.tourneeId, activeDateIso);
          const cachedPrecheck = findCachedRiderEntry(r);
          const extractedCount = (extracted.parcels || []).length;
          const cachedCount = (cachedPrecheck?.parcels || []).length;

          // Live Caissier saying nonLivree === 0 means 0 failed parcels exist on this tournee
          const caissierConfirmsZero = caissierNonLiv === 0 && extractedCount === 0;
          const hasLiveContent =
            extractedCount > 0 ||
            caissierConfirmsZero ||
            (cachedCount === 0 &&
              ((typeof extracted.totalCount === "number" && extracted.totalCount > 0) ||
                (typeof extracted.deliveredCount === "number" && extracted.deliveredCount > 0))) ||
            (cachedCount > 0 &&
              (caissierNonLiv === null || caissierNonLiv === 0) &&
              typeof extracted.deliveredCount === "number" &&
              typeof cachedPrecheck?.totalCount === "number" &&
              extracted.deliveredCount >= cachedPrecheck.totalCount);

          if (hasLiveContent) {
            if (Array.isArray(extracted.parcels) && extracted.parcels.length > 0) {
              if (zoneData) {
                extracted.parcels = enrichParcelsWithZoneData(extracted.parcels, zoneData);
              }
              extracted.parcels = await enrichParcelsWithHistoryApi(extracted.parcels, { maxCount: 25, concurrency: 4 });
            }
            const resolvedName =
              extracted.livreur && extracted.livreur !== "Livreur_Inconnu" ? extracted.livreur : r.name;
            const resolvedDelivered =
              extracted.deliveredCount > 0
                ? extracted.deliveredCount
                : caissierBoy
                  ? Number(caissierBoy.livree) || 0
                  : 0;
            const resolvedTotal =
              extracted.totalCount > 0
                ? extracted.totalCount
                : caissierBoy
                  ? Number(caissierBoy.totalColis) || resolvedDelivered + extractedCount
                  : resolvedDelivered + extractedCount;
            results[resolvedName] = {
              ...extracted,
              livreur: resolvedName,
              tourneeId: r.tourneeId,
              date: activeDateFr,
              dateIso: activeDateIso,
              deliveredCount: resolvedDelivered,
              totalCount: resolvedTotal,
            };
            fetchedValid = true;
          }
        }
      } else {
        console.warn(`[GoFleet] Lien indisponible HTTP ${resp.status} pour tournée ${r.tourneeId}`);
      }
    } catch (err) {
      console.error(`[GoFleet] Erreur extraction livreur ${r.name} (${r.tourneeId}):`, err);
    }

    // Website removes parcel links/tables after 24h -> fallback ONLY to same-day + same-tournee cache
    if (!fetchedValid) {
      const cached = caissierNonLiv === 0 ? null : findCachedRiderEntry(r);
      if (cached) {
        const resolvedName = cached.livreur || r.name;
        const cachedTid = cached.tourneeId && cached.tourneeId !== "N/A" ? String(cached.tourneeId) : r.tourneeId;
        results[resolvedName] = {
          ...cached,
          livreur: resolvedName,
          tourneeId: cachedTid,
          date: cached.date || activeDateFr,
          dateIso: parseIsoDateOrNull(cached.dateIso || cached.date) || activeDateIso,
          fromCache: true,
        };
        usedCacheCount++;
        console.log(`[GoFleet] Fallback mémoire extension pour ${resolvedName} (${activeDateIso}).`);
      } else if (caissierNonLiv === 0) {
        results[r.name] = {
          livreur: r.name,
          tourneeId: r.tourneeId,
          date: activeDateFr,
          dateIso: activeDateIso,
          deliveredCount: Number(caissierBoy.livree) || 0,
          totalCount: Number(caissierBoy.totalColis) || 0,
          parcels: [],
        };
      }
    }
  }

  // Merge safely without wiping archived parcels on >24h empty HTML and without mixing dates
  const nextCurrentMap = { ...gofleet_non_delivered_by_rider };
  const rawPrevDateMap = gofleet_non_delivered_history[activeDateIso] || {};
  const nextDateMap = {};
  Object.entries(rawPrevDateMap).forEach(([k, v]) => {
    if (isNonDeliveredEntryForDate(v, activeDateIso, null, true)) {
      nextDateMap[k] = v;
    }
  });

  Object.entries(results).forEach(([riderName, entry]) => {
    const existingGlobal = nextCurrentMap[riderName];
    const existingGlobalIso = parseIsoDateOrNull(existingGlobal?.dateIso || existingGlobal?.date);
    const existingDate = nextDateMap[riderName];
    const entryCount = (entry?.parcels || []).length;
    const confirmedLiveUpdate = !entry.fromCache && (entryCount > 0 || (entry.deliveredCount || 0) > 0 || (entry.totalCount || 0) > 0);

    if (confirmedLiveUpdate || !existingDate || (existingDate.parcels || []).length === 0) {
      nextDateMap[riderName] = entry;
    }
    if (!existingGlobalIso || activeDateIso >= existingGlobalIso) {
      if (confirmedLiveUpdate || !existingGlobal || (existingGlobal.parcels || []).length === 0) {
        nextCurrentMap[riderName] = entry;
      }
    }
  });

  const nextHistoryMap = {
    ...gofleet_non_delivered_history,
    [activeDateIso]: nextDateMap,
  };

  await new Promise((res) => {
    chrome.storage.local.set(
      {
        gofleet_non_delivered_by_rider: nextCurrentMap,
        gofleet_non_delivered_history: nextHistoryMap,
      },
      res
    );
  });

  syncNonDeliveredToDb(activeDateIso, nextDateMap);

  if (usedCacheCount > 0 && usedCacheCount === Object.keys(results).length) {
    Object.defineProperty(results, "__fromCache", { value: true, enumerable: false });
  }

  return results;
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

// Build and download the Excel workbook with one sheet per rider and analytics dashboard (Ajourné vs Annulé separated, no CRBT, no returns)
async function buildAndDownloadNonDeliveredWorkbook(map, deliveryBoys = [], targetDateStr = null) {
  const riderNames = Object.keys(map || {});
  if (riderNames.length === 0) {
    alert("Aucun colis non livré (ajourné ou annulé) trouvé.");
    return false;
  }

  // Resolve export date from explicit targetDateStr or unique/dominant date in map
  let exportDateIso = parseIsoDateOrNull(targetDateStr);
  if (!exportDateIso) {
    const dateCounts = {};
    riderNames.forEach((n) => {
      const r = map[n] || {};
      const rIso = parseIsoDateOrNull(r.dateIso || r.date);
      if (rIso) dateCounts[rIso] = (dateCounts[rIso] || 0) + 1;
    });
    const sortedDates = Object.entries(dateCounts).sort((a, b) => b[1] - a[1]);
    exportDateIso = sortedDates.length > 0 ? sortedDates[0][0] : toIsoDateStr();
  }

  const normalizeKey = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  const deliveryByRider = new Map();
  const deliveryByTournee = new Map();
  (deliveryBoys || []).forEach((b) => {
    if (!b) return;
    if (b.name) deliveryByRider.set(normalizeKey(b.name), b);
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

    let dbMatch = rTid ? deliveryByTournee.get(rTid) : null;
    if (!dbMatch) {
      const cand = deliveryByRider.get(normalizeKey(name));
      if (cand) {
        const cTid = cand.tourneeId && cand.tourneeId !== "N/A" ? String(cand.tourneeId).trim() : "";
        if (!rTid || !cTid || rTid === cTid) dbMatch = cand;
      }
    }

    const validParcels =
      r.fromCache && dbMatch && Number(dbMatch.nonLivree) === 0
        ? []
        : filterParcelsForDayAndTournee(r.parcels || [], rIso, rTid).filter((p) => p && !isReturnParcel(p));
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

    const rDayInfo = getDayAndFormattedDateFr(r.date || null);

    riderStats.push({
      livreur: name,
      tourneeId: r.tourneeId || "N/A",
      date: r.date ? rDayInfo.dayFull : "",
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
    return false;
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
  const { dayName, dayFull, dateFile } = getDayAndFormattedDateFr(exportDateIso);

  // A) XlsxPopulate Rich Modern Export
  if (typeof XlsxPopulate !== "undefined") {
    try {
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

        let cleanName = (riderName || "Livreur").replace(/[\\/?*[\]:]/g, "_").trim();
        if (cleanName.length > 28) cleanName = cleanName.substring(0, 28).trim();
        let safeName = cleanName || "Livreur";
        let c = 1;
        while (existingSheets.has(safeName.toLowerCase())) {
          safeName = `${cleanName.substring(0, 25)}_${c++}`;
        }
        existingSheets.add(safeName.toLowerCase());

        const wsRider = wb.addSheet(safeName);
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
    } catch (e) {
      console.warn("XlsxPopulate generation error, falling back to SheetJS:", e);
    }
  }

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
  wsSummary["!cols"] = [{ wch: 22 }, { wch: 20 }, { wch: 36 }, { wch: 12 }, { wch: 14 }, { wch: 48 }, { wch: 70 }];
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

    let cleanName = (riderName || "Livreur").replace(/[\\/?*[\]:]/g, "_").trim();
    if (cleanName.length > 28) cleanName = cleanName.substring(0, 28).trim();
    let safeName = cleanName || "Livreur";
    let c = 1;
    while (existingSheets.has(safeName.toLowerCase())) {
      safeName = `${cleanName.substring(0, 25)}_${c++}`;
    }
    existingSheets.add(safeName.toLowerCase());
    XLSX.utils.book_append_sheet(wb, ws, safeName);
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

// Single-page direct export for TraitementLivreurExcute
function exportNonDeliveredExcelFromPage() {
  const liveData = extractNonDeliveredParcelsFromDOM();
  saveNonDeliveredParcelsToStorage(liveData).then(async (saveRes) => {
    const targetIso = saveRes?.dateIso || toIsoDateStr(liveData.date);
    const sameDayMap = await getSavedNonDeliveredForDate(targetIso);
    const entryToExport = saveRes?.entry || liveData;
    if (entryToExport && (entryToExport.parcels || []).length > 0) {
      sameDayMap[entryToExport.livreur] = entryToExport;
    } else if (entryToExport && sameDayMap[entryToExport.livreur]) {
      sameDayMap[entryToExport.livreur] = entryToExport;
    }
    const res = await new Promise((r) =>
      chrome.storage.local.get({ caissier_history: {}, deliveryBoys: [], deliveryBoysDate: "" }, r)
    );
    const histBoys = (res.caissier_history || {})[targetIso]?.deliveryBoys || [];
    const fallbackBoys =
      parseIsoDateOrNull(res.deliveryBoysDate) === targetIso ? res.deliveryBoys || [] : [];
    buildAndDownloadNonDeliveredWorkbook(
      sameDayMap,
      histBoys.length > 0 ? histBoys : fallbackBoys,
      targetIso
    );
  });
}

// Multi-rider direct export for Caissier/Caissier
async function exportAllCaissierRidersExcel() {
  const btn = document.getElementById("gofleet-caissier-btn-export-non-delivered");
  const origHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" style="width:14px;height:14px;border:2px solid transparent;border-top:2px solid white;border-radius:50%;animation:spin 0.6s linear infinite;display:inline-block;margin-right:6px;vertical-align:middle;"></span> <span>Recherche des livreurs...</span>`;
  }
  if (typeof showToast === "function") {
    showToast("Recherche des tournées et extraction des colis non livrés...", { type: "info", duration: 3000 });
  }

  try {
    const results = await fetchAllRidersNonDeliveredParcels((curr, total, name) => {
      if (btn) {
        btn.innerHTML = `<span class="spinner" style="width:14px;height:14px;border:2px solid transparent;border-top:2px solid white;border-radius:50%;animation:spin 0.6s linear infinite;display:inline-block;margin-right:6px;vertical-align:middle;"></span> <span>Livreur ${curr}/${total} (${name})...</span>`;
      }
    });

    const riderNames = Object.keys(results);
    if (riderNames.length === 0) {
      alert("Aucune tournée n'a pu être chargée.");
      return;
    }

    let totalParcels = 0;
    riderNames.forEach((r) => {
      totalParcels += (results[r]?.parcels || []).length;
    });

    if (totalParcels === 0) {
      alert("Tous les colis de toutes les tournées de cette page sont livrés.\nAucun colis en échec/annulé/refusé à exporter.");
      return;
    }

    const activeDateIso =
      typeof isCaissierPage === "function" && isCaissierPage()
        ? toIsoDateStr(getCaissierDateFilter())
        : toIsoDateStr();
    const liveDeliveryBoys = typeof parseRidersFromDOM === "function" ? parseRidersFromDOM().deliveryBoys : [];
    const { deliveryBoys: storedDeliveryBoys = [], deliveryBoysDate = "", caissier_history = {} } = await new Promise((res) => {
      chrome.storage.local.get({ deliveryBoys: [], deliveryBoysDate: "", caissier_history: {} }, res);
    });
    const historyDeliveryBoys = caissier_history[activeDateIso]?.deliveryBoys || [];
    const sameDateStoredBoys =
      parseIsoDateOrNull(deliveryBoysDate) === activeDateIso ? storedDeliveryBoys : [];
    const deliveryBoys =
      liveDeliveryBoys.length > 0
        ? liveDeliveryBoys
        : historyDeliveryBoys.length > 0
          ? historyDeliveryBoys
          : sameDateStoredBoys;

    await buildAndDownloadNonDeliveredWorkbook(results, deliveryBoys, activeDateIso);

    const cacheNote = results.__fromCache ? " (données récupérées depuis la mémoire >24h)" : "";
    const successMsg = `✅ Exportation réussie : ${totalParcels} colis non livrés exportés (${riderNames.length} livreur(s))${cacheNote} !`;
    if (typeof showToast === "function") {
      showToast(successMsg, { type: "success", duration: 4000 });
    } else {
      alert(successMsg);
    }
  } catch (err) {
    console.error("Erreur export caissier:", err);
    alert(`Erreur d'exportation : ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

// Export "Données des Livreurs" Excel directly from the Caissier page (mirrors popup #exportLivreur)
async function exportCaissierDeliveryBoysExcel() {
  const btn = document.getElementById("gofleet-caissier-btn-export-delivery");
  const origHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" style="width:14px;height:14px;border:2px solid transparent;border-top:2px solid white;border-radius:50%;animation:spin 0.6s linear infinite;display:inline-block;margin-right:6px;vertical-align:middle;"></span> <span>Préparation Excel...</span>`;
  }

  try {
    const activeDateIso =
      typeof isCaissierPage === "function" && isCaissierPage()
        ? toIsoDateStr(getCaissierDateFilter())
        : toIsoDateStr();
    const liveDeliveryBoys = typeof parseRidersFromDOM === "function" ? parseRidersFromDOM().deliveryBoys : [];
    const { deliveryBoys: storedDeliveryBoys = [], deliveryBoysDate = "", caissier_history = {} } = await new Promise((res) => {
      chrome.storage.local.get({ deliveryBoys: [], deliveryBoysDate: "", caissier_history: {} }, res);
    });

    const sameDateStoredBoys =
      parseIsoDateOrNull(deliveryBoysDate) === activeDateIso ? storedDeliveryBoys : [];
    let deliveryBoys =
      liveDeliveryBoys.length > 0
        ? liveDeliveryBoys
        : caissier_history[activeDateIso]?.deliveryBoys || sameDateStoredBoys;

    if (!deliveryBoys || deliveryBoys.length === 0) {
      alert("Aucune donnée de livreur trouvée sur cette page ou dans l'historique.");
      return;
    }

    // If live cards exist on the page, refresh/cache non-delivered parcels first (with >24h cache fallback)
    const liveRiders = typeof findRidersOnCaissierPage === "function" ? findRidersOnCaissierPage() : [];
    if (liveRiders.length > 0) {
      try {
        await fetchAllRidersNonDeliveredParcels((curr, total) => {
          if (btn) {
            btn.innerHTML = `<span class="spinner" style="width:14px;height:14px;border:2px solid transparent;border-top:2px solid white;border-radius:50%;animation:spin 0.6s linear infinite;display:inline-block;margin-right:6px;vertical-align:middle;"></span> <span>Analyse livreur ${curr}/${total}...</span>`;
          }
        });
      } catch (e) {
        console.warn("[GoFleet] Refresh non-livrés ignoré (fallback cache):", e);
      }
    }

    await buildDeliveryExcelWorkbook(deliveryBoys, activeDateIso);
    if (typeof showToast === "function") {
      showToast(`✅ Excel Données des Livreurs (${activeDateIso}) téléchargé !`, { type: "success", duration: 3500 });
    }
  } catch (err) {
    console.error("Erreur export Données des Livreurs:", err);
    alert(`Erreur d'exportation : ${err.message}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

// In-page buttons for Caissier/Caissier
function mountCaissierExportButton() {
  if (!isCaissierPage()) return;

  const bannerActions = document.getElementById("gofleet-banner-actions");

  let btnDelivery = document.getElementById("gofleet-caissier-btn-export-delivery");
  if (!btnDelivery) {
    btnDelivery = document.createElement("button");
    btnDelivery.id = "gofleet-caissier-btn-export-delivery";
    btnDelivery.type = "button";
    Object.assign(btnDelivery.style, {
      display: "inline-flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "13px",
      fontWeight: "700",
      color: "#ffffff",
      background: "linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)",
      border: "none",
      padding: "9px 18px",
      borderRadius: "8px",
      cursor: "pointer",
      boxShadow: "0 2px 8px rgba(0, 0, 0, 0.2)",
      transition: "all 0.2s ease",
      verticalAlign: "middle",
    });
    btnDelivery.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"></path>
        <path d="M15 18H9"></path>
        <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"></path>
        <circle cx="17" cy="18" r="2"></circle>
        <circle cx="7" cy="18" r="2"></circle>
      </svg>
      <span>Données des Livreurs (Excel)</span>
    `;
    btnDelivery.onmouseover = () => {
      btnDelivery.style.opacity = "0.92";
      btnDelivery.style.transform = "translateY(-1px)";
    };
    btnDelivery.onmouseout = () => {
      btnDelivery.style.opacity = "1";
      btnDelivery.style.transform = "translateY(0)";
    };
    btnDelivery.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      exportCaissierDeliveryBoysExcel();
    });
  }

  let btn = document.getElementById("gofleet-caissier-btn-export-non-delivered");
  if (!btn) {
    btn = document.createElement("button");
    btn.id = "gofleet-caissier-btn-export-non-delivered";
    btn.type = "button";
    Object.assign(btn.style, {
      display: "inline-flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "13px",
      fontWeight: "700",
      color: "#ffffff",
      background: "linear-gradient(135deg, #0d9488 0%, #059669 100%)",
      border: "none",
      padding: "9px 18px",
      borderRadius: "8px",
      cursor: "pointer",
      boxShadow: "0 2px 8px rgba(0, 0, 0, 0.2)",
      transition: "all 0.2s ease",
      verticalAlign: "middle",
    });
    btn.innerHTML = `
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
        <polyline points="14 2 14 8 20 8"></polyline>
        <path d="M16 13H8"></path>
        <path d="M16 17H8"></path>
        <path d="M10 9H8"></path>
      </svg>
      <span>Export Non Livrés (Multi-Feuilles Excel)</span>
    `;

    btn.onmouseover = () => {
      btn.style.opacity = "0.92";
      btn.style.transform = "translateY(-1px)";
    };
    btn.onmouseout = () => {
      btn.style.opacity = "1";
      btn.style.transform = "translateY(0)";
    };
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      exportAllCaissierRidersExcel();
    });
  }

  // If the restored history banner is present, place both buttons directly inside its action area
  if (bannerActions) {
    btnDelivery.style.margin = "0";
    btn.style.margin = "0";
    if (btnDelivery.parentElement !== bannerActions) bannerActions.appendChild(btnDelivery);
    if (btn.parentElement !== bannerActions) bannerActions.appendChild(btn);
    return;
  }

  // Otherwise (live Caissier view), place them in the page form/toolbar if not already mounted
  btnDelivery.style.margin = "8px 6px";
  btn.style.margin = "8px 6px";
  if (btn.parentElement && btnDelivery.parentElement) return;

  const dateInput = document.querySelector(
    "input[name='dateFilter'], input#dateFilter, input[type='date']"
  );
  if (dateInput) {
    const parentForm = dateInput.closest("form") || dateInput.parentElement;
    const submitBtn = parentForm?.querySelector("button[type='submit'], input[type='submit'], .btn-primary, button.btn");
    if (submitBtn && submitBtn.parentElement) {
      submitBtn.parentElement.appendChild(btnDelivery);
      submitBtn.parentElement.appendChild(btn);
      return;
    }
    if (parentForm) {
      parentForm.appendChild(btnDelivery);
      parentForm.appendChild(btn);
      return;
    }
  }

  const mount = findTourneeMountPoint();
  if (mount && mount.parentElement) {
    mount.parentElement.insertBefore(btnDelivery, mount);
    mount.parentElement.insertBefore(btn, mount);
  }
}

// Auto-cache non-delivered parcels when on TraitementLivreurExcute page (only if tournée is Encaissé)
if (isTraitementLivreurPage()) {
  const runEncaisseAutoCache = () => {
    if (!isCardEncaisse(document)) return;
    const data = extractNonDeliveredParcelsFromDOM();
    if (data && data.parcels && data.parcels.length > 0) {
      saveNonDeliveredParcelsToStorage(data);
    }
  };
  setTimeout(runEncaisseAutoCache, 2200);
  setTimeout(runEncaisseAutoCache, 4500);
}

// Auto-mount button on Caissier page & trigger one-time background backfill for missing parcel details
if (isCaissierPage()) {
  setTimeout(mountCaissierExportButton, 800);
  setTimeout(mountCaissierExportButton, 2000);
  setTimeout(backfillMissingParcelInfoInDb, 5500);
}
// --- End TraitementLivreurExcute Non-Delivered Parcels Export Module ---
// =========================================================================

function printAllRetourTicketsWithIframes() {
  const allRows = document.querySelectorAll("tr");
  const printUrls = [];

  allRows.forEach((row) => {
    const statusCell = row.querySelector("td:nth-child(6) p");
    if (statusCell && statusCell.textContent.includes("Affecté livreur")) {
      const printBtn = row.querySelector("a[href*='PrintRetourTicket']");
      if (printBtn) {
        const printUrl = printBtn.href.startsWith("http")
          ? printBtn.href
          : `https://tms.marjanemall.ma${printBtn.getAttribute("href")}`;
        printUrls.push(printUrl);
      }
    }
  });

  console.log(`🔍 Found ${printUrls.length} retour tickets...`);

  let index = 0;

  function loadAndPrintNext() {
    if (index >= printUrls.length) return;

    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    iframe.src = printUrls[index];

    iframe.onload = () => {
      try {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        alert(`🖨️ Printed: ${printUrls[index]}`);
      } catch (e) {
        console.warn("⚠️ Cannot print iframe:", e);
      }

      setTimeout(() => {
        iframe.remove();
        index++;
        loadAndPrintNext();
      }, 5000);
    };

    document.body.appendChild(iframe);
  }

  loadAndPrintNext();
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.action === "printRetourIframes") {
    printAllRetourTicketsWithIframes();
  }
});

var modalObserver = null;
if (
  document.body &&
  document.body instanceof Node &&
  (document.getElementById("js-affectation-coliszone-modal-body") ||
    window.location.pathname.toLowerCase().includes("affectation") ||
    window.location.pathname.toLowerCase().includes("tournee") ||
    window.location.pathname.toLowerCase().includes("hub") ||
    window.location.pathname.toLowerCase().includes("caissier"))
) {
  modalObserver = new MutationObserver(() => {
    const modalBody = document.getElementById(
      "js-affectation-coliszone-modal-body"
    );
    if (!modalBody) return;

    const forbiddenImg = modalBody.querySelector(
      '#js-colis-livreur-img[src$="forbidden.png"]'
    );
    const zoneText = modalBody.querySelector("#js-colis-livreur-zone-name-text");
    const affectButton = document.getElementById("js-affect-colis-to-zone-btn");
    console.log("Found button:", affectButton);

    if (
      forbiddenImg &&
      zoneText &&
      zoneText.textContent.includes("Zone Expédition vers l'entrepôt") &&
      affectButton &&
      affectButton.style.display !== "none"
    ) {
      console.log("🚫 Forbidden zone detected, hiding affect button");
      affectButton.remove();
    }
  });

  modalObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message && message.action === "ping") {
    sendResponse({ status: "ok" });
    return true;
  }

  if (message.action === "collectAllCaissierRidersParcels") {
    (async () => {
      const activeDateIso =
        typeof isCaissierPage === "function" && isCaissierPage()
          ? toIsoDateStr(getCaissierDateFilter())
          : toIsoDateStr();
      try {
        const data = await fetchAllRidersNonDeliveredParcels();
        const liveDeliveryBoys =
          typeof parseRidersFromDOM === "function" ? parseRidersFromDOM().deliveryBoys : [];
        const { caissier_history = {}, deliveryBoys: storedDeliveryBoys = [], deliveryBoysDate = "" } = await new Promise((res) => {
          chrome.storage.local.get({ caissier_history: {}, deliveryBoys: [], deliveryBoysDate: "" }, res);
        });
        const sameDateStoredBoys =
          parseIsoDateOrNull(deliveryBoysDate) === activeDateIso ? storedDeliveryBoys : [];
        const deliveryBoys =
          liveDeliveryBoys.length > 0
            ? liveDeliveryBoys
            : caissier_history[activeDateIso]?.deliveryBoys || sameDateStoredBoys;
        sendResponse({ status: "ok", data, date: activeDateIso, deliveryBoys });
      } catch (err) {
        sendResponse({ status: "error", message: err.message, date: activeDateIso });
      }
    })();
    return true; // async response
  }

  if (message.action === "collectNonDeliveredParcels") {
    try {
      const data = extractNonDeliveredParcelsFromDOM();
      saveNonDeliveredParcelsToStorage(data)
        .then((saveRes) => {
          sendResponse({
            status: "ok",
            data: saveRes?.entry || data,
            date: saveRes?.dateIso || toIsoDateStr(data.date),
          });
        })
        .catch(() => {
          sendResponse({ status: "ok", data, date: toIsoDateStr(data.date) });
        });
      return true; // async response
    } catch (e) {
      sendResponse({ status: "error", message: e.message });
      return true;
    }
  }

  if (message.action === "searchTracking") {
    const trackingToFind = message.trackingToFind.trim();

    (async () => {
      // Select all Colis elements in the page
      const colisElements = document.querySelectorAll(
        ".text-green.font-weight-bold"
      );

      const colisNumbers = [...colisElements]
        .map((el) => {
          const match = el.textContent.match(/([G][A-Z]{2}\d{6,})|([0-9]{20})/);
          if (match) return match[0].trim();
          return null;
        })
        .filter(Boolean);

      let foundColis = null;
      let trackingResult = null;

      for (const colisNum of colisNumbers) {
        const rawCode = String(colisNum || "").trim().toUpperCase();
        const apiColisNum = /[A-Z]$/i.test(rawCode) ? rawCode : `${rawCode}A`;

        try {
          const response = await fetch(
            `https://tms.marjanemall.ma/AffectationLivreur/Affectation/GetColisHistorique?cab=${apiColisNum}`,
            { credentials: "include" }
          );
          const data = await response.json();

          // Ensure we can handle array or single object
          const colisList = Array.isArray(data.data) ? data.data : [data.data];

          for (const colisItem of colisList) {
            const code = colisItem?.ColisNum?.trim();

            if (code === trackingToFind) {
              foundColis = apiColisNum;
              trackingResult = colisItem.TrackingCode;
              break;
            }
          }

          if (foundColis) break;
        } catch (error) {
          console.error("Erreur fetch pour", colisNum, ":", error);
        }
      }

      sendResponse({
        found: !!foundColis,
        colisNumber: foundColis,
        trackingCode: trackingResult,
      });
    })();

    return true; // keep channel open for async
  }
});

// --- Start Consultation page calls check ---
function parseJsonDateTime(dateStr, timeStr) {
  if (!dateStr || !timeStr) return new Date();
  const [day, month, year] = dateStr.split("/").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  return new Date(year, month - 1, day, hour, minute);
}

// --- Start Consultation & Traitement Livreur parcel & calls check ---
function extractClientName(rootItem, card) {
  // 1. Try from API rootItem or json
  if (rootItem && typeof rootItem === "object") {
    const candidate = rootItem.Client ||
                      rootItem.NomClient ||
                      rootItem.Nom_Client ||
                      rootItem.Destinataire ||
                      rootItem.NomDestinataire ||
                      rootItem.Nom_Destinataire ||
                      rootItem.CustomerName ||
                      rootItem.Customer ||
                      rootItem.ClientName ||
                      rootItem.ReceiverName ||
                      rootItem.Consignee ||
                      rootItem.Nom ||
                      (rootItem.Colis && (rootItem.Colis.Client || rootItem.Colis.NomClient || rootItem.Colis.Destinataire));
    if (candidate && typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }

  // 2. Try from card DOM
  if (card && card.querySelector) {
    const attrName = card.getAttribute("data-client") ||
                     card.getAttribute("data-clientname") ||
                     card.getAttribute("data-destinataire") ||
                     card.getAttribute("data-customer");
    if (attrName && attrName.trim()) return attrName.trim();

    const selectors = [
      ".js-client-name",
      ".client-name",
      ".client",
      ".nom-client",
      ".js-destinataire",
      ".destinataire",
      ".customer-name",
      ".customer"
    ];
    for (const sel of selectors) {
      const el = card.querySelector(sel);
      if (el && el.textContent.trim()) {
        const text = el.textContent.replace(/^client\s*[:：]?\s*/i, "").replace(/^destinataire\s*[:：]?\s*/i, "").trim();
        if (text) return text;
      }
    }

    const isLabelOnlyVal = (v) =>
      /^(?:prix|montant|crbt|client|t[ée]l(?:[ée]phone)?|phone|adresse|livreur|statut|motif|raison)\s*[:：]/i.test(String(v || "").trim());
    const elements = card.querySelectorAll(".card-body div, div.mb-1, div, p, span, label, td, th, dt, dd, b, strong");
    for (const el of elements) {
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      const match = text.match(/^(?:client|destinataire|dest|nom)\s*[:：]\s*([^\r\n]{2,})/i);
      if (match && match[1]) {
        const cleaned = match[1].replace(/\s+(?:t[ée]l(?:[ée]phone)?|adresse|prix|montant|statut)\s*[:：].*$/i, "").trim();
        if (cleaned && !isLabelOnlyVal(cleaned)) return cleaned;
      } else if (/^(?:client|destinataire)\s*[:：]?$/i.test(text) && el.nextElementSibling) {
        const sib = (el.nextElementSibling.textContent || "").replace(/\s+/g, " ").trim();
        if (sib && !isLabelOnlyVal(sib)) return sib;
      }
    }
  }

  return null;
}

function extractPrice(rootItem, card) {
  // 1. Try from API rootItem
  if (rootItem && typeof rootItem === "object") {
    const candidate = rootItem.Prix != null ? rootItem.Prix :
                     (rootItem.Montant != null ? rootItem.Montant :
                     (rootItem.CRBT != null ? rootItem.CRBT :
                     (rootItem.MontantCRBT != null ? rootItem.MontantCRBT :
                     (rootItem.Price != null ? rootItem.Price :
                     (rootItem.Total != null ? rootItem.Total :
                     (rootItem.Valeur != null ? rootItem.Valeur :
                     (rootItem.MontantTotal != null ? rootItem.MontantTotal :
                     (rootItem.PrixTotal != null ? rootItem.PrixTotal :
                     (rootItem.CodAmount != null ? rootItem.CodAmount :
                     (rootItem.Colis && (rootItem.Colis.Prix || rootItem.Colis.Montant || rootItem.Colis.CRBT)))))))))));
    if (candidate !== null && candidate !== undefined && candidate !== "") {
      const num = parseFloat(String(candidate).replace(/[^\d.,]/g, "").replace(",", "."));
      if (!isNaN(num)) {
        return `${num.toFixed(2)} DH`;
      }
      return String(candidate).trim();
    }
  }

  // 2. Try from card DOM
  if (card && card.querySelector) {
    const attrPrice = card.getAttribute("data-price") ||
                      card.getAttribute("data-prix") ||
                      card.getAttribute("data-montant") ||
                      card.getAttribute("data-crbt");
    if (attrPrice && attrPrice.trim()) {
      const num = parseFloat(attrPrice.replace(/[^\d.,]/g, "").replace(",", "."));
      if (!isNaN(num)) return `${num.toFixed(2)} DH`;
      return attrPrice.trim();
    }

    const selectors = [
      ".js-prix",
      ".prix",
      ".price",
      ".montant",
      ".crbt",
      ".js-crbt",
      ".js-montant"
    ];
    for (const sel of selectors) {
      const el = card.querySelector(sel);
      if (el && el.textContent.trim()) {
        const text = el.textContent.trim();
        const num = parseFloat(text.replace(/[^\d.,]/g, "").replace(",", "."));
        if (!isNaN(num)) return `${num.toFixed(2)} DH`;
        return text;
      }
    }

    const elements = card.querySelectorAll("p, span, div, label, td, b, strong");
    for (const el of elements) {
      if (el.children.length === 0) {
        const text = el.textContent.trim();
        const match = text.match(/(?:crbt|prix|montant|total)\s*[:：]?\s*([\d\s.,]+)\s*(?:dh|mad)?/i) ||
                      text.match(/\b([\d\s.,]+)\s*(?:dh|mad)\b/i);
        if (match && match[1]) {
          const num = parseFloat(match[1].replace(/\s/g, "").replace(",", "."));
          if (!isNaN(num)) {
            return `${num.toFixed(2)} DH`;
          }
        }
      }
    }
  }

  return null;
}

function extractAddress(rootItem, card) {
  // 1. Try from API rootItem or json
  if (rootItem && typeof rootItem === "object") {
    const candidate =
      rootItem.Adresse ||
      rootItem.AdresseClient ||
      rootItem.Adresse_Client ||
      rootItem.AdresseDestinataire ||
      rootItem.Adresse_Destinataire ||
      rootItem.Address ||
      rootItem.CustomerAddress ||
      rootItem.DeliveryAddress ||
      rootItem.Destination ||
      (rootItem.Colis &&
        (rootItem.Colis.Adresse ||
          rootItem.Colis.Address ||
          rootItem.Colis.AdresseClient));
    if (candidate && typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }

  // 2. Try from card DOM
  if (card && card.querySelector) {
    const attrAddr =
      card.getAttribute("data-adresse") ||
      card.getAttribute("data-address") ||
      card.getAttribute("data-destination");
    if (attrAddr && attrAddr.trim()) return attrAddr.trim();

    const selectors = [
      ".js-adresse",
      ".adresse",
      ".address",
      ".customer-address",
      ".destinataire-adresse",
    ];
    for (const sel of selectors) {
      const el = card.querySelector(sel);
      if (el && el.textContent.trim()) {
        const text = el.textContent
          .replace(/^adresse\s*[:：]?\s*/i, "")
          .trim();
        if (text) return text;
      }
    }

    const elements = card.querySelectorAll("p, span, div, label, td, b, strong");
    for (const el of elements) {
      if (el.children.length === 0) {
        const text = el.textContent.trim();
        const match = text.match(/(?:adresse|dest(?:ination)?)\s*[:：]\s*(.+)/i);
        if (match && match[1]) {
          return match[1].trim();
        }
      }
    }
  }

  return null;
}

// In-memory & session cache for ZoneColisList data (keyed by zoneId)
var zoneColisCacheByZone = typeof zoneColisCacheByZone !== "undefined" ? zoneColisCacheByZone : {};
var zoneColisFetchPromiseByZone = typeof zoneColisFetchPromiseByZone !== "undefined" ? zoneColisFetchPromiseByZone : {};
var ZONE_CACHE_TTL = 3 * 60 * 1000; // 3 minutes

async function getZoneColisData(zoneId = 4) {
  const zKey = String(zoneId || 4);
  const now = Date.now();
  const mem = zoneColisCacheByZone[zKey];
  if (mem && now - mem.timestamp < ZONE_CACHE_TTL) {
    return mem.data;
  }

  // Check sessionStorage
  try {
    const stored = sessionStorage.getItem(`gof_zone_colis_${zKey}`);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (
        parsed &&
        parsed.timestamp &&
        now - parsed.timestamp < ZONE_CACHE_TTL &&
        parsed.data
      ) {
        zoneColisCacheByZone[zKey] = { timestamp: parsed.timestamp, data: parsed.data };
        return parsed.data;
      }
    }
  } catch (e) {
    // ignore sessionStorage errors
  }

  if (zoneColisFetchPromiseByZone[zKey]) {
    return zoneColisFetchPromiseByZone[zKey];
  }

  zoneColisFetchPromiseByZone[zKey] = (async () => {
    try {
      const targetUrl = `https://tms.marjanemall.ma/Hub/Consultation/ZoneColisList?zoneId=${zoneId}`;
      const response = await fetch(targetUrl, { credentials: "include" });
      if (!response.ok) {
        const failTs = Date.now();
        zoneColisCacheByZone[zKey] = { timestamp: failTs, data: {}, failed: true };
        try {
          sessionStorage.setItem(
            `gof_zone_colis_${zKey}`,
            JSON.stringify({ timestamp: failTs, data: {}, failed: true })
          );
        } catch (_) {}
        console.warn(`GoFleet: ZoneColisList (zone ${zKey}) HTTP ${response.status} — ignoré temporairement.`);
        return {};
      }
      const html = await response.text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      const colisData = {};

      const addColisItem = (colisNumber, clientName, price, address, phone, livreur) => {
        if (!colisNumber) return;
        const clean = (val) => {
          if (!val) return null;
          const t = val.trim();
          return t.length > 0 ? t : null;
        };

        let formattedPrice = clean(price);
        if (formattedPrice) {
          const num = parseFloat(formattedPrice.replace(/[^\d.,]/g, "").replace(",", "."));
          if (!isNaN(num)) {
            formattedPrice = `${num.toFixed(2)} DH`;
          }
        }

        const cleanCode = colisNumber.toUpperCase().trim();
        const baseCode = cleanCode.replace(/A$/, "");

        const item = {
          colis: cleanCode,
          client: clean(clientName),
          price: formattedPrice,
          address: clean(address),
          phone: clean(phone),
          livreur: clean(livreur)
        };

        colisData[cleanCode] = item;
        colisData[baseCode] = item;
        colisData[baseCode + "A"] = item;
      };

      // 1. Try parsing cards (.js-colis-details-row)
      const cardElements = Array.from(
        doc.querySelectorAll(".js-colis-details-row, #js-colis-list-infos .card, .card-custom")
      );

      if (cardElements.length > 0) {
        cardElements.forEach((card) => {
          const colisEl =
            card.querySelector(".text-green") ||
            card.querySelector(".card-header");
          const colisText = colisEl ? colisEl.textContent.trim() : card.textContent;
          const colisMatch = colisText.match(/Colis\s*N°\s*([A-Za-z0-9]+)/i);
          if (!colisMatch) return;

          const colisNumber = colisMatch[1].trim();

          const divs = Array.from(card.querySelectorAll(".card-body div, div.mb-1, div, p, span, li"));
          let clientName = null;
          let phone = null;
          let address = null;
          let price = null;
          let livreur = null;

          divs.forEach((d) => {
            const txt = (d.textContent || "").replace(/\s+/g, " ").trim();
            if (!clientName && /^Client\s*[:：]/i.test(txt)) {
              clientName = txt.replace(/^Client\s*[:：]\s*/i, "").trim() || null;
            } else if (!phone && /^T[ée]l(?:[ée]phone)?\s*[:：]/i.test(txt)) {
              phone = cleanPhoneText(txt) || null;
            } else if (!address && /^Adresse\s*[:：]/i.test(txt)) {
              const cleanedAddr = txt.replace(/^Adresse\s*[:：][ \t]*/i, "").trim();
              if (cleanedAddr && !/^(?:prix|montant|crbt|client|t[ée]l|livreur|statut)\s*[:：]/i.test(cleanedAddr)) {
                address = cleanedAddr;
              }
            } else if (!price && /^Prix\s*[:：]/i.test(txt)) {
              price = txt.replace(/^Prix\s*[:：]\s*/i, "").trim() || null;
            } else if (!livreur && /^Livreur\s*[:：]/i.test(txt)) {
              livreur = txt.replace(/^Livreur\s*[:：]\s*/i, "").trim() || null;
            }
          });

          addColisItem(colisNumber, clientName, price, address, phone, livreur);
        });
      }

      // 2. Regex card fallback over raw HTML
      if (Object.keys(colisData).length === 0) {
        const cardRegex = /<a[^>]*class="[^"]*js-colis-details-row[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
        let cardMatch;
        while ((cardMatch = cardRegex.exec(html)) !== null) {
          const cardHtml = cardMatch[1];
          const colisMatch = cardHtml.match(/Colis\s*N°\s*([A-Za-z0-9]+)/i);
          if (!colisMatch) continue;

          const colisNumber = colisMatch[1].trim();
          const clientMatch = cardHtml.match(/Client[ \t]*[:：][ \t]*([^<\r\n]+)/i);
          const telMatch = cardHtml.match(/T[ée]l[ée]phone[ \t]*[:：][ \t]*([^<\r\n]+)/i);
          const addrMatch = cardHtml.match(/Adresse[ \t]*[:：][ \t]*([^<\r\n]+)/i);
          const prixMatch = cardHtml.match(/Prix[ \t]*[:：][ \t]*([\d \t.,]+)/i);
          const livreurMatch = cardHtml.match(/Livreur[ \t]*[:：][ \t]*([^<\r\n]+)/i);

          addColisItem(
            colisNumber,
            clientMatch ? clientMatch[1] : null,
            prixMatch ? prixMatch[1] : null,
            addrMatch ? addrMatch[1] : null,
            telMatch ? telMatch[1] : null,
            livreurMatch ? livreurMatch[1] : null
          );
        }
      }

      // 3. Table fallback (in case some views use a table)
      if (Object.keys(colisData).length === 0) {
        const tables = doc.querySelectorAll("table");
        if (tables && tables.length > 0) {
          const table = Array.from(tables).sort(
            (a, b) => b.querySelectorAll("tr").length - a.querySelectorAll("tr").length
          )[0];
          const rows = Array.from(table.querySelectorAll("tr"));

          let headerRowIdx = -1;
          const colMap = { colis: -1, client: -1, price: -1, address: -1, phone: -1 };

          for (let r = 0; r < Math.min(rows.length, 6); r++) {
            const cells = Array.from(rows[r].querySelectorAll("th, td"));
            const cleanTexts = cells.map((c) =>
              (c.textContent || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            );

            const colisIdx = cleanTexts.findIndex((t) =>
              t.includes("colis") || t.includes("code barre") || t.includes("cab") || t.includes("tracking") || t.includes("envoi")
            );

            if (colisIdx !== -1) {
              headerRowIdx = r;
              colMap.colis = colisIdx;
              colMap.client = cleanTexts.findIndex((t) => t.includes("client") || t.includes("destinataire") || t.includes("nom"));
              colMap.price = cleanTexts.findIndex((t) => t.includes("prix") || t.includes("montant") || t.includes("crbt") || t.includes("total"));
              colMap.address = cleanTexts.findIndex((t) => t.includes("adresse") || t.includes("destination") || t.includes("ville"));
              colMap.phone = cleanTexts.findIndex((t) => t.includes("tel") || t.includes("phone") || t.includes("contact"));
              break;
            }
          }

          const dataRows = headerRowIdx !== -1 ? rows.slice(headerRowIdx + 1) : rows;

          dataRows.forEach((row) => {
            const cells = Array.from(row.querySelectorAll("td, th"));
            if (cells.length === 0) return;

            let colisNumber = colMap.colis !== -1 && cells[colMap.colis] ? cells[colMap.colis].textContent.trim() : "";
            if (!colisNumber) {
              for (const c of cells) {
                const text = c.textContent.trim();
                const m = text.match(/\b((?:GOF|GMK|GMH|GFS|GTG|GRB)[A-Za-z0-9]+)\b/i) || text.match(/\b(\d{10,24})\b/);
                if (m) { colisNumber = m[1]; break; }
              }
            }
            if (!colisNumber) return;

            const clientName = colMap.client !== -1 && cells[colMap.client] ? cells[colMap.client].textContent.trim() : null;
            const price = colMap.price !== -1 && cells[colMap.price] ? cells[colMap.price].textContent.trim() : null;
            const address = colMap.address !== -1 && cells[colMap.address] ? cells[colMap.address].textContent.trim() : null;
            const phone = colMap.phone !== -1 && cells[colMap.phone] ? cells[colMap.phone].textContent.trim() : null;

            addColisItem(colisNumber, clientName, price, address, phone, null);
          });
        }
      }

      const ts = Date.now();
      zoneColisCacheByZone[zKey] = { timestamp: ts, data: colisData };

      try {
        sessionStorage.setItem(
          `gof_zone_colis_${zKey}`,
          JSON.stringify({ timestamp: ts, data: colisData })
        );
      } catch (e) {}

      console.log(
        `GoFleet: Successfully indexed ${Object.keys(colisData).length} entries from ZoneColisList (zone ${zKey})`
      );
      return colisData;
    } catch (err) {
      const failTs = Date.now();
      zoneColisCacheByZone[zKey] = { timestamp: failTs, data: {}, failed: true };
      try {
        sessionStorage.setItem(
          `gof_zone_colis_${zKey}`,
          JSON.stringify({ timestamp: failTs, data: {}, failed: true })
        );
      } catch (_) {}
      console.warn(`GoFleet: ZoneColisList (zone ${zKey}) indisponible:`, err?.message || err);
      return {};
    } finally {
      delete zoneColisFetchPromiseByZone[zKey];
    }
  })();

  return zoneColisFetchPromiseByZone[zKey];
}

function getActiveZoneId() {
  try {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get("zoneId")) return urlParams.get("zoneId");
    const zoneSelect = document.querySelector(
      "select[name*='zone' i], select#zoneId, select#ZoneId"
    );
    if (zoneSelect && zoneSelect.value) return zoneSelect.value;
  } catch (e) {}
  return 4;
}

async function getCombinedZoneColisData(extraZoneIds = [4, 8]) {
  const zoneIds = Array.from(
    new Set([getActiveZoneId(), ...extraZoneIds].map((z) => String(z || "").trim()).filter(Boolean))
  );
  const maps = await Promise.all(
    zoneIds.map((z) => getZoneColisData(z).catch(() => ({})))
  );
  const merged = {};
  for (const m of maps) {
    if (!m || typeof m !== "object") continue;
    for (const [k, item] of Object.entries(m)) {
      if (!item || typeof item !== "object") continue;
      const prev = merged[k] || {};
      merged[k] = {
        ...prev,
        ...item,
        client: prev.client || item.client || null,
        price: prev.price || item.price || null,
        address: prev.address || item.address || null,
        phone: prev.phone || item.phone || null,
        livreur: prev.livreur || item.livreur || null,
      };
    }
  }
  return merged;
}

async function processConsultationPageCalls() {
  const currentPath = window.location.pathname.toLowerCase();
  const currentHref = window.location.href.toLowerCase();
  if (
    !currentPath.includes("/hub/consultation/") &&
    !currentPath.includes("/caissier/caissier/traitementlivreurexcute") &&
    !currentHref.includes("traitementlivreurexcute")
  ) {
    return;
  }

  const cardSelector =
    ".js-colis-data:not(.calls-processed):not(.calls-processing), .js-colis-details-row:not(.calls-processed):not(.calls-processing)";
  const rawCards = Array.from(document.querySelectorAll(cardSelector));
  const cards = rawCards.filter(
    (card) => !card.parentElement?.closest(".js-colis-data, .js-colis-details-row")
  );
  if (cards.length === 0) return;

  cards.forEach((card) => card.classList.add("calls-processing"));

  let zoneColisMap = {};
  try {
    zoneColisMap = await getCombinedZoneColisData([4, 8]);
  } catch (err) {
    console.warn("GoFleet: could not load zone colis data", err);
  }

  cards.forEach(async (card) => {
    card.classList.remove("calls-processing");
    card.classList.add("calls-processed");
    let colinum =
      card.getAttribute("data-colinum") ||
      card.querySelector("h6.style-87")?.textContent?.replace(/Colis\s*N°/i, "").trim() ||
      card.querySelector(".text-green")?.textContent?.replace(/Colis\s*N°/i, "").trim();

    if (!colinum) {
      const cardText = card.textContent || "";
      const match = cardText.match(/\b((?:GOF|GMK|GMH|GFS|GTG|GRB)[A-Za-z0-9]+)\b/i);
      if (match) {
        colinum = match[1].trim();
      }
    }
    if (!colinum) return;

    const cleanNum = colinum.trim().toUpperCase();
    const zoneInfo =
      zoneColisMap[cleanNum] ||
      zoneColisMap[cleanNum.replace(/A$/, "")] ||
      zoneColisMap[cleanNum + "A"] ||
      null;

    const apiColisNum = /[A-Z]$/i.test(cleanNum) ? cleanNum : `${cleanNum}A`;

    try {
      const response = await fetch(
        `https://tms.marjanemall.ma/AffectationLivreur/Affectation/GetColisHistorique?cab=${apiColisNum}`,
        { credentials: "include" }
      );
      const json = await response.json();

      let rootItem = null;
      let details = [];
      if (json && json.Success && json.data) {
        if (Array.isArray(json.data.detail)) {
          details = json.data.detail;
          rootItem = json.data;
        } else if (Array.isArray(json.data)) {
          rootItem =
            json.data.find(
              (d) =>
                (d.ColisNum || "").trim() === apiColisNum ||
                (d.TrackingCode || "").trim() === apiColisNum ||
                (d.ColisNum || "").trim() === colinum ||
                (d.TrackingCode || "").trim() === colinum
            ) || json.data[0];
          if (rootItem && Array.isArray(rootItem.detail)) {
            details = rootItem.detail;
          }
        } else if (typeof json.data === "object") {
          rootItem = json.data;
          if (Array.isArray(json.data.detail)) details = json.data.detail;
        }
      }

      if (typeof registerTraitementColisTracking === "function") {
        registerTraitementColisTracking(colinum, apiColisNum, rootItem, details);
      }

      const clientName =
        (zoneInfo && zoneInfo.client) ||
        extractClientName(rootItem || (json && json.data) || json, card);
      const price =
        (zoneInfo && zoneInfo.price) ||
        extractPrice(rootItem || (json && json.data) || json, card);
      const address =
        (zoneInfo && zoneInfo.address) ||
        extractAddress(rootItem || (json && json.data) || json, card);
      const phone = (zoneInfo && zoneInfo.phone) || null;

      const deliveryAttempts = [];
      let currentAttempt = null;

      if (Array.isArray(details)) {
        details.forEach((item) => {
          const status = item.ColisStatut || "";

          if (status.includes("Pris en charge livreur")) {
            currentAttempt = {
              date: parseJsonDateTime(item.DateColis, item.TimeColis),
              injoignableItems: [],
            };
            deliveryAttempts.push(currentAttempt);
          }

          if (status.includes("Injoignable") && currentAttempt) {
            const date = parseJsonDateTime(item.DateColis, item.TimeColis);
            currentAttempt.injoignableItems.push({ date, item });
          }
        });
      }

      if (
        deliveryAttempts.length === 0 &&
        !clientName &&
        !price &&
        !address
      ) {
        return;
      }

      const container = document.createElement("div");
      container.className = "gof-colis-enhancement";
      Object.assign(container.style, {
        marginTop: "12px",
        padding: "10px 14px",
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
        borderRadius: "10px",
        boxShadow: "0 1px 3px rgba(0,0,0,0.03)",
        fontFamily:
          "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      });

      // 1. Parcel Header (Client Name, Phone & Price)
      if (clientName || price || phone) {
        const headerRow = document.createElement("div");
        Object.assign(headerRow.style, {
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "8px",
          paddingBottom:
            address || deliveryAttempts.length > 0 ? "8px" : "0",
          borderBottom:
            address || deliveryAttempts.length > 0
              ? "1px solid #e2e8f0"
              : "none",
        });

        if (clientName || phone) {
          const clientDiv = document.createElement("div");
          Object.assign(clientDiv.style, {
            display: "inline-flex",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "6px",
            fontSize: "12.5px",
            color: "#334155",
          });

          let clientHtml = `
            <span style="display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:50%;background:#e0e7ff;color:#4338ca;font-size:12px;">👤</span>
            <span>Client : <strong style="color: #0f172a; font-weight: 700;">${
              clientName || "Non spécifié"
            }</strong></span>
          `;

          if (phone) {
            clientHtml += `
              <a href="tel:${phone}" style="display:inline-flex;align-items:center;gap:4px;margin-left:4px;padding:2px 8px;background:#e0f2fe;color:#0369a1;border:1px solid #bae6fd;border-radius:6px;font-size:11.5px;font-weight:600;text-decoration:none;">
                <span>📞</span>
                <span>${phone}</span>
              </a>
            `;
          }

          clientDiv.innerHTML = clientHtml;
          headerRow.appendChild(clientDiv);
        }

        if (price) {
          const priceDiv = document.createElement("div");
          Object.assign(priceDiv.style, {
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            padding: "3px 10px",
            background: "#ecfdf5",
            color: "#047857",
            border: "1px solid #a7f3d0",
            borderRadius: "14px",
            fontSize: "12.5px",
            fontWeight: "700",
          });
          priceDiv.innerHTML = `
            <span>💰</span>
            <span>${price}</span>
          `;
          headerRow.appendChild(priceDiv);
        }

        container.appendChild(headerRow);
      }

      // 2. Address Row
      if (address) {
        const addressRow = document.createElement("div");
        Object.assign(addressRow.style, {
          display: "flex",
          alignItems: "flex-start",
          gap: "6px",
          fontSize: "12px",
          color: "#475569",
          paddingBottom: deliveryAttempts.length > 0 ? "8px" : "0",
          borderBottom:
            deliveryAttempts.length > 0 ? "1px solid #e2e8f0" : "none",
          lineHeight: "1.4",
        });
        addressRow.innerHTML = `
          <span style="display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:50%;background:#fee2e2;color:#dc2626;font-size:11px;flex-shrink:0;margin-top:1px;">📍</span>
          <span>Adresse : <strong style="color: #1e293b; font-weight: 600;">${address}</strong></span>
        `;
        container.appendChild(addressRow);
      }

      // 2. Delivery Attempts Timeline
      if (deliveryAttempts.length > 0) {
        const attemptsWrapper = document.createElement("div");
        Object.assign(attemptsWrapper.style, {
          display: "flex",
          flexWrap: "wrap",
          gap: "8px",
          alignItems: "center"
        });

        deliveryAttempts.forEach((attempt, index) => {
          const injoignableItems = attempt.injoignableItems;
          const isZeroCalls = injoignableItems.length === 0;

          let hasInvalidCall = false;
          for (let i = 1; i < injoignableItems.length; i++) {
            const timeDiff = (injoignableItems[i].date - injoignableItems[i - 1].date) / 60000;
            if (timeDiff < 90) hasInvalidCall = true;
          }

          const isSuccess = injoignableItems.length >= 3 && !hasInvalidCall;
          const isWarning = injoignableItems.length > 0 && !isSuccess;

          const attemptCard = document.createElement("div");
          Object.assign(attemptCard.style, {
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "4px 10px",
            borderRadius: "8px",
            fontSize: "12px",
            transition: "all 0.2s ease",
            boxShadow: "0 1px 2px rgba(0,0,0,0.03)"
          });

          const dateStr = isNaN(attempt.date) ? "" : `${String(attempt.date.getDate()).padStart(2, '0')}/${String(attempt.date.getMonth() + 1).padStart(2, '0')}`;

          if (isZeroCalls) {
            // Clean subtle neutral badge for 0 calls
            attemptCard.style.backgroundColor = "#f1f5f9";
            attemptCard.style.border = "1px solid #cbd5e1";
            attemptCard.style.color = "#475569";

            attemptCard.innerHTML = `
              <span style="font-weight:700; color:#334155; background:#e2e8f0; padding:2px 6px; border-radius:4px; font-size:11px;">T${index + 1}${dateStr ? ` (${dateStr})` : ''}</span>
              <span style="display:inline-flex; align-items:center; gap:5px; color:#64748b; font-weight:500;">
                <span style="display:inline-block; width:6px; height:6px; border-radius:50%; background:#94a3b8;"></span>
                Aucun appel
              </span>
            `;
          } else {
            // 1 or more calls
            const theme = isSuccess
              ? {
                  bg: "#ecfdf5",
                  border: "#a7f3d0",
                  titleBg: "#dcfce7",
                  titleColor: "#15803d",
                  summaryColor: "#065f46"
                }
              : {
                  bg: "#fffbeb",
                  border: "#fde68a",
                  titleBg: "#fef3c7",
                  titleColor: "#b45309",
                  summaryColor: "#92400e"
                };

            attemptCard.style.backgroundColor = theme.bg;
            attemptCard.style.border = `1px solid ${theme.border}`;
            attemptCard.style.color = theme.summaryColor;

            const titleSpan = document.createElement("span");
            Object.assign(titleSpan.style, {
              fontWeight: "700",
              color: theme.titleColor,
              backgroundColor: theme.titleBg,
              padding: "2px 6px",
              borderRadius: "4px",
              fontSize: "11px"
            });
            titleSpan.textContent = `T${index + 1}${dateStr ? ` (${dateStr})` : ''}`;
            attemptCard.appendChild(titleSpan);

            const callsSpan = document.createElement("span");
            Object.assign(callsSpan.style, {
              fontWeight: "700",
              fontSize: "12px",
              color: theme.summaryColor
            });
            callsSpan.textContent = `${injoignableItems.length} appel${injoignableItems.length > 1 ? 's' : ''}`;
            attemptCard.appendChild(callsSpan);

            const timelineSpan = document.createElement("span");
            Object.assign(timelineSpan.style, {
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              fontSize: "11.5px",
              color: "#475569"
            });

            timelineSpan.appendChild(document.createTextNode("("));

            injoignableItems.forEach((item, i) => {
              const timeStr = `${String(item.date.getHours()).padStart(2, '0')}:${String(item.date.getMinutes()).padStart(2, '0')}`;
              const timeEl = document.createElement("span");
              timeEl.style.fontWeight = "600";
              timeEl.style.color = "#1e293b";
              timeEl.textContent = timeStr;
              timelineSpan.appendChild(timeEl);

              if (i > 0) {
                const timeDiff = (item.date - injoignableItems[i - 1].date) / 60000;
                const diffMinutes = Math.round(timeDiff);
                const isValid = timeDiff >= 90;

                const intervalBadge = document.createElement("span");
                Object.assign(intervalBadge.style, {
                  display: "inline-flex",
                  alignItems: "center",
                  padding: "1px 5px",
                  borderRadius: "4px",
                  fontSize: "11px",
                  fontWeight: "600",
                  backgroundColor: isValid ? "#dcfce7" : "#fee2e2",
                  color: isValid ? "#15803d" : "#b91c1c",
                  border: `1px solid ${isValid ? '#86efac' : '#fca5a5'}`
                });
                intervalBadge.title = isValid
                  ? `Intervalle valide : ${diffMinutes} min (>= 90 min)`
                  : `Intervalle non respecté : ${diffMinutes} min (< 90 min)`;
                intervalBadge.textContent = `${isValid ? '✅' : '❌'} ${diffMinutes}m`;
                timelineSpan.appendChild(intervalBadge);
              }

              if (i < injoignableItems.length - 1) {
                const arrow = document.createTextNode(" → ");
                timelineSpan.appendChild(arrow);
              }
            });

            timelineSpan.appendChild(document.createTextNode(")"));
            attemptCard.appendChild(timelineSpan);
          }

          attemptsWrapper.appendChild(attemptCard);
        });

        container.appendChild(attemptsWrapper);
      }

      const targetParent = card.querySelector(".card-body") || card;
      const existing = card.querySelector(".gof-colis-enhancement");
      if (existing) existing.remove();
      targetParent.appendChild(container);
      
    } catch (e) {
      console.error("Error fetching historique for", colinum, e);
    }
  });
}

var currentPath = window.location.pathname.toLowerCase();
var currentHref = window.location.href.toLowerCase();
var consultationObserver = null;
if (
  currentPath.includes("/hub/consultation/") ||
  currentPath.includes("/caissier/caissier/traitementlivreurexcute") ||
  currentHref.includes("traitementlivreurexcute")
) {
  let consultationDebounceTimer = null;
  function debouncedProcessConsultationCalls() {
    if (consultationDebounceTimer) clearTimeout(consultationDebounceTimer);
    consultationDebounceTimer = setTimeout(() => {
      processConsultationPageCalls();
    }, 300);
  }

  function startConsultationObserver() {
    if (document.body && document.body instanceof Node) {
      if (consultationObserver) consultationObserver.disconnect();
      consultationObserver = new MutationObserver((mutations) => {
        const isSelfMutation = mutations.every((m) => {
          const t = m.target;
          return (
            t &&
            (t.id === "gofleet-scan-security-badge" ||
              t.id === "gofleet-scan-security-badge-wrapper" ||
              t.id === "gofleet-btn-export-non-delivered" ||
              t.id === "gofleet-caissier-btn-export-non-delivered" ||
              (t.closest &&
                (t.closest("#gofleet-scan-security-badge") ||
                  t.closest("#gofleet-scan-security-badge-wrapper") ||
                  t.closest("#gofleet-btn-export-non-delivered") ||
                  t.closest("#gofleet-caissier-btn-export-non-delivered"))) ||
              t.id === "gofleet-gmh-security-badge" ||
              t.id === "gofleet-gmh-security-badge-wrapper" ||
              (t.closest &&
                (t.closest("#gofleet-gmh-security-badge") ||
                  t.closest("#gofleet-gmh-security-badge-wrapper"))) ||
              t.id === "gof-colis-counter" ||
              (t.closest && t.closest("#gof-colis-counter")) ||
              (t.classList && t.classList.contains("gof-colis-enhancement")) ||
              (t.closest && t.closest(".gof-colis-enhancement")))
          );
        });
        if (!isSelfMutation) {
          debouncedProcessConsultationCalls();
        }
      });

      consultationObserver.observe(document.body, { childList: true, subtree: true });
      debouncedProcessConsultationCalls();
      setTimeout(debouncedProcessConsultationCalls, 1200);
    } else {
      setTimeout(startConsultationObserver, 200);
    }
  }
  startConsultationObserver();
}
// --- End Consultation page calls check ---

// --- Start Colis Counter ---
var lastColisCount = -1;

function findColisScannesElement() {
  const all = document.querySelectorAll('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    for (let j = 0; j < el.childNodes.length; j++) {
      const node = el.childNodes[j];
      if (node.nodeType === 3 && node.nodeValue.toLowerCase().includes("colis scann")) {
        return el;
      }
    }
  }
  return null;
}

function updateColisCounter() {
  if (!window.location.pathname.includes("/TourneeMM/Expedition/EditPaletteWithColis")) return;
  
  const count = document.querySelectorAll('.js-colis-details-row').length;
  if (count === lastColisCount) return;
  lastColisCount = count;
  
  let counterEl = document.getElementById("gof-colis-counter");
  if (!counterEl) {
    counterEl = document.createElement("span");
    counterEl.id = "gof-colis-counter";
    Object.assign(counterEl.style, {
      backgroundColor: "#2c3e50",
      color: "#ecf0f1",
      padding: "4px 8px",
      borderRadius: "12px",
      fontSize: "14px",
      fontWeight: "bold",
      marginLeft: "10px",
      display: "inline-block"
    });
    
    const targetEl = findColisScannesElement();
    if (targetEl) {
      targetEl.appendChild(counterEl);
    } else {
      // Fallback
      Object.assign(counterEl.style, { position: "fixed", top: "80px", right: "20px", zIndex: "9999" });
      document.body.appendChild(counterEl);
    }
  }
  
  counterEl.textContent = `Total : ${count}`;
}

var colisCounterObserver = null;
if (
  window.location.pathname.includes("/TourneeMM/Expedition/EditPaletteWithColis") &&
  document.body &&
  document.body instanceof Node
) {
  colisCounterObserver = new MutationObserver((mutations) => {
    const isSelfMutation = mutations.every(
      (m) =>
        m.target.id === "gof-colis-counter" ||
        (m.target.parentNode && m.target.parentNode.id === "gof-colis-counter")
    );
    if (!isSelfMutation) {
      updateColisCounter();
    }
  });
  colisCounterObserver.observe(document.body, { childList: true, subtree: true });
  setTimeout(updateColisCounter, 1000);
}
// --- End Colis Counter ---

// =========================================================================
// --- Start TraitementLivreurExcute Scan Validation Module ---
// Validates that barcode scans on TraitementLivreurExcute only accept parcels
// and tracking codes present on the current page. Blocks unknown scans and
// shows an error modal with audio warning.
// =========================================================================

(function initTraitementScanModule() {
  if (window.__gofleetTraitementValidationLoaded) return;
  window.__gofleetTraitementValidationLoaded = true;

  // Trackings and Colis discovered dynamically or via API
  const pageDiscoveredCodes = new Set();
  window.__gofleetPageTrackings = pageDiscoveredCodes;

  // Helper: check if we are on the TraitementLivreurExcute page
  function isTraitementPage() {
    const path = (window.location.pathname || "").toLowerCase();
    const href = (window.location.href || "").toLowerCase();
    return (
      path.includes("/caissier/caissier/traitementlivreurexcute") ||
      path.includes("traitementlivreurexcute") ||
      href.includes("traitementlivreurexcute") ||
      path.includes("traitementlivreuxexcute") ||
      href.includes("traitementlivreuxexcute")
    );
  }

  // Register codes retrieved from GetColisHistorique or other sources
  window.registerTraitementColisTracking = function (colinum, apiColisNum, rootItem, details) {
    if (colinum) addDiscoveredCode(colinum);
    if (apiColisNum) addDiscoveredCode(apiColisNum);
    if (rootItem) {
      if (rootItem.ColisNum) addDiscoveredCode(rootItem.ColisNum);
      if (rootItem.TrackingCode) addDiscoveredCode(rootItem.TrackingCode);
    }
    if (Array.isArray(details)) {
      details.forEach((d) => {
        if (d.ColisNum) addDiscoveredCode(d.ColisNum);
        if (d.TrackingCode) addDiscoveredCode(d.TrackingCode);
      });
    }
  };

  function addDiscoveredCode(str) {
    if (!str || typeof str !== "string") return;
    const clean = str.replace(/[\x00-\x1F\x7F]/g, "").trim().toUpperCase();
    if (clean.length >= 3) {
      pageDiscoveredCodes.add(clean);
      if (clean.endsWith("A")) {
        pageDiscoveredCodes.add(clean.slice(0, -1));
      } else {
        pageDiscoveredCodes.add(clean + "A");
      }
    }
  }

  function cleanScanValue(val) {
    if (!val || typeof val !== "string") return "";
    return val.replace(/[\x00-\x1F\x7F]/g, "").trim().toUpperCase();
  }

  function injectTraitementStyles() {
    if (document.getElementById("gofleet-traitement-styles")) return;
    const style = document.createElement("style");
    style.id = "gofleet-traitement-styles";
    style.textContent = `
      @keyframes gofleetFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes gofleetScaleIn {
        from { opacity: 0; transform: scale(0.92); }
        to { opacity: 1; transform: scale(1); }
      }
      #gofleet-scan-error-overlay * {
        box-sizing: border-box !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // Find scan input on the page
  function findScanInput() {
    let el = document.getElementById("js-barcode-input");
    if (el) return el;

    el = document.querySelector(
      "input#js-barcode-input, " +
      "input[name*='barcode' i], input[id*='barcode' i], " +
      "input[name*='colis' i], input[id*='colis' i], " +
      "input[name*='tracking' i], input[id*='tracking' i], " +
      "input[name*='cab' i], input[id*='cab' i], " +
      "input[placeholder*='colis' i], input[placeholder*='scan' i], " +
      "input[placeholder*='tracking' i], input[placeholder*='code' i], " +
      "input[placeholder*='barre' i]"
    );
    if (el) return el;

    const visibleInputs = Array.from(document.querySelectorAll("input[type='text'], input:not([type])"));
    for (const input of visibleInputs) {
      if (input.readOnly || input.disabled || input.type === "hidden") continue;
      if (input.name === "dateFilter" || input.id === "dateFilter") continue;
      const rect = input.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return input;
    }
    return null;
  }

  // Collect all parcel and tracking codes available across the DOM
  function collectAllPageCodes() {
    const codes = new Set(pageDiscoveredCodes);

    function register(c) {
      if (!c || typeof c !== "string") return;
      const clean = c.replace(/[\x00-\x1F\x7F]/g, "").trim().toUpperCase();
      if (clean.length >= 3) {
        codes.add(clean);
        if (clean.endsWith("A")) {
          codes.add(clean.slice(0, -1));
        } else {
          codes.add(clean + "A");
        }
      }
    }

    // 1. All parcel card containers
    const cards = document.querySelectorAll(
      ".js-colis-data, .js-colis-details-row, [data-colinum], [data-numcolis], .caissier-card"
    );

    cards.forEach((card) => {
      // Attributes
      register(card.getAttribute("data-colinum"));
      register(card.getAttribute("data-numcolis"));
      register(card.getAttribute("data-tracking"));
      register(card.getAttribute("data-trackingcode"));
      register(card.getAttribute("data-barcode"));
      register(card.getAttribute("data-cab"));
      register(card.getAttribute("data-code"));

      // Element text headers
      const headers = card.querySelectorAll("h6.style-87, h6, .card-title, .text-green");
      headers.forEach((h) => {
        const text = h.textContent.trim();
        const m = text.match(/Colis\s*N°\s*([A-Za-z0-9_-]+)/i) || text.match(/([A-Za-z0-9_-]{5,})/);
        if (m) register(m[1]);
      });

      // Scan card's text for prefixes & patterns
      const text = card.textContent || "";
      const prefixMatches = text.match(/\b(?:GOF|GMK|GMH|GFS|GTG|GRB)[0-9A-Za-z]+\b/gi);
      if (prefixMatches) prefixMatches.forEach(register);

      const labelMatches = text.match(/(?:tracking|suivi|cab|code\s*barre|envoi|colis)\s*(?:n°|#|:)?\s*([A-Za-z0-9_-]{5,})/gi);
      if (labelMatches) {
        labelMatches.forEach((m) => {
          const parts = m.split(/[:#]/);
          if (parts.length > 1) register(parts[1].trim());
        });
      }

      const longNumMatches = text.match(/\b\d{10,24}\b/g);
      if (longNumMatches) longNumMatches.forEach(register);

      const generalMatches = text.match(/\b[A-Z]{2,4}\d{5,}[A-Z0-9]*\b/gi);
      if (generalMatches) generalMatches.forEach(register);
    });

    // 2. Table rows (in case rendered as table)
    const rows = document.querySelectorAll("table tbody tr, table tr");
    rows.forEach((row) => {
      if (row.querySelector("th") && !row.querySelector("td")) return;
      register(row.getAttribute("data-colinum"));
      register(row.getAttribute("data-numcolis"));
      register(row.getAttribute("data-tracking"));
      register(row.getAttribute("data-barcode"));
      register(row.getAttribute("data-cab"));

      const cells = row.querySelectorAll("td");
      cells.forEach((cell) => {
        const cText = cell.textContent.trim();
        const m = cText.match(/\b(?:GOF|GMK|GMH|GFS|GTG|GRB)[0-9A-Za-z]+\b/i) ||
                  cText.match(/\b\d{10,24}\b/) ||
                  cText.match(/\b[A-Z]{2,4}\d{5,}[A-Z0-9]*\b/i);
        if (m) register(m[0]);
      });
    });

    return codes;
  }

  // Check if a scanned code is present on the page
  function isCodeExistingOnPage(cleanVal) {
    if (!cleanVal || cleanVal.length < 3) return false;

    const allCodes = collectAllPageCodes();
    if (allCodes.has(cleanVal)) return true;
    if (cleanVal.endsWith("A") && allCodes.has(cleanVal.slice(0, -1))) return true;
    if (allCodes.has(cleanVal + "A")) return true;

    // Word-boundary search in card / row elements
    const elements = document.querySelectorAll(
      ".js-colis-data, .js-colis-details-row, table tbody tr"
    );
    const escaped = cleanVal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const reg = new RegExp(`(^|[^A-Z0-9])${escaped}([^A-Z0-9]|$)`, "i");

    const withoutA = cleanVal.endsWith("A") ? cleanVal.slice(0, -1) : null;
    const withA = cleanVal.endsWith("A") ? null : cleanVal + "A";
    const regWithoutA = withoutA ? new RegExp(`(^|[^A-Z0-9])${withoutA.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Z0-9]|$)`, "i") : null;
    const regWithA = withA ? new RegExp(`(^|[^A-Z0-9])${withA.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Z0-9]|$)`, "i") : null;

    for (const el of elements) {
      const text = (el.textContent || "").toUpperCase();
      if (reg.test(text)) return true;
      if (regWithoutA && regWithoutA.test(text)) return true;
      if (regWithA && regWithA.test(text)) return true;
    }

    return false;
  }

  // Play audio warning tone
  function playErrorBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") ctx.resume();

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(360, ctx.currentTime);
      osc.frequency.setValueAtTime(220, ctx.currentTime + 0.12);

      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch (e) {}
  }

  // Show error modal for unauthorized / unlisted tracking
  function showScanErrorModal(code) {
    injectTraitementStyles();
    const existing = document.getElementById("gofleet-scan-error-overlay");
    if (existing) existing.remove();

    playErrorBeep();

    const overlay = document.createElement("div");
    overlay.id = "gofleet-scan-error-overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      top: "0",
      left: "0",
      width: "100vw",
      height: "100vh",
      backgroundColor: "rgba(15, 23, 42, 0.8)",
      backdropFilter: "blur(4px)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: "999999",
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
      animation: "gofleetFadeIn 0.2s ease-out"
    });

    const modal = document.createElement("div");
    Object.assign(modal.style, {
      backgroundColor: "#ffffff",
      borderRadius: "16px",
      padding: "28px 32px",
      maxWidth: "460px",
      width: "90%",
      boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.4)",
      textAlign: "center",
      border: "2px solid #ef4444",
      animation: "gofleetScaleIn 0.2s ease-out"
    });

    const iconDiv = document.createElement("div");
    iconDiv.textContent = "✕";
    Object.assign(iconDiv.style, {
      width: "60px",
      height: "60px",
      borderRadius: "50%",
      backgroundColor: "#fee2e2",
      color: "#dc2626",
      fontSize: "30px",
      fontWeight: "bold",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      margin: "0 auto 16px auto",
      boxShadow: "0 4px 12px rgba(239, 68, 68, 0.25)"
    });

    const title = document.createElement("h3");
    title.textContent = "Colis Non Autorisé / Inexistant";
    Object.assign(title.style, {
      color: "#991b1b",
      fontSize: "20px",
      fontWeight: "700",
      margin: "0 0 12px 0"
    });

    const codeBox = document.createElement("div");
    codeBox.textContent = code;
    Object.assign(codeBox.style, {
      display: "inline-block",
      backgroundColor: "#fef2f2",
      border: "1px dashed #f87171",
      color: "#b91c1c",
      padding: "8px 16px",
      borderRadius: "8px",
      fontSize: "17px",
      fontWeight: "700",
      letterSpacing: "1px",
      fontFamily: "monospace",
      margin: "0 0 14px 0",
      wordBreak: "break-all"
    });

    const desc = document.createElement("p");
    desc.textContent = "Ce numéro de colis ou tracking n'existe pas dans cette tournée sur cette page. Le scan a été bloqué pour éviter toute erreur de traitement.";
    Object.assign(desc.style, {
      color: "#4b5563",
      fontSize: "14px",
      lineHeight: "1.5",
      margin: "0 0 24px 0"
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "OK, Compris";
    Object.assign(closeBtn.style, {
      backgroundColor: "#dc2626",
      color: "#ffffff",
      border: "none",
      padding: "11px 28px",
      borderRadius: "8px",
      fontSize: "15px",
      fontWeight: "600",
      cursor: "pointer",
      boxShadow: "0 4px 12px rgba(220, 38, 38, 0.3)",
      outline: "none",
      transition: "background-color 0.2s"
    });

    closeBtn.onmouseover = () => { closeBtn.style.backgroundColor = "#b91c1c"; };
    closeBtn.onmouseout = () => { closeBtn.style.backgroundColor = "#dc2626"; };

    function closeModal() {
      window.removeEventListener("keydown", handleModalKeydown, true);
      overlay.remove();
      const input = findScanInput();
      if (input) {
        input.value = "";
        setTimeout(() => {
          try { input.focus(); } catch (e) {}
        }, 50);
      }
    }

    function handleModalKeydown(e) {
      if (e.key === "Enter" || e.key === "Escape" || e.key === " " || e.keyCode === 13 || e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeModal();
      }
    }

    closeBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    });

    window.addEventListener("keydown", handleModalKeydown, true);

    modal.appendChild(iconDiv);
    modal.appendChild(title);
    modal.appendChild(codeBox);
    modal.appendChild(desc);
    modal.appendChild(closeBtn);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    setTimeout(() => {
      try { closeBtn.focus(); } catch (e) {}
    }, 50);
  }

  // Intercept scan attempts
  function interceptScan(e, inputEl) {
    if (!isTraitementPage()) return;
    if (!inputEl) inputEl = findScanInput();
    if (!inputEl) return;

    const rawVal = inputEl.value || "";
    const cleanVal = cleanScanValue(rawVal);
    if (!cleanVal) return;

    if (!isCodeExistingOnPage(cleanVal)) {
      // BLOCK SCAN COMPLETELY
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      inputEl.value = "";
      showScanErrorModal(cleanVal);
      return false;
    }
  }

  // 1. CAPTURING KEYDOWN
  document.addEventListener(
    "keydown",
    (e) => {
      if (!isTraitementPage()) return;
      if (e.key !== "Enter" && e.keyCode !== 13) return;

      const target = e.target;
      if (!target || target.tagName !== "INPUT") return;
      if (target.type === "hidden" || target.readOnly || target.disabled) return;
      if (target.name === "dateFilter" || target.id === "dateFilter") return;

      interceptScan(e, target);
    },
    true
  );

  // 2. CAPTURING KEYPRESS
  document.addEventListener(
    "keypress",
    (e) => {
      if (!isTraitementPage()) return;
      if (e.key !== "Enter" && e.keyCode !== 13) return;

      const target = e.target;
      if (!target || target.tagName !== "INPUT") return;
      if (target.type === "hidden" || target.readOnly || target.disabled) return;
      if (target.name === "dateFilter" || target.id === "dateFilter") return;

      const cleanVal = cleanScanValue(target.value);
      if (cleanVal && !isCodeExistingOnPage(cleanVal)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return false;
      }
    },
    true
  );

  // 3. CAPTURING FORM SUBMIT
  document.addEventListener(
    "submit",
    (e) => {
      if (!isTraitementPage()) return;
      const form = e.target;
      if (!form || form.tagName !== "FORM") return;

      const input = form.querySelector("input#js-barcode-input, input[type='text'], input:not([type])");
      if (input) {
        interceptScan(e, input);
      }
    },
    true
  );

  // 4. CAPTURING BUTTON CLICK
  document.addEventListener(
    "click",
    (e) => {
      if (!isTraitementPage()) return;
      const btn = e.target.closest("button, input[type='submit'], .btn, a.btn");
      if (!btn) return;

      const scanInput = findScanInput();
      if (!scanInput) return;
      if (btn.contains(scanInput)) return;

      const cleanVal = cleanScanValue(scanInput.value);
      if (cleanVal && !isCodeExistingOnPage(cleanVal)) {
        const btnText = (btn.textContent || "").toLowerCase();
        if (
          btn.type === "submit" ||
          btn.closest("form") === scanInput.closest("form") ||
          btnText.includes("scan") ||
          btnText.includes("valid") ||
          btnText.includes("cherch")
        ) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          scanInput.value = "";
          showScanErrorModal(cleanVal);
          return false;
        }
      }
    },
    true
  );

  // 5. Visual Security Badge
  let lastBadgeCount = -1;

  function mountBadgeSafely(badge, input) {
    // 1. If "Grouper les colis" switch is on the page, mount the badge next to it on Row 1
    const grouperEl = Array.from(
      document.querySelectorAll("label, span, div, p, .checkbox, .switch")
    ).find(
      (el) =>
        el.children.length <= 1 &&
        /grouper\s*les\s*colis/i.test(el.textContent || "")
    );

    if (grouperEl) {
      const switchContainer =
        grouperEl.closest(".switch, .checkbox, .custom-control, .form-check, label") ||
        grouperEl;

      const parent = switchContainer.parentElement;
      if (parent) {
        // If badge was inside a wrapper, remove the empty wrapper
        const oldWrapper = document.getElementById("gofleet-scan-security-badge-wrapper");
        if (oldWrapper && oldWrapper !== badge && oldWrapper.parentElement) {
          oldWrapper.remove();
        }

        Object.assign(badge.style, {
          marginLeft: "16px",
          display: "inline-flex",
          verticalAlign: "middle"
        });

        try {
          const computedDisplay = window.getComputedStyle(parent).display;
          if (computedDisplay.includes("flex")) {
            parent.style.alignItems = "center";
            parent.style.flexWrap = "wrap";
          }
        } catch (e) {}

        if (switchContainer.nextElementSibling !== badge) {
          parent.insertBefore(badge, switchContainer.nextElementSibling);
        }
        return;
      }
    }

    // 2. Fallback: mount on its own row ABOVE the outer input container / form-group
    let wrapper = document.getElementById("gofleet-scan-security-badge-wrapper");
    if (!wrapper) {
      wrapper = document.createElement("div");
      wrapper.id = "gofleet-scan-security-badge-wrapper";
      Object.assign(wrapper.style, {
        display: "block",
        width: "100%",
        marginBottom: "8px",
        marginTop: "4px",
        clear: "both",
        flexBasis: "100%"
      });
    }

    if (!wrapper.contains(badge)) {
      badge.style.marginLeft = "0";
      wrapper.appendChild(badge);
    }

    const outerContainer =
      input.closest(".form-group, .row, .col, [class*='col-'], .card-toolbar, form") ||
      input.parentElement;

    if (outerContainer && outerContainer.parentElement && outerContainer !== document.body) {
      if (wrapper.parentElement !== outerContainer.parentElement || wrapper.nextElementSibling !== outerContainer) {
        outerContainer.parentElement.insertBefore(wrapper, outerContainer);
      }
    } else if (input.parentElement) {
      input.parentElement.insertBefore(wrapper, input);
    }
  }

  function updateSecurityBadge() {
    if (!isTraitementPage()) return;
    const input = findScanInput();
    if (!input) return;

    let badge = document.getElementById("gofleet-scan-security-badge");
    const count = document.querySelectorAll(
      ".js-colis-data, .js-colis-details-row, [data-colinum]"
    ).length;

    const isProperlyMounted =
      badge &&
      document.body.contains(badge) &&
      !input.parentElement.contains(badge);

    if (isProperlyMounted && count === lastBadgeCount) {
      return;
    }
    lastBadgeCount = count;

    if (!badge) {
      badge = document.createElement("div");
      badge.id = "gofleet-scan-security-badge";
      Object.assign(badge.style, {
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        fontSize: "12px",
        fontWeight: "600",
        color: "#065f46",
        backgroundColor: "#d1fae5",
        border: "1px solid #a7f3d0",
        padding: "4px 12px",
        borderRadius: "20px",
        width: "fit-content",
        boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
        transition: "all 0.3s ease"
      });
    }

    const newHtml =
      count > 0
        ? `🛡️ <strong>Scan Sécurisé :</strong> ${count} colis autorisés sur cette page`
        : `🛡️ <strong>Scan Sécurisé :</strong> En attente de détection des colis...`;

    if (badge.innerHTML !== newHtml) {
      badge.innerHTML = newHtml;
    }

    if (count > 0) {
      badge.style.backgroundColor = "#d1fae5";
      badge.style.color = "#065f46";
      badge.style.borderColor = "#a7f3d0";
    } else {
      badge.style.backgroundColor = "#fef3c7";
      badge.style.color = "#92400e";
      badge.style.borderColor = "#fde68a";
    }

    mountBadgeSafely(badge, input);

    // Mount in-page Export Non Livrés button
    let exportBtn = document.getElementById("gofleet-btn-export-non-delivered");
    if (!exportBtn) {
      exportBtn = document.createElement("button");
      exportBtn.id = "gofleet-btn-export-non-delivered";
      exportBtn.type = "button";
      Object.assign(exportBtn.style, {
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        fontSize: "12px",
        fontWeight: "600",
        color: "#ffffff",
        background: "linear-gradient(135deg, #0d9488, #059669)",
        border: "none",
        padding: "4px 14px",
        borderRadius: "20px",
        cursor: "pointer",
        marginLeft: "10px",
        boxShadow: "0 1px 3px rgba(0,0,0,0.12)",
        transition: "all 0.2s ease",
        verticalAlign: "middle"
      });
      exportBtn.innerHTML = `📊 <strong>Exporter Non Livrés (Excel)</strong>`;
      exportBtn.onmouseover = () => {
        exportBtn.style.opacity = "0.9";
        exportBtn.style.transform = "translateY(-1px)";
      };
      exportBtn.onmouseout = () => {
        exportBtn.style.opacity = "1";
        exportBtn.style.transform = "translateY(0)";
      };
      exportBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        exportNonDeliveredExcelFromPage();
      });
    }

    if (badge && badge.parentElement && badge.nextElementSibling !== exportBtn) {
      badge.parentElement.insertBefore(exportBtn, badge.nextElementSibling);
    }
  }

  let badgeUpdateTimeout = null;
  function debouncedUpdateSecurityBadge() {
    if (badgeUpdateTimeout) clearTimeout(badgeUpdateTimeout);
    badgeUpdateTimeout = setTimeout(() => {
      if (isTraitementPage()) {
        updateSecurityBadge();
      }
    }, 250);
  }

  if (document.body && document.body instanceof Node) {
    const observer = new MutationObserver((mutations) => {
      if (!isTraitementPage()) return;
      const isSelfMutation = mutations.every((m) => {
        const t = m.target;
        return (
          t &&
          (t.id === "gofleet-scan-security-badge" ||
            t.id === "gofleet-scan-security-badge-wrapper" ||
            t.id === "gofleet-btn-export-non-delivered" ||
            t.id === "gofleet-caissier-btn-export-non-delivered" ||
            (t.closest &&
              (t.closest("#gofleet-scan-security-badge") ||
                t.closest("#gofleet-scan-security-badge-wrapper") ||
                t.closest("#gofleet-btn-export-non-delivered") ||
                t.closest("#gofleet-caissier-btn-export-non-delivered"))))
        );
      });
      if (!isSelfMutation) {
        debouncedUpdateSecurityBadge();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  setTimeout(updateSecurityBadge, 500);
  setTimeout(updateSecurityBadge, 1500);
  setTimeout(updateSecurityBadge, 3000);
})();

// =========================================================================
// --- End TraitementLivreurExcute Scan Validation Module ---
// =========================================================================

// =========================================================================
// --- Start Affectation / Palette Multi-Hub Scan Validation Module ---
// Auto-detects active hub: Mohammedia (GMH) or Casablanca (GOF).
// On AffectationAir, AffectationTournee, and Palette scan pages:
// Allows the active hub prefix (GMH or GOF) + returns; blocks other hubs.
// =========================================================================

(function initHubScanModule() {
  if (window.__gofleetGmhValidationLoaded) return;
  window.__gofleetGmhValidationLoaded = true;

  let lastBadgeCity = "";

  function getActiveHub() {
    const cityKey = LOCKED_HUB_CFG.city === "casablanca" ? "casablanca" : "mohammedia";
    return GO_HUB_CONFIG[cityKey] || {
      key: cityKey,
      prefix: LOCKED_HUB_CFG.prefix || (cityKey === "casablanca" ? "GOF" : "GMH"),
      label: LOCKED_HUB_CFG.label || (cityKey === "casablanca" ? "Casablanca (GOF)" : "Mohammedia (GMH)"),
    };
  }

  // Check if current page is AffectationAir, AffectationTournee, or a Palette scan page
  function isGmhFilterPage() {
    const path = (window.location.pathname || "").toLowerCase();
    const href = (window.location.href || "").toLowerCase();

    return (
      path.includes("/affectationlivreur/affectationair") ||
      href.includes("affectationair") ||
      path.includes("/affectationlivreur/affectationtournee") ||
      href.includes("affectationtournee") ||
      path.includes("/tourneemm/expedition/editpalettewithcolis") ||
      path.includes("editpalettewithcolis") ||
      href.includes("editpalettewithcolis") ||
      path.includes("editpalette") ||
      href.includes("editpalette") ||
      path.includes("palette") ||
      href.includes("palette")
    );
  }

  // Clean raw scan value
  function cleanScanValue(val) {
    if (!val || typeof val !== "string") return "";
    return val.replace(/[\x00-\x1F\x7F]/g, "").trim().toUpperCase();
  }

  // Determine if a code belongs to a different hub and should be blocked
  // Rules:
  // - Active hub prefix (GMH for Mohammedia, GOF for Casablanca) -> ALLOWED (returns false)
  // - Other outbound hub prefixes (GOF, GMH, GMK, GFS, GTG, GRB) or general G[A-Z]{2}\d+ -> BLOCKED (returns true)
  // - Returns with random alphabets/numbers (e.g. numeric barcodes, RC..., RET..., etc.) -> ALLOWED (returns false)
  function isNonGmhParcel(code) {
    if (!code || typeof code !== "string") return false;
    const clean = code.trim().toUpperCase();
    const hub = getActiveHub();

    // 1. If it begins with active hub prefix (GMH or GOF), it is authorized
    if (clean.startsWith(hub.prefix)) {
      return false;
    }

    // 2. Known GoFleet hub parcel prefixes excluding the active hub prefix
    const allHubPrefixes = ["GOF", "GMH", "GMK", "GFS", "GTG", "GRB"];
    const otherParcelPrefixes = allHubPrefixes.filter((p) => p !== hub.prefix);
    if (otherParcelPrefixes.some((p) => clean.startsWith(p))) {
      return true;
    }

    // 3. General GoFleet parcel pattern: 'G' followed by 2 letters and digits (e.g. GXX123456)
    if (/^G[A-Z]{2}\d/i.test(clean)) {
      return true;
    }

    // 4. Otherwise, it is a return (random alphabets and numbers, e.g. numeric barcodes, RC..., RET..., etc.)
    return false;
  }

  function injectGmhStyles() {
    if (document.getElementById("gofleet-gmh-styles")) return;
    const style = document.createElement("style");
    style.id = "gofleet-gmh-styles";
    style.textContent = `
      @keyframes gofleetGmhFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes gofleetGmhScaleIn {
        from { opacity: 0; transform: scale(0.92); }
        to { opacity: 1; transform: scale(1); }
      }
      #gofleet-gmh-error-overlay * {
        box-sizing: border-box !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // Find scan input on page
  function findScanInput() {
    let el = document.getElementById("js-barcode-input");
    if (el) return el;

    el = document.querySelector(
      "input#js-barcode-input, " +
      "input[name*='barcode' i], input[id*='barcode' i], " +
      "input[name*='colis' i], input[id*='colis' i], " +
      "input[name*='tracking' i], input[id*='tracking' i], " +
      "input[name*='cab' i], input[id*='cab' i], " +
      "input[placeholder*='colis' i], input[placeholder*='scan' i], " +
      "input[placeholder*='tracking' i], input[placeholder*='code' i], " +
      "input[placeholder*='barre' i]"
    );
    if (el) return el;

    const visibleInputs = Array.from(document.querySelectorAll("input[type='text'], input:not([type])"));
    for (const input of visibleInputs) {
      if (input.readOnly || input.disabled || input.type === "hidden") continue;
      if (input.name === "dateFilter" || input.id === "dateFilter") continue;
      const rect = input.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return input;
    }
    return null;
  }

  // Play audio warning beep
  function playGmhErrorBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") ctx.resume();

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(400, ctx.currentTime);
      osc.frequency.setValueAtTime(220, ctx.currentTime + 0.12);

      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start();
      osc.stop(ctx.currentTime + 0.32);
    } catch (e) {}
  }

  // Show error modal for non-GMH parcel
  function showGmhErrorModal(code) {
    injectGmhStyles();
    const existing = document.getElementById("gofleet-gmh-error-overlay");
    if (existing) existing.remove();

    playGmhErrorBeep();

    const overlay = document.createElement("div");
    overlay.id = "gofleet-gmh-error-overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      top: "0",
      left: "0",
      width: "100vw",
      height: "100vh",
      backgroundColor: "rgba(15, 23, 42, 0.8)",
      backdropFilter: "blur(4px)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: "999999",
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
      animation: "gofleetGmhFadeIn 0.2s ease-out"
    });

    const modal = document.createElement("div");
    Object.assign(modal.style, {
      backgroundColor: "#ffffff",
      borderRadius: "16px",
      padding: "28px 32px",
      maxWidth: "480px",
      width: "90%",
      boxShadow: "0 25px 50px -12px rgba(0, 0, 0, 0.4)",
      textAlign: "center",
      border: "2px solid #ef4444",
      animation: "gofleetGmhScaleIn 0.2s ease-out"
    });

    const iconDiv = document.createElement("div");
    iconDiv.textContent = "🚫";
    Object.assign(iconDiv.style, {
      width: "60px",
      height: "60px",
      borderRadius: "50%",
      backgroundColor: "#fee2e2",
      color: "#dc2626",
      fontSize: "30px",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      margin: "0 auto 16px auto",
      boxShadow: "0 4px 12px rgba(239, 68, 68, 0.25)"
    });

    const hub = getActiveHub();
    const title = document.createElement("h3");
    title.textContent = `Colis Non Autorisé (Non ${hub.prefix})`;
    Object.assign(title.style, {
      color: "#991b1b",
      fontSize: "20px",
      fontWeight: "700",
      margin: "0 0 12px 0"
    });

    const codeBox = document.createElement("div");
    codeBox.textContent = code;
    Object.assign(codeBox.style, {
      display: "inline-block",
      backgroundColor: "#fef2f2",
      border: "1px dashed #f87171",
      color: "#b91c1c",
      padding: "8px 16px",
      borderRadius: "8px",
      fontSize: "17px",
      fontWeight: "700",
      letterSpacing: "1px",
      fontFamily: "monospace",
      margin: "0 0 14px 0",
      wordBreak: "break-all"
    });

    const desc = document.createElement("p");
    desc.innerHTML = `Ce colis ne commence pas par <strong>${hub.prefix}</strong> (${hub.label}). Seuls les colis <strong>${hub.prefix}</strong> sont autorisés au scan sur cette page.<br/><br/><span style="color:#059669;font-weight:600;font-size:13px;">ℹ️ Note : Les retours restent autorisés au scan normalement.</span>`;
    Object.assign(desc.style, {
      color: "#4b5563",
      fontSize: "14px",
      lineHeight: "1.5",
      margin: "0 0 24px 0"
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "OK, Compris";
    Object.assign(closeBtn.style, {
      backgroundColor: "#dc2626",
      color: "#ffffff",
      border: "none",
      padding: "11px 28px",
      borderRadius: "8px",
      fontSize: "15px",
      fontWeight: "600",
      cursor: "pointer",
      boxShadow: "0 4px 12px rgba(220, 38, 38, 0.3)",
      outline: "none",
      transition: "background-color 0.2s"
    });

    closeBtn.onmouseover = () => { closeBtn.style.backgroundColor = "#b91c1c"; };
    closeBtn.onmouseout = () => { closeBtn.style.backgroundColor = "#dc2626"; };

    function closeModal() {
      window.removeEventListener("keydown", handleModalKeydown, true);
      overlay.remove();
      const input = findScanInput();
      if (input) {
        input.value = "";
        setTimeout(() => {
          try { input.focus(); } catch (e) {}
        }, 50);
      }
    }

    function handleModalKeydown(e) {
      if (e.key === "Enter" || e.key === "Escape" || e.key === " " || e.keyCode === 13 || e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        closeModal();
      }
    }

    closeBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    });

    window.addEventListener("keydown", handleModalKeydown, true);

    modal.appendChild(iconDiv);
    modal.appendChild(title);
    modal.appendChild(codeBox);
    modal.appendChild(desc);
    modal.appendChild(closeBtn);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    setTimeout(() => {
      try { closeBtn.focus(); } catch (e) {}
    }, 50);
  }

  // Intercept scan attempts on GMH pages
  function interceptGmhScan(e, inputEl) {
    if (!isGmhFilterPage()) return;
    if (!inputEl) inputEl = findScanInput();
    if (!inputEl) return;

    const rawVal = inputEl.value || "";
    const cleanVal = cleanScanValue(rawVal);
    if (!cleanVal) return;

    if (isNonGmhParcel(cleanVal)) {
      // STOP SCAN COMPLETELY
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      inputEl.value = "";
      showGmhErrorModal(cleanVal);
      return false;
    }
  }

  // 1. CAPTURING KEYDOWN
  document.addEventListener(
    "keydown",
    (e) => {
      if (!isGmhFilterPage()) return;
      if (e.key !== "Enter" && e.keyCode !== 13) return;

      const target = e.target;
      if (!target || target.tagName !== "INPUT") return;
      if (target.type === "hidden" || target.readOnly || target.disabled) return;
      if (target.name === "dateFilter" || target.id === "dateFilter") return;

      interceptGmhScan(e, target);
    },
    true
  );

  // 2. CAPTURING KEYPRESS
  document.addEventListener(
    "keypress",
    (e) => {
      if (!isGmhFilterPage()) return;
      if (e.key !== "Enter" && e.keyCode !== 13) return;

      const target = e.target;
      if (!target || target.tagName !== "INPUT") return;
      if (target.type === "hidden" || target.readOnly || target.disabled) return;
      if (target.name === "dateFilter" || target.id === "dateFilter") return;

      const cleanVal = cleanScanValue(target.value);
      if (cleanVal && isNonGmhParcel(cleanVal)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return false;
      }
    },
    true
  );

  // 3. CAPTURING FORM SUBMIT
  document.addEventListener(
    "submit",
    (e) => {
      if (!isGmhFilterPage()) return;
      const form = e.target;
      if (!form || form.tagName !== "FORM") return;

      const input = form.querySelector("input#js-barcode-input, input[type='text'], input:not([type])");
      if (input) {
        interceptGmhScan(e, input);
      }
    },
    true
  );

  // 4. CAPTURING BUTTON CLICK
  document.addEventListener(
    "click",
    (e) => {
      if (!isGmhFilterPage()) return;
      const btn = e.target.closest("button, input[type='submit'], .btn, a.btn");
      if (!btn) return;

      const scanInput = findScanInput();
      if (!scanInput) return;
      if (btn.contains(scanInput)) return;

      const cleanVal = cleanScanValue(scanInput.value);
      if (cleanVal && isNonGmhParcel(cleanVal)) {
        const btnText = (btn.textContent || "").toLowerCase();
        if (
          btn.type === "submit" ||
          btn.closest("form") === scanInput.closest("form") ||
          btnText.includes("scan") ||
          btnText.includes("valid") ||
          btnText.includes("cherch") ||
          btnText.includes("ajouter")
        ) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          scanInput.value = "";
          showGmhErrorModal(cleanVal);
          return false;
        }
      }
    },
    true
  );

  // 5. Visual Security Badge
  function mountGmhBadgeSafely(badge, input) {
    let wrapper = document.getElementById("gofleet-gmh-security-badge-wrapper");
    if (!wrapper) {
      wrapper = document.createElement("div");
      wrapper.id = "gofleet-gmh-security-badge-wrapper";
      Object.assign(wrapper.style, {
        display: "block",
        width: "100%",
        marginBottom: "8px",
        marginTop: "4px",
        clear: "both",
        flexBasis: "100%"
      });
    }

    if (!wrapper.contains(badge)) {
      wrapper.appendChild(badge);
    }

    const outerContainer =
      input.closest(".form-group, .row, .col, [class*='col-'], .card-toolbar, form") ||
      input.parentElement;

    if (outerContainer && outerContainer.parentElement && outerContainer !== document.body) {
      if (wrapper.parentElement !== outerContainer.parentElement || wrapper.nextElementSibling !== outerContainer) {
        outerContainer.parentElement.insertBefore(wrapper, outerContainer);
      }
    } else if (input.parentElement) {
      input.parentElement.insertBefore(wrapper, input);
    }
  }

  function updateGmhSecurityBadge() {
    if (!isGmhFilterPage()) return;
    const input = findScanInput();
    if (!input) return;

    let badge = document.getElementById("gofleet-gmh-security-badge");
    let wrapper = document.getElementById("gofleet-gmh-security-badge-wrapper");
    const hub = getActiveHub();
    const isProperlyMounted =
      badge &&
      document.body.contains(badge) &&
      !input.parentElement.contains(badge);

    if (isProperlyMounted && wrapper && document.body.contains(wrapper) && lastBadgeCity === hub.key) {
      return;
    }

    if (!badge) {
      badge = document.createElement("div");
      badge.id = "gofleet-gmh-security-badge";
      Object.assign(badge.style, {
        display: "inline-flex",
        alignItems: "center",
        gap: "6px",
        fontSize: "12px",
        fontWeight: "600",
        color: "#1e40af",
        backgroundColor: "#dbeafe",
        border: "1px solid #bfdbfe",
        padding: "4px 12px",
        borderRadius: "20px",
        width: "fit-content",
        boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
        transition: "all 0.3s ease"
      });
    }
    badge.innerHTML = `🛡️ <strong>Scan Filtré (${hub.label}) :</strong> Colis ${hub.prefix} &amp; Retours uniquement`;
    badge.style.color = hub.key === "casablanca" ? "#065f46" : "#1e40af";
    badge.style.backgroundColor = hub.key === "casablanca" ? "#d1fae5" : "#dbeafe";
    badge.style.borderColor = hub.key === "casablanca" ? "#6ee7b7" : "#bfdbfe";
    lastBadgeCity = hub.key;

    mountGmhBadgeSafely(badge, input);
  }

  let gmhBadgeTimeout = null;
  function debouncedUpdateGmhSecurityBadge() {
    if (gmhBadgeTimeout) clearTimeout(gmhBadgeTimeout);
    gmhBadgeTimeout = setTimeout(() => {
      if (isGmhFilterPage()) {
        updateGmhSecurityBadge();
      }
    }, 250);
  }

  if (document.body && document.body instanceof Node) {
    const observer = new MutationObserver((mutations) => {
      if (!isGmhFilterPage()) return;
      const isSelfMutation = mutations.every((m) => {
        const t = m.target;
        return (
          t &&
          (t.id === "gofleet-gmh-security-badge" ||
            t.id === "gofleet-gmh-security-badge-wrapper" ||
            (t.closest &&
              (t.closest("#gofleet-gmh-security-badge") ||
                t.closest("#gofleet-gmh-security-badge-wrapper"))))
        );
      });
      if (!isSelfMutation) {
        debouncedUpdateGmhSecurityBadge();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  setTimeout(updateGmhSecurityBadge, 500);
  setTimeout(updateGmhSecurityBadge, 1500);
  setTimeout(updateGmhSecurityBadge, 3000);
})();

// =========================================================================
// --- End Affectation / Palette GMH Scan Validation Module ---
// =========================================================================

