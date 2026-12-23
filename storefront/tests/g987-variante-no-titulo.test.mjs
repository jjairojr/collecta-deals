// G987 (E406): a variante especial (Alternate Art, Special Illustration Rare...) fica no título
// antes da marca e do nome longo da coleção. Se não couber em 60, sai primeiro o "Foil", depois
// o nome longo da coleção (Designer, 23/12, review/design.md "G987"). Cartas do ar, lidas em 23/12.
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { cardTitle } = await import("../lib/titles.ts");

const carta = (game, gameLabel, name, number, set, variant) => ({ kind: "single", game, gameLabel, name, number, set, variant });
const rift = (name, number) => carta("riftbound", "Riftbound", `${name} (Alternate Art)`, number, "OGN", "Alternate Art Foil");

test("G987: as 4 Origins saem no mesmo formato, com a variante e o nome da coleção", () => {
  const casos = [
    [rift("Viktor - Innovator", "117A"), "Viktor - Innovator 117A Alternate Art – Origins – Riftbound"],
    [rift("Sett - Brawler", "164A"), "Sett - Brawler 164A Alternate Art Foil – Origins – Riftbound"],
    [rift("Body Rune", "126A"), "Body Rune 126A Alternate Art Foil – Origins – Riftbound"],
    [rift("Volibear - Imposing", "158A"), "Volibear - Imposing 158A Alternate Art – Origins – Riftbound"],
  ];
  for (const [item, esperado] of casos) {
    const t = cardTitle(item);
    assert.equal(t, esperado, item.name);
    // Mesmo formato: variante, depois "– Origins – Riftbound"; nunca a sigla OGN nem a marca.
    assert.match(t, /^.+ \d+A Alternate Art( Foil)? – Origins – Riftbound$/, item.name);
    assert.ok(t.length <= 60, `${t} tem ${t.length}`);
  }
});

test("G987: a variante fica no título também em One Piece e Pokémon", () => {
  // O "(004)" do nome é parte do número ST16-004-AA e sai do nome.
  assert.equal(
    cardTitle(carta("onepiece", "One Piece", "Shanks (004) (Alternate Art)", "ST16-004-AA", "PRB2", "Alternate Art")),
    "Shanks ST16-004-AA Alternate Art – PRB2 – One Piece",
  );
  assert.equal(
    cardTitle(carta("pokemon", "Pokémon", "Charizard ex", "199", "MEW", "Special Illustration Rare")),
    "Charizard ex 199 Special Illustration Rare – 151 – Pokémon",
  );
  // Só "Foil" não é variante especial: o título segue como antes (SIT em português, da #478).
  assert.equal(
    cardTitle(carta("pokemon", "Pokémon", "Radiant Alakazam (#059/195)", "059", "SIT", "Foil")),
    "Radiant Alakazam 059/195 – Tempestade Prateada – Pokémon",
  );
});

// "Normal" e "cert NNNN" não têm prioridade, como o "Foil": saem antes da marca e da coleção
// (Designer, 23/12). O "cert" fica só quando cabe com tudo, como no Pikachu S8A.
test("G987: Normal e cert NNNN saem antes da marca e da coleção", () => {
  const casos = [
    // Na proposta sem o ajuste: "Saint Gunko OP18-084 Normal – One Piece".
    [carta("onepiece", "One Piece", "Saint Gunko (084)", "OP18-084", "OP18", "Normal"), "Saint Gunko OP18-084 – The Dominance of God – One Piece"],
    // Na proposta sem o ajuste: "Dragonite VSTAR 293 Promo cert 4404 JP – S-P – Pokémon".
    [carta("pokemon", "Pokémon", "Dragonite VSTAR", "293", "S-P", "Promo JP cert 4404"), "Dragonite VSTAR 293 Promo JP – S-P – Pokémon | Collecta"],
    // Hoje e na proposta sem o ajuste: "Mega Gengar ex 230 JP – M2A – Pokémon | Collecta".
    [carta("pokemon", "Pokémon", "Mega Gengar ex", "230", "M2A", "Mega Attack Rare JP cert 0149"), "Mega Gengar ex 230 Mega Attack Rare JP – M2A – Pokémon"],
    [carta("pokemon", "Pokémon", "Pikachu", "001", "S8A", "Full Art JP cert 3752"), "Pikachu 001 Full Art cert 3752 JP – S8A – Pokémon | Collecta"],
  ];
  for (const [item, esperado] of casos) {
    const t = cardTitle(item);
    assert.equal(t, esperado, item.name);
    assert.ok(t.length <= 60, t);
  }
});
