/**
 * StyleSnap — Content Script Inspection Engine (Manifest V3)
 * Idempotent, Shadow-DOM-isolated DOM theme scanner, interactive element picker,
 * clean CSS / Tailwind generator, box model inspector, WCAG 2.1 contrast checker,
 * and inline SVG extractor.
 */

if (!window.__STYLESNAP_INITIALIZED__) {
  window.__STYLESNAP_INITIALIZED__ = true;

  (() => {
    const OVERLAY_HOST_ID = '__stylesnap-overlay-host__';
    const MAX_SCAN_NODES = 1500;
    const MAX_SWATCHES_PER_BUCKET = 8;
    const MAX_TOTAL_SWATCHES = 16;
    const MAX_SVGS = 30;
    const MAX_ANCESTORS = 5;

    const SKIP_TAGS = new Set([
      'SCRIPT', 'STYLE', 'NOSCRIPT', 'META', 'LINK', 'HEAD', 'TITLE', 'TEMPLATE',
      'BR', 'WBR', 'OPTION', 'OPTGROUP', 'PARAM', 'SOURCE', 'TRACK',
      'SVG', 'PATH', 'G', 'DEFS', 'CLIPPATH', 'MASK', 'PATTERN', 'SYMBOL', 'USE',
      'CIRCLE', 'RECT', 'LINE', 'POLYGON', 'POLYLINE', 'ELLIPSE',
      'LINEARGRADIENT', 'RADIALGRADIENT', 'STOP', 'FILTER', 'FEGAUSSIANBLUR', 'TEXT', 'TSPAN',
    ]);

    const DEFAULT_BLOCK_TAGS = new Set([
      'DIV', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'NAV', 'ASIDE',
      'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'FORM',
      'FIELDSET', 'FIGURE', 'FIGCAPTION', 'BLOCKQUOTE', 'PRE', 'ADDRESS', 'HR',
    ]);

    let pickModeActive = false;
    let overlayHost = null;
    let overlayShadow = null;
    let highlightEl = null;
    let paddingEl = null;
    let tooltipEl = null;
    let rafId = null;
    let pendingPoint = null;
    let lastHoveredEl = null;
    let currentChain = [];
    let flashTimer = null;
    let canvasCtx = null;

    // -------------------------------------------------------------------------
    // Color Utilities
    // -------------------------------------------------------------------------

    function clamp(n, min, max) {
      return Math.min(max, Math.max(min, n));
    }

    function getCanvasContext() {
      if (canvasCtx) return canvasCtx;
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      canvasCtx = canvas.getContext('2d', { willReadFrequently: true });
      return canvasCtx;
    }

    function parseCssColor(raw) {
      if (!raw || typeof raw !== 'string') return null;
      const str = raw.trim().toLowerCase();
      if (!str || str === 'transparent' || str === 'inherit' || str === 'initial' || str === 'unset') {
        return null;
      }

      // Standard rgb(...) / rgba(...) with commas or modern space/slash syntax
      const rgbMatch = str.match(
        /^rgba?\(\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)\s*[,\s]\s*([\d.]+)(%?)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/
      );
      if (rgbMatch) {
        const r = rgbMatch[2] ? Math.round((parseFloat(rgbMatch[1]) / 100) * 255) : Math.round(parseFloat(rgbMatch[1]));
        const g = rgbMatch[4] ? Math.round((parseFloat(rgbMatch[3]) / 100) * 255) : Math.round(parseFloat(rgbMatch[3]));
        const b = rgbMatch[6] ? Math.round((parseFloat(rgbMatch[5]) / 100) * 255) : Math.round(parseFloat(rgbMatch[5]));
        let a = 1;
        if (rgbMatch[7] !== undefined) {
          a = rgbMatch[8] ? parseFloat(rgbMatch[7]) / 100 : parseFloat(rgbMatch[7]);
        }
        return {
          r: clamp(r, 0, 255),
          g: clamp(g, 0, 255),
          b: clamp(b, 0, 255),
          a: clamp(Number.isFinite(a) ? a : 1, 0, 1),
        };
      }

      // Hex fallback
      const hexMatch = str.match(/^#([0-9a-f]{3,8})$/i);
      if (hexMatch) {
        const hex = hexMatch[1];
        if (hex.length === 3 || hex.length === 4) {
          const r = parseInt(hex[0] + hex[0], 16);
          const g = parseInt(hex[1] + hex[1], 16);
          const b = parseInt(hex[2] + hex[2], 16);
          const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
          return { r, g, b, a };
        }
        if (hex.length === 6 || hex.length === 8) {
          const r = parseInt(hex.slice(0, 2), 16);
          const g = parseInt(hex.slice(2, 4), 16);
          const b = parseInt(hex.slice(4, 6), 16);
          const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
          return { r, g, b, a };
        }
      }

      // CSS Color Level 4 / named color fallback using a 1x1 canvas
      try {
        const ctx = getCanvasContext();
        if (!ctx) return null;
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = 'rgba(0, 0, 0, 0)';
        ctx.fillStyle = str;
        ctx.fillRect(0, 0, 1, 1);
        const data = ctx.getImageData(0, 0, 1, 1).data;
        return {
          r: data[0],
          g: data[1],
          b: data[2],
          a: Number((data[3] / 255).toFixed(3)),
        };
      } catch (_err) {
        return null;
      }
    }

    function rgbToHex(c) {
      const toHex = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0').toUpperCase();
      return `#${toHex(c.r)}${toHex(c.g)}${toHex(c.b)}`;
    }

    function rgbToHsl(c) {
      const r = c.r / 255;
      const g = c.g / 255;
      const b = c.b / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const l = (max + min) / 2;
      let h = 0;
      let s = 0;

      if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
          case r:
            h = (g - b) / d + (g < b ? 6 : 0);
            break;
          case g:
            h = (b - r) / d + 2;
            break;
          default:
            h = (r - g) / d + 4;
            break;
        }
        h /= 6;
      }

      return {
        h: Math.round(h * 360),
        s: Math.round(s * 100),
        l: Math.round(l * 100),
        sNorm: s,
        lNorm: l,
      };
    }

    function formatRgb(c) {
      if (c.a !== undefined && c.a < 0.995) {
        return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${Number(c.a.toFixed(2))})`;
      }
      return `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`;
    }

    function formatHsl(c) {
      const { h, s, l } = rgbToHsl(c);
      if (c.a !== undefined && c.a < 0.995) {
        return `hsla(${h}, ${s}%, ${l}%, ${Number(c.a.toFixed(2))})`;
      }
      return `hsl(${h}, ${s}%, ${l}%)`;
    }

    function compositeOver(fg, bg) {
      const a = fg.a + bg.a * (1 - fg.a);
      if (a <= 0) return { r: 255, g: 255, b: 255, a: 1 };
      return {
        r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
        g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
        b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
        a,
      };
    }

    function colorDistance(a, b) {
      const dr = a.r - b.r;
      const dg = a.g - b.g;
      const db = a.b - b.b;
      return Math.sqrt(dr * dr + dg * dg + db * db);
    }

    function formatCssColorOutput(raw) {
      const parsed = parseCssColor(raw);
      if (!parsed || parsed.a <= 0) return null;
      if (parsed.a >= 0.995) return rgbToHex(parsed);
      return formatRgb(parsed);
    }

    // -------------------------------------------------------------------------
    // Element Naming & Visibility Helpers
    // -------------------------------------------------------------------------

    function getCleanClassList(el) {
      if (!el || !el.classList || el.classList.length === 0) return [];
      const classes = [];
      for (const cls of el.classList) {
        if (!cls) continue;
        if (cls.startsWith('__stylesnap')) continue;
        classes.push(cls);
        if (classes.length >= 2) break;
      }
      return classes;
    }

    function describeElement(el) {
      if (!el || !el.tagName) return 'element';
      const tag = el.tagName.toLowerCase();
      if (el.id && !el.id.startsWith('__stylesnap')) {
        return `${tag}#${el.id.slice(0, 24)}`;
      }
      const classes = getCleanClassList(el);
      if (classes.length > 0) {
        return `${tag}.${classes.map((c) => c.slice(0, 22)).join('.')}`;
      }
      return tag;
    }

    function isOwnOverlayNode(el) {
      if (!el) return false;
      if (el.id === OVERLAY_HOST_ID) return true;
      if (typeof el.closest === 'function' && el.closest(`#${OVERLAY_HOST_ID}`)) return true;
      return false;
    }

    function isElementVisible(el, style, rect) {
      if (!style || !rect) return false;
      if (rect.width <= 0 || rect.height <= 0) return false;
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (parseFloat(style.opacity || '1') <= 0) return false;
      return true;
    }

    function cleanFontFamily(fontFamily) {
      if (!fontFamily) return 'system-ui';
      const parts = fontFamily.split(',').map((p) => p.trim().replace(/^['"]|['"]$/g, ''));
      return parts.find(Boolean) || 'system-ui';
    }

    function parsePx(val) {
      const n = parseFloat(val);
      return Number.isFinite(n) ? n : 0;
    }

    function roundPx(val) {
      return Math.round(parsePx(val));
    }

    function fmtPx(val) {
      const n = parsePx(val);
      if (Math.abs(n) < 0.05) return '0px';
      const rounded = Math.round(n * 10) / 10;
      return `${rounded % 1 === 0 ? Math.round(rounded) : rounded}px`;
    }

    // -------------------------------------------------------------------------
    // Feature A: Website Theme & Typography Scanner
    // -------------------------------------------------------------------------

    function addColorToBucket(bucket, colorObj, weight) {
      if (!colorObj || colorObj.a <= 0.02) return;
      const opaque = colorObj.a < 0.98
        ? compositeOver(colorObj, { r: 255, g: 255, b: 255, a: 1 })
        : { r: Math.round(colorObj.r), g: Math.round(colorObj.g), b: Math.round(colorObj.b), a: 1 };

      // Merge near-identical colors (Euclidean RGB distance <= 10)
      for (const entry of bucket) {
        if (colorDistance(entry.rgb, opaque) <= 10) {
          entry.weight += weight;
          entry.count += 1;
          return;
        }
      }

      bucket.push({
        rgb: opaque,
        hex: rgbToHex(opaque),
        rgbStr: formatRgb(opaque),
        hslStr: formatHsl(opaque),
        weight,
        count: 1,
      });
    }

    function finalizeBuckets(surfaceRaw, accentRaw) {
      surfaceRaw.sort((a, b) => b.weight - a.weight || b.count - a.count);
      accentRaw.sort((a, b) => b.weight - a.weight || b.count - a.count);

      const usedHex = new Set();
      const isNearUsed = (candidate) => {
        if (usedHex.has(candidate.hex)) return true;
        return false;
      };

      const surfaces = [];
      for (const item of surfaceRaw) {
        if (isNearUsed(item)) continue;
        usedHex.add(item.hex);
        surfaces.push({
          hex: item.hex,
          rgb: item.rgbStr,
          hsl: item.hslStr,
          count: item.count,
          role: 'surface',
        });
        if (surfaces.length >= MAX_SWATCHES_PER_BUCKET) break;
      }

      const accents = [];
      for (const item of accentRaw) {
        if (isNearUsed(item)) continue;
        usedHex.add(item.hex);
        accents.push({
          hex: item.hex,
          rgb: item.rgbStr,
          hsl: item.hslStr,
          count: item.count,
          role: 'accent',
        });
        if (accents.length >= MAX_SWATCHES_PER_BUCKET) break;
      }

      // Fill remaining quota up to 16 if one bucket had fewer items
      if (surfaces.length + accents.length < MAX_TOTAL_SWATCHES) {
        for (const item of surfaceRaw) {
          if (surfaces.length + accents.length >= MAX_TOTAL_SWATCHES) break;
          if (usedHex.has(item.hex)) continue;
          usedHex.add(item.hex);
          surfaces.push({
            hex: item.hex,
            rgb: item.rgbStr,
            hsl: item.hslStr,
            count: item.count,
            role: 'surface',
          });
        }
        for (const item of accentRaw) {
          if (surfaces.length + accents.length >= MAX_TOTAL_SWATCHES) break;
          if (usedHex.has(item.hex)) continue;
          usedHex.add(item.hex);
          accents.push({
            hex: item.hex,
            rgb: item.rgbStr,
            hsl: item.hslStr,
            count: item.count,
            role: 'accent',
          });
        }
      }

      return { surfaces, accents };
    }

    function detectFontProfile(selector, maxCandidates) {
      const nodes = document.querySelectorAll(selector);
      const map = new Map();
      let checked = 0;

      for (const el of nodes) {
        if (checked >= maxCandidates) break;
        if (isOwnOverlayNode(el)) continue;
        const text = (el.textContent || '').trim();
        if (!text) continue;
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (!isElementVisible(el, style, rect)) continue;

        checked += 1;
        const family = cleanFontFamily(style.fontFamily);
        const weight = style.fontWeight || '400';
        const size = fmtPx(style.fontSize);
        const lineHeight = style.lineHeight === 'normal' ? 'normal' : fmtPx(style.lineHeight);
        const key = `${family}|${weight}|${size}`;
        const existing = map.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(key, {
            family,
            stack: style.fontFamily,
            weight,
            size,
            lineHeight,
            count: 1,
            sample: text.slice(0, 48),
          });
        }
      }

      let best = null;
      for (const entry of map.values()) {
        if (!best || entry.count > best.count) {
          best = entry;
        }
      }
      return best;
    }

    function scanTheme() {
      const startedAt = performance.now();
      const surfaceBucket = [];
      const accentBucket = [];

      const candidates = [document.documentElement, document.body];
      const allNodes = document.body ? document.body.querySelectorAll('*') : [];
      for (let i = 0; i < allNodes.length; i++) {
        candidates.push(allNodes[i]);
      }

      let scannedCount = 0;
      for (let i = 0; i < candidates.length && scannedCount < MAX_SCAN_NODES; i++) {
        const el = candidates[i];
        if (!el || !el.tagName) continue;
        if (SKIP_TAGS.has(el.tagName) || isOwnOverlayNode(el)) continue;

        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (!isElementVisible(el, style, rect)) continue;

        scannedCount += 1;
        const area = Math.min(rect.width * rect.height, 400000);
        const areaFactor = Math.max(1, Math.log10(area + 10));

        // Background color
        const bg = parseCssColor(style.backgroundColor);
        if (bg && bg.a > 0.02) {
          const hsl = rgbToHsl(bg);
          const isInteractive = el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button';
          const isAccentBg = hsl.sNorm >= 0.35 && (isInteractive || area < 45000);
          if (isAccentBg) {
            addColorToBucket(accentBucket, bg, areaFactor * 2.5);
          } else {
            addColorToBucket(surfaceBucket, bg, areaFactor * 3.0);
          }
        }

        // Foreground / text color (only if node holds direct text or form control text)
        const hasDirectText =
          el.childNodes &&
          Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent && n.textContent.trim().length > 0);
        if (hasDirectText || el.tagName === 'INPUT' || el.tagName === 'BUTTON' || el.tagName === 'A') {
          const fg = parseCssColor(style.color);
          if (fg && fg.a > 0.02) {
            const isEmphasis = el.tagName === 'A' || el.tagName === 'BUTTON' || el.tagName.startsWith('H');
            addColorToBucket(accentBucket, fg, isEmphasis ? 2.4 : 1.5);
          }
        }

        // Visible borders
        const bw = parsePx(style.borderTopWidth);
        if (bw > 0 && style.borderTopStyle !== 'none') {
          const borderCol = parseCssColor(style.borderTopColor);
          if (borderCol && borderCol.a > 0.05) {
            addColorToBucket(accentBucket, borderCol, 1.0);
          }
        }
      }

      const { surfaces, accents } = finalizeBuckets(surfaceBucket, accentBucket);
      const headingFont = detectFontProfile('h1, h2, h3', 40);
      const bodyFont = detectFontProfile('p, main, article, li, body', 80);
      const monoFont = detectFontProfile('code, pre', 30);

      const durationMs = Math.round(performance.now() - startedAt);
      return {
        url: window.location.href,
        domain: window.location.hostname || window.location.pathname,
        scannedNodes: scannedCount,
        durationMs,
        surfaces,
        accents,
        typography: {
          heading: headingFont,
          body: bodyFont,
          mono: monoFont,
        },
      };
    }

    // -------------------------------------------------------------------------
    // Feature B: Shadow-DOM Highlight Overlay & Interactive Picker
    // -------------------------------------------------------------------------

    function ensureOverlay() {
      if (overlayHost && overlayHost.isConnected) return;

      overlayHost = document.createElement('div');
      overlayHost.id = OVERLAY_HOST_ID;
      overlayHost.style.cssText =
        'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;';

      overlayShadow = overlayHost.attachShadow({ mode: 'open' });

      const styleEl = document.createElement('style');
      styleEl.textContent = `
        :host {
          all: initial;
          pointer-events: none;
        }
        .ss-highlight {
          position: fixed;
          box-sizing: border-box;
          pointer-events: none;
          border: 2px solid #FACC15;
          background: rgba(250, 204, 21, 0.12);
          border-radius: 2px;
          transition: top 45ms linear, left 45ms linear, width 45ms linear, height 45ms linear;
          display: none;
        }
        .ss-padding {
          position: fixed;
          box-sizing: border-box;
          pointer-events: none;
          border-style: solid;
          border-color: rgba(34, 197, 94, 0.22);
          background: transparent;
          display: none;
        }
        .ss-tooltip {
          position: fixed;
          pointer-events: none;
          display: none;
          align-items: center;
          gap: 6px;
          padding: 4px 8px;
          background: #0F0F11;
          border: 1px solid #27272A;
          border-radius: 6px;
          box-shadow: 0 8px 20px rgba(0, 0, 0, 0.5);
          font-family: 'JetBrains Mono', 'Cascadia Code', 'Consolas', monospace;
          font-size: 11px;
          line-height: 1.3;
          white-space: nowrap;
          max-width: calc(100vw - 16px);
          overflow: hidden;
          text-overflow: ellipsis;
          color: #FFFFFF;
        }
        .ss-tag {
          color: #FFFFFF;
          font-weight: 600;
        }
        .ss-sep {
          color: #71717A;
        }
        .ss-dim {
          color: #FACC15;
          font-weight: 500;
        }
      `;

      highlightEl = document.createElement('div');
      highlightEl.className = 'ss-highlight';

      paddingEl = document.createElement('div');
      paddingEl.className = 'ss-padding';

      tooltipEl = document.createElement('div');
      tooltipEl.className = 'ss-tooltip';

      const tagSpan = document.createElement('span');
      tagSpan.className = 'ss-tag';
      const sepSpan = document.createElement('span');
      sepSpan.className = 'ss-sep';
      sepSpan.textContent = '·';
      const dimSpan = document.createElement('span');
      dimSpan.className = 'ss-dim';

      tooltipEl.appendChild(tagSpan);
      tooltipEl.appendChild(sepSpan);
      tooltipEl.appendChild(dimSpan);

      overlayShadow.appendChild(styleEl);
      overlayShadow.appendChild(paddingEl);
      overlayShadow.appendChild(highlightEl);
      overlayShadow.appendChild(tooltipEl);

      document.documentElement.appendChild(overlayHost);
    }

    function removeOverlay() {
      if (flashTimer) {
        clearTimeout(flashTimer);
        flashTimer = null;
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      pendingPoint = null;
      lastHoveredEl = null;
      if (overlayHost && overlayHost.parentNode) {
        overlayHost.parentNode.removeChild(overlayHost);
      }
      overlayHost = null;
      overlayShadow = null;
      highlightEl = null;
      paddingEl = null;
      tooltipEl = null;
    }

    function positionOverlayForElement(el) {
      if (!el || !el.isConnected || isOwnOverlayNode(el)) return;
      ensureOverlay();

      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) return;

      const style = getComputedStyle(el);
      const pt = parsePx(style.paddingTop);
      const pr = parsePx(style.paddingRight);
      const pb = parsePx(style.paddingBottom);
      const pl = parsePx(style.paddingLeft);

      // Highlight outline
      highlightEl.style.display = 'block';
      highlightEl.style.top = `${rect.top}px`;
      highlightEl.style.left = `${rect.left}px`;
      highlightEl.style.width = `${rect.width}px`;
      highlightEl.style.height = `${rect.height}px`;

      // Padding green tint
      if (pt > 0 || pr > 0 || pb > 0 || pl > 0) {
        const bt = parsePx(style.borderTopWidth);
        const br = parsePx(style.borderRightWidth);
        const bb = parsePx(style.borderBottomWidth);
        const bl = parsePx(style.borderLeftWidth);
        paddingEl.style.display = 'block';
        paddingEl.style.top = `${rect.top + bt}px`;
        paddingEl.style.left = `${rect.left + bl}px`;
        paddingEl.style.width = `${Math.max(0, rect.width - bl - br)}px`;
        paddingEl.style.height = `${Math.max(0, rect.height - bt - bb)}px`;
        paddingEl.style.borderTopWidth = `${Math.min(pt, rect.height)}px`;
        paddingEl.style.borderRightWidth = `${Math.min(pr, rect.width)}px`;
        paddingEl.style.borderBottomWidth = `${Math.min(pb, rect.height)}px`;
        paddingEl.style.borderLeftWidth = `${Math.min(pl, rect.width)}px`;
      } else {
        paddingEl.style.display = 'none';
      }

      // Floating tooltip badge
      const tagSpan = tooltipEl.querySelector('.ss-tag');
      const dimSpan = tooltipEl.querySelector('.ss-dim');
      tagSpan.textContent = `<${describeElement(el)}>`;
      dimSpan.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}px`;

      tooltipEl.style.display = 'inline-flex';
      const tipRect = tooltipEl.getBoundingClientRect();
      const margin = 8;
      let top = rect.top - tipRect.height - 6;
      if (rect.top < 36 || top < margin) {
        top = rect.bottom + 6;
      }
      if (top + tipRect.height > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - tipRect.height - margin);
      }
      let left = rect.left;
      if (left + tipRect.width > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - tipRect.width - margin);
      }
      if (left < margin) left = margin;

      tooltipEl.style.top = `${top}px`;
      tooltipEl.style.left = `${left}px`;
    }

    function flashHighlight(el) {
      if (!el || !el.isConnected) return;
      if (flashTimer) {
        clearTimeout(flashTimer);
        flashTimer = null;
      }
      positionOverlayForElement(el);
      flashTimer = setTimeout(() => {
        if (!pickModeActive) {
          removeOverlay();
        }
      }, 600);
    }

    function onMouseMove(e) {
      if (!pickModeActive) return;
      pendingPoint = { x: e.clientX, y: e.clientY };
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (!pickModeActive || !pendingPoint) return;
        const target = document.elementFromPoint(pendingPoint.x, pendingPoint.y);
        if (!target || isOwnOverlayNode(target) || target === lastHoveredEl) return;
        lastHoveredEl = target;
        positionOverlayForElement(target);
      });
    }

    function onPointerBlock(e) {
      if (!pickModeActive) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }

    function onClickCapture(e) {
      if (!pickModeActive) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const target = document.elementFromPoint(e.clientX, e.clientY) || e.target;
      if (!target || isOwnOverlayNode(target) || target === document) return;

      const chain = buildAncestorChain(target);
      currentChain = chain;
      const selectedIndex = chain.length - 1;

      setPickMode(false, 'picked');

      const data = inspectElement(target, chain, selectedIndex);
      try {
        chrome.runtime.sendMessage({
          type: 'STYLESNAP_ELEMENT_PICKED',
          data,
        });
      } catch (_err) {
        // Side panel may have closed mid-pick
      }
    }

    function onKeyDownCapture(e) {
      if (!pickModeActive) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setPickMode(false, 'escape');
        try {
          chrome.runtime.sendMessage({
            type: 'STYLESNAP_PICK_MODE_CHANGED',
            active: false,
            reason: 'escape',
          });
        } catch (_err) {
          // Ignore if receiver closed
        }
      }
    }

    function attachPickListeners() {
      document.addEventListener('mousemove', onMouseMove, true);
      document.addEventListener('mousedown', onPointerBlock, true);
      document.addEventListener('mouseup', onPointerBlock, true);
      document.addEventListener('click', onClickCapture, true);
      document.addEventListener('keydown', onKeyDownCapture, true);
    }

    function detachPickListeners() {
      document.removeEventListener('mousemove', onMouseMove, true);
      document.removeEventListener('mousedown', onPointerBlock, true);
      document.removeEventListener('mouseup', onPointerBlock, true);
      document.removeEventListener('click', onClickCapture, true);
      document.removeEventListener('keydown', onKeyDownCapture, true);
    }

    function setPickMode(enabled, _reason) {
      const next = Boolean(enabled);
      if (next) {
        if (pickModeActive) return { ok: true, active: true };
        pickModeActive = true;
        ensureOverlay();
        attachPickListeners();
        document.documentElement.style.cursor = 'crosshair';
      } else {
        pickModeActive = false;
        detachPickListeners();
        removeOverlay();
        document.documentElement.style.cursor = '';
      }
      return { ok: true, active: pickModeActive };
    }

    function buildAncestorChain(el) {
      const chain = [];
      let node = el;
      let steps = 0;
      while (node && node.nodeType === 1 && steps <= MAX_ANCESTORS) {
        if (isOwnOverlayNode(node)) break;
        chain.unshift(node);
        if (node === document.documentElement) break;
        node = node.parentElement;
        steps += 1;
      }
      return chain;
    }

    // -------------------------------------------------------------------------
    // Smart Clean CSS Generator
    // -------------------------------------------------------------------------

    function simplifyBoxShorthand(t, r, b, l) {
      const top = fmtPx(t);
      const right = fmtPx(r);
      const bottom = fmtPx(b);
      const left = fmtPx(l);
      if (top === right && right === bottom && bottom === left) return top;
      if (top === bottom && right === left) return `${top} ${right}`;
      if (right === left) return `${top} ${right} ${bottom}`;
      return `${top} ${right} ${bottom} ${left}`;
    }

    function simplifyBorderRadius(style) {
      const tl = style.borderTopLeftRadius;
      const tr = style.borderTopRightRadius;
      const br = style.borderBottomRightRadius;
      const bl = style.borderBottomLeftRadius;
      if (parsePx(tl) === 0 && parsePx(tr) === 0 && parsePx(br) === 0 && parsePx(bl) === 0) {
        return null;
      }
      return simplifyBoxShorthand(tl, tr, br, bl);
    }

    function simplifyBorder(style) {
      const sides = [
        { name: 'top', w: parsePx(style.borderTopWidth), s: style.borderTopStyle, c: style.borderTopColor },
        { name: 'right', w: parsePx(style.borderRightWidth), s: style.borderRightStyle, c: style.borderRightColor },
        { name: 'bottom', w: parsePx(style.borderBottomWidth), s: style.borderBottomStyle, c: style.borderBottomColor },
        { name: 'left', w: parsePx(style.borderLeftWidth), s: style.borderLeftStyle, c: style.borderLeftColor },
      ];

      const visible = sides.filter((side) => side.w > 0 && side.s && side.s !== 'none');
      if (visible.length === 0) return [];

      const first = visible[0];
      const allMatch =
        visible.length === 4 &&
        sides.every((s) => Math.abs(s.w - first.w) < 0.1 && s.s === first.s && s.c === first.c);

      if (allMatch) {
        const col = formatCssColorOutput(first.c);
        if (!col) return [];
        return [{ prop: 'border', value: `${fmtPx(first.w)} ${first.s} ${col}` }];
      }

      const out = [];
      for (const side of visible) {
        const col = formatCssColorOutput(side.c);
        if (!col) continue;
        out.push({ prop: `border-${side.name}`, value: `${fmtPx(side.w)} ${side.s} ${col}` });
      }
      return out;
    }

    function generateCleanCss(el, style, rect) {
      const props = [];
      const push = (prop, value) => {
        if (!value || value === 'none' || value === 'auto') return;
        props.push({ prop, value });
      };

      const display = style.display;
      const isFlex = display === 'flex' || display === 'inline-flex';
      const isGrid = display === 'grid' || display === 'inline-grid';

      if (display && !(display === 'block' && DEFAULT_BLOCK_TAGS.has(el.tagName))) {
        props.push({ prop: 'display', value: display });
      }

      if (isFlex) {
        if (style.flexDirection && style.flexDirection !== 'row') {
          push('flex-direction', style.flexDirection);
        }
        if (style.justifyContent && style.justifyContent !== 'normal' && style.justifyContent !== 'flex-start') {
          push('justify-content', style.justifyContent);
        }
        if (style.alignItems && style.alignItems !== 'normal' && style.alignItems !== 'stretch') {
          push('align-items', style.alignItems);
        }
      }

      if (isGrid) {
        if (style.gridTemplateColumns && style.gridTemplateColumns !== 'none') {
          push('grid-template-columns', style.gridTemplateColumns);
        }
        if (style.justifyContent && style.justifyContent !== 'normal') {
          push('justify-content', style.justifyContent);
        }
        if (style.alignItems && style.alignItems !== 'normal') {
          push('align-items', style.alignItems);
        }
      }

      if (isFlex || isGrid) {
        const gap = style.gap;
        if (gap && gap !== 'normal' && gap !== '0px' && gap !== '0px 0px') {
          push('gap', gap);
        }
      }

      if (rect.width > 0) props.push({ prop: 'width', value: `${Math.round(rect.width)}px` });
      if (rect.height > 0) props.push({ prop: 'height', value: `${Math.round(rect.height)}px` });

      const padding = simplifyBoxShorthand(
        style.paddingTop,
        style.paddingRight,
        style.paddingBottom,
        style.paddingLeft
      );
      if (padding !== '0px') props.push({ prop: 'padding', value: padding });

      const margin = simplifyBoxShorthand(
        style.marginTop,
        style.marginRight,
        style.marginBottom,
        style.marginLeft
      );
      if (margin !== '0px') props.push({ prop: 'margin', value: margin });

      const fgHex = formatCssColorOutput(style.color);
      if (fgHex) props.push({ prop: 'color', value: fgHex });

      const bgHex = formatCssColorOutput(style.backgroundColor);
      if (bgHex) props.push({ prop: 'background-color', value: bgHex });

      if (style.backgroundImage && style.backgroundImage !== 'none') {
        props.push({ prop: 'background-image', value: style.backgroundImage });
      }

      const fontFamily = cleanFontFamily(style.fontFamily);
      if (fontFamily) {
        const formattedFont = fontFamily.includes(' ') ? `"${fontFamily}", sans-serif` : `${fontFamily}, sans-serif`;
        props.push({ prop: 'font-family', value: formattedFont });
      }

      if (style.fontSize) props.push({ prop: 'font-size', value: fmtPx(style.fontSize) });
      if (style.fontWeight && style.fontWeight !== '400') {
        props.push({ prop: 'font-weight', value: style.fontWeight });
      }
      if (style.lineHeight && style.lineHeight !== 'normal') {
        props.push({ prop: 'line-height', value: fmtPx(style.lineHeight) });
      }
      if (style.letterSpacing && style.letterSpacing !== 'normal' && parsePx(style.letterSpacing) !== 0) {
        props.push({ prop: 'letter-spacing', value: fmtPx(style.letterSpacing) });
      }

      const borders = simplifyBorder(style);
      for (const b of borders) props.push(b);

      const radius = simplifyBorderRadius(style);
      if (radius) props.push({ prop: 'border-radius', value: radius });

      if (style.boxShadow && style.boxShadow !== 'none') {
        props.push({ prop: 'box-shadow', value: style.boxShadow });
      }

      const opacity = parseFloat(style.opacity || '1');
      if (Number.isFinite(opacity) && opacity < 0.999) {
        props.push({ prop: 'opacity', value: String(Number(opacity.toFixed(2))) });
      }

      const backdrop = style.backdropFilter || style.webkitBackdropFilter;
      if (backdrop && backdrop !== 'none') {
        props.push({ prop: 'backdrop-filter', value: backdrop });
      }

      const selector = describeElement(el);
      const cssLines = props.map((p) => `  ${p.prop}: ${p.value};`);
      const cssText = `${selector} {\n${cssLines.join('\n')}\n}`;

      return { selector, cssProperties: props, cssText };
    }

    // -------------------------------------------------------------------------
    // Smart Tailwind Class Converter
    // -------------------------------------------------------------------------

    const TW_SPACING = {
      0: '0', 1: 'px', 2: '0.5', 4: '1', 6: '1.5', 8: '2', 10: '2.5', 12: '3',
      14: '3.5', 16: '4', 20: '5', 24: '6', 28: '7', 32: '8', 36: '9', 40: '10',
      44: '11', 48: '12', 56: '14', 64: '16', 80: '20', 96: '24',
    };

    function pxToTwSpacing(raw) {
      const px = Math.round(parsePx(raw));
      if (px === 0) return '0';
      if (Object.prototype.hasOwnProperty.call(TW_SPACING, px)) return TW_SPACING[px];
      return `[${px}px]`;
    }

    function addBoxSpacingClasses(classes, prefix, t, r, b, l) {
      const tp = Math.round(parsePx(t));
      const rp = Math.round(parsePx(r));
      const bp = Math.round(parsePx(b));
      const lp = Math.round(parsePx(l));
      if (tp === 0 && rp === 0 && bp === 0 && lp === 0) return;

      if (tp === rp && rp === bp && bp === lp) {
        classes.push(`${prefix}-${pxToTwSpacing(tp)}`);
        return;
      }
      if (tp === bp && rp === lp) {
        if (tp > 0) classes.push(`${prefix}y-${pxToTwSpacing(tp)}`);
        if (rp > 0) classes.push(`${prefix}x-${pxToTwSpacing(rp)}`);
        return;
      }
      if (tp > 0) classes.push(`${prefix}t-${pxToTwSpacing(tp)}`);
      if (rp > 0) classes.push(`${prefix}r-${pxToTwSpacing(rp)}`);
      if (bp > 0) classes.push(`${prefix}b-${pxToTwSpacing(bp)}`);
      if (lp > 0) classes.push(`${prefix}l-${pxToTwSpacing(lp)}`);
    }

    function radiusToTw(raw) {
      const px = Math.round(parsePx(raw));
      if (px === 0) return null;
      if (px >= 999) return 'rounded-full';
      const map = { 2: 'rounded-sm', 4: 'rounded', 6: 'rounded-md', 8: 'rounded-lg', 12: 'rounded-xl', 16: 'rounded-2xl', 24: 'rounded-3xl' };
      return map[px] || `rounded-[${px}px]`;
    }

    function fontSizeToTw(raw) {
      const px = Math.round(parsePx(raw));
      const map = {
        12: 'text-xs', 14: 'text-sm', 16: 'text-base', 18: 'text-lg',
        20: 'text-xl', 24: 'text-2xl', 30: 'text-3xl', 36: 'text-4xl', 48: 'text-5xl',
      };
      return map[px] || `text-[${px}px]`;
    }

    function fontWeightToTw(raw) {
      const w = parseInt(raw, 10) || 400;
      const map = {
        100: 'font-thin', 200: 'font-extralight', 300: 'font-light',
        400: null, 500: 'font-medium', 600: 'font-semibold',
        700: 'font-bold', 800: 'font-extrabold', 900: 'font-black',
      };
      return Object.prototype.hasOwnProperty.call(map, w) ? map[w] : `font-[${w}]`;
    }

    function generateTailwindClasses(el, style) {
      const classes = [];
      const display = style.display;

      const displayMap = {
        flex: 'flex',
        'inline-flex': 'inline-flex',
        grid: 'grid',
        'inline-grid': 'inline-grid',
        'inline-block': 'inline-block',
        inline: 'inline',
        none: 'hidden',
      };
      if (displayMap[display]) {
        classes.push(displayMap[display]);
      } else if (display === 'block' && !DEFAULT_BLOCK_TAGS.has(el.tagName)) {
        classes.push('block');
      }

      if (display === 'flex' || display === 'inline-flex') {
        if (style.flexDirection === 'column') classes.push('flex-col');
        if (style.flexDirection === 'row-reverse') classes.push('flex-row-reverse');
        if (style.flexDirection === 'column-reverse') classes.push('flex-col-reverse');
        if (style.flexWrap === 'wrap') classes.push('flex-wrap');

        const justifyMap = {
          'flex-start': 'justify-start',
          'flex-end': 'justify-end',
          center: 'justify-center',
          'space-between': 'justify-between',
          'space-around': 'justify-around',
          'space-evenly': 'justify-evenly',
        };
        if (justifyMap[style.justifyContent]) classes.push(justifyMap[style.justifyContent]);

        const itemsMap = {
          'flex-start': 'items-start',
          'flex-end': 'items-end',
          center: 'items-center',
          baseline: 'items-baseline',
          stretch: 'items-stretch',
        };
        if (itemsMap[style.alignItems] && style.alignItems !== 'stretch') {
          classes.push(itemsMap[style.alignItems]);
        }
      }

      if (display === 'flex' || display === 'inline-flex' || display === 'grid' || display === 'inline-grid') {
        const gapPx = Math.round(parsePx(style.gap));
        if (gapPx > 0) classes.push(`gap-${pxToTwSpacing(gapPx)}`);
      }

      addBoxSpacingClasses(classes, 'p', style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft);
      addBoxSpacingClasses(classes, 'm', style.marginTop, style.marginRight, style.marginBottom, style.marginLeft);

      const radius = radiusToTw(style.borderTopLeftRadius);
      if (radius) classes.push(radius);

      const textSize = fontSizeToTw(style.fontSize);
      if (textSize) classes.push(textSize);

      const textWeight = fontWeightToTw(style.fontWeight);
      if (textWeight) classes.push(textWeight);

      const fg = parseCssColor(style.color);
      if (fg && fg.a > 0.02) classes.push(`text-[${rgbToHex(fg)}]`);

      const bg = parseCssColor(style.backgroundColor);
      if (bg && bg.a > 0.02) classes.push(`bg-[${rgbToHex(bg)}]`);

      const bw = Math.round(parsePx(style.borderTopWidth));
      if (bw > 0 && style.borderTopStyle && style.borderTopStyle !== 'none') {
        if (bw === 1) classes.push('border');
        else if (bw === 2 || bw === 4 || bw === 8) classes.push(`border-${bw}`);
        else classes.push(`border-[${bw}px]`);

        const bCol = parseCssColor(style.borderTopColor);
        if (bCol && bCol.a > 0.02) classes.push(`border-[${rgbToHex(bCol)}]`);
      }

      if (style.boxShadow && style.boxShadow !== 'none') {
        const blurMatch = style.boxShadow.match(/[\d.]+px\s+[\d.]+px\s+([\d.]+)px/);
        const blur = blurMatch ? parseFloat(blurMatch[1]) : 4;
        if (blur <= 3) classes.push('shadow-sm');
        else if (blur <= 7) classes.push('shadow');
        else if (blur <= 14) classes.push('shadow-md');
        else if (blur <= 24) classes.push('shadow-lg');
        else classes.push('shadow-xl');
      }

      const opacity = parseFloat(style.opacity || '1');
      if (Number.isFinite(opacity) && opacity < 0.99) {
        const pct = Math.round(opacity * 100);
        classes.push(`opacity-${Math.round(pct / 5) * 5}`);
      }

      return classes.join(' ');
    }

    // -------------------------------------------------------------------------
    // WCAG 2.1 Contrast Ratio Checker
    // -------------------------------------------------------------------------

    function relativeLuminance(c) {
      const linearize = (channel) => {
        const s = channel / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * linearize(c.r) + 0.7152 * linearize(c.g) + 0.0722 * linearize(c.b);
    }

    function getEffectiveBackground(el) {
      const layers = [];
      let node = el;
      while (node && node.nodeType === 1) {
        const style = getComputedStyle(node);
        const bg = parseCssColor(style.backgroundColor);
        if (bg && bg.a > 0.01) {
          layers.push(bg);
          if (bg.a >= 0.995) break;
        }
        if (node === document.documentElement) break;
        node = node.parentElement;
      }

      // Composite top-down over default white canvas
      let acc = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) {
        acc = compositeOver(layers[i], acc);
      }
      return { r: Math.round(acc.r), g: Math.round(acc.g), b: Math.round(acc.b), a: 1 };
    }

    function computeWcagContrast(el, style) {
      const bg = getEffectiveBackground(el);
      const rawFg = parseCssColor(style.color) || { r: 0, g: 0, b: 0, a: 1 };
      const fg = rawFg.a < 0.995 ? compositeOver(rawFg, bg) : rawFg;

      const l1 = relativeLuminance(fg);
      const l2 = relativeLuminance(bg);
      const lighter = Math.max(l1, l2);
      const darker = Math.min(l1, l2);
      const ratio = (lighter + 0.05) / (darker + 0.05);

      const fontSize = parsePx(style.fontSize);
      const fontWeight = parseInt(style.fontWeight, 10) || 400;
      const isLargeText = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);

      const aaNormal = ratio >= 4.5;
      const aaLarge = ratio >= 3.0;
      const aaaNormal = ratio >= 7.0;
      const aaaLarge = ratio >= 4.5;

      return {
        ratio: Number(ratio.toFixed(2)),
        ratioFormatted: `${ratio.toFixed(2)} : 1`,
        fgHex: rgbToHex(fg),
        bgHex: rgbToHex(bg),
        fontSize: fmtPx(style.fontSize),
        fontWeight: String(fontWeight),
        isLargeText,
        aaPass: isLargeText ? aaLarge : aaNormal,
        aaaPass: isLargeText ? aaaLarge : aaaNormal,
        aaNormal,
        aaLarge,
        aaaNormal,
        aaaLarge,
      };
    }

    // -------------------------------------------------------------------------
    // Full Element Inspection Payload
    // -------------------------------------------------------------------------

    function buildBoxModel(style, rect) {
      const mt = roundPx(style.marginTop);
      const mr = roundPx(style.marginRight);
      const mb = roundPx(style.marginBottom);
      const ml = roundPx(style.marginLeft);
      const bt = roundPx(style.borderTopWidth);
      const br = roundPx(style.borderRightWidth);
      const bb = roundPx(style.borderBottomWidth);
      const bl = roundPx(style.borderLeftWidth);
      const pt = roundPx(style.paddingTop);
      const pr = roundPx(style.paddingRight);
      const pb = roundPx(style.paddingBottom);
      const pl = roundPx(style.paddingLeft);
      const width = Math.round(rect.width);
      const height = Math.round(rect.height);

      return {
        width,
        height,
        contentWidth: Math.max(0, width - bl - br - pl - pr),
        contentHeight: Math.max(0, height - bt - bb - pt - pb),
        margin: { top: mt, right: mr, bottom: mb, left: ml },
        border: { top: bt, right: br, bottom: bb, left: bl },
        padding: { top: pt, right: pr, bottom: pb, left: pl },
      };
    }

    function inspectElement(el, chain, selectedIndex) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const { selector, cssProperties, cssText } = generateCleanCss(el, style, rect);
      const tailwind = generateTailwindClasses(el, style);
      const boxModel = buildBoxModel(style, rect);
      const contrast = computeWcagContrast(el, style);

      const breadcrumbs = (chain || [el]).map((node, idx) => ({
        index: idx,
        label: describeElement(node),
        tag: node.tagName.toLowerCase(),
        active: idx === selectedIndex,
      }));

      return {
        selector,
        tag: el.tagName.toLowerCase(),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        cssProperties,
        cssText,
        tailwind,
        boxModel,
        contrast,
        breadcrumbs,
        selectedIndex,
      };
    }

    // -------------------------------------------------------------------------
    // Feature C: Inline SVG Extractor
    // -------------------------------------------------------------------------

    function sanitizeSvgClone(clone, rect) {
      // Remove script tags and event handler attributes
      const scripts = clone.querySelectorAll('script, foreignObject');
      for (const s of scripts) s.remove();

      const all = [clone, ...clone.querySelectorAll('*')];
      for (const node of all) {
        if (!node.attributes) continue;
        const attrsToRemove = [];
        for (const attr of node.attributes) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on')) {
            attrsToRemove.push(attr.name);
          } else if ((name === 'href' || name === 'xlink:href') && /^\s*javascript:/i.test(attr.value)) {
            attrsToRemove.push(attr.name);
          }
        }
        for (const attrName of attrsToRemove) {
          node.removeAttribute(attrName);
        }
      }

      if (!clone.getAttribute('xmlns')) {
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      }

      let viewBox = clone.getAttribute('viewBox');
      if (!viewBox) {
        const w = Math.max(1, Math.round(parsePx(clone.getAttribute('width')) || rect.width));
        const h = Math.max(1, Math.round(parsePx(clone.getAttribute('height')) || rect.height));
        viewBox = `0 0 ${w} ${h}`;
        clone.setAttribute('viewBox', viewBox);
      }

      return { viewBox };
    }

    function slugifyName(raw, fallbackIndex) {
      const cleaned = (raw || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32);
      return cleaned || `icon-${fallbackIndex}`;
    }

    function scanSvgs() {
      const nodes = document.querySelectorAll('svg');
      const seen = new Set();
      const svgs = [];
      const serializer = new XMLSerializer();

      for (const svg of nodes) {
        if (svgs.length >= MAX_SVGS) break;
        if (isOwnOverlayNode(svg)) continue;
        const rect = svg.getBoundingClientRect();
        if (rect.width < 4 || rect.height < 4) continue;
        const style = getComputedStyle(svg);
        if (!isElementVisible(svg, style, rect)) continue;

        const clone = svg.cloneNode(true);
        const { viewBox } = sanitizeSvgClone(clone, rect);
        const markup = serializer.serializeToString(clone);
        if (!markup || seen.has(markup)) continue;
        seen.add(markup);

        const rawName =
          svg.getAttribute('aria-label') ||
          svg.getAttribute('id') ||
          (svg.querySelector('title') ? svg.querySelector('title').textContent : '') ||
          getCleanClassList(svg)[0] ||
          '';

        const colorParsed = parseCssColor(style.color);
        svgs.push({
          id: `svg-${svgs.length + 1}`,
          name: slugifyName(rawName, svgs.length + 1),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          viewBox,
          color: colorParsed ? rgbToHex(colorParsed) : '#E4E4E7',
          markup,
          sizeBytes: new Blob([markup]).size,
        });
      }

      return { svgs, count: svgs.length };
    }

    // -------------------------------------------------------------------------
    // Message Router
    // -------------------------------------------------------------------------

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg.type !== 'string') return false;

      try {
        switch (msg.type) {
          case 'STYLESNAP_PING':
            sendResponse({ ok: true, pickModeActive });
            return false;

          case 'STYLESNAP_SCAN_THEME':
          case 'SCAN_THEME':
            sendResponse({ ok: true, data: scanTheme() });
            return false;

          case 'STYLESNAP_SET_PICK_MODE':
            sendResponse(setPickMode(msg.active));
            return false;

          case 'STYLESNAP_START_PICKER':
          case 'START_PICKER':
            sendResponse(setPickMode(true));
            return false;

          case 'STYLESNAP_STOP_PICKER':
          case 'STOP_PICKER':
            sendResponse(setPickMode(false));
            return false;

          case 'STYLESNAP_INSPECT_ANCESTOR':
          case 'INSPECT_ANCESTOR': {
            const idx = Number(msg.index);
            if (!Number.isInteger(idx) || idx < 0 || idx >= currentChain.length) {
              sendResponse({ ok: false, error: 'Ancestor element no longer available.' });
              return false;
            }
            const target = currentChain[idx];
            if (!target || !target.isConnected) {
              sendResponse({ ok: false, error: 'Ancestor element was removed from the page.' });
              return false;
            }
            flashHighlight(target);
            sendResponse({ ok: true, data: inspectElement(target, currentChain, idx) });
            return false;
          }

          case 'STYLESNAP_SCAN_SVGS':
          case 'SCAN_SVGS':
            sendResponse({ ok: true, data: scanSvgs() });
            return false;

          default:
            return false;
        }
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
        return false;
      }
    });
  })();
}
