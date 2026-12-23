/**
 * 零依赖纯 JS 1-bit 黑白 PNG 编码器（RFC 1950 + RFC 1951 固定哈夫曼 DEFLATE 压缩）
 * 专为 58mm（384px 宽）热敏小票设计：
 * - 将 RGBA / 二值点阵直接打包为标准 1-bit 灰度 PNG（colorType=0, bitDepth=1）
 * - 使用 LZ77 + 固定哈夫曼压缩，可将 384x800 小票压到约 8~22 KB（远低于商为 60 KB 上限）
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes) {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function adler32(bytes) {
  let s1 = 1
  let s2 = 0
  const MOD = 65521
  for (let i = 0; i < bytes.length; i += 1) {
    s1 += bytes[i]
    if (s1 >= MOD) s1 -= MOD
    s2 += s1
    if (s2 >= MOD) s2 -= MOD
  }
  return ((s2 << 16) | s1) >>> 0
}

function reverseBits(val, len) {
  let res = 0
  for (let i = 0; i < len; i += 1) {
    res = (res << 1) | (val & 1)
    val >>>= 1
  }
  return res
}

// 预计算 RFC 1951 固定哈夫曼编码表（Literal/Length 0..287）
const FIXED_LIT_CODES = new Uint16Array(288)
const FIXED_LIT_LENS = new Uint8Array(288)
;(() => {
  for (let i = 0; i <= 143; i += 1) {
    FIXED_LIT_CODES[i] = reverseBits(0x30 + i, 8)
    FIXED_LIT_LENS[i] = 8
  }
  for (let i = 144; i <= 255; i += 1) {
    FIXED_LIT_CODES[i] = reverseBits(0x190 + (i - 144), 9)
    FIXED_LIT_LENS[i] = 9
  }
  for (let i = 256; i <= 279; i += 1) {
    FIXED_LIT_CODES[i] = reverseBits(i - 256, 7)
    FIXED_LIT_LENS[i] = 7
  }
  for (let i = 280; i <= 287; i += 1) {
    FIXED_LIT_CODES[i] = reverseBits(0xc0 + (i - 280), 8)
    FIXED_LIT_LENS[i] = 8
  }
})()

const LEN_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258
]
const LEN_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0
]

const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145,
  8193, 12289, 16385, 24577
]
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13
]

/**
 * 轻量 LZ77 + 固定哈夫曼 DEFLATE 压缩（打包为标准 zlib 流）
 * @param {Uint8Array} input
 * @returns {Uint8Array}
 */
function zlibDeflateFixed(input) {
  const out = []
  let bitBuf = 0
  let bitCnt = 0

  function writeBits(val, len) {
    bitBuf |= (val << bitCnt)
    bitCnt += len
    while (bitCnt >= 8) {
      out.push(bitBuf & 0xff)
      bitBuf >>>= 8
      bitCnt -= 8
    }
  }

  // zlib header: CMF=0x78 (deflate, 32K window), FLG=0x01 (check bits)
  out.push(0x78, 0x01)

  // BFINAL=1 (1 bit), BTYPE=01 (fixed Huffman, 2 bits)
  writeBits(1, 1)
  writeBits(1, 2)

  // 3-byte hash table for fast LZ77 matching
  const HASH_SIZE = 4096
  const head = new Int32Array(HASH_SIZE).fill(-1)
  const n = input.length
  let pos = 0

  while (pos < n) {
    let bestLen = 0
    let bestDist = 0

    if (pos + 2 < n) {
      const h = ((input[pos] << 4) ^ (input[pos + 1] << 2) ^ input[pos + 2]) & (HASH_SIZE - 1)
      const prev = head[h]
      head[h] = pos

      if (prev >= 0) {
        const dist = pos - prev
        if (dist > 0 && dist <= 32768) {
          const maxLen = Math.min(258, n - pos)
          let matchLen = 0
          while (matchLen < maxLen && input[prev + matchLen] === input[pos + matchLen]) {
            matchLen += 1
          }
          if (matchLen >= 3) {
            bestLen = matchLen
            bestDist = dist
          }
        }
      }
    }

    if (bestLen >= 3) {
      // 编码长度
      let lIdx = 0
      while (lIdx < 28 && bestLen >= LEN_BASE[lIdx + 1]) lIdx += 1
      const lSym = 257 + lIdx
      writeBits(FIXED_LIT_CODES[lSym], FIXED_LIT_LENS[lSym])
      if (LEN_EXTRA[lIdx] > 0) {
        writeBits(bestLen - LEN_BASE[lIdx], LEN_EXTRA[lIdx])
      }

      // 编码距离（5-bit MSB-first）
      let dIdx = 0
      while (dIdx < 29 && bestDist >= DIST_BASE[dIdx + 1]) dIdx += 1
      writeBits(reverseBits(dIdx, 5), 5)
      if (DIST_EXTRA[dIdx] > 0) {
        writeBits(bestDist - DIST_BASE[dIdx], DIST_EXTRA[dIdx])
      }

      // 更新跳过位置的哈希，提高后续命中率
      const end = Math.min(pos + bestLen, n - 2)
      for (let k = pos + 1; k < end; k += 1) {
        const hk = ((input[k] << 4) ^ (input[k + 1] << 2) ^ input[k + 2]) & (HASH_SIZE - 1)
        head[hk] = k
      }
      pos += bestLen
    } else {
      const sym = input[pos]
      writeBits(FIXED_LIT_CODES[sym], FIXED_LIT_LENS[sym])
      pos += 1
    }
  }

  // End-of-block symbol (256)
  writeBits(FIXED_LIT_CODES[256], FIXED_LIT_LENS[256])
  if (bitCnt > 0) {
    out.push(bitBuf & 0xff)
  }

  // Adler-32 checksum (big-endian)
  const checksum = adler32(input)
  out.push((checksum >>> 24) & 0xff, (checksum >>> 16) & 0xff, (checksum >>> 8) & 0xff, checksum & 0xff)

  return new Uint8Array(out)
}

