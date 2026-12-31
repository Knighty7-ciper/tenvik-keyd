package routergateway

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/tenvik/tenvik-keyd/services/network/internal/routeros"
)

// Version is sent to the platform on every collector poll and result.
// Router operations need at least 1.1; older gateways skip those jobs on
// the platform side, and this binary refuses them as a second guard.
const Version = "tenvik-router-gateway/1.1"

const defaultPollerVersion = Version

// gatewaySupportsRouterOperations reports whether this gateway build can run
// router_operation jobs. Kept small and dependency-free so it can guard job
// decoding before any RouterOS connection is opened.
func gatewaySupportsRouterOperations(version string) bool {
	text := strings.TrimSpace(version)
	prefix := "tenvik-router-gateway/"
	if !strings.HasPrefix(text, prefix) {
		return false
	}
	semver := strings.TrimPrefix(text, prefix)
	parts := strings.SplitN(semver, ".", 3)
	if len(parts) < 2 {
		return false
	}
	major, majorErr := strconv.Atoi(parts[0])
	minorPart := parts[1]
	if idx := strings.IndexAny(minorPart, "-+"); idx >= 0 {
		minorPart = minorPart[:idx]
	}
	minor, minorErr := strconv.Atoi(minorPart)
	if majorErr != nil || minorErr != nil {
		return false
	}
	if major != 1 {
		return major > 1
	}
	return minor >= 1
}

// CollectorPollerOptions configures the outbound discovery poller.
//
// The hosted platform cannot call into a private LAN. In poller mode the
// gateway on the LAN calls the platform instead: it claims one collector job,
// runs the private-range sweep locally, and posts the findings back.
type CollectorPollerOptions struct {
	PlatformURL string
	Token       string
	Logger      *log.Logger
	Interval    time.Duration
	Version     string
	HTTPClient  *http.Client
	Scan        func(context.Context, string) (DiscoveryResult, error)
	Check       func(context.Context, CollectorRouterTarget) (CollectorCheckResult, error)
}

// CollectorRouterTarget is the router a site collector should check.
type CollectorRouterTarget struct {
	ID       string `json:"id"`
	Name     string `json:"name,omitempty"`
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Username string `json:"username"`
	Password string `json:"password"`
}

// CollectorCheckResult is the read-only health answer posted back to the platform.
type CollectorCheckResult struct {
	Reachable     bool    `json:"reachable"`
	Error         *string `json:"error,omitempty"`
	Version       *string `json:"version,omitempty"`
	Model         *string `json:"model,omitempty"`
	UptimeSeconds *int    `json:"uptimeSeconds,omitempty"`
	RxBytes       string  `json:"rxBytes"`
	TxBytes       string  `json:"txBytes"`
	Leases        int     `json:"leases"`
	Sessions      int     `json:"sessions"`
}

type collectorJob struct {
	ID        string                 `json:"id"`
	Kind      string                 `json:"kind"`
	Range     string                 `json:"range"`
	Router    *CollectorRouterTarget `json:"router"`
	Action    string                 `json:"action"`
	Account   *routeros.AccountSpec  `json:"account"`
	Profile   *routeros.ProfileSpec  `json:"profile"`
	Operation string                 `json:"operation"`
	Options   json.RawMessage        `json:"options"`
}

type collectorJobsResponse struct {
	Job *collectorJob `json:"job"`
}

type collectorReport struct {
	IPAddress    *string           `json:"ipAddress"`
	MACAddress   *string           `json:"macAddress"`
	Hostname     *string           `json:"hostname"`
	Manufacturer string            `json:"manufacturer"`
	Model        *string           `json:"model"`
	OSVersion    *string           `json:"osVersion"`
	DeviceType   string            `json:"deviceType"`
	OpenPorts    []int             `json:"openPorts"`
	Capabilities []string          `json:"capabilities"`
	Metadata     map[string]string `json:"metadata"`
}

type collectorResultRequest struct {
	Devices []collectorReport `json:"devices"`
	Error   *string           `json:"error"`
}

