package main

import (
	"embed"
	"encoding/json"
	"io"
	"io/fs"
	"log"
	"log/slog"
	"net"
	"net/http"
	"os"
	"time"
)

//go:embed web/*
var assets embed.FS

const offering = "water-can"

func main() {
	output := io.Writer(os.Stdout)
	if path := os.Getenv("ZON_APP_LOG_PATH"); path != "" {
		file, err := os.OpenFile(path, os.O_WRONLY|os.O_APPEND|os.O_CREATE, 0644)
		if err != nil {
			log.Fatal("cannot open Water Can application log")
		}
		defer file.Close()
		output = io.MultiWriter(file, output)
	}
	logger := slog.New(slog.NewJSONHandler(output, nil))
	addr := os.Getenv("ZONAPP_LISTEN_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	fixture := os.Getenv("ZONAPP_LOCAL_FIXTURE") == "1"
	if fixture {
		host, _, err := net.SplitHostPort(addr)
		if err != nil || host != "127.0.0.1" {
			logger.Error("fixture_requires_loopback_listener")
			os.Exit(1)
		}
	}
	server := &http.Server{
		Addr: addr, Handler: routes(fixture), ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 10 * time.Second, WriteTimeout: 20 * time.Second, IdleTimeout: time.Minute,
	}
	logger.Info("water_can_listening", "address", addr)
	if err := server.ListenAndServe(); err != nil {
		logger.Error("water_can_stopped", "error", err)
		os.Exit(1)
	}
}

func routes(fixture bool) http.Handler {
	mux := http.NewServeMux()
	web, err := fs.Sub(assets, "web")
	if err != nil {
		panic(err)
	}
	for audience, workspace := range map[string]string{"customer": "/app", "provider": "/provider"} {
		prefix := workspace + "/mini-apps/" + offering + "/"
		mux.Handle("GET "+prefix, http.StripPrefix(prefix, http.FileServer(http.FS(web))))
		api := "/api/" + audience + "/v1/applications/" + offering + "/"
		mux.HandleFunc("GET "+api+"workspace", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private, no-store")
			if !authenticated(r, audience) {
				http.Error(w, "Water Can requires the "+audience+" session.", http.StatusForbidden)
				return
			}
			reply(w, map[string]any{"offering_slug": offering, "fixture": fixture})
		})
	}
	if fixture {
		for _, workspace := range []string{"/app", "/provider"} {
			mux.HandleFunc("GET "+workspace+"/mini-apps/water-can/fixture.mjs", func(w http.ResponseWriter, r *http.Request) {
				http.ServeFile(w, r, "fixture.mjs")
			})
		}
	}
	for _, path := range []string{"/health/live", "/health/ready"} {
		mux.HandleFunc("GET "+path, func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
		})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}

func authenticated(r *http.Request, audience string) bool {
	return r.Header.Get("X-Appliance-Auth-Audience") == audience &&
		r.Header.Get("X-Appliance-Auth-Domain") == "application" &&
		r.Header.Get("X-Appliance-Auth-Method") == "mobile_otp" &&
		r.Header.Get("X-Appliance-Operator-Account-ID") != "" &&
		r.Header.Get("X-Appliance-Operator-User-ID") != ""
}

func reply(w http.ResponseWriter, payload any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(payload)
}
