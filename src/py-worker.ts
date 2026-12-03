/// <reference lib="webworker" />

export type RuntimeStatus =
  | 'Loading Python 3.14 runtime...'
  | 'Installing packages...'
  | 'Ready'
  | 'Running'
  | 'Error';

export interface WorkspaceFilePayload {
  name: string;
  content: string;
}

export interface InstalledPackageInfo {
  name: string;
  version: string;
  source: string;
}

export type WorkerInboundMessage =
  | {
      type: 'init';
      baseUrl: string;
      files: WorkspaceFilePayload[];
      autoInstallPackages: string[];
      interruptSab?: SharedArrayBuffer;
      inputSab?: SharedArrayBuffer;
    }
  | {
      type: 'run';
      activeFile: string;
      code: string;
      files: WorkspaceFilePayload[];
    }
  | {
      type: 'sync-files';
      files: WorkspaceFilePayload[];
    }
  | {
      type: 'install-package';
      packageSpec: string;
    }
  | {
      type: 'uninstall-package';
      packageName: string;
    }
  | {
      type: 'list-packages';
    };

export type WorkerOutboundMessage =
  | { type: 'status'; status: RuntimeStatus }
  | { type: 'ready'; pythonVersion: string; crossOriginIsolated: boolean }
  | { type: 'stdout'; text: string }
  | { type: 'stderr'; text: string }
  | { type: 'system'; text: string }
  | { type: 'plot'; dataUrl: string }
  | { type: 'input-request'; prompt: string }
  | { type: 'run-complete'; ok: boolean }
  | { type: 'package-op-result'; ok: boolean; action: 'install' | 'uninstall'; target: string; message: string }
  | { type: 'packages-updated'; packages: InstalledPackageInfo[] }
  | { type: 'error'; message: string };

interface PyodideInstance {
  version: string;
  FS: {
    mkdirTree(path: string): void;
    chdir(path: string): void;
    writeFile(path: string, data: Uint8Array): void;
    unlink(path: string): void;
  };
  globals: {
    set(name: string, value: unknown): void;
    get(name: string): unknown;
  };
  setStdout(options: { write: (buf: Uint8Array) => number }): void;
  setStderr(options: { write: (buf: Uint8Array) => number }): void;
  setInterruptBuffer(buffer: Uint8Array): void;
  loadPackage(names: string | string[], options?: { messageCallback?: (msg: string) => void; errorCallback?: (msg: string) => void }): Promise<void>;
  loadPackagesFromImports(code: string, options?: { messageCallback?: (msg: string) => void; errorCallback?: (msg: string) => void }): Promise<void>;
  runPython(code: string): unknown;
  runPythonAsync(code: string): Promise<unknown>;
}

interface PyodideModule {
  loadPyodide(options: {
    indexURL: string;
    stdout?: (text: string) => void;
    stderr?: (text: string) => void;
  }): Promise<PyodideInstance>;
}

const PYODIDE_MJS_URL = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs';
const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';

let pyodide: PyodideInstance | null = null;
let workerBaseUrl = self.location.href;
let interruptView: Uint8Array | null = null;
let inputMeta: Int32Array | null = null;
let inputData: Uint8Array | null = null;
let micropipReady = false;
const syncedFilenames = new Set<string>();

function post(msg: WorkerOutboundMessage): void {
  self.postMessage(msg);
}

