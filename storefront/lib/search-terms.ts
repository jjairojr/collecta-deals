// Termos da busca: o texto sem acento, os apelidos de raridade e o som da palavra.
// Vem da #435 (G864/G506), só esta parte (G1338).

export function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/['’`´]/g, "")
    .toLowerCase();
}

// Como o cliente escreve a raridade. O termo trocado só vale quando o termo como foi
// digitado não acha nada.
const ALIASES: [RegExp, string][] = [
  [/\bsir\b/g, "special illustration rare"],
  [/\bsar\b/g, "special art rare"],
  // G1338: "ir" depois de "sir", que já virou "special illustration rare".
  [/\bir\b/g, "illustration rare"],
  [/\bsr\b/g, "super rare"],
  [/\bsecretas?\b/g, "secret"],
  [/\bholografic[ao]s?\b/g, "holo"],
  [/\bdourad[ao]s?\b/g, "gold"],
  // G1338: "mew2" é o Mewtwo. Fica aqui, e não no apelido da carta, para "mew" seguir
  // sem trazer Mewtwo.
  [/\bmew ?2\b/g, "mewtwo"],
];

/** O termo com os apelidos trocados, ou `undefined` quando nada muda. */
export function withAliases(term: string): string | undefined {
  const text = plain(term);
  const out = ALIASES.reduce((t, [match, words]) => t.replace(match, words), text);
  return out === text ? undefined : out;
}

/**
 * O som da palavra, para "xarizard" achar Charizard, "pikaxu" achar Pikachu, "chanks" achar
 * Shanks e "jengar" achar Gengar. Vale igual para o termo e para o estoque.
 */
export function sound(word: string): string {
  return word
    .replace(/^es(?=[^aeiou])/, "s")
    .replace(/[cs]h/g, "x")
    .replace(/ph/g, "f")
    .replace(/g(?=[ei])/g, "j")
    .replace(/w/g, "u")
    .replace(/y/g, "i")
    .replace(/o$/, "u")
    .replace(/(.)\1+/g, "$1");
}
