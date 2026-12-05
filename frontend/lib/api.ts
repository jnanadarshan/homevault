const API_BASE = '';

/** Fired when the server asks for a login, e.g. because the session expired. */
export const UNAUTHORIZED_EVENT = 'homevault-unauthorized';

/** fetch for API calls: reports a missing session to whoever is listening. */
async function apiRequest(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (res.status === 401 && !url.startsWith('/api/proxy/auth/')) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  return res;
}

async function fetchAPI<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const url = `/api/proxy${endpoint}`;
  const res = await apiRequest(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });

  if (!res.ok) {
    const error = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(error.message || `API error: ${res.status}`);
  }

  if (res.status === 204) return {} as T;
  return res.json();
}

// Types
export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  table: string;
  row_id: string;
  action: "insert" | "update" | "delete" | "archive" | "unarchive";
  name: string;
  changes: { field: string; from: unknown; to: unknown }[];
}

export interface TrashEntry {
  kind: string;
  id: number;
  name: string;
  deleted_at: string;
  deleted_by: string;
}

export type AttachmentKind = 'warranty' | 'receipt' | 'manual' | 'other';

export interface Attachment {
  id: number;
  item_id: number;
  kind: AttachmentKind;
  original_name: string;
  mime_type: string;
  size: number;
  created_at: string;
}

/** A warranty or expiry date that is coming up, or has just passed. */
export interface DateAlert {
  item_id: number;
  name: string;
  type: 'warranty' | 'expiry';
  date: string;
  days_left: number;
  container_name?: string;
}

/** Whether a newer release than the running one has been published. */
export interface UpdateStatus {
  enabled: boolean;
  /** Turned off with UPDATE_CHECK=false. */
  locked: boolean;
  /** False for builds without a release version. */
  supported: boolean;
  current_version: string;
  latest_version?: string;
  update_available: boolean;
  release_url?: string;
  published_at?: string;
  checked_at?: string;
  error?: string;
}

export type Role = 'admin' | 'editor' | 'viewer';

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
  user_id?: number;
  username?: string;
  role?: Role;
}

export interface User {
  id: number;
  username: string;
  role: Role;
  created_at: string;
}

export interface Floor {
  id: number;
  name: string;
  level: number;
  map_image?: string;
  created_at: string;
}

export interface Container {
  id: number;
  name: string;
  type: string;
  description?: string;
  parent_id?: number;
  floor_id?: number;
  code?: string;
  thumbnail?: string;
  map_x?: number;
  map_y?: number;
  color: string;
  notes?: string;
  icon?: string;
  segment_id?: number;
  segment_name?: string;
  archived: boolean;
  /** Set while an audit could not find it. */
  missing_since?: string;
  created_at: string;
  updated_at: string;
  item_count?: number;
  child_count?: number;
  children?: Container[];
  items?: Item[];
  floor_name?: string;
  parent_name?: string;
  breadcrumb?: BreadcrumbItem[];
}

export interface Item {
  id: number;
  name: string;
  description?: string;
  container_id?: number;
  quantity: number;
  quantity_unit: string;
  quantity_min?: number;
  price?: number;
  currency: string;
  purchase_date?: string;
  expiry_date?: string;
  warranty_expiry?: string;
  product_url?: string;
  barcode?: string;
  sku?: string;
  serial_number?: string;
  category?: string;
  sub_category?: string;
  notes?: string;
  icon?: string;
  archived: boolean;
  /** Set while an audit could not find it. */
  missing_since?: string;
  created_at: string;
  updated_at: string;
  container_name?: string;
  container_breadcrumb?: BreadcrumbItem[];
  tags?: Tag[];
  images?: ItemImage[];
}

/** Item fields accepted on create; tags are matched by name. */
export type ItemInput = Omit<Partial<Item>, 'tags'> & { tags?: Array<{ name: string; color?: string }> };

/** Partial container update: null clears a field, omission keeps it. */
export type ContainerPatch = { [K in keyof Container]?: Container[K] | null };

