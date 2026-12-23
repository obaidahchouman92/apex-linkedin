import { inflateRawSync } from "node:zlib";

const MAX_BYTES = 50 * 1024 * 1024;
const FILE_LIST_END = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const LIST_ENTRY = 0x02014b50;
const FILE_HEADER = 0x04034b50;
const DEFLATED = 8;
/** Marks a value that is stored in another place, which only files over 4 GB need. */
const ELSEWHERE = 0xffffffff;

const damaged = () => new Error("The document is damaged");
const tooLarge = () => new Error("The document is too large when unpacked");

/**
 * A small DOCX can unpack to gigabytes, and it can lie about its size. So we unpack each part
 * ourselves and stop at the limit. Unusual files are refused, because the DOCX reader could
 * understand them in another way than we do.
 */
export function checkUnpackedSize(file: Uint8Array, max = MAX_BYTES): void {
  const zip = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
  const end = zip.lastIndexOf(FILE_LIST_END);
  if (end === -1 || end + 22 > zip.length) throw damaged();
  const start = zip.readUInt32LE(end + 16);
  const oneDisk = zip.readUInt32LE(end + 4) === 0;
  const count = zip.readUInt16LE(end + 10);
  if (!oneDisk || count === 0xffff || zip.readUInt16LE(end + 8) !== count || start + zip.readUInt32LE(end + 12) !== end) throw damaged();

  let left = max;
  let at = start;
  let found = 0;
  for (; at + 46 <= end && zip.readUInt32LE(at) === LIST_ENTRY; found += 1) {
    const packed = zip.readUInt32LE(at + 20);
    const claimed = zip.readUInt32LE(at + 24);
    const header = zip.readUInt32LE(at + 42);
    if (packed === ELSEWHERE || claimed === ELSEWHERE || header + 30 > start || zip.readUInt32LE(header) !== FILE_HEADER) throw damaged();
    if (claimed > left) throw tooLarge();
    const from = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
    if (from + packed > start) throw damaged();
    left -= zip.readUInt16LE(at + 10) === DEFLATED ? unpackedLength(zip.subarray(from, from + packed), left) : packed;
    if (left < 0) throw tooLarge();
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  if (at !== end || found !== count) throw damaged();
}

function unpackedLength(packed: Buffer, limit: number): number {
  try {
    return inflateRawSync(packed, { maxOutputLength: Math.max(1, limit) }).length;
  } catch (error) {
    throw (error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? tooLarge() : damaged();
  }
}
