# Focus Tab

A lightweight Manifest V3 extension for **Brave** (and other Chromium browsers with vertical tabs) that scrolls the vertical tab strip to your currently active tab—both **automatically on browser startup** (after session restore) and **on demand** via toolbar click or keyboard shortcut.

## Why & How It Works

When Brave restores a previous session with many vertical tabs, the vertical tab strip starts scrolled at the top even if your active tab is much further down.

Chromium/Brave extensions do not have direct access to the native C++ vertical tab strip scroll position (`VerticalTabStripRegionView`), and calling `chrome.tabs.update(activeTab.id, { active: true })` on an already-active tab is a no-op. However, Brave's vertical tab strip automatically scrolls to a tab whenever the active tab selection **changes**.

**Focus Tab** triggers a clean, minimal selection change using a smart default (`auto`) strategy:

1. If another **already-loaded** tab (`!discarded && status === "complete"`) exists in the same window (and outside other tab groups, so collapsed groups aren't expanded), it briefly activates that tab and switches right back to your active tab.
2. Otherwise (the typical case right after session restore, when other tabs are sleeping/unloaded), it briefly opens a temporary `about:blank` tab, switches right back to your active tab, and immediately closes the temporary tab—so **no sleeping tabs are woken up** and browsing history / Recently Closed Tabs stay clean.

## Privacy & Permissions

Focus Tab only requests the `"storage"` permission (to save your options). It does **not** request `"tabs"` or host permissions and never reads your URLs, page titles, or browsing content.

## Install in Brave (Unpacked)

1. Open `brave://extensions` in Brave.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this repository folder (`focus-tab`).
4. *(Optional)* Pin **Focus Tab** to the toolbar for one-click access.

## Usage

- **Automatic on startup:** Enabled by default. Waits `1500 ms` (configurable) after Brave starts so session restore finishes laying out the vertical tab strip, then scrolls to the active tab.
- **Toolbar button:** Click the **Focus Tab** icon anytime to jump the vertical tab strip back to your current tab.
- **Keyboard shortcut:** Press `Alt+Shift+F` (customizable at `brave://extensions/shortcuts`).
- **Options:** Right-click the extension icon -> **Options** to adjust startup delay, switch settle delay, or focus strategy.

## Running Tests

```bash
npm test
```