func normalisePlatformURL(raw string) (string, error) {
	text := strings.TrimRight(strings.TrimSpace(raw), "/")
	if text == "" {
		return "", errors.New("collector platform URL is required")
	}
	parsed, err := url.Parse(text)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return "", errors.New("collector platform URL is invalid")
	}
	if parsed.User != nil {
		return "", errors.New("collector platform URL must not contain credentials")
	}
	switch parsed.Scheme {
	case "https":
	case "http":
		host := strings.ToLower(parsed.Hostname())
		if host != "localhost" && host != "127.0.0.1" && host != "::1" {
			return "", errors.New("collector platform URL must use HTTPS unless it is localhost")
		}
	default:
		return "", errors.New("collector platform URL must use https or localhost http")
	}
	return text, nil
}

// RunCollectorPoller polls the platform for discovery jobs until ctx is cancelled.
// A failed poll is logged and retried; it does not stop the service.
func RunCollectorPoller(ctx context.Context, opts CollectorPollerOptions) error {
	platformURL, err := normalisePlatformURL(opts.PlatformURL)
	if err != nil {
		return err
	}
	token := strings.TrimSpace(opts.Token)
	if token == "" {
		return errors.New("collector token is required")
	}
	interval := opts.Interval
	if interval <= 0 {
		interval = 30 * time.Second
	}
	version := strings.TrimSpace(opts.Version)
	if version == "" {
		version = defaultPollerVersion
	}
	client := opts.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 75 * time.Second}
	}
	scan := opts.Scan
	if scan == nil {
		scan = ScanPrivateRange
	}
	check := opts.Check
	if check == nil {
		check = CheckRouter
	}
	logger := opts.Logger
	if logger == nil {
		logger = log.Default()
	}

	poll := func() error {
		job, err := pollForCollectorJob(ctx, client, platformURL, token, version)
		if err != nil {
			return err
		}
		if job == nil {
			return nil
		}
		if job.Kind == "router_check" {
			if job.Router == nil {
				return fmt.Errorf("collector router check job %s has no router", job.ID)
			}
			logger.Printf("collector job %s: checking router %s", job.ID, job.Router.Host)
			checkCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
			result, checkErr := check(checkCtx, *job.Router)
			cancel()
			if checkErr != nil {
				message := checkErr.Error()
				result = CollectorCheckResult{Reachable: false, Error: &message}
			}
			if err := postCollectorCheckResult(ctx, client, platformURL, token, version, job.ID, result); err != nil {
				return err
			}
			if result.Reachable {
				logger.Printf("collector job %s: router %s reachable", job.ID, job.Router.Host)
			} else if result.Error != nil {
				logger.Printf("collector job %s: router %s check failed: %s", job.ID, job.Router.Host, *result.Error)
			}
			return nil
		}

		if job.Kind == "router_operation" {
			if job.Router == nil {
				return fmt.Errorf("collector router operation job %s has no router", job.ID)
			}
			logger.Printf("collector job %s: running %s on router %s", job.ID, job.Operation, job.Router.Host)
			opCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
			result, opErr := executeRouterOperation(opCtx, *job.Router, job.Operation, job.Options)
			cancel()
			if opErr != nil {
				result = routeros.OperationResult{OK: false, Operation: job.Operation, Changes: []routeros.Change{}, Error: opErr.Error()}
			}
			if err := postCollectorOperationResult(ctx, client, platformURL, token, version, job.ID, result); err != nil {
				return err
			}
			if result.OK {
				logger.Printf("collector job %s: %s succeeded (%d change(s))", job.ID, job.Operation, len(result.Changes))
			} else {
				logger.Printf("collector job %s: %s failed: %s", job.ID, job.Operation, result.Error)
			}
			return nil
		}

		if job.Kind == "router_write" {
			if job.Router == nil || job.Account == nil {
				return fmt.Errorf("collector router write job %s is incomplete", job.ID)
			}
			logger.Printf("collector job %s: applying %s for account %s on router %s", job.ID, job.Action, job.Account.Username, job.Router.Host)
			writeCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
			result, writeErr := executeRouterWrite(writeCtx, *job.Router, job.Action, *job.Account, job.Profile)
			cancel()
			if writeErr != nil {
				result = routeros.WriteResult{OK: false, Detail: "the router write failed", Error: writeErr.Error()}
			}
			if err := postCollectorWriteResult(ctx, client, platformURL, token, version, job.ID, result); err != nil {
				return err
			}
			if result.OK {
				logger.Printf("collector job %s: %s succeeded: %s", job.ID, job.Action, result.Detail)
			} else {
				logger.Printf("collector job %s: %s failed: %s", job.ID, job.Action, result.Error)
			}
			return nil
		}

		logger.Printf("collector job %s: sweeping %s", job.ID, job.Range)

		scanCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
		result, scanErr := scan(scanCtx, job.Range)
		cancel()

		reports := []collectorReport{}
		var resultErr *string
		if scanErr != nil {
			message := scanErr.Error()
			resultErr = &message
		} else {
			reports = reportsFromDiscovery(result)
		}
		if err := postCollectorResult(ctx, client, platformURL, token, version, job.ID, reports, resultErr); err != nil {
			return err
		}
		if scanErr != nil {
			logger.Printf("collector job %s reported an error: %v", job.ID, scanErr)
		} else {
			logger.Printf("collector job %s reported %d router(s)", job.ID, len(reports))
		}
		return nil
	}

	if err := poll(); err != nil {
		logger.Printf("collector poll failed: %v", err)
	}

	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
			if err := poll(); err != nil {
				logger.Printf("collector poll failed: %v", err)
			}
		}
	}
}

