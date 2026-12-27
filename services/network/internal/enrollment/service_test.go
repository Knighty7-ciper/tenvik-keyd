package enrollment

import (
	"context"
	"errors"
	"net/netip"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/config"
	"github.com/tenvik/tenvik-keyd/services/network/internal/model"
	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
)

const serviceTestKey = "0000000000000000000000000000000000000000000000000000000000000000"

type fakeRepository struct {
	tokenInput  model.CreateEnrollmentTokenInput
	tokenCalled bool
	enrollInput model.EnrollInput
	enrollCalls int
	revokeCalls int
	peers       []model.WireGuardPeer
	peerErr     error
}

func (f *fakeRepository) CreateEnrollmentToken(_ context.Context, in model.CreateEnrollmentTokenInput) (model.EnrollmentToken, error) {
	f.tokenCalled = true
	f.tokenInput = in
	return model.EnrollmentToken{
		ID: in.ID, TenantID: in.TenantID, SiteID: in.SiteID, Name: in.Name,
		TokenHash: in.TokenHash, TokenPrefix: in.TokenPrefix, RouterIDs: in.RouterIDs, ExpiresAt: in.ExpiresAt,
	}, nil
}

func (f *fakeRepository) Enroll(_ context.Context, in model.EnrollInput) (model.EnrollmentResult, error) {
	f.enrollCalls++
	f.enrollInput = in
	return model.EnrollmentResult{
		PeerID: in.PeerID, TenantID: "11111111-1111-4111-8111-111111111111",
		SiteID: "22222222-2222-4222-8222-222222222222", OverlayIP: "100.64.0.2",
		OverlayCIDR: "100.64.0.0/16",
		Routes: []model.EnrollmentRoute{{
			RouteID:    "33333333-3333-4333-8333-333333333333",
			RouterID:   "44444444-4444-4444-8444-444444444444",
			ListenPort: 20000, TargetHost: "192.168.50.1", TargetPort: 8728,
		}},
	}, nil
}

func (f *fakeRepository) RevokePeer(_ context.Context, _ string, peerID string) (model.RevokedPeer, error) {
	f.revokeCalls++
	return model.RevokedPeer{PeerID: peerID, Status: "revoked", RevokedAt: time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)}, nil
}

func (f *fakeRepository) ListActivePeers(context.Context) ([]model.WireGuardPeer, error) {
	if f.peerErr != nil {
		return nil, f.peerErr
	}
	return append([]model.WireGuardPeer(nil), f.peers...), nil
}

func testWireGuard(t *testing.T) config.WireGuard {
	t.Helper()
	privateKey, publicKey, err := secure.NewWireGuardKeypair()
	if err != nil {
		t.Fatal(err)
	}
	return config.WireGuard{
		PrivateKey:    privateKey,
		PublicKey:     publicKey,
		ListenPort:    51820,
		Endpoint:      "vpn.example.com:51820",
		InterfaceName: "wg0",
		ServerAddress: netip.MustParseAddr("100.64.0.1"),
		OverlayCIDR:   netip.MustParsePrefix("100.64.0.0/16"),
	}
}

