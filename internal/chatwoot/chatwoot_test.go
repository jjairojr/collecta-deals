package chatwoot

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"testing"
	"time"
)

var t0 = time.Date(2026, 11, 30, 16, 0, 0, 0, time.UTC)

func sign(secret, ts string, body []byte) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(ts + "."))
	m.Write(body)
	return "sha256=" + hex.EncodeToString(m.Sum(nil))
}

func TestVerify(t *testing.T) {
	body := []byte(`{"event":"message_created"}`)
	ts := func(d time.Duration) string { return strconv.FormatInt(t0.Add(d).Unix(), 10) }
	ok := ts(0)
	for name, c := range map[string]struct {
		secret, sig, ts string
		body            []byte
		want            error
	}{
		"certa":                       {"s", sign("s", ok, body), ok, body, nil},
		"5 min atrasada":              {"s", sign("s", ts(-MaxSkew), body), ts(-MaxSkew), body, nil},
		"mais de 5 min":               {"s", sign("s", ts(-MaxSkew-time.Second), body), ts(-MaxSkew - time.Second), body, ErrStale},
		"do futuro":                   {"s", sign("s", ts(MaxSkew+time.Second), body), ts(MaxSkew + time.Second), body, ErrStale},
		"outro segredo":               {"s", sign("x", ok, body), ok, body, ErrSignature},
		"corpo trocado":               {"s", sign("s", ok, body), ok, []byte(`{"event":"outro"}`), ErrSignature},
		"hora trocada":                {"s", sign("s", ok, body), ts(time.Minute), body, ErrSignature},
		"sem hora":                    {"s", sign("s", "", body), "", body, ErrSignature},
		"sem sha256=":                 {"s", sign("s", ok, body)[7:], ok, body, ErrSignature},
		"sem assinatura":              {"s", "", ok, body, ErrSignature},
		"assinatura que não é hexa":   {"s", "sha256=zz", ok, body, ErrSignature},
		"segredo vazio nunca confere": {"", sign("", ok, body), ok, body, ErrSignature},
		"só o corpo, sem a hora":      {"s", "sha256=" + fmt.Sprintf("%x", sha256.Sum256(body)), ok, body, ErrSignature},
	} {
		if err := Verify(c.secret, c.sig, c.ts, c.body, t0); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, quero %v", name, err, c.want)
		}
	}
}

func TestParseOnlyNewCustomerMessages(t *testing.T) {
	for body, want := range map[string]bool{
		`{"event":"message_created","message_type":"incoming","conversation":{"id":7},"content":"oi","sender":{"phone_number":"+5562999990001"}}`: true,
		`{"event":"message_created","message_type":0,"conversation":{"id":7}}`:                                                                    true,
		`{"event":"message_created","message_type":"outgoing","conversation":{"id":7}}`:                                                           false, // da loja, ou eco do celular
		`{"event":"message_created","message_type":1,"conversation":{"id":7}}`:                                                                    false,
		`{"event":"message_created","message_type":"template","conversation":{"id":7}}`:                                                           false,
		`{"event":"message_created","message_type":"incoming","private":true,"conversation":{"id":7}}`:                                            false,
		`{"event":"message_updated","message_type":"incoming","conversation":{"id":7}}`:                                                           false,
		`{"event":"message_created","message_type":"incoming"}`:                                                                                   false,
		`{"event":"message_created","conversation":{"id":7}}`:                                                                                     false,
		`{}`: false,
	} {
		if n, ok, err := Parse([]byte(body)); err != nil || ok != want || (ok && n.Conversation != 7) {
			t.Errorf("%s: %+v %v %v", body, n, ok, err)
		}
	}
	if _, _, err := Parse([]byte(`{"content":"62 99999-0001`)); err == nil || err.Error() != "corpo ilegível" {
		t.Fatalf("o erro não cita o conteúdo: %v", err)
	}
}

func TestInboxGroupsAndIgnoresRepeats(t *testing.T) {
	b := NewInbox()
	if !b.Add("d1", 7, t0) || b.Add("d1", 7, t0.Add(time.Second)) {
		t.Fatal("o mesmo aviso conta uma vez")
	}
	b.Add("d2", 7, t0.Add(10*time.Second))
	if n, _ := b.Waiting(t0.Add(29 * time.Second)); n != 0 {
		t.Fatal("espera a pessoa parar de escrever")
	}
	n, at := b.Waiting(t0.Add(30 * time.Second))
	if n != 1 || !at.Equal(t0) {
		t.Fatalf("uma conversa, desde a primeira mensagem: %d %v", n, at)
	}
	b.Add("", 8, t0.Add(time.Minute))
	b.Add("", 8, t0.Add(time.Minute)) // sem número de entrega: não há como saber, conta
	if n, _ := b.Waiting(t0.Add(2 * time.Minute)); n != 2 {
		t.Fatalf("duas conversas: %d", n)
	}
	if !b.Add("d1", 7, t0.Add(seenKeep+time.Minute)) {
		t.Fatal("o número da entrega não fica para sempre na memória")
	}
	for i := int64(100); i < 100+maxWaits+50; i++ {
		b.Add("", i, t0.Add(time.Hour+time.Duration(i)*time.Second))
	}
	if len(b.first) != maxWaits || len(b.last) != maxWaits {
		t.Fatalf("a memória tem teto: %d %d", len(b.first), len(b.last))
	}
}

func TestChannelNeverBoth(t *testing.T) {
	for in, want := range map[string]Channel{"": ChannelWeb, " ": ChannelWeb, "web": ChannelWeb, "WEB": ChannelWeb, "chatwoot": ChannelChatwoot, "teste": ChannelTest,
		"web,chatwoot": ChannelNone, "ambos": ChannelNone, "1": ChannelNone} {
		if got := ChannelFrom(func(string) string { return in }); got != want {
			t.Errorf("%q = %s", in, got)
		}
	}
}

func TestInboxDoneKeepsNewerMessage(t *testing.T) {
	b := NewInbox()
	b.Add("a", 7, t0)
	b.Done(7, t0)
	b.Add("b", 8, t0)
	b.Done(8, t0.Add(time.Second))
	if n, at := b.Waiting(t0.Add(time.Minute)); n != 1 || !at.Equal(t0) {
		t.Fatalf("a que chegou na hora da leitura fica: %d %v", n, at)
	}
}
