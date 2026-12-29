import assert from 'node:assert/strict';
import test from 'node:test';

import {
  findBounceTab,
  focusStartupWindows,
  focusWindowActiveTab,
} from '../src/focus.js';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/settings.js';

function createMockChrome({ tabsByWindow = {}, windows = [] } = {}) {
  const calls = [];
  let nextTabId = 9000;

  const api = {
    tabs: {
      async query({ windowId }) {
        calls.push(['tabs.query', { windowId }]);
        return (tabsByWindow[windowId] ?? []).map((t) => ({ ...t }));
      },
      async update(tabId, props) {
        calls.push(['tabs.update', tabId, props]);
        return { id: tabId, ...props };
      },
      async create(props) {
        const id = nextTabId++;
        calls.push(['tabs.create', props]);
        return { id, ...props };
      },
      async remove(tabId) {
        calls.push(['tabs.remove', tabId]);
      },
    },
    windows: {
      async getAll(query) {
        calls.push(['windows.getAll', query]);
        return windows.map((w) => ({ ...w }));
      },
      async getLastFocused(query) {
        calls.push(['windows.getLastFocused', query]);
        return windows[0] ? { ...windows[0] } : undefined;
      },
    },
  };

  return { api, calls };
}

test('normalizeSettings clamps delays and validates strategy', () => {
  const res = normalizeSettings({
    autoFocusOnStartup: false,
    startupDelayMs: -50,
    switchDelayMs: 5000,
    strategy: 'invalid',
  });
  assert.equal(res.autoFocusOnStartup, false);
  assert.equal(res.focusAllWindowsOnStartup, true);
  assert.equal(res.startupDelayMs, 0);
  assert.equal(res.switchDelayMs, 1000);
  assert.equal(res.strategy, 'auto');
});

test('findBounceTab picks nearest loaded tab outside other tab groups', () => {
  const activeTab = { id: 5, index: 5, active: true, groupId: -1, pinned: false };
  const tabs = [
    { id: 1, index: 0, discarded: false, status: 'complete', groupId: -1 },
    { id: 4, index: 4, discarded: true, status: 'complete', groupId: -1 }, // discarded -> skip
    activeTab,
    { id: 6, index: 6, discarded: false, status: 'complete', groupId: 99 }, // other group -> skip
    { id: 7, index: 7, discarded: false, status: 'unloaded', groupId: -1 }, // unloaded -> skip
    { id: 8, index: 8, discarded: false, status: 'complete', groupId: -1 }, // valid, dist 3
  ];

  const chosen = findBounceTab(tabs, activeTab, { allowUnloaded: false });
  assert.equal(chosen?.id, 8);
});

test('auto strategy bounces via nearest loaded tab without creating a temp tab', async () => {
  const { api, calls } = createMockChrome({
    tabsByWindow: {
      1: [
        { id: 10, index: 0, active: false, discarded: false, status: 'complete', groupId: -1 },
        { id: 11, index: 1, active: false, discarded: true, status: 'complete', groupId: -1 },
        { id: 12, index: 2, active: true, discarded: false, status: 'complete', groupId: -1 },
      ],
    },
  });

  const delays = [];
  const res = await focusWindowActiveTab(
    1,
    { ...DEFAULT_SETTINGS, switchDelayMs: 60 },
    { chrome: api, sleep: async (ms) => delays.push(ms), inFlightWindows: new Set() }
  );

  assert.equal(res.ok, true);
  assert.equal(res.method, 'switch-tab');
  assert.equal(res.bounceTabId, 10);
  assert.deepEqual(delays, [60]);
  assert.deepEqual(calls, [
    ['tabs.query', { windowId: 1 }],
    ['tabs.update', 10, { active: true }],
    ['tabs.update', 12, { active: true }],
  ]);
});

test('auto strategy falls back to temp about:blank tab on session restore when other tabs are sleeping', async () => {
  const { api, calls } = createMockChrome({
    tabsByWindow: {
      1: [
        { id: 10, index: 0, active: false, discarded: true, status: 'unloaded', groupId: -1 },
        { id: 11, index: 1, active: false, discarded: true, status: 'unloaded', groupId: -1 },
        { id: 12, index: 2, active: true, discarded: false, status: 'complete', groupId: -1, pinned: false },
      ],
    },
  });

  const delays = [];
  const res = await focusWindowActiveTab(
    1,
    { ...DEFAULT_SETTINGS, switchDelayMs: 80 },
    { chrome: api, sleep: async (ms) => delays.push(ms), inFlightWindows: new Set() }
  );

  assert.equal(res.ok, true);
  assert.equal(res.method, 'temp-tab');
  assert.deepEqual(delays, [80]);
  assert.deepEqual(calls, [
    ['tabs.query', { windowId: 1 }],
    ['tabs.create', { windowId: 1, active: true, url: 'about:blank', index: 3 }],
    ['tabs.update', 12, { active: true }],
    ['tabs.remove', 9000],
  ]);
});

