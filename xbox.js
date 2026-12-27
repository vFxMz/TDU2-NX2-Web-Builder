// Readers for the three forms a disc dump comes in, and for title update packages.
// A "source" is {size, read(offset, length) -> Promise<Uint8Array>}. No DOM here: the same
// file runs in the page and in Node (tests).

const MAGIC = 'MICROSOFT*XBOX*MEDIA';
const SECTOR = 2048;

const text = (b) => String.fromCharCode(...b);
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export const blobSource = (blob) => ({
  size: blob.size,
  read: async (offset, length) => new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()),
});

// A file inside another source, as one or more spans read through `map`.
const fileEntry = (path, size, read) => ({ path, size, read });

// XDVDFS. `base` is what to add to sector * 2048 to get the offset in the source.
async function readXdvdfs(source, base) {
  const descriptor = await source.read(base + 32 * SECTOR, 0x800);
  if (text(descriptor.subarray(0, 20)) !== MAGIC) return null;
  const d = view(descriptor);
  const files = [];
  async function directory(sector, size, prefix) {
    if (!size) return;
    if (size > 16 * 1024 * 1024) throw new Error('damaged');
    const table = await source.read(base + sector * SECTOR, size);
    const t = view(table);
    const seen = new Set();
    const pending = [0];
    while (pending.length) {
      const at = pending.pop();
      if (seen.has(at) || at + 14 > table.length) continue;
      seen.add(at);
      const left = t.getUint16(at, true);
      const right = t.getUint16(at + 2, true);
      if (left === 0xffff) continue;  // padding
      const start = t.getUint32(at + 4, true);
      const length = t.getUint32(at + 8, true);
      const attributes = table[at + 12];
      const name = text(table.subarray(at + 14, at + 14 + table[at + 13]));
      if (left) pending.push(left * 4);
      if (right) pending.push(right * 4);
      if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) continue;
      if (attributes & 0x10) {
        await directory(start, length, prefix + name + '/');
      } else {
        const from = base + start * SECTOR;
        files.push(fileEntry(prefix + name, length, (o, n) => source.read(from + o, n)));
      }
    }
  }
  await directory(d.getUint32(20, true), d.getUint32(24, true), '');
  return files;
}

// A disc image: the game partition starts at a different offset for each disc format.
export async function openIso(source) {
  for (const partition of [0, 0xfd90000, 0x2080000, 0x18300000]) {
    if (partition + 0x10800 > source.size) continue;
    const files = await readXdvdfs(source, partition);
    if (files) return files;
  }
  return null;
}

// Games on Demand: Data0000, Data0001... Each is a 4 KB table, then groups of a 4 KB table and
// 204 blocks of data. Without the tables they are the game partition again.
export function godSource(parts) {
  const GROUP = 0xcc000, PER_FILE = 203 * GROUP;
  const size = PER_FILE * parts.length;
  return {
    size,
    async read(offset, length) {
      const out = new Uint8Array(length);
      let done = 0;
      while (done < length) {
        const at = offset + done;
        const part = parts[Math.floor(at / PER_FILE)];
        if (!part) break;
        const inFile = at % PER_FILE;
        const inGroup = inFile % GROUP;
        const n = Math.min(length - done, GROUP - inGroup);
        const physical = 0x1000 + Math.floor(inFile / GROUP) * (GROUP + 0x1000) + 0x1000 + inGroup;
        out.set(await part.read(physical, n), done);
        done += n;
      }
      return out;
    },
  };
}

export async function openGod(parts) {
  const data = godSource(parts);
  // The volume descriptor is sector 32; some packages leave the first 32 sectors out.
  return (await readXdvdfs(data, 0)) ?? (await readXdvdfs(data, -32 * SECTOR));
}

// STFS (CON, LIVE, PIRS): the title update packages.
export async function openStfs(source) {
  if (source.size < 0xa000) return null;
  const head = await source.read(0, 0x400);
  if (!['CON ', 'LIVE', 'PIRS'].includes(text(head.subarray(0, 4)))) return null;
  const h = view(head);
  const perTable = head[0x37b] & 1 ? 1 : 2;
  const tables = h.getUint16(0x37c, true);
  const first = head[0x37e] | (head[0x37f] << 8) | (head[0x380] << 16);
  const base = Math.ceil(h.getUint32(0x340) / 0x1000) * 0x1000;
  const backing = (b) => {
    let block = b, step = 170;
    for (let level = 0; level < 3; level++) {
      block += Math.floor((b + step) / step) * perTable;
      if (b < step) break;
      step *= 170;
    }
    return block;
  };
  const block = (b) => source.read(base + backing(b) * 0x1000, 0x1000);
  const files = [];
  for (let i = 0; i < tables; i++) {
    const data = await block(first + i);
    for (let k = 0; k + 0x40 <= data.length; k += 0x40) {
      const e = data.subarray(k, k + 0x40);
      const flags = e[0x28];
      if (!(flags & 0x3f) || flags & 0x80) continue;
      const name = text(e.subarray(0, flags & 0x3f));
      const size = view(e).getUint32(0x34);
      let b = e[0x2f] | (e[0x30] << 8) | (e[0x31] << 16);
      const contiguous = !!(flags & 0x40);
      files.push(fileEntry(name, size, async (offset, length) => {
        // Update files are stored in one run; anything else is refused, not guessed.
        if (!contiguous) throw new Error('fragmented package: ' + name);
        const out = new Uint8Array(length);
        let done = 0;
        while (done < length) {
          const at = offset + done;
          const part = await block(b + Math.floor(at / 0x1000));
          const n = Math.min(length - done, 0x1000 - (at % 0x1000));
          out.set(part.subarray(at % 0x1000, (at % 0x1000) + n), done);
          done += n;
        }
        return out;
      }));
    }
  }
  return files;
}
