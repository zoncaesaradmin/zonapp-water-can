package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestWorkspaceRequiresMatchingTrustedAudience(t *testing.T) {
	handler := routes(false)
	for _, audience := range []string{"customer", "provider"} {
		t.Run(audience, func(t *testing.T) {
			path := "/api/" + audience + "/v1/applications/water-can/workspace"
			r := httptest.NewRequest(http.MethodGet, path, nil)
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != http.StatusForbidden {
				t.Fatal("workspace accepted an unauthenticated request")
			}
			r.Header.Set("X-Appliance-Auth-Domain", "application")
			r.Header.Set("X-Appliance-Auth-Method", "mobile_otp")
			r.Header.Set("X-Appliance-Operator-Account-ID", "account")
			r.Header.Set("X-Appliance-Operator-User-ID", "user")
			r.Header.Set("X-Appliance-Auth-Audience", audience+"-other")
			w = httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != http.StatusForbidden {
				t.Fatal("workspace accepted another audience")
			}
			r.Header.Set("X-Appliance-Auth-Audience", audience)
			w = httptest.NewRecorder()
			handler.ServeHTTP(w, r)
			if w.Code != http.StatusOK || w.Header().Get("Cache-Control") != "private, no-store" {
				t.Fatalf("unexpected authenticated workspace response: %d %s", w.Code, w.Body)
			}
		})
	}
}
