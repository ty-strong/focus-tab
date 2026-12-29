export const DEFAULT_SETTINGS = Object.freeze({
  autoFocusOnStartup: true,
  focusAllWindowsOnStartup: true,
  startupDelayMs: 1500,
  switchDelayMs: 80,
  strategy: 'auto', // 'auto' | 'temp-tab' | 'switch-neighbor'
});

const VALID_STRATEGIES = new Set(['auto', 'temp-tab', 'switch-neighbor']);

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(num)));
}

export function normalizeSettings(raw = {}) {
  return {
    autoFocusOnStartup:
      typeof raw.autoFocusOnStartup === 'boolean'
        ? raw.autoFocusOnStartup
        : DEFAULT_SETTINGS.autoFocusOnStartup,
    focusAllWindowsOnStartup:
      typeof raw.focusAllWindowsOnStartup === 'boolean'
        ? raw.focusAllWindowsOnStartup
        : DEFAULT_SETTINGS.focusAllWindowsOnStartup,
    startupDelayMs: clampInt(
      raw.startupDelayMs,
      0,
      15000,
      DEFAULT_SETTINGS.startupDelayMs
    ),
    switchDelayMs: clampInt(
      raw.switchDelayMs,
      20,
      1000,
      DEFAULT_SETTINGS.switchDelayMs
    ),
    strategy: VALID_STRATEGIES.has(raw.strategy)
      ? raw.strategy
      : DEFAULT_SETTINGS.strategy,
  };
}

export async function loadSettings(storageArea = chrome.storage.sync) {
  try {
    const stored = await storageArea.get(DEFAULT_SETTINGS);
    return normalizeSettings(stored);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(partial, storageArea = chrome.storage.sync) {
  const current = await loadSettings(storageArea);
  const next = normalizeSettings({ ...current, ...partial });
  await storageArea.set(next);
  return next;
}
