package main

// Selo do token de aprovação (28/11/2026). Até aqui o ticket em <DataDir>/chat guardava o token do
// pedido em texto: quem lia o arquivo de um pedido pendente podia aprovar sem o Jairo. Agora:
//   - o arquivo guarda só o token selado (X25519 + HKDF + AES-GCM) para a chave de aprovação;
//   - quem pede só precisa da chave pública; só aprovar_pelo_chat abre, com a privada;
//   - o selo é preso ao pedido (id, código, verba, resumo, arquivos): mexer no ticket invalida;
//   - decidido o pedido, o token sai do arquivo; ticket antigo é convertido na primeira leitura;
//   - mensagem de erro nunca leva o token da URL.
//
// Não protege contra programa do mesmo usuário do Mac que leia também a chave privada, rode outro
// binário ou escreva no banco do OpenBot. Ver bot/publicar/SETUP.md, "Selo da aprovação".

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

const (
	sealInfo       = "collecta aprovacao v1"
	sealPublicFile = "aprovacao.pub"
)

var (
	errSealKey  = errors.New("a chave de aprovação não está disponível: o pedido não pode ser aprovado por aqui")
	errSealOpen = errors.New("o selo deste pedido não abre: o ticket foi alterado ou a chave mudou. Peça de novo a aprovação")
	tokenInURL  = regexp.MustCompile(`([?&]t=)[^&\s"']+`)
)

// redactToken tira o token de aprovação de um texto que vai para o agente ou para o log.
func redactToken(s string) string { return tokenInURL.ReplaceAllString(s, "${1}***") }

func (a *app) sealKeyPath() string {
	if a.cfg.ApprovalKey != "" {
		return a.cfg.ApprovalKey
	}
	return filepath.Join(filepath.Dir(a.cfg.DataDir), ".collecta-aprovacao", "chave")
}

func (a *app) sealPublicPath() string { return filepath.Join(a.cfg.DataDir, sealPublicFile) }

// writeOnce grava o arquivo inteiro só se ele ainda não existe (dois processos ao mesmo tempo).
func writeOnce(path string, data []byte, mode os.FileMode) error {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	if err == nil {
		err = tmp.Chmod(mode)
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		return err
	}
	if err := os.Link(tmp.Name(), path); err != nil && !errors.Is(err, os.ErrExist) {
		return err
	}
	return nil
}

func decodeKey(data []byte) ([]byte, error) {
	return base64.StdEncoding.DecodeString(strings.TrimSpace(string(data)))
}

// sealPrivate lê a chave privada, que só o dono pode ler.
func (a *app) sealPrivate() (*ecdh.PrivateKey, error) {
	path := a.sealKeyPath()
	info, err := os.Stat(path)
	if err != nil {
		return nil, errSealKey
	}
	if info.Mode().Perm()&0o077 != 0 {
		return nil, fmt.Errorf("%w (a permissão da chave está aberta: precisa ser 600)", errSealKey)
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, errSealKey
	}
	raw, err := decodeKey(data)
	if err != nil {
		return nil, errSealKey
	}
	key, err := ecdh.X25519().NewPrivateKey(raw)
	if err != nil {
		return nil, errSealKey
	}
	return key, nil
}

// sealPublic devolve a chave pública; na primeira vez, cria o par.
func (a *app) sealPublic() (*ecdh.PublicKey, error) {
	read := func() (*ecdh.PublicKey, error) {
		data, err := os.ReadFile(a.sealPublicPath())
		if err != nil {
			return nil, err
		}
		raw, err := decodeKey(data)
		if err != nil {
			return nil, err
		}
		return ecdh.X25519().NewPublicKey(raw)
	}
	pub, err := read()
	if err == nil || !errors.Is(err, os.ErrNotExist) {
		return pub, err
	}
	if _, err := os.Stat(a.sealKeyPath()); errors.Is(err, os.ErrNotExist) {
		key, err := ecdh.X25519().GenerateKey(rand.Reader)
		if err != nil {
			return nil, err
		}
		if err := os.MkdirAll(filepath.Dir(a.sealKeyPath()), 0o700); err != nil {
			return nil, err
		}
		if err := writeOnce(a.sealKeyPath(), []byte(base64.StdEncoding.EncodeToString(key.Bytes())+"\n"), 0o600); err != nil {
			return nil, err
		}
	}
	key, err := a.sealPrivate()
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(a.cfg.DataDir, 0o755); err != nil {
		return nil, err
	}
	if err := writeOnce(a.sealPublicPath(), []byte(base64.StdEncoding.EncodeToString(key.PublicKey().Bytes())+"\n"), 0o644); err != nil {
		return nil, err
	}
	return read()
}

// sealContext é o que o selo prende: mudar qualquer um destes campos invalida o token.
func sealContext(t chatTicket) []byte {
	data, err := json.Marshal([]any{t.Kind, t.ID, t.Code, t.CreatedAt.UnixNano(), t.BudgetReais, t.Summary, append([]string{}, t.Files...)})
	if err != nil {
		panic(err)
	}
	return data
}

func sealCipher(shared, ephemeral, public []byte) (cipher.AEAD, error) {
	key, err := hkdf.Key(sha256.New, shared, append(append([]byte{}, ephemeral...), public...), sealInfo, 32)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func (a *app) sealToken(t chatTicket) (string, error) {
	pub, err := a.sealPublic()
	if err != nil {
		return "", fmt.Errorf("não selei o token de aprovação: %w", err)
	}
	eph, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return "", err
	}
	shared, err := eph.ECDH(pub)
	if err != nil {
		return "", err
	}
	gcm, err := sealCipher(shared, eph.PublicKey().Bytes(), pub.Bytes())
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	out := append(eph.PublicKey().Bytes(), nonce...)
	return base64.StdEncoding.EncodeToString(gcm.Seal(out, nonce, []byte(t.Token), sealContext(t))), nil
}

// openToken abre o token de um ticket pendente, só com a chave privada.
func (a *app) openToken(t chatTicket) (string, error) {
	key, err := a.sealPrivate()
	if err != nil {
		return "", err
	}
	raw, err := base64.StdEncoding.DecodeString(t.Sealed)
	if err != nil || len(raw) < 32+12+16 {
		return "", errSealOpen
	}
	eph, err := ecdh.X25519().NewPublicKey(raw[:32])
	if err != nil {
		return "", errSealOpen
	}
	shared, err := key.ECDH(eph)
	if err != nil {
		return "", errSealOpen
	}
	gcm, err := sealCipher(shared, raw[:32], key.PublicKey().Bytes())
	if err != nil {
		return "", errSealOpen
	}
	token, err := gcm.Open(nil, raw[32:44], raw[44:], sealContext(t))
	if err != nil || len(token) == 0 {
		return "", errSealOpen
	}
	return string(token), nil
}