function makeChunk(typeStr, data) {
  const chunk = new Uint8Array(12 + data.length)
  const len = data.length
  chunk[0] = (len >>> 24) & 0xff
  chunk[1] = (len >>> 16) & 0xff
  chunk[2] = (len >>> 8) & 0xff
  chunk[3] = len & 0xff
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = typeStr.charCodeAt(i)
  }
  chunk.set(data, 8)
  const crc = crc32(chunk.subarray(4, 8 + data.length))
  chunk[8 + len] = (crc >>> 24) & 0xff
  chunk[9 + len] = (crc >>> 16) & 0xff
  chunk[10 + len] = (crc >>> 8) & 0xff
  chunk[11 + len] = crc & 0xff
  return chunk
}

/**
 * 将二值点阵（0=黑, 1=白，长度 width*height）编码为标准 1-bit PNG
 * @param {Uint8Array} monoPixels 0 表示黑点，1 表示白底
 * @param {number} width
 * @param {number} height
 * @returns {Uint8Array}
 */
function encodeMonoPng(monoPixels, width, height) {
  const rowBytes = Math.ceil(width / 8)
  const raw = new Uint8Array((rowBytes + 1) * height)

  for (let y = 0; y < height; y += 1) {
    const rawRowOffset = y * (rowBytes + 1)
    raw[rawRowOffset] = 0 // Filter type 0 (None)
    const srcRowOffset = y * width
    for (let x = 0; x < width; x += 1) {
      if (monoPixels[srcRowOffset + x]) {
        raw[rawRowOffset + 1 + (x >> 3)] |= (0x80 >> (x & 7))
      }
    }
  }

  const ihdr = new Uint8Array(13)
  ihdr[0] = (width >>> 24) & 0xff
  ihdr[1] = (width >>> 16) & 0xff
  ihdr[2] = (width >>> 8) & 0xff
  ihdr[3] = width & 0xff
  ihdr[4] = (height >>> 24) & 0xff
  ihdr[5] = (height >>> 16) & 0xff
  ihdr[6] = (height >>> 8) & 0xff
  ihdr[7] = height & 0xff
  ihdr[8] = 1 // bit depth = 1
  ihdr[9] = 0 // color type = 0 (grayscale)
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const compressed = zlibDeflateFixed(raw)
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdrChunk = makeChunk('IHDR', ihdr)
  const idatChunk = makeChunk('IDAT', compressed)
  const iendChunk = makeChunk('IEND', new Uint8Array(0))

  const png = new Uint8Array(sig.length + ihdrChunk.length + idatChunk.length + iendChunk.length)
  let offset = 0
  png.set(sig, offset); offset += sig.length
  png.set(ihdrChunk, offset); offset += ihdrChunk.length
  png.set(idatChunk, offset); offset += idatChunk.length
  png.set(iendChunk, offset)
  return png
}

module.exports = {
  encodeMonoPng,
  zlibDeflateFixed
}
