# Sukanya Saha — Research Portfolio

Personal academic and research portfolio for **Sukanya Saha**, Ph.D. scholar in **Cyber-Physical Systems** (Robotics and Automation cluster) at the **Centre for Interdisciplinary and Convergent Technologies**, with an M.Tech in Artificial Intelligence (Computer Science and Engineering) from the **National Institute of Technology Silchar (NIT Silchar)**. The site showcases research across **Cyber-Physical Systems & Robotics / Automation**, **Machine Learning**, **Smart Farming / Agricultural Informatics**, **Computer Vision**, and **Explainable AI**.

Built as a static, zero-build-step site for GitHub Pages (`https://sukuberger.github.io`).

## Key Features

- **Interactive 3D Brain Neural Network Hologram**: Three.js hero visualization (`hologram.js`) with 88 lobe-mapped neurons, thick screen-space synapse ribbons, a Fresnel brain contour shell, drag-and-fling rotation, click-to-fire neural cascades, a periodic inference scan wave, and automatic off-screen WebGL pausing.
- **GSAP + ScrollTrigger Choreography**: Coordinated motion system (`motion-core.js` and `motion-sections.js`) with `prefers-reduced-motion` support, responsive resize/layout refresh, hash-navigation settlement, and 3D hero scroll coupling.
- **Scroll-Driven Top Progress Bar**: CSS scroll-driven progress indicator (`animation-timeline: scroll()`) with a passive JavaScript fallback in `script.js`.
- **Filterable & Expandable Projects (`03 / PROJECTS`)**: Topic filter chips (`All`, `Smart Farming`, `Data Preprocessing`, `Explainable AI`, `Computer Vision`) paired with accessible accordion case studies (Problem, Approach, Outcome, and DOI links).
- **Tabbed Academic Profile (`04 / ACADEMIC PROFILE`)**: Keyboard-accessible tabs for **Education**, **Experience**, **Publications** (with 1-click BibTeX copy), and **Awards**.
- **No-Backend Contact Composer (`05 / CONTACT`)**: Client-side message composer with topic presets, validation, `mailto:` generation, and 1-click clipboard copy.
- **Progressive Enhancement**: `<noscript>` fallback reveals all tabs and project panels if JavaScript is disabled, and the hero retains a styled CSS panel if WebGL is unavailable.

## File Overview

| File | Role |
| --- | --- |
| `index.html` | Semantic page markup, metadata, sections (`#home`, `#about`, `#research`, `#projects`, `#updates`, `#contact`), and `<noscript>` fallbacks. |
| `style.css` | Design tokens, responsive layout, typography, CSS scroll-driven progress bar, accordion/tab styling, and reduced-motion rules. |
| `components.js` | Interactive project topic filters, expandable case studies, academic profile tabs, 1-click BibTeX copy, and the no-backend contact composer. |
| `motion-core.js` | GSAP + ScrollTrigger orchestration, `prefers-reduced-motion` gating, resize/layout refresh, hash-navigation settlement, and hero scroll state for 3D coupling. |
| `motion-sections.js` | Section-level scroll reveals, staggers, and scrub transitions registered against `motion-core.js`. |
| `hologram.js` | Three.js 3D human brain neural network hologram (88 neurons, synapse ribbons, Fresnel shell, drag/fling, click cascades, scan wave, off-screen pausing). |
| `script.js` | Mobile navigation toggle, dynamic footer copyright year, and JS fallback for the top scroll-progress bar. |

## Local Preview

Serve the repository root with any static HTTP server:

```bash
python3 -m http.server 8765
```

Then open `http://localhost:8765/` in your browser.

> Note: Google Fonts (`DM Sans`, `Manrope`), GSAP (`3.12.7`), and Three.js (`0.170.0`) are loaded from CDNs, so an active internet connection is required for full typography, scroll animations, and the 3D hologram.

## Updating Content

All portfolio content lives in `index.html`:

- **Hero, `01 / ABOUT`, and `02 / RESEARCH INTERESTS`**: Edit the text and cards directly inside `#home`, `#about`, and `#research`.
- **`03 / PROJECTS`**: Add or edit `<article class="project" data-tags="...">` blocks inside `#projects`. Keep `data-tags` aligned with the `data-filter` values on the toolbar chips (`smart-farming`, `data-science`, `xai`, `computer-vision`).
- **`04 / ACADEMIC PROFILE`**: Update entries under `#panel-edu` (Education), `#panel-exp` (Experience), `#panel-pub` (Publications), and `#panel-awd` (Awards). For publications, each entry's hidden `<pre class="bibtex">` block powers the **Copy BibTeX** button automatically.
- **`05 / CONTACT`**: Update the `mailto:` address on `#contactEmail` once; the message composer in `components.js` reads its recipient directly from that link.
