import './styles.css';
import { basicSetup } from 'codemirror';
import {
  Decoration,
  EditorView,
  GutterMarker,
  gutter,
  keymap,
  type DecorationSet,
} from '@codemirror/view';
import {
  Compartment,
  EditorState,
  Prec,
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from '@codemirror/state';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { oneDark } from '@codemirror/theme-one-dark';
import {
  createZipBlob,
  loadWorkspaceState,
  resetWorkspaceFiles,
  saveCustomPackages,
  saveFiles,
  saveSettings,
  validateFilename,
  type ThemeMode,
  type WorkspaceState,
} from './storage';
import type {
  DebugPausedState,
  DebugVariable,
  InstalledPackageInfo,
  RuntimeStatus,
  WorkerInboundMessage,
  WorkerOutboundMessage,
} from './py-worker';

const state: WorkspaceState = loadWorkspaceState();

// DOM references
const statusPill = document.getElementById('status-pill') as HTMLSpanElement;
const statusText = document.getElementById('status-text') as HTMLSpanElement;
const coiBadge = document.getElementById('coi-badge') as HTMLSpanElement;
const pythonVersionLabel = document.getElementById('python-version-label') as HTMLSpanElement;

const btnRun = document.getElementById('btn-run') as HTMLButtonElement;
const btnDebug = document.getElementById('btn-debug') as HTMLButtonElement;
const btnStop = document.getElementById('btn-stop') as HTMLButtonElement;
const btnPackages = document.getElementById('btn-packages') as HTMLButtonElement;
const packagesCountBadge = document.getElementById('packages-count-badge') as HTMLSpanElement;
const btnUpload = document.getElementById('btn-upload') as HTMLButtonElement;
const fileUploadInput = document.getElementById('file-upload-input') as HTMLInputElement;
const btnDownload = document.getElementById('btn-download') as HTMLButtonElement;
const btnExportAll = document.getElementById('btn-export-all') as HTMLButtonElement;
const btnTheme = document.getElementById('btn-theme') as HTMLButtonElement;
const themeIcon = document.getElementById('theme-icon') as HTMLSpanElement;

const workspaceEl = document.getElementById('workspace') as HTMLElement;
const paneEditor = document.getElementById('pane-editor') as HTMLElement;
const paneResizer = document.getElementById('pane-resizer') as HTMLDivElement;

const fileTabsEl = document.getElementById('file-tabs') as HTMLDivElement;
const btnRenameFile = document.getElementById('btn-rename-file') as HTMLButtonElement;
const btnNewFile = document.getElementById('btn-new-file') as HTMLButtonElement;
const btnResetWorkspace = document.getElementById('btn-reset-workspace') as HTMLButtonElement;
const editorContainer = document.getElementById('editor-container') as HTMLDivElement;

const tabConsole = document.getElementById('tab-console') as HTMLButtonElement;
const tabPlots = document.getElementById('tab-plots') as HTMLButtonElement;
const plotsCountBadge = document.getElementById('plots-count-badge') as HTMLSpanElement;
const btnClearConsole = document.getElementById('btn-clear-console') as HTMLButtonElement;
const btnClearPlots = document.getElementById('btn-clear-plots') as HTMLButtonElement;

const consolePanel = document.getElementById('console-panel') as HTMLDivElement;
const consoleOutput = document.getElementById('console-output') as HTMLDivElement;
const inputBar = document.getElementById('input-bar') as HTMLFormElement;
const inputPromptLabel = document.getElementById('input-prompt-label') as HTMLLabelElement;
const consoleInputField = document.getElementById('console-input-field') as HTMLInputElement;

const plotsPanel = document.getElementById('plots-panel') as HTMLDivElement;
const plotsEmpty = document.getElementById('plots-empty') as HTMLDivElement;
const plotsGallery = document.getElementById('plots-gallery') as HTMLDivElement;

// Debugger UI elements
const debugInspector = document.getElementById('debug-inspector') as HTMLDivElement;
const btnStepOver = document.getElementById('btn-step-over') as HTMLButtonElement;
const btnStepInto = document.getElementById('btn-step-into') as HTMLButtonElement;
const btnStepOut = document.getElementById('btn-step-out') as HTMLButtonElement;
const btnContinue = document.getElementById('btn-continue') as HTMLButtonElement;
const btnCloseDebug = document.getElementById('btn-close-debug') as HTMLButtonElement;
const debugLocation = document.getElementById('debug-location') as HTMLSpanElement;
const debugVariablesBody = document.getElementById('debug-variables-body') as HTMLTableSectionElement;
const debugStackList = document.getElementById('debug-stack-list') as HTMLDivElement;

// Package Manager modal elements
const packagesModal = document.getElementById('packages-modal') as HTMLDivElement;
const btnClosePackages = document.getElementById('btn-close-packages') as HTMLButtonElement;
const packageInstallForm = document.getElementById('package-install-form') as HTMLFormElement;
const packageInput = document.getElementById('package-input') as HTMLInputElement;
const btnInstallPackage = document.getElementById('btn-install-package') as HTMLButtonElement;
const toggleAutoReinstall = document.getElementById('toggle-auto-reinstall') as HTMLInputElement;
const packageFeedback = document.getElementById('package-feedback') as HTMLDivElement;
const savedPackagesList = document.getElementById('saved-packages-list') as HTMLDivElement;
const installedPackagesList = document.getElementById('installed-packages-list') as HTMLDivElement;
const btnRefreshPackages = document.getElementById('btn-refresh-packages') as HTMLButtonElement;

// File create/rename modal elements
const fileModal = document.getElementById('file-modal') as HTMLDivElement;
const fileModalTitle = document.getElementById('file-modal-title') as HTMLHeadingElement;
const fileModalForm = document.getElementById('file-modal-form') as HTMLFormElement;
const fileNameInput = document.getElementById('file-name-input') as HTMLInputElement;
const fileModalError = document.getElementById('file-modal-error') as HTMLDivElement;
const btnCloseFileModal = document.getElementById('btn-close-file-modal') as HTMLButtonElement;
const btnCancelFileModal = document.getElementById('btn-cancel-file-modal') as HTMLButtonElement;
const btnSubmitFileModal = document.getElementById('btn-submit-file-modal') as HTMLButtonElement;

// Reset modal elements
const resetModal = document.getElementById('reset-modal') as HTMLDivElement;
const btnCloseResetModal = document.getElementById('btn-close-reset-modal') as HTMLButtonElement;
const btnCancelResetModal = document.getElementById('btn-cancel-reset-modal') as HTMLButtonElement;
const btnConfirmResetModal = document.getElementById('btn-confirm-reset-modal') as HTMLButtonElement;

// Runtime & UI state
let worker: Worker | null = null;
let runtimeReady = false;
let isRunning = false;
let isDebugPaused = false;
let debugInspectorOpen = false;
let isPackageOpRunning = false;
let plotCount = 0;
let installedPackages: InstalledPackageInfo[] = [];
let fileModalMode: { mode: 'create' } | { mode: 'rename'; targetName: string } | null = null;
let suppressEditorChange = false;
const breakpointsByFile = new Map<string, Set<number>>();

// SharedArrayBuffers when Cross-Origin Isolated
const INPUT_BUFFER_BYTES = 65536;
const BREAKPOINTS_BUFFER_BYTES = 16384;
const coiSupported = Boolean(window.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined');
const interruptSab = coiSupported ? new SharedArrayBuffer(1) : undefined;
const interruptView = interruptSab ? new Uint8Array(interruptSab) : null;
const inputSab = coiSupported ? new SharedArrayBuffer(8 + INPUT_BUFFER_BYTES) : undefined;
const inputMeta = inputSab ? new Int32Array(inputSab, 0, 2) : null;
const inputData = inputSab ? new Uint8Array(inputSab, 8) : null;
const debugSab = coiSupported ? new SharedArrayBuffer(16) : undefined;
const debugMeta = debugSab ? new Int32Array(debugSab, 0, 4) : null;
const breakpointsSab = coiSupported ? new SharedArrayBuffer(4 + BREAKPOINTS_BUFFER_BYTES) : undefined;
const bpMeta = breakpointsSab ? new Int32Array(breakpointsSab, 0, 1) : null;
const bpData = breakpointsSab ? new Uint8Array(breakpointsSab, 4) : null;

// CodeMirror 6 setup
const lightTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#ffffff',
      color: '#0f172a',
    },
    '.cm-gutters': {
      backgroundColor: '#f8fafc',
      color: '#64748b',
      borderRight: '1px solid #d8dee6',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(37, 99, 235, 0.06)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#eef2f7',
    },
  },
  { dark: false }
);

