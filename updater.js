// Auto-update checker & downloader for GoFleet Enhancer (MV3 ES module)
import { HUB_META } from "./hub_meta.js";

export const GITHUB_OWNER = "shadowofleaf96";
export const GITHUB_REPO = "GoFleet-Enhancer";
export const HUB_FOLDER = HUB_META?.folder || (HUB_META?.city === "casablanca" ? "casa" : "mohammedia");
export const GITHUB_BRANCH = HUB_META?.branch || (HUB_META?.city === "casablanca" ? "casa-main" : "mohammedia");

export const REMOTE_MANIFEST_URL = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/manifest.json`;
export const REMOTE_SUBDIR_MANIFEST_URL = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}/${HUB_FOLDER}/manifest.json`;
export const REMOTE_COMMITS_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/commits/${GITHUB_BRANCH}`;
export const DOWNLOAD_ZIP_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/archive/refs/heads/${GITHUB_BRANCH}.zip`;
export const REPO_BRANCH_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/tree/${GITHUB_BRANCH}`;

export const UPDATE_STATE_KEY = "gofleet_update_state";
export const KNOWN_SHA_KEY = "gofleet_known_commit_sha";
export const NOTIFIED_SIG_KEY = "gofleet_notified_update_sig";

const CHECK_COOLDOWN_MS = 4 * 60 * 60 * 1000; // 4 hours

export function compareVersions(vA, vB) {
  const partsA = String(vA || "0").replace(/[^0-9.]/g, "").split(".").map((n) => parseInt(n, 10) || 0);
  const partsB = String(vB || "0").replace(/[^0-9.]/g, "").split(".").map((n) => parseInt(n, 10) || 0);
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const a = partsA[i] || 0;
    const b = partsB[i] || 0;
    if (a > b) return 1;
    if (a < b) return -1;
  }
  return 0;
}

export async function getStoredUpdateState() {
  const res = await chrome.storage.local.get({ [UPDATE_STATE_KEY]: null });
  return res[UPDATE_STATE_KEY] || null;
}

export function setUpdateBadge(hasUpdate) {
  try {
    if (!chrome.action?.setBadgeText) return;
    if (hasUpdate) {
      chrome.action.setBadgeText({ text: "MAJ" });
      chrome.action.setBadgeBackgroundColor?.({ color: "#e11d48" });
    } else {
      chrome.action.setBadgeText({ text: "" });
    }
  } catch (_) {}
}

export async function checkForExtensionUpdate({ force = false, notify = true } = {}) {
  const localVersion = String(chrome.runtime?.getManifest?.()?.version || "1.2").trim();
  const prev = await getStoredUpdateState();
  const nowMs = Date.now();

  if (!force && prev?.checkedAtMs && nowMs - prev.checkedAtMs < CHECK_COOLDOWN_MS) {
    setUpdateBadge(Boolean(prev.hasUpdate));
    return { ok: true, cached: true, state: prev };
  }

  let remoteVersion = localVersion;
  let latestSha = "";
  let commitMessage = "";
  let commitDate = "";

  try {
    const bust = `_t=${nowMs}`;
    let manResp = await fetch(`${REMOTE_MANIFEST_URL}?${bust}`, { cache: "no-store" });
    if (manResp.status === 404 && REMOTE_SUBDIR_MANIFEST_URL !== REMOTE_MANIFEST_URL) {
      manResp = await fetch(`${REMOTE_SUBDIR_MANIFEST_URL}?${bust}`, { cache: "no-store" });
    }
    if (!manResp.ok) {
      throw new Error(`Manifest HTTP ${manResp.status}`);
    }
    const manJson = await manResp.json();
    if (manJson?.version) {
      remoteVersion = String(manJson.version).trim();
    }

    // Best-effort commit check so updates without a manifest version bump are also detected
    try {
      const cResp = await fetch(`${REMOTE_COMMITS_URL}?${bust}`, {
        cache: "no-store",
        headers: { Accept: "application/vnd.github.v3+json" },
      });
      if (cResp.ok) {
        const cJson = await cResp.json();
        latestSha = String(cJson?.sha || "").slice(0, 7);
        commitMessage = String(cJson?.commit?.message || "").split("\n")[0].trim();
        commitDate = String(cJson?.commit?.committer?.date || cJson?.commit?.author?.date || "");
      }
    } catch (_) {}

    const st = await chrome.storage.local.get({
      [KNOWN_SHA_KEY]: "",
      [NOTIFIED_SIG_KEY]: "",
    });
    let knownSha = String(st[KNOWN_SHA_KEY] || "").trim();
    const versionBumped = compareVersions(remoteVersion, localVersion) > 0;

    // On very first run when versions match, record current HEAD SHA as baseline so we don't alert on fresh install
    if (!knownSha && latestSha && !versionBumped) {
      knownSha = latestSha;
      await chrome.storage.local.set({ [KNOWN_SHA_KEY]: knownSha });
    }

    const commitAhead = Boolean(knownSha && latestSha && latestSha !== knownSha);
    const hasUpdate = versionBumped || commitAhead;

    const state = {
      ok: true,
      checkedAt: new Date(nowMs).toISOString(),
      checkedAtMs: nowMs,
      localVersion,
      remoteVersion,
      knownSha,
      latestSha,
      commitMessage,
      commitDate,
      hasUpdate,
      branch: GITHUB_BRANCH,
      reason: versionBumped ? "version" : commitAhead ? "commit" : "up_to_date",
      downloadUrl: DOWNLOAD_ZIP_URL,
      releaseUrl: REPO_BRANCH_URL,
    };

    await chrome.storage.local.set({ [UPDATE_STATE_KEY]: state });
    setUpdateBadge(hasUpdate);

    if (notify && hasUpdate && chrome.notifications?.create) {
      const sig = `${remoteVersion}::${latestSha}`;
      if (st[NOTIFIED_SIG_KEY] !== sig) {
        await chrome.storage.local.set({ [NOTIFIED_SIG_KEY]: sig });
        chrome.notifications.create(`gofleet_update_${nowMs}`, {
          type: "basic",
          iconUrl: chrome.runtime.getURL("icons/icons128.png"),
          title: `GoFleet Enhancer • Mise à jour disponible (v${remoteVersion})`,
          message: commitMessage
            ? `${commitMessage} — Ouvrez le popup ou lancez update-gofleet.bat`
            : `Une nouvelle version est disponible sur GitHub (${GITHUB_BRANCH}).`,
          priority: 1,
        });
      }
    }

    return { ok: true, cached: false, state };
  } catch (err) {
    const fallbackState = {
      ...(prev || {}),
      ok: false,
      localVersion,
      error: err?.message || String(err),
      checkedAt: new Date(nowMs).toISOString(),
      checkedAtMs: prev?.checkedAtMs || 0,
    };
    return { ok: false, error: fallbackState.error, state: fallbackState };
  }
}

export async function downloadExtensionUpdateZip() {
  if (!chrome.downloads?.download) {
    return { ok: false, error: "Permission downloads indisponible." };
  }
  return new Promise((resolve) => {
    chrome.downloads.download(
      {
        url: DOWNLOAD_ZIP_URL,
        filename: `GoFleet-Enhancer-${GITHUB_BRANCH}.zip`,
        conflictAction: "uniquify",
        saveAs: false,
      },
      (downloadId) => {
        if (chrome.runtime?.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          resolve({ ok: true, downloadId, url: DOWNLOAD_ZIP_URL });
        }
      }
    );
  });
}

export async function acknowledgeUpdateAndReload() {
  const prev = await getStoredUpdateState();
  if (prev?.latestSha) {
    await chrome.storage.local.set({
      [KNOWN_SHA_KEY]: prev.latestSha,
      [UPDATE_STATE_KEY]: { ...prev, hasUpdate: false, knownSha: prev.latestSha },
    });
  }
  setUpdateBadge(false);
  chrome.runtime?.reload?.();
  return { ok: true };
}
