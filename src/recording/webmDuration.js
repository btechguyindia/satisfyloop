// Patch MediaRecorder WebM files with a real Duration element.
// Chrome writes WebM with an unknown Segment size and usually omits Duration,
// which makes some uploaders treat the file as invalid/shortened.
// Only the header (first 128 KB) is read; the media body is attached by
// zero-copy Blob.slice so 60s 1080x1920 recordings never need a full copy.

const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;
const DEFAULT_TIMECODE_SCALE = 1_000_000;
const HEAD_BYTES = 128 * 1024;

function readVint(bytes, pos, keepMarker) {
  if (pos < 0 || pos >= bytes.length) throw new Error('EBML read out of range');
  const first = bytes[pos];
  let len = 1;
  while (len < 8 && !(first & (0x100 >> len))) len += 1;
  if (pos + len > bytes.length) throw new Error('Truncated EBML value');

  let value = keepMarker ? first : first & (0xff >> len);
  for (let i = 1; i < len; i += 1) value = value * 256 + bytes[pos + i];
  const unknown = !keepMarker && value === 2 ** (7 * len) - 1;
  return { value, len, unknown };
}

function readUint(bytes, pos, size) {
  let value = 0;
  for (let i = 0; i < size; i += 1) value = value * 256 + bytes[pos + i];
  return value;
}

function readFloat(bytes, pos, size) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + pos, size);
  if (size === 4) return view.getFloat32(0, false);
  if (size === 8) return view.getFloat64(0, false);
  return null;
}

function writeFloat(bytes, pos, size, value) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + pos, size);
  if (size === 4) view.setFloat32(0, value, false);
  else view.setFloat64(0, value, false);
}

function encodeVint(value, minLen = 1) {
  let len = Math.max(1, minLen);
  while (len < 8 && value > 2 ** (7 * len) - 2) len += 1;
  const bytes = new Uint8Array(len);
  let remaining = Math.max(0, Math.round(value));
  for (let i = len - 1; i >= 0; i -= 1) {
    bytes[i] = remaining % 256;
    remaining = Math.floor(remaining / 256);
  }
  const marker = 1 << (8 - len);
  bytes[0] = (bytes[0] & (0xff >> len)) | marker;
  return bytes;
}

function parseChildren(bytes, start, end) {
  const children = [];
  let pos = start;
  while (pos + 2 <= end) {
    const id = readVint(bytes, pos, true);
    const size = readVint(bytes, pos + id.len, false);
    const sizePos = pos + id.len;
    const dataPos = sizePos + size.len;
    const dataEnd = size.unknown ? end : Math.min(end, dataPos + size.value);
    if (dataEnd < dataPos || dataEnd > end) break;
    children.push({
      id: id.value,
      pos,
      sizePos,
      sizeLen: size.len,
      size: size.value,
      unknown: size.unknown,
      dataPos,
      dataEnd,
    });
    if (size.unknown || dataEnd === pos) break;
    pos = dataEnd;
  }
  return children;
}

function encodeDurationElement(durationUnits, size = 8) {
  const payload = new Uint8Array(3 + size);
  payload[0] = 0x44;
  payload[1] = 0x89;
  payload[2] = 0x80 | size;
  const view = new DataView(payload.buffer, payload.byteOffset + 3, size);
  if (size === 4) view.setFloat32(0, durationUnits, false);
  else view.setFloat64(0, durationUnits, false);
  return payload;
}

function patchDurationHead(head, tail, durationMs) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
  const segment = parseChildren(head, 0, head.length).find(el => el.id === ID_SEGMENT);
  if (!segment) return null;
  const info = parseChildren(head, segment.dataPos, segment.dataEnd).find(el => el.id === ID_INFO);
  if (!info || info.unknown || info.dataEnd > head.length) return null;

  const infoChildren = parseChildren(head, info.dataPos, info.dataEnd);
  const timecodeEl = infoChildren.find(el => el.id === ID_TIMECODE_SCALE);
  const timecodeScale = timecodeEl ? readUint(head, timecodeEl.dataPos, timecodeEl.size) : DEFAULT_TIMECODE_SCALE;
  const durationUnits = (durationMs * 1_000_000) / (timecodeScale || DEFAULT_TIMECODE_SCALE);
  const durationEl = infoChildren.find(el => el.id === ID_DURATION);
  const copy = new Uint8Array(head);

  if (durationEl && (durationEl.size === 4 || durationEl.size === 8)) {
    writeFloat(copy, durationEl.dataPos, durationEl.size, durationUnits);
    return [copy, tail];
  }

  const payload = encodeDurationElement(durationUnits, 8);
  const infoSizeBytes = encodeVint(info.size + payload.length, info.sizeLen);
  if (!segment.unknown) {
    const segmentSize = segment.size + payload.length + (infoSizeBytes.length - info.sizeLen);
    const segmentSizeBytes = encodeVint(segmentSize, segment.sizeLen);
    if (segmentSizeBytes.length !== segment.sizeLen) return null;
    copy.set(segmentSizeBytes, segment.sizePos);
  }
  return [
    copy.subarray(0, info.sizePos),
    infoSizeBytes,
    copy.subarray(info.sizePos + info.sizeLen, info.dataEnd),
    payload,
    copy.subarray(info.dataEnd),
    tail,
  ];
}

export async function fixWebmDuration(blob, durationMs) {
  const headSize = Math.min(blob.size, HEAD_BYTES);
  const head = new Uint8Array(await blob.slice(0, headSize).arrayBuffer());
  const parts = patchDurationHead(head, blob.slice(headSize), durationMs);
  if (!parts) return blob;
  return new Blob(parts, { type: blob.type || 'video/webm' });
}
