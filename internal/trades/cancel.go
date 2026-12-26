package trades

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"time"
)

// Cancelar venda (G1331). A venda cancelada sai do livro, como no desfazer, e
// fica registrada num arquivo à parte, ao lado do livro: <livro>.cancelados.json.
// Assim ela some de vendas, lucro, financeiro e relatórios sem mudar o formato do
// livro (regra 4), e o registro guarda a venda como estava, quem, quando, o
// motivo e a opção. O arquivo novo começa vazio: livro antigo sem ele lê igual.

const (
	// CancelRestock devolve as unidades ao estoque, como o desfazer.
	CancelRestock = "devolver"
	// CancelDuplicate apaga um lançamento duplicado sem mexer no estoque.
	CancelDuplicate = "duplicada"
)

// CancelReasonMax limita o motivo, que é texto livre.
const CancelReasonMax = 200

var ErrCancelOption = errors.New("opção de cancelamento desconhecida")

var ErrCancelReason = errors.New("diga o motivo do cancelamento")

// ErrSemLastro recusa devolver uma venda lançada sem lastro (G1332, decisão do
// CEO): ela não tirou unidade do estoque, e devolver criaria um lote que não existe.
var ErrSemLastro = errors.New("Esta venda foi lançada sem lastro e não tirou unidade do estoque. Use Apagar lançamento.")

// Cancellation é o registro de uma venda cancelada.
type Cancellation struct {
	SaleID string    `json:"saleID"`
	Option string    `json:"option"`
	Reason string    `json:"reason"`
	By     string    `json:"by,omitempty"`
	At     time.Time `json:"at"`
	// Sale é a venda como estava antes de cancelar.
	Sale Trade `json:"sale"`
	// RestoredID é o lote que recebeu as unidades de volta (só em "devolver").
	RestoredID string `json:"restoredID,omitempty"`
}

// CancelInput é o que o painel manda.
type CancelInput struct {
	Option string
	Reason string
	By     string
}

// Cancelled é o resultado de Cancel. Already diz que a venda já tinha sido
// cancelada antes: nada mudou agora, e Cancellation é o registro de antes.
type Cancelled struct {
	Cancellation Cancellation
	Restored     Trade
	Already      bool
}

func (s *Store) cancelPath() string {
	return strings.TrimSuffix(s.path, ".json") + ".cancelados.json"
}

func (s *Store) loadCancellations() ([]Cancellation, error) {
	body, err := os.ReadFile(s.cancelPath())
	if os.IsNotExist(err) {
		return []Cancellation{}, nil
	}
	if err != nil {
		return nil, err
	}
	var out []Cancellation
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func (s *Store) persistCancellations(all []Cancellation) error {
	body, err := json.MarshalIndent(all, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.cancelPath() + ".tmp"
	if err := os.WriteFile(tmp, body, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.cancelPath())
}

// Cancellations lista as vendas canceladas deste livro, da mais nova à mais velha.
func (s *Store) Cancellations() ([]Cancellation, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	all, err := s.loadCancellations()
	if err != nil {
		return nil, err
	}
	out := make([]Cancellation, len(all))
	for i := range all {
		out[len(all)-1-i] = all[i]
	}
	return out, nil
}

// Cancel cancela a venda id. Com "devolver", as unidades voltam ao lote de
// origem, como no Unsell; com "duplicada", a linha sai sem mexer no estoque.
// Venda do site dá ErrSiteSale: ela se cancela no pedido. Devolver uma venda
// sem lastro dá ErrSemLastro, sem mexer em nada. Repetir o pedido
// (clique duplo, dois ao mesmo tempo) devolve o registro de antes com Already, sem
// mexer no estoque de novo: tudo acontece sob o mesmo trinco do livro.
func (s *Store) Cancel(id string, in CancelInput) (Cancelled, error) {
	in.Option = strings.TrimSpace(in.Option)
	in.Reason = strings.TrimSpace(in.Reason)
	in.By = strings.TrimSpace(in.By)
	s.mu.Lock()
	defer s.mu.Unlock()
	done, err := s.loadCancellations()
	if err != nil {
		return Cancelled{}, err
	}
	for _, c := range done {
		if c.SaleID == id {
			return Cancelled{Cancellation: c, Already: true}, nil
		}
	}
	all, err := s.load()
	if err != nil {
		return Cancelled{}, err
	}
	at := -1
	for i := range all {
		if all[i].ID == id {
			at = i
			break
		}
	}
	if at < 0 {
		return Cancelled{}, ErrNotFound
	}
	sale := all[at]
	if sale.Status != "sold" {
		return Cancelled{}, ErrNotSold
	}
	if ChannelOf(sale) == ChannelSite {
		return Cancelled{}, ErrSiteSale
	}
	if in.Option != CancelRestock && in.Option != CancelDuplicate {
		return Cancelled{}, ErrCancelOption
	}
	if in.Reason == "" {
		return Cancelled{}, ErrCancelReason
	}
	if in.Option == CancelRestock && sale.SemLastro {
		return Cancelled{}, ErrSemLastro
	}
	if r := []rune(in.Reason); len(r) > CancelReasonMax {
		in.Reason = string(r[:CancelReasonMax])
	}
	if r := []rune(in.By); len(r) > 60 {
		in.By = string(r[:60])
	}
	now := time.Now()
	var out []Trade
	var restored Trade
	if in.Option == CancelRestock {
		out, restored = unsellAt(all, at, now)
	} else {
		out = append(all[:at:at], all[at+1:]...)
	}
	rec := Cancellation{SaleID: id, Option: in.Option, Reason: in.Reason, By: in.By, At: now, Sale: sale, RestoredID: restored.ID}
	// O registro vai antes do livro: se o livro não gravar, o registro sai de novo
	// e nada mudou. O contrário deixaria estoque devolvido sem registro.
	if err := s.persistCancellations(append(done, rec)); err != nil {
		return Cancelled{}, err
	}
	if err := s.persist(out); err != nil {
		if rerr := s.persistCancellations(done); rerr != nil {
			return Cancelled{}, errors.Join(err, rerr)
		}
		return Cancelled{}, err
	}
	return Cancelled{Cancellation: rec, Restored: restored}, nil
}
