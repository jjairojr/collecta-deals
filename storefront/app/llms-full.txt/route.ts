import { loadCatalog } from "@/lib/catalog";
import { brl } from "@/lib/format";
import { freeShippingRule } from "@/lib/free-shipping";
import { GAME_NAMES, isGameId } from "@/lib/games";
import { GUIDES, guideFaq } from "@/lib/guides";
import { llmsLines } from "@/lib/llms";
import { MAX_INSTALLMENTS, SEM_JUROS } from "@/lib/payment";
import { sealedGeneral } from "@/lib/sealed-faq";
import { llmsListsSet, setLlmsLabel, setsOf } from "@/lib/sets";
import { singleFaq } from "@/lib/single-faq";
import { absoluteURL } from "@/lib/site";
import { HANDLING_LABEL, STORE, STORE_ADDRESS_LINE, STORE_GAMES, STORE_HOURS_TEXT } from "@/lib/store";

// Versão longa do llms.txt: o mesmo índice, mais as políticas em texto, as
// perguntas frequentes e um resumo das coleções de cartas avulsas (contagem e
// faixa de preço), sem listar carta por carta.
// G1175: feita a cada visita, como o llms.txt (veja lá o porquê).
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const catalog = await loadCatalog();
  const { singles, games, freeShippingMinBRL } = catalog;
  const lines = llmsLines(catalog);

  lines.push(
    "",
    "## Frete e entrega",
    `O frete é calculado pelo CEP no checkout, com as opções de entrega disponíveis para o endereço e o preço de cada uma.`,
    ...(freeShippingMinBRL > 0
      ? [
          `${freeShippingRule(freeShippingMinBRL)} Vale para todo o Brasil: no checkout, a opção de envio mais barata para o CEP sai de graça. As outras opções de envio continuam pagas. O valor conta o preço dos produtos no Pix, também quando o pagamento é no cartão, sem o frete.`,
        ]
      : []),
    `A loja posta o pedido em até ${HANDLING_LABEL} depois da confirmação do pagamento. O prazo de transporte depende da opção e do CEP, e aparece no checkout antes do pagamento. Todo envio tem código de rastreio.`,
    "Cada carta vai em sleeve e toploader, dentro de embalagem rígida; produto selado segue com proteção extra para não amassar a caixa nem o lacre.",
    `Em Goiânia dá para retirar na loja, sem frete: ${STORE_ADDRESS_LINE}. Depois do pagamento, o dia é combinado pelo WhatsApp.`,
    `Mais: ${absoluteURL("/frete")}`,
    "",
    "## Pagamento",
    `Pix ou cartão pelo Mercado Pago, direto no checkout do site. No cartão, em até ${MAX_INSTALLMENTS}x${SEM_JUROS}, sobre o preço no cartão. O pedido é confirmado quando o Mercado Pago aprova o pagamento. Ao iniciar o pagamento, os itens ficam reservados por 2 horas.`,
    "",
    "## Devolução e trocas",
    "Arrependimento: até 7 dias corridos depois do recebimento, sem justificar o motivo (artigo 49 do CDC); a loja devolve o valor total pago, incluindo o frete da compra, e paga o frete de retorno.",
    "Defeito ou item diferente do anunciado: avisar em até 90 dias do recebimento (artigo 26 do CDC); o cliente escolhe entre substituição por item equivalente, devolução integral ou abatimento proporcional. Como boa parte do estoque é peça única, nem sempre há item idêntico para troca, e o estorno integral fica disponível na hora. Frete de retorno por conta da loja.",
    `Como pedir: pelo WhatsApp ${STORE.phone}, com o número do pedido e, se for o caso, fotos da carta e da embalagem como chegaram. A carta precisa voltar no mesmo estado e com a mesma proteção em que foi enviada.`,
    `Mais: ${absoluteURL("/politica-de-devolucao")}`,
    "",
    "## Termos de venda (resumo)",
    `Site operado por ${STORE.legalName}, CNPJ ${STORE.cnpj}. Preços em reais, que podem mudar sem aviso; vale o preço do momento em que o pedido é pago. Boa parte do estoque é peça única: o item só fica garantido depois do pagamento. Cada carta é conferida à mão e anunciada com a condição (NM, SP, LP, MP, HP); todas são originais. Produto selado é vendido com o lacre de fábrica.`,
    `Mais: ${absoluteURL("/termos")}`,
    "",
    "## Loja física",
    `${STORE_ADDRESS_LINE}. Horário: ${STORE_HOURS_TEXT}. Telefone e WhatsApp: ${STORE.phone}. Torneios de card games toda semana (com premiação, gratuitos e 4fun) e mesas livres para jogar nos outros dias. A loja também compra cartas e coleções.`,
    `Mais: ${absoluteURL("/loja")}`,
    "",
    "## Cartas graduadas",
    "Cartas graduadas (slabs) são cartas avaliadas e lacradas por uma empresa de graduação, com a nota na etiqueta. A Collecta anuncia cada uma com a graduadora e a nota (PSA, BGS, CGC, SGC ou TAG) e foto real da slab.",
    "",
    "## Perguntas frequentes",
    ...sealedGeneral(freeShippingMinBRL).flatMap((f) => [`### ${f.q}`, f.a, ""]),
    // G1352: as 3 perguntas da página de cada carta avulsa, com o texto dela (singleFaq). O jogo é
    // a lista da loja (STORE_GAMES) e a condição é NM, a de toda carta sem outra condição (catalog.ts).
    ...singleFaq(STORE_GAMES, "NM", freeShippingMinBRL).flatMap((f) => [`### ${f.q}`, f.a, ""]),
    ...GUIDES.flatMap((g) => guideFaq(g).map((f) => `### ${f.q}\n${f.a}\n`)),
    "",
    "## Cartas avulsas por coleção",
  );
  for (const g of games.filter((x) => isGameId(x.id))) {
    const ofGame = singles.filter((s) => s.game === g.id);
    lines.push("", `### ${GAME_NAMES[g.id]} (${ofGame.length} cartas)`);
    // G1353: DON não é coleção (llmsListsSet).
    for (const set of setsOf(ofGame, g.id).filter((x) => llmsListsSet(g.id, x.code))) {
      const prices = ofGame.filter((s) => s.set === set.code).map((s) => s.price);
      const max = Math.max(...prices);
      lines.push(
        `- [${setLlmsLabel(g.id, set.code)}](${absoluteURL(`/singles/${g.id}/colecao/${set.slug}`)}): ${set.count} ${set.count === 1 ? "carta" : "cartas"}, de ${brl(set.minPrice)}${max > set.minPrice ? ` a ${brl(max)}` : ""} no Pix`,
      );
    }
  }
  lines.push("", `Atualizado em ${new Date().toISOString().slice(0, 10)}.`, "");
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
