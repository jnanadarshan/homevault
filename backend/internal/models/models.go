package models

import "time"

type Floor struct {
	ID              int64     `json:"id" db:"id"`
	Name            string    `json:"name" db:"name"`
	Level           int       `json:"level" db:"level"`
	MapImage        *string   `json:"map_image,omitempty" db:"map_image"`
	CreatedAt       time.Time `json:"created_at" db:"created_at"`
	ClientID        string    `json:"-" db:"client_id"`
	ClientUpdatedAt int64     `json:"-" db:"client_updated_at"`
}

type Container struct {
	ID          int64   `json:"id" db:"id"`
	Name        string  `json:"name" db:"name"`
	Type        string  `json:"type" db:"type"`
	Description *string `json:"description,omitempty" db:"description"`
	ParentID    *int64  `json:"parent_id,omitempty" db:"parent_id"`
	FloorID     *int64  `json:"floor_id,omitempty" db:"floor_id"`
	Code        *string `json:"code,omitempty" db:"code"`
	Thumbnail   *string `json:"thumbnail,omitempty" db:"thumbnail"`

	LocationPhoto *string  `json:"location_photo,omitempty" db:"location_photo"`
	MapX          *float64 `json:"map_x,omitempty" db:"map_x"`
	MapY          *float64 `json:"map_y,omitempty" db:"map_y"`
	Color         string   `json:"color" db:"color"`
	Notes         *string  `json:"notes,omitempty" db:"notes"`
	Icon          *string  `json:"icon,omitempty" db:"icon"`
	SegmentID     *int64   `json:"segment_id,omitempty" db:"segment_id"`
	Archived      bool     `json:"archived" db:"archived"`
	// MissingSince is set while an audit could not find the record.
	MissingSince *string   `json:"missing_since,omitempty" db:"missing_since"`
	CreatedAt    time.Time `json:"created_at" db:"created_at"`
	UpdatedAt    time.Time `json:"updated_at" db:"updated_at"`
	// Sync tracking columns (migration 003) — not exposed in API responses
	ClientID        string `json:"-" db:"client_id"`
	ClientUpdatedAt int64  `json:"-" db:"client_updated_at"`
	// Computed fields (not in DB directly)
	ItemCount   int              `json:"item_count,omitempty" db:"item_count"`
	SegmentName *string          `json:"segment_name,omitempty" db:"segment_name"`
	ChildCount  int              `json:"child_count,omitempty" db:"child_count"`
	Children    []Container      `json:"children,omitempty" db:"-"`
	Items       []Item           `json:"items,omitempty" db:"-"`
	FloorName   *string          `json:"floor_name,omitempty" db:"floor_name"`
	ParentName  *string          `json:"parent_name,omitempty" db:"parent_name"`
	Breadcrumb  []BreadcrumbItem `json:"breadcrumb,omitempty" db:"-"`
}

type Item struct {
	ID             int64    `json:"id" db:"id"`
	Name           string   `json:"name" db:"name"`
	Description    *string  `json:"description,omitempty" db:"description"`
	ContainerID    *int64   `json:"container_id,omitempty" db:"container_id"`
	Quantity       float64  `json:"quantity" db:"quantity"`
	QuantityUnit   string   `json:"quantity_unit" db:"quantity_unit"`
	QuantityMin    *float64 `json:"quantity_min,omitempty" db:"quantity_min"`
	Price          *float64 `json:"price,omitempty" db:"price"`
	Currency       string   `json:"currency" db:"currency"`
	PurchaseDate   *string  `json:"purchase_date,omitempty" db:"purchase_date"`
	ExpiryDate     *string  `json:"expiry_date,omitempty" db:"expiry_date"`
	WarrantyExpiry *string  `json:"warranty_expiry,omitempty" db:"warranty_expiry"`
	ProductURL     *string  `json:"product_url,omitempty" db:"product_url"`
	Barcode        *string  `json:"barcode,omitempty" db:"barcode"`
	SKU            *string  `json:"sku,omitempty" db:"sku"`
	SerialNumber   *string  `json:"serial_number,omitempty" db:"serial_number"`
	Category       *string  `json:"category,omitempty" db:"category"`
	SubCategory    *string  `json:"sub_category,omitempty" db:"sub_category"`
	Notes          *string  `json:"notes,omitempty" db:"notes"`
	Icon           *string  `json:"icon,omitempty" db:"icon"`
	Archived       bool     `json:"archived" db:"archived"`
	// MissingSince is set while an audit could not find the record.
	MissingSince *string   `json:"missing_since,omitempty" db:"missing_since"`
	CreatedAt    time.Time `json:"created_at" db:"created_at"`
	UpdatedAt    time.Time `json:"updated_at" db:"updated_at"`
	// Sync tracking columns (migration 003) — not exposed in API responses
	ClientID        string `json:"-" db:"client_id"`
	ClientUpdatedAt int64  `json:"-" db:"client_updated_at"`
	// Computed
	ContainerName       *string          `json:"container_name,omitempty" db:"container_name"`
	ContainerBreadcrumb []BreadcrumbItem `json:"container_breadcrumb,omitempty" db:"-"`
	Tags                []Tag            `json:"tags,omitempty" db:"-"`
	Images              []Image          `json:"images,omitempty" db:"-"`
}

