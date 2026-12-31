# StyleSnap — Theme & CSS Inspector

<p align="center">
  <img src="icons/logo-512.png" alt="StyleSnap Logo" width="112" height="112" />
</p>

<p align="center">
  <strong>A sleek, zero-dependency Manifest V3 Chrome Side Panel extension to inspect website palettes, typography, clean CSS, Tailwind classes, WCAG contrast, and inline SVGs in one click.</strong>
</p>

<p align="center">
  <code>Manifest V3</code> · <code>Zero Dependencies</code> · <code>Chrome / Edge / Brave</code> · <code>MIT License</code>
</p>

<p align="center">
  Works out-of-the-box in <strong>Google Chrome</strong>, <strong>Microsoft Edge</strong>, and <strong>Brave</strong> — no <code>npm install</code>, no bundler, no external APIs, and no CDNs.
</p>

<!-- TODO: Add Code With Lasa YouTube tutorial link after publish -->

---

## Screenshots

### Live Element Inspection (Full-Window Side Panel)

<p align="center">
  <img src="screenshots/01-inspect-live-css.jpg" alt="StyleSnap live element picker, parent breadcrumbs, and Clean CSS on stripe.com" width="100%" />
  <br />
  <sub><em>Live page highlight overlay, parent breadcrumb trail, and Clean CSS / Tailwind output on <code>stripe.com</code></em></sub>
</p>

<p align="center">
  <img src="screenshots/02-inspect-wcag-boxmodel.jpg" alt="StyleSnap WCAG 2.1 contrast ratio 8.37:1 AA/AAA pass and visual Box Model" width="100%" />
  <br />
  <sub><em>Real-time WCAG 2.1 contrast check (<code>8.37 : 1</code> — AA &amp; AAA Pass) and nested pixel Box Model</em></sub>
</p>

### Side Panel Views

<table align="center">
  <tr>
    <td align="center" width="33%">
      <img src="screenshots/03-theme-scanner-stripe.png" alt="Theme Scanner on stripe.com" width="260" /><br />
      <sub><strong>Theme Scanner · stripe.com</strong></sub>
    </td>
    <td align="center" width="33%">
      <img src="screenshots/04-theme-accents-stripe.png" alt="Text and Accent Palette" width="260" /><br />
      <sub><strong>Text &amp; Accent Palette</strong></sub>
    </td>
    <td align="center" width="33%">
      <img src="screenshots/05-theme-typography.png" alt="Typography Detection" width="260" /><br />
      <sub><strong>Typography Detection</strong></sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="screenshots/06-theme-scanner-wise.png" alt="Multi-Site Scan on wise.com" width="260" /><br />
      <sub><strong>Multi-Site Scan · wise.com</strong></sub>
    </td>
    <td align="center" width="33%">
      <img src="screenshots/07-assets-inline-svgs.png" alt="Inline SVG Extractor showing 30 SVGs" width="260" /><br />
      <sub><strong>Inline SVG Extractor · 30 SVGs</strong></sub>
    </td>
    <td align="center" width="33%">
      <img src="screenshots/08-assets-saved-pins.png" alt="Saved Pins with CSS and color swatches" width="260" /><br />
      <sub><strong>Saved Pins · CSS &amp; Colors</strong></sub>
    </td>
  </tr>
</table>

---

## Features

### 1. Website Theme & Typography Scanner (`Theme` Tab)
- Scans up to 1,500 visible DOM nodes in `< 100ms` with zero page lag.
- Normalizes `rgb()`, `rgba()`, and modern CSS colors to clean `#HEX`, groups near-identical values, and splits results into **Primary / Surface** and **Text / Accent** swatches (top 16 unique colors).
- Instant format switcher: **`HEX` | `RGB` | `HSL`**. Click any swatch to copy; pin favorites to local storage.
- **One-Click Theme Export:**
  - `Copy CSS Vars` — generates a clean `:root { --theme-color-1: #...; }` block.
  - `Copy Tailwind JSON` — generates a `colors: { "brand-1": "#..." }` config snippet.
- **Typography Detection:** Identifies primary Heading (`h1`–`h3`), Body (`p`/`body`), and Monospace (`code`/`pre`) font families, weights, sizes, and live rendered sample lines.