export interface ApiKey {
  id: number;
  name: string;
  prefix: string;
  scope: "read" | "write";
  created_at: string;
  expires_at?: string;
  last_used_at?: string;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
}

export interface ItemImage {
  id: number;
  entity_type: string;
  entity_id: number;
  filename: string;
  original_name?: string;
  source_url?: string;
  is_primary: boolean;
  created_at: string;
}

export interface BreadcrumbItem {
  id: number;
  name: string;
  type: string;
}

export interface Stats {
  total_items: number;
  total_containers: number;
  total_value: number;
  expiring_soon: number;
  low_stock: number;
  total_images: number;
  total_floors: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  per_page: number;
  total_pages: number;
}

export interface SearchResult {
  items: Item[];
  containers: Container[];
}

export interface Suggestion {
  id: number;
  name: string;
  subtitle?: string;
}

export interface SuggestResult {
  items: Suggestion[];
  containers: Suggestion[];
}

export interface ItemMovement {
  id: number;
  item_id: number;
  from_container_id?: number;
  to_container_id?: number;
  quantity_moved?: number;
  moved_at: string;
  notes?: string;
  from_container_name?: string;
  to_container_name?: string;
}

export interface BackupInfo {
  filename: string;
  size: number;
  created_at: string;
  /** "data" = database + JSON export, "images" = image tree, "full" = legacy single-file backup. */
  kind: "data" | "images" | "full";
}

/** Which artifacts a backup run wrote. An empty field means that artifact was unchanged and skipped. */
export interface BackupRunResult {
  data_file?: string;
  images_file?: string;
  /** Artifact kinds that were skipped because nothing changed. */
  skipped?: string[];
}

export interface BackupSettings {
  schedule_enabled: boolean;
  /** "onchange" skips a due run unless the data or images actually changed; "scheduled" always backs up. */
  backup_mode: "scheduled" | "onchange";
  schedule_interval: "hourly" | "daily" | "weekly" | "monthly";
  schedule_time: string;
  network_path: string;
  mount_type: "local" | "nfs" | "smb";
  nfs_username?: string;
  /** Write-only: the server never returns it. Empty keeps the saved password. */
  nfs_password?: string;
  nfs_password_set?: boolean;
  /** Set on update to erase the saved password. */
  clear_nfs_password?: boolean;
  external_ip?: string;
  max_backups: number;
  copy_to_nas_on_schedule: boolean;
  last_backup_at: string | null;
  last_images_backup_at?: string | null;
  last_data_hash?: string;
  last_images_hash?: string;
}

export interface S3Settings {
  enabled: boolean;
  /** Empty means AWS S3. */
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  access_key: string;
  /** Write-only: the server never returns it. Empty keeps the saved key. */
  secret_key?: string;
  secret_key_set?: boolean;
  last_attempt_at?: string | null;
  last_success_at?: string | null;
  last_error?: string;
  syncing?: boolean;
}

export interface Segment {
  id: number;
  name: string;
  icon: string;
  color: string;
  description?: string;
  created_at: string;
  container_count?: number;
  item_count?: number;
}

