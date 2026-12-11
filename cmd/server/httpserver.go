package main

import (
	"net/http"
	"time"
)

// headerTimeout é o tempo que uma conexão tem para mandar o cabeçalho do pedido.
const headerTimeout = 10 * time.Second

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
