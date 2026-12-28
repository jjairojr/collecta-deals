# Google Analytics 4 — Collecta storefront

O código já dispara todos os eventos abaixo. Tudo fica **desligado** até `NEXT_PUBLIC_GA_ID` existir no ambiente — sem a env, nenhum script do Google é carregado.

## Setup no dashboard (fazer uma vez)

1. **Criar a propriedade GA4** em [analytics.google.com](https://analytics.google.com):
   - Admin → Criar propriedade → nome "Collecta", fuso **America/Sao_Paulo**, moeda **BRL**.
   - Criar um **Web data stream** para `https://collectatcg.com.br` → copiar o **Measurement ID** (`G-XXXXXXXXXX`).
2. **Configurar a env na Vercel**: Settings → Environment Variables → `NEXT_PUBLIC_GA_ID = G-XXXXXXXXXX` (Production e Preview) → redeploy.
3. **Enhanced Measurement** (no data stream → engrenagem): deixar tudo ligado. Em *Site search*, garantir que o parâmetro `q` está na lista (é o que a busca do site usa na URL `/singles?q=...`).
4. **Key events (conversões)**: Admin → Events → marcar como key event:
   - `generate_lead` — clique em "Fechar pedido no WhatsApp" (conversão principal, leva o valor do carrinho).
   - `begin_checkout` — mesmo clique, no formato e-commerce (com itens).
   - Opcional: `add_to_cart`.
5. **Custom dimensions** (Admin → Custom definitions → Create, escopo **Event**):
   | Dimension name | Event parameter |
   |---|---|
   | Filter type | `filter_type` |
   | Filter value | `filter_value` |
   | Sort | `sort_id` |
   | Contact origin | `origin` |
   | Lead source | `lead_source` |
   | Trust target | `trust_target` |
6. **Retenção de dados**: Admin → Data settings → Data retention → **14 months**.
7. **Google Signals** (opcional): Admin → Data settings → Data collection → ativar, para demografia/interesses e cross-device.
8. **Search Console**: Admin → Product links → Search Console link, para ver queries orgânicas dentro do GA.

## O que é medido, e o que não é

- **Só o domínio da loja.** Prévia da Vercel e localhost não mandam nada ao GA nem ao Pixel (`lib/measure.ts`).
- **Navegador da equipe e dos agentes:** abra uma vez `https://www.collectatcg.com.br/?nao-medir=1` em cada navegador. Fica gravado nele e nada mais é medido; `?nao-medir=0` volta a medir. Não muda a tela nem a compra. Não vale para a compra paga que o servidor manda ao Meta (Conversions API).
- **Entrada direta na página:** o evento espera o GA (`lib/ga.ts`) e o Pixel (`lib/meta-pixel.ts`) existirem. Antes se perdia.
- Testes: `npm test`.

## Eventos disparados pelo código

### E-commerce (taxonomia recomendada do GA4 — alimenta os relatórios de Monetização)

| Evento | Quando | Onde no código |
|---|---|---|
| `page_view` | toda navegação (SPA incluída) | automático via `<GoogleAnalytics>` em `app/layout.tsx` |
| `view_item_list` | grade de singles/selados renderizada (browse, home, selados por jogo) | `SinglesBrowse`, `SealedGrid`, `TrackViewItemList` |
| `select_item` | clique num card de produto | `SingleCard`, `SealedCard` |
| `view_item` | abertura de página de produto | `SingleDetailView`, `SealedDetailView` |
| `add_to_cart` | + ADD no card, botão da página de produto ou oferta de kit do carrinho, só quando o carrinho cresce; leva a quantidade que entrou | `SingleCard`, `SingleDetailView`, `SealedDetailView`, `CartKitOffer` |
| `remove_from_cart` | "remover" no carrinho | `CartView` |
| `view_cart` | abertura do carrinho com itens | `CartView` |
| `begin_checkout` | uma vez por carrinho e por aba: no "FINALIZAR COMPRA", no "fechar pelo WhatsApp" do carrinho ou ao abrir o checkout, o que vier primeiro. Recarregar não conta; carrinho esvaziado conta de novo (`lib/checkout-once.ts`) | `CartView`, `CheckoutView` |
| `generate_lead` | mesmo clique, com `value` = total e `lead_source=whatsapp_checkout` | `CartView` |
| `add_to_wishlist` | coração na página da carta | `SingleDetailView` |
| `search` | busca no header | `Header` |

Itens carregam: `item_id` (slug), `item_name`, `item_category` (jogo), `item_category2` (`single`/`sealed`), `item_category3` (set/coleção), `item_variant` (condição · idioma), `price` em reais, `quantity`. Moeda sempre `BRL`.

### Customizados

| Evento | Parâmetros | Quando |
|---|---|---|
| `filter_change` | `filter_type` (jogo/colecao/estado/idioma), `filter_value`, `filter_active` | toggle de filtro no browse |
| `sort_change` | `sort_id` | troca de ordenação |
| `apply_coupon` | `coupon` (só o código promocional), `discount` | código aplicado ou cupom de indicação marcado no checkout. O código de indicação (IND-…) nunca vai: o cupom da carteira sai sem `coupon` (G1445) |
| `remove_coupon` | `coupon` (só o código promocional) | código ou cupom desmarcado no checkout; o da carteira sai sem `coupon` |
| `coupon_error` | `reason` | Go recusou o cupom (`coupon_invalid`) ou sessão caiu (`login_required`). `reason` é o rótulo fixo que o servidor manda (`reason`); sem ele, o texto (`message`). O texto da tela pode mudar sem mudar o rótulo (G1176) |
| `login_prompt` | `origin` (checkout) | clique em "Entre com sua conta Collecta" |
| `login` | `method=collecta` | login com a conta do app em `/conta/entrar` |
| `sign_up` | `method=collecta`, `referral` (bool) | conta criada em `/conta/criar` (pixel `CompleteRegistration`) |
| `logout` | — | botão Sair |
| `view_account` | `coupons_unlocked`, `coupons_locked`, `coupons_used`, `referrals` | abertura de `/conta` |
| `view_orders` | `orders` | abertura de `/conta/pedidos` |
| `view_order` | `order_status`, `value`, `with_coupon` | primeira carga de `/pedido/[id]` |
| `view_order_art` | `item_name` | clique na arte da carta na página do pedido |
| `share` | `method` (whatsapp/copy_code/copy_link), `content_type=referral` | compartilhar código de indicação em `/conta` |
| `view_store` | — | abertura de `/loja` |
| `get_directions` | `origin` (loja/footer) | clique no endereço / "Como chegar" |
| `social_click` | `network` (instagram), `origin` (loja/footer) | clique no Instagram |
| `whatsapp_contact` | `origin` (footer/loja/politica_devolucao/checkout_sem_frete) | clique em "Fale no WhatsApp" |
| `trust_view` | `origin` (carrinho/checkout/pagamento) | bloco "Tá com dúvida se somos confiáveis?" aparece na tela, uma vez por página (`TrustBlock`) |
| `trust_click` | `origin`, `trust_target` (`reel_<código>`, `loja`, `devolucao`, `whatsapp`, `instagram`) | toque num vídeo ou numa prova do bloco |
| `free_shipping_bar_view` | `place` (cart/toast/checkout), `missing_brl` (o que falta em reais no Pix, 0 se já é grátis) | a barra do frete grátis aparece, uma vez por tela (`BarViewEvent`) |
| `free_shipping_add_suggested` | `item_id`, `item_name`, `price`, `value`, `missing_brl`, `items` | "+ ADICIONAR" da faixa "Complete com" do carrinho pôs a carta (sai junto com o `add_to_cart` de `item_list_name` `carrinho_complete_com`) |
| `free_shipping_unlocked` | `place` (cart/toast/checkout), `value` (total no Pix) | um toque leva o total no Pix ao mínimo do frete grátis, uma vez por sessão (abrir o carrinho guardado não conta) |

## Validação

- Local: `NEXT_PUBLIC_GA_ID=G-XXXXXXXXXX npm run dev` — em dev todos os eventos vão com `debug_mode: true`, então aparecem em **Admin → DebugView** sem sujar os relatórios.
- Produção: aba Network filtrando `collect?v=2` mostra cada hit com o nome do evento (`en=`).

## Notas

- `send()` cria `window.dataLayer` antes de empurrar o evento: o gtag.js carrega depois da hidratação (`afterInteractive`), e sem isso todo evento disparado no mount em carga direta da página (`view_item`, `view_item_list`, `view_store`…) era descartado com o aviso "GA dataLayer does not exist". O gtag processa a fila quando carrega.

- Sem banner de consentimento por decisão de produto (2026-07); se um dia entrar, implementar Google Consent Mode v2 antes da tag.
- Checkout principal é o Mercado Pago: `generate_lead` com `lead_source=mercadopago` no clique em pagar e `purchase` disparado uma vez em `/pedido/[id]` quando o pedido aparece pago (dedupe por localStorage). O caminho WhatsApp continua com `lead_source=whatsapp_checkout` e sem `purchase`.

## Meta Pixel (anúncios no Instagram/Facebook)

Mesmo padrão do GA: desligado até `NEXT_PUBLIC_META_PIXEL_ID` existir no ambiente.

1. Pixel/conjunto de dados **Collecta TCG** no Gerenciador de Eventos do portfólio Collecta TCG — id `959341777245828`.
2. Vercel → Settings → Environment Variables → `NEXT_PUBLIC_META_PIXEL_ID = 959341777245828` (Production e Preview) → redeploy.
3. Verificar o domínio `collectatcg.com.br` em Configurações da empresa → Segurança da marca → Domínios (meta tag `facebook-domain-verification` entra em `metadata.verification.other` no `app/layout.tsx`).

`components/chrome/MetaPixel.tsx` carrega o script e dispara `PageView` no load e a cada troca de rota. Os eventos do GA são espelhados em `lib/analytics.ts` (`PIXEL_EVENTS`) como eventos padrão do pixel:

| GA | Pixel |
|---|---|
| `view_item` | `ViewContent` |
| `add_to_cart` | `AddToCart` |
| `add_to_wishlist` | `AddToWishlist` |
| `search` | `Search` |
| `begin_checkout` | `InitiateCheckout` |
| `generate_lead` | `Lead` (conversão principal: clique em "Fechar pedido no WhatsApp") |
| `whatsapp_contact` | `Contact` |
| `sign_up` | `CompleteRegistration` |

Validação: extensão **Meta Pixel Helper** no Chrome, ou Gerenciador de Eventos → Conjuntos de dados → Testar eventos.
