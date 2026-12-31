package routeros

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
)

// AccountSpec is the allowlisted account shape the LAN agent can write.
// There is no arbitrary command or path field: the menu is selected only by
// Kind, and every RouterOS word is built inside this package.
type AccountSpec struct {
	Username           string  `json:"username"`
	Password           string  `json:"password,omitempty"`
	Kind               string  `json:"kind"`
	Profile            string  `json:"profile"`
	RemoteAddress      string  `json:"remoteAddress,omitempty"`
	RateLimit          *string `json:"rateLimit,omitempty"`
	Enabled            *bool   `json:"enabled,omitempty"`
	LimitUptimeSeconds *int    `json:"limitUptimeSeconds,omitempty"`
	LimitBytesTotal    *string `json:"limitBytesTotal,omitempty"`
}

// ProfileSpec is the plan profile to write before the account, when present.
type ProfileSpec struct {
	Name                  string  `json:"name"`
	DownloadKbps          float64 `json:"downloadKbps"`
	UploadKbps            float64 `json:"uploadKbps"`
	SessionTimeoutMinutes float64 `json:"sessionTimeoutMinutes"`
	SharedUsers           *int    `json:"sharedUsers,omitempty"`
	Hotspot               *bool   `json:"hotspot,omitempty"`
	PPPoE                 *bool   `json:"pppoe,omitempty"`
}

// AccountObservation is a read-back of the account after a write.
type AccountObservation struct {
	Username string `json:"username"`
	Existing bool   `json:"existing"`
	Disabled bool   `json:"disabled"`
	Profile  string `json:"profile,omitempty"`
	Verified bool   `json:"verified"`
}

// WriteResult is a verified answer for one allowlisted operation.
type WriteResult struct {
	OK      bool                `json:"ok"`
	Detail  string              `json:"detail"`
	Error   string              `json:"error,omitempty"`
	Account *AccountObservation `json:"account,omitempty"`
}

func validRouterText(value string, max int) bool {
	if len(value) > max {
		return false
	}
	for _, r := range value {
		if r == 0 || r == '\r' || r == '\n' {
			return false
		}
	}
	return true
}

func accountPath(kind string) (string, error) {
	switch kind {
	case "pppoe":
		return "/ppp/secret", nil
	case "hotspot":
		return "/ip/hotspot/user", nil
	default:
		return "", errors.New("account kind must be pppoe or hotspot")
	}
}

func boolFromRow(row Row, key string) bool {
	value := strings.ToLower(strings.TrimSpace(row[key]))
	return value == "yes" || value == "true"
}

func formatRate(kbps float64) string {
	safe := 0.0
	if !math.IsNaN(kbps) && !math.IsInf(kbps, 0) && kbps > 0 {
		safe = math.Floor(kbps)
	}
	if safe == 0 {
		return "0k"
	}
	if safe >= 1000 && math.Mod(safe, 1000) == 0 {
		return strconv.FormatInt(int64(safe/1000), 10) + "M"
	}
	return strconv.FormatInt(int64(safe), 10) + "k"
}

func toMikrotikRateLimit(downloadKbps, uploadKbps float64) string {
	return formatRate(uploadKbps) + "/" + formatRate(downloadKbps)
}

