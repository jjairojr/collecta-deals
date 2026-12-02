// The seal and the struck-through panel price of a price action (Go:
// internal/api/price_actions.go), only when the panel price is really above the
// price charged. Prices come in reais from the API; the site keeps cents.
export function promoOf(it: { askBRL: number; wasBRL?: number; promo?: string }): {
  wasPrice?: number;
  promo?: string;
} {
  if (!it.wasBRL || it.wasBRL <= it.askBRL) {
    return {};
  }
  return { wasPrice: Math.round(it.wasBRL * 100), promo: it.promo || undefined };
}
