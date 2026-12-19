package main

import (
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"time"

	"miniapp/sdk"
)

//go:embed web/*
var assets embed.FS

const offering = "water-can"

func main() {
	logger, closeLog, err := sdk.OpenLogger(os.Getenv("ZON_APP_LOG_PATH"))
	if err != nil {
		log.Fatal("cannot open Water Can application log")
	}
	defer closeLog()

	addr := os.Getenv("ZONAPP_LISTEN_ADDR")
	fixture := os.Getenv("ZONAPP_LOCAL_FIXTURE") == "1"
	if fixture {
		host, _, err := net.SplitHostPort(addr)
		if err != nil || host != "127.0.0.1" {
			logger.Error("fixture_requires_loopback_listener")
			os.Exit(1)
		}
	}
	server := sdk.NewServer(addr, routes(fixture))
	server.ReadTimeout = 10 * time.Second
	server.WriteTimeout = 20 * time.Second
	logger.Info("water_can_listening", "address", server.Addr)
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
	for audience, workspace := range map[sdk.Audience]string{sdk.Customer: "/app", sdk.Provider: "/provider"} {
		prefix := workspace + "/mini-apps/" + offering + "/"
		mux.Handle("GET "+prefix, http.StripPrefix(prefix, http.FileServer(http.FS(web))))
		sdk.RegisterWorkspaceHeader(mux, prefix)
		api := "/api/" + string(audience) + "/v1/applications/" + offering + "/"
		mux.HandleFunc("GET "+api+"workspace", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "private, no-store")
			if _, ok := sdk.PrincipalFromRequest(r, audience); !ok {
				http.Error(w, "Water Can requires the "+string(audience)+" session.", http.StatusForbidden)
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
	sdk.RegisterHealth(mux, nil)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	})
}

func reply(w http.ResponseWriter, payload any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(payload)
}
