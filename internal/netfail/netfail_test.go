package netfail

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/url"
	"strings"
	"testing"
)

func TestKindNamesTheFailureWithoutRepeatingIt(t *testing.T) {
	const secret = "https://api.test/busca?q=Beatriz"
	call := func(err error) error {
		return fmt.Errorf("cliente: %w", &url.Error{Op: "Get", URL: secret, Err: err})
	}
	var number struct{ N int }
	for want, errs := range map[string][]error{
		"chamada cancelada":                       {call(context.Canceled)},
		"tempo esgotado":                          {call(context.DeadlineExceeded), call(&net.DNSError{Name: secret, IsTimeout: true})},
		"servidor não encontrado":                 {call(&net.DNSError{Name: secret, IsNotFound: true})},
		"resposta ilegível":                       {json.Unmarshal([]byte("<html>Beatriz"), &number), json.Unmarshal([]byte(`{"n":"Beatriz"}`), &number)},
		"resposta cortada":                        {call(io.EOF), io.ErrUnexpectedEOF},
		"falha de conexão":                        {call(errors.New("recusada"))},
		"falha de rede ou de leitura da resposta": {errors.New(secret)},
	} {
		for _, err := range errs {
			got := Kind(err)
			if got != want || strings.Contains(got, "Beatriz") {
				t.Errorf("Kind(%v) = %q; quero %q", err, got, want)
			}
		}
	}
}
