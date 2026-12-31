/**
 * StyleSnap — Side Panel UI Controller (Manifest V3)
 * Zero external dependencies, CSP-compliant, safe DOM construction only.
 */

(() => {
  'use strict';

  const STORAGE_KEY_PINS = 'stylesnap_pins_v1';
  const hasChromeTabs =
    typeof chrome !== 'undefined' &&
    Boolean(chrome.tabs) &&
    typeof chrome.tabs.query === 'function';
  const hasChromeScripting =
    typeof chrome !== 'undefined' &&
    Boolean(chrome.scripting) &&
    typeof chrome.scripting.executeScript === 'function';
  const hasChromeStorage =
    typeof chrome !== 'undefined' &&
    Boolean(chrome.storage) &&
    Boolean(chrome.storage.local);
  const hasChromeRuntime =
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime) &&
    Boolean(chrome.runtime.onMessage);
  const hasChromeWindows =
    typeof chrome !== 'undefined' &&
    Boolean(chrome.windows) &&
    Boolean(chrome.windows.onFocusChanged);

  // Application State
  const state = {
    activeTabId: null,
    activeTabUrl: '',
    activeTabName: 'theme',
    colorFormat: 'hex',
    pickModeActive: false,
    themeData: null,
    inspectData: null,
    codeMode: 'css',
    svgs: [],
    svgBlobUrls: [],
    pins: [],
    toastTimer: null,
  };

  // DOM References
  const dom = {
    domainPill: document.getElementById('domain-pill'),
    btnScanTheme: document.getElementById('btn-scan-theme'),
    btnEmptyScan: document.getElementById('btn-empty-scan'),
    btnPickElement: document.getElementById('btn-pick-element'),
    btnEmptyPick: document.getElementById('btn-empty-pick'),
    btnRepick: document.getElementById('btn-repick'),
    pickLabel: document.getElementById('pick-label'),
    tabButtons: Array.from(document.querySelectorAll('.tab-btn')),
    tabPanels: {
      theme: document.getElementById('panel-theme'),
      inspect: document.getElementById('panel-inspect'),
      assets: document.getElementById('panel-assets'),
    },
    assetsCountPill: document.getElementById('assets-count-pill'),
    restrictedBanner: document.getElementById('restricted-banner'),
    bannerTitle: document.getElementById('banner-title'),
    bannerMessage: document.getElementById('banner-message'),

    // Theme tab
    formatButtons: Array.from(document.querySelectorAll('[data-format]')),
    btnExportCss: document.getElementById('btn-export-css'),
    btnExportTw: document.getElementById('btn-export-tw'),
    themeEmpty: document.getElementById('theme-empty'),
    themeResults: document.getElementById('theme-results'),
    themeMetaSummary: document.getElementById('theme-meta-summary'),
    surfaceCount: document.getElementById('surface-count'),
    surfaceGrid: document.getElementById('surface-grid'),
    accentCount: document.getElementById('accent-count'),
    accentGrid: document.getElementById('accent-grid'),
    typographyList: document.getElementById('typography-list'),

    // Inspect tab
    inspectEmpty: document.getElementById('inspect-empty'),
    inspectResults: document.getElementById('inspect-results'),
    inspectSelector: document.getElementById('inspect-selector'),
    inspectDimensions: document.getElementById('inspect-dimensions'),
    breadcrumbBar: document.getElementById('breadcrumb-bar'),
    codeModeButtons: Array.from(document.querySelectorAll('[data-code-mode]')),
    btnCopyCode: document.getElementById('btn-copy-code'),
    btnPinCode: document.getElementById('btn-pin-code'),
    codeOutput: document.getElementById('code-output'),
    contrastTypeBadge: document.getElementById('contrast-type-badge'),
    contrastPreview: document.getElementById('contrast-preview'),
    contrastRatio: document.getElementById('contrast-ratio'),
    badgeAa: document.getElementById('badge-aa'),
    badgeAaa: document.getElementById('badge-aaa'),
    contrastFgDot: document.getElementById('contrast-fg-dot'),
    contrastBgDot: document.getElementById('contrast-bg-dot'),
    contrastFgHex: document.getElementById('contrast-fg-hex'),
    contrastBgHex: document.getElementById('contrast-bg-hex'),
    bm: {
      mt: document.getElementById('bm-mt'),
      mr: document.getElementById('bm-mr'),
      mb: document.getElementById('bm-mb'),
      ml: document.getElementById('bm-ml'),
      bt: document.getElementById('bm-bt'),
      br: document.getElementById('bm-br'),
      bb: document.getElementById('bm-bb'),
      bl: document.getElementById('bm-bl'),
      pt: document.getElementById('bm-pt'),
      pr: document.getElementById('bm-pr'),
      pb: document.getElementById('bm-pb'),
      pl: document.getElementById('bm-pl'),
      content: document.getElementById('bm-content'),
    },

    // Assets tab
    btnScanSvgs: document.getElementById('btn-scan-svgs'),
    svgCount: document.getElementById('svg-count'),
    svgEmpty: document.getElementById('svg-empty'),
    svgGrid: document.getElementById('svg-grid'),
    pinsCount: document.getElementById('pins-count'),
    btnClearPins: document.getElementById('btn-clear-pins'),
    pinsEmpty: document.getElementById('pins-empty'),
    pinsList: document.getElementById('pins-list'),

    toast: document.getElementById('toast'),
  };

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------

  function showToast(message, durationMs) {
    if (!dom.toast) return;
    dom.toast.textContent = message;
    dom.toast.classList.add('is-visible');
    if (state.toastTimer) clearTimeout(state.toastTimer);
    const delay = typeof durationMs === 'number' && durationMs > 0 ? durationMs : 2000;
    state.toastTimer = setTimeout(() => {
      dom.toast.classList.remove('is-visible');
    }, delay);
  }

  async function copyToClipboard(text, toastLabel) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      showToast(toastLabel || 'Copied');
      return true;
    } catch (_err) {
      // Safe fallback for restricted focus contexts
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(toastLabel || 'Copied');
        return true;
      } catch (_fallbackErr) {
        showToast('Copy failed');
        return false;
      }
    }
  }

  function isRestrictedUrl(url) {
    if (typeof url !== 'string' || !url.trim()) return false;
    const trimmed = url.trim();
    const lower = trimmed.toLowerCase();
    const restrictedPrefixes = [
      'chrome://',
      'edge://',
      'brave://',
      'about:',
      'chrome-extension://',
      'extension://',
      'devtools://',
      'view-source:',
      'file://',
      'opera://',
      'vivaldi://',
    ];
    if (restrictedPrefixes.some((prefix) => lower.startsWith(prefix))) {
      return true;
    }

    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch (_err) {
      return true;
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return true;
    }

    const hostname = parsed.hostname.toLowerCase();
    const hostAndPath = `${hostname}${parsed.pathname.toLowerCase()}`;
    if (
      hostname === 'chromewebstore.google.com' ||
      hostAndPath.startsWith('chrome.google.com/webstore') ||
      hostAndPath.startsWith('microsoftedge.microsoft.com/addons')
    ) {
      return true;
    }

    return false;
  }

  function extractDomainLabel(url) {
    if (!url || typeof url !== 'string' || !url.trim()) return 'Active tab';
    const trimmed = url.trim();
    const lower = trimmed.toLowerCase();
    if (isRestrictedUrl(trimmed)) {
      if (lower.startsWith('chrome://')) return 'chrome://';
      if (lower.startsWith('edge://')) return 'edge://';
      if (lower.startsWith('brave://')) return 'brave://';
      if (lower.startsWith('about:')) return 'about:';
      if (lower.startsWith('file://')) return 'Local file';
      if (lower.startsWith('chrome-extension://') || lower.startsWith('extension://')) {
        return 'Extension page';
      }
      if (lower.startsWith('devtools://')) return 'devtools://';
      if (lower.startsWith('view-source:')) return 'view-source:';
      return 'Restricted page';
    }
    try {
      const parsed = new URL(trimmed);
      return parsed.hostname || parsed.protocol;
    } catch (_err) {
      return 'Active tab';
    }
  }

  function showBanner(title, message) {
    dom.bannerTitle.textContent = title;
    dom.bannerMessage.textContent = message;
    dom.restrictedBanner.hidden = false;
  }

  function hideBanner() {
    dom.restrictedBanner.hidden = true;
  }

  function switchTab(tabName) {
    if (!dom.tabPanels[tabName]) return;
    state.activeTabName = tabName;
    for (const btn of dom.tabButtons) {
      const active = btn.dataset.tab === tabName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    for (const [name, panel] of Object.entries(dom.tabPanels)) {
      panel.hidden = name !== tabName;
    }
  }

  function setPickButtonState(active) {
    state.pickModeActive = Boolean(active);
    dom.btnPickElement.classList.toggle('is-picking', state.pickModeActive);
    dom.btnPickElement.setAttribute('aria-pressed', String(state.pickModeActive));
    dom.pickLabel.textContent = state.pickModeActive ? 'Picking… (Esc)' : 'Pick Element';
  }

  function updateAssetsBadge() {
    const total = state.pins.length + state.svgs.length;
    if (total > 0) {
      dom.assetsCountPill.textContent = String(total);
      dom.assetsCountPill.hidden = false;
    } else {
      dom.assetsCountPill.hidden = true;
    }
  }

  function createSvgIcon(paths, strokeWidth) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of paths) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', String(strokeWidth || 2));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.appendChild(path);
    }
    return svg;
  }

  // ---------------------------------------------------------------------------
  // Active Tab & Content Script Injection
  // ---------------------------------------------------------------------------

  const RESTRICTED_BANNER_MESSAGE =
    'Browser-internal pages, local files, and extension stores restrict scripts. Switch to a regular http:// or https:// website to use StyleSnap.';

  function getTabUrl(tab) {
    if (!tab || typeof tab !== 'object') return '';
    if (typeof tab.url === 'string' && tab.url.trim()) return tab.url.trim();
    if (typeof tab.pendingUrl === 'string' && tab.pendingUrl.trim()) return tab.pendingUrl.trim();
    return '';
  }

  async function getActiveTab() {
    if (!hasChromeTabs) return null;
    try {
      let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      let tab = Array.isArray(tabs)
        ? tabs.find((t) => t && typeof t.id === 'number')
        : null;
      if (!tab) {
        tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        tab = Array.isArray(tabs)
          ? tabs.find((t) => t && typeof t.id === 'number')
          : null;
      }
      return tab || null;
    } catch (err) {
      console.error('[StyleSnap] Failed to query active tab:', err);
      return null;
    }
  }

  async function refreshActiveTabState() {
    const tab = await getActiveTab();
    const tabUrl = getTabUrl(tab);
    state.activeTabId = tab && typeof tab.id === 'number' ? tab.id : null;
    state.activeTabUrl = tabUrl;

    if (!tab) {
      dom.domainPill.textContent = 'No active tab';
      dom.domainPill.title = 'No active tab';
      hideBanner();
      return null;
    }

    if (!tabUrl) {
      dom.domainPill.textContent = tab.status === 'loading' ? 'Loading…' : 'Active tab';
      dom.domainPill.title = tab.title || 'Active tab';
      hideBanner();
      return tab;
    }

    dom.domainPill.textContent = extractDomainLabel(tabUrl);
    dom.domainPill.title = tabUrl;

    if (isRestrictedUrl(tabUrl)) {
      showBanner('Restricted Page', RESTRICTED_BANNER_MESSAGE);
    } else {
      hideBanner();
    }

    return tab;
  }

  async function pingContentScript(tabId) {
    try {
      const res = await chrome.tabs.sendMessage(tabId, { type: 'STYLESNAP_PING' });
      return Boolean(res && res.ok);
    } catch (_err) {
      return false;
    }
  }

  async function ensureContentScript(tabId) {
    if (typeof tabId !== 'number') {
      throw new Error('Invalid active tab ID.');
    }
    if (!hasChromeScripting) {
      throw new Error('Scripting API is unavailable in this context.');
    }

    const alive = await pingContentScript(tabId);
    if (alive) {
      return true;
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });

    const ready = await pingContentScript(tabId);
    if (!ready) {
      throw new Error('Content script did not respond after injection.');
    }

    return true;
  }

  async function sendToActiveTab(message, silent) {
    if (!hasChromeTabs || !hasChromeScripting) {
      hideBanner();
      if (!silent) {
        showToast('Extension context required to inspect tabs', 3800);
      }
      return null;
    }

    const tab = await refreshActiveTabState();
    if (!tab || typeof tab.id !== 'number') {
      hideBanner();
      console.warn('[StyleSnap] No active tab found for command:', message && message.type);
      if (!silent) {
        showToast('No active tab found', 3000);
      }
      return null;
    }

    const tabUrl = getTabUrl(tab);
    if (tabUrl && isRestrictedUrl(tabUrl)) {
      showBanner('Restricted Page', RESTRICTED_BANNER_MESSAGE);
      return null;
    }

    hideBanner();

    try {
      await ensureContentScript(tab.id);
      return await chrome.tabs.sendMessage(tab.id, message);
    } catch (err) {
      hideBanner();
      console.error(
        '[StyleSnap] Command failed:',
        message && message.type,
        { tabId: tab.id, url: tabUrl },
        err
      );
      if (!silent) {
        const detail = err && err.message ? err.message : 'Unable to reach active tab';
        showToast(`Error: ${detail}`, 3800);
      }
      return null;
    }
  }

  // ---------------------------------------------------------------------------
  // Saved Pins (chrome.storage.local)
  // ---------------------------------------------------------------------------

  async function loadPins() {
    if (!hasChromeStorage) {
      renderPins();
      return;
    }
    try {
      const result = await chrome.storage.local.get(STORAGE_KEY_PINS);
      state.pins = Array.isArray(result[STORAGE_KEY_PINS]) ? result[STORAGE_KEY_PINS] : [];
    } catch (_err) {
      state.pins = [];
    }
    renderPins();
  }

  async function savePins() {
    updateAssetsBadge();
    if (!hasChromeStorage) return;
    try {
      await chrome.storage.local.set({ [STORAGE_KEY_PINS]: state.pins });
    } catch (_err) {
      // Ignore storage quota errors cleanly
    }
  }

  async function addPin(pin) {
    const duplicate = state.pins.some((p) => p.kind === pin.kind && p.value === pin.value);
    if (duplicate) {
      showToast('Already pinned');
      return;
    }
    state.pins.unshift({
      id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      ...pin,
    });
    if (state.pins.length > 60) {
      state.pins.length = 60;
    }
    await savePins();
    renderPins();
    showToast(`Pinned ${pin.label}`);
  }

  async function deletePin(id) {
    state.pins = state.pins.filter((p) => p.id !== id);
    await savePins();
    renderPins();
    showToast('Pin removed');
  }

  async function clearAllPins() {
    state.pins = [];
    await savePins();
    renderPins();
    showToast('Cleared all pins');
  }

  function renderPins() {
    dom.pinsCount.textContent = String(state.pins.length);
    dom.btnClearPins.hidden = state.pins.length === 0;
    dom.pinsList.textContent = '';

    if (state.pins.length === 0) {
      dom.pinsEmpty.hidden = false;
      dom.pinsList.hidden = true;
      updateAssetsBadge();
      return;
    }

    dom.pinsEmpty.hidden = true;
    dom.pinsList.hidden = false;

    for (const pin of state.pins) {
      const item = document.createElement('div');
      item.className = 'pin-item';

      const row = document.createElement('div');
      row.className = 'pin-row';

      const labelGroup = document.createElement('div');
      labelGroup.className = 'pin-label-group';

      if (pin.kind === 'color') {
        const chip = document.createElement('span');
        chip.className = 'pin-color-chip';
        chip.style.backgroundColor = pin.hex || pin.value;
        labelGroup.appendChild(chip);
      }

      const title = document.createElement('span');
      title.className = 'pin-title';
      title.textContent = pin.label;
      labelGroup.appendChild(title);

      const kind = document.createElement('span');
      kind.className = 'pin-kind';
      kind.textContent = pin.kind;
      labelGroup.appendChild(kind);

      const actions = document.createElement('div');
      actions.className = 'pin-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-chip';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => {
        copyToClipboard(pin.value, `Copied ${pin.label}`);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'pin-icon-btn';
      delBtn.title = 'Delete pin';
      delBtn.setAttribute('aria-label', `Delete pin ${pin.label}`);
      delBtn.appendChild(createSvgIcon(['M18 6L6 18', 'M6 6l12 12'], 2));
      delBtn.addEventListener('click', () => {
        deletePin(pin.id);
      });

      actions.appendChild(copyBtn);
      actions.appendChild(delBtn);

      row.appendChild(labelGroup);
      row.appendChild(actions);
      item.appendChild(row);

      if (pin.kind !== 'color') {
        const pre = document.createElement('pre');
        pre.className = 'pin-snippet-preview';
        pre.textContent = pin.value;
        item.appendChild(pre);
      }

      dom.pinsList.appendChild(item);
    }

    updateAssetsBadge();
  }

  // ---------------------------------------------------------------------------
  // Feature A: Theme & Typography Rendering
  // ---------------------------------------------------------------------------

  function getSwatchValue(swatch) {
    if (state.colorFormat === 'rgb') return swatch.rgb;
    if (state.colorFormat === 'hsl') return swatch.hsl;
    return swatch.hex;
  }

  function renderSwatchGrid(container, countEl, swatches) {
    container.textContent = '';
    countEl.textContent = String(swatches.length);

    if (swatches.length === 0) {
      const note = document.createElement('p');
      note.className = 'meta-text';
      note.textContent = 'None detected';
      container.appendChild(note);
      return;
    }

    for (const swatch of swatches) {
      const displayVal = getSwatchValue(swatch);

      const card = document.createElement('div');
      card.className = 'swatch-card';

      const copyArea = document.createElement('button');
      copyArea.type = 'button';
      copyArea.className = 'swatch-copy-area';
      copyArea.title = `Copy ${displayVal}`;
      copyArea.addEventListener('click', () => {
        copyToClipboard(displayVal, `Copied ${displayVal}`);
      });

      const bar = document.createElement('div');
      bar.className = 'swatch-color-bar';
      const fill = document.createElement('div');
      fill.className = 'swatch-fill';
      fill.style.backgroundColor = swatch.hex;
      bar.appendChild(fill);
      copyArea.appendChild(bar);

      const meta = document.createElement('div');
      meta.className = 'swatch-meta';

      const valueSpan = document.createElement('span');
      valueSpan.className = 'swatch-value';
      valueSpan.textContent = displayVal;
      valueSpan.title = displayVal;

      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'pin-icon-btn';
      pinBtn.title = `Pin ${swatch.hex}`;
      pinBtn.setAttribute('aria-label', `Pin color ${swatch.hex}`);
      pinBtn.appendChild(
        createSvgIcon(['M12 17v5', 'M9 3h6l-1 6 3 3H7l3-3-1-6z'], 1.9)
      );
      pinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        addPin({
          kind: 'color',
          label: displayVal,
          value: displayVal,
          hex: swatch.hex,
        });
      });

      meta.appendChild(valueSpan);
      meta.appendChild(pinBtn);

      card.appendChild(copyArea);
      card.appendChild(meta);
      container.appendChild(card);
    }
  }

  function renderTypography(typography) {
    dom.typographyList.textContent = '';
    const entries = [
      { role: 'Heading', profile: typography && typography.heading },
      { role: 'Body', profile: typography && typography.body },
      { role: 'Monospace', profile: typography && typography.mono },
    ].filter((e) => Boolean(e.profile));

    if (entries.length === 0) {
      const p = document.createElement('p');
      p.className = 'meta-text';
      p.textContent = 'No visible text typography detected.';
      dom.typographyList.appendChild(p);
      return;
    }

    for (const entry of entries) {
      const item = document.createElement('div');
      item.className = 'type-item';

      const top = document.createElement('div');
      top.className = 'type-top';

      const role = document.createElement('span');
      role.className = 'type-role';
      role.textContent = entry.role;

      const spec = document.createElement('span');
      spec.className = 'type-spec';
      spec.textContent = `${entry.profile.weight} · ${entry.profile.size}`;

      top.appendChild(role);
      top.appendChild(spec);

      const family = document.createElement('div');
      family.className = 'type-family';
      family.textContent = entry.profile.family;

      const sample = document.createElement('div');
      sample.className = 'type-sample';
      sample.textContent = entry.profile.sample || 'The quick brown fox jumps over the lazy dog.';
      if (entry.profile.stack) {
        sample.style.fontFamily = entry.profile.stack;
      }

      item.appendChild(top);
      item.appendChild(family);
      item.appendChild(sample);
      dom.typographyList.appendChild(item);
    }
  }

  function renderTheme(data) {
    state.themeData = data;
    const surfaces = Array.isArray(data.surfaces) ? data.surfaces : [];
    const accents = Array.isArray(data.accents) ? data.accents : [];
    const totalColors = surfaces.length + accents.length;

    dom.themeEmpty.hidden = true;
    dom.themeResults.hidden = false;
    dom.btnExportCss.disabled = totalColors === 0;
    dom.btnExportTw.disabled = totalColors === 0;
    dom.themeMetaSummary.textContent = `${totalColors} swatches · ${data.scannedNodes} nodes · ${data.durationMs}ms`;

    renderSwatchGrid(dom.surfaceGrid, dom.surfaceCount, surfaces);
    renderSwatchGrid(dom.accentGrid, dom.accentCount, accents);
    renderTypography(data.typography);
  }

  function getAllThemeColors() {
    if (!state.themeData) return [];
    return [...(state.themeData.surfaces || []), ...(state.themeData.accents || [])];
  }

  function exportCssVariables() {
    const colors = getAllThemeColors();
    if (colors.length === 0) return;
    const lines = colors.map((c, idx) => `  --theme-color-${idx + 1}: ${c.hex};`);
    const output = `:root {\n${lines.join('\n')}\n}`;
    copyToClipboard(output, 'Copied CSS Vars');
  }

  function exportTailwindJson() {
    const colors = getAllThemeColors();
    if (colors.length === 0) return;
    const lines = colors.map((c, idx) => `  "brand-${idx + 1}": "${c.hex}"`);
    const output = `colors: {\n${lines.join(',\n')}\n}`;
    copyToClipboard(output, 'Copied Tailwind JSON');
  }

  async function handleScanTheme(silent) {
    const res = await sendToActiveTab({ type: 'STYLESNAP_SCAN_THEME' }, silent);
    if (res && res.ok && res.data) {
      renderTheme(res.data);
      if (!silent) {
        const total = (res.data.surfaces || []).length + (res.data.accents || []).length;
        showToast(`Scanned ${total} colors`);
      }
    } else if (res && res.ok === false && res.error) {
      console.error('[StyleSnap] Theme scan failed:', res.error);
      if (!silent) {
        showToast(`Scan failed: ${res.error}`, 3800);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Feature B: Element Inspection Rendering
  // ---------------------------------------------------------------------------

  function renderCodeBox(data) {
    dom.codeOutput.textContent = '';

    if (state.codeMode === 'tailwind') {
      const tw = data.tailwind || '';
      if (!tw) {
        const muted = document.createElement('span');
        muted.className = 'tok-punc';
        muted.textContent = 'No non-default Tailwind utilities mapped.';
        dom.codeOutput.appendChild(muted);
        return;
      }
      const tokens = tw.split(/\s+/);
      tokens.forEach((tok, idx) => {
        const hexMatch = tok.match(/\[(#[0-9A-Fa-f]{6})\]/);
        if (hexMatch) {
          const dot = document.createElement('span');
          dot.className = 'tok-swatch-dot';
          dot.style.backgroundColor = hexMatch[1];
          dom.codeOutput.appendChild(dot);
        }
        const span = document.createElement('span');
        span.className = 'tok-tw';
        span.textContent = tok;
        dom.codeOutput.appendChild(span);
        if (idx < tokens.length - 1) {
          dom.codeOutput.appendChild(document.createTextNode(' '));
        }
      });
      return;
    }

    // Syntax-colored Clean CSS
    const sel = document.createElement('span');
    sel.className = 'tok-sel';
    sel.textContent = data.selector;
    dom.codeOutput.appendChild(sel);

    const open = document.createElement('span');
    open.className = 'tok-punc';
    open.textContent = ' {\n';
    dom.codeOutput.appendChild(open);

    for (const item of data.cssProperties || []) {
      dom.codeOutput.appendChild(document.createTextNode('  '));

      const prop = document.createElement('span');
      prop.className = 'tok-prop';
      prop.textContent = item.prop;
      dom.codeOutput.appendChild(prop);

      const colon = document.createElement('span');
      colon.className = 'tok-punc';
      colon.textContent = ': ';
      dom.codeOutput.appendChild(colon);

      const hexMatch = item.value.match(/#[0-9A-Fa-f]{6}/);
      if (hexMatch) {
        const dot = document.createElement('span');
        dot.className = 'tok-swatch-dot';
        dot.style.backgroundColor = hexMatch[0];
        dom.codeOutput.appendChild(dot);
      }

      const val = document.createElement('span');
      val.className = 'tok-val';
      val.textContent = item.value;
      dom.codeOutput.appendChild(val);

      const semi = document.createElement('span');
      semi.className = 'tok-punc';
      semi.textContent = ';\n';
      dom.codeOutput.appendChild(semi);
    }

    const close = document.createElement('span');
    close.className = 'tok-punc';
    close.textContent = '}';
    dom.codeOutput.appendChild(close);
  }

  function renderContrast(contrast) {
    if (!contrast) return;
    dom.contrastTypeBadge.textContent = contrast.isLargeText ? 'Large Text' : 'Normal Text';
    dom.contrastPreview.style.color = contrast.fgHex;
    dom.contrastPreview.style.backgroundColor = contrast.bgHex;
    dom.contrastRatio.textContent = contrast.ratioFormatted;
    dom.contrastFgDot.style.backgroundColor = contrast.fgHex;
    dom.contrastBgDot.style.backgroundColor = contrast.bgHex;
    dom.contrastFgHex.textContent = contrast.fgHex;
    dom.contrastBgHex.textContent = contrast.bgHex;

    dom.badgeAa.textContent = contrast.aaPass ? 'AA Pass' : 'AA Fail';
    dom.badgeAa.className = `status-badge ${contrast.aaPass ? 'is-pass' : 'is-fail'}`;

    dom.badgeAaa.textContent = contrast.aaaPass ? 'AAA Pass' : 'AAA Fail';
    dom.badgeAaa.className = `status-badge ${contrast.aaaPass ? 'is-pass' : 'is-fail'}`;
  }

  function renderBoxModel(bm) {
    if (!bm) return;
    dom.bm.mt.textContent = String(bm.margin.top);
    dom.bm.mr.textContent = String(bm.margin.right);
    dom.bm.mb.textContent = String(bm.margin.bottom);
    dom.bm.ml.textContent = String(bm.margin.left);
    dom.bm.bt.textContent = String(bm.border.top);
    dom.bm.br.textContent = String(bm.border.right);
    dom.bm.bb.textContent = String(bm.border.bottom);
    dom.bm.bl.textContent = String(bm.border.left);
    dom.bm.pt.textContent = String(bm.padding.top);
    dom.bm.pr.textContent = String(bm.padding.right);
    dom.bm.pb.textContent = String(bm.padding.bottom);
    dom.bm.pl.textContent = String(bm.padding.left);
    dom.bm.content.textContent = `${bm.contentWidth} × ${bm.contentHeight}`;
  }

  function renderBreadcrumbs(breadcrumbs) {
    dom.breadcrumbBar.textContent = '';
    if (!Array.isArray(breadcrumbs) || breadcrumbs.length === 0) return;

    breadcrumbs.forEach((crumb, idx) => {
      if (idx > 0) {
        const sep = document.createElement('span');
        sep.className = 'breadcrumb-sep';
        sep.textContent = '>';
        dom.breadcrumbBar.appendChild(sep);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `breadcrumb-chip${crumb.active ? ' is-active' : ''}`;
      btn.textContent = crumb.label;
      btn.title = `Inspect <${crumb.label}>`;
      btn.addEventListener('click', () => handleInspectAncestor(crumb.index));
      dom.breadcrumbBar.appendChild(btn);
    });
  }

  function renderInspection(data) {
    state.inspectData = data;
    dom.inspectEmpty.hidden = true;
    dom.inspectResults.hidden = false;
    dom.inspectSelector.textContent = `<${data.selector}>`;
    dom.inspectDimensions.textContent = `${data.width} × ${data.height}px`;
    renderBreadcrumbs(data.breadcrumbs);
    renderCodeBox(data);
    renderContrast(data.contrast);
    renderBoxModel(data.boxModel);
  }

  async function handleTogglePickMode() {
    const nextState = !state.pickModeActive;
    const commandType = nextState ? 'STYLESNAP_START_PICKER' : 'STYLESNAP_STOP_PICKER';
    const res = await sendToActiveTab({ type: commandType }, false);
    if (res && res.ok) {
      setPickButtonState(res.active);
      if (res.active) {
        showToast('Hover & click an element (Esc cancels)');
      }
    } else {
      setPickButtonState(false);
      if (res && res.ok === false && res.error) {
        console.error('[StyleSnap] Picker toggle failed:', res.error);
        showToast(`Picker failed: ${res.error}`, 3800);
      }
    }
  }

  async function handleInspectAncestor(index) {
    const res = await sendToActiveTab({ type: 'STYLESNAP_INSPECT_ANCESTOR', index }, false);
    if (res && res.ok && res.data) {
      renderInspection(res.data);
      showToast(`Inspecting <${res.data.selector}>`);
    } else if (res && res.error) {
      showToast(res.error);
    }
  }

  // ---------------------------------------------------------------------------
  // Feature C: Inline SVG Extractor
  // ---------------------------------------------------------------------------

  function revokeSvgBlobUrls() {
    for (const url of state.svgBlobUrls) {
      try {
        URL.revokeObjectURL(url);
      } catch (_err) {
        // Ignore
      }
    }
    state.svgBlobUrls = [];
  }

  function downloadSvg(svgItem) {
    const blob = new Blob([svgItem.markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stylesnap-${svgItem.name}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Downloaded ${svgItem.name}.svg`);
  }

  function renderSvgs(svgs) {
    revokeSvgBlobUrls();
    state.svgs = Array.isArray(svgs) ? svgs : [];
    dom.svgCount.textContent = String(state.svgs.length);
    dom.svgGrid.textContent = '';

    if (state.svgs.length === 0) {
      dom.svgEmpty.hidden = false;
      dom.svgGrid.hidden = true;
      updateAssetsBadge();
      return;
    }

    dom.svgEmpty.hidden = true;
    dom.svgGrid.hidden = false;

    for (const svgItem of state.svgs) {
      const card = document.createElement('div');
      card.className = 'svg-card';

      const preview = document.createElement('div');
      preview.className = 'svg-preview';

      // Replace currentColor for crisp visibility inside dark tile preview only
      const previewMarkup = svgItem.markup.replace(/currentColor/g, '#E4E4E7');
      const blob = new Blob([previewMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      state.svgBlobUrls.push(blobUrl);

      const img = document.createElement('img');
      img.src = blobUrl;
      img.alt = svgItem.name;
      preview.appendChild(img);

      const info = document.createElement('div');
      info.className = 'svg-info';

      const metaLine = document.createElement('div');
      metaLine.className = 'svg-meta-line';

      const name = document.createElement('span');
      name.className = 'svg-name';
      name.textContent = svgItem.name;
      name.title = svgItem.name;

      const size = document.createElement('span');
      size.className = 'svg-size';
      size.textContent = `${svgItem.width}×${svgItem.height}`;

      metaLine.appendChild(name);
      metaLine.appendChild(size);

      const actions = document.createElement('div');
      actions.className = 'svg-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn btn-chip';
      copyBtn.textContent = 'Copy SVG';
      copyBtn.addEventListener('click', () => {
        copyToClipboard(svgItem.markup, `Copied ${svgItem.name}.svg`);
      });

      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.className = 'btn btn-chip btn-chip-accent';
      dlBtn.textContent = 'Download';
      dlBtn.addEventListener('click', () => downloadSvg(svgItem));

      actions.appendChild(copyBtn);
      actions.appendChild(dlBtn);

      info.appendChild(metaLine);
      info.appendChild(actions);

      card.appendChild(preview);
      card.appendChild(info);
      dom.svgGrid.appendChild(card);
    }

    updateAssetsBadge();
  }

  async function handleScanSvgs() {
    const res = await sendToActiveTab({ type: 'STYLESNAP_SCAN_SVGS' }, false);
    if (res && res.ok && res.data) {
      renderSvgs(res.data.svgs);
      showToast(`Found ${res.data.count} SVG${res.data.count === 1 ? '' : 's'}`);
    } else if (res && res.ok === false && res.error) {
      console.error('[StyleSnap] SVG scan failed:', res.error);
      showToast(`SVG scan failed: ${res.error}`, 3800);
    }
  }

  // ---------------------------------------------------------------------------
  // Event Wiring
  // ---------------------------------------------------------------------------

  function bindEvents() {
    // Tabs
    for (const btn of dom.tabButtons) {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    }

    // Header actions
    dom.btnScanTheme.addEventListener('click', () => {
      switchTab('theme');
      handleScanTheme(false);
    });
    dom.btnEmptyScan.addEventListener('click', () => handleScanTheme(false));

    dom.btnPickElement.addEventListener('click', handleTogglePickMode);
    dom.btnEmptyPick.addEventListener('click', () => {
      if (!state.pickModeActive) handleTogglePickMode();
    });
    dom.btnRepick.addEventListener('click', () => {
      if (!state.pickModeActive) handleTogglePickMode();
    });

    // Format switcher
    for (const btn of dom.formatButtons) {
      btn.addEventListener('click', () => {
        state.colorFormat = btn.dataset.format;
        for (const b of dom.formatButtons) {
          b.classList.toggle('is-active', b === btn);
        }
        if (state.themeData) {
          renderTheme(state.themeData);
        }
      });
    }

    // Theme exports
    dom.btnExportCss.addEventListener('click', exportCssVariables);
    dom.btnExportTw.addEventListener('click', exportTailwindJson);

    // Code mode switcher
    for (const btn of dom.codeModeButtons) {
      btn.addEventListener('click', () => {
        state.codeMode = btn.dataset.codeMode;
        for (const b of dom.codeModeButtons) {
          b.classList.toggle('is-active', b === btn);
        }
        if (state.inspectData) {
          renderCodeBox(state.inspectData);
        }
      });
    }

    dom.btnCopyCode.addEventListener('click', () => {
      if (!state.inspectData) return;
      if (state.codeMode === 'tailwind') {
        copyToClipboard(state.inspectData.tailwind || '', 'Copied Tailwind classes');
      } else {
        copyToClipboard(state.inspectData.cssText || '', 'Copied Clean CSS');
      }
    });

    dom.btnPinCode.addEventListener('click', () => {
      if (!state.inspectData) return;
      const isTw = state.codeMode === 'tailwind';
      const value = isTw ? state.inspectData.tailwind : state.inspectData.cssText;
      if (!value) {
        showToast('Nothing to pin');
        return;
      }
      addPin({
        kind: isTw ? 'tailwind' : 'css',
        label: `<${state.inspectData.selector}>`,
        value,
      });
    });

    // Assets tab
    dom.btnScanSvgs.addEventListener('click', handleScanSvgs);
    dom.btnClearPins.addEventListener('click', clearAllPins);

    // Runtime messages from content.js
    if (hasChromeRuntime) {
      chrome.runtime.onMessage.addListener((msg) => {
        if (!msg || typeof msg.type !== 'string') return;
        if (msg.type === 'STYLESNAP_ELEMENT_PICKED' && msg.data) {
          setPickButtonState(false);
          switchTab('inspect');
          renderInspection(msg.data);
          showToast(`Inspected <${msg.data.selector}>`);
        } else if (msg.type === 'STYLESNAP_PICK_MODE_CHANGED') {
          setPickButtonState(Boolean(msg.active));
          if (!msg.active && msg.reason === 'escape') {
            showToast('Pick mode cancelled');
          }
        }
      });
    }

    // Track active tab and window focus changes cleanly
    if (hasChromeTabs && chrome.tabs.onActivated) {
      chrome.tabs.onActivated.addListener(() => {
        setPickButtonState(false);
        refreshActiveTabState();
      });
    }

    if (hasChromeTabs && chrome.tabs.onUpdated) {
      chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
        const isCurrentActive = tabId === state.activeTabId || Boolean(tab && tab.active);
        if (!isCurrentActive) return;
        if (changeInfo.status === 'loading' || changeInfo.url) {
          setPickButtonState(false);
        }
        if (changeInfo.url || changeInfo.status === 'complete') {
          refreshActiveTabState();
        }
      });
    }

    if (hasChromeWindows) {
      chrome.windows.onFocusChanged.addListener((windowId) => {
        if (windowId === chrome.windows.WINDOW_ID_NONE) return;
        setPickButtonState(false);
        refreshActiveTabState();
      });
    }

    window.addEventListener('beforeunload', revokeSvgBlobUrls);
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------

  async function init() {
    bindEvents();
    await loadPins();
    const tab = await refreshActiveTabState();
    const tabUrl = getTabUrl(tab);
    if (tab && typeof tab.id === 'number' && tabUrl && !isRestrictedUrl(tabUrl)) {
      await handleScanTheme(true);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      init();
    });
  } else {
    init();
  }
})();
