package mercadopago

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/mercadopago/sdk-go/pkg/mperror"

	"opdeals/internal/netfail"
)

// A resposta do Mercado Pago pode repetir o comprador que foi no envio, e o erro daqui vai
// para o log, para as notas do pedido e para a resposta do aviso de pagamento. Por isso
// ele leva só o código HTTP, o tipo da falha e códigos da documentação, nunca o corpo nem
// o erro original embrulhado.

// otherCode é a causa que veio fora das listas abaixo.
const otherCode = "outro"

// paymentCodes são os códigos de erro do POST /v1/payments na documentação.
var paymentCodes = strings.Fields(`
	1 3 4 8 23 1000 2002 2004 2006 2007 2009 2034 2059 2062 2067 2072 2077 2123 2131
	3000 3001 3002 3003 3004 3005 3006 3007 3008 3009 3010 3011 3012 3013 3014 3015 3016 3017
	3018 3019 3020 3021 3022 3023 3024 3025 3026 3027 3028 3029 3030 3031 3032 3033 3034
	4000 4001 4002 4003 4004 4005 4006 4012 4013 4015 4016 4017 4018 4019 4020 4021 4022 4023
	4024 4025 4026 4027 4028 4029 4033 4037 4038 4039 4050 4051 4292 6033 7523`)

// preferenceCodes são os do POST /checkout/preferences.
var preferenceCodes = strings.Fields(`
	collector_does_not_comply_with_current_regulation invalid_collector_id invalid_sponsor_id
	invalid_collector_email invalid_operation_type invalid_expiration_date_to invalid_date
	invalid_expiration_date_from invalid_items invalid_back_urls invalid_payment_methods
	invalid_marketplace_fee invalid_id invalid_access_token invalid_shipments invalid_binary_mode`)

// failureCodes lê da resposta só os códigos conhecidos, separados por vírgula.
func failureCodes(raw []byte, known []string) string {
	var body struct {
		Error any `json:"error"`
		Cause []struct {
			Code any `json:"code"`
		} `json:"cause"`
	}
	if json.Unmarshal(raw, &body) != nil {
		return ""
	}
	var codes []string
	if code := fmt.Sprint(body.Error); slices.Contains(known, code) {
		codes = append(codes, code)
	}
	for _, c := range body.Cause {
		code := fmt.Sprint(c.Code)
		if !slices.Contains(known, code) {
			code = otherCode
		}
		if !slices.Contains(codes, code) {
			codes = append(codes, code)
		}
	}
	return strings.Join(codes, ",")
}

// withCodes completa "HTTP 400" com os códigos da resposta, quando há.
func withCodes(status int, raw []byte, known []string) string {
	if codes := failureCodes(raw, known); codes != "" {
		return fmt.Sprintf("HTTP %d, código %s", status, codes)
	}
	return fmt.Sprintf("HTTP %d", status)
}

// preferenceError vira a nota do pedido cancelado: diz ao balcão o que falhou.
func preferenceError(err error) error {
	var api *mperror.ResponseError
	if !errors.As(err, &api) {
		return fmt.Errorf("página de pagamento não criada, Mercado Pago sem resposta: %s", netfail.Kind(err))
	}
	result := withCodes(api.StatusCode, []byte(api.Message), preferenceCodes)
	if api.StatusCode >= 400 && api.StatusCode < 500 {
		return fmt.Errorf("página de pagamento recusada pelo Mercado Pago, %s", result)
	}
	return fmt.Errorf("página de pagamento não criada pelo Mercado Pago, %s", result)
}

func paymentError(id int64, err error) error {
	var api *mperror.ResponseError
	if errors.As(err, &api) {
		return fmt.Errorf("mercadopago payment %d: HTTP %d", id, api.StatusCode)
	}
	return fmt.Errorf("mercadopago payment %d: %s", id, netfail.Kind(err))
}