export interface CategoryMeta {
  name: string;
  icon?: string;
  description?: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** One change applied to many items at once. */
export type BulkAction =
  | { action: 'move'; container_id: number | null }
  | { action: 'delete' | 'restore' }
  | { action: 'add_tags' | 'remove_tags'; tags: string[] }
  | { action: 'set_category'; category: string; sub_category: string };

/** Marks records missing or found; move_to says where they were found. */
export interface StocktakeMark {
  status: 'missing' | 'found';
  item_ids?: number[];
  container_ids?: number[];
  move_to?: number;
}

// API functions
// Master Data API Types
export interface ColumnInfo {
  name: string;
  type: string;
  notnull: boolean;
  dflt_value: string | null;
  pk: boolean;
}

/** One database row as the admin table viewer sends and receives it. */
export type TableRow = Record<string, string | number | boolean | null>;

export interface TableDataResponse {
  columns: ColumnInfo[];
  rows: TableRow[];
}

export const api = {
  // Stats
  getStats: () => fetchAPI<Stats>('/stats'),
  getRecentItems: () => fetchAPI<Item[]>('/recent'),
  getExpiringItems: () => fetchAPI<Item[]>('/expiring'),
  getLowStockItems: () => fetchAPI<Item[]>('/low-stock'),
  health: () => fetchAPI<{ status: string }>('/health'),

  // Items
  listItems: (params?: { page?: number; per_page?: number; container_id?: number; q?: string; sort?: string; order?: string; category?: string; sub_category?: string; segment_id?: number; include_all?: boolean }) => {
    const searchParams = new URLSearchParams();
    if (params?.page) searchParams.set('page', String(params.page));
    if (params?.per_page) searchParams.set('per_page', String(params.per_page));
    if (params?.container_id) searchParams.set('container_id', String(params.container_id));
    if (params?.q) searchParams.set('q', params.q);
    if (params?.sort) searchParams.set('sort', params.sort);
    if (params?.order) searchParams.set('order', params.order);
    if (params?.category) searchParams.set('category', params.category);
    if (params?.sub_category) searchParams.set('sub_category', params.sub_category);
    if (params?.segment_id) searchParams.set('segment_id', String(params.segment_id));
    if (params?.include_all) searchParams.set('include_all', 'true');
    return fetchAPI<PaginatedResponse<Item>>(`/items?${searchParams}`);
  },
  getItem: (id: number) => fetchAPI<Item>(`/items/${id}`),
  createItem: (data: ItemInput) => fetchAPI<Item>('/items', { method: 'POST', body: JSON.stringify(data) }),
  updateItem: (id: number, data: Partial<Item>) => fetchAPI<Item>(`/items/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteItem: (id: number) => fetchAPI<void>(`/items/${id}`, { method: 'DELETE' }),
  moveItem: (id: number, data: { to_container_id: number; quantity?: number; notes?: string }) =>
    fetchAPI<void>(`/items/${id}/move`, { method: 'POST', body: JSON.stringify(data) }),
  bulkItems: (ids: number[], action: BulkAction) =>
    fetchAPI<{ updated: number }>('/items/bulk', { method: 'POST', body: JSON.stringify({ ids, ...action }) }),
  listArchivedItems: () => fetchAPI<Item[]>('/items/trash'),
  getItemHistory: (id: number) => fetchAPI<ItemMovement[]>(`/items/${id}/history`),

  // Room and shelf audits
  lookupCode: (code: string) => fetchAPI<Item[]>(`/stocktake/lookup?code=${encodeURIComponent(code)}`),
  listMissing: () => fetchAPI<{ items: Item[]; containers: Container[] }>('/stocktake/missing'),
  markStocktake: (data: StocktakeMark) =>
    fetchAPI<{ updated: number }>('/stocktake/mark', { method: 'POST', body: JSON.stringify(data) }),

  // Containers
  listContainers: (flat?: boolean, parentId?: number, segmentId?: number, includeAll?: boolean) => {
    const params = new URLSearchParams();
    if (flat) params.set('flat', 'true');
    if (parentId) params.set('parent_id', String(parentId));
    if (segmentId) params.set('segment_id', String(segmentId));
    if (includeAll) params.set('include_all', 'true');
    return fetchAPI<Container[]>(`/containers?${params}`);
  },
  getContainer: (id: number) => fetchAPI<Container>(`/containers/${id}`),
  getContainerItems: (id: number, recursive?: boolean) => {
    const params = new URLSearchParams();
    if (recursive) params.set('recursive', 'true');
    return fetchAPI<Item[]>(`/containers/${id}/items?${params}`);
  },
  createContainer: (data: Partial<Container>) =>
    fetchAPI<Container>('/containers', { method: 'POST', body: JSON.stringify(data) }),
  updateContainer: (id: number, data: ContainerPatch) =>
    fetchAPI<Container>(`/containers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  updateContainerPosition: (id: number, map_x: number | null, map_y: number | null) =>
    fetchAPI<Container>(`/containers/${id}`, { method: 'PUT', body: JSON.stringify({ map_x, map_y }) }),
  deleteContainer: (id: number) => fetchAPI<void>(`/containers/${id}`, { method: 'DELETE' }),

  // Change history and deleted records
  listHistory: (opts: { table?: string; row_id?: string; page?: number } = {}) => {
    const params = new URLSearchParams();
    if (opts.table) params.set('table', opts.table);
    if (opts.row_id) params.set('row_id', opts.row_id);
    if (opts.page) params.set('page', String(opts.page));
    return fetchAPI<PaginatedResponse<AuditEntry>>(`/audit?${params}`);
  },
  listDeleted: () => fetchAPI<TrashEntry[]>('/trash'),
  restoreDeleted: (kind: string, id: number) =>
    fetchAPI<{ status: string }>('/trash/restore', { method: 'POST', body: JSON.stringify({ kind, id }) }),

  // Login
  authStatus: () => fetchAPI<AuthStatus>('/auth/status'),
  authSetup: (data: { username: string; password: string }) =>
    fetchAPI<AuthStatus>('/auth/setup', { method: 'POST', body: JSON.stringify(data) }),
  login: (data: { username: string; password: string }) =>
    fetchAPI<AuthStatus>('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  logout: () => fetchAPI<void>('/auth/logout', { method: 'POST' }),
  changeCredentials: (data: { username: string; password: string; current_password: string }) =>
    fetchAPI<AuthStatus>('/auth/credentials', { method: 'PUT', body: JSON.stringify(data) }),
  disableLogin: (password: string) =>
    fetchAPI<AuthStatus>('/auth/disable', { method: 'POST', body: JSON.stringify({ password }) }),
  listAlerts: (days = 30) => fetchAPI<DateAlert[]>(`/alerts?days=${days}`),
  listAttachments: (itemId: number) => fetchAPI<Attachment[]>(`/items/${itemId}/attachments`),
  deleteAttachment: (id: number) => fetchAPI<void>(`/attachments/${id}`, { method: 'DELETE' }),
  attachmentUrl: (id: number) => `/api/proxy/attachments/${id}/file`,
  uploadAttachment: async (itemId: number, kind: AttachmentKind, file: File): Promise<Attachment> => {
    const formData = new FormData();
    formData.append('kind', kind);
    formData.append('file', file);
    const res = await apiRequest(`/api/proxy/items/${itemId}/attachments`, { method: 'POST', body: formData });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(error.message || `Upload failed: ${res.status}`);
    }
    return res.json();
  },
  listUsers: () => fetchAPI<User[]>('/users'),
  createUser: (data: { username: string; password: string; role: Role }) =>
    fetchAPI<User>('/users', { method: 'POST', body: JSON.stringify(data) }),
  updateUser: (id: number, data: { username?: string; role?: Role; password?: string }) =>
    fetchAPI<User>(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteUser: (id: number) => fetchAPI<unknown>(`/users/${id}`, { method: 'DELETE' }),

  // Floors
  listFloors: () => fetchAPI<Floor[]>('/floors'),
  getFloorContainers: (id: number) => fetchAPI<Container[]>(`/floors/${id}/containers`),
  createFloor: (data: Partial<Floor>) =>
    fetchAPI<Floor>('/floors', { method: 'POST', body: JSON.stringify(data) }),
  updateFloor: (id: number, data: Partial<Floor>) =>
    fetchAPI<Floor>(`/floors/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteFloor: (id: number) => fetchAPI<void>(`/floors/${id}`, { method: 'DELETE' }),
  removeFloorMap: (id: number) => fetchAPI<void>(`/floors/${id}/map`, { method: 'DELETE' }),
  uploadFloorMap: async (floorId: number, file: File): Promise<{ map_image: string }> => {
    const formData = new FormData();
    formData.append('image', file);
    const res = await apiRequest(`/api/proxy/floors/${floorId}/map`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(error.message || `Upload failed: ${res.status}`);
    }
    return res.json();
  },

  // Tags
  listTags: () => fetchAPI<Tag[]>('/tags'),
  createTag: (data: Partial<Tag>) =>
    fetchAPI<Tag>('/tags', { method: 'POST', body: JSON.stringify(data) }),
  deleteTag: (id: number) => fetchAPI<void>(`/tags/${id}`, { method: 'DELETE' }),

  // Categories
  listCategories: () => fetchAPI<string[]>('/categories'),
  listSubCategories: (category?: string) => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    return fetchAPI<string[]>(`/sub-categories?${params}`);
  },

  // Search
  search: (q: string, opts?: { segment_id?: number; include_all?: boolean }) => {
    const params = new URLSearchParams();
    params.set('q', q);
    if (opts?.segment_id) params.set('segment_id', String(opts.segment_id));
    if (opts?.include_all) params.set('include_all', 'true');
    return fetchAPI<SearchResult>(`/search?${params}`);
  },
  suggest: (q: string, opts?: { segment_id?: number; include_all?: boolean }, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    params.set('q', q);
    if (opts?.segment_id) params.set('segment_id', String(opts.segment_id));
    if (opts?.include_all) params.set('include_all', 'true');
    return fetchAPI<SuggestResult>(`/search/suggest?${params}`, { signal });
  },

  // Segments
  listSegments: () => fetchAPI<Segment[]>('/segments'),
  getSegment: (id: number) => fetchAPI<Segment>(`/segments/${id}`),
  createSegment: (data: Partial<Segment>) =>
    fetchAPI<Segment>('/segments', { method: 'POST', body: JSON.stringify(data) }),
  updateSegment: (id: number, data: Partial<Segment>) =>
    fetchAPI<Segment>(`/segments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteSegment: (id: number) => fetchAPI<void>(`/segments/${id}`, { method: 'DELETE' }),

  // Images
  getImageUrl: (filename: string) => `/api/proxy/images/${filename}`,
  getMapImageUrl: (filename: string) => `/api/proxy/${filename}`,
  uploadImage: async (entityType: string, entityId: number, file: File): Promise<ItemImage> => {
    const formData = new FormData();
    formData.append('image', file);
    const res = await apiRequest(`/api/proxy/images/${entityType}/${entityId}`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(error.message || `Upload failed: ${res.status}`);
    }
    return res.json();
  },
  listImages: (entityType: string, entityId: number) =>
    fetchAPI<ItemImage[]>(`/images/${entityType}/${entityId}`),
  deleteImage: (id: number) => fetchAPI<void>(`/images/${id}`, { method: 'DELETE' }),
  downloadImageFromUrl: (entityType: string, entityId: number, url: string): Promise<ItemImage> =>
    fetchAPI<ItemImage>(`/images/${entityType}/${entityId}/from-url`, { method: 'POST', body: JSON.stringify({ url }) }),

  // Backups
  createBackup: (force = false) =>
    fetchAPI<BackupRunResult>(`/backups/run${force ? '?force=true' : ''}`, { method: 'POST' }),
  listBackups: () => fetchAPI<BackupInfo[]>('/backups'),
  deleteBackup: (filename: string) => fetchAPI<{ status: string }>(`/backups/${filename}`, { method: 'DELETE' }),
  getBackupSettings: () => fetchAPI<BackupSettings>('/backups/settings'),
  getS3Settings: () => fetchAPI<S3Settings>('/backups/s3'),
  updateS3Settings: (data: S3Settings) => fetchAPI<S3Settings>('/backups/s3', { method: 'PUT', body: JSON.stringify(data) }),
  testS3Settings: (data: S3Settings) => fetchAPI<{ status: string }>('/backups/s3/test', { method: 'POST', body: JSON.stringify(data) }),
  syncS3: () => fetchAPI<{ status: string }>('/backups/s3/sync', { method: 'POST' }),
  listApiKeys: () => fetchAPI<ApiKey[]>('/api-keys'),
  createApiKey: (data: { name: string; scope: ApiKey["scope"]; expires_in_days: number }) =>
    fetchAPI<ApiKey & { key: string }>('/api-keys', { method: 'POST', body: JSON.stringify(data) }),
  revokeApiKey: (id: number) => fetchAPI<void>(`/api-keys/${id}`, { method: 'DELETE' }),

  updateBackupSettings: (data: Partial<BackupSettings>) =>
    fetchAPI<BackupSettings>('/backups/settings', { method: 'PUT', body: JSON.stringify(data) }),
  testBackupConnection: (data: { network_path: string; external_ip: string; mount_type: "local" | "nfs" | "smb"; nfs_username?: string; nfs_password?: string }) =>
    fetchAPI<{ ip_status: string; ip_message: string; path_status: string; path_message: string }>('/backups/test-connection', { method: 'POST', body: JSON.stringify(data) }),
  copyBackupToNAS: (filename: string) => fetchAPI<{ status: string }>(`/backups/${filename}/copy-to-nas`, { method: 'POST' }),
  getBackupDownloadUrl: (filename: string) => `/api/proxy/backups/download/${filename}`,
  /**
   * Restores from one or more backup archives. Backups are split into a data
   * archive and an images archive, so a full restore takes both — but either
   * can be restored alone, and legacy single-file backups still work.
   */
  restoreBackup: async (files: File | File[]): Promise<{ database_restored: boolean; images_restored: number }> => {
    const formData = new FormData();
    for (const file of Array.isArray(files) ? files : [files]) {
      formData.append('backup', file);
    }
    const res = await apiRequest('/api/proxy/backups/restore', {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(error.message || `Restore failed: ${res.status}`);
    }
    return res.json();
  },

  // Master Data (DB Admin)
  listTables: () => fetchAPI<string[]>('/db/tables'),
  getTableData: (tableName: string) => fetchAPI<TableDataResponse>(`/db/tables/${tableName}`),
  updateTableRow: (tableName: string, id: string | number, data: TableRow) =>
    fetchAPI<{ status: string }>(`/db/tables/${tableName}/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  // Category management
  renameCategory: (data: { old_name: string; new_name: string; is_sub: boolean; category?: string }) =>
    fetchAPI<{ status: string; updated: number }>('/categories/rename', { method: 'PUT', body: JSON.stringify(data) }),
  mergeCategory: (data: { from: string; to: string; is_sub: boolean; category?: string }) =>
    fetchAPI<{ status: string; updated: number }>('/categories/merge', { method: 'POST', body: JSON.stringify(data) }),

  // Category meta (icons + description)
  listCategoryMeta: () => fetchAPI<CategoryMeta[]>('/categories/meta'),
  upsertCategoryMeta: (data: { name: string; icon?: string | null; description?: string | null; sort_order?: number }) =>
    fetchAPI<{ status: string }>('/categories/meta', { method: 'PUT', body: JSON.stringify(data) }),
  deleteCategoryMeta: (name: string) =>
    fetchAPI<void>(`/categories/meta/${encodeURIComponent(name)}`, { method: 'DELETE' }),

  // Seed / test data
  seedData: () => fetchAPI<{ status: string; floors: number; segments: number; rooms: number; shelves: number; boxes: number; items: number }>('/seed-data', { method: 'POST' }),
  removeSeedData: () => fetchAPI<{ status: string }>('/seed-data', { method: 'DELETE' }),
  updateStatus: () => fetchAPI<UpdateStatus>('/updates'),
  checkForUpdates: () => fetchAPI<UpdateStatus>('/updates/check', { method: 'POST' }),
  setUpdateCheck: (enabled: boolean) =>
    fetchAPI<UpdateStatus>('/updates', { method: 'PUT', body: JSON.stringify({ enabled }) }),

  seedDataStatus: () => fetchAPI<{ seeded: boolean; items: number; containers: number }>('/seed-data/status'),
};
