export interface WorkspaceFile {
  name: string;
  content: string;
}

export type ThemeMode = 'dark' | 'light';

export interface AppSettings {
  theme: ThemeMode;
  autoReinstallPackages: boolean;
  splitRatio: number;
}

export interface WorkspaceState {
  files: WorkspaceFile[];
  activeFile: string;
  customPackages: string[];
  settings: AppSettings;
}

export const ALLOWED_EXTENSIONS = ['.py', '.txt', '.csv', '.json'] as const;

const STORAGE_KEYS = {
  files: 'pyide_workspace_files_v1',
  activeFile: 'pyide_active_file_v1',
  customPackages: 'pyide_custom_packages_v1',
  settings: 'pyide_settings_v1',
} as const;

export const LEGACY_DEFAULT_SCRIPTS: readonly string[] = [
  `import sys
import time

print("Welcome to Python Script IDE (Pyodide 314.0.8)")
print(f"Python version: {sys.version.split()[0]}")
print("-" * 44)

# Output streams live during execution:
for step in range(1, 4):
    print(f"Step {step}/3 running...", flush=True)
    time.sleep(0.15)

print("\\nTips:")
print("• Create additional .py/.txt/.csv/.json tabs and import them directly.")
print("• Import built-in packages like numpy, pandas, or matplotlib on demand.")
print("• Install PyPI packages or ./wheels/*.whl files from the Packages panel.")
`,
  `import sys
import time

# ============================================================
#   Welcome to Mr Hu's Python IDE — Bigger on the Inside!
#   Tip: Click "Debug" to step through this script line by line!
# ============================================================

teacher = "Mr Hu"
gallifrey_year = 2026
sonic_charge = 98

def tardis_boot(pilot, charge):
    status = "Wibbly-wobbly, timey-wimey"
    charge += 2
    return f"[{pilot}'s TARDIS] {status}... Sonic Screwdriver at {charge}%!"

print(f"Python {sys.version.split()[0]} online — Allons-y!")
print("-" * 52)

for pulse in range(1, 4):
    print(f"Vworp... vworp... materializing ({pulse}/3)", flush=True)
    time.sleep(0.15)

message = tardis_boot(teacher, sonic_charge)
print("\\n" + message)

# Secret Easter Egg for curious students:
tardis = r"""
         ___
        |===|
     ___|___|___
    |  POLICE   |
    |=== BOX ===|
    | [ ] | [ ] |   "Wait... you're Mr Hu?"
    | [ ] | [ ] |   "Just Mr Hu. (No, not *that* Doctor...
    |  _  |  _  |    unless you forget your indentation!)"
    | |_| | |_| |
    |_____|_____|
"""
print(tardis)
print("Try clicking 'Debug' above to watch variables change step-by-step!")
`,
];

export const DEFAULT_MAIN_PY = `import sys
import time

# Welcome to Mr Hu's Python IDE (Type 40 — slightly bigger on the inside)
teacher = "Mr Hu"
student = "Guest"  # Try changing this to "Doctor"

def welcome(name, instructor):
    if name.strip().lower() in ("doctor", "who", "the doctor"):
        return f"Nice try — there is only one {instructor} in this classroom. Allons-y!"
    return f"Hello {name}! Welcome to {instructor}'s Python class."

print(f"Python {sys.version.split()[0]} ready.")
print("-" * 40)

for step in range(1, 4):
    print(f"Boot check {step}/3...", flush=True)
    time.sleep(0.15)

print("\\n" + welcome(student, teacher))
print("Tip: Click 'Debug' to step through this code line by line.")
`;

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  autoReinstallPackages: true,
  splitRatio: 0.54,
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`Failed to save ${key} to localStorage:`, err);
  }
}

