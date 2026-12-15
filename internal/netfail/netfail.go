// Package netfail diz em português por que uma chamada a outro serviço falhou, sem
// repetir o erro original: ele pode trazer o endereço chamado, com a busca, ou um pedaço
// da resposta.
package netfail

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/url"
)

// Kind serve ao log e às notas do pedido: só devolve um texto desta lista.
func Kind(err error) string {
	var (
		timeout net.Error
		dns     *net.DNSError
		syntax  *json.SyntaxError
		field   *json.UnmarshalTypeError
		call    *url.Error
	)
	switch {
	case errors.Is(err, context.Canceled):
		return "chamada cancelada"
	case errors.Is(err, context.DeadlineExceeded), errors.As(err, &timeout) && timeout.Timeout():
		return "tempo esgotado"
	case errors.As(err, &dns):
		return "servidor não encontrado"
	case errors.As(err, &syntax), errors.As(err, &field):
		return "resposta ilegível"
	case errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, io.EOF):
		return "resposta cortada"
	case errors.As(err, &call):
		return "falha de conexão"
	}
	return "falha de rede ou de leitura da resposta"
}
