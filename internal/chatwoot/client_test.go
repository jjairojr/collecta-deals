package chatwoot_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	. "opdeals/internal/chatwoot"
	"opdeals/internal/chatwootfake"
)

const testPhone = "+5562988887777"

var (
	noon = time.Date(2026, 11, 30, 15, 0, 0, 0, time.UTC)
	ctx  = context.Background()
)

func fake(t *testing.T) (*chatwootfake.Server, *Client) {
	t.Helper()
	f := chatwootfake.New()
	t.Cleanup(f.Close)
	f.AddConversation(7, chatwootfake.Inbox, "pending", testPhone, true, noon.Unix())
	f.AddConversation(8, chatwootfake.Inbox, "pending", "+5562999990001", true, noon.Unix())
	f.AddConversation(9, 99, "pending", testPhone, true, noon.Unix())
	f.AddConversation(10, chatwootfake.Inbox, "open", testPhone, true, noon.Unix())
	f.AddConversation(11, chatwootfake.Inbox, "pending", "", true, noon.Unix())
	f.AddConversation(12, chatwootfake.Inbox, "pending", "+6288887777", true, noon.Unix())
	return f, NewClient(f.URL, ConfigFrom(chatwootfake.Env))
}

func TestConfigOffByDefault(t *testing.T) {
	if c := ConfigFrom(func(string) string { return "" }); c.CanRead() || c.CanNote() {
		t.Fatal("sem variável não lê nem escreve")
	}
	for _, drop := range []string{EnvAccount, EnvInbox, EnvReadToken, EnvTestPhones, EnvBotToken} {
		c := ConfigFrom(func(n string) string {
			if n == drop {
				return ""
			}
			return chatwootfake.Env(n)
		})
		if c.CanNote() || (c.CanRead() && drop != EnvBotToken) {
			t.Errorf("sem %s", drop)
		}
	}
	for raw, want := range map[string]int{"": 0, "62 98888-7777, +55 (62) 98888-7777": 1, "62 98888-7777,x": 0, "123": 0, "62 98888-0001": 1,
		"62 9888-0001,62 9888-0002,62 9888-0003,62 9888-0004,62 9888-0005":              5,
		"62 9888-0001,62 9888-0002,62 9888-0003,62 9888-0004,62 9888-0005,62 9888-0006": 0} {
		c := ConfigFrom(func(n string) string {
			if n == EnvTestPhones {
				return raw
			}
			return "1"
		})
		if len(c.TestPhones) != want {
			t.Errorf("%q = %d, quero %d", raw, len(c.TestPhones), want)
		}
	}
	for phone, want := range map[string]string{testPhone: "6288887777", "+556288887777": "6288887777", "62988887777": "", "+12988887777": "", "": ""} {
		if got := PhoneKeyOf(phone); got != want {
			t.Errorf("%q = %q", phone, got)
		}
	}
}

func TestReadsOnlyTestPhonesOfThisInbox(t *testing.T) {
	f, c := fake(t)
	for i := int64(100); i < 160; i++ {
		f.AddConversation(i, chatwootfake.Inbox, "pending", "+5562999990001", true, 1)
	}
	f.AddConversation(170, chatwootfake.Inbox, "pending", "+556288887777", true, 1)
	list, err := c.Conversations(ctx, "pending")
	if err != nil || len(list) != 2 || list[0].ID != 7 || list[1].ID != 170 {
		t.Fatalf("%+v %v", list, err)
	}
	for id, want := range map[int64]error{7: nil, 8: ErrNotFound, 9: ErrNotFound, 10: nil, 11: ErrNotFound, 12: ErrNotFound, 13: ErrNotFound, 0: ErrNotFound} {
		if _, err := c.Conversation(ctx, id); !errors.Is(err, want) {
			t.Errorf("conversa %d: %v", id, err)
		}
		if _, err := c.Messages(ctx, id, noon); !errors.Is(err, want) {
			t.Errorf("mensagens %d: %v", id, err)
		}
		if err := c.Note(ctx, id, "oi"); !errors.Is(err, want) {
			t.Errorf("nota %d: %v", id, err)
		}
	}
	if got := len(f.Writes()); got != 2 {
		t.Fatalf("só 7 e 10 receberam nota: %d", got)
	}
}

