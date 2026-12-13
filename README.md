# Python Script IDE (Pyodide 3.14)

A static, browser-based Python IDE powered by **Pyodide `v314.0.8`** (Python 3.14.2) and **CodeMirror 6**. Everything runs 100% client-side inside your browser via WebAssembly and an ES Module Web Worker—no backend server required.

**Live IDE:** https://stwho.github.io/chsfg-ide/

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Workspace & Multi-File Editing](#workspace--multi-file-editing)
3. [Running Code & Streaming Output](#running-code--streaming-output)
4. [Step-by-Step Debugging (Teaching Mode)](#step-by-step-debugging-teaching-mode)
5. [Built-In AI Python Tutor](#built-in-ai-python-tutor)
6. [Installing Libraries (Three Tiers)](#installing-libraries-three-tiers)
7. [Interactive `input()` & Stopping Infinite Loops](#interactive-input--stopping-infinite-loops)
8. [Matplotlib Plots](#matplotlib-plots)
9. [Interface, Themes & Layout](#interface-themes--layout)
10. [Local Development & Deployment](#local-development--deployment)
11. [Privacy & Troubleshooting](#privacy--troubleshooting)

---

## Quick Start

1. Open the IDE at **https://stwho.github.io/chsfg-ide/**.
2. Wait for the status pill in the top-right corner to change from **`Loading Python 3.14 runtime...`** to **`Ready`**.
   - On your very first visit, the page automatically reloads once so `coi-serviceworker.js` can enable Cross-Origin Isolation (`COI: Active`).
3. Edit `main.py` in the left editor pane and click **Run** (or press **`Ctrl + Enter`** / **`Cmd + Enter`**).
4. Watch live output stream into the **Console** pane on the right.

---

## Workspace & Multi-File Editing

All workspace files are automatically saved to your browser's `localStorage` as you type, and synced into Pyodide's virtual filesystem at `/home/pyodide/` before every run.

### Supported File Types
- `.py` (Python syntax highlighting)
- `.json` (JSON syntax highlighting)
- `.txt`, `.csv` (plain text / data files)

### File Actions
- **Create a file:** Click **`+ New`** in the editor tab bar and enter a valid filename (e.g., `helper.py`, `data.csv`, `config.json`).
- **Switch tabs:** Click any tab in the file bar.
- **Rename a file:** Click **`Rename`** in the tab bar, or **double-click** a file tab.
- **Delete a file:** Click the **`×`** button on a tab (at least one file always remains in the workspace).
- **Upload local files:** Click **`Upload`** in the top toolbar to import `.py`, `.txt`, `.csv`, or `.json` files from your computer.
- **Download active file:** Click **`Download`** to save the currently open tab to your computer.
- **Export entire workspace:** Click **`Export All`** to download all open workspace files as `python-workspace.zip`.

### Multi-File Imports & File I/O Example
Because all tabs live in `/home/pyodide/`, you can import sibling `.py` tabs and read/write workspace data files directly:

```python
# helper.py
def greet(name: str) -> str:
    return f"Hello from helper, {name}!"
```

```python
# main.py
import helper

print(helper.greet("Python 3.14"))

with open("notes.txt", "w", encoding="utf-8") as f:
    f.write("Saved inside Pyodide virtual FS\n")
```

> **Tip:** If you have a non-Python tab open (such as `data.csv` or `config.json`) and click **Run**, the IDE automatically runs `main.py` (or the first `.py` tab in your workspace).

---

## Running Code & Streaming Output

- **Run:** Click **Run** or press **`Ctrl + Enter`** (Windows/Linux) / **`Cmd + Enter`** (macOS).
- **Live Streaming:** Standard output (`stdout`) and errors (`stderr`) stream directly from the Web Worker as they are produced—loops with `print(..., flush=True)` or `time.sleep(...)` display line by line instead of waiting until the script finishes.
- **Clear Console:** Click **Clear Console** in the output header to reset the console log.

### Runtime Status Indicators
| Status | Meaning |
| :--- | :--- |
| `Loading Python 3.14 runtime...` | Downloading and booting Pyodide `v314.0.8` from jsDelivr (with 3-attempt automatic retry on transient CDN errors). |
| `Installing packages...` | Installing auto-detected imports or `micropip` packages. |
| `Ready` | Runtime is idle and ready to run code. |
| `Running` | Python code is currently executing (the **Stop** button is enabled). |
| `Paused` | Step-by-step debugger is paused on the highlighted line waiting for your next step command. |
| `Error` | Runtime initialization failed; see the console for details. |

---

## Step-by-Step Debugging (Teaching Mode)

Built for classroom walkthroughs and live demonstrations (`COI: Active` mode):

1. **Start Debugging:** Click **Debug** in the toolbar (or press **`F9`**). Execution pauses on the first executable line and highlights it in the editor.
2. **Set Breakpoints:** Click the narrow gutter to the left of any `.py` line number to toggle a red breakpoint dot.
3. **Step Controls:**
   - **Step Over (`F10`):** Run the current line and pause on the next line in the same function (steps over function calls).
   - **Step Into (`F11`):** Step inside a function call (or another imported `.py` file tab) to trace it line by line.
   - **Step Out (`Shift + F11`):** Finish the rest of the current function and pause back in the caller.
   - **Continue (`F8`):** Resume execution until the next breakpoint or end of script.
   - **Stop:** Interrupt and exit the debug session immediately.
4. **Inspect Variables & Call Stack:**
   - The **Variables** table displays live `Locals` and `Globals` (`Name`, `Type`, `Value`) and highlights any variable whose value just changed (`*`).
   - The **Call Stack** panel shows active frames (`function() — file:line`) so students can trace function calls and returns in real time.

---

## Built-In AI Python Tutor

The **Tutor** tab in the right pane provides Socratic Python tutoring without handing out full homework solutions:

- **Quick Actions:**
  - **Explain Error:** Reads your active file and the latest Console traceback to explain what went wrong and guide you toward the fix.
  - **Give Me a Hint:** Gives a concise, line-referenced next hint using a 3-step progressive hint ladder across follow-up turns.
  - **Review Code:** Checks your script for logic bugs or edge cases and asks one focused question.
  - **Explain More:** Expands the previous explanation with step-by-step reasoning and an unrelated small example (you can also just ask naturally in chat for "more detail", "step by step", or "an example").
- **Ask Your Own Question:** Type any Python question in the bottom bar and press **Enter** / **Ask**.
- **Quota & Key Protection:** Requests go through the [`chsfg-tutor`](tutor-worker/worker.js) Cloudflare Worker (`https://chsfg-tutor.mygdan.workers.dev`), which enforces:
  - **Origin Lock:** Only requests from `https://stwho.github.io` (and local dev origins) are accepted.
  - **30-Second Cooldown & Per-Student Rate Limiting:** Prevents accidental spamming without blocking classmates on the same school Wi-Fi IP.
  - **Hybrid AI Backend:** Uses **Gemini `gemini-3.5-flash-lite`** as primary when `GEMINI_API_KEY` is attached, and automatically falls back to **Cloudflare Workers AI** (`@cf/qwen/qwen2.5-coder-32b-instruct`, with `@cf/google/gemma-4-26b-a4b-it` as safety net) if Gemini hits a rate limit or isn't configured.

### Attaching Your Free-Tier `GEMINI_API_KEY` Privately
1. Open the **Cloudflare Dashboard** → **Workers & Pages** → **`chsfg-tutor`**.
2. Go to **Settings > Variables and Secrets** → **+ Add** → choose **Secret**.
3. Name it `GEMINI_API_KEY`, paste your Google AI Studio key, and click **Deploy / Save**.

Your key is encrypted server-side in Cloudflare and is never exposed in GitHub or browser DevTools.

---

## Installing Libraries (Three Tiers)

### 1. Auto-Detected Built-In Packages (Zero Setup)
Simply `import` built-in Pyodide scientific packages (such as `numpy`, `pandas`, `scipy`, `matplotlib`, etc.) in any `.py` file and click **Run**. Before execution starts, the IDE runs `loadPackagesFromImports` and downloads any needed packages automatically.

### 2. Interactive Package Manager (`micropip`)
Install pure-Python packages from PyPI or direct wheel URLs without leaving the browser:

1. Click **`Packages`** in the top toolbar.
2. Enter a PyPI package name (e.g., `cowsay`, `tabulate`) or a wheel URL, then click **Install**.
3. Installation logs stream to the console, and installed packages appear under **Saved Custom Packages** and **Installed Packages**.
4. Click **Remove** next to any package to uninstall it and remove it from your saved list.
5. Check **"Auto-reinstall saved custom packages on startup"** if you want your saved packages reinstalled automatically whenever you reload the IDE.

### 3. Custom Local Wheels (`public/wheels/`)
If you have custom `.whl` files (or host them alongside the app):
1. Place your `.whl` file inside `public/wheels/` (for example, `public/wheels/my_pkg-0.1.0-py3-none-any.whl`) and rebuild/deploy.
2. Open **Packages**, enter `./wheels/my_pkg-0.1.0-py3-none-any.whl`, and click **Install**.

---

## Interactive `input()` & Stopping Infinite Loops

The top-right **COI** badge shows whether Cross-Origin Isolation is active:

### `COI: Active` (Standard Mode)
Enabled automatically on HTTPS / `localhost` (including GitHub Pages) via `public/coi-serviceworker.js`:
- **Stop Interrupt (`SIGINT`):** Clicking **Stop** sends signal `2` through a `SharedArrayBuffer` interrupt buffer, raising a clean `KeyboardInterrupt` without restarting the worker or wiping installed packages.
- **Synchronous `input()`:** Calling `input("Your name: ")` pauses Python safely via `Atomics.wait()` and opens an inline prompt bar at the bottom of the Console. Type your response and press **Enter** (or click **Submit**) to continue execution.

### `COI: Fallback` Mode
If your browser blocks the service worker or `SharedArrayBuffer` is unavailable:
- **Stop:** Clicking **Stop** terminates the Web Worker, spawns a fresh worker, and re-syncs all workspace files automatically.
- **`input()`:** Calling `input()` raises a descriptive `RuntimeError` explaining that synchronous `input()` requires Cross-Origin Isolation rather than freezing the browser tab.

---

## Matplotlib Plots

Matplotlib is pre-configured to use the `Agg` backend and automatically captures figures when `plt.show()` is called:

```python
import matplotlib.pyplot as plt
import numpy as np

x = np.linspace(0, 2 * np.pi, 200)
plt.plot(x, np.sin(x), label="sin(x)")
plt.title("Sine Wave")
plt.legend()
plt.show()
```

- Rendered PNG figures appear in the **Plots** tab alongside a figure counter badge.
- Click **Download PNG** on any figure card to save it locally, or **Clear Plots** to clear the gallery.

---

## Interface, Themes & Layout

- **Dark / Light Theme:** Click the sun/moon icon in the top-right corner to toggle between CodeMirror One Dark and a clean light theme. Your preference is saved in `localStorage`.
- **Resizable Split Panes:** Drag the vertical divider between the Editor and Output panes to adjust the split width (persisted in `localStorage`). On narrow/mobile screens (`<= 860px`), the panes stack vertically.

---

## Local Development & Deployment

### Prerequisites
- Node.js 20+ and npm

### Run Locally
```bash
npm install
npm run dev
```

### Build Production Bundle
```bash
npm run build
```
Output is written to `dist/` with `base: './'` so it works under any GitHub Pages subpath.

### GitHub Pages Deployment
This repository includes [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), which builds on every push to `main` (or manual `workflow_dispatch`) and deploys `./dist` to GitHub Pages via `actions/upload-pages-artifact@v3` and `actions/deploy-pages@v4`.

---

## Privacy & Troubleshooting

- **100% Client-Side:** Your code, workspace files, and outputs stay in your browser (`localStorage` and in-memory WebAssembly). Network requests only fetch Pyodide assets from `cdn.jsdelivr.net` and any PyPI packages you explicitly request.
- **First-load reload:** A single automatic reload on first visit is normal while `coi-serviceworker.js` registers to enable `SharedArrayBuffer`.
- **Clearing saved state:** If you want a clean slate, clear site data (`localStorage`) for the page and reload to restore the default `main.py` welcome script.