func pollForCollectorJob(ctx context.Context, client *http.Client, platformURL, token, version string) (*collectorJob, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, platformURL+"/api/network/collectors/jobs", nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("X-Collector-Version", version)

	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	body, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return nil, fmt.Errorf("collector jobs request returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	var payload collectorJobsResponse
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, errors.New("collector jobs response is not valid JSON")
	}
	if payload.Job == nil {
		return nil, nil
	}
	job := payload.Job
	if strings.TrimSpace(job.ID) == "" {
		return nil, errors.New("collector job is missing an id")
	}
	if job.Kind == "" {
		job.Kind = "discovery"
	}
	switch job.Kind {
	case "discovery":
		if strings.TrimSpace(job.Range) == "" {
			return nil, errors.New("collector discovery job is missing a private range")
		}
	case "router_check":
		if job.Router == nil || strings.TrimSpace(job.Router.Host) == "" || strings.TrimSpace(job.Router.Username) == "" || job.Router.Port < 1 || job.Router.Port > 65535 {
			return nil, errors.New("collector router check job is missing router connection details")
		}
	case "router_write":
		if job.Router == nil || strings.TrimSpace(job.Router.Host) == "" || strings.TrimSpace(job.Router.Username) == "" || job.Router.Port < 1 || job.Router.Port > 65535 {
			return nil, errors.New("collector router write job is missing router connection details")
		}
		if job.Action != "account_apply" && job.Action != "account_disable" && job.Action != "account_remove" {
			return nil, fmt.Errorf("collector router write job has unsupported action %q", job.Action)
		}
		if job.Account == nil || strings.TrimSpace(job.Account.Username) == "" || (job.Account.Kind != "pppoe" && job.Account.Kind != "hotspot") {
			return nil, errors.New("collector router write job is missing account details")
		}
		if !allowedRouterHost(strings.TrimSpace(job.Router.Host)) {
			return nil, errors.New("collector router write job has a non-private router host")
		}
	case "router_operation":
		if job.Router == nil || strings.TrimSpace(job.Router.Host) == "" || strings.TrimSpace(job.Router.Username) == "" || job.Router.Port < 1 || job.Router.Port > 65535 {
			return nil, errors.New("collector router operation job is missing router connection details")
		}
		if !allowedRouterHost(strings.TrimSpace(job.Router.Host)) {
			return nil, errors.New("collector router operation job has a non-private router host")
		}
		if !gatewaySupportsRouterOperations(version) {
			return nil, fmt.Errorf("router operation jobs need gateway 1.1 or newer, got %q", version)
		}
		switch job.Operation {
		case "hotspot_live", "hotspot_setup", "hotspot_portal", "radius_wire", "radius_verify", "access_account_manage", "dhcp_sync", "simple_queue_manage", "walled_garden_sync", "profile_apply", "hotspot_device_disconnect", "disconnect_user", "local_fup_sync":
		default:
			return nil, fmt.Errorf("collector router operation job has unsupported operation %q", job.Operation)
		}
	default:
		return nil, fmt.Errorf("collector job has unsupported kind %q", job.Kind)
	}
	return job, nil
}