// writeProfile writes the PPP and/or HotSpot profile and verifies the rate.
func (c *Client) writeProfile(ctx context.Context, profile ProfileSpec) error {
	if strings.TrimSpace(profile.Name) == "" || !validRouterText(profile.Name, 120) {
		return errors.New("profile name is invalid")
	}
	rate := toMikrotikRateLimit(profile.DownloadKbps, profile.UploadKbps)
	timeout := int(math.Round(profile.SessionTimeoutMinutes)) * 60
	if timeout < 0 {
		timeout = 0
	}
	pppoe := profile.PPPoE == nil || *profile.PPPoE
	hotspot := profile.Hotspot == nil || *profile.Hotspot
	sharedUsers := 1
	if profile.SharedUsers != nil && *profile.SharedUsers > 0 {
		sharedUsers = *profile.SharedUsers
	}

	if pppoe {
		rows, _, err := c.command(ctx, []string{"/ppp/profile/print"})
		if err != nil {
			return err
		}
		var id string
		for _, row := range rows {
			if row["name"] == profile.Name {
				id = row[".id"]
				break
			}
		}
		if id != "" {
			if _, _, err := c.command(ctx, []string{
				"/ppp/profile/set",
				"=.id=" + id,
				"=rate-limit=" + rate,
				"=idle-timeout=" + strconv.Itoa(timeout),
				"=only-one=yes",
				"=comment=Tenvik plan profile",
			}); err != nil {
				return err
			}
		} else {
			if _, _, err := c.command(ctx, []string{
				"/ppp/profile/add",
				"=name=" + profile.Name,
				"=rate-limit=" + rate,
				"=idle-timeout=" + strconv.Itoa(timeout),
				"=only-one=yes",
				"=comment=Tenvik plan profile",
			}); err != nil {
				return err
			}
		}
		verified, _, err := c.command(ctx, []string{"/ppp/profile/print"})
		if err != nil {
			return err
		}
		matched := false
		for _, row := range verified {
			if row["name"] == profile.Name && row["rate-limit"] == rate {
				matched = true
				break
			}
		}
		if !matched {
			return errors.New("RouterOS acknowledged the PPP profile write but read-back did not match the requested rate")
		}
	}

	if hotspot {
		rows, _, err := c.command(ctx, []string{"/ip/hotspot/user/profile/print"})
		if err != nil {
			return err
		}
		var id string
		for _, row := range rows {
			if row["name"] == profile.Name {
				id = row[".id"]
				break
			}
		}
		if id != "" {
			if _, _, err := c.command(ctx, []string{
				"/ip/hotspot/user/profile/set",
				"=.id=" + id,
				"=rate-limit=" + rate,
				"=session-timeout=" + strconv.Itoa(timeout),
				"=shared-users=" + strconv.Itoa(sharedUsers),
			}); err != nil {
				return err
			}
		} else {
			if _, _, err := c.command(ctx, []string{
				"/ip/hotspot/user/profile/add",
				"=name=" + profile.Name,
				"=rate-limit=" + rate,
				"=session-timeout=" + strconv.Itoa(timeout),
				"=shared-users=" + strconv.Itoa(sharedUsers),
				"=comment=Tenvik plan profile",
			}); err != nil {
				return err
			}
		}
		verified, _, err := c.command(ctx, []string{"/ip/hotspot/user/profile/print"})
		if err != nil {
			return err
		}
		matched := false
		for _, row := range verified {
			if row["name"] == profile.Name && row["rate-limit"] == rate {
				matched = true
				break
			}
		}
		if !matched {
			return errors.New("RouterOS acknowledged the HotSpot profile write but read-back did not match the requested rate")
		}
	}

	return nil
}

func (c *Client) verifyAccount(ctx context.Context, spec AccountSpec, path string) (AccountObservation, error) {
	rows, _, err := c.command(ctx, []string{path + "/print"})
	if err != nil {
		return AccountObservation{}, err
	}
	for _, row := range rows {
		if row["name"] != spec.Username || row[".id"] == "" {
			continue
		}
		disabled := boolFromRow(row, "disabled")
		expectedDisabled := spec.Enabled != nil && !*spec.Enabled
		observation := AccountObservation{
			Username: spec.Username,
			Existing: true,
			Disabled: disabled,
			Profile:  row["profile"],
		}
		if spec.Profile != "" && row["profile"] != spec.Profile {
			return observation, errors.New("account profile did not match after write")
		}
		if disabled != expectedDisabled {
			return observation, errors.New("account disabled state did not match after write")
		}
		if spec.Kind == "hotspot" && spec.LimitBytesTotal != nil && strings.TrimSpace(*spec.LimitBytesTotal) != "" {
			expected := strings.TrimSpace(*spec.LimitBytesTotal)
			if expected == "" {
				expected = "0"
			}
			if strings.TrimLeft(row["limit-bytes-total"], "0") != strings.TrimLeft(expected, "0") &&
				!(strings.Trim(row["limit-bytes-total"], "0") == "" && strings.Trim(expected, "0") == "") {
				return observation, errors.New("account traffic limit did not match after write")
			}
		}
		observation.Verified = true
		return observation, nil
	}
	return AccountObservation{Username: spec.Username}, errors.New("account was not found after write")
}

