// Minimal ZIP writer (stored, no compression: JPEGs are already compressed).
const TABLE = new Uint32Array(256).map((_, i) => {
  for (let k = 0; k < 8; k++) i = i & 1 ? 0xEDB88320 ^ (i >>> 1) : i >>> 1;
  return i;
});
const crc32 = bytes => {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
};
const record = (sig, len) => {
  const v = new DataView(new ArrayBuffer(len));
  v.setUint32(0, sig, true);
  return v;
};

/** files: [{path, blob}] -> Blob */
export async function zip(files) {
  const body = [], index = [], d = new Date();
  const time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
  const date = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
  let offset = 0, indexSize = 0;
  for (const { path, blob } of files) {
    const name = new TextEncoder().encode(path);
    const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    const head = record(0x04034b50, 30), entry = record(0x02014b50, 46);
    for (const [v, o] of [[head, 4], [entry, 6]]) {
      v.setUint16(o, 20, true);
      v.setUint16(o + 2, 2048, true);
      v.setUint16(o + 6, time, true);
      v.setUint16(o + 8, date, true);
      v.setUint32(o + 10, crc, true);
      v.setUint32(o + 14, blob.size, true);
      v.setUint32(o + 18, blob.size, true);
      v.setUint16(o + 22, name.length, true);
    }
    entry.setUint16(4, 20, true);
    entry.setUint32(42, offset, true);
    body.push(head.buffer, name, blob);
    index.push(entry.buffer, name);
    offset += 30 + name.length + blob.size;
    indexSize += 46 + name.length;
  }
  const end = record(0x06054b50, 22);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, indexSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...body, ...index, end.buffer], { type: 'application/zip' });
}
