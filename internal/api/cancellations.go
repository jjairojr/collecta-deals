package api

import (
	"net/http"
	"sort"

	"opdeals/internal/trades"
)

// cancellationRow é um cancelamento de venda (G1331) com o jogo do livro, para a
// aba "Canceladas" das vendas e para leitura de fora (só leitura).
type cancellationRow struct {
	trades.Cancellation
	Game     string `json:"game"`
	GameName string `json:"gameName"`
}

type cancellationsResponse struct {
	Cancellations []cancellationRow `json:"cancellations"`
}

// handleTradesCancellations lista as vendas canceladas de todos os livros, com
// os acessórios uma vez só, da mais nova à mais velha. Só lê: não grava nada.
func (s *Server) handleTradesCancellations(w http.ResponseWriter, r *http.Request) {
	resp := cancellationsResponse{Cancellations: []cancellationRow{}}
	add := func(st *trades.Store, id, name string) error {
		all, err := st.Cancellations()
		if err != nil {
			return err
		}
		for _, c := range all {
			// Venda de antes de 30/10 não tem o campo do canal: deduz como a lista de
			// vendas faz, só na resposta. O arquivo de cancelados fica como está.
			// A baixa vem antes: WriteOffOf só deduz quando o canal está vazio.
			c.Sale.WriteOff = trades.WriteOffOf(c.Sale)
			c.Sale.Channel = trades.ChannelOf(c.Sale)
			resp.Cancellations = append(resp.Cancellations, cancellationRow{Cancellation: c, Game: id, GameName: name})
		}
		return nil
	}
	for _, id := range s.orderedGameIDs() {
		gs := s.games[id]
		if gs.Trades == nil {
			continue
		}
		if err := add(gs.Trades, gs.Game.ID, gs.Game.Name); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	if s.accessories != nil {
		if err := add(s.accessories, accessoryGameID, accessoryGameLabel); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
	}
	sort.SliceStable(resp.Cancellations, func(i, j int) bool {
		return resp.Cancellations[i].At.After(resp.Cancellations[j].At)
	})
	writeJSON(w, resp)
}