func hotspotLimitWords(spec AccountSpec) []string {
	uptime := "0s"
	if spec.LimitUptimeSeconds != nil && *spec.LimitUptimeSeconds > 0 {
		uptime = strconv.Itoa(*spec.LimitUptimeSeconds) + "s"
	}
	bytes := "0"
	if spec.LimitBytesTotal != nil {
		value := strings.TrimSpace(*spec.LimitBytesTotal)
		if value != "" && value != "0" {
			valid := true
			for _, r := range value {
				if r < '0' || r > '9' {
					valid = false
					break
				}
			}
			if valid {
				bytes = strings.TrimLeft(value, "0")
				if bytes == "" {
					bytes = "0"
				}
			}
		}
	}
	return []string{"=limit-uptime=" + uptime, "=limit-bytes-total=" + bytes}
}

// ApplyAccount writes the optional profile, creates or updates the account,
// and verifies the visible row before reporting success.
func (c *Client) ApplyAccount(ctx context.Context, profile *ProfileSpec, spec AccountSpec) (WriteResult, error) {
	path, err := accountPath(spec.Kind)
	if err != nil {
		return WriteResult{}, err
	}
	if strings.TrimSpace(spec.Username) == "" || !validRouterText(spec.Username, 100) {
		return WriteResult{}, errors.New("account username is invalid")
	}
	if !validRouterText(spec.Profile, 120) {
		return WriteResult{}, errors.New("account profile is invalid")
	}
	if !validRouterText(spec.Password, 256) {
		return WriteResult{}, errors.New("account password is invalid")
	}
	if !validRouterText(spec.RemoteAddress, 64) {
		return WriteResult{}, errors.New("account remote address is invalid")
	}
	if profile != nil {
		if err := c.writeProfile(ctx, *profile); err != nil {
			return WriteResult{}, err
		}
	}

	rows, _, err := c.command(ctx, []string{path + "/print"})
	if err != nil {
		return WriteResult{}, err
	}
	var id string
	for _, row := range rows {
		if row["name"] == spec.Username {
			id = row[".id"]
			break
		}
	}

	disabled := spec.Enabled != nil && !*spec.Enabled
	created := id == ""
	if created {
		words := []string{path + "/add", "=name=" + spec.Username}
		if spec.Password != "" {
			words = append(words, "=password="+spec.Password)
		}
		if spec.Profile != "" {
			words = append(words, "=profile="+spec.Profile)
		}
		if spec.Kind == "pppoe" && spec.RemoteAddress != "" {
			words = append(words, "=remote-address="+spec.RemoteAddress)
		}
		if spec.Kind == "hotspot" {
			words = append(words, hotspotLimitWords(spec)...)
		}
		if disabled {
			words = append(words, "=disabled=yes")
		}
		if _, _, err := c.command(ctx, words); err != nil {
			return WriteResult{}, err
		}
	} else {
		words := []string{path + "/set", "=.id=" + id}
		if spec.Password != "" {
			words = append(words, "=password="+spec.Password)
		}
		if spec.Profile != "" {
			words = append(words, "=profile="+spec.Profile)
		}
		if spec.Kind == "pppoe" && spec.RemoteAddress != "" {
			words = append(words, "=remote-address="+spec.RemoteAddress)
		}
		if spec.Kind == "hotspot" {
			words = append(words, hotspotLimitWords(spec)...)
		}
		if disabled {
			words = append(words, "=disabled=yes")
		} else {
			words = append(words, "=disabled=no")
		}
		if _, _, err := c.command(ctx, words); err != nil {
			return WriteResult{}, err
		}
	}

	observation, err := c.verifyAccount(ctx, spec, path)
	if err != nil {
		detail := "the write command was acknowledged but read-back did not match"
		return WriteResult{
			OK:      false,
			Detail:  detail,
			Error:   fmt.Sprintf("RouterOS did not return the expected account configuration after %s.", map[bool]string{true: "creation", false: "update"}[created]),
			Account: &observation,
		}, nil
	}
	detail := "the account was updated and verified"
	if created {
		detail = "the account was created and verified"
	}
	return WriteResult{OK: true, Detail: detail, Account: &observation}, nil
}

