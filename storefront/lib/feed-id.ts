// O id do produto no feed (Merchant Center e catálogo do Meta). Sem "server-only" e sem
// node:crypto: o Pixel usa o mesmo id no navegador (G1441), e o feed e o JSON-LD seguem
// com o mesmo resultado de antes (o teste compara com o createHash do Node).
//
// Merchant Center caps `id` at 50 characters and rejects the whole row past it.
// Slugs that already fit are used verbatim so ids stay readable and, more
// importantly, stable — the id is the key Merchant Center tracks a product by,
// and rewriting it orphans the product and resets its review. Longer slugs get
// trimmed with a digest of the full slug appended, which keeps them unique and
// deterministic across builds.
const MAX_ID = 50;
const DIGEST = 8;

export function feedID(slug: string): string {
  if (slug.length <= MAX_ID) {
    return slug;
  }
  const hash = sha1Hex(slug).slice(0, DIGEST);
  return `${slug.slice(0, MAX_ID - DIGEST - 1)}-${hash}`;
}

// SHA-1 do texto em UTF-8, em hexadecimal (o mesmo que createHash("sha1").update(s)).
// Síncrono, para o Pixel mandar o id na hora do evento. Não é para segurança.
export function sha1Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  // O tamanho em bits vai nos 8 últimos bytes; os 4 de cima ficam 0 (slug com menos de 512 MB).
  view.setUint32(padded.length - 4, bitLen >>> 0);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(off + i * 4);
    }
    for (let i = 16; i < 80; i++) {
      const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
      w[i] = (x << 1) | (x >>> 31);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = t;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("");
}