function setStatus(status: RuntimeStatus): void {
  post({ type: 'status', status });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadPyodideWithRetry(): Promise<PyodideInstance> {
  const maxAttempts = 3;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const pyodideModule = (await import(
        /* @vite-ignore */ PYODIDE_MJS_URL
      )) as PyodideModule;

      const instance = await pyodideModule.loadPyodide({
        indexURL: PYODIDE_INDEX_URL,
        stdout: (text: string) => post({ type: 'stdout', text: `${text}\n` }),
        stderr: (text: string) => post({ type: 'stderr', text: `${text}\n` }),
      });

      return instance;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const delayMs = 1000 * Math.pow(2, attempt - 1);
        post({
          type: 'system',
          text: `CDN load attempt ${attempt}/${maxAttempts} failed (${err instanceof Error ? err.message : String(err)}). Retrying in ${delayMs / 1000}s...\n`,
        });
        await sleep(delayMs);
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to load Pyodide after ${maxAttempts} attempts`);
}

function configureStreamingStdio(instance: PyodideInstance): void {
  const stdoutDecoder = new TextDecoder('utf-8');
  const stderrDecoder = new TextDecoder('utf-8');

  const decodeChunk = (decoder: TextDecoder, buf: Uint8Array): string => {
    // TextDecoder rejects views backed directly by a SharedArrayBuffer
    const view =
      typeof SharedArrayBuffer !== 'undefined' && buf.buffer instanceof SharedArrayBuffer
        ? new Uint8Array(buf)
        : buf;
    return decoder.decode(view, { stream: true });
  };

  instance.setStdout({
    write: (buf: Uint8Array) => {
      const text = decodeChunk(stdoutDecoder, buf);
      if (text) {
        post({ type: 'stdout', text });
      }
      return buf.length;
    },
  });

  instance.setStderr({
    write: (buf: Uint8Array) => {
      const text = decodeChunk(stderrDecoder, buf);
      if (text) {
        post({ type: 'stderr', text });
      }
      return buf.length;
    },
  });
}

function syncWorkspaceFiles(files: WorkspaceFilePayload[]): void {
  if (!pyodide) return;

  const encoder = new TextEncoder();
  pyodide.FS.mkdirTree('/home/pyodide');
  pyodide.FS.chdir('/home/pyodide');

  const currentNames = new Set(files.map((f) => f.name));

  for (const oldName of Array.from(syncedFilenames)) {
    if (!currentNames.has(oldName)) {
      try {
        pyodide.FS.unlink(`/home/pyodide/${oldName}`);
      } catch {
        // Ignore missing files
      }
      syncedFilenames.delete(oldName);
    }
  }

  for (const file of files) {
    pyodide.FS.writeFile(`/home/pyodide/${file.name}`, encoder.encode(file.content));
    syncedFilenames.add(file.name);
  }

  pyodide.runPython(`
import importlib, os, sys
if "/home/pyodide" not in sys.path:
    sys.path.insert(0, "/home/pyodide")
os.chdir("/home/pyodide")
importlib.invalidate_caches()
for _mod_name, _mod_obj in list(sys.modules.items()):
    _mod_file = getattr(_mod_obj, "__file__", None)
    if isinstance(_mod_file, str) and _mod_file.startswith("/home/pyodide/"):
        sys.modules.pop(_mod_name, None)
`);
}

function setupPythonEnvironment(instance: PyodideInstance): void {
  const coiActive = Boolean(self.crossOriginIsolated && interruptView && inputMeta && inputData);

  if (coiActive && interruptView) {
    instance.setInterruptBuffer(interruptView);
  }

  instance.globals.set('_ide_emit_plot', (dataUrl: string) => {
    post({ type: 'plot', dataUrl });
  });

  instance.globals.set('_ide_blocking_input', (promptText: string) => {
    if (!coiActive || !inputMeta || !inputData) {
      return { interrupted: false, unsupported: true, value: '' };
    }

    Atomics.store(inputMeta, 0, 0);
    post({ type: 'input-request', prompt: promptText });
    Atomics.wait(inputMeta, 0, 0);

    const status = Atomics.load(inputMeta, 0);
    if (status === 2) {
      Atomics.store(inputMeta, 0, 0);
      return { interrupted: true, unsupported: false, value: '' };
    }

    const byteLen = Atomics.load(inputMeta, 1);
    const copied = new Uint8Array(byteLen);
    copied.set(inputData.subarray(0, byteLen));
    Atomics.store(inputMeta, 0, 0);

    const value = new TextDecoder().decode(copied);
    return { interrupted: false, unsupported: false, value };
  });

  instance.runPython(`
import builtins
import os
import sys
import importlib.util

os.environ["MPLBACKEND"] = "Agg"
if "/home/pyodide" not in sys.path:
    sys.path.insert(0, "/home/pyodide")

_IDE_COI_ACTIVE = ${coiActive ? 'True' : 'False'}

def _ide_input(prompt=""):
    prompt_str = "" if prompt is None else str(prompt)
    if not _IDE_COI_ACTIVE:
        raise RuntimeError(
            "Synchronous input() requires Cross-Origin Isolation; reload the page once service worker activates or avoid blocking input()."
        )
    try:
        sys.stdout.flush()
    except Exception:
        pass
    res = _ide_blocking_input(prompt_str)
    if res.interrupted:
        raise KeyboardInterrupt()
    if res.unsupported:
        raise RuntimeError(
            "Synchronous input() requires Cross-Origin Isolation; reload the page once service worker activates or avoid blocking input()."
        )
    return res.value

builtins.input = _ide_input

def _ide_ensure_matplotlib_patched():
    try:
        if importlib.util.find_spec("matplotlib") is None:
            return
        if importlib.util.find_spec("matplotlib.pyplot") is None:
            return
    except (ModuleNotFoundError, ImportError, ValueError):
        return
    import matplotlib
    matplotlib.use("Agg", force=True)
    import matplotlib.pyplot as plt
    if getattr(plt.show, "_ide_patched", False):
        return

    def _ide_show(*args, **kwargs):
        import io
        import base64
        for fig_num in plt.get_fignums():
            fig = plt.figure(fig_num)
            buf = io.BytesIO()
            fig.savefig(buf, format="png", dpi=150, bbox_inches="tight")
            buf.seek(0)
            encoded = base64.b64encode(buf.read()).decode("ascii")
            _ide_emit_plot("data:image/png;base64," + encoded)
            plt.close(fig)

    _ide_show._ide_patched = True
    plt.show = _ide_show
`);
}

async function ensureMicropip(verbose = true): Promise<void> {
  if (!pyodide || micropipReady) return;
  await pyodide.loadPackage(
    'micropip',
    verbose
      ? {
          messageCallback: (msg: string) => post({ type: 'system', text: `${msg}\n` }),
          errorCallback: (msg: string) => post({ type: 'stderr', text: `${msg}\n` }),
        }
      : undefined
  );
  micropipReady = true;
}

function resolvePackageSpec(rawSpec: string): string {
  const trimmed = rawSpec.trim();
  if (
    trimmed.startsWith('./') ||
    trimmed.startsWith('../') ||
    trimmed.startsWith('/') ||
    trimmed.endsWith('.whl')
  ) {
    if (!/^https?:\/\//i.test(trimmed)) {
      return new URL(trimmed, workerBaseUrl).href;
    }
  }
  return trimmed;
}

async function getInstalledPackages(verbose = false): Promise<InstalledPackageInfo[]> {
  if (!pyodide) return [];
  await ensureMicropip(verbose);
  const jsonStr = (await pyodide.runPythonAsync(`
import json
import micropip

_pkgs = micropip.list()
_out = []
for _name, _meta in _pkgs.items():
    _out.append({
        "name": str(getattr(_meta, "name", _name)),
        "version": str(getattr(_meta, "version", "")),
        "source": str(getattr(_meta, "source", "")),
    })
_out.sort(key=lambda item: item["name"].lower())
json.dumps(_out)
`)) as string;

  return JSON.parse(jsonStr) as InstalledPackageInfo[];
}

async function installPackage(rawSpec: string, silentStatus = false): Promise<{ ok: boolean; message: string }> {
  if (!pyodide) {
    return { ok: false, message: 'Python runtime is not initialized.' };
  }

  const trimmed = rawSpec.trim();
  if (!trimmed) {
    return { ok: false, message: 'Package specification cannot be empty.' };
  }

  const resolved = resolvePackageSpec(trimmed);
  if (!silentStatus) {
    setStatus('Installing packages...');
  }
  post({ type: 'system', text: `Installing "${trimmed}"...\n` });

  try {
    await ensureMicropip();
    pyodide.globals.set('_ide_pkg_spec', resolved);
    await pyodide.runPythonAsync(`
import importlib
import micropip

await micropip.install(_ide_pkg_spec)
importlib.invalidate_caches()
_ide_ensure_matplotlib_patched()
`);
    post({ type: 'system', text: `Successfully installed "${trimmed}".\n` });
    const packages = await getInstalledPackages();
    post({ type: 'packages-updated', packages });
    return { ok: true, message: `Installed "${trimmed}".` };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    post({ type: 'stderr', text: `Package install failed for "${trimmed}": ${errMsg}\n` });
    return { ok: false, message: errMsg };
  } finally {
    if (!silentStatus) {
      setStatus('Ready');
    }
  }
}

async function uninstallPackage(packageName: string): Promise<{ ok: boolean; message: string }> {
  if (!pyodide) {
    return { ok: false, message: 'Python runtime is not initialized.' };
  }

  const trimmed = packageName.trim();
  if (!trimmed) {
    return { ok: false, message: 'Package name cannot be empty.' };
  }

  setStatus('Installing packages...');
  post({ type: 'system', text: `Removing "${trimmed}"...\n` });

  try {
    await ensureMicropip();
    pyodide.globals.set('_ide_pkg_name', trimmed);
    await pyodide.runPythonAsync(`
import importlib
import micropip
import sys

micropip.uninstall(_ide_pkg_name)
_norm = _ide_pkg_name.replace("-", "_").lower()
for _m in list(sys.modules.keys()):
    if _m.lower() == _norm or _m.lower().startswith(_norm + "."):
        sys.modules.pop(_m, None)
importlib.invalidate_caches()
`);
    post({ type: 'system', text: `Removed "${trimmed}".\n` });
    const packages = await getInstalledPackages();
    post({ type: 'packages-updated', packages });
    return { ok: true, message: `Removed "${trimmed}".` };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    post({ type: 'stderr', text: `Failed to remove "${trimmed}": ${errMsg}\n` });
    return { ok: false, message: errMsg };
  } finally {
    setStatus('Ready');
  }
}

async function handleInit(msg: Extract<WorkerInboundMessage, { type: 'init' }>): Promise<void> {
  workerBaseUrl = msg.baseUrl;

  if (msg.interruptSab && msg.inputSab) {
    interruptView = new Uint8Array(msg.interruptSab);
    inputMeta = new Int32Array(msg.inputSab, 0, 2);
    inputData = new Uint8Array(msg.inputSab, 8);
  }

  setStatus('Loading Python 3.14 runtime...');
  try {
    const instance = await loadPyodideWithRetry();
    pyodide = instance;
    configureStreamingStdio(instance);
    setupPythonEnvironment(instance);
    syncWorkspaceFiles(msg.files);

    const pythonVersion = String(
      instance.runPython('import sys; sys.version.split()[0]')
    );

    if (msg.autoInstallPackages.length > 0) {
      setStatus('Installing packages...');
      for (const pkg of msg.autoInstallPackages) {
        await installPackage(pkg, true);
      }
    }

    setStatus('Ready');
    post({
      type: 'ready',
      pythonVersion,
      crossOriginIsolated: Boolean(self.crossOriginIsolated),
    });
  } catch (err) {
    setStatus('Error');
    post({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

async function handleRun(msg: Extract<WorkerInboundMessage, { type: 'run' }>): Promise<void> {
  if (!pyodide) {
    post({ type: 'stderr', text: 'Python runtime is not ready yet.\n' });
    post({ type: 'run-complete', ok: false });
    return;
  }

  if (interruptView) {
    Atomics.store(interruptView, 0, 0);
  }
  if (inputMeta) {
    Atomics.store(inputMeta, 0, 0);
  }

  let runOk = true;
  let exceptionReported = false;
  try {
    syncWorkspaceFiles(msg.files);

    let announcedPkgInstall = false;
    const loadOpts = {
      messageCallback: (text: string) => {
        if (!announcedPkgInstall) {
          announcedPkgInstall = true;
          setStatus('Installing packages...');
        }
        post({ type: 'system', text: `${text}\n` });
      },
      errorCallback: (text: string) => {
        post({ type: 'stderr', text: `${text}\n` });
      },
    };

    await pyodide.loadPackagesFromImports(msg.code, loadOpts);

    // Also auto-detect imports inside secondary .py files in the workspace
    for (const file of msg.files) {
      if (file.name !== msg.activeFile && file.name.toLowerCase().endsWith('.py')) {
        try {
          await pyodide.loadPackagesFromImports(file.content, loadOpts);
        } catch {
          // Ignore syntax errors in non-active helper files during auto-detection
        }
      }
    }

    setStatus('Running');
    pyodide.globals.set('_ide_user_code', msg.code);
    pyodide.globals.set('_ide_user_filename', `/home/pyodide/${msg.activeFile}`);
    pyodide.globals.set('_ide_mark_exception_reported', () => {
      exceptionReported = true;
    });

    await pyodide.runPythonAsync(`
import sys
import traceback

_run_globals = {
    "__name__": "__main__",
    "__file__": _ide_user_filename,
    "__builtins__": __builtins__,
}

try:
    _ide_ensure_matplotlib_patched()
    _compiled = compile(_ide_user_code, _ide_user_filename, "exec")
    exec(_compiled, _run_globals)
except KeyboardInterrupt:
    print("\\nKeyboardInterrupt: execution stopped by user.", file=sys.stderr, flush=True)
    _ide_mark_exception_reported()
    raise
except BaseException:
    traceback.print_exc()
    _ide_mark_exception_reported()
    raise
finally:
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:
        pass
`);
  } catch (err) {
    runOk = false;
    if (!exceptionReported) {
      const errText = err instanceof Error ? err.message : String(err);
      post({ type: 'stderr', text: `${errText}\n` });
    }
  } finally {
    if (interruptView) {
      Atomics.store(interruptView, 0, 0);
    }
    setStatus('Ready');
    post({ type: 'run-complete', ok: runOk });
  }
}

self.addEventListener('message', (event: MessageEvent<WorkerInboundMessage>) => {
  const msg = event.data;
  void (async () => {
    switch (msg.type) {
      case 'init':
        await handleInit(msg);
        break;
      case 'sync-files':
        syncWorkspaceFiles(msg.files);
        break;
      case 'run':
        await handleRun(msg);
        break;
      case 'install-package': {
        const res = await installPackage(msg.packageSpec);
        post({
          type: 'package-op-result',
          ok: res.ok,
          action: 'install',
          target: msg.packageSpec,
          message: res.message,
        });
        break;
      }
      case 'uninstall-package': {
        const res = await uninstallPackage(msg.packageName);
        post({
          type: 'package-op-result',
          ok: res.ok,
          action: 'uninstall',
          target: msg.packageName,
          message: res.message,
        });
        break;
      }
      case 'list-packages': {
        try {
          const packages = await getInstalledPackages();
          post({ type: 'packages-updated', packages });
        } catch (err) {
          post({
            type: 'stderr',
            text: `Failed to list packages: ${err instanceof Error ? err.message : String(err)}\n`,
          });
        }
        break;
      }
    }
  })();
});