const themeCompartment = new Compartment();
const languageCompartment = new Compartment();

class BreakpointMarker extends GutterMarker {
  toDOM(): HTMLElement {
    const dot = document.createElement('span');
    dot.className = 'cm-breakpoint-dot';
    dot.title = 'Toggle breakpoint';
    return dot;
  }
}

const breakpointMarker = new BreakpointMarker();
const setBreakpointsEffect = StateEffect.define<Set<number>>();
const breakpointField = StateField.define<RangeSet<GutterMarker>>({
  create() {
    return RangeSet.empty;
  },
  update(markers, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setBreakpointsEffect)) {
        const builder = new RangeSetBuilder<GutterMarker>();
        const sorted = Array.from(effect.value).sort((a, b) => a - b);
        for (const lineNo of sorted) {
          if (lineNo >= 1 && lineNo <= tr.state.doc.lines) {
            const line = tr.state.doc.line(lineNo);
            builder.add(line.from, line.from, breakpointMarker);
          }
        }
        return builder.finish();
      }
    }
    return markers.map(tr.changes);
  },
});

const setDebugLineEffect = StateEffect.define<number | null>();
const debugActiveLineDeco = Decoration.line({ class: 'cm-debug-active-line' });
const debugLineField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decos, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setDebugLineEffect)) {
        if (effect.value === null || effect.value < 1 || effect.value > tr.state.doc.lines) {
          return Decoration.none;
        }
        const line = tr.state.doc.line(effect.value);
        return Decoration.set([debugActiveLineDeco.range(line.from)]);
      }
    }
    return decos.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

function syncBreakpointsToSab(): void {
  if (!bpMeta || !bpData) return;
  const obj: Record<string, number[]> = {};
  for (const [filename, lines] of breakpointsByFile.entries()) {
    if (lines.size > 0) {
      obj[filename] = Array.from(lines).sort((a, b) => a - b);
    }
  }
  const encoded = new TextEncoder().encode(JSON.stringify(obj));
  const writeLen = Math.min(encoded.length, bpData.length);
  bpData.set(encoded.subarray(0, writeLen));
  Atomics.store(bpMeta, 0, writeLen);
}

