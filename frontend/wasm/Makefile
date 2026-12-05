.PHONY: build clean

WASM_OUT := ../public/homevault-sync.wasm
WASM_EXEC_SRC := $(shell go env GOROOT)/lib/wasm/wasm_exec.js
WASM_EXEC_DST := ../public/wasm_exec.js

build: $(WASM_OUT) $(WASM_EXEC_DST)

$(WASM_OUT): *.go go.mod
	GOOS=js GOARCH=wasm go build -ldflags="-s -w" -o $(WASM_OUT) .
	@echo "Built $(WASM_OUT) ($$(du -sh $(WASM_OUT) | cut -f1))"

$(WASM_EXEC_DST): $(WASM_EXEC_SRC)
	cp $(WASM_EXEC_SRC) $(WASM_EXEC_DST)
	@echo "Copied wasm_exec.js → $(WASM_EXEC_DST)"

clean:
	rm -f $(WASM_OUT) $(WASM_EXEC_DST)
