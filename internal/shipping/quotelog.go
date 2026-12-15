package shipping

import (
	"encoding/json"
	"log"
	"math"
	"strconv"
	"strings"
)

// maxLoggedRows segura o tamanho da linha; a cotação pede só 4 serviços.
const maxLoggedRows = 8

// logPrices grava no log o preço de tabela (price), o da conta (custom_price) e o
// desconto de cada serviço, para medir se a conta tem acréscimo (G681). Lê a resposta
// à parte e não devolve nada: a cotação não depende dela. Da resposta só saem números
// conferidos; o nome vem do número do serviço, e o texto de erro fica de fora porque
// pode citar o CEP.
func logPrices(raw []byte) {
	var rows []map[string]json.RawMessage
	if json.Unmarshal(raw, &rows) != nil || len(rows) == 0 {
		return
	}
	parts := make([]string, 0, maxLoggedRows)
	for _, row := range rows[:min(len(rows), maxLoggedRows)] {
		parts = append(parts, serviceName(row["id"])+
			" price="+loggedNumber(row["price"])+
			" custom_price="+loggedNumber(row["custom_price"])+
			" discount="+loggedNumber(row["discount"]))
	}
	log.Printf("melhor envio: %s", strings.Join(parts, "; "))
}

func serviceName(id json.RawMessage) string {
	switch string(id) {
	case "1":
		return "PAC"
	case "2":
		return "SEDEX"
	case "3":
		return ".Package"
	case "17":
		return "Mini Envios"
	}
	return "outro"
}

// loggedNumber aceita número ou texto com número, como o Melhor Envio manda. O que não
// parece preço vira "invalido" e nunca é copiado para o log.
func loggedNumber(raw json.RawMessage) string {
	text := string(raw)
	if text == "" || text == "null" {
		return "ausente"
	}
	if text[0] == '"' {
		if json.Unmarshal(raw, &text) != nil {
			return "invalido"
		}
	}
	v, err := strconv.ParseFloat(text, 64)
	if err != nil || math.IsNaN(v) || math.Abs(v) >= 100000 {
		return "invalido"
	}
	return strconv.FormatFloat(v, 'f', 2, 64)
}
