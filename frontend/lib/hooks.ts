"use client";

import { useQuery, useMutation, useQueryClient, useQueryClient as useQC } from "@tanstack/react-query";
import { useEffect, useState, useCallback } from "react";
import { api, Item, Container, Stats, PaginatedResponse, Tag, SearchResult, Segment } from "@/lib/api";

// ── Query Keys ──────────────────────────────────────────────────────────
export const queryKeys = {
  items: {
    all: ["items"] as const,
    list: (params: Record<string, unknown>) => ["items", "list", params] as const,
    detail: (id: number) => ["items", "detail", id] as const,
    history: (id: number) => ["items", "history", id] as const,
    categories: ["items", "categories"] as const,
    subCategories: (category?: string) => ["items", "subCategories", category] as const,
  },
  containers: {
    all: ["containers"] as const,
    list: (flat?: boolean, parentId?: number) => ["containers", "list", { flat, parentId }] as const,
    detail: (id: number) => ["containers", "detail", id] as const,
    items: (id: number, recursive?: boolean) => ["containers", "items", id, { recursive }] as const,
  },
  segments: {
    all: ["segments"] as const,
    detail: (id: number) => ["segments", "detail", id] as const,
  },
  stats: ["stats"] as const,
  recent: ["recent"] as const,
  expiring: ["expiring"] as const,
  lowStock: ["lowStock"] as const,
  tags: ["tags"] as const,
  search: (q: string) => ["search", q] as const,
  floors: ["floors"] as const,
  backups: {
    list: ["backups"] as const,
    settings: ["backups", "settings"] as const,
  },
};

// ── Stats & Dashboard ───────────────────────────────────────────────────
export function useStats() {
  return useQuery({ queryKey: queryKeys.stats, queryFn: api.getStats });
}

export function useRecentItems() {
  return useQuery({ queryKey: queryKeys.recent, queryFn: api.getRecentItems });
}

export function useExpiringItems() {
  return useQuery({ queryKey: queryKeys.expiring, queryFn: api.getExpiringItems });
}

export function useLowStockItems() {
  return useQuery({ queryKey: queryKeys.lowStock, queryFn: api.getLowStockItems });
}

// ── Items ───────────────────────────────────────────────────────────────
export function useItems(params: {
  page?: number;
  per_page?: number;
  container_id?: number;
  q?: string;
  sort?: string;
  order?: string;
  category?: string;
  sub_category?: string;
}) {
  return useQuery({
    queryKey: queryKeys.items.list(params as Record<string, unknown>),
    queryFn: () => api.listItems(params),
    placeholderData: (prev) => prev, // Keep previous data while loading next page
  });
}

export function useItem(id: number) {
  return useQuery({
    queryKey: queryKeys.items.detail(id),
    queryFn: () => api.getItem(id),
    enabled: id > 0,
  });
}

export function useItemHistory(id: number) {
  return useQuery({
    queryKey: queryKeys.items.history(id),
    queryFn: () => api.getItemHistory(id),
    enabled: id > 0,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: queryKeys.items.categories,
    queryFn: api.listCategories,
    staleTime: 60 * 1000,
  });
}

export function useSubCategories(category?: string) {
  return useQuery({
    queryKey: queryKeys.items.subCategories(category),
    queryFn: () => api.listSubCategories(category),
    staleTime: 60 * 1000,
  });
}

// ── Containers ──────────────────────────────────────────────────────────
export function useContainers(flat?: boolean, parentId?: number) {
  return useQuery({
    queryKey: queryKeys.containers.list(flat, parentId),
    queryFn: () => api.listContainers(flat, parentId),
  });
}

export function useContainer(id: number) {
  return useQuery({
    queryKey: queryKeys.containers.detail(id),
    queryFn: () => api.getContainer(id),
    enabled: id > 0,
  });
}

export function useContainerItems(id: number, recursive?: boolean) {
  return useQuery({
    queryKey: queryKeys.containers.items(id, recursive),
    queryFn: () => api.getContainerItems(id, recursive),
    enabled: id > 0,
  });
}

