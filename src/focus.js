import { DEFAULT_SETTINGS, normalizeSettings } from './settings.js';

const TAB_GROUP_ID_NONE = -1;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const inFlightWindows = new Set();

function isSameOrNoGroup(candidate, activeTab) {
  const groupId = candidate.groupId;
  return (
    groupId === undefined ||
    groupId === TAB_GROUP_ID_NONE ||
    groupId === activeTab.groupId
  );
}

/**
 * Picks the best existing tab to briefly switch to so Brave's native vertical
 * tab strip triggers a selection change and scrolls back to `activeTab`.
 *
 * By default (`allowUnloaded: false`), only picks already-loaded, non-discarded
 * tabs that are not inside another tab group (preventing waking sleeping tabs
 * or expanding collapsed tab groups).
 */
export function findBounceTab(tabs, activeTab, { allowUnloaded = false } = {}) {
  const otherTabs = tabs.filter(
    (tab) => tab.id !== undefined && tab.id !== activeTab.id
  );
  if (otherTabs.length === 0) {
    return null;
  }

  const pickClosest = (candidates) => {
    if (candidates.length === 0) {
      return null;
    }
    return candidates.reduce((best, current) => {
      const bestDist = Math.abs(best.index - activeTab.index);
      const currDist = Math.abs(current.index - activeTab.index);
      if (currDist !== bestDist) {
        return currDist < bestDist ? current : best;
      }
      // Tie-break: prefer matching pinned state so we stay near the same strip section
      if (Boolean(current.pinned) === Boolean(activeTab.pinned) && Boolean(best.pinned) !== Boolean(activeTab.pinned)) {
        return current;
      }
      return best;
    });
  };

  if (!allowUnloaded) {
    const safeLoaded = otherTabs.filter(
      (tab) =>
        !tab.discarded &&
        tab.status === 'complete' &&
        isSameOrNoGroup(tab, activeTab)
    );
    return pickClosest(safeLoaded);
  }

  // When unloaded tabs are allowed ('switch-neighbor'), still prefer tabs
  // that won't expand an unrelated tab group if any exist.
  const sameOrNoGroup = otherTabs.filter((tab) =>
    isSameOrNoGroup(tab, activeTab)
  );
  return pickClosest(sameOrNoGroup.length > 0 ? sameOrNoGroup : otherTabs);
}

async function bounceViaExistingTab(api, sleep, activeTab, bounceTab, switchDelayMs) {
  await api.tabs.update(bounceTab.id, { active: true });
  await sleep(switchDelayMs);
  await api.tabs.update(activeTab.id, { active: true });
  return {
    ok: true,
    method: 'switch-tab',
    activeTabId: activeTab.id,
    bounceTabId: bounceTab.id,
  };
}

async function bounceViaTempTab(api, sleep, windowId, activeTab, switchDelayMs) {
  const createProps = {
    windowId,
    active: true,
    url: 'about:blank',
  };

  // Place right beside the active tab when unpinned and ungrouped so the strip
  // scrolls straight to its neighborhood without disturbing tab groups.
  const isUngrouped =
    activeTab.groupId === undefined || activeTab.groupId === TAB_GROUP_ID_NONE;
  if (!activeTab.pinned && isUngrouped && typeof activeTab.index === 'number') {
    createProps.index = activeTab.index + 1;
  }

  const tempTab = await api.tabs.create(createProps);
  try {
    await sleep(switchDelayMs);
    try {
      await api.tabs.update(activeTab.id, { active: true });
    } catch {
      // Active tab may have been closed during the short delay; still clean up tempTab.
    }
  } finally {
    if (tempTab?.id !== undefined) {
      try {
        await api.tabs.remove(tempTab.id);
      } catch {
        // Ignore if the temporary tab was already closed.
      }
    }
  }

  return {
    ok: true,
    method: 'temp-tab',
    activeTabId: activeTab.id,
  };
}

/**
 * Forces Brave's native vertical tab strip to scroll to the active tab in `windowId`.
 */
export async function focusWindowActiveTab(
  windowId,
  rawOptions = DEFAULT_SETTINGS,
  deps = {}
) {
  const api = deps.chrome ?? chrome;
  const sleep = deps.sleep ?? defaultSleep;
  const lockSet = deps.inFlightWindows ?? inFlightWindows;
  const options = normalizeSettings(rawOptions);

  if (lockSet.has(windowId)) {
    return { ok: true, skipped: 'in-flight', windowId };
  }

  lockSet.add(windowId);
  try {
    const tabs = await api.tabs.query({ windowId });
    if (tabs.length <= 1) {
      return { ok: true, skipped: 'single-tab', windowId };
    }

    const activeTab = tabs.find((tab) => tab.active);
    if (!activeTab || activeTab.id === undefined) {
      return { ok: false, skipped: 'no-active-tab', windowId };
    }

    if (options.strategy === 'temp-tab') {
      return await bounceViaTempTab(
        api,
        sleep,
        windowId,
        activeTab,
        options.switchDelayMs
      );
    }

    if (options.strategy === 'switch-neighbor') {
      const neighbor = findBounceTab(tabs, activeTab, { allowUnloaded: true });
      if (!neighbor) {
        return await bounceViaTempTab(
          api,
          sleep,
          windowId,
          activeTab,
          options.switchDelayMs
        );
      }
      return await bounceViaExistingTab(
        api,
        sleep,
        activeTab,
        neighbor,
        options.switchDelayMs
      );
    }

    // Default 'auto' strategy:
    // Prefer an already-loaded, safe tab (zero flicker, never wakes sleeping tabs);
    // fall back to a transient about:blank tab (ideal right after session restore).
    const loadedBounceTab = findBounceTab(tabs, activeTab, {
      allowUnloaded: false,
    });
    if (loadedBounceTab) {
      return await bounceViaExistingTab(
        api,
        sleep,
        activeTab,
        loadedBounceTab,
        options.switchDelayMs
      );
    }

    return await bounceViaTempTab(
      api,
      sleep,
      windowId,
      activeTab,
      options.switchDelayMs
    );
  } finally {
    lockSet.delete(windowId);
  }
}

/**
 * Runs on browser startup to scroll restored normal windows to their active tabs.
 */
export async function focusStartupWindows(
  rawOptions = DEFAULT_SETTINGS,
  deps = {}
) {
  const api = deps.chrome ?? chrome;
  const sleep = deps.sleep ?? defaultSleep;
  const options = normalizeSettings(rawOptions);

  if (!options.autoFocusOnStartup) {
    return { ok: true, skipped: 'disabled', results: [] };
  }

  if (options.startupDelayMs > 0) {
    await sleep(options.startupDelayMs);
  }

  const getTargetWindows = async () => {
    if (options.focusAllWindowsOnStartup) {
      return await api.windows.getAll({ windowTypes: ['normal'] });
    }
    try {
      const win = await api.windows.getLastFocused({ windowTypes: ['normal'] });
      return win ? [win] : [];
    } catch {
      return [];
    }
  };

  let windows = await getTargetWindows();
  if (windows.length === 0) {
    // Session restore may still be initializing windows; retry once.
    await sleep(1000);
    windows = await getTargetWindows();
  }

  const results = [];
  for (const win of windows) {
    if (win.id === undefined) continue;
    const res = await focusWindowActiveTab(win.id, options, deps);
    results.push({ windowId: win.id, ...res });
  }

  return { ok: true, results };
}
