// Lote 185 (G596): o total impresso de cada coleção Pokémon, para o "141/086" no título
// da carta. Fonte: review/totais-colecoes.md (Explorer, 14/12), coluna do total impresso
// na carta, nunca o texto do pokemon.com (E199). `zeros: false` nas EN da era Sol e Lua:
// o número sai sem zero à esquerda ("1/68"). A chave é o código da coleção no site, sem
// diferença de maiúscula ("s12a" e "S12A" são a mesma).

export interface SetTotal {
  /** O total como está impresso: "086", "68". */
  total: string;
  /** Se o número leva zeros até 3 dígitos ("006/198"). */
  zeros: boolean;
  /** A coleção é da edição inglesa (EN) ou japonesa (JP). */
  edition: "EN" | "JP";
}

const z = (total: string): SetTotal => ({ total, zeros: true, edition: "EN" });
const noZero = (total: string): SetTotal => ({ total, zeros: false, edition: "EN" });
const jp = (total: string): SetTotal => ({ total, zeros: true, edition: "JP" });

const TABLE: Record<string, SetTotal> = {
  // EN (34)
  SV1: z("198"),
  PAL: z("193"),
  OBF: z("197"),
  MEW: z("165"),
  PAR: z("182"),
  PAF: z("091"),
  TEF: z("162"),
  TWM: z("167"),
  SFA: z("064"),
  SCR: z("142"),
  SSP: z("191"),
  PRE: z("131"),
  JTG: z("159"),
  DRI: z("182"),
  BLK: z("086"),
  WHT: z("086"),
  MEG: z("132"),
  PFL: z("094"),
  ASC: z("217"),
  POR: z("088"),
  CRI: z("086"),
  PBL: z("084"),
  DLR: z("103"),
  "30C": z("128"),
  DAA: z("189"),
  SHF: z("072"),
  FST: z("264"),
  BRS: z("172"),
  ASR: z("189"),
  PGO: z("078"),
  SIT: z("195"),
  HIF: noZero("68"),
  GRI: noZero("145"),
  SUM: noZero("149"),
  // JP (27)
  "30th Celebration (Japanese)": jp("103"),
  M1L: jp("063"),
  M1S: jp("063"),
  M2: jp("080"),
  M2A: jp("193"),
  M3: jp("080"),
  M4: jp("083"),
  M5: jp("081"),
  MBG: jp("021"),
  SV1S: jp("078"),
  SV1A: jp("073"),
  SV2A: jp("165"),
  SV2D: jp("071"),
  SV3: jp("108"),
  SV3A: jp("062"),
  SV4K: jp("066"),
  SV5A: jp("066"),
  SV5M: jp("071"),
  SV6: jp("101"),
  SV7: jp("102"),
  SV7A: jp("064"),
  SV9: jp("100"),
  SV11B: jp("086"),
  S12A: jp("172"),
  S11A: jp("068"),
  S8B: jp("184"),
  SM11B: jp("049"),
};

const key = (set: string) => set.toLowerCase().replace(/[^a-z0-9]+/g, "");

const BY_KEY = new Map(Object.entries(TABLE).map(([set, total]) => [key(set), total]));

/** Quantas coleções a tabela tem (61). */
export const SET_TOTAL_COUNT = BY_KEY.size;

/**
 * Cartas que ficam sem total, pelo endereço. O slab do Zoroark diz 175/159 no endereço,
 * mas o cadastro diz "N's Zoroark ex 117" na SV9 JP. Fica sem total até o Jairo dizer
 * qual carta está no slab.
 */
export const NO_TOTAL_SLUGS = new Set(["pokemon-slab-psa10-zoroark-ex-175-159-nm"]);

export function setTotal(game: string, set: string): SetTotal | undefined {
  return game === "pokemon" && set ? BY_KEY.get(key(set)) : undefined;
}

/**
 * "141" na BLK vira "141/086"; "6" na SV1 vira "006/198"; "1" na HIF vira "1/68".
 * Sem total (devolve o número como veio) quando a coleção não está na tabela, o número
 * tem letra ("TG01", "161JP", "SV93"), a carta é japonesa numa coleção inglesa ou o
 * endereço está na lista de exceção. Número maior que o total continua valendo
 * ("118/108", carta secreta).
 */
export function numberWithTotal(
  game: string,
  set: string,
  number: string,
  { slug, japanese = false }: { slug?: string; japanese?: boolean } = {},
): string {
  const row = setTotal(game, set);
  if (!row || !/^\d+$/.test(number) || (slug && NO_TOTAL_SLUGS.has(slug))) {
    return number;
  }
  // Carta japonesa cadastrada numa coleção inglesa ("Aegislash 210 Foil JP" na PAR): o
  // número da carta JP vem de outra coleção, com outro total. Fica sem total até o
  // Explorer conferir (13 cartas em 14/12).
  if (japanese && row.edition === "EN") {
    return number;
  }
  const n = row.zeros ? number.padStart(3, "0") : String(Number(number));
  return `${n}/${row.total}`;
}
