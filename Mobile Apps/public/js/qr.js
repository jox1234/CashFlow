// Minimal Zero-Dependency ISO/IEC 18004 QR Code SVG Generator (Version 3-L, up to 53 bytes)
const SIZE = 29;
const DATA_CW = 55;
const EC_CW = 15;
const FORMAT_L_M0 = 0b111011111000100; // ECC-L, Mask 0

// GF(256) with primitive polynomial 0x11D
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function rsGenerator(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const msg = new Uint8Array(data.length + ecLen);
  msg.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = msg[i];
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return msg.slice(data.length);
}

function encodeDataV3L(text) {
  const bytes = new TextEncoder().encode(text.slice(0, 53));
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  pushBits(0, Math.min(4, DATA_CW * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const cw = new Uint8Array(DATA_CW);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    cw[idx++] = v;
  }
  const pad = [0xec, 0x11];
  let p = 0;
  while (idx < DATA_CW) cw[idx++] = pad[p++ & 1];

  const ec = rsEncode(cw, EC_CW);
  const full = new Uint8Array(DATA_CW + EC_CW);
  full.set(cw);
  full.set(ec, DATA_CW);
  return full;
}

export function makeQrSvg(text) {
  const mat = Array.from({ length: SIZE }, () => new Int8Array(SIZE).fill(-1));
  const isFunc = Array.from({ length: SIZE }, () => new Uint8Array(SIZE));

  const setFn = (r, c, v) => {
    if (r >= 0 && r < SIZE && c >= 0 && c < SIZE) {
      mat[r][c] = v ? 1 : 0;
      isFunc[r][c] = 1;
    }
  };

  // Finder patterns + separators
  const drawFinder = (tr, tc) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = inBox && (
          r === 0 || r === 6 || c === 0 || c === 6 ||
          (r >= 2 && r <= 4 && c >= 2 && c <= 4)
        );
        setFn(tr + r, tc + c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, SIZE - 7);
  drawFinder(SIZE - 7, 0);

  // Alignment pattern at (22, 22) for Version 3
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
      setFn(22 + r, 22 + c, dark);
    }
  }

  // Timing patterns
  for (let i = 8; i < SIZE - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Dark module
  setFn(SIZE - 8, 8, 1);

  // Reserve & write Format Info (ECC-L, Mask 0)
  for (let i = 0; i <= 5; i++) setFn(8, i, (FORMAT_L_M0 >> (14 - i)) & 1);
  setFn(8, 7, (FORMAT_L_M0 >> 8) & 1);
  setFn(8, 8, (FORMAT_L_M0 >> 7) & 1);
  setFn(7, 8, (FORMAT_L_M0 >> 6) & 1);
  for (let i = 9; i <= 14; i++) setFn(14 - i, 8, (FORMAT_L_M0 >> (14 - i)) & 1);

  for (let i = 0; i <= 6; i++) setFn(SIZE - 1 - i, 8, (FORMAT_L_M0 >> (14 - i)) & 1);
  for (let i = 7; i <= 14; i++) setFn(8, SIZE - 15 + i, (FORMAT_L_M0 >> (14 - i)) & 1);

  // Place data + EC bits in zigzag with Mask 0 ((r + c) % 2 === 0)
  const codewords = encodeDataV3L(text);
  let bitIdx = 0;
  let up = true;
  for (let col = SIZE - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < SIZE; step++) {
      const row = up ? SIZE - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (!isFunc[row][c]) {
          const bit = bitIdx < codewords.length * 8
            ? (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1
            : 0;
          bitIdx++;
          mat[row][c] = bit ^ (((row + c) & 1) === 0 ? 1 : 0);
        }
      }
    }
    up = !up;
  }

  // Render crisp SVG with 4-module quiet zone
  const q = 4;
  const dim = SIZE + q * 2;
  let paths = '';
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (mat[r][c] === 1) paths += `M${c + q},${r + q}h1v1h-1z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="210" height="210" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${paths}" fill="#000000"/></svg>`;
}
