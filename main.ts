// Fastest Top-10 Word Frequency Sprint in Node (make.fun)
//
// One pass over the raw bytes, no per-occurrence strings:
//  - words of 1-3 letters hit direct counters indexed by their base-32 code;
//  - words of 4-10 letters are packed exactly into a base-32 code
//    (32^10 = 2^50, exact in a double) and counted in an open-addressing
//    table over typed arrays, keyed by that code, so identity is exact;
//  - longer words hash their suffix (past the packed 10-letter prefix)
//    into a second open-addressing table and are confirmed by an exact
//    byte comparison, so hash collisions never merge different words.
// The best ten are then selected from the distinct words only, ordered by
// count descending, then word lexicographically ascending (byte order).
// Reads the single file in $MAKEFUN_INPUT_DIR (default /input) and writes
// $MAKEFUN_OUTPUT_DIR/<id>.out (default /output).
const fs = require('node:fs');

function main() {
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const name = fs.readdirSync(inDir)[0];
  const buf = fs.readFileSync(inDir + '/' + name);
  const n = buf.length;

  // Direct counters for 1-3 letter words, indexed by base-32 code (< 32^3).
  const shortCounts = new Int32Array(32768);
  const shortStarts = new Int32Array(32768);
  const shortTouched = [];

  // Open-addressing table for 4-10 letter words keyed by exact base-32 code.
  let cap = 16384;
  while (cap < n / 12 && cap < 524288) cap *= 2;
  let mask = cap - 1;
  let keys = new Float64Array(cap); // 0 = empty (codes are >= 32^3)
  let starts = new Int32Array(cap);
  let counts = new Int32Array(cap);
  let distinct = [];

  // Open-addressing table for words longer than 10 letters.
  let lcap = 16384;
  let lmask = lcap - 1;
  let lhash = new Int32Array(lcap);
  let lstarts = new Int32Array(lcap);
  let llens = new Int32Array(lcap);
  let lcounts = new Int32Array(lcap);
  let ldistinct = [];

  let i = 0;
  while (i < n) {
    let c = buf[i];
    if (c < 97 || c > 122) { i++; continue; }
    const start = i;
    let code = 0; // base-32 packing of the first (up to) 10 letters
    let h = 0;    // multiplier-31 hash of the letters past the tenth
    let len = 0;
    while (i < n) {
      c = buf[i];
      if (c < 97 || c > 122) break;
      if (len < 10) code = code * 32 + (c - 96);
      else h = (Math.imul(h, 31) + c) | 0;
      len++;
      i++;
    }
    if (len <= 3) {
      if (shortCounts[code] === 0) {
        shortStarts[code] = start;
        shortTouched.push(code);
      }
      shortCounts[code]++;
    } else if (len <= 10) {
      let slot = ((code / 32 | 0) ^ (code | 0)) & mask;
      for (;;) {
        const k = keys[slot];
        if (k === 0) {
          keys[slot] = code;
          starts[slot] = start;
          counts[slot] = 1;
          distinct.push(slot);
          if (distinct.length * 10 > cap * 7) {
            cap *= 2;
            mask = cap - 1;
            const nkeys = new Float64Array(cap);
            const nstarts = new Int32Array(cap);
            const ncounts = new Int32Array(cap);
            const nd = [];
            for (let x = 0; x < distinct.length; x++) {
              const s = distinct[x];
              const cd = keys[s];
              let sl = ((cd / 32 | 0) ^ (cd | 0)) & mask;
              while (nkeys[sl] !== 0) sl = (sl + 1) & mask;
              nkeys[sl] = cd;
              nstarts[sl] = starts[s];
              ncounts[sl] = counts[s];
              nd.push(sl);
            }
            keys = nkeys; starts = nstarts; counts = ncounts; distinct = nd;
          }
          break;
        }
        if (k === code) { counts[slot]++; break; }
        slot = (slot + 1) & mask;
      }
    } else {
      h = (h ^ (code | 0) ^ Math.imul(len, 2654435761)) | 0;
      let slot = (Math.imul(h, 2654435761) >>> 0) & lmask;
      for (;;) {
        const cnt = lcounts[slot];
        if (cnt === 0) {
          lhash[slot] = h;
          lstarts[slot] = start;
          llens[slot] = len;
          lcounts[slot] = 1;
          ldistinct.push(slot);
          if (ldistinct.length * 10 > lcap * 7) {
            lcap *= 2;
            lmask = lcap - 1;
            const nh = new Int32Array(lcap);
            const ns = new Int32Array(lcap);
            const nl = new Int32Array(lcap);
            const nc = new Int32Array(lcap);
            const nd = [];
            for (let x = 0; x < ldistinct.length; x++) {
              const s = ldistinct[x];
              let sl = (Math.imul(lhash[s], 2654435761) >>> 0) & lmask;
              while (nc[sl] !== 0) sl = (sl + 1) & lmask;
              nh[sl] = lhash[s];
              ns[sl] = lstarts[s];
              nl[sl] = llens[s];
              nc[sl] = lcounts[s];
              nd.push(sl);
            }
            lhash = nh; lstarts = ns; llens = nl; lcounts = nc; ldistinct = nd;
          }
          break;
        }
        if (lhash[slot] === h && llens[slot] === len &&
            buf.subarray(lstarts[slot], lstarts[slot] + len)
               .equals(buf.subarray(start, start + len))) {
          lcounts[slot] = cnt + 1;
          break;
        }
        slot = (slot + 1) & lmask;
      }
    }
  }

  // Select the best ten distinct words: count desc, then word asc.
  const tStart = new Int32Array(10);
  const tLen = new Int32Array(10);
  const tCount = new Int32Array(10);
  let tN = 0;
  function cmpBytes(s1, l1, s2, l2) {
    const m = l1 < l2 ? l1 : l2;
    for (let j = 0; j < m; j++) {
      const d = buf[s1 + j] - buf[s2 + j];
      if (d !== 0) return d;
    }
    return l1 - l2;
  }
  function consider(s, l, c) {
    if (tN === 10) {
      const lc = tCount[9];
      if (c < lc || (c === lc && cmpBytes(s, l, tStart[9], tLen[9]) >= 0)) return;
    }
    let k = tN < 10 ? tN++ : 9;
    while (k > 0 && (tCount[k - 1] < c ||
        (tCount[k - 1] === c && cmpBytes(tStart[k - 1], tLen[k - 1], s, l) > 0))) {
      tStart[k] = tStart[k - 1];
      tLen[k] = tLen[k - 1];
      tCount[k] = tCount[k - 1];
      k--;
    }
    tStart[k] = s;
    tLen[k] = l;
    tCount[k] = c;
  }
  for (let x = 0; x < shortTouched.length; x++) {
    const code = shortTouched[x];
    consider(shortStarts[code], code < 32 ? 1 : code < 1024 ? 2 : 3, shortCounts[code]);
  }
  for (let x = 0; x < distinct.length; x++) {
    const s = distinct[x];
    const code = keys[s];
    const l = code < 32768 ? 3
      : code < 1048576 ? 4
      : code < 33554432 ? 5
      : code < 1073741824 ? 6
      : code < 34359738368 ? 7
      : code < 1099511627776 ? 8
      : code < 35184372088832 ? 9 : 10;
    consider(starts[s], l, counts[s]);
  }
  for (let x = 0; x < ldistinct.length; x++) {
    const s = ldistinct[x];
    consider(lstarts[s], llens[s], lcounts[s]);
  }

  let out = '';
  for (let k = 0; k < tN; k++) {
    if (k > 0) out += '\n';
    out += buf.toString('latin1', tStart[k], tStart[k] + tLen[k]) + ' ' + tCount[k];
  }
  if (tN > 0) out += '\n';
  const base = name.endsWith('.in') ? name.slice(0, -3) : name;
  fs.writeFileSync(outDir + '/' + base + '.out', out);
}

main();
// The answer is already written synchronously; exit at once instead of
// paying Node's teardown, since CPU time is the ranking metric.
process.exit(0);
