package shipping

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"slices"
	"strings"
)

// Os erros da cotação vão para o log do servidor, e a resposta ou o endereço do Melhor
// Envio podem citar o CEP do cliente (G690). Por isso o erro leva só o código HTTP, o
// tipo da falha e nomes de campo conhecidos, nunca o texto que veio de fora nem o erro
// original embrulhado.

var errUnreadable = errors.New("melhor envio: HTTP 200, resposta ilegível")

// connError diz por que não houve resposta, ou por que ela parou no meio.
func connError(err error) error {
	var dns *net.DNSError
	kind := "falha de conexão"
	switch {
	case errors.Is(err, context.Canceled):
		kind = "cotação cancelada antes da resposta"
	case timedOut(err):
		kind = "tempo esgotado"
	case errors.As(err, &dns):
		kind = "servidor não encontrado"
	case errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, io.EOF):
		kind = "resposta cortada"
	}
	return errors.New("melhor envio: " + kind)
}

func timedOut(err error) bool {
	var n net.Error
	return errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &n) && n.Timeout())
}

func statusError(status int, raw []byte) error {
	if fields := refusedFields(status, raw); len(fields) > 0 {
		return fmt.Errorf("melhor envio: HTTP %d, campos recusados: %s", status, strings.Join(fields, ", "))
	}
	return fmt.Errorf("melhor envio: HTTP %d", status)
}

// quoteFields são os campos do calculateRequest, sem o número do item.
var quoteFields = []string{
	"from", "from.postal_code", "to", "to.postal_code", "postal_code",
	"products", "products.id", "products.width", "products.height", "products.length",
	"products.weight", "products.insurance_value", "products.quantity",
	"options", "options.receipt", "options.own_hand", "services",
}

// refusedFields lê só as chaves de "errors" na recusa por validação. "products.0.weight"
// vira "products.weight", e o que não está em quoteFields vira "outro".
func refusedFields(status int, raw []byte) []string {
	if status != http.StatusUnprocessableEntity {
		return nil
	}
	var body struct {
		Errors map[string]json.RawMessage `json:"errors"`
	}
	if json.Unmarshal(raw, &body) != nil {
		return nil
	}
	out := make([]string, 0, len(body.Errors))
	for key := range body.Errors {
		name := fieldName(key)
		if !slices.Contains(out, name) {
			out = append(out, name)
		}
	}
	slices.Sort(out)
	return out
}

func fieldName(key string) string {
	parts := slices.DeleteFunc(strings.Split(key, "."), func(p string) bool {
		return p != "" && strings.Trim(p, "0123456789") == ""
	})
	if name := strings.Join(parts, "."); slices.Contains(quoteFields, name) {
		return name
	}
	return "outro"
}