### 2. Interactive Element CSS & Tailwind Picker (`Inspect` Tab)
- Shadow-DOM-isolated highlight overlay so host page stylesheets never break the inspector.
- Crisp `#FACC15` element outline, translucent green padding tint, and smart floating tooltip (`<button.cta> · 142 × 44px`) that auto-flips near viewport edges.
- Capture-phase click interception prevents links and buttons from navigating while inspecting; press **`Escape`** anytime to cancel Pick Mode cleanly.
- **Parent Breadcrumb Navigation:** Walk up to 5 parent elements and inspect them live without re-picking.
- **Smart Clean CSS Generator:** Extracts meaningful layout, spacing, color, typography, border, shadow, and backdrop properties while skipping browser defaults.
- **Smart Tailwind Converter:** Translates computed styles into practical Tailwind CSS utility classes with one-click copy.
- **Visual CSS Box Model:** Nested pixel view for `margin`, `border`, `padding`, and content dimensions.
- **WCAG 2.1 Contrast Checker:** Alpha-composites ancestor backgrounds to compute exact luminance contrast ratio and **AA / AAA** Pass/Fail badges.

### 3. Inline SVG Extractor & Saved Pins (`Assets` Tab)
- Extracts up to 30 unique visible inline `<svg>` assets with sanitized markup (`xmlns` + `viewBox` ensured).
- Renders clean dark/checkerboard previews with **Copy SVG** and **Download `.svg`** buttons.
- **Saved Pins** persisted locally via `chrome.storage.local` with 1-click Copy, single Delete, and Clear All controls.

---

## Install (Load Unpacked — Zero Build Steps)

### Option 1: Download ZIP (Fastest — No Git Required)
1. Click the green **Code** button → **Download ZIP**.
2. Extract the ZIP into a permanent folder on your computer *(do not delete this folder after loading the extension)*.
3. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
4. Enable **Developer mode** (top-right toggle in Chrome/Brave, left sidebar in Edge).
5. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
6. Pin **StyleSnap** to the toolbar and click the icon on any regular `http://` or `https://` website.

### Option 2: Clone with Git
```bash
git clone https://github.com/lasantha746/stylesnap-extension.git
```
Then follow steps **3–6** above and select the cloned `stylesnap-extension` folder containing `manifest.json`.

> **Note:** Browser-internal pages (`chrome://`, `edge://`, `brave://`, `about:`, `chrome-extension://`, `devtools://`, `view-source:`), local `file://` pages, and browser extension stores restrict content scripts for security. StyleSnap displays a clear notice banner on those pages.

---

## Project Architecture

```text
stylesnap-extension/
├── manifest.json          # Manifest V3 config (sidePanel, activeTab, scripting, storage, tabs + http/https host_permissions)
├── background.js          # Service worker opening the Side Panel on icon click
├── sidepanel.html         # CSP-strict Side Panel shell (zero inline JS or CDNs)
├── sidepanel.css          # Responsive dark-mode design system (300px – 600px+)
├── sidepanel.js           # UI state, messaging, clipboard, pins, SVG export
├── content.js             # Idempotent page scanner, Shadow-DOM picker, CSS/TW/WCAG engine
├── icons/
│   ├── logo.svg           # Crisp vector brand mark
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   ├── icon128.png
│   └── logo-512.png
├── screenshots/           # Matched full-window & Side Panel preview screenshots
├── README.md
├── LICENSE
└── .gitignore
```

---

## Permissions & Privacy

StyleSnap declares the following 5 permissions in `manifest.json`:

- `sidePanel` — renders StyleSnap inside the persistent browser Side Panel.
- `activeTab` — grants active-tab context when invoking the extension.
- `scripting` — injects `content.js` on demand when scanning themes, picking elements, or extracting SVGs.
- `storage` — persists your Saved Pins locally via `chrome.storage.local`.
- `tabs` — updates the active domain badge and resets pick state cleanly when switching tabs.

StyleSnap also declares `"host_permissions": ["http://*/*", "https://*/*"]`. This is required because a persistent Chrome Side Panel stays open across tab switches and page navigations, whereas `activeTab` alone loses tab access as soon as you switch tabs or navigate. It is strictly scoped to standard `http://` and `https://` websites — never `chrome://`, `file://`, or other restricted browser-internal pages.

**100% local execution, zero telemetry, zero tracking, zero external API calls, and zero access to restricted browser-internal pages.**

---

## Community & Support

- **Star this repository** if StyleSnap helps speed up your frontend workflow.
- **Follow on GitHub** ([@lasantha746](https://github.com/lasantha746)) for weekly free open-source tools.
- **Open an Issue or PR** to share v2 feature ideas (for example, a CSS gradient inspector or font export).

---

## License

MIT License — Copyright (c) 2026 **Lasantha Pradeep / Code With Lasa**. See [LICENSE](LICENSE) for details.
