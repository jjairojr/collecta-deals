package api

import "context"

// goBackground roda fn em segundo plano e conta para o Drain: num deploy, o servidor
// espera esse trabalho acabar antes de sair (G489). Um panic em fn vira a linha de
// onPanic, porque um panic numa goroutine derruba o servidor inteiro.
func (s *Server) goBackground(fn func(), onPanic func(r any)) {
	s.background.Add(1)
	go func() {
		defer s.background.Done()
		defer func() {
			if r := recover(); r != nil && onPanic != nil {
				onPanic(r)
			}
		}()
		fn()
	}()
}

// Drain espera o trabalho em segundo plano acabar. Devolve o erro do ctx se o prazo
// vencer antes: quem chama sai mesmo assim, para o Railway não precisar matar o
// processo. Não impede trabalho novo; quem chama já parou de receber requisições.
func (s *Server) Drain(ctx context.Context) error {
	done := make(chan struct{})
	go func() {
		s.background.Wait()
		close(done)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