export function hasAllowedExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function validateFilename(
  rawName: string,
  existingNames: string[],
  currentName?: string
): string | null {
  const name = rawName.trim();
  if (!name) {
    return 'Filename cannot be empty.';
  }
  if (name.includes('/') || name.includes('\\') || name.includes('..')) {
    return 'Filename cannot contain path separators or "..".';
  }
  if (/[\x00-\x1f<>:"|?*]/.test(name)) {
    return 'Filename contains invalid characters.';
  }
  if (!hasAllowedExtension(name)) {
    return `File extension must be one of: ${ALLOWED_EXTENSIONS.join(', ')}`;
  }
  if (name !== currentName && existingNames.includes(name)) {
    return `A file named "${name}" already exists.`;
  }
  return null;
}

export function loadWorkspaceState(): WorkspaceState {
  const rawFiles = safeReadJson<unknown>(STORAGE_KEYS.files, null);
  let files: WorkspaceFile[] = [];

  if (Array.isArray(rawFiles)) {
    files = rawFiles.filter(
      (item): item is WorkspaceFile =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as WorkspaceFile).name === 'string' &&
        typeof (item as WorkspaceFile).content === 'string' &&
        (item as WorkspaceFile).name.trim().length > 0
    );
  }

  if (files.length === 0) {
    files = [{ name: 'main.py', content: DEFAULT_MAIN_PY }];
  } else {
    const mainFile = files.find((f) => f.name === 'main.py');
    if (mainFile && LEGACY_DEFAULT_SCRIPTS.includes(mainFile.content)) {
      mainFile.content = DEFAULT_MAIN_PY;
    }
  }

  const savedActive = window.localStorage.getItem(STORAGE_KEYS.activeFile);
  const activeFile =
    savedActive && files.some((f) => f.name === savedActive)
      ? savedActive
      : files[0].name;

  const rawPackages = safeReadJson<unknown>(STORAGE_KEYS.customPackages, []);
  const customPackages = Array.isArray(rawPackages)
    ? Array.from(
        new Set(
          rawPackages.filter(
            (p): p is string => typeof p === 'string' && p.trim().length > 0
          )
        )
      )
    : [];

  const rawSettings = safeReadJson<Partial<AppSettings>>(STORAGE_KEYS.settings, {});
  const settings: AppSettings = {
    theme: rawSettings.theme === 'light' ? 'light' : 'dark',
    autoReinstallPackages:
      typeof rawSettings.autoReinstallPackages === 'boolean'
        ? rawSettings.autoReinstallPackages
        : DEFAULT_SETTINGS.autoReinstallPackages,
    splitRatio:
      typeof rawSettings.splitRatio === 'number' &&
      rawSettings.splitRatio >= 0.2 &&
      rawSettings.splitRatio <= 0.8
        ? rawSettings.splitRatio
        : DEFAULT_SETTINGS.splitRatio,
  };

  return {
    files,
    activeFile,
    customPackages,
    settings,
  };
}

export function saveFiles(files: WorkspaceFile[], activeFile: string): void {
  safeWriteJson(STORAGE_KEYS.files, files);
  try {
    window.localStorage.setItem(STORAGE_KEYS.activeFile, activeFile);
  } catch {
    // Ignore quota errors
  }
}

export function saveCustomPackages(packages: string[]): void {
  safeWriteJson(STORAGE_KEYS.customPackages, packages);
}

export function saveSettings(settings: AppSettings): void {
  safeWriteJson(STORAGE_KEYS.settings, settings);
}

export function resetWorkspaceFiles(): WorkspaceFile[] {
  const files: WorkspaceFile[] = [{ name: 'main.py', content: DEFAULT_MAIN_PY }];
  saveFiles(files, 'main.py');
  return files;
}

// Precomputed CRC32 table for lightweight store-mode ZIP exports
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function createZipBlob(files: WorkspaceFile[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const dataBytes = encoder.encode(file.content);
    const checksum = crc32(dataBytes);

    // Local File Header (30 bytes + filename)
    const localHeader = new ArrayBuffer(30);
    const lv = new DataView(localHeader);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // store compression
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);

    const localHeaderBytes = new Uint8Array(localHeader);
    localParts.push(localHeaderBytes, nameBytes, dataBytes);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new ArrayBuffer(46);
    const cv = new DataView(centralHeader);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);

    const centralHeaderBytes = new Uint8Array(centralHeader);
    centralParts.push(centralHeaderBytes, nameBytes);

    offset += localHeaderBytes.length + nameBytes.length + dataBytes.length;
  }

  const centralDirSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralDirSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => u as Uint8Array<ArrayBuffer>),
    ...centralParts.map((u) => u as Uint8Array<ArrayBuffer>),
    new Uint8Array(eocd),
  ];
  return new Blob(blobParts, { type: 'application/zip' });
}