func postCollectorResult(ctx context.Context, client *http.Client, platformURL, token, version, jobID string, reports []collectorReport, resultErr *string) error {
	payload, err := json.Marshal(collectorResultRequest{Devices: reports, Error: resultErr})
	if err != nil {
		return err
	}
	endpoint := platformURL + "/api/network/collectors/jobs/" + url.PathEscape(jobID) + "/result"
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("X-Collector-Version", version)
	request.Header.Set("Content-Type", "application/json")

	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("collector result request returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

func postCollectorCheckResult(ctx context.Context, client *http.Client, platformURL, token, version, jobID string, result CollectorCheckResult) error {
	payload, err := json.Marshal(result)
	if err != nil {
		return err
	}
	endpoint := platformURL + "/api/network/collectors/jobs/" + url.PathEscape(jobID) + "/result"
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("X-Collector-Version", version)
	request.Header.Set("Content-Type", "application/json")

	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("collector check result request returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

func postCollectorOperationResult(ctx context.Context, client *http.Client, platformURL, token, version, jobID string, result routeros.OperationResult) error {
	payload, err := json.Marshal(result)
	if err != nil {
		return err
	}
	endpoint := platformURL + "/api/network/collectors/jobs/" + url.PathEscape(jobID) + "/result"
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("X-Collector-Version", version)
	request.Header.Set("Content-Type", "application/json")
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("collector operation result request returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

// executeRouterOperation opens the router and dispatches one allowlisted
// hotspot or RADIUS operation. The operation name selects a fixed Go method;
// no RouterOS command is accepted from the job payload.
func executeRouterOperation(ctx context.Context, target CollectorRouterTarget, operation string, rawOptions json.RawMessage) (routeros.OperationResult, error) {
	host := strings.TrimSpace(target.Host)
	if host == "" || !allowedRouterHost(host) {
		return routeros.OperationResult{}, errors.New("router host must be a private LAN address or local hostname")
	}
	port := target.Port
	if port <= 0 {
		port = 8728
	}
	if strings.TrimSpace(target.Username) == "" {
		return routeros.OperationResult{}, errors.New("router username is empty")
	}
	var tlsConfig *tls.Config
	allowPlaintext := false
	if port == 8729 {
		config, err := routerTLSConfig(host)
		if err != nil {
			return routeros.OperationResult{}, err
		}
		tlsConfig = config
	} else {
		allowPlaintext = true
	}
	client, err := routeros.NewClient(routeros.Options{
		Addr:           net.JoinHostPort(host, strconv.Itoa(port)),
		Username:       target.Username,
		Password:       target.Password,
		Timeout:        10 * time.Second,
		TLS:            tlsConfig,
		AllowPlaintext: allowPlaintext,
	})
	if err != nil {
		return routeros.OperationResult{}, err
	}
	defer client.Close()
	if err := client.Connect(ctx); err != nil {
		return routeros.OperationResult{}, err
	}

	switch operation {
	case "hotspot_live":
		return client.RunHotspotLiveReads(ctx)
	case "hotspot_setup":
		var opts routeros.HotspotOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("hotspot setup options are invalid")
			}
		}
		opts.ManagementHost = host
		return client.RunHotspotSetup(ctx, opts)
	case "hotspot_portal":
		var payload struct {
			Portal routeros.HotspotPortalOptions `json:"portal"`
			Radius *routeros.RadiusOptions       `json:"radius"`
		}
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &payload); err != nil {
				return routeros.OperationResult{}, errors.New("hotspot portal options are invalid")
			}
		}
		return client.RunHotspotPortal(ctx, payload.Portal, payload.Radius)
	case "radius_wire":
		var opts routeros.RadiusOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("RADIUS wiring options are invalid")
			}
		}
		return client.RunRadiusWire(ctx, opts), nil
	case "radius_verify":
		var opts routeros.RadiusOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("RADIUS verification options are invalid")
			}
		}
		return client.RunRadiusVerify(ctx, opts), nil
	case "access_account_manage":
		var opts routeros.AccessAccountManageOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("access account options are invalid")
			}
		}
		return client.RunAccessAccountManage(ctx, opts)
	case "dhcp_sync":
		var opts routeros.DHCPSyncOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("DHCP sync options are invalid")
			}
		}
		return client.RunDHCPSync(ctx, opts)
	case "simple_queue_manage":
		var opts routeros.SimpleQueueManageOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("simple queue options are invalid")
			}
		}
		return client.RunSimpleQueueManage(ctx, opts)
	case "walled_garden_sync":
		var opts routeros.WalledGardenSyncOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("walled garden options are invalid")
			}
		}
		return client.RunWalledGardenSync(ctx, opts)
	case "profile_apply":
		var opts routeros.ProfileSpec
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("profile options are invalid")
			}
		}
		return client.RunProfileApply(ctx, opts)
	case "hotspot_device_disconnect":
		var opts routeros.DeviceDisconnectOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("hotspot device disconnect options are invalid")
			}
		}
		return client.RunHotspotDeviceDisconnect(ctx, opts)
	case "disconnect_user":
		var opts routeros.DisconnectUserOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("disconnect user options are invalid")
			}
		}
		return client.RunDisconnectUser(ctx, opts)
	case "local_fup_sync":
		var opts routeros.LocalFupSyncOptions
		if len(rawOptions) > 0 {
			if err := json.Unmarshal(rawOptions, &opts); err != nil {
				return routeros.OperationResult{}, errors.New("fair-use sync options are invalid")
			}
		}
		return client.RunLocalFupSync(ctx, opts)
	default:
		return routeros.OperationResult{}, fmt.Errorf("unsupported router operation %q", operation)
	}
}