test('temp-tab omits index when active tab is inside a tab group or pinned', async () => {
  const { api, calls } = createMockChrome({
    tabsByWindow: {
      1: [
        { id: 1, index: 0, active: false, discarded: true, status: 'unloaded', groupId: 42 },
        { id: 2, index: 1, active: true, discarded: false, status: 'complete', groupId: 42, pinned: false },
      ],
    },
  });

  await focusWindowActiveTab(
    1,
    { ...DEFAULT_SETTINGS, strategy: 'temp-tab' },
    { chrome: api, sleep: async () => {}, inFlightWindows: new Set() }
  );

  const createCall = calls.find(([name]) => name === 'tabs.create');
  assert.deepEqual(createCall[1], {
    windowId: 1,
    active: true,
    url: 'about:blank',
  });
});

test('temp-tab is still removed even if switching back to activeTab throws', async () => {
  const { api, calls } = createMockChrome({
    tabsByWindow: {
      1: [
        { id: 1, index: 0, active: false, discarded: true },
        { id: 2, index: 1, active: true, discarded: false, groupId: -1 },
      ],
    },
  });

  api.tabs.update = async () => {
    throw new Error('Tab was closed');
  };

  const res = await focusWindowActiveTab(
    1,
    { ...DEFAULT_SETTINGS, strategy: 'temp-tab' },
    { chrome: api, sleep: async () => {}, inFlightWindows: new Set() }
  );

  assert.equal(res.ok, true);
  assert.ok(calls.some(([name, id]) => name === 'tabs.remove' && id === 9000));
});

test('skips single-tab windows', async () => {
  const { api, calls } = createMockChrome({
    tabsByWindow: {
      1: [{ id: 1, index: 0, active: true }],
    },
  });

  const res = await focusWindowActiveTab(
    1,
    DEFAULT_SETTINGS,
    { chrome: api, sleep: async () => {}, inFlightWindows: new Set() }
  );

  assert.deepEqual(res, { ok: true, skipped: 'single-tab', windowId: 1 });
  assert.equal(calls.length, 1);
});

test('concurrency guard ignores overlapping focus calls for the same window', async () => {
  let releaseSleep;
  const sleepPromise = new Promise((resolve) => {
    releaseSleep = resolve;
  });

  const { api } = createMockChrome({
    tabsByWindow: {
      1: [
        { id: 1, index: 0, active: false, discarded: false, status: 'complete', groupId: -1 },
        { id: 2, index: 1, active: true, discarded: false, status: 'complete', groupId: -1 },
      ],
    },
  });

  const lockSet = new Set();
  const first = focusWindowActiveTab(
    1,
    DEFAULT_SETTINGS,
    { chrome: api, sleep: () => sleepPromise, inFlightWindows: lockSet }
  );
  const second = await focusWindowActiveTab(
    1,
    DEFAULT_SETTINGS,
    { chrome: api, sleep: async () => {}, inFlightWindows: lockSet }
  );

  assert.deepEqual(second, { ok: true, skipped: 'in-flight', windowId: 1 });

  releaseSleep();
  const firstRes = await first;
  assert.equal(firstRes.ok, true);
  assert.equal(lockSet.size, 0);
});

test('focusStartupWindows respects startupDelayMs and focuses all normal windows', async () => {
  const { api } = createMockChrome({
    windows: [{ id: 1 }, { id: 2 }],
    tabsByWindow: {
      1: [
        { id: 10, index: 0, active: false, discarded: true },
        { id: 11, index: 1, active: true, discarded: false, groupId: -1 },
      ],
      2: [
        { id: 20, index: 0, active: false, discarded: false, status: 'complete', groupId: -1 },
        { id: 21, index: 1, active: true, discarded: false, status: 'complete', groupId: -1 },
      ],
    },
  });

  const delays = [];
  const res = await focusStartupWindows(
    { ...DEFAULT_SETTINGS, startupDelayMs: 1200, switchDelayMs: 50 },
    { chrome: api, sleep: async (ms) => delays.push(ms), inFlightWindows: new Set() }
  );

  assert.equal(res.ok, true);
  assert.equal(res.results.length, 2);
  assert.equal(res.results[0].method, 'temp-tab');
  assert.equal(res.results[1].method, 'switch-tab');
  assert.deepEqual(delays, [1200, 50, 50]);
});

test('focusStartupWindows skips immediately when autoFocusOnStartup is false', async () => {
  const { api, calls } = createMockChrome({ windows: [{ id: 1 }] });
  const res = await focusStartupWindows(
    { ...DEFAULT_SETTINGS, autoFocusOnStartup: false },
    { chrome: api, sleep: async () => {}, inFlightWindows: new Set() }
  );

  assert.equal(res.skipped, 'disabled');
  assert.equal(calls.length, 0);
});