func TestMessagesAllOrNothing(t *testing.T) {
	for _, oldest := range []bool{false, true} {
		f, c := fake(t)
		f.OldestFirst = oldest
		for i := range 65 {
			f.AddMessage(7, i%2, "m", noon.Add(time.Duration(i-65)*time.Hour).Unix())
		}
		msgs, err := c.Messages(ctx, 7, noon.Add(-12*time.Hour))
		if err != nil || len(msgs) < 12 {
			t.Fatalf("%d %v", len(msgs), err)
		}
		if last := msgs[len(msgs)-1]; !last.At().Equal(noon.Add(-time.Hour)) {
			t.Fatalf("oldest=%v: falta a última: %v", oldest, last.At())
		}
		for i := 1; i < len(msgs); i++ {
			if msgs[i].ID <= msgs[i-1].ID {
				t.Fatal("fora de ordem")
			}
		}
		all, err := c.Messages(ctx, 7, time.Time{})
		if err != nil || len(all) != 65 {
			t.Fatalf("%d %v", len(all), err)
		}
	}
	f, c := fake(t)
	for range 400 {
		f.AddMessage(7, 0, "m", noon.Unix())
	}
	if _, err := c.Messages(ctx, 7, noon.Add(-time.Hour)); !errors.Is(err, ErrIncomplete) {
		t.Fatalf("conversa grande demais não vem pela metade: %v", err)
	}
	f, c = fake(t)
	f.AddRaw(7, map[string]any{"message_type": 0, "content": "sem hora"})
	if _, err := c.Messages(ctx, 7, noon); !errors.Is(err, ErrIncomplete) {
		t.Fatalf("mensagem sem hora: %v", err)
	}
}

func TestNoteIsAlwaysInternal(t *testing.T) {
	f, c := fake(t)
	if err := c.Note(ctx, 7, " confere o preço "); err != nil {
		t.Fatal(err)
	}
	b := f.Writes()[0].Body
	if b["private"] != true || b["content"] != "confere o preço" || len(b) != 3 {
		t.Fatalf("%v", b)
	}
	for _, text := range []string{"", "  ", strings.Repeat("a", MaxNote+1)} {
		if c.Note(ctx, 7, text) == nil {
			t.Error("nota aceita:", len(text))
		}
	}
	if len(f.Writes()) != 1 {
		t.Fatal("nota recusada não sai")
	}
	f.PublicNote = true
	if err := c.Note(ctx, 7, "x"); !errors.Is(err, ErrNotPrivate) {
		t.Fatalf("%v", err)
	}
}

func TestErrorsNeverCarryData(t *testing.T) {
	f, c := fake(t)
	for _, st := range []int{401, 403, 429, 500, 302} {
		f.Status = st
		if _, err := c.Conversations(ctx, "pending"); err == nil || strings.Contains(err.Error(), "8888") || strings.Contains(err.Error(), "http") {
			t.Errorf("%d: %v", st, err)
		}
	}
	f.Close()
	if err := c.Note(ctx, 7, "segredo"); err == nil || strings.Contains(err.Error(), "http") || strings.Contains(err.Error(), "segredo") {
		t.Errorf("sem rede: %v", err)
	}
}

func TestNeverFollowsRedirect(t *testing.T) {
	hits := 0
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits++ }))
	defer other.Close()
	from := httptest.NewServer(http.RedirectHandler(other.URL, http.StatusFound))
	defer from.Close()
	if _, err := NewClient(from.URL, ConfigFrom(chatwootfake.Env)).Conversations(ctx, "pending"); err == nil || hits != 0 {
		t.Fatalf("%v %d", err, hits)
	}
}

func TestFromCustomer(t *testing.T) {
	n := func(i int) *int { return &i }
	for want, list := range map[bool][]Message{
		true:  {{Type: n(0)}, {Type: n(0), SenderType: "Contact"}},
		false: {{}, {Type: n(1)}, {Type: n(2)}, {Type: n(3)}, {Type: n(9)}, {Type: n(0), Private: true}, {Type: n(0), SenderType: "User"}},
	} {
		for i, m := range list {
			if m.FromCustomer() != want {
				t.Errorf("%v %d", want, i)
			}
		}
	}
}
