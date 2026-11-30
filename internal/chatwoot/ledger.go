package chatwoot

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const ledgerKeep = 30 * 24 * time.Hour

// Sent é uma mensagem do robô: número da conversa, número da mensagem e hora. Sem
// telefone, nome ou texto. Message zero é envio sem confirmação.
type Sent struct {
	Conversation int64     `json:"conversa"`
	Message      int64     `json:"mensagem,omitempty"`
	At           time.Time `json:"em"`
}

// Ledger é o registro do que o robô mandou. O que está na conversa e não está aqui foi
// escrito por uma pessoa.
type Ledger struct {
	path string
	mu   sync.Mutex
}

func NewLedger(path string) *Ledger { return &Ledger{path: path} }

func (l *Ledger) load() ([]Sent, error) {
	data, err := os.ReadFile(l.path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, errors.New("registro de envios ilegível")
	}
	var out []Sent
	if json.Unmarshal(data, &out) != nil {
		return nil, errors.New("registro de envios ilegível")
	}
	return out, nil
}

func (l *Ledger) persist(all []Sent) error {
	if err := os.MkdirAll(filepath.Dir(l.path), 0o755); err != nil {
		return errors.New("registro de envios não gravou")
	}
	data, err := json.Marshal(all)
	if err != nil {
		return err
	}
	tmp := l.path + ".tmp"
	if os.WriteFile(tmp, data, 0o600) != nil || os.Rename(tmp, l.path) != nil {
		return errors.New("registro de envios não gravou")
	}
	return nil
}

func (l *Ledger) All() ([]Sent, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.load()
}

// Reserve grava a intenção antes do envio: se algo cair no meio, o envio conta.
func (l *Ledger) Reserve(conversation int64, at time.Time) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	all, err := l.load()
	if err != nil {
		return err
	}
	kept := all[:0]
	for _, s := range all {
		if at.Sub(s.At) <= ledgerKeep {
			kept = append(kept, s)
		}
	}
	return l.persist(append(kept, Sent{Conversation: conversation, At: at}))
}

// Confirm põe o número da mensagem na última reserva da conversa.
func (l *Ledger) Confirm(conversation, message int64) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	all, err := l.load()
	if err != nil {
		return err
	}
	for i := len(all) - 1; i >= 0; i-- {
		if all[i].Conversation == conversation && all[i].Message == 0 {
			all[i].Message = message
			return l.persist(all)
		}
	}
	return errors.New("envio sem reserva")
}
