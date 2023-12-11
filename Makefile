NODE ?= node
PROFILE ?= full
EVIDENCE ?= evidence/$(PROFILE)
INPUT ?=
CERT_INPUT ?= fixtures/graph-no-guess.json
OUTPUT ?=
NEGATIVE_OUTPUT ?= evidence/negative.json
RELEASE_RUN ?=
RELEASE_NOTES ?=
RELEASE_ASSET ?=

.PHONY: bootstrap doctor build test start demo count-check benchmark bench certify-board ambiguous replay browser acceptance verify negative docs release

bootstrap: doctor
	@echo "No JavaScript packages to install."

doctor:
	@$(NODE) -e "if (+process.versions.node.split('.')[0] < 22) process.exit(1); console.log('Node ' + process.versions.node)"
	@git --version
	@command -v dot >/dev/null && dot -V || echo "Graphviz is needed to regenerate diagrams."
	@$(NODE) -e "console.log('Chrome is needed for browser acceptance. Set FRONTIER_CHROME for a custom path.')"

build:
	$(NODE) tools/build.mjs

test:
	$(NODE) --test test/*.test.mjs

start:
	$(NODE) tools/serve.mjs

demo:
	$(NODE) tools/cli.mjs demo $(if $(OUTPUT),"$(OUTPUT)")

count-check: test

benchmark:
	$(NODE) --input-type=module -e "import { performanceRun } from './tools/workloads.mjs'; console.log(JSON.stringify(performanceRun(), null, 2));"

bench: benchmark

certify-board:
	$(NODE) tools/cli.mjs certify "$(CERT_INPUT)" $(if $(OUTPUT),"$(OUTPUT)")

ambiguous:
	$(NODE) tools/cli.mjs ambiguous fixtures/ambiguous.json $(if $(OUTPUT),"$(OUTPUT)")

replay:
	$(NODE) tools/cli.mjs replay $(if $(INPUT),"$(INPUT)")

browser:
	$(NODE) tools/browser.mjs evidence/browser

acceptance:
	$(NODE) tools/acceptance.mjs "$(PROFILE)" "$(EVIDENCE)"

verify:
	$(NODE) tools/verify.mjs "$(EVIDENCE)" $(if $(filter pilot,$(PROFILE)),--pilot)

negative:
	$(NODE) tools/negative.mjs "$(EVIDENCE)" "$(NEGATIVE_OUTPUT)"

docs:
	@for path in docs/diagrams/*.dot; do dot -Tsvg "$$path" -o "$${path%.dot}.svg" || exit; done

release:
	$(NODE) tools/release.mjs "$(RELEASE_RUN)" "$(RELEASE_NOTES)" $(if $(RELEASE_ASSET),"$(RELEASE_ASSET)")
