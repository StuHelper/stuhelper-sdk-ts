.PHONY: setup check build test hooks
setup:
	LEFTHOOK=0 pnpm install --frozen-lockfile
check:
	pnpm exec stuhelper-check repository
	pnpm exec stuhelper-check standards --gates=sdk-internal
	pnpm run check:docs
	pnpm run check
	pnpm exec stuhelper-check workflows
build:
	pnpm run build
test:
	pnpm test
hooks:
	pnpm run hooks
