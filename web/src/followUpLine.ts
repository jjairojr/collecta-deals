/**
 * A etiqueta do pós-venda (ConversasPage.tsx, followUpLabels) como frase do pedido
 * aberto, colada no campo do rastreio: "segurar envio até 18:30" vira "Segurar envio
 * até 18:30. Veja em Conversas antes de postar." Só avisa: o envio não trava.
 */
export function followUpLine(label: string | undefined): string {
  const text = (label ?? "").trim().replace(/\.+$/, "");
  if (!text) {
    return "";
  }
  return `${text[0].toLocaleUpperCase("pt-BR")}${text.slice(1)}. Veja em Conversas antes de postar.`;
}
