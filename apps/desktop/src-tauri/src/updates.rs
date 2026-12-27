use crate::TRIAL_IDENTIFIER;
use serde::Serialize;
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;
use url::Url;

const DEFAULT_ENDPOINT: &str =
    "https://github.com/mragetsars/Mardas-Folio/releases/latest/download/latest.json";
const UPDATE_TIMEOUT_SECS: u64 = 30;
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(10 * 60);
static INSTALLING: AtomicBool = AtomicBool::new(false);

struct InstallGuard<'a>(&'a AtomicBool);

impl<'a> InstallGuard<'a> {
    fn acquire(flag: &'a AtomicBool) -> Result<Self, String> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .map(|_| Self(flag))
            .map_err(|_| "An update is already being installed.".into())
    }
}

impl Drop for InstallGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[derive(Clone, Serialize)]
pub struct UpdateStatus {
    pub configured: bool,
    pub current_version: String,
    pub channel: &'static str,
    pub endpoint: Option<String>,
    pub reason: Option<&'static str>,
}

#[derive(Clone, Serialize)]
pub struct UpdateCheck {
    pub available: bool,
    pub current_version: String,
    pub version: Option<String>,
    pub notes: Option<String>,
    pub pub_date: Option<String>,
}

#[derive(Clone, Serialize)]
struct UpdateProgress {
    event: &'static str,
    version: String,
    chunk_length: Option<usize>,
    content_length: Option<u64>,
}

fn compile_time_pubkey() -> Option<&'static str> {
    option_env!("MARDAS_UPDATER_PUBKEY")
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn compile_time_endpoint() -> &'static str {
    option_env!("MARDAS_UPDATE_ENDPOINT")
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or(DEFAULT_ENDPOINT)
}

