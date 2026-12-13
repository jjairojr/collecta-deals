package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"time"
)

// headerTimeout é o tempo que uma conexão tem para mandar o cabeçalho do pedido.
const headerTimeout = 10 * time.Second

// shutdownGrace é quanto o servidor espera, num deploy ou reinício, pelas requisições
// em andamento e pelo trabalho em segundo plano antes de sair (G489). Precisa ficar
// abaixo do prazo do Railway entre o SIGTERM e o SIGKILL, que é a variável
// RAILWAY_DEPLOYMENT_DRAINING_SECONDS do serviço (0 por padrão; ver o lote 153).
const shutdownGrace = 15 * time.Second

// newHTTPServer limita só a chegada do cabeçalho: quem abre a conexão e não termina
// de pedir é desligado, em vez de ocupar o servidor para sempre. Não há limite para
// o corpo nem para a resposta, porque foto grande em internet ruim e tela demorada
// são uso normal.
func newHTTPServer(addr string, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: headerTimeout,
	}
}

// serve atende em ln até ctx acabar (SIGTERM ou SIGINT). Aí para de aceitar conexões,
// espera as requisições em andamento (o releaseLater de cupom roda dentro delas) e
// depois o drain do trabalho em segundo plano, tudo dentro do mesmo prazo grace, e
// devolve nil. Prazo vencido vira linha no log e o processo sai mesmo assim, antes do
// SIGKILL. Um erro do próprio Serve volta como erro.
func serve(ctx context.Context, hs *http.Server, ln net.Listener, drain func(context.Context) error, grace time.Duration, logf func(string, ...any)) error {
	served := make(chan error, 1)
	go func() { served <- hs.Serve(ln) }()
	select {
	case err := <-served:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
	}
	start := time.Now()
	logf("desligando: esperando requisições e trabalho em segundo plano por até %v", grace)
	sctx, cancel := context.WithTimeout(context.Background(), grace)
	defer cancel()
	if err := hs.Shutdown(sctx); err != nil {
		logf("desligando: requisições ainda em andamento no fim do prazo (%v)", err)
	}
	if err := drain(sctx); err != nil {
		logf("desligando: trabalho em segundo plano ainda em andamento no fim do prazo (%v)", err)
	}
	logf("desligado em %v", time.Since(start).Round(time.Millisecond))
	return nil
}
