.PHONY: init dev check build test test-e2e config-check compose-config up down
CONTAINER_ENGINE ?= docker
init:
	node scripts/init.mjs
dev:
	corepack yarn dev
check:
	corepack yarn check
build:
	corepack yarn build
test:
	corepack yarn test
test-e2e:
	corepack yarn test:e2e
config-check:
	node --experimental-strip-types scripts/config-check.ts
compose-config:
	CONTAINER_ENGINE=$(CONTAINER_ENGINE) node --experimental-strip-types scripts/compose.ts config
up:
	CONTAINER_ENGINE=$(CONTAINER_ENGINE) node --experimental-strip-types scripts/compose.ts up
down:
	CONTAINER_ENGINE=$(CONTAINER_ENGINE) node --experimental-strip-types scripts/compose.ts down