fn validate_endpoint(value: &str) -> Result<Url, String> {
    let parsed = Url::parse(value).map_err(|error| format!("Invalid update endpoint: {error}"))?;
    if parsed.scheme() != "https" || parsed.host_str().is_none() {
        return Err("Update endpoint must use HTTPS.".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() || parsed.fragment().is_some() {
        return Err("Update endpoint must not contain credentials or fragments.".to_string());
    }
    Ok(parsed)
}

fn update_feed(
    identifier: &str,
    prerelease: bool,
    pubkey: Option<&'static str>,
    endpoint: &str,
) -> Result<(&'static str, Url), String> {
    if identifier == TRIAL_IDENTIFIER {
        return Err("Automatic updates are disabled in Trial.".into());
    }
    // The stable feed can still advertise a numerically newer legacy build.
    if prerelease {
        return Err("Automatic updates are disabled for prerelease builds.".into());
    }
    let pubkey =
        pubkey.ok_or_else(|| "Automatic updates are not configured for this build.".to_string())?;
    if pubkey.contains('\0') || pubkey.len() > 32 * 1024 {
        return Err("Embedded update public key is invalid.".to_string());
    }
    Ok((pubkey, validate_endpoint(endpoint)?))
}

fn update_configuration(app: &AppHandle) -> Result<(&'static str, Url), String> {
    let feed = update_feed(
        &app.config().identifier,
        !app.package_info().version.pre.is_empty(),
        compile_time_pubkey(),
        compile_time_endpoint(),
    )?;
    if app.package_info().version.to_string().trim().is_empty() {
        return Err("Application version is unavailable.".to_string());
    }
    Ok(feed)
}

pub fn status(app: &AppHandle) -> UpdateStatus {
    let current_version = app.package_info().version.to_string();
    let trial = app.config().identifier == TRIAL_IDENTIFIER;
    let channel = if trial {
        "trial"
    } else if !app.package_info().version.pre.is_empty() {
        "prerelease"
    } else {
        "stable"
    };
    match update_configuration(app) {
        Ok((_, endpoint)) => UpdateStatus {
            configured: true,
            current_version,
            channel,
            endpoint: Some(endpoint.to_string()),
            reason: None,
        },
        Err(_) => UpdateStatus {
            configured: false,
            current_version,
            channel,
            endpoint: None,
            reason: Some(if trial {
                "trial_disabled"
            } else {
                "not_configured"
            }),
        },
    }
}

async fn check_internal(app: &AppHandle) -> Result<Option<tauri_plugin_updater::Update>, String> {
    let (pubkey, endpoint) = update_configuration(app)?;
    let cleanup_app = app.clone();
    app.updater_builder()
        .pubkey(pubkey)
        .endpoints(vec![endpoint])
        .map_err(|error| format!("Could not configure update endpoint: {error}"))?
        .timeout(Duration::from_secs(UPDATE_TIMEOUT_SECS))
        // Windows updater exits directly, bypassing Tauri's normal Exit event.
        // Run only after the package signature has verified and before install.
        .on_before_exit(move || {
            cleanup_app
                .state::<crate::sidecar::ManagedSidecar>()
                .shutdown()
        })
        .build()
        .map_err(|error| format!("Could not initialize updater: {error}"))?
        .check()
        .await
        .map_err(|error| format!("Could not check for updates: {error}"))
}

#[tauri::command]
pub fn updater_status(app: AppHandle) -> UpdateStatus {
    status(&app)
}

#[tauri::command]
pub async fn updater_check(app: AppHandle) -> Result<UpdateCheck, String> {
    let current_version = app.package_info().version.to_string();
    let update = check_internal(&app).await?;
    Ok(match update {
        Some(update) => UpdateCheck {
            available: true,
            current_version,
            version: Some(update.version.to_string()),
            notes: update.body,
            pub_date: update.date.map(|value| value.to_string()),
        },
        None => UpdateCheck {
            available: false,
            current_version,
            version: None,
            notes: None,
            pub_date: None,
        },
    })
}

#[tauri::command]
pub async fn updater_install(app: AppHandle, expected_version: String) -> Result<bool, String> {
    let _install_guard = InstallGuard::acquire(&INSTALLING)?;
    let expected_version = expected_version.trim().to_string();
    if expected_version.is_empty() || expected_version.len() > 128 {
        return Err("Expected update version is invalid.".to_string());
    }

    let mut update = check_internal(&app)
        .await?
        .ok_or_else(|| "No update is currently available.".to_string())?;

    if update.version.to_string() != expected_version {
        return Err("The available update changed; check for updates again.".to_string());
    }
    // Feed metadata is small; a full bundled Chromium installer is hundreds of
    // megabytes. The metadata timeout must not cut off a healthy slow download.
    update.timeout = Some(DOWNLOAD_TIMEOUT);

    let version = update.version.to_string();
    let progress_app = app.clone();
    let finished_app = app.clone();
    update
        .download_and_install(
            move |chunk_length, content_length| {
                let _ = progress_app.emit(
                    "desktop-update-progress",
                    UpdateProgress {
                        event: "progress",
                        version: version.clone(),
                        chunk_length: Some(chunk_length),
                        content_length,
                    },
                );
            },
            move || {
                let _ = finished_app.emit(
                    "desktop-update-progress",
                    UpdateProgress {
                        event: "finished",
                        version: expected_version.clone(),
                        chunk_length: None,
                        content_length: None,
                    },
                );
            },
        )
        .await
        .map_err(|error| format!("Could not install update: {error}"))?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installer_guard_rejects_parallel_installs_and_releases_after_failure() {
        let flag = AtomicBool::new(false);
        let guard = InstallGuard::acquire(&flag).unwrap();
        assert!(InstallGuard::acquire(&flag).is_err());
        drop(guard);
        assert!(InstallGuard::acquire(&flag).is_ok());
    }

    #[test]
    fn trial_rejects_an_embedded_release_feed() {
        let endpoint = "https://example.invalid/latest.json";
        let key = Some("test-key");
        assert_eq!(
            update_feed(TRIAL_IDENTIFIER, false, key, endpoint).unwrap_err(),
            "Automatic updates are disabled in Trial."
        );
        assert_eq!(
            update_feed("io.github.mragetsars.mardas-folio", false, key, endpoint)
                .unwrap()
                .1
                .as_str(),
            endpoint
        );
    }

    #[test]
    fn prerelease_rejects_the_stable_feed_with_an_embedded_key() {
        assert_eq!(
            update_feed(
                "io.github.mragetsars.mardas-folio",
                true,
                Some("test-key"),
                DEFAULT_ENDPOINT
            )
            .unwrap_err(),
            "Automatic updates are disabled for prerelease builds."
        );
    }

    #[test]
    fn updater_rejects_insecure_or_credentialed_endpoints() {
        for endpoint in [
            "http://example.com/latest.json",
            "file:///tmp/latest.json",
            "https://user:secret@example.com/latest.json",
            "https://example.com/latest.json#fragment",
        ] {
            assert!(validate_endpoint(endpoint).is_err(), "{endpoint}");
        }
        assert!(validate_endpoint(DEFAULT_ENDPOINT).is_ok());
        assert!(DOWNLOAD_TIMEOUT > Duration::from_secs(UPDATE_TIMEOUT_SECS));
    }
}