func postCollectorWriteResult(ctx context.Context, client *http.Client, platformURL, token, version, jobID string, result routeros.WriteResult) error {
	payload, err := json.Marshal(result)
	if err != nil {
		return err
	}
	endpoint := platformURL + "/api/network/collectors/jobs/" + url.PathEscape(jobID) + "/result"
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+token)
	request.Header.Set("X-Collector-Version", version)
	request.Header.Set("Content-Type", "application/json")
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("collector write result request returned HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))
	}
	return nil
}

// executeRouterWrite runs one fixed account operation on the site LAN. Every
// RouterOS word is built in the routeros package; this function only maps the
// allowlisted action name to a method.
func executeRouterWrite(ctx context.Context, target CollectorRouterTarget, action string, account routeros.AccountSpec, profile *routeros.ProfileSpec) (routeros.WriteResult, error) {
	host := strings.TrimSpace(target.Host)
	if host == "" || !allowedRouterHost(host) {
		return routeros.WriteResult{}, errors.New("router host must be a private LAN address or local hostname")
	}
	port := target.Port
	if port <= 0 {
		port = 8728
	}
	if strings.TrimSpace(target.Username) == "" {
		return routeros.WriteResult{}, errors.New("router username is empty")
	}
	var tlsConfig *tls.Config
	allowPlaintext := false
	if port == 8729 {
		config, err := routerTLSConfig(host)
		if err != nil {
			return routeros.WriteResult{}, err
		}
		tlsConfig = config
	} else {
		allowPlaintext = true
	}
	client, err := routeros.NewClient(routeros.Options{
		Addr:           net.JoinHostPort(host, strconv.Itoa(port)),
		Username:       target.Username,
		Password:       target.Password,
		Timeout:        10 * time.Second,
		TLS:            tlsConfig,
		AllowPlaintext: allowPlaintext,
	})
	if err != nil {
		return routeros.WriteResult{}, err
	}
	defer client.Close()
	if err := client.Connect(ctx); err != nil {
		return routeros.WriteResult{}, err
	}
	switch action {
	case "account_apply":
		return client.ApplyAccount(ctx, profile, account)
	case "account_disable":
		return client.SetAccountEnabled(ctx, account.Username, account.Kind, false)
	case "account_remove":
		return client.RemoveAccount(ctx, account.Username, account.Kind)
	default:
		return routeros.WriteResult{}, fmt.Errorf("unsupported router write action %q", action)
	}
}

var routerUptimePattern = regexp.MustCompile(`^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$`)

func parseRouterUptimeSeconds(value string) (int, bool) {
	match := routerUptimePattern.FindStringSubmatch(strings.TrimSpace(value))
	if match == nil || strings.TrimSpace(value) == "" {
		return 0, false
	}
	total := 0
	for i, multiplier := range []int{86400, 3600, 60, 1} {
		if match[i+1] == "" {
			continue
		}
		n, err := strconv.Atoi(match[i+1])
		if err != nil {
			return 0, false
		}
		total += n * multiplier
	}
	return total, true
}