function toggleBreakpoint(filename: string, lineNo: number): void {
  if (!filename.toLowerCase().endsWith('.py')) return;
  let lines = breakpointsByFile.get(filename);
  if (!lines) {
    lines = new Set<number>();
    breakpointsByFile.set(filename, lines);
  }
  if (lines.has(lineNo)) {
    lines.delete(lineNo);
  } else {
    lines.add(lineNo);
  }
  syncBreakpointsToSab();
  if (filename === state.activeFile) {
    editorView.dispatch({
      effects: setBreakpointsEffect.of(new Set(lines)),
    });
  }
}

const breakpointGutter = gutter({
  class: 'cm-breakpoint-gutter',
  markers: (view) => view.state.field(breakpointField),
  initialSpacer: () => breakpointMarker,
  domEventHandlers: {
    mousedown(view, line) {
      if (!state.activeFile.toLowerCase().endsWith('.py')) return false;
      const lineNo = view.state.doc.lineAt(line.from).number;
      toggleBreakpoint(state.activeFile, lineNo);
      return true;
    },
  },
});

function languageExtensionFor(filename: string) {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.py')) return python();
  if (lower.endsWith('.json')) return json();
  return [];
}

function getActiveFile() {
  return state.files.find((f) => f.name === state.activeFile) ?? state.files[0];
}

const editorView = new EditorView({
  state: EditorState.create({
    doc: getActiveFile().content,
    extensions: [
      breakpointField,
      breakpointGutter,
      debugLineField,
      basicSetup,
      languageCompartment.of(languageExtensionFor(state.activeFile)),
      themeCompartment.of(state.settings.theme === 'dark' ? oneDark : lightTheme),
      Prec.highest(
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              void runActiveScript(false);
              return true;
            },
          },
        ])
      ),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !suppressEditorChange) {
          const active = getActiveFile();
          active.content = update.state.doc.toString();
          saveFiles(state.files, state.activeFile);
        }
      }),
    ],
  }),
  parent: editorContainer,
});

function applyTheme(theme: ThemeMode): void {
  document.documentElement.setAttribute('data-theme', theme);
  themeIcon.innerHTML = theme === 'dark' ? '&#9788;' : '&#9790;';
  editorView.dispatch({
    effects: themeCompartment.reconfigure(theme === 'dark' ? oneDark : lightTheme),
  });
}

function updateCoiBadge(): void {
  if (coiSupported) {
    coiBadge.textContent = 'COI: Active';
    coiBadge.className = 'badge badge-ok';
    coiBadge.title =
      'Cross-Origin Isolation active: SIGINT Stop interrupts and synchronous input() are enabled.';
  } else {
    coiBadge.textContent = 'COI: Fallback';
    coiBadge.className = 'badge badge-warn';
    coiBadge.title =
      'Cross-Origin Isolation inactive: Stop restarts the worker cleanly and blocking input() raises RuntimeError.';
  }
}

function setRuntimeStatus(status: RuntimeStatus): void {
  statusText.textContent = status;
  statusPill.className = 'status-pill';
  switch (status) {
    case 'Loading Python 3.14 runtime...':
    case 'Installing packages...':
      statusPill.classList.add('status-loading');
      break;
    case 'Ready':
      statusPill.classList.add('status-ready');
      break;
    case 'Running':
      statusPill.classList.add('status-running');
      break;
    case 'Paused':
      statusPill.classList.add('status-paused');
      break;
    case 'Error':
      statusPill.classList.add('status-error');
      break;
  }
  updateActionButtons();
}

function updateActionButtons(): void {
  btnRun.disabled = !runtimeReady || isRunning || isPackageOpRunning;
  btnDebug.disabled = !runtimeReady || isRunning || isPackageOpRunning || !coiSupported;
  btnStop.disabled = !isRunning;
  btnStepOver.disabled = !isDebugPaused;
  btnStepInto.disabled = !isDebugPaused;
  btnStepOut.disabled = !isDebugPaused;
  btnContinue.disabled = !isDebugPaused;
  btnInstallPackage.disabled = !runtimeReady || isRunning || isPackageOpRunning;
  btnRefreshPackages.disabled = !runtimeReady || isRunning || isPackageOpRunning;
}

function appendConsole(kind: 'stdout' | 'stderr' | 'system' | 'stdin', text: string): void {
  const span = document.createElement('span');
  span.className = `console-chunk-${kind}`;
  span.textContent = text;
  consoleOutput.appendChild(span);
  consoleOutput.scrollTop = consoleOutput.scrollHeight;
}

function switchOutputTab(tab: 'console' | 'plots'): void {
  const showPlots = tab === 'plots';
  tabConsole.classList.toggle('active', !showPlots);
  tabConsole.setAttribute('aria-selected', String(!showPlots));
  tabPlots.classList.toggle('active', showPlots);
  tabPlots.setAttribute('aria-selected', String(showPlots));
  consolePanel.classList.toggle('hidden', showPlots);
  debugInspector.classList.toggle('hidden', showPlots || !debugInspectorOpen);
  plotsPanel.classList.toggle('hidden', !showPlots);
  btnClearConsole.classList.toggle('hidden', showPlots);
  btnClearPlots.classList.toggle('hidden', !showPlots);
}

