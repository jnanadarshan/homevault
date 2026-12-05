//go:build js && wasm

// sync.go — LWW diff and merge logic for the HomeVault offline PWA.
// Part of package main compiled to WebAssembly.
package main

import (
	"encoding/json"
	"fmt"
	"sort"
)

// Entity is a generic representation of any syncable HomeVault entity.
// Only fields required for sync logic are needed here.
type Entity struct {
	ID              int64  `json:"id"`
	ClientUpdatedAt int64  `json:"client_updated_at"`
	ClientID        string `json:"client_id"`
}

// SyncOperation is a pending mutation generated on the client.
type SyncOperation struct {
	OpID            string      `json:"op_id"`
	EntityType      string      `json:"entity_type"`
	EntityID        int64       `json:"entity_id"`
	Operation       string      `json:"operation"` // CREATE | UPDATE | DELETE
	Payload         interface{} `json:"payload"`
	ClientUpdatedAt int64       `json:"client_updated_at"`
}

// DiffResult is returned by ComputeSyncDiff.
type DiffResult struct {
	Operations []SyncOperation `json:"operations"`
}

// ComputeSyncDiff compares the local entity state against lastSyncAt and
// returns all operations for entities that changed after that checkpoint.
//
// localEntitiesJSON: JSON array of {id, entity_type, client_updated_at, ...full payload}
// lastSyncAt: ms-since-epoch of the last successful sync (0 = never synced)
//
// Returns: JSON-encoded DiffResult
func ComputeSyncDiff(localEntitiesJSON string, lastSyncAt int64) (string, error) {
	var entities []map[string]interface{}
	if err := json.Unmarshal([]byte(localEntitiesJSON), &entities); err != nil {
		return "", fmt.Errorf("parse entities: %w", err)
	}

	ops := make([]SyncOperation, 0, len(entities))
	for _, e := range entities {
		updatedAt, _ := jsonInt64(e["client_updated_at"])
		if updatedAt <= lastSyncAt {
			continue // not changed since last sync
		}

		entityType, _ := e["entity_type"].(string)
		id, _ := jsonInt64(e["id"])
		opType, _ := e["_op"].(string)
		if opType == "" {
			opType = "UPDATE"
			if id == 0 {
				opType = "CREATE"
			}
		}

		opID, _ := e["_op_id"].(string)
		if opID == "" {
			opID = generateOpID(entityType, id, updatedAt)
		}

		// Strip sync-internal fields from payload before sending.
		payload := copyWithout(e, "_op", "_op_id", "entity_type")

		ops = append(ops, SyncOperation{
			OpID:            opID,
			EntityType:      entityType,
			EntityID:        id,
			Operation:       opType,
			Payload:         payload,
			ClientUpdatedAt: updatedAt,
		})
	}

	// Deterministic ordering: oldest change first so server applies in causal order.
	sort.Slice(ops, func(i, j int) bool {
		return ops[i].ClientUpdatedAt < ops[j].ClientUpdatedAt
	})

	out, err := json.Marshal(DiffResult{Operations: ops})
	if err != nil {
		return "", fmt.Errorf("marshal result: %w", err)
	}
	return string(out), nil
}

// ApplyLWW decides which of two entity representations to keep using
// Last-Write-Wins semantics. Returns the winner as JSON.
//
// localJSON, serverJSON: JSON objects with at least {client_updated_at, client_id}.
// On equal timestamps, the server value wins (stable, avoids infinite retry loops).
func ApplyLWW(localJSON, serverJSON string) (string, error) {
	var local, server map[string]interface{}
	if err := json.Unmarshal([]byte(localJSON), &local); err != nil {
		return "", fmt.Errorf("parse local: %w", err)
	}
	if err := json.Unmarshal([]byte(serverJSON), &server); err != nil {
		return "", fmt.Errorf("parse server: %w", err)
	}

	localTs, _ := jsonInt64(local["client_updated_at"])
	serverTs, _ := jsonInt64(server["client_updated_at"])

	// Strictly greater — local wins only if newer.
	winner := server
	if localTs > serverTs {
		winner = local
	}

	out, err := json.Marshal(winner)
	if err != nil {
		return "", fmt.Errorf("marshal winner: %w", err)
	}
	return string(out), nil
}

// ResolveConflicts compares pending client operations against server updates
// returned from the sync endpoint. Operations that lose LWW are marked as
// superseded so the client can drop them and accept the server state.
//
// pendingOpsJSON: JSON array of SyncOperation
// serverUpdatesJSON: JSON array of {id, entity_type, client_updated_at, ...}
//
// Returns: JSON array of {op_id, keep bool, server_entity (if superseded)}
func ResolveConflicts(pendingOpsJSON, serverUpdatesJSON string) (string, error) {
	var pending []SyncOperation
	if err := json.Unmarshal([]byte(pendingOpsJSON), &pending); err != nil {
		return "", fmt.Errorf("parse pending: %w", err)
	}

	var serverUpdates []map[string]interface{}
	if err := json.Unmarshal([]byte(serverUpdatesJSON), &serverUpdates); err != nil {
		return "", fmt.Errorf("parse server_updates: %w", err)
	}

	// Index server updates by (entity_type, id) for O(1) lookup.
	type key struct {
		entityType string
		id         int64
	}
	serverMap := make(map[key]map[string]interface{}, len(serverUpdates))
	for _, su := range serverUpdates {
		et, _ := su["entity_type"].(string)
		id, _ := jsonInt64(su["id"])
		serverMap[key{et, id}] = su
	}

	type Resolution struct {
		OpID         string                 `json:"op_id"`
		Keep         bool                   `json:"keep"`
		ServerEntity map[string]interface{} `json:"server_entity,omitempty"`
	}

	results := make([]Resolution, 0, len(pending))
	for _, op := range pending {
		serverEntity, hasConflict := serverMap[key{op.EntityType, op.EntityID}]
		if !hasConflict {
			results = append(results, Resolution{OpID: op.OpID, Keep: true})
			continue
		}

		serverTs, _ := jsonInt64(serverEntity["client_updated_at"])
		keep := op.ClientUpdatedAt > serverTs // client strictly newer → keep
		var se map[string]interface{}
		if !keep {
			se = serverEntity
		}
		results = append(results, Resolution{OpID: op.OpID, Keep: keep, ServerEntity: se})
	}

	out, err := json.Marshal(results)
	if err != nil {
		return "", fmt.Errorf("marshal resolutions: %w", err)
	}
	return string(out), nil
}

// ── Helpers ───────────────────────────────────────────────────────────────────

func jsonInt64(v interface{}) (int64, bool) {
	switch n := v.(type) {
	case float64:
		return int64(n), true
	case int64:
		return n, true
	case int:
		return int64(n), true
	}
	return 0, false
}

func generateOpID(entityType string, id, ts int64) string {
	return fmt.Sprintf("%s-%d-%d", entityType, id, ts)
}

func copyWithout(m map[string]interface{}, keys ...string) map[string]interface{} {
	skip := make(map[string]bool, len(keys))
	for _, k := range keys {
		skip[k] = true
	}
	out := make(map[string]interface{}, len(m))
	for k, v := range m {
		if !skip[k] {
			out[k] = v
		}
	}
	return out
}
