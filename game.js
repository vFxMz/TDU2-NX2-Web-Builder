// What the port needs, how it is recognised, and how it is written to a folder.
import { blobSource, openGod, openIso, openStfs } from './xbox.js';

// SHA-256 of the one version the port was made for (disc + title update 2).
export const KNOWN = {
  'default.xex': '8db9b1aeacc2f6ed',
  'testdrive2_dll.xex': 'df867b4056cd9c1e',
  'default.xexp': '03057fac47abfbfa',
  'testdrive2_dll.xexp': '230b6204674990b5',
};
const REQUIRED = ['default.xex', 'testdrive2_dll.xex', 'bigfile0.big', 'bigfile1.big', 'bigfile2.big',
  'bigfile0.map', 'bigfile1.map', 'bigfile2.map'];
export const OUT = ['switch', 'TDU2-NX2'];
const CHUNK = 8 * 1024 * 1024;

export class Problem extends Error {
  constructor(code, detail = '') {
    super(code + (detail ? ': ' + detail : ''));
    this.code = code;
    this.detail = detail;
  }
}

async function digest(entry) {
  const hash = await crypto.subtle.digest('SHA-256', await entry.read(0, entry.size));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

async function matches(entry) {
  return (await digest(entry)) === KNOWN[entry.path.toLowerCase()];
}

// The files of a drop, folders included. `entries`: FileSystemEntry objects.
export async function dropped(entries, prefix = '') {
  const found = [];
  for (const entry of entries) {
    if (entry.isFile) {
      const blob = await new Promise((ok, fail) => entry.file(ok, fail));
      found.push({ path: prefix + entry.name, blob });
    } else {
      const reader = entry.createReader();
      // A folder comes in batches, until an empty one.
      for (;;) {
        const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail));
        if (!batch.length) break;
        found.push(...await dropped(batch, prefix + entry.name + '/'));
      }
    }
  }
  return found;
}

// `picked`: [{path, blob}] — one ISO, or the files of a folder (extracted disc or Games on Demand).
export async function openDisc(picked) {
  let files = null;
  const parts = picked.filter((f) => /(^|\/)data\d{4}$/i.test(f.path))
    .sort((a, b) => a.path.localeCompare(b.path));
  const xex = picked.find((f) => /(^|\/)default\.xex$/i.test(f.path));
  if (xex) {
    const root = xex.path.slice(0, -'default.xex'.length);
    files = picked.filter((f) => f.path.startsWith(root)).map((f) => {
      const source = blobSource(f.blob);
      return { path: f.path.slice(root.length), size: f.blob.size, read: source.read };
    });
  } else if (parts.length) {
    files = await openGod(parts.map((f) => blobSource(f.blob)));
  } else if (picked.length === 1) {
    files = await openIso(blobSource(picked[0].blob));
  }
  if (!files) throw new Problem('notADisc');
  files = files.filter((f) => !/^\$systemupdate\//i.test(f.path) && !/\.xexp$/i.test(f.path));
  const byName = new Map(files.map((f) => [f.path.toLowerCase(), f]));
  const missing = REQUIRED.filter((n) => !byName.has(n));
  if (missing.length) throw new Problem('notTdu2', missing.join(', '));
  for (const name of ['default.xex', 'testdrive2_dll.xex']) {
    if (!(await matches(byName.get(name)))) throw new Problem('otherVersion', name);
  }
  return files;
}

// Of the packages given, the two patches of title update 2.
export async function openUpdate(picked) {
  const found = new Map();
  let packages = 0;
  for (const f of picked) {
    const files = await openStfs(blobSource(f.blob));
    if (!files) continue;
    packages++;
    for (const entry of files) {
      const name = entry.path.toLowerCase();
      if (name.endsWith('.xexp') && KNOWN[name] && (await matches(entry))) found.set(name, entry);
    }
  }
  if (!packages) throw new Problem('notAnUpdate');
  if (found.size !== 2) throw new Problem('oldUpdate');
  return [
    { ...found.get('default.xexp'), path: 'Default.xexp' },
    { ...found.get('testdrive2_dll.xexp'), path: 'TestDrive2_DLL.xexp' },
  ];
}

// The port's own Switch button drawings (tasti/), copied next to the game. No game data.
export const BUTTONS = [
  '273461B7350F7F11.ovl',
  '2F3F5124F8B49A5D.ovl',
  '4900BA8DAC7313FF.ovl',
  '54DE3D59A51C3D41.ovl',
  '78886A75AECF80B0.ovl',
  '793E2D3C1BAD3F23.ovl',
  '7FDF6ABEF6340BB0.ovl',
  '8297ADDA554FABC6.ovl',
  'CFF63F85EA0D1D73.ovl',
  'D3AA100382950E52.ovl',
  'D95E09872C9BEBFB.ovl',
];

async function folder(root, parts) {
  let dir = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  return dir;
}

async function existingSize(dir, name) {
  try {
    return (await (await dir.getFileHandle(name)).getFile()).size;
  } catch {
    return -1;
  }
}

// Writes switch/TDU2-NX2/game and tasti (the button drawings, always replaced). No settings file
// is written: the program has its own profiles. A file of the game already there with the same
// size is kept, so an interrupted copy resumes.
export async function build(root, files, buttons, onProgress = () => {}, stop = () => false) {
  const total = files.reduce((n, f) => n + f.size, 0);
  let done = 0, kept = 0;
  const port = await folder(root, OUT);
  for (const file of files) {
    const parts = file.path.split('/');
    const name = parts.pop();
    const dir = await folder(port, ['game', ...parts]);
    if ((await existingSize(dir, name)) === file.size) {
      done += file.size;
      kept++;
      onProgress(done, total, file.path);
      continue;
    }
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    try {
      for (let at = 0; at < file.size; at += CHUNK) {
        if (stop()) throw new Problem('stopped');
        const data = await file.read(at, Math.min(CHUNK, file.size - at));
        await out.write(data);
        done += data.length;
        onProgress(done, total, file.path);
      }
      await out.close();
    } catch (error) {
      await out.abort().catch(() => {});
      throw error;
    }
  }
  const tasti = await folder(port, ['tasti']);
  for (const { name, data } of buttons) {
    const out = await (await tasti.getFileHandle(name, { create: true })).createWritable();
    await out.write(data);
    await out.close();
  }
  // An args.txt of the player's wins over the built-in profiles: left alone, but told.
  const hasArgs = (await existingSize(port, 'args.txt')) >= 0;
  return { files: files.length, kept, total, hasArgs };
}
