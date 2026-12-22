.PHONY: init dev check build test test-e2e config-check compose-config up down restart status logs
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
	corepack yarn config:check
compose-config:
	./booeluo config
up:
	./booeluo up
down:
	./booeluo down
restart:
	./booeluo down && ./booeluo up
status:
	./booeluo status
logs:
	./booeluo logs
