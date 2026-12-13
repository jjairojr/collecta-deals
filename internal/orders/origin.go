package orders

import (
	"regexp"
	"strings"
	"time"
	"unicode"
)

// Origin é de onde veio a visita que fez o pedido, gravada pelo site na primeira
// página da visita (cookie collecta_origem): os utm do link, os ids de clique do
// Meta (fbclid) e do Google (gclid) e o domínio do site de onde a pessoa clicou.
// Só o painel e o GA4 usam; não vai para Mercado Pago, Meta nem para a página do
// pedido. Nenhum dado pessoal: só o que está no link e o domínio.
//
// Sem utm, clique nem domínio e com LandedAt: a visita foi direta. Origin nil: o
// pedido é de antes disto ou o navegador não guardou o cookie.
type Origin struct {
	UTMSource   string    `json:"utmSource,omitempty"`
	UTMMedium   string    `json:"utmMedium,omitempty"`
	UTMCampaign string    `json:"utmCampaign,omitempty"`
	UTMContent  string    `json:"utmContent,omitempty"`
	UTMTerm     string    `json:"utmTerm,omitempty"`
	FBCLID      string    `json:"fbclid,omitempty"`
	GCLID       string    `json:"gclid,omitempty"`
	Referrer    string    `json:"referrer,omitempty"`
	LandedAt    time.Time `json:"landedAt,omitempty"`
}

const (
	maxUTMLen     = 100
	maxClickIDLen = 200
	// OriginWindow é até quanto antes do pedido a chegada vale: a validade do cookie
	// no site (7 dias) com um dia de folga.
	OriginWindow = 8 * 24 * time.Hour
)

var (
	clickIDFormat  = regexp.MustCompile(`^[A-Za-z0-9_.\-]+$`)
	referrerFormat = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$`)
)

// utmValue tira caracteres de controle, junta espaços e corta no tamanho. Valor
// com "@" volta vazio: um e-mail colado no link não entra no pedido.
func utmValue(s string) string {
	s = strings.Join(strings.FieldsFunc(s, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }), " ")
	if strings.Contains(s, "@") {
		return ""
	}
	if r := []rune(s); len(r) > maxUTMLen {
		s = string(r[:maxUTMLen])
	}
	return s
}

func clickID(s string) string {
	s = strings.TrimSpace(s)
	if len(s) > maxClickIDLen || !clickIDFormat.MatchString(s) {
		return ""
	}
	return s
}

func referrerHost(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	if len(s) > 253 || !referrerFormat.MatchString(s) {
		return ""
	}
	return s
}

// Clean devolve a origem limpa para gravar num pedido feito em now, ou nil quando
// não sobra nada. A hora de chegada só vale entre OriginWindow antes e 5 minutos
// depois do pedido.
func (o *Origin) Clean(now time.Time) *Origin {
	if o == nil {
		return nil
	}
	out := Origin{
		UTMSource:   utmValue(o.UTMSource),
		UTMMedium:   utmValue(o.UTMMedium),
		UTMCampaign: utmValue(o.UTMCampaign),
		UTMContent:  utmValue(o.UTMContent),
		UTMTerm:     utmValue(o.UTMTerm),
		FBCLID:      clickID(o.FBCLID),
		GCLID:       clickID(o.GCLID),
		Referrer:    referrerHost(o.Referrer),
	}
	if at := o.LandedAt; !at.IsZero() && !at.Before(now.Add(-OriginWindow)) && !at.After(now.Add(5*time.Minute)) {
		out.LandedAt = at.UTC().Truncate(time.Second)
	}
	if out == (Origin{}) {
		return nil
	}
	return &out
}
