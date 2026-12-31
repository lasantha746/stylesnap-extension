/**
 * StyleSnap — Manifest V3 Background Service Worker
 * Opens the Chrome Side Panel automatically when the user clicks the toolbar icon.
 */

function configureSidePanelBehavior() {
  if (!chrome.sidePanel || typeof chrome.sidePanel.setPanelBehavior !== 'function') {
    return;
  }

  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => {
      console.warn('[StyleSnap] Could not configure side panel behavior:', err);
    });
}

// Configure when the extension is installed or updated
chrome.runtime.onInstalled.addListener(() => {
  configureSidePanelBehavior();
});

// Re-apply when the browser starts up
chrome.runtime.onStartup.addListener(() => {
  configureSidePanelBehavior();
});

// Also apply immediately when the service worker wakes up
configureSidePanelBehavior();