function addPlot(dataUrl: string): void {
  plotCount += 1;
  plotsEmpty.classList.add('hidden');
  plotsCountBadge.textContent = String(plotCount);
  plotsCountBadge.classList.remove('hidden');

  const card = document.createElement('div');
  card.className = 'plot-card';

  const header = document.createElement('div');
  header.className = 'plot-card-header';

  const title = document.createElement('span');
  title.textContent = `Figure ${plotCount}`;

  const downloadBtn = document.createElement('button');
  downloadBtn.type = 'button';
  downloadBtn.className = 'btn btn-secondary btn-sm';
  downloadBtn.textContent = 'Download PNG';
  const currentIdx = plotCount;
  downloadBtn.addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `figure-${currentIdx}.png`;
    a.click();
  });

  header.append(title, downloadBtn);

  const imgWrap = document.createElement('div');
  imgWrap.className = 'plot-card-img-wrap';
  const img = document.createElement('img');
  img.src = dataUrl;
  img.alt = `Matplotlib Figure ${plotCount}`;
  imgWrap.appendChild(img);

  card.append(header, imgWrap);
  plotsGallery.appendChild(card);

  // Switch to Plots tab when first plot arrives so the user sees it immediately
  switchOutputTab('plots');
}

function clearPlots(): void {
  plotCount = 0;
  plotsGallery.innerHTML = '';
  plotsEmpty.classList.remove('hidden');
  plotsCountBadge.textContent = '0';
  plotsCountBadge.classList.add('hidden');
}

