/**
 * G1290: o logo "COLLECTA" do topo no celular não cresce com a letra: até 28 px e no máximo 8,75%
 * da tela, sem o ajuste de texto do celular. A 320 ou mais, letra 100%, continua com 28 px.
 * Vale no topo da loja (Header) e no do checkout e do pedido (CheckoutHeader).
 */
export const LOGO_SIZE = "text-[min(28px,8.75vw)] [-webkit-text-size-adjust:none] [text-size-adjust:none]";
