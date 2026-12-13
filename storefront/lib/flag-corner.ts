import sharp from "sharp";

// G542b: a foto de selado do fornecedor traz a bandeira do idioma (BR, US, JP, CN)
// no canto de baixo à direita, sobre o fundo branco. O Google lê a bandeira como
// "sobreposição promocional" e reprova o item. Para o feed, o JSON-LD e o og:image,
// a foto sai com a bandeira coberta de branco; a loja continua mostrando a foto
// original.
//
// Como acha a bandeira: no canto de baixo à direita (30% da largura e da altura),
// as manchas que não são brancas e que ficam soltas no branco, sem encostar na
// borda do canto, do tamanho e do formato de uma bandeira. O produto que entra no
// canto encosta na borda e fica como está. Sem bandeira, a foto não muda.

const WHITE = 240; // canal acima disto conta como fundo branco
const AREA = 0.3; // o canto procurado: 30% da largura e da altura

export interface FlagBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** As bandeiras achadas no canto, em pixels da imagem. */
export function findFlags(data: Uint8Array | Buffer, width: number, height: number, channels: number): FlagBox[] {
  const x0 = Math.floor(width * (1 - AREA));
  const y0 = Math.floor(height * (1 - AREA));
  const w = width - x0;
  const h = height - y0;
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * width + (x0 + x)) * channels;
      ink[y * w + x] = data[i] < WHITE || data[i + 1] < WHITE || data[i + 2] < WHITE ? 1 : 0;
    }
  }
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const found: FlagBox[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!ink[start] || seen[start]) {
      continue;
    }
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    let count = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const p = stack.pop()!;
      const px = p % w;
      const py = (p - px) / w;
      count++;
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
      for (const [nx, ny] of [
        [px + 1, py],
        [px - 1, py],
        [px, py + 1],
        [px, py - 1],
      ]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) {
          continue;
        }
        const q = ny * w + nx;
        if (ink[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const touchesEdge = minX === 0 || minY === 0 || maxX === w - 1 || maxY === h - 1;
    const sized = bw >= width * 0.04 && bw <= width * 0.2 && bh >= width * 0.025 && bh <= width * 0.15;
    const shaped = bw / bh >= 1.1 && bw / bh <= 2.4;
    const solid = count >= bw * bh * 0.6; // a bandeira é um retângulo cheio, o texto não
    if (!touchesEdge && sized && shaped && solid) {
      found.push({ left: x0 + minX, top: y0 + minY, width: bw, height: bh });
    }
  }
  return found;
}

/** A foto com as bandeiras do canto cobertas de branco, ou a mesma foto quando não há bandeira. */
export async function coverFlags(input: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const flags = findFlags(data, info.width, info.height, info.channels);
  if (flags.length === 0) {
    return input;
  }
  const pad = Math.ceil(info.width * 0.01);
  const patches = flags.map((f) => {
    const left = Math.max(0, f.left - pad);
    const top = Math.max(0, f.top - pad);
    const width = Math.min(info.width - left, f.width + 2 * pad);
    const height = Math.min(info.height - top, f.height + 2 * pad);
    return {
      input: { create: { width, height, channels: 3 as const, background: "#ffffff" } },
      left,
      top,
    };
  });
  return sharp(input).composite(patches).toBuffer();
}