// SetAccountEnabled switches an existing account on or off and verifies it.
func (c *Client) SetAccountEnabled(ctx context.Context, username, kind string, enabled bool) (WriteResult, error) {
	path, err := accountPath(kind)
	if err != nil {
		return WriteResult{}, err
	}
	if strings.TrimSpace(username) == "" || !validRouterText(username, 100) {
		return WriteResult{}, errors.New("account username is invalid")
	}
	rows, _, err := c.command(ctx, []string{path + "/print"})
	if err != nil {
		return WriteResult{}, err
	}
	var id string
	for _, row := range rows {
		if row["name"] == username {
			id = row[".id"]
			break
		}
	}
	if id == "" {
		return WriteResult{
			OK:      true,
			Detail:  "the router has no such account",
			Account: &AccountObservation{Username: username, Existing: false},
		}, nil
	}
	value := "yes"
	if enabled {
		value = "no"
	}
	if _, _, err := c.command(ctx, []string{path + "/set", "=.id=" + id, "=disabled=" + value}); err != nil {
		return WriteResult{}, err
	}
	rows, _, err = c.command(ctx, []string{path + "/print"})
	if err != nil {
		return WriteResult{}, err
	}
	for _, row := range rows {
		if row["name"] == username {
			observation := AccountObservation{
				Username: username,
				Existing: true,
				Disabled: boolFromRow(row, "disabled"),
				Profile:  row["profile"],
				Verified: boolFromRow(row, "disabled") != enabled,
			}
			if !observation.Verified {
				return WriteResult{OK: false, Detail: "the enabled state read-back did not match", Error: "RouterOS did not apply the account enabled state.", Account: &observation}, nil
			}
			detail := "the account was switched off"
			if enabled {
				detail = "the account was switched on"
			}
			return WriteResult{OK: true, Detail: detail, Account: &observation}, nil
		}
	}
	return WriteResult{OK: false, Detail: "the account disappeared after the update", Error: "the account could not be verified after switching it."}, nil
}

// RemoveAccount removes the account if present. Absence is success.
func (c *Client) RemoveAccount(ctx context.Context, username, kind string) (WriteResult, error) {
	path, err := accountPath(kind)
	if err != nil {
		return WriteResult{}, err
	}
	if strings.TrimSpace(username) == "" || !validRouterText(username, 100) {
		return WriteResult{}, errors.New("account username is invalid")
	}
	rows, _, err := c.command(ctx, []string{path + "/print"})
	if err != nil {
		return WriteResult{}, err
	}
	var id string
	for _, row := range rows {
		if row["name"] == username {
			id = row[".id"]
			break
		}
	}
	if id == "" {
		return WriteResult{
			OK:      true,
			Detail:  "the router had no such account",
			Account: &AccountObservation{Username: username, Existing: false},
		}, nil
	}
	if _, _, err := c.command(ctx, []string{path + "/remove", "=.id=" + id}); err != nil {
		return WriteResult{}, err
	}
	return WriteResult{
		OK:      true,
		Detail:  "the account was removed",
		Account: &AccountObservation{Username: username, Existing: false},
	}, nil
}