type Tag struct {
	ID              int64  `json:"id" db:"id"`
	Name            string `json:"name" db:"name"`
	Color           string `json:"color" db:"color"`
	ClientID        string `json:"-" db:"client_id"`
	ClientUpdatedAt int64  `json:"-" db:"client_updated_at"`
}

type Image struct {
	ID           int64     `json:"id" db:"id"`
	EntityType   string    `json:"entity_type" db:"entity_type"`
	EntityID     int64     `json:"entity_id" db:"entity_id"`
	Filename     string    `json:"filename" db:"filename"`
	OriginalName *string   `json:"original_name,omitempty" db:"original_name"`
	SourceURL    *string   `json:"source_url,omitempty" db:"source_url"`
	IsPrimary    bool      `json:"is_primary" db:"is_primary"`
	CreatedAt    time.Time `json:"created_at" db:"created_at"`
}

type ItemMovement struct {
	ID              int64     `json:"id" db:"id"`
	ItemID          int64     `json:"item_id" db:"item_id"`
	FromContainerID *int64    `json:"from_container_id,omitempty" db:"from_container_id"`
	ToContainerID   *int64    `json:"to_container_id,omitempty" db:"to_container_id"`
	QuantityMoved   *float64  `json:"quantity_moved,omitempty" db:"quantity_moved"`
	MovedAt         time.Time `json:"moved_at" db:"moved_at"`
	Notes           *string   `json:"notes,omitempty" db:"notes"`
	// Computed
	FromContainerName *string `json:"from_container_name,omitempty" db:"from_container_name"`
	ToContainerName   *string `json:"to_container_name,omitempty" db:"to_container_name"`
}

type BreadcrumbItem struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
	Type string `json:"type"`
}

type Stats struct {
	TotalItems      int     `json:"total_items"`
	TotalContainers int     `json:"total_containers"`
	TotalValue      float64 `json:"total_value"`
	ExpiringSoon    int     `json:"expiring_soon"`
	LowStock        int     `json:"low_stock"`
	TotalImages     int     `json:"total_images"`
	TotalFloors     int     `json:"total_floors"`
}

type SearchResult struct {
	Items      []Item      `json:"items"`
	Containers []Container `json:"containers"`
}

// Suggestion is a lightweight typeahead result — just enough to render a
// dropdown row and navigate on click, kept separate from Item/Container so
// the autosuggest query only has to select a few columns.
type Suggestion struct {
	ID       int64   `json:"id" db:"id"`
	Name     string  `json:"name" db:"name"`
	Subtitle *string `json:"subtitle,omitempty" db:"subtitle"`
}

type SuggestResult struct {
	Items      []Suggestion `json:"items"`
	Containers []Suggestion `json:"containers"`
}

// Request/Response types
type PaginatedResponse struct {
	Data       interface{} `json:"data"`
	Total      int         `json:"total"`
	Page       int         `json:"page"`
	PerPage    int         `json:"per_page"`
	TotalPages int         `json:"total_pages"`
}

type MoveItemRequest struct {
	ToContainerID int64    `json:"to_container_id"`
	Quantity      *float64 `json:"quantity,omitempty"`
	Notes         *string  `json:"notes,omitempty"`
}

type Segment struct {
	ID              int64     `json:"id" db:"id"`
	Name            string    `json:"name" db:"name"`
	Icon            string    `json:"icon" db:"icon"`
	Color           string    `json:"color" db:"color"`
	Description     *string   `json:"description,omitempty" db:"description"`
	CreatedAt       time.Time `json:"created_at" db:"created_at"`
	ClientID        string    `json:"-" db:"client_id"`
	ClientUpdatedAt int64     `json:"-" db:"client_updated_at"`
	// Computed
	ContainerCount int `json:"container_count,omitempty" db:"container_count"`
	ItemCount      int `json:"item_count,omitempty" db:"item_count"`
}

type CategoryMeta struct {
	Name        string    `json:"name" db:"name"`
	Icon        *string   `json:"icon,omitempty" db:"icon"`
	Description *string   `json:"description,omitempty" db:"description"`
	SortOrder   int       `json:"sort_order" db:"sort_order"`
	CreatedAt   time.Time `json:"created_at" db:"created_at"`
	UpdatedAt   time.Time `json:"updated_at" db:"updated_at"`
}
