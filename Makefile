DEPLOY_DRIVER ?= quadlet
.PHONY: init dev check build image-build quadlet-check quadlet-render test test-e2e config-check compose-config up down restart status logs
init:
	node scripts/init.mjs
dev:
	corepack yarn dev
check:
	corepack yarn check
build:
	corepack yarn build
image-build:
	node scripts/quadlet.ts build
quadlet-check:
	node scripts/quadlet.ts check
quadlet-render:
	node scripts/quadlet.ts render
test:
	corepack yarn check && corepack yarn test:build-privacy
test-e2e:
	corepack yarn test:e2e
config-check:
	corepack yarn config:check
compose-config:
	./booeluo config
up:
	@if [ "$(DEPLOY_DRIVER)" = "quadlet" ]; then node scripts/quadlet.ts up; else ./booeluo up; fi
down:
	@if [ "$(DEPLOY_DRIVER)" = "quadlet" ]; then node scripts/quadlet.ts down; else ./booeluo down; fi
restart:
	@if [ "$(DEPLOY_DRIVER)" = "quadlet" ]; then node scripts/quadlet.ts restart; else ./booeluo down && ./booeluo up; fi
status:
	@if [ "$(DEPLOY_DRIVER)" = "quadlet" ]; then node scripts/quadlet.ts status; else ./booeluo status; fi
logs:
	@if [ "$(DEPLOY_DRIVER)" = "quadlet" ]; then node scripts/quadlet.ts logs; else ./booeluo logs; fi
