package routergateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const defaultPollerVersion = "tenvik-router-gateway/1.0"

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
}

type collectorJob struct {
	ID    string `json:"id"`
	Range string `json:"range"`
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
	if strings.TrimSpace(payload.Job.ID) == "" || strings.TrimSpace(payload.Job.Range) == "" {
		return nil, errors.New("collector job is missing an id or private range")
	}
	return payload.Job, nil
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
