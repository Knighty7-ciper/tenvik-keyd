// Package enrollment owns one-time VPN token creation, gateway enrollment,
// revocation and WireGuard server configuration sync.
package enrollment

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/netip"
	"strings"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/config"
	"github.com/tenvik/tenvik-keyd/services/network/internal/model"
	"github.com/tenvik/tenvik-keyd/services/network/internal/secure"
	"github.com/tenvik/tenvik-keyd/services/network/internal/vpn"
)

const peerPSKField = "vpn_preshared_key"

type Repository interface {
	CreateEnrollmentToken(ctx context.Context, in model.CreateEnrollmentTokenInput) (model.EnrollmentToken, error)
	Enroll(ctx context.Context, in model.EnrollInput) (model.EnrollmentResult, error)
	RevokePeer(ctx context.Context, tenantID, peerID string) (model.RevokedPeer, error)
	ListActivePeers(ctx context.Context) ([]model.WireGuardPeer, error)
}

type Service struct {
	repo Repository
	box  *secure.Box
	wg   config.WireGuard
	now  func() time.Time
	log  *log.Logger
}

type Options struct {
	Repository Repository
	Box        *secure.Box
	WireGuard  config.WireGuard
	Now        func() time.Time
	Logger     *log.Logger
}

func New(opts Options) (*Service, error) {
	if opts.Repository == nil || opts.Box == nil {
		return nil, errors.New("repository and encryption box are required")
	}
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	logger := opts.Logger
	if logger == nil {
		logger = log.Default()
	}
	return &Service{
		repo: opts.Repository,
		box:  opts.Box,
		wg:   opts.WireGuard,
		now:  now,
		log:  logger,
	}, nil
}

func (s *Service) CreateEnrollmentToken(
	ctx context.Context,
	tenantID, siteID, name string,
	routerIDs []string,
	ttl time.Duration,
) (model.EnrollmentToken, string, error) {
	if ttl == 0 {
		ttl = 15 * time.Minute
	}
	if ttl < time.Minute || ttl > 24*time.Hour {
		return model.EnrollmentToken{}, "", model.ErrInvalid
	}
	token, prefix, hash, err := secure.NewEnrollmentToken()
	if err != nil {
		return model.EnrollmentToken{}, "", err
	}
	id, err := secure.NewUUID()
	if err != nil {
		return model.EnrollmentToken{}, "", err
	}
	created, err := s.repo.CreateEnrollmentToken(ctx, model.CreateEnrollmentTokenInput{
		ID:          id,
		TenantID:    tenantID,
		SiteID:      siteID,
		Name:        name,
		TokenHash:   hash,
		TokenPrefix: prefix,
		RouterIDs:   routerIDs,
		ExpiresAt:   s.now().UTC().Add(ttl),
	})
	if err != nil {
		return model.EnrollmentToken{}, "", err
	}
	return created, token, nil
}

type EnrollResponse struct {
	PeerID                     string                  `json:"peerId"`
	SiteID                     string                  `json:"siteId"`
	OverlayAddress             string                  `json:"overlayAddress"`
	OverlayCIDR                string                  `json:"overlayCidr"`
	ServerOverlayAddress       string                  `json:"serverOverlayAddress"`
	ServerPublicKey            string                  `json:"serverPublicKey"`
	Endpoint                   string                  `json:"endpoint"`
	PresharedKey               string                  `json:"presharedKey"`
	PersistentKeepaliveSeconds int                     `json:"persistentKeepaliveSeconds"`
	Routes                     []model.EnrollmentRoute `json:"routes"`
}