// ── Segments ────────────────────────────────────────────────────────────
export function useSegments() {
  return useQuery({
    queryKey: queryKeys.segments.all,
    queryFn: api.listSegments,
    staleTime: 60 * 1000,
  });
}

export function useSegment(id: number) {
  return useQuery({
    queryKey: queryKeys.segments.detail(id),
    queryFn: () => api.getSegment(id),
    enabled: id > 0,
  });
}

export function useCreateSegment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<Segment>) => api.createSegment(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.segments.all });
    },
  });
}

export function useUpdateSegment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Segment> }) => api.updateSegment(id, data),
    onSettled: (_data, _err, { id }) => {
      qc.invalidateQueries({ queryKey: queryKeys.segments.detail(id) });
      qc.invalidateQueries({ queryKey: queryKeys.segments.all });
    },
  });
}

export function useDeleteSegment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteSegment(id),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.segments.all });
      qc.invalidateQueries({ queryKey: queryKeys.containers.all });
      qc.invalidateQueries({ queryKey: queryKeys.items.all });
    },
  });
}

// ── Tags ────────────────────────────────────────────────────────────────
export function useTags() {
  return useQuery({
    queryKey: queryKeys.tags,
    queryFn: api.listTags,
    staleTime: 60 * 1000,
  });
}

// ── Search ──────────────────────────────────────────────────────────────
export function useSearch(q: string) {
  return useQuery({
    queryKey: queryKeys.search(q),
    queryFn: () => api.search(q),
    enabled: q.length > 0,
    staleTime: 10 * 1000,
  });
}

// ── Mutations with Optimistic Updates ───────────────────────────────────

export function useCreateItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<Item>) => api.createItem(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.items.all });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
      qc.invalidateQueries({ queryKey: queryKeys.recent });
    },
  });
}

export function useUpdateItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Item> }) => api.updateItem(id, data),
    onMutate: async ({ id, data }) => {
      await qc.cancelQueries({ queryKey: queryKeys.items.detail(id) });
      const previous = qc.getQueryData<Item>(queryKeys.items.detail(id));
      if (previous) {
        qc.setQueryData(queryKeys.items.detail(id), { ...previous, ...data });
      }
      return { previous };
    },
    onError: (_err, { id }, context) => {
      if (context?.previous) {
        qc.setQueryData(queryKeys.items.detail(id), context.previous);
      }
    },
    onSettled: (_data, _err, { id }) => {
      qc.invalidateQueries({ queryKey: queryKeys.items.detail(id) });
      qc.invalidateQueries({ queryKey: queryKeys.items.all });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useDeleteItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteItem(id),
    onMutate: async (id) => {
      // Optimistically remove from all list caches
      await qc.cancelQueries({ queryKey: queryKeys.items.all });
      const queries = qc.getQueriesData<PaginatedResponse<Item>>({
        queryKey: ["items", "list"],
      });
      const snapshots: Array<{ key: readonly unknown[]; data: PaginatedResponse<Item> }> = [];
      for (const [key, data] of queries) {
        if (data) {
          snapshots.push({ key, data });
          qc.setQueryData(key, {
            ...data,
            data: data.data.filter((item) => item.id !== id),
            total: data.total - 1,
          });
        }
      }
      return { snapshots };
    },
    onError: (_err, _id, context) => {
      context?.snapshots?.forEach(({ key, data }) => {
        qc.setQueryData(key, data);
      });
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.items.all });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
      qc.invalidateQueries({ queryKey: queryKeys.recent });
    },
  });
}

export function useMoveItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...data }: { id: number; to_container_id: number; quantity?: number; notes?: string }) =>
      api.moveItem(id, data),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.items.all });
      qc.invalidateQueries({ queryKey: queryKeys.containers.all });
    },
  });
}

// ── Container Mutations ─────────────────────────────────────────────────

export function useCreateContainer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<Container>) => api.createContainer(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.containers.all });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

