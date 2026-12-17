import { updaterStatus, checkForUpdates, installUpdate } from "../../adapters/updater-api.mjs";
import { saveDocumentsBeforeUpdate } from "../../core/update-preparation.mjs";

export function createUpdater({
  getDocuments,
  query: $,
  t,
  toast,
  errorText,
  isDirty,
  hasActiveTasks,
  flushStudioSaves,
  confirm,
  save,
  refreshAuthoring,
}) {
  let status = null;
  let check = null;
  let checking = false;
  let installation = null;
  let failure = null;
  let listeners;

  function isInstalling() {
    return Boolean(installation && installation.phase !== "flushing");
  }

  function showState(state, label, detail) {
    const indicator = $("#update-state");
    indicator.dataset.state = state;
    indicator.textContent = t(label);
    $("#update-detail").textContent = detail;
  }

  function updateUi() {
    const configured = Boolean(status?.configured);
    const current = status?.current_version || $("#app-version")?.textContent || "";
    const available = Boolean(check?.available);
    const busy = checking || Boolean(installation);
    $("#update-current-version").textContent = current;
    $("#update-channel").textContent = status?.channel || "stable";
    $("#check-updates").disabled = !configured || busy;
    $("#install-update").disabled = !configured || busy || !available;
    $("#install-update").classList.toggle("hidden", !available);
    $("#update-progress").classList.toggle("hidden", !installation);
    const notes = $("#update-notes");
    notes.classList.toggle("hidden", !available || checking);
    if (available) notes.textContent = check.notes || t("noReleaseNotes");

    if (!configured) {
      showState(
        "disabled",
        "updatesUnavailable",
        t(
          status?.reason === "trial_disabled"
            ? "updatesTrialUnavailableHelp"
            : "updatesUnavailableHelp",
        ),
      );
    } else if (checking) {
      showState("working", "checkingUpdates", t("checkingUpdatesHelp"));
    } else if (installation) {
      const { phase, total, downloaded, version } = installation;
      const percent = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
      $("#update-progress-bar").value = percent;
      $("#update-progress-label").textContent = total > 0 ? `${percent}%` : "…";
      showState(
        "working",
        phase === "installing" ? "updateInstalling" : "updateSavingDocuments",
        version ? `${t("updateVersion")} ${version}` : "",
      );
    } else if (failure) {
      showState("error", failure.label, failure.detail);
    } else if (available) {
      const date = check.pub_date ? ` · ${check.pub_date}` : "";
      showState("available", "updateAvailable", `${t("updateVersion")} ${check.version}${date}`);
    } else if (check) {
      showState("ready", "upToDate", `${t("currentVersion")} ${current}`);
    } else {
      showState("ready", "updatesReady", t("updatesManualHelp"));
    }
  }

  async function initializeUpdater() {
    try {
      status = await updaterStatus();
    } catch {
      status = {
        configured: false,
        current_version: $("#app-version")?.textContent || "",
        channel: "stable",
        reason: "unavailable",
      };
    }
    updateUi();
  }

  async function checkUpdates() {
    if (!status?.configured || checking || installation) return;
    checking = true;
    failure = null;
    updateUi();
    try {
      check = await checkForUpdates();
      if (!check?.available) toast(t("upToDate"), "success");
    } catch (error) {
      check = null;
      failure = { label: "updateCheckFailed", detail: errorText(error) };
    } finally {
      checking = false;
      updateUi();
    }
  }

  async function installAvailableUpdate() {
    if (!status?.configured || !check?.available || checking || installation) return;
    const job = {
      version: check.version,
      phase: "flushing",
      downloaded: 0,
      total: 0,
      finished: false,
    };
    installation = job;
    failure = null;
    updateUi();
    try {
      if (!(await flushStudioSaves())) return;
      if (hasActiveTasks()) {
        toast(t("updateFinishTasks"), "info");
        return;
      }
      job.phase = "saving";
      refreshAuthoring();
      updateUi();
      const ready = await saveDocumentsBeforeUpdate({
        getDocuments,
        isDirty,
        confirm: () =>
          confirm({
            title: t("updateSaveDocuments"),
            message: t("updateSaveDocumentsHelp"),
            confirmLabel: t("saveAndInstallUpdate"),
          }),
        save,
      });
      if (!ready) {
        toast(t("updatePostponed"), "info");
        return;
      }
      job.phase = "installing";
      updateUi();
      await installUpdate(job.version);
      toast(t("updateInstalled"), "success");
    } catch (error) {
      failure = { label: "updateInstallFailed", detail: errorText(error) };
    } finally {
      const wasInstalling = isInstalling();
      installation = null;
      if (wasInstalling) refreshAuthoring();
      updateUi();
    }
  }

  function reportProgress({ event, version, chunk_length, content_length }) {
    const job = installation;
    if (job?.phase !== "installing" || job.finished || version !== job.version) return;
    if (event === "progress") {
      job.downloaded += Number(chunk_length) || 0;
      if (Number(content_length) > 0) job.total = Number(content_length);
    } else if (event === "finished") {
      job.downloaded = job.total || job.downloaded;
      job.finished = true;
    } else {
      return;
    }
    updateUi();
  }

  function bind() {
    listeners?.abort();
    listeners = new AbortController();
    const { signal } = listeners;
    $("#check-updates").addEventListener("click", checkUpdates, { signal });
    $("#install-update").addEventListener("click", installAvailableUpdate, { signal });
  }

  return { bind, updateUi, initializeUpdater, checkUpdates, isInstalling, reportProgress };
}
