package api

import "context"

// goBackground roda fn em segundo plano e conta para o Drain: num deploy, o servidor
// espera esse trabalho acabar antes de sair (G489). Um panic em fn vira a linha de
// onPanic, porque um panic numa goroutine derruba o servidor inteiro. Depois que o
// Drain começou, fn ainda roda, mas sem contar: somar ao WaitGroup durante o Wait é
// uso proibido, e o processo já está saindo.
func (s *Server) goBackground(fn func(), onPanic func(r any)) {
	s.drainMu.Lock()
	counted := !s.draining
	if counted {
		s.background.Add(1)
	}
	s.drainMu.Unlock()
	go func() {
		if counted {
			defer s.background.Done()
		}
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
// processo. Trabalho que começa depois do Drain não é esperado.
func (s *Server) Drain(ctx context.Context) error {
	s.drainMu.Lock()
	s.draining = true
	s.drainMu.Unlock()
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
