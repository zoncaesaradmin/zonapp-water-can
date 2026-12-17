KIT ?= ../zonapp-kit-v1
TARGET_ARCH ?= amd64
APP_ID := water-can
APP_UID := 12004
IMAGE := registry.local/mini-app-$(APP_ID):bundled
SUBMISSION := release/$(TARGET_ARCH)

.PHONY: test package

test:
	go test ./...
	go vet ./...
	for script in web/*.js fixture.mjs; do node --check "$$script" || exit; done
	node "$(KIT)/kit.mjs" validate app.json openapi.json

package: test
	mkdir -p "$(SUBMISSION)"
	test ! -e "$(SUBMISSION)/$(APP_ID).release.json"
	CGO_ENABLED=0 GOOS=linux GOARCH="$(TARGET_ARCH)" go build -trimpath -o app .
	podman build --network=none --platform "linux/$(TARGET_ARCH)" --build-arg "APP_UID=$(APP_UID)" --tag "$(IMAGE)" .
	podman save --format oci-archive --output "$(SUBMISSION)/$(APP_ID).oci.tar" "$(IMAGE)"
	node "$(KIT)/kit.mjs" package app.json "$(SUBMISSION)/$(APP_ID).oci.tar" "$(TARGET_ARCH)" "$(SUBMISSION)/$(APP_ID).release.json"
	cp openapi.json "$(SUBMISSION)/$(APP_ID).openapi.json"
