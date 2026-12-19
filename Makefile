KIT ?= $(if $(ZON_WS),$(ZON_WS)/zonapp-kit)
SUBMISSION := release/$(TARGET_ARCH)

.PHONY: check-kit test package

check-kit:
	@if [ -z "$(KIT)" ] || [ ! -f "$(KIT)/kit.mjs" ]; then \
		echo 'Set KIT to an extracted Zonapp Kit or set ZON_WS to the workspace containing zonapp-kit.' >&2; \
		exit 2; \
	fi

test: check-kit
	go test ./...
	go vet ./...
	for script in web/*.js fixture.mjs; do node --check "$$script" || exit; done
	node "$(KIT)/kit.mjs" validate openapi.json

package:
	@case "$(TARGET_ARCH)" in amd64|arm64) ;; *) echo "Set TARGET_ARCH=amd64 or TARGET_ARCH=arm64" >&2; exit 2 ;; esac
	$(MAKE) test
	@set -eu; \
	manifest=$$(node "$(KIT)/kit.mjs" manifest openapi.json); \
	metadata=$$(printf '%s' "$$manifest" | node -p 'const app = JSON.parse(require("node:fs").readFileSync(0)); [app.id, app.runAsUser].join(" ")'); \
	set -- $$metadata; \
	app_id=$$1; app_uid=$$2; \
	image="registry.local/mini-app-$$app_id:bundled"; \
	output="$(SUBMISSION)/$$app_id"; \
	mkdir -p "$(SUBMISSION)"; \
	test ! -e "$$output.release.json"; \
	CGO_ENABLED=0 GOOS=linux GOARCH="$(TARGET_ARCH)" go build -trimpath -o app .; \
	podman build --network=none --platform "linux/$(TARGET_ARCH)" --build-arg "APP_UID=$$app_uid" --tag "$$image" .; \
	podman save --format oci-archive --output "$$output.oci.tar" "$$image"; \
	node "$(KIT)/kit.mjs" contract openapi.json > "$$output.openapi.json"; \
	node "$(KIT)/kit.mjs" package openapi.json "$$output.oci.tar" "$(TARGET_ARCH)" "$$output.release.json"
