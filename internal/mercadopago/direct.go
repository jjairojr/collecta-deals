package mercadopago

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"time"
)

// readRetryWait é a espera antes de repetir uma leitura (G1326): a mesma da biblioteca do
// Mercado Pago. É variável só para os testes não esperarem 2 s.
var readRetryWait = 2 * time.Second

// readAttempts é quantas vezes uma leitura vai ao Mercado Pago. A biblioteca ia até 4;
// aqui é uma repetição curta, porque quem chama já tenta de novo: a checagem dos vencidos
// volta em até 30 min, e o JÁ PAGUEI, quando a pessoa toca de novo.
const readAttempts = 2

// retryStatus são as respostas que a biblioteca repetia: muitas chamadas e servidor fora.
var retryStatus = map[int]bool{
	http.StatusTooManyRequests:     true,
	http.StatusInternalServerError: true,
	http.StatusBadGateway:          true,
	http.StatusServiceUnavailable:  true,
	http.StatusGatewayTimeout:      true,
}

// getDirect faz um GET na API do Mercado Pago, sem a biblioteca, e devolve o código e o
// corpo (até 1 MB). Só leitura: repetir não muda nada lá. Repete uma vez, depois de
// readRetryWait, quando veio 429 ou 5xx ou a conexão caiu. Não repete o que demorou, para
// a espera não dobrar, nem quando o prazo de quem chama não cabe a espera. O erro de rede
// sai sem o endereço, que traz a busca.
func (c *Client) getDirect(ctx context.Context, path string, query url.Values) (int, []byte, error) {
	base := c.apiBase
	if base == "" {
		base = APIBase
	}
	target := base + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	httpClient := c.http
	if httpClient == nil {
		httpClient = &http.Client{Timeout: paymentReadTimeout}
	}
	for attempt := 1; ; attempt++ {
		status, raw, err := c.getOnce(ctx, httpClient, target)
		if attempt >= readAttempts || !worthRetry(ctx, status, err) {
			return status, raw, err
		}
		if deadline, ok := ctx.Deadline(); ok && time.Until(deadline) <= readRetryWait {
			return status, raw, err
		}
		select {
		case <-ctx.Done():
			return status, raw, err
		case <-time.After(readRetryWait):
		}
	}
}

func (c *Client) getOnce(ctx context.Context, httpClient *http.Client, target string) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return 0, nil, errBadAddress
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Accept", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		// O url.Error traz o endereço; só o motivo vai adiante.
		var call *url.Error
		if errors.As(err, &call) {
			err = call.Err
		}
		return 0, nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return 0, nil, err
	}
	return resp.StatusCode, raw, nil
}

// errBadAddress é o endereço que nem dá para montar: não é falha do Mercado Pago.
var errBadAddress = errors.New("endereço inválido")

// worthRetry: 429 e 5xx (fora o 501) e conexão que caiu. Demora, cancelamento e endereço
// inválido não mudam na segunda vez.
func worthRetry(ctx context.Context, status int, err error) bool {
	if ctx.Err() != nil {
		return false
	}
	if err == nil {
		return retryStatus[status]
	}
	if errors.Is(err, errBadAddress) || errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return false
	}
	var timeout interface{ Timeout() bool }
	return !(errors.As(err, &timeout) && timeout.Timeout())
}
