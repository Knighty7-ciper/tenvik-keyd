// Package model contains the data shapes shared by the Go network store,
// enrollment service, HTTP API and worker.
package model

import (
	"errors"
	"time"
)

var (
	ErrNotFound          = errors.New("not found")
	ErrConflict          = errors.New("conflict")
	ErrInvalid           = errors.New("invalid input")
	ErrTokenUnavailable  = errors.New("enrollment token is invalid, expired, consumed or revoked")
	ErrConnectorBound    = errors.New("router is bound to an existing connector")
	ErrOverlayExhausted  = errors.New("VPN overlay address pool is exhausted")
	ErrPrivateManagement = errors.New("router management address must be a private or link-local IP address")
)

type EnrollmentToken struct {
	ID          string
	TenantID    string
	SiteID      string
	Name        string
	TokenHash   string
	TokenPrefix string
	RouterIDs   []string
	ExpiresAt   time.Time
	ConsumedAt  *time.Time
	RevokedAt   *time.Time
}

type CreateEnrollmentTokenInput struct {
	ID          string
	TenantID    string
	SiteID      string
	Name        string
	TokenHash   string
	TokenPrefix string
	RouterIDs   []string
	ExpiresAt   time.Time
}

type EnrollInput struct {
	TokenHash              string
	TenantID               string
	PeerID                 string
	GatewayName            string
	PublicKey              string
	PresharedKeyCiphertext string
}

type EnrollmentRoute struct {
	RouteID    string `json:"routeId"`
	RouterID   string `json:"routerId"`
	ListenPort int    `json:"listenPort"`
	TargetHost string `json:"targetHost"`
	TargetPort int    `json:"targetPort"`
}

type EnrollmentResult struct {
	PeerID        string            `json:"peerId"`
	TenantID      string            `json:"-"`
	SiteID        string            `json:"siteId"`
	OverlayIP     string            `json:"overlayAddress"`
	OverlayCIDR   string            `json:"overlayCidr"`
	Routes        []EnrollmentRoute `json:"routes"`
}

type WireGuardPeer struct {
	PeerID                 string
	TenantID               string
	SiteID                 string
	Name                   string
	PublicKey              string
	PresharedKeyCiphertext string
	OverlayIP              string
}

type RevokedPeer struct {
	PeerID    string    `json:"peerId"`
	Status    string    `json:"status"`
	RevokedAt time.Time `json:"revokedAt"`
}

type ProbeTarget struct {
	TenantID        string
	PeerID          string
	SiteID          string
	RouteID         string
	NasDeviceID     string
	Name            string
	OverlayIP       string
	OverlayPort     int
	RouterHost      string
	APIPort         int
	RouterUsername  string
	RouterPassword  string
	ConnectorBound  bool
	RouterIsActive  bool
}

type ProbeRecord struct {
	TenantID       string
	NasDeviceID    string
	OK             bool
	HealthStatus   string
	HealthError    string
	CPU            *int
	Memory         *int
	FreeDiskKb     *int
	UptimeSeconds  *int
	Version        string
	Model          string
	RouterIdentity string
	CheckedAt      time.Time
}