func TestCreateEnrollmentTokenHashesOneTimeToken(t *testing.T) {
	repo := &fakeRepository{}
	box, err := secure.NewBox(serviceTestKey)
	if err != nil {
		t.Fatal(err)
	}
	fixedNow := time.Date(2026, 12, 26, 11, 0, 0, 0, time.UTC)
	service, err := New(Options{Repository: repo, Box: box, WireGuard: testWireGuard(t), Now: func() time.Time { return fixedNow }})
	if err != nil {
		t.Fatal(err)
	}
	routerIDs := []string{"44444444-4444-4444-8444-444444444444"}
	created, token, err := service.CreateEnrollmentToken(
		context.Background(), "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222",
		"site-a gateway", routerIDs, 15*time.Minute,
	)
	if err != nil {
		t.Fatal(err)
	}
	if !repo.tokenCalled || repo.tokenInput.TokenHash != secure.HashToken(token) || repo.tokenInput.TokenPrefix != token[:12] {
		t.Fatalf("token input = %+v", repo.tokenInput)
	}
	if repo.tokenInput.TokenHash == token || strings.Contains(repo.tokenInput.TokenHash, token) {
		t.Fatal("raw token was stored instead of its hash")
	}
	if created.Name != "site-a gateway" || len(created.RouterIDs) != 1 || !created.ExpiresAt.Equal(fixedNow.Add(15*time.Minute)) {
		t.Fatalf("created = %+v", created)
	}
	for _, ttl := range []time.Duration{30 * time.Second, 25 * time.Hour} {
		if _, _, err := service.CreateEnrollmentToken(
			context.Background(), "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222",
			"site-a gateway", routerIDs, ttl,
		); !errors.Is(err, model.ErrInvalid) {
			t.Fatalf("ttl %v error = %v, want ErrInvalid", ttl, err)
		}
	}
}

func TestEnrollEncryptsPresharedKeyAndReturnsConfigData(t *testing.T) {
	repo := &fakeRepository{}
	box, err := secure.NewBox(serviceTestKey)
	if err != nil {
		t.Fatal(err)
	}
	wg := testWireGuard(t)
	service, err := New(Options{Repository: repo, Box: box, WireGuard: wg})
	if err != nil {
		t.Fatal(err)
	}
	_, gatewayPublic, err := secure.NewWireGuardKeypair()
	if err != nil {
		t.Fatal(err)
	}
	token, _, _, err := secure.NewEnrollmentToken()
	if err != nil {
		t.Fatal(err)
	}
	response, err := service.Enroll(context.Background(), token, " site-a ", gatewayPublic)
	if err != nil {
		t.Fatal(err)
	}
	if repo.enrollCalls != 1 {
		t.Fatalf("repo.Enroll calls = %d", repo.enrollCalls)
	}
	if repo.enrollInput.TokenHash != secure.HashToken(token) || repo.enrollInput.PublicKey != gatewayPublic || repo.enrollInput.GatewayName != "site-a" {
		t.Fatalf("enroll input = %+v", repo.enrollInput)
	}
	if repo.enrollInput.PresharedKeyCiphertext == response.PresharedKey || !secure.IsEncryptedSecret(repo.enrollInput.PresharedKeyCiphertext) {
		t.Fatal("preshared key was not encrypted before storage")
	}
	decrypted, err := box.Decrypt(repo.enrollInput.PresharedKeyCiphertext, secure.SecretContext(repo.enrollInput.PeerID, peerPSKField))
	if err != nil || decrypted != response.PresharedKey {
		t.Fatalf("stored preshared key does not decrypt to response value: %v", err)
	}
	if response.OverlayAddress != "100.64.0.2" || response.OverlayCIDR != "100.64.0.0/16" ||
		response.ServerOverlayAddress != wg.ServerAddress.String() || response.ServerPublicKey != wg.PublicKey ||
		response.Endpoint != wg.Endpoint || response.PersistentKeepaliveSeconds != 25 || len(response.Routes) != 1 {
		t.Fatalf("unexpected enroll response: %+v", response)
	}
	if !secure.ValidWireGuardPublicKey(gatewayPublic) || len(response.PresharedKey) != 44 {
		t.Fatalf("invalid key material in response")
	}

	if _, err := service.Enroll(context.Background(), "not-a-token", "site-a", gatewayPublic); !errors.Is(err, model.ErrTokenUnavailable) {
		t.Fatalf("invalid token error = %v", err)
	}
	if _, err := service.Enroll(context.Background(), token, "", gatewayPublic); !errors.Is(err, model.ErrInvalid) {
		t.Fatalf("empty gateway name error = %v", err)
	}
	if _, err := service.Enroll(context.Background(), token, "site-a", "bad-key"); !errors.Is(err, model.ErrInvalid) {
		t.Fatalf("invalid public key error = %v", err)
	}
	unconfigured, err := New(Options{Repository: repo, Box: box})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := unconfigured.Enroll(context.Background(), token, "site-a", gatewayPublic); err == nil {
		t.Fatal("enroll succeeded without WireGuard server configuration")
	}
}