function renderFileTabs(): void {
  fileTabsEl.innerHTML = '';

  for (const file of state.files) {
    const tab = document.createElement('div');
    tab.className = `file-tab${file.name === state.activeFile ? ' active' : ''}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(file.name === state.activeFile));
    tab.title = file.name;

    const label = document.createElement('span');
    label.textContent = file.name;
    tab.appendChild(label);

    tab.addEventListener('click', () => {
      switchActiveFile(file.name);
    });

    tab.addEventListener('dblclick', () => {
      openFileModal('rename', file.name);
    });

    if (state.files.length > 1) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'file-tab-close';
      closeBtn.innerHTML = '&times;';
      closeBtn.title = `Delete ${file.name}`;
      closeBtn.setAttribute('aria-label', `Delete ${file.name}`);
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteWorkspaceFile(file.name);
      });
      tab.appendChild(closeBtn);
    }

    fileTabsEl.appendChild(tab);
  }
}

function switchActiveFile(filename: string): void {
  const target = state.files.find((f) => f.name === filename);
  if (!target) return;

  state.activeFile = target.name;
  saveFiles(state.files, state.activeFile);

  suppressEditorChange = true;
  editorView.dispatch({
    changes: {
      from: 0,
      to: editorView.state.doc.length,
      insert: target.content,
    },
    effects: [
      languageCompartment.reconfigure(languageExtensionFor(target.name)),
      setBreakpointsEffect.of(new Set(breakpointsByFile.get(target.name) ?? [])),
      setDebugLineEffect.of(null),
    ],
  });
  suppressEditorChange = false;

  renderFileTabs();
  editorView.focus();
}

function deleteWorkspaceFile(filename: string): void {
  if (state.files.length <= 1) return;
  const idx = state.files.findIndex((f) => f.name === filename);
  if (idx === -1) return;

  breakpointsByFile.delete(filename);
  syncBreakpointsToSab();
  state.files.splice(idx, 1);
  if (state.activeFile === filename) {
    const nextFile = state.files[Math.max(0, idx - 1)];
    state.activeFile = nextFile.name;
    suppressEditorChange = true;
    editorView.dispatch({
      changes: {
        from: 0,
        to: editorView.state.doc.length,
        insert: nextFile.content,
      },
      effects: [
        languageCompartment.reconfigure(languageExtensionFor(nextFile.name)),
        setBreakpointsEffect.of(new Set(breakpointsByFile.get(nextFile.name) ?? [])),
        setDebugLineEffect.of(null),
      ],
    });
    suppressEditorChange = false;
  }

  saveFiles(state.files, state.activeFile);
  renderFileTabs();
  syncFilesToWorker();
}

function openFileModal(mode: 'create' | 'rename', targetName?: string): void {
  fileModalError.classList.add('hidden');
  fileModalError.textContent = '';

  if (mode === 'create') {
    fileModalMode = { mode: 'create' };
    fileModalTitle.textContent = 'New Workspace File';
    btnSubmitFileModal.textContent = 'Create';
    fileNameInput.value = '';
  } else {
    const name = targetName ?? state.activeFile;
    fileModalMode = { mode: 'rename', targetName: name };
    fileModalTitle.textContent = `Rename ${name}`;
    btnSubmitFileModal.textContent = 'Rename';
    fileNameInput.value = name;
  }

  fileModal.classList.remove('hidden');
  setTimeout(() => {
    fileNameInput.focus();
    fileNameInput.select();
  }, 0);
}

function closeFileModal(): void {
  fileModal.classList.add('hidden');
  fileModalMode = null;
}

function syncFilesToWorker(): void {
  if (!worker || !runtimeReady) return;
  postToWorker({
    type: 'sync-files',
    files: state.files.map((f) => ({ name: f.name, content: f.content })),
  });
}

function postToWorker(msg: WorkerInboundMessage): void {
  if (!worker) return;
  worker.postMessage(msg);
}

function hideInputBar(): void {
  inputBar.classList.add('hidden');
  consoleInputField.value = '';
}

function setDebugHighlight(file: string, line: number | null): void {
  if (line === null) {
    editorView.dispatch({ effects: setDebugLineEffect.of(null) });
    return;
  }
  if (file !== state.activeFile) {
    switchActiveFile(file);
  }
  const safeLine = Math.max(1, Math.min(line, editorView.state.doc.lines));
  const linePos = editorView.state.doc.line(safeLine).from;
  editorView.dispatch({
    effects: [
      setDebugLineEffect.of(safeLine),
      EditorView.scrollIntoView(linePos, { y: 'center' }),
    ],
  });
}

function renderVariableRows(vars: DebugVariable[], scopeLabel?: string): void {
  if (scopeLabel) {
    const scopeRow = document.createElement('tr');
    scopeRow.className = 'debug-scope-row';
    const td = document.createElement('td');
    td.colSpan = 3;
    td.textContent = scopeLabel;
    scopeRow.appendChild(td);
    debugVariablesBody.appendChild(scopeRow);
  }

  for (const v of vars) {
    const tr = document.createElement('tr');
    if (v.changed) tr.className = 'var-changed';

    const tdName = document.createElement('td');
    tdName.className = 'var-name';
    tdName.textContent = v.name;

    const tdType = document.createElement('td');
    tdType.className = 'var-type';
    tdType.textContent = v.type;

    const tdVal = document.createElement('td');
    tdVal.className = 'var-val';
    tdVal.textContent = v.value;

    tr.append(tdName, tdType, tdVal);
    debugVariablesBody.appendChild(tr);
  }
}

function renderDebugPausedState(paused: DebugPausedState): void {
  debugInspectorOpen = true;
  debugInspector.classList.remove('hidden');
  switchOutputTab('console');
  debugLocation.textContent = `${paused.file}:${paused.line}`;
  setDebugHighlight(paused.file, paused.line);

  debugVariablesBody.innerHTML = '';
  const hasLocals = paused.locals.length > 0;
  const hasGlobals = paused.globals.length > 0;
  if (!hasLocals && !hasGlobals) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 3;
    td.className = 'debug-empty-cell';
    td.textContent = 'No variables defined yet.';
    tr.appendChild(td);
    debugVariablesBody.appendChild(tr);
  } else {
    if (hasLocals) {
      renderVariableRows(paused.locals, 'Locals');
    }
    if (hasGlobals) {
      renderVariableRows(paused.globals, hasLocals ? 'Globals' : undefined);
    }
  }

  debugStackList.innerHTML = '';
  paused.stack.forEach((frame, idx) => {
    const item = document.createElement('div');
    item.className = `debug-stack-item${idx === 0 ? ' active' : ''}`;
    const fn = document.createElement('span');
    fn.textContent = `${frame.func}()`;
    const loc = document.createElement('span');
    loc.textContent = `${frame.file}:${frame.line}`;
    item.append(fn, loc);
    debugStackList.appendChild(item);
  });
}

function sendDebugCommand(cmd: 1 | 2 | 3 | 4 | 5): void {
  if (!debugMeta || !isDebugPaused) return;
  isDebugPaused = false;
  updateActionButtons();
  Atomics.store(debugMeta, 0, cmd);
  Atomics.notify(debugMeta, 0, 1);
}

function spawnWorker(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }

  runtimeReady = false;
  isRunning = false;
  isDebugPaused = false;
  isPackageOpRunning = false;
  hideInputBar();
  setDebugHighlight(state.activeFile, null);
  setRuntimeStatus('Loading Python 3.14 runtime...');

  worker = new Worker(new URL('./py-worker.ts', import.meta.url), {
    type: 'module',
  });

  worker.addEventListener('message', (event: MessageEvent<WorkerOutboundMessage>) => {
    const msg = event.data;
    switch (msg.type) {
      case 'status':
        setRuntimeStatus(msg.status);
        break;
      case 'ready':
        runtimeReady = true;
        pythonVersionLabel.textContent = `Python ${msg.pythonVersion} (Pyodide 314.0.8)`;
        updateActionButtons();
        postToWorker({ type: 'list-packages' });
        break;
      case 'stdout':
        appendConsole('stdout', msg.text);
        break;
      case 'stderr':
        appendConsole('stderr', msg.text);
        break;
      case 'system':
        appendConsole('system', msg.text);
        break;
      case 'plot':
        addPlot(msg.dataUrl);
        break;
      case 'input-request':
        switchOutputTab('console');
        inputPromptLabel.textContent = msg.prompt || 'input>';
        inputBar.classList.remove('hidden');
        consoleInputField.value = '';
        consoleInputField.focus();
        break;
      case 'debug-paused':
        isDebugPaused = true;
        renderDebugPausedState(msg.state);
        updateActionButtons();
        break;
      case 'debug-resumed':
        isDebugPaused = false;
        setDebugHighlight(state.activeFile, null);
        updateActionButtons();
        break;
      case 'run-complete':
        isRunning = false;
        isDebugPaused = false;
        hideInputBar();
        setDebugHighlight(state.activeFile, null);
        if (debugInspectorOpen) {
          debugLocation.textContent = msg.ok ? 'Finished' : 'Stopped';
        }
        updateActionButtons();
        break;
      case 'package-op-result':
        isPackageOpRunning = false;
        if (msg.action === 'install' && msg.ok) {
          if (!state.customPackages.includes(msg.target)) {
            state.customPackages.push(msg.target);
            saveCustomPackages(state.customPackages);
          }
          packageInput.value = '';
        } else if (msg.action === 'uninstall' && msg.ok) {
          removeSavedPackageByName(msg.target);
        }
        showPackageFeedback(msg.ok, msg.message);
        renderPackageLists();
        updateActionButtons();
        break;
      case 'packages-updated':
        installedPackages = msg.packages;
        renderPackageLists();
        break;
      case 'error':
        runtimeReady = false;
        isRunning = false;
        isPackageOpRunning = false;
        setRuntimeStatus('Error');
        appendConsole('stderr', `[Runtime Error] ${msg.message}\n`);
        break;
    }
  });

  worker.addEventListener('error', (err) => {
    runtimeReady = false;
    isRunning = false;
    isPackageOpRunning = false;
    setRuntimeStatus('Error');
    appendConsole('stderr', `[Worker Error] ${err.message}\n`);
  });

  const baseUrl = new URL('./', window.location.href).href;
  syncBreakpointsToSab();
  postToWorker({
    type: 'init',
    baseUrl,
    files: state.files.map((f) => ({ name: f.name, content: f.content })),
    autoInstallPackages: state.settings.autoReinstallPackages
      ? [...state.customPackages]
      : [],
    interruptSab,
    inputSab,
    debugSab,
    breakpointsSab,
  });
}

async function runActiveScript(debug = false): Promise<void> {
  if (!runtimeReady || isRunning || isPackageOpRunning) return;

  let targetFile = getActiveFile();
  if (!targetFile.name.toLowerCase().endsWith('.py')) {
    const mainPy = state.files.find((f) => f.name.toLowerCase() === 'main.py');
    const firstPy = state.files.find((f) => f.name.toLowerCase().endsWith('.py'));
    const fallback = mainPy ?? firstPy;
    if (!fallback) {
      appendConsole('stderr', 'No .py file in workspace to run.\n');
      return;
    }
    targetFile = fallback;
    appendConsole('system', `Running ${targetFile.name}...\n`);
  }

  if (debug) {
    debugInspectorOpen = true;
    debugInspector.classList.remove('hidden');
    debugLocation.textContent = 'Starting...';
    syncBreakpointsToSab();
  }

  switchOutputTab('console');
  isRunning = true;
  isDebugPaused = false;
  updateActionButtons();

  postToWorker({
    type: 'run',
    activeFile: targetFile.name,
    code: targetFile.content,
    files: state.files.map((f) => ({ name: f.name, content: f.content })),
    debug,
  });
}

function stopExecution(): void {
  if (!isRunning) return;

  if (coiSupported && interruptView) {
    Atomics.store(interruptView, 0, 2);
    if (isDebugPaused && debugMeta) {
      sendDebugCommand(5);
    }
    if (inputMeta && !inputBar.classList.contains('hidden')) {
      Atomics.store(inputMeta, 0, 2);
      Atomics.notify(inputMeta, 0, 1);
      hideInputBar();
    }
  } else {
    appendConsole(
      'system',
      '\n[System] Execution stopped (worker restarted because Cross-Origin Isolation is inactive).\n'
    );
    spawnWorker();
  }
}

function showPackageFeedback(ok: boolean, message: string): void {
  packageFeedback.textContent = message;
  packageFeedback.className = `package-feedback ${ok ? 'ok' : 'err'}`;
}

function normalizePkgKey(spec: string): string {
  return spec
    .trim()
    .toLowerCase()
    .replace(/[-_.]+/g, '-');
}

function removeSavedPackageByName(target: string): void {
  const targetNorm = normalizePkgKey(target);
  const filtered = state.customPackages.filter((spec) => {
    if (spec === target) return false;
    const specBase = spec.split(/[=<>!~[\s]/)[0];
    return normalizePkgKey(specBase) !== targetNorm;
  });
  if (filtered.length !== state.customPackages.length) {
    state.customPackages = filtered;
    saveCustomPackages(state.customPackages);
  }
}

function renderPackageLists(): void {
  packagesCountBadge.textContent = String(state.customPackages.length);

  // Saved custom packages
  savedPackagesList.innerHTML = '';
  if (state.customPackages.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'package-empty';
    empty.textContent = 'No custom packages saved yet.';
    savedPackagesList.appendChild(empty);
  } else {
    for (const spec of state.customPackages) {
      const item = document.createElement('div');
      item.className = 'package-item';

      const info = document.createElement('div');
      info.className = 'package-item-info';

      const name = document.createElement('span');
      name.className = 'package-item-name';
      name.textContent = spec;

      const meta = document.createElement('span');
      meta.className = 'package-item-meta';
      const specBase = normalizePkgKey(spec.split(/[=<>!~[\s]/)[0]);
      const match = installedPackages.find((p) => normalizePkgKey(p.name) === specBase);
      meta.textContent = match
        ? `Installed (${match.version})`
        : 'Saved (will install on startup if enabled)';

      info.append(name, meta);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-secondary btn-sm';
      removeBtn.textContent = 'Remove';
      removeBtn.disabled = isRunning || isPackageOpRunning;
      removeBtn.addEventListener('click', () => {
        if (match && runtimeReady) {
          isPackageOpRunning = true;
          updateActionButtons();
          postToWorker({ type: 'uninstall-package', packageName: match.name });
        } else {
          removeSavedPackageByName(spec);
          showPackageFeedback(true, `Removed "${spec}" from saved list.`);
          renderPackageLists();
        }
      });

      item.append(info, removeBtn);
      savedPackagesList.appendChild(item);
    }
  }

  // Currently installed packages (from micropip.list())
  installedPackagesList.innerHTML = '';
  if (installedPackages.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'package-empty';
    empty.textContent = runtimeReady
      ? 'No micropip-tracked packages installed yet.'
      : 'Waiting for Python runtime...';
    installedPackagesList.appendChild(empty);
  } else {
    for (const pkg of installedPackages) {
      const item = document.createElement('div');
      item.className = 'package-item';

      const info = document.createElement('div');
      info.className = 'package-item-info';

      const name = document.createElement('span');
      name.className = 'package-item-name';
      name.textContent = `${pkg.name} == ${pkg.version}`;

      const meta = document.createElement('span');
      meta.className = 'package-item-meta';
      meta.textContent = pkg.source || 'PyPI / Pyodide';

      info.append(name, meta);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-secondary btn-sm';
      removeBtn.textContent = 'Remove';
      removeBtn.disabled = !runtimeReady || isRunning || isPackageOpRunning;
      removeBtn.addEventListener('click', () => {
        isPackageOpRunning = true;
        updateActionButtons();
        postToWorker({ type: 'uninstall-package', packageName: pkg.name });
      });

      item.append(info, removeBtn);
      installedPackagesList.appendChild(item);
    }
  }
}

// Event wiring
btnRun.addEventListener('click', () => {
  void runActiveScript(false);
});

btnDebug.addEventListener('click', () => {
  void runActiveScript(true);
});

btnStop.addEventListener('click', () => {
  stopExecution();
});

btnStepOver.addEventListener('click', () => sendDebugCommand(1));
btnStepInto.addEventListener('click', () => sendDebugCommand(2));
btnStepOut.addEventListener('click', () => sendDebugCommand(3));
btnContinue.addEventListener('click', () => sendDebugCommand(4));
btnCloseDebug.addEventListener('click', () => {
  debugInspectorOpen = false;
  debugInspector.classList.add('hidden');
});

btnTheme.addEventListener('click', () => {
  const nextTheme: ThemeMode = state.settings.theme === 'dark' ? 'light' : 'dark';
  state.settings.theme = nextTheme;
  saveSettings(state.settings);
  applyTheme(nextTheme);
});

tabConsole.addEventListener('click', () => switchOutputTab('console'));
tabPlots.addEventListener('click', () => switchOutputTab('plots'));

btnClearConsole.addEventListener('click', () => {
  consoleOutput.innerHTML = '';
});

btnClearPlots.addEventListener('click', () => {
  clearPlots();
});

inputBar.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!inputMeta || !inputData) return;

  const value = consoleInputField.value;
  appendConsole('stdin', `${inputPromptLabel.textContent} ${value}\n`);

  const encoded = new TextEncoder().encode(value);
  const writeLen = Math.min(encoded.length, inputData.length);
  inputData.set(encoded.subarray(0, writeLen));
  Atomics.store(inputMeta, 1, writeLen);
  Atomics.store(inputMeta, 0, 1);
  Atomics.notify(inputMeta, 0, 1);

  hideInputBar();
});

btnNewFile.addEventListener('click', () => openFileModal('create'));
btnRenameFile.addEventListener('click', () => openFileModal('rename', state.activeFile));
btnResetWorkspace.addEventListener('click', () => resetModal.classList.remove('hidden'));
btnCloseResetModal.addEventListener('click', () => resetModal.classList.add('hidden'));
btnCancelResetModal.addEventListener('click', () => resetModal.classList.add('hidden'));
resetModal.addEventListener('click', (e) => {
  if (e.target === resetModal) resetModal.classList.add('hidden');
});
btnConfirmResetModal.addEventListener('click', () => {
  breakpointsByFile.clear();
  syncBreakpointsToSab();
  state.files = resetWorkspaceFiles();
  state.activeFile = 'main.py';
  switchActiveFile('main.py');
  syncFilesToWorker();
  resetModal.classList.add('hidden');
  appendConsole('system', '[System] Workspace restored to default starter script.\n');
});
btnCloseFileModal.addEventListener('click', closeFileModal);
btnCancelFileModal.addEventListener('click', closeFileModal);

fileModal.addEventListener('click', (e) => {
  if (e.target === fileModal) closeFileModal();
});

fileModalForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!fileModalMode) return;

  const candidate = fileNameInput.value.trim();
  const existing = state.files.map((f) => f.name);
  const currentName = fileModalMode.mode === 'rename' ? fileModalMode.targetName : undefined;
  const validationError = validateFilename(candidate, existing, currentName);

  if (validationError) {
    fileModalError.textContent = validationError;
    fileModalError.classList.remove('hidden');
    return;
  }

  if (fileModalMode.mode === 'create') {
    const template = candidate.toLowerCase().endsWith('.py')
      ? `# ${candidate}\n`
      : candidate.toLowerCase().endsWith('.json')
        ? '{\n  \n}\n'
        : '';
    state.files.push({ name: candidate, content: template });
    saveFiles(state.files, candidate);
    switchActiveFile(candidate);
  } else {
    const targetName = fileModalMode.targetName;
    const file = state.files.find((f) => f.name === targetName);
    if (file) {
      const movedBps = breakpointsByFile.get(targetName);
      if (movedBps) {
        breakpointsByFile.delete(targetName);
        if (candidate.toLowerCase().endsWith('.py')) {
          breakpointsByFile.set(candidate, movedBps);
        }
        syncBreakpointsToSab();
      }
      file.name = candidate;
      if (state.activeFile === currentName) {
        state.activeFile = candidate;
      }
      saveFiles(state.files, state.activeFile);
      switchActiveFile(candidate);
    }
  }

  syncFilesToWorker();
  closeFileModal();
});

