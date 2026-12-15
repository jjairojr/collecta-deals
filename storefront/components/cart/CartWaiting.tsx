/**
 * Enquanto o carrinho não chega, nada de "vazio" piscando: no checkout e no carrinho (lote 245).
 * Ocupa a altura da tela: o rodapé não aparece para pular quando o carrinho entra.
 */
export default function CartWaiting() {
  return (
    <p role="status" className="min-h-screen text-center font-pixel text-[10px] text-brand-soft animate-blink">
      CARREGANDO SEU CARRINHO...
    </p>
  );
}
