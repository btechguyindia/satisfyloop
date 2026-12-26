// Patch MediaRecorder WebM files with a real Duration element.
// Chrome writes WebM with an unknown Segment size and usually omits Duration,
// which makes some uploaders treat the file as invalid/shortened.

const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549a966;
const ID_TIMECODE_SCALE = 0x2ad7b1;
const ID_DURATION = 0x4489;
const DEFAULT_TIMECODE_SCALE = 1_000_000;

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
  else if (size === 8) view.setFloat64(0, value, false);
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

function patchDuration(bytes, durationMs) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return bytes;
  const segment = parseChildren(bytes, 0, bytes.length).find(el => el.id === ID_SEGMENT);
  if (!segment) return bytes;
  const info = parseChildren(bytes, segment.dataPos, segment.dataEnd).find(el => el.id === ID_INFO);
  if (!info) return bytes;

  const infoChildren = parseChildren(bytes, info.dataPos, info.dataEnd);
  const timecodeEl = infoChildren.find(el => el.id === ID_TIMECODE_SCALE);
  const timecodeScale = timecodeEl ? readUint(bytes, timecodeEl.dataPos, timecodeEl.size) : DEFAULT_TIMECODE_SCALE;
  const durationUnits = (durationMs * 1_000_000) / (timecodeScale || DEFAULT_TIMECODE_SCALE);
  const durationEl = infoChildren.find(el => el.id === ID_DURATION);

  if (durationEl && (durationEl.size === 4 || durationEl.size === 8)) {
    const copy = new Uint8Array(bytes);
    writeFloat(copy, durationEl.dataPos, durationEl.size, durationUnits);
    return copy;
  }

  const payload = encodeDurationElement(durationUnits, 8);
  const infoSizeBytes = encodeVint(info.size + payload.length, info.sizeLen);
  const sizeDelta = infoSizeBytes.length - info.sizeLen;
  const output = new Uint8Array(bytes.length + sizeDelta + payload.length);

  output.set(bytes.subarray(0, info.sizePos), 0);
  output.set(infoSizeBytes, info.sizePos);
  output.set(bytes.subarray(info.sizePos + info.sizeLen, info.dataEnd), info.sizePos + infoSizeBytes.length);
  const insertAt = info.sizePos + infoSizeBytes.length + info.size;
  output.set(payload, insertAt);
  output.set(bytes.subarray(info.dataEnd), insertAt + payload.length);

  if (!segment.unknown) {
    const segmentSize = segment.size + payload.length + sizeDelta;
    const segmentSizeBytes = encodeVint(segmentSize, segment.sizeLen);
    if (segmentSizeBytes.length !== segment.sizeLen) throw new Error('WebM Segment size grew while patching duration');
    output.set(segmentSizeBytes, segment.sizePos);
  }
  return output;
}

export async function fixWebmDuration(blob, durationMs) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const patched = patchDuration(bytes, durationMs);
  return new Blob([patched], { type: blob.type || 'video/webm' });
}