btnUpload.addEventListener('click', () => {
  fileUploadInput.click();
});

fileUploadInput.addEventListener('change', async () => {
  const files = fileUploadInput.files;
  if (!files || files.length === 0) return;

  let lastLoaded: string | null = null;
  for (const file of Array.from(files)) {
    const baseName = file.name.split(/[\\/]/).pop() ?? file.name;
    const err = validateFilename(baseName, [], baseName);
    if (err) {
      appendConsole('stderr', `Skipped upload "${file.name}": ${err}\n`);
      continue;
    }

    const content = await file.text();
    const existing = state.files.find((f) => f.name === baseName);
    if (existing) {
      existing.content = content;
    } else {
      state.files.push({ name: baseName, content });
    }
    lastLoaded = baseName;
  }

  fileUploadInput.value = '';
  if (lastLoaded) {
    saveFiles(state.files, lastLoaded);
    switchActiveFile(lastLoaded);
    syncFilesToWorker();
  }
});

btnDownload.addEventListener('click', () => {
  const active = getActiveFile();
  const blob = new Blob([active.content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = active.name;
  a.click();
  URL.revokeObjectURL(url);
});

btnExportAll.addEventListener('click', () => {
  const blob = createZipBlob(state.files);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'python-workspace.zip';
  a.click();
  URL.revokeObjectURL(url);
});

// Package Manager events
btnPackages.addEventListener('click', () => {
  packageFeedback.classList.add('hidden');
  packagesModal.classList.remove('hidden');
  renderPackageLists();
  if (runtimeReady && !isRunning) {
    postToWorker({ type: 'list-packages' });
  }
  setTimeout(() => packageInput.focus(), 0);
});

btnClosePackages.addEventListener('click', () => {
  packagesModal.classList.add('hidden');
});

packagesModal.addEventListener('click', (e) => {
  if (e.target === packagesModal) {
    packagesModal.classList.add('hidden');
  }
});

toggleAutoReinstall.checked = state.settings.autoReinstallPackages;
toggleAutoReinstall.addEventListener('change', () => {
  state.settings.autoReinstallPackages = toggleAutoReinstall.checked;
  saveSettings(state.settings);
});

packageInstallForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!runtimeReady || isRunning || isPackageOpRunning) return;

  const spec = packageInput.value.trim();
  if (!spec) {
    showPackageFeedback(false, 'Enter a package name, wheel URL, or ./wheels/<file>.whl path.');
    return;
  }

  packageFeedback.classList.add('hidden');
  isPackageOpRunning = true;
  updateActionButtons();
  postToWorker({ type: 'install-package', packageSpec: spec });
});

