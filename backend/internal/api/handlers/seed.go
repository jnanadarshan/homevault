package handlers

import (
	"fmt"
	"math/rand"
	"net/http"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
)

type SeedHandler struct {
	db *sqlx.DB
}

func NewSeedHandler(db *sqlx.DB) *SeedHandler {
	return &SeedHandler{db: db}
}

// seedMarker is embedded in notes/names to identify seeded records.
const seedMarker = "__SEED__"

// Seed populates the DB with sample floors, segments, containers and 100 items.
// POST /api/v1/seed-data
func (h *SeedHandler) Seed(c echo.Context) error {
	// Idempotency guard
	var existing int
	if err := h.db.Get(&existing, `SELECT COUNT(*) FROM items WHERE notes LIKE ?`, "%"+seedMarker+"%"); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, err.Error())
	}
	if existing > 0 {
		return echo.NewHTTPError(http.StatusConflict, "Test data already exists. Remove it first.")
	}

	now := time.Now()
	rng := rand.New(rand.NewSource(now.UnixNano()))

	// ── Floors ─────────────────────────────────────────────────────────
	floorSpecs := []struct {
		name  string
		level int
	}{
		{seedMarker + " Ground Floor", 0},
		{seedMarker + " First Floor", 1},
	}
	floorIDs := make([]int64, 0, len(floorSpecs))
	for _, f := range floorSpecs {
		res, err := h.db.Exec(
			`INSERT INTO floors (name, level, created_at) VALUES (?, ?, ?)`,
			f.name, f.level, now)
		if err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, "floor: "+err.Error())
		}
		id, _ := res.LastInsertId()
		floorIDs = append(floorIDs, id)
	}
	ground, first := floorIDs[0], floorIDs[1]

	// ── Rooms ──────────────────────────────────────────────────────────
	roomSpecs := []struct {
		name    string
		floorID int64
	}{
		{"Living Room", ground},
		{"Kitchen", ground},
		{"Garage", ground},
		{"Master Bedroom", first},
		{"Home Office", first},
	}
	roomIDs := make([]int64, 0, len(roomSpecs))
	for _, r := range roomSpecs {
		fid := r.floorID
		res, err := h.db.Exec(
			`INSERT INTO containers (name, type, floor_id, notes, color, archived, created_at, updated_at)
			 VALUES (?, 'room', ?, ?, '#6366f1', 0, ?, ?)`,
			r.name, fid, seedMarker, now, now)
		if err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, "room: "+err.Error())
		}
		id, _ := res.LastInsertId()
		roomIDs = append(roomIDs, id)
	}

	// ── Segments ───────────────────────────────────────────────────────
	// Segments have no notes column, so seeded ones are marked via client_id.
	// Rooms not listed here stay in General.
	segmentSpecs := []struct {
		name, icon, color, description string
		room                           int // index into roomSpecs
	}{
		{"Kitchen & Pantry", "Archive", "#14b8a6", "Food, spices and kitchen supplies", 1},
		{"Workshop", "Wrench", "#f97316", "Tools and garage storage", 2},
		{"Office & Tech", "Cpu", "#06b6d4", "Desk, paperwork and electronics", 4},
	}
	segmentsCreated := 0
	for _, s := range segmentSpecs {
		// Names are unique: reuse a segment the user already has.
		res, err := h.db.Exec(
			`INSERT OR IGNORE INTO segments (name, icon, color, description, created_at, client_id)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			s.name, s.icon, s.color, s.description, now, seedMarker)
		if err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, "segment: "+err.Error())
		}
		if n, _ := res.RowsAffected(); n > 0 {
			segmentsCreated++
		}
		if _, err := h.db.Exec(
			`UPDATE containers SET segment_id = (SELECT id FROM segments WHERE name = ?) WHERE id = ?`,
			s.name, roomIDs[s.room]); err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, "segment assign: "+err.Error())
		}
	}

	// ── Shelves (2 per room) ────────────────────────────────────────────
	shelfNames := [][]string{
		{"Media Shelf", "Book Shelf"},
		{"Pantry Shelf", "Spice Rack"},
		{"Tool Shelf", "Storage Shelf"},
		{"Wardrobe", "Bedside Shelf"},
		{"Desk Shelf", "Filing Shelf"},
	}
	shelfIDs := make([]int64, 0)
	for i, roomID := range roomIDs {
		rid := roomID
		for _, sname := range shelfNames[i] {
			res, err := h.db.Exec(
				`INSERT INTO containers (name, type, parent_id, notes, color, archived, created_at, updated_at)
				 VALUES (?, 'shelf', ?, ?, '#8b5cf6', 0, ?, ?)`,
				sname, rid, seedMarker, now, now)
			if err != nil {
				return echo.NewHTTPError(http.StatusInternalServerError, "shelf: "+err.Error())
			}
			id, _ := res.LastInsertId()
			shelfIDs = append(shelfIDs, id)
		}
	}

	// ── Boxes (2 per shelf) ─────────────────────────────────────────────
	boxPrefixes := []string{"Box", "Bin", "Tray", "Drawer", "Crate"}
	boxIDs := make([]int64, 0)
	for _, sid := range shelfIDs {
		shelfID := sid
		for j := 1; j <= 2; j++ {
			bname := fmt.Sprintf("%s %d", boxPrefixes[rng.Intn(len(boxPrefixes))], j)
			res, err := h.db.Exec(
				`INSERT INTO containers (name, type, parent_id, notes, color, archived, created_at, updated_at)
				 VALUES (?, 'box', ?, ?, '#f59e0b', 0, ?, ?)`,
				bname, shelfID, seedMarker, now, now)
			if err != nil {
				return echo.NewHTTPError(http.StatusInternalServerError, "box: "+err.Error())
			}
			id, _ := res.LastInsertId()
			boxIDs = append(boxIDs, id)
		}
	}

	// All container IDs available for item placement
	allCIDs := append(append([]int64{}, shelfIDs...), boxIDs...)

	// ── Item templates ──────────────────────────────────────────────────
	type tpl struct {
		name  string
		cat   string
		sub   string
		unit  string
		qty   float64
		price float64
	}
	templates := []tpl{
		// Electronics
		{"HDMI Cable 2m", "Electronics", "Cables", "pcs", 3, 499},
		{"USB-C Hub", "Electronics", "Accessories", "pcs", 1, 2499},
		{"Wireless Mouse", "Electronics", "Peripherals", "pcs", 2, 899},
		{"Mechanical Keyboard", "Electronics", "Peripherals", "pcs", 1, 3499},
		{"Power Strip", "Electronics", "Power", "pcs", 2, 749},
		{"AAA Batteries", "Electronics", "Power", "packs", 4, 199},
		{"AA Batteries", "Electronics", "Power", "packs", 3, 249},
		{"Fast Charger", "Electronics", "Cables", "pcs", 2, 899},
		{"Wired Earphones", "Electronics", "Audio", "pcs", 2, 599},
		{"Bluetooth Speaker", "Electronics", "Audio", "pcs", 1, 2999},
		{"External SSD 1TB", "Electronics", "Storage", "pcs", 1, 6499},
		{"USB Flash Drive 64GB", "Electronics", "Storage", "pcs", 3, 699},
		{"Laptop Stand", "Electronics", "Accessories", "pcs", 1, 1299},
		{"Smart Plug", "Electronics", "Smart Home", "pcs", 4, 999},
		{"Cable Organiser", "Electronics", "Accessories", "pcs", 3, 299},
		// Kitchen
		{"Rice 5kg", "Kitchen", "Grains", "kg", 5, 350},
		{"Red Lentils 1kg", "Kitchen", "Pulses", "kg", 3, 180},
		{"Cooking Oil 1L", "Kitchen", "Oils", "bottles", 2, 250},
		{"Sugar 1kg", "Kitchen", "Baking", "kg", 2, 55},
		{"Salt 500g", "Kitchen", "Spices", "packs", 3, 25},
		{"Cumin Seeds", "Kitchen", "Spices", "packs", 2, 60},
		{"Turmeric Powder", "Kitchen", "Spices", "packs", 2, 45},
		{"Chili Powder", "Kitchen", "Spices", "packs", 2, 55},
		{"Olive Oil 500ml", "Kitchen", "Oils", "bottles", 1, 650},
		{"Pasta 500g", "Kitchen", "Grains", "packs", 4, 120},
		// Tools
		{"Hammer", "Tools", "Hand Tools", "pcs", 1, 350},
		{"Screwdriver Set", "Tools", "Hand Tools", "sets", 1, 599},
		{"Measuring Tape 5m", "Tools", "Measuring", "pcs", 2, 199},
		{"Electric Drill", "Tools", "Power Tools", "pcs", 1, 3500},
		{"Pliers Set", "Tools", "Hand Tools", "sets", 1, 450},
		{"Adjustable Wrench", "Tools", "Hand Tools", "pcs", 1, 295},
		{"Level Gauge", "Tools", "Measuring", "pcs", 1, 350},
		{"Sandpaper Pack", "Tools", "Consumables", "packs", 3, 120},
		{"Nails Assorted", "Tools", "Fasteners", "boxes", 2, 99},
		{"Drill Bits Set", "Tools", "Power Tools", "sets", 1, 599},
		// Books
		{"The Pragmatic Programmer", "Books", "Technology", "pcs", 1, 699},
		{"Clean Code", "Books", "Technology", "pcs", 1, 649},
		{"Atomic Habits", "Books", "Self Help", "pcs", 1, 399},
		{"Sapiens", "Books", "History", "pcs", 1, 499},
		{"Harry Potter Box Set", "Books", "Fiction", "sets", 1, 1999},
		// Clothing
		{"Winter Jacket", "Clothing", "Outerwear", "pcs", 2, 2999},
		{"Cotton T-Shirts 3pk", "Clothing", "Casual", "packs", 3, 799},
		{"Denim Jeans", "Clothing", "Casual", "pcs", 4, 1499},
		{"Sports Shoes", "Clothing", "Footwear", "pcs", 2, 3499},
		{"Umbrella", "Clothing", "Accessories", "pcs", 2, 499},
		// Medicines
		{"Paracetamol Strips", "Medicines", "Pain Relief", "strips", 5, 35},
		{"Bandage Roll", "Medicines", "First Aid", "rolls", 4, 65},
		{"Antiseptic Cream", "Medicines", "First Aid", "pcs", 2, 120},
		{"Digital Thermometer", "Medicines", "Devices", "pcs", 1, 299},
		{"Vitamin C Tablets", "Medicines", "Vitamins", "packs", 3, 199},
		{"Antacid Tablets", "Medicines", "Digestive", "strips", 4, 45},
		// Sports
		{"Yoga Mat", "Sports", "Fitness", "pcs", 1, 899},
		{"Resistance Bands Set", "Sports", "Fitness", "sets", 1, 499},
		{"Dumbbells 5kg Pair", "Sports", "Weights", "pcs", 1, 1499},
		{"Badminton Racket", "Sports", "Racquet Sports", "pcs", 2, 899},
		{"Shuttlecock Pack", "Sports", "Racquet Sports", "packs", 3, 199},
		{"Football", "Sports", "Ball Sports", "pcs", 1, 699},
		// Office Supplies
		{"A4 Paper Ream", "Office Supplies", "Paper", "reams", 3, 350},
		{"Stapler", "Office Supplies", "Stationery", "pcs", 1, 199},
		{"Ball Point Pens 10pk", "Office Supplies", "Stationery", "packs", 5, 99},
		{"Sticky Notes 400sh", "Office Supplies", "Paper", "packs", 4, 149},
		{"Whiteboard Markers", "Office Supplies", "Markers", "sets", 2, 299},
		{"Scotch Tape 6 rolls", "Office Supplies", "Adhesives", "packs", 2, 149},
		{"Scissors", "Office Supplies", "Stationery", "pcs", 2, 99},
		{"File Folders 10pk", "Office Supplies", "Filing", "packs", 3, 199},
		{"Highlighters Set", "Office Supplies", "Markers", "sets", 2, 149},
		// Cleaning
		{"Floor Mop", "Cleaning", "Mopping", "pcs", 1, 599},
		{"Vacuum Cleaner Bags", "Cleaning", "Vacuum", "packs", 3, 299},
		{"Dish Soap 500ml", "Cleaning", "Dishwashing", "bottles", 4, 89},
		{"All-Purpose Cleaner 1L", "Cleaning", "Surface", "bottles", 3, 199},
		{"Sponge Scrubbers 5pk", "Cleaning", "Dishwashing", "packs", 5, 99},
		{"Microfibre Cloths 6pk", "Cleaning", "Surface", "packs", 3, 299},
		{"Toilet Cleaner 500ml", "Cleaning", "Toilet", "bottles", 3, 149},
		{"Air Freshener", "Cleaning", "Fragrance", "pcs", 4, 249},
		// Personal Care
		{"Shampoo 400ml", "Personal Care", "Hair", "bottles", 3, 299},
		{"Conditioner 400ml", "Personal Care", "Hair", "bottles", 2, 349},
		{"Toothbrush 4pk", "Personal Care", "Dental", "packs", 2, 199},
		{"Toothpaste 2pk", "Personal Care", "Dental", "packs", 3, 149},
		{"Sunscreen SPF50", "Personal Care", "Skin", "pcs", 2, 499},
		// Baby
		{"Diapers 40pk", "Baby Items", "Hygiene", "packs", 5, 799},
		{"Baby Shampoo", "Baby Items", "Hygiene", "bottles", 2, 299},
		{"Baby Wipes 80pk", "Baby Items", "Hygiene", "packs", 6, 249},
		{"Infant Formula 400g", "Baby Items", "Nutrition", "tins", 2, 1299},
		// Gardening
		{"Garden Trowel", "Gardening", "Hand Tools", "pcs", 1, 249},
		{"Potting Mix 5L", "Gardening", "Soil", "bags", 3, 299},
		{"Plant Fertilizer", "Gardening", "Nutrients", "kg", 2, 350},
		{"Watering Can 5L", "Gardening", "Watering", "pcs", 1, 499},
		{"Garden Gloves", "Gardening", "Safety", "pairs", 2, 199},
		// Decoration
		{"Photo Frames 5x7 set", "Decoration", "Wall Decor", "sets", 2, 599},
		{"Scented Candles 3pk", "Decoration", "Candles", "sets", 3, 449},
		{"Decorative Cushion Cover", "Decoration", "Soft Furnishing", "pcs", 4, 399},
		{"LED Fairy Lights 5m", "Decoration", "Lighting", "pcs", 2, 599},
		{"Table Runner", "Decoration", "Soft Furnishing", "pcs", 2, 349},
	}

	totalItems := 100
	for i := 0; i < totalItems; i++ {
		t := templates[i%len(templates)]
		cid := allCIDs[rng.Intn(len(allCIDs))]
		notes := seedMarker
		desc := fmt.Sprintf("Sample %s for testing", t.cat)
		_, err := h.db.Exec(
			`INSERT INTO items
			 (name, description, container_id, quantity, quantity_unit, price, currency,
			  category, sub_category, notes, archived, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, 0, ?, ?)`,
			t.name, desc, cid, t.qty, t.unit, t.price,
			t.cat, t.sub, notes, now, now)
		if err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, "item: "+err.Error())
		}
	}

	return c.JSON(http.StatusOK, map[string]interface{}{
		"status":   "seeded",
		"floors":   len(floorSpecs),
		"segments": segmentsCreated,
		"rooms":    len(roomIDs),
		"shelves":  len(shelfIDs),
		"boxes":    len(boxIDs),
		"items":    totalItems,
	})
}

// Wipe removes all seeded test data from the DB.
// DELETE /api/v1/seed-data
func (h *SeedHandler) Wipe(c echo.Context) error {
	// 1. Remove seeded items
	_, err := h.db.Exec(`DELETE FROM items WHERE notes LIKE ?`, "%"+seedMarker+"%")
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "items: "+err.Error())
	}

	// 2. Remove seeded containers deepest-first to avoid FK violations
	for _, typ := range []string{"box", "shelf", "room"} {
		_, err = h.db.Exec(
			`DELETE FROM containers WHERE notes LIKE ? AND type = ?`,
			"%"+seedMarker+"%", typ)
		if err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, typ+": "+err.Error())
		}
	}

	// 3. Remove seeded segments; any other containers in them move back to General
	if _, err = h.db.Exec(
		`UPDATE containers SET segment_id = NULL, updated_at = ?
		 WHERE segment_id IN (SELECT id FROM segments WHERE client_id = ?)`,
		time.Now(), seedMarker); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "segments: "+err.Error())
	}
	if _, err = h.db.Exec(`DELETE FROM segments WHERE client_id = ?`, seedMarker); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "segments: "+err.Error())
	}

	// 4. Remove seeded floors (identified by name prefix)
	_, err = h.db.Exec(`DELETE FROM floors WHERE name LIKE ?`, seedMarker+"%")
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "floors: "+err.Error())
	}

	return c.JSON(http.StatusOK, map[string]string{"status": "wiped"})
}

// SeedStatus returns whether seed data currently exists.
// GET /api/v1/seed-data/status
func (h *SeedHandler) Status(c echo.Context) error {
	var itemCount, containerCount int
	logQueryError(h.db.Get(&itemCount, `SELECT COUNT(*) FROM items WHERE notes LIKE ?`, "%"+seedMarker+"%"))
	logQueryError(h.db.Get(&containerCount, `SELECT COUNT(*) FROM containers WHERE notes LIKE ?`, "%"+seedMarker+"%"))
	return c.JSON(http.StatusOK, map[string]interface{}{
		"seeded":     itemCount > 0 || containerCount > 0,
		"items":      itemCount,
		"containers": containerCount,
	})
}
