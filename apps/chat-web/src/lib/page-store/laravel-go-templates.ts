/**
 * Static Go project templates for the Laravel Go SSR exporter (ADR 0075, Phases 2–3).
 * Aligned with fastygo/laravel-starter @ 3c80530 conventions.
 */
export { APP_CSS, HOME_HTML, LAYOUT_HTML, WEB_TEST_GO } from "./laravel-go-views.ts";

export const GO_MOD = `module app

go 1.22
`;

export const MAKEFILE = `.PHONY: run test vet build

run:
	go run .

test:
	go test -v ./...

vet:
	go vet ./...

build:
	go build -o site .
`;

export const MAIN_GO = `package main

import (
	"log"
	"net/http"
	"os"

	"app/internal/web"
)

func main() {
	addr := os.Getenv("ADDR")
	if addr == "" {
		addr = ":8080"
	}
	handler, err := web.Handler()
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, handler))
}
`;

export const WEB_GO = `package web

import (
	"embed"
	"encoding/json"
	"html/template"
	"io/fs"
	"net/http"
	"strings"
	"sync"
)

//go:embed assets/site.json assets/views/*.html assets/static/*
var assetsFS embed.FS

type BlockView struct {
	ID        string           \`json:"id"\`
	Item      string           \`json:"item"\`
	Props     map[string]any   \`json:"props"\`
	ListItems []map[string]any \`json:"listItems,omitempty"\`
}

type NavItem struct {
	Label string \`json:"label"\`
	Path  string \`json:"path"\`
}

type RouteEntry struct {
	Path     string \`json:"path"\`
	PageSlug string \`json:"pageSlug"\`
	Title    string \`json:"title"\`
	Kind     string \`json:"kind"\`
}

type FormField struct {
	Name      string \`json:"name"\`
	Label     string \`json:"label"\`
	InputType string \`json:"inputType"\`
	Required  bool   \`json:"required,omitempty"\`
}

type FormSpec struct {
	ID             string      \`json:"id"\`
	Collection     string      \`json:"collection"\`
	Endpoint       string      \`json:"endpoint"\`
	HoneypotField  string      \`json:"honeypotField,omitempty"\`
	SubmitLabel    string      \`json:"submitLabel"\`
	SuccessMessage string      \`json:"successMessage"\`
	Fields         []FormField \`json:"fields"\`
}

type SiteDoc struct {
	Slug        string       \`json:"slug"\`
	Title       string       \`json:"title"\`
	Locale      string       \`json:"locale"\`
	Fingerprint string       \`json:"fingerprint,omitempty"\`
	EntityModel string       \`json:"entityModel,omitempty"\`
	Blocks      []BlockView  \`json:"blocks"\`
	Navigation  []NavItem    \`json:"navigation,omitempty"\`
	Routes      []RouteEntry \`json:"routes,omitempty"\`
	Forms       []FormSpec   \`json:"forms,omitempty"\`
}

type pageData struct {
	Site       SiteDoc
	PageTitle  string
	PropsAlt   map[string]string
	ActionHref map[string]string
}

const cspHeader = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'none'; base-uri 'self'; form-action 'self'"

func Handler() (http.Handler, error) {
	raw, err := assetsFS.ReadFile("assets/site.json")
	if err != nil {
		return nil, err
	}
	var site SiteDoc
	if err := json.Unmarshal(raw, &site); err != nil {
		return nil, err
	}
	tmpl, err := template.ParseFS(assetsFS, "assets/views/layout.html", "assets/views/home.html")
	if err != nil {
		return nil, err
	}
	staticSub, err := fs.Sub(assetsFS, "assets/static")
	if err != nil {
		return nil, err
	}
	propsAlt := map[string]string{}
	actionHref := map[string]string{}
	for _, b := range site.Blocks {
		if img, ok := b.Props["image"].(string); ok {
			if alt, ok := b.Props["imageAlt"].(string); ok {
				propsAlt[img] = alt
			}
		}
		if lbl, ok := b.Props["actionLabel"].(string); ok {
			if href, ok := b.Props["actionHref"].(string); ok {
				actionHref[lbl] = href
			}
		}
	}
	routesByPath := map[string]RouteEntry{"/": {Path: "/", PageSlug: site.Slug, Title: site.Title, Kind: "static"}}
	for _, rt := range site.Routes {
		routesByPath[rt.Path] = rt
	}
	formsByEndpoint := map[string]FormSpec{}
	for _, f := range site.Forms {
		formsByEndpoint[f.Endpoint] = f
	}
	var mu sync.Mutex
	leads := []map[string]string{}

	mux := http.NewServeMux()
	mux.Handle("/static/", http.StripPrefix("/static/", http.FileServer(http.FS(staticSub))))
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "fingerprint": site.Fingerprint})
	})
	mux.HandleFunc("/api/v1/entity/status", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":          true,
			"schema_uri":  "urn:smarty-cab:entity:3",
			"model":       site.EntityModel,
			"fingerprint": site.Fingerprint,
			"routes":      len(routesByPath),
		})
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost {
			form, ok := formsByEndpoint[r.URL.Path]
			if !ok {
				http.NotFound(w, r)
				return
			}
			_ = r.ParseForm()
			if form.HoneypotField != "" && strings.TrimSpace(r.FormValue(form.HoneypotField)) != "" {
				w.WriteHeader(http.StatusCreated)
				_, _ = w.Write([]byte(form.SuccessMessage))
				return
			}
			rec := map[string]string{}
			for _, f := range form.Fields {
				val := strings.TrimSpace(r.FormValue(f.Name))
				if f.Required && val == "" {
					http.Error(w, "missing required field: "+f.Name, http.StatusUnprocessableEntity)
					return
				}
				if f.InputType == "email" && val != "" && !strings.Contains(val, "@") {
					http.Error(w, "invalid email: "+f.Name, http.StatusUnprocessableEntity)
					return
				}
				rec[f.Name] = val
			}
			mu.Lock()
			leads = append(leads, rec)
			mu.Unlock()
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(form.SuccessMessage))
			return
		}
		rt, ok := routesByPath[r.URL.Path]
		if !ok {
			http.NotFound(w, r)
			return
		}
		title := rt.Title
		if title == "" {
			title = site.Title
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_ = tmpl.ExecuteTemplate(w, "home.html", pageData{Site: site, PageTitle: title, PropsAlt: propsAlt, ActionHref: actionHref})
	})

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", cspHeader)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		mux.ServeHTTP(w, r)
	}), nil
}
`;
