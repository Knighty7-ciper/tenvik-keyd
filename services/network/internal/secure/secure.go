// Package secure holds the small security primitives shared by the Go network
// service: token generation, UUIDs, WireGuard key helpers and the same
// AES-256-GCM secret format the TypeScript application already stores.
package secure

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"golang.org/x/crypto/scrypt"
)

const (
	secretPrefix = "enc:v1:"
	tokenPrefix  = "tnv_vpn_"
)

var (
	hexKeyPattern = regexp.MustCompile(`^[0-9a-fA-F]{64}$`)
	tokenPattern  = regexp.MustCompile(`^tnv_vpn_[A-Za-z0-9_-]{43}$`)
)

// Box encrypts and decrypts values using the TypeScript application's
// "enc:v1:<salt>:<iv>:<tag>:<ciphertext>" format. The context binds a value to
// a tenant and column so ciphertext cannot be moved to another row.
type Box struct {
	key string
}

func NewBox(key string) (*Box, error) {
	key = strings.TrimSpace(key)
	if key == "" {
		return nil, errors.New("APP_ENCRYPTION_KEY is not set")
	}
	return &Box{key: key}, nil
}

func (b *Box) deriveKey(salt []byte) ([]byte, error) {
	if hexKeyPattern.MatchString(b.key) {
		return hex.DecodeString(b.key)
	}
	return scrypt.Key([]byte(b.key), salt, 16384, 8, 1, 32)
}

func SecretContext(tenantID, field string) string {
	return tenantID + ":" + field
}

func (b *Box) Encrypt(plaintext, context string) (string, error) {
	salt := make([]byte, 16)
	nonce := make([]byte, 12)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	key, err := b.deriveKey(salt)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	var aad []byte
	if context != "" {
		aad = []byte(context)
	}
	sealed := gcm.Seal(nil, nonce, []byte(plaintext), aad)
	if len(sealed) < gcm.Overhead() {
		return "", errors.New("encrypted value is shorter than its authentication tag")
	}
	ciphertext := sealed[:len(sealed)-gcm.Overhead()]
	tag := sealed[len(sealed)-gcm.Overhead():]
	enc := base64.RawURLEncoding
	return strings.Join([]string{
		"enc",
		"v1",
		enc.EncodeToString(salt),
		enc.EncodeToString(nonce),
		enc.EncodeToString(tag),
		enc.EncodeToString(ciphertext),
	}, ":"), nil
}

func IsEncryptedSecret(value string) bool {
	return strings.HasPrefix(value, secretPrefix)
}

func (b *Box) Decrypt(stored, context string) (string, error) {
	if !IsEncryptedSecret(stored) {
		return "", errors.New("the stored value is not an enc:v1 secret")
	}
	parts := strings.Split(stored, ":")
	if len(parts) != 6 {
		return "", errors.New("the stored secret is malformed")
	}
	enc := base64.RawURLEncoding.Strict()
	salt, err := enc.DecodeString(parts[2])
	if err != nil {
		return "", fmt.Errorf("stored secret salt is invalid: %w", err)
	}
	nonce, err := enc.DecodeString(parts[3])
	if err != nil {
		return "", fmt.Errorf("stored secret nonce is invalid: %w", err)
	}
	tag, err := enc.DecodeString(parts[4])
	if err != nil {
		return "", fmt.Errorf("stored secret tag is invalid: %w", err)
	}
	ciphertext, err := enc.DecodeString(parts[5])
	if err != nil {
		return "", fmt.Errorf("stored secret ciphertext is invalid: %w", err)
	}
	key, err := b.deriveKey(salt)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	var aad []byte
	if context != "" {
		aad = []byte(context)
	}
	plain, err := gcm.Open(nil, nonce, append(ciphertext, tag...), aad)
	if err != nil {
		return "", errors.New("the stored secret could not be decrypted: wrong key, altered value, or wrong row context")
	}
	return string(plain), nil
}

// ReadCredential mirrors lib/credentials.ts: encrypted values are decrypted
// with the tenant/field context, and legacy plaintext values stay readable
// during migration.
func (b *Box) ReadCredential(tenantID, field, stored string) (string, error) {
	value := strings.TrimSpace(stored)
	if value == "" {
		return "", nil
	}
	if !IsEncryptedSecret(value) {
		return value, nil
	}
	return b.Decrypt(value, SecretContext(tenantID, field))
}

func NewEnrollmentToken() (token, prefix, hash string, err error) {
	raw := make([]byte, 32)
	if _, err = rand.Read(raw); err != nil {
		return "", "", "", err
	}
	token = tokenPrefix + base64.RawURLEncoding.EncodeToString(raw)
	if !tokenPattern.MatchString(token) {
		return "", "", "", errors.New("generated enrollment token has an invalid shape")
	}
	prefix = token[:12]
	hash = HashToken(token)
	return token, prefix, hash, nil
}

func ValidEnrollmentToken(token string) bool {
	return tokenPattern.MatchString(token)
}

func HashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func ConstantTimeEqual(a, b string) bool {
	if len(a) != len(b) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

func NewUUID() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16]), nil
}

func RandomKeyBase64() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(raw), nil
}

func NewWireGuardKeypair() (privateKey, publicKey string, err error) {
	key, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return "", "", err
	}
	return base64.StdEncoding.EncodeToString(key.Bytes()),
		base64.StdEncoding.EncodeToString(key.PublicKey().Bytes()), nil
}

func WireGuardPublicKey(privateKey string) (string, error) {
	raw, err := decodeWireGuardKey(privateKey)
	if err != nil {
		return "", err
	}
	key, err := ecdh.X25519().NewPrivateKey(raw)
	if err != nil {
		return "", errors.New("WireGuard private key is invalid")
	}
	return base64.StdEncoding.EncodeToString(key.PublicKey().Bytes()), nil
}

func ValidWireGuardPublicKey(value string) bool {
	raw, err := decodeWireGuardKey(value)
	if err != nil {
		return false
	}
	allZero := true
	for _, b := range raw {
		if b != 0 {
			allZero = false
			break
		}
	}
	return !allZero
}

func decodeWireGuardKey(value string) ([]byte, error) {
	value = strings.TrimSpace(value)
	if len(value) != 44 {
		return nil, errors.New("WireGuard key must be 44 base64 characters")
	}
	raw, err := base64.StdEncoding.Strict().DecodeString(value)
	if err != nil || len(raw) != 32 {
		return nil, errors.New("WireGuard key must decode to 32 bytes")
	}
	return raw, nil
}