func TestSyncWireGuardWritesActivePeersAndKeepsOldConfigOnError(t *testing.T) {
	repo := &fakeRepository{}
	box, err := secure.NewBox(serviceTestKey)
	if err != nil {
		t.Fatal(err)
	}
	wg := testWireGuard(t)
	dir := t.TempDir()
	wg.ConfigPath = filepath.Join(dir, "wg0.conf")
	service, err := New(Options{Repository: repo, Box: box, WireGuard: wg})
	if err != nil {
		t.Fatal(err)
	}
	_, peerPublic, err := secure.NewWireGuardKeypair()
	if err != nil {
		t.Fatal(err)
	}
	psk, err := secure.RandomKeyBase64()
	if err != nil {
		t.Fatal(err)
	}
	peerID := "55555555-5555-4555-8555-555555555555"
	ciphertext, err := box.Encrypt(psk, secure.SecretContext(peerID, peerPSKField))
	if err != nil {
		t.Fatal(err)
	}
	repo.peers = []model.WireGuardPeer{{
		PeerID: peerID, TenantID: "11111111-1111-4111-8111-111111111111",
		SiteID: "22222222-2222-4222-8222-222222222222", Name: "site-a gateway",
		PublicKey: peerPublic, PresharedKeyCiphertext: ciphertext, OverlayIP: "100.64.0.2",
	}}
	if err := service.SyncWireGuard(context.Background()); err != nil {
		t.Fatal(err)
	}
	content, err := os.ReadFile(wg.ConfigPath)
	if err != nil {
		t.Fatal(err)
	}
	text := string(content)
	for _, want := range []string{
		"Address = 100.64.0.1/32", "ListenPort = 51820", "PrivateKey = " + wg.PrivateKey,
		"PublicKey = " + peerPublic, "PresharedKey = " + psk, "AllowedIPs = 100.64.0.2/32",
		"peer_" + peerID, "name_site-a gateway",
	} {
		if !strings.Contains(text, want) {
			t.Fatalf("server config missing %q:\n%s", want, text)
		}
	}
	if runtime.GOOS != "windows" {
		if info, err := os.Stat(wg.ConfigPath); err != nil || info.Mode().Perm() != 0o600 {
			t.Fatalf("config mode = %v, %v", info, err)
		}
	}

	repo.peers[0].PresharedKeyCiphertext = "enc:v1:broken"
	if err := service.SyncWireGuard(context.Background()); err == nil {
		t.Fatal("SyncWireGuard succeeded with undecryptable preshared key")
	}
	after, err := os.ReadFile(wg.ConfigPath)
	if err != nil || string(after) != text {
		t.Fatal("failed sync replaced the previous WireGuard config")
	}
}

func TestSyncWireGuardNoConfigPathIsNoopAndRevokeCallsRepository(t *testing.T) {
	repo := &fakeRepository{peerErr: errors.New("must not be called")}
	box, err := secure.NewBox(serviceTestKey)
	if err != nil {
		t.Fatal(err)
	}
	service, err := New(Options{Repository: repo, Box: box, WireGuard: testWireGuard(t)})
	if err != nil {
		t.Fatal(err)
	}
	if err := service.SyncWireGuard(context.Background()); err != nil {
		t.Fatalf("SyncWireGuard without config path = %v", err)
	}
	revoked, err := service.Revoke(context.Background(), "11111111-1111-4111-8111-111111111111", "55555555-5555-4555-8555-555555555555")
	if err != nil || revoked.Status != "revoked" || repo.revokeCalls != 1 {
		t.Fatalf("Revoke = %+v, %v, calls=%d", revoked, err, repo.revokeCalls)
	}
}
