import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings.js';

const elements = {
  autoFocusOnStartup: document.getElementById('autoFocusOnStartup'),
  focusAllWindowsOnStartup: document.getElementById('focusAllWindowsOnStartup'),
  startupDelayMs: document.getElementById('startupDelayMs'),
  switchDelayMs: document.getElementById('switchDelayMs'),
  strategy: document.getElementById('strategy'),
  testBtn: document.getElementById('test-btn'),
  resetBtn: document.getElementById('reset-btn'),
  status: document.getElementById('status'),
};

let statusTimer = null;

function setStatus(text) {
  elements.status.textContent = text;
  if (statusTimer) clearTimeout(statusTimer);
  if (text) {
    statusTimer = setTimeout(() => {
      elements.status.textContent = '';
    }, 2500);
  }
}

function render(settings) {
  elements.autoFocusOnStartup.checked = settings.autoFocusOnStartup;
  elements.focusAllWindowsOnStartup.checked = settings.focusAllWindowsOnStartup;
  elements.focusAllWindowsOnStartup.disabled = !settings.autoFocusOnStartup;
  elements.startupDelayMs.value = String(settings.startupDelayMs);
  elements.startupDelayMs.disabled = !settings.autoFocusOnStartup;
  elements.switchDelayMs.value = String(settings.switchDelayMs);
  elements.strategy.value = settings.strategy;
}

function readForm() {
  return {
    autoFocusOnStartup: elements.autoFocusOnStartup.checked,
    focusAllWindowsOnStartup: elements.focusAllWindowsOnStartup.checked,
    startupDelayMs: Number(elements.startupDelayMs.value),
    switchDelayMs: Number(elements.switchDelayMs.value),
    strategy: elements.strategy.value,
  };
}

async function persistForm() {
  const saved = await saveSettings(readForm());
  render(saved);
  setStatus('Saved');
}

async function init() {
  const settings = await loadSettings();
  render(settings);

  for (const el of [
    elements.autoFocusOnStartup,
    elements.focusAllWindowsOnStartup,
    elements.startupDelayMs,
    elements.switchDelayMs,
    elements.strategy,
  ]) {
    el.addEventListener('change', persistForm);
  }

  elements.resetBtn.addEventListener('click', async () => {
    const saved = await saveSettings(DEFAULT_SETTINGS);
    render(saved);
    setStatus('Defaults restored');
  });

  elements.testBtn.addEventListener('click', async () => {
    setStatus('Focusing...');
    const response = await chrome.runtime.sendMessage({
      type: 'FOCUS_ACTIVE_TAB',
    });
    if (response?.ok) {
      if (response.skipped === 'single-tab') {
        setStatus('Only 1 tab open');
      } else {
        setStatus(`Focused (${response.method})`);
      }
    } else {
      setStatus(response?.error ?? 'Could not focus tab');
    }
  });
}

init();