btnRefreshPackages.addEventListener('click', () => {
  if (runtimeReady && !isRunning && !isPackageOpRunning) {
    postToWorker({ type: 'list-packages' });
  }
});

// Split pane resizer
function applySplitRatio(ratio: number): void {
  const clamped = Math.max(0.2, Math.min(0.8, ratio));
  paneEditor.style.flex = `0 0 ${(clamped * 100).toFixed(2)}%`;
}

let isResizing = false;
paneResizer.addEventListener('mousedown', () => {
  isResizing = true;
  paneResizer.classList.add('dragging');
  document.body.style.userSelect = 'none';
});

window.addEventListener('mousemove', (e) => {
  if (!isResizing) return;
  const rect = workspaceEl.getBoundingClientRect();
  if (rect.width <= 0) return;
  const ratio = (e.clientX - rect.left) / rect.width;
  const clamped = Math.max(0.2, Math.min(0.8, ratio));
  applySplitRatio(clamped);
  state.settings.splitRatio = clamped;
});

window.addEventListener('mouseup', () => {
  if (!isResizing) return;
  isResizing = false;
  paneResizer.classList.remove('dragging');
  document.body.style.userSelect = '';
  saveSettings(state.settings);
});

// Keyboard shortcuts: modals + step debugger
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!resetModal.classList.contains('hidden')) {
      resetModal.classList.add('hidden');
    } else if (!fileModal.classList.contains('hidden')) {
      closeFileModal();
    } else if (!packagesModal.classList.contains('hidden')) {
      packagesModal.classList.add('hidden');
    }
    return;
  }

  if (e.key === 'F9') {
    e.preventDefault();
    void runActiveScript(true);
    return;
  }

  if (isDebugPaused) {
    if (e.key === 'F10') {
      e.preventDefault();
      sendDebugCommand(1);
    } else if (e.key === 'F11') {
      e.preventDefault();
      sendDebugCommand(e.shiftKey ? 3 : 2);
    } else if (e.key === 'F8') {
      e.preventDefault();
      sendDebugCommand(4);
    }
  }
});

// Initialize UI & start Python worker
applyTheme(state.settings.theme);
applySplitRatio(state.settings.splitRatio);
updateCoiBadge();
renderFileTabs();
renderPackageLists();
spawnWorker();