func (s *Service) Enroll(ctx context.Context, token, gatewayName, publicKey string) (EnrollResponse, error) {
	if !secure.ValidEnrollmentToken(token) {
		return EnrollResponse{}, model.ErrTokenUnavailable
	}
	gatewayName = strings.TrimSpace(gatewayName)
	if gatewayName == "" || len(gatewayName) > 128 {
		return EnrollResponse{}, model.ErrInvalid
	}
	if !secure.ValidWireGuardPublicKey(publicKey) {
		return EnrollResponse{}, model.ErrInvalid
	}
	if s.wg.ServerAddress.IsValid() == false || !s.wg.OverlayCIDR.IsValid() || s.wg.ServerPublicKey == "" || s.wg.Endpoint == "" {
		return EnrollResponse{}, errors.New("WireGuard server is not configured")
	}
	peerID, err := secure.NewUUID()
	if err != nil {
		return EnrollResponse{}, err
	}
	presharedKey, err := secure.RandomKeyBase64()
	if err != nil {
		return EnrollResponse{}, err
	}
	ciphertext, err := s.box.Encrypt(presharedKey, secure.SecretContext(peerID, peerPSKField))
	if err != nil {
		return EnrollResponse{}, err
	}
	result, err := s.repo.Enroll(ctx, model.EnrollInput{
		TokenHash:              secure.HashToken(token),
		PeerID:                 peerID,
		GatewayName:            gatewayName,
		PublicKey:              publicKey,
		PresharedKeyCiphertext: ciphertext,
	})
	if err != nil {
		return EnrollResponse{}, err
	}
	s.syncBestEffort(ctx)

	return EnrollResponse{
		PeerID:                     result.PeerID,
		SiteID:                     result.SiteID,
		OverlayAddress:             result.OverlayIP,
		OverlayCIDR:                result.OverlayCIDR,
		ServerOverlayAddress:       s.wg.ServerAddress.String(),
		ServerPublicKey:            s.wg.ServerPublicKey,
		Endpoint:                   s.wg.Endpoint,
		PresharedKey:               presharedKey,
		PersistentKeepaliveSeconds: 25,
		Routes:                     result.Routes,
	}, nil
}

func (s *Service) Revoke(ctx context.Context, tenantID, peerID string) (model.RevokedPeer, error) {
	revoked, err := s.repo.RevokePeer(ctx, tenantID, peerID)
	if err != nil {
		return model.RevokedPeer{}, err
	}
	s.syncBestEffort(ctx)
	return revoked, nil
}

func (s *Service) syncBestEffort(ctx context.Context) {
	syncCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
	defer cancel()
	if err := s.SyncWireGuard(syncCtx); err != nil {
		s.log.Printf("wireguard sync failed; the background loop will retry: %v", err)
	}
}

// SyncWireGuard rebuilds the server configuration from the active peers in
// every tenant, writes it with owner-only permissions, and optionally applies
// it with wg/wg-quick. An error leaves the previous config file in place.
func (s *Service) SyncWireGuard(ctx context.Context) error {
	if s.wg.ConfigPath == "" {
		return nil
	}
	peers, err := s.repo.ListActivePeers(ctx)
	if err != nil {
		return fmt.Errorf("list active VPN peers: %w", err)
	}
	rendered := make([]vpn.ServerPeer, 0, len(peers))
	for _, peer := range peers {
		psk, err := s.box.Decrypt(peer.PresharedKeyCiphertext, secure.SecretContext(peer.PeerID, peerPSKField))
		if err != nil {
			return fmt.Errorf("decrypt preshared key for peer %s: %w", peer.PeerID, err)
		}
		overlay, err := netip.ParseAddr(strings.TrimSpace(peer.OverlayIP))
		if err != nil || !overlay.Is4() {
			return fmt.Errorf("peer %s has an invalid overlay address", peer.PeerID)
		}
		rendered = append(rendered, vpn.ServerPeer{
			PublicKey:    peer.PublicKey,
			PresharedKey: psk,
			AllowedIP:    overlay.String(),
			Comment:      fmt.Sprintf("site=%s peer=%s name=%s", peer.SiteID, peer.PeerID, peer.Name),
		})
	}
	configText, err := vpn.RenderServerConfig(vpn.ServerSettings{
		Interface:  s.wg.InterfaceName,
		Address:    s.wg.ServerAddress,
		ListenPort: s.wg.ListenPort,
		PrivateKey: s.wg.PrivateKey,
		Peers:      rendered,
	})
	if err != nil {
		return err
	}
	if err := vpn.WriteConfig0600(s.wg.ConfigPath, configText); err != nil {
		return fmt.Errorf("write WireGuard config: %w", err)
	}
	if s.wg.Apply {
		if err := vpn.ApplyServerConfig(ctx, s.wg.InterfaceName, s.wg.ConfigPath, nil); err != nil {
			return err
		}
	}
	return nil
}

// RunWireGuardSyncLoop periodically reconciles the WireGuard server config
// with active database peers. Revocation is visible to the worker immediately
// in the database, and this loop removes the peer from WireGuard.
func (s *Service) RunWireGuardSyncLoop(ctx context.Context, interval time.Duration) {
	if s.wg.ConfigPath == "" {
		return
	}
	if interval < 5*time.Second {
		interval = 15 * time.Second
	}
	if err := s.SyncWireGuard(ctx); err != nil {
		s.log.Printf("initial wireguard sync failed: %v", err)
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := s.SyncWireGuard(ctx); err != nil {
				s.log.Printf("wireguard sync failed: %v", err)
			}
		}
	}
}
