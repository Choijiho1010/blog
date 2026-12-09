/** 그림 파일 머리를 읽어 가로·세로를 알아낸다(PNG, GIF, WebP, JPEG, SVG) */
/**
 * @param {Buffer} buf
 * @returns {[number, number] | undefined}
 */
export function imageSize(buf) {
  if (buf.length < 12) return undefined;
  if (buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf.toString('ascii', 0, 4) === 'GIF8') return [buf.readUInt16LE(6), buf.readUInt16LE(8)];
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return webpSize(buf);
  if (buf[0] === 0xff && buf[1] === 0xd8) return jpegSize(buf);
  const head = buf.toString('utf8', 0, Math.min(buf.length, 4096));
  if (/<svg[\s>]/.test(head)) return svgSize(head);
  return undefined;
}

function webpSize(buf) {
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
  }
  if (chunk === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  return undefined;
}

function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return undefined;
    const marker = buf[i + 1];
    const length = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    }
    i += 2 + length;
  }
  return undefined;
}

function svgSize(head) {
  const tag = head.match(/<svg\b[^>]*>/)?.[0] ?? '';
  const num = (name) => {
    const v = tag.match(new RegExp(`\\s${name}="([\\d.]+)(px)?"`))?.[1];
    return v ? Math.round(Number(v)) : undefined;
  };
  const w = num('width');
  const h = num('height');
  if (w && h) return [w, h];
  const box = tag.match(/viewBox="[\d.\s-]*?([\d.]+)[\s,]+([\d.]+)"/);
  return box ? [Math.round(Number(box[1])), Math.round(Number(box[2]))] : undefined;
}