export function useUpdateContainer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<Container> }) => api.updateContainer(id, data),
    onMutate: async ({ id, data }) => {
      await qc.cancelQueries({ queryKey: queryKeys.containers.detail(id) });
      const previous = qc.getQueryData<Container>(queryKeys.containers.detail(id));
      if (previous) {
        qc.setQueryData(queryKeys.containers.detail(id), { ...previous, ...data });
      }
      return { previous };
    },
    onError: (_err, { id }, context) => {
      if (context?.previous) {
        qc.setQueryData(queryKeys.containers.detail(id), context.previous);
      }
    },
    onSettled: (_data, _err, { id }) => {
      qc.invalidateQueries({ queryKey: queryKeys.containers.detail(id) });
      qc.invalidateQueries({ queryKey: queryKeys.containers.all });
    },
  });
}

export function useDeleteContainer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteContainer(id),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.containers.all });
      qc.invalidateQueries({ queryKey: queryKeys.stats });
    },
  });
}

// ── Tag Mutations ───────────────────────────────────────────────────────

export function useCreateTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<Tag>) => api.createTag(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.tags });
    },
  });
}

export function useDeleteTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteTag(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: queryKeys.tags });
      const previous = qc.getQueryData<Tag[]>(queryKeys.tags);
      if (previous) {
        qc.setQueryData(queryKeys.tags, previous.filter((t) => t.id !== id));
      }
      return { previous };
    },
    onError: (_err, _id, context) => {
      if (context?.previous) {
        qc.setQueryData(queryKeys.tags, context.previous);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.tags });
    },
  });
}

// ── Image Mutations ─────────────────────────────────────────────────────

export function useUploadImage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ entityType, entityId, file }: { entityType: string; entityId: number; file: File }) =>
      api.uploadImage(entityType, entityId, file),
    onSettled: (_data, _err, { entityType, entityId }) => {
      if (entityType === "item") {
        qc.invalidateQueries({ queryKey: queryKeys.items.detail(entityId) });
      } else {
        qc.invalidateQueries({ queryKey: queryKeys.containers.detail(entityId) });
      }
    },
  });
}

export function useDeleteImage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteImage(id),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.items.all });
      qc.invalidateQueries({ queryKey: queryKeys.containers.all });
    },
  });
}

// ── Offline / Sync hooks ─────────────────────────────────────────────────────

/**
 * Returns the current online/offline state, reacting to browser network events.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  return online;
}

/**
 * Returns { pending, isReady } for the offline sync queue.
 * `pending` is the number of mutations waiting to be pushed to the server.
 * `isReady` is true once the local SQLite DB has been initialised.
 */
export function useSyncStatus(): { pending: number; isReady: boolean } {
  const [pending, setPending] = useState(0);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const refresh = () => {
      import("@/lib/db-wasm")
        .then(({ countPendingSyncOps }) => countPendingSyncOps())
        .then((n) => {
          setPending(n);
          setIsReady(true);
        })
        .catch(() => {
          // DB not yet initialised — ignore.
        });
    };
    refresh();

    // Re-check on Service Worker sync messages.
    const handler = (event: MessageEvent) => {
      if (event.data?.type === "HOMEVAULT_SYNC_REQUESTED" ||
          event.data?.type === "HOMEVAULT_SYNC_COMPLETED") {
        refresh();
      }
    };
    navigator.serviceWorker?.addEventListener("message", handler);

    // Poll every 10s as a safety net.
    const timer = setInterval(refresh, 10_000);

    return () => {
      navigator.serviceWorker?.removeEventListener("message", handler);
      clearInterval(timer);
    };
  }, []);

  return { pending, isReady };
}

/**
 * Manually trigger an immediate flush of the offline sync queue.
 */
export function useFlushSync() {
  return useCallback(async () => {
    try {
      const { getClientId } = await import("@/lib/offline-store");
      const { flushSyncQueue } = await import("@/lib/sync-queue");
      const clientId = await getClientId();
      await flushSyncQueue(clientId);
    } catch (err) {
      console.warn("[useFlushSync]", err);
    }
  }, []);
}
