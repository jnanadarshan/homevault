//go:build js && wasm

// main.go — WebAssembly entry point for the HomeVault sync engine.
// Exposes Go sync functions to the browser JavaScript environment via
// the syscall/js bridge under the window.homeVaultSync namespace.
//
// Build:
//   GOOS=js GOARCH=wasm go build -ldflags="-s -w" -o ../public/homevault-sync.wasm .
package main

import (
	"encoding/json"
	"fmt"
	"math/rand"
	"syscall/js"
	"time"
)

func main() {
	// Seed deterministic random source for client ID generation.
	rand.New(rand.NewSource(time.Now().UnixNano()))

	ns := js.Global().Get("Object").New()

	// computeSyncDiff(localEntitiesJSON: string, lastSyncAt: number) => string
	ns.Set("computeSyncDiff", js.FuncOf(func(this js.Value, args []js.Value) interface{} {
		if len(args) < 2 {
			return errorResult("computeSyncDiff requires 2 arguments")
		}
		result, err := ComputeSyncDiff(args[0].String(), int64(args[1].Float()))
		if err != nil {
			return errorResult(err.Error())
		}
		return successResult(result)
	}))

	// applyLWW(localJSON: string, serverJSON: string) => string
	ns.Set("applyLWW", js.FuncOf(func(this js.Value, args []js.Value) interface{} {
		if len(args) < 2 {
			return errorResult("applyLWW requires 2 arguments")
		}
		result, err := ApplyLWW(args[0].String(), args[1].String())
		if err != nil {
			return errorResult(err.Error())
		}
		return successResult(result)
	}))

	// resolveConflicts(pendingOpsJSON: string, serverUpdatesJSON: string) => string
	ns.Set("resolveConflicts", js.FuncOf(func(this js.Value, args []js.Value) interface{} {
		if len(args) < 2 {
			return errorResult("resolveConflicts requires 2 arguments")
		}
		result, err := ResolveConflicts(args[0].String(), args[1].String())
		if err != nil {
			return errorResult(err.Error())
		}
		return successResult(result)
	}))

	// generateClientId() => string  — stable UUID-style device fingerprint
	ns.Set("generateClientId", js.FuncOf(func(this js.Value, args []js.Value) interface{} {
		id := generateClientID()
		return successResult(fmt.Sprintf(`"%s"`, id))
	}))

	// nowMs() => number  — current time as ms since epoch (avoids JS Date interop)
	ns.Set("nowMs", js.FuncOf(func(this js.Value, args []js.Value) interface{} {
		return time.Now().UnixMilli()
	}))

	js.Global().Set("homeVaultSync", ns)

	// Signal readiness to the loader.
	js.Global().Call("__homeVaultSyncReady")

	// Keep the WASM module alive (channel never closed).
	select {}
}

// generateClientID produces a random UUID v4 string.
func generateClientID() string {
	b := make([]byte, 16)
	for i := range b {
		b[i] = byte(rand.Intn(256))
	}
	// Set version 4 and variant bits.
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// errorResult wraps an error in a JSON-encoded {error: string} object.
func errorResult(msg string) string {
	out, _ := json.Marshal(map[string]string{"error": msg})
	return string(out)
}

// successResult wraps the raw JSON result in {data: ...}.
// data is a raw JSON string, so we embed it directly to avoid double-encoding.
func successResult(jsonData string) string {
	return fmt.Sprintf(`{"data":%s}`, jsonData)
}
