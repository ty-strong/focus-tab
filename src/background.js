import { focusStartupWindows, focusWindowActiveTab } from './focus.js';
import { loadSettings } from './settings.js';

// Toolbar icon click OR keyboard shortcut (_execute_action)
chrome.action.onClicked.addListener(async (tab) => {
  const settings = await loadSettings();
  let windowId = tab?.windowId;

  if (windowId === undefined) {
    try {
      const win = await chrome.windows.getLastFocused({
        windowTypes: ['normal'],
      });
      windowId = win?.id;
    } catch {
      return;
    }
  }

  if (windowId !== undefined) {
    await focusWindowActiveTab(windowId, settings);
  }
});

// Automatically focus restored windows when Brave starts
chrome.runtime.onStartup.addListener(async () => {
  const settings = await loadSettings();
  await focusStartupWindows(settings);
});

// Support "Test Focus Now" button from the Options page
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'FOCUS_ACTIVE_TAB') {
    (async () => {
      try {
        const settings = await loadSettings();
        const win = await chrome.windows.getLastFocused({
          windowTypes: ['normal'],
        });
        if (!win?.id) {
          sendResponse({ ok: false, error: 'No browser window found.' });
          return;
        }
        const result = await focusWindowActiveTab(win.id, settings);
        sendResponse(result);
      } catch (err) {
        sendResponse({ ok: false, error: err?.message ?? String(err) });
      }
    })();
    return true; // keep message channel open for async sendResponse
  }
  return false;
});