func routerTLSConfig(host string) (*tls.Config, error) {
	ca := strings.TrimSpace(os.Getenv("ROUTEROS_API_CA"))
	if ca == "" {
		return nil, errors.New("API-SSL on port 8729 requires ROUTEROS_API_CA on the LAN agent")
	}
	var pemData []byte
	if strings.Contains(ca, "-----BEGIN") {
		pemData = []byte(ca)
	} else {
		data, err := os.ReadFile(ca)
		if err != nil {
			return nil, errors.New("ROUTEROS_API_CA could not be read")
		}
		pemData = data
	}
	pool := x509.NewCertPool()
	if !pool.AppendCertsFromPEM(pemData) {
		return nil, errors.New("ROUTEROS_API_CA is not a valid PEM certificate")
	}
	return &tls.Config{ServerName: host, RootCAs: pool, MinVersion: tls.VersionTLS12}, nil
}

// CheckRouter logs in to a router over the local LAN and reads fixed
// read-only system state. It never changes a router setting.
func CheckRouter(ctx context.Context, target CollectorRouterTarget) (CollectorCheckResult, error) {
	result := CollectorCheckResult{}
	host := strings.TrimSpace(target.Host)
	if host == "" {
		return result, errors.New("router host is empty")
	}
	port := target.Port
	if port <= 0 {
		port = 8728
	}
	if strings.TrimSpace(target.Username) == "" {
		return result, errors.New("router username is empty")
	}

	var tlsConfig *tls.Config
	allowPlaintext := false
	if port == 8729 {
		config, err := routerTLSConfig(host)
		if err != nil {
			return result, err
		}
		tlsConfig = config
	} else {
		allowPlaintext = true
	}

	client, err := routeros.NewClient(routeros.Options{
		Addr:           net.JoinHostPort(host, strconv.Itoa(port)),
		Username:       target.Username,
		Password:       target.Password,
		Timeout:        10 * time.Second,
		TLS:            tlsConfig,
		AllowPlaintext: allowPlaintext,
	})
	if err != nil {
		return result, err
	}
	defer client.Close()
	if err := client.Connect(ctx); err != nil {
		return result, err
	}

	live, err := client.ReadLive(ctx)
	if err != nil {
		return result, err
	}
	result.Reachable = true
	result.RxBytes = live.RxBytes
	result.TxBytes = live.TxBytes
	result.Leases = len(live.Leases)
	result.Sessions = len(live.PPPSessions) + len(live.HotspotUsers)
	if version := strings.TrimSpace(live.Resource["version"]); version != "" {
		result.Version = &version
	}
	model := strings.TrimSpace(live.Resource["board-name"])
	if model == "" {
		model = strings.TrimSpace(live.Resource["model"])
	}
	if model != "" {
		result.Model = &model
	}
	if uptime := strings.TrimSpace(live.Resource["uptime"]); uptime != "" {
		if seconds, ok := parseRouterUptimeSeconds(uptime); ok {
			result.UptimeSeconds = &seconds
		}
	}
	return result, nil
}

func reportsFromDiscovery(result DiscoveryResult) []collectorReport {
	reports := make([]collectorReport, 0, len(result.Routers))
	for _, router := range result.Routers {
		openPorts := append([]int(nil), router.OpenPorts...)
		capabilities := []string{}
		for _, port := range openPorts {
			switch port {
			case 8728:
				capabilities = append(capabilities, "api")
			case 8729:
				capabilities = append(capabilities, "api-ssl")
			case 80, 443:
				capabilities = append(capabilities, "web")
			case 8291:
				capabilities = append(capabilities, "winbox")
			}
		}
		if len(capabilities) == 0 {
			capabilities = append(capabilities, "none")
		}
		var ipAddress *string
		if host := strings.TrimSpace(router.Host); host != "" {
			ipAddress = &host
		}
		reports = append(reports, collectorReport{
			IPAddress:    ipAddress,
			MACAddress:   router.MACAddress,
			Hostname:     router.Identity,
			Manufacturer: "MikroTik",
			Model:        router.Model,
			OSVersion:    router.Version,
			DeviceType:   "router",
			OpenPorts:    openPorts,
			Capabilities: capabilities,
			Metadata: map[string]string{
				"via":         "router_gateway",
				"fingerprint": router.Fingerprint,
			},
		})
	}
	return reports
}
