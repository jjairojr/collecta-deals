package main

import (
	"os"
	"strconv"
	"strings"

	"opdeals/internal/api"
	"opdeals/internal/checkoutfake"
	"opdeals/internal/collecta"
	"opdeals/internal/logx"
	"opdeals/internal/mercadopago"
	"opdeals/internal/orders"
	"opdeals/internal/shipping"
)

func buildCheckout(ordersPath, storefrontToken, collectaAPI, collectaToken string, logger *logx.Logger) (api.Checkout, error) {
	log := logger.WithPrefix("CHECKOUT")
	c := api.Checkout{
		Orders:          orders.NewStore(ordersPath, log),
		StorefrontToken: storefrontToken,
		WebhookSecret:   os.Getenv("MP_WEBHOOK_SECRET"),
		SiteURL:         os.Getenv("PUBLIC_SITE_URL"),
		APIURL:          os.Getenv("PUBLIC_API_URL"),
		FromCEP:         strings.TrimSpace(os.Getenv("SHIP_FROM_CEP")),
		CardPublicKey:   strings.TrimSpace(os.Getenv("MP_PUBLIC_KEY")),
		Log:             log,
	}
	c.CardInSite, _ = strconv.ParseBool(os.Getenv("MP_CARTAO_NO_SITE"))
	c.PixInSite, _ = strconv.ParseBool(os.Getenv("MP_PIX_NO_SITE"))
	if v := os.Getenv("FREE_SHIPPING_MIN_BRL"); v != "" {
		min, err := strconv.ParseFloat(v, 64)
		if err != nil {
			return c, err
		}
		c.FreeShippingMin = min
	}
	// Frete grátis por quantidade do booster da regra: vazio ou 0 = desligado (lote 165).
	if v := strings.TrimSpace(os.Getenv("FREE_SHIPPING_BOOSTER_QTY")); v != "" {
		qty, err := strconv.Atoi(v)
		if err != nil {
			return c, err
		}
		c.FreeShippingBoosterQty = qty
	}
	fake, _ := strconv.ParseBool(os.Getenv("CHECKOUT_FAKE"))
	if token := os.Getenv("MP_ACCESS_TOKEN"); token != "" {
		gw, err := mercadopago.New(token)
		if err != nil {
			return c, err
		}
		c.Gateway = gw
	} else if fake {
		c.Gateway = checkoutfake.NewGateway()
		log.Printf("CHECKOUT_FAKE=1 without MP_ACCESS_TOKEN: every order is auto-approved by a local stub gateway — never in production")
	} else {
		log.Printf("MP_ACCESS_TOKEN unset: checkout disabled, storefront keeps the WhatsApp handoff only")
	}
	if token := os.Getenv("MELHORENVIO_TOKEN"); token != "" {
		base := shipping.ProductionBase
		if sandbox, _ := strconv.ParseBool(os.Getenv("MELHORENVIO_SANDBOX")); sandbox {
			base = shipping.SandboxBase
		}
		c.Quoter = shipping.NewMelhorEnvio(base, token, os.Getenv("MELHORENVIO_CONTACT"))
	} else if fake {
		c.Quoter = checkoutfake.Quoter{}
		log.Printf("CHECKOUT_FAKE=1 without MELHORENVIO_TOKEN: freight is made up — never in production")
	} else {
		log.Printf("MELHORENVIO_TOKEN unset: shipping quotes disabled")
	}
	switch {
	case collectaAPI != "" && collectaToken != "":
		c.Coupons = collecta.New(collectaAPI, collectaToken)
	case fake:
		c.Coupons = checkoutfake.Coupons{}
		log.Printf("CHECKOUT_FAKE=1 without COLLECTA_API: every coupon is accepted by a local stub — never in production")
	case collectaAPI != "" || collectaToken != "":
		log.Printf("COLLECTA_API and COLLECTA_STORE_TOKEN must both be set: coupons disabled")
	default:
		log.Printf("COLLECTA_API unset: coupons disabled")
	}
	switch {
	case c.CardInSite && c.CardPublicKey == "":
		log.Printf("MP_CARTAO_NO_SITE=1 sem MP_PUBLIC_KEY: cartão segue pela página do Mercado Pago")
	case c.CardInSite:
		log.Printf("MP_CARTAO_NO_SITE=1: cartão pago no próprio site, Checkout Pro como reserva")
	}
	if c.PixInSite {
		log.Printf("MP_PIX_NO_SITE=1: Pix pago na página do pedido, Checkout Pro como reserva")
	}
	if c.WebhookSecret == "" {
		log.Printf("MP_WEBHOOK_SECRET unset: webhook notifications will be rejected")
	}
	return c, nil
}
