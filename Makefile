CARD ?=
TESTS ?=

.PHONY: verify test lint

verify:
	@CARD="$(CARD)" TESTS="$(TESTS)" ./scripts/verify.sh

test:
	@./scripts/verify.sh

lint:
	@echo "no linter configured"
