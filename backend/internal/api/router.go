package api

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/jmoiron/sqlx"
	"github.com/labstack/echo/v4"
	"github.com/rs/zerolog/log"

	"github.com/jnanadarshan/homevault/backend/internal/api/handlers"
	"github.com/jnanadarshan/homevault/backend/internal/secrets"
)

// Options are settings with usable defaults.
type Options struct {
	// AuditRetentionDays is how long change history and deleted records are
	// kept; 0 keeps them for good.
	AuditRetentionDays int
	// NAS limits where backups can be copied.
	NAS handlers.NASOptions
	// Secrets encrypts stored credentials; by default the key in dataPath.
	Secrets *secrets.Box
	// Updates configures the check for newer releases.
	Updates handlers.UpdateOptions
}

// RegisterRoutes wires all API endpoints and returns a cleanup function that
// must be called during graceful shutdown to stop background goroutines.
func RegisterRoutes(e *echo.Echo, db *sqlx.DB, imagesPath, dbPath, dataPath, backupPath, imageFormat string, opts ...Options) func() {
	options := Options{AuditRetentionDays: 365}
	if len(opts) > 0 {
		options = opts[0]
	}
	if options.Secrets == nil {
		box, err := secrets.Open("", dataPath)
		if err != nil {
			log.Fatal().Err(err).Msg("Failed to load the secret key")
		}
		options.Secrets = box
	}
	// Create handlers
	itemHandler := handlers.NewItemHandler(db)
	containerHandler := handlers.NewContainerHandler(db)
	floorHandler := handlers.NewFloorHandler(db, dataPath+"/maps/floors")
	tagHandler := handlers.NewTagHandler(db)
	searchHandler := handlers.NewSearchHandler(db)
	statsHandler := handlers.NewStatsHandler(db, dataPath)
	auditHandler := handlers.NewAuditHandler(db, imagesPath, options.AuditRetentionDays)
	attachmentHandler := handlers.NewAttachmentHandler(db, auditHandler, imagesPath)
	alertHandler := handlers.NewAlertHandler(db)
	imageHandler := handlers.NewImageHandler(db, auditHandler, imagesPath, imageFormat)
	backupHandler := handlers.NewBackupHandler(db, dbPath, imagesPath, backupPath, options.NAS, options.Secrets)
	dbAdminHandler := handlers.NewDBAdminHandler(db)
	categoryHandler := handlers.NewCategoryHandler(db)
	seedHandler := handlers.NewSeedHandler(db)
	segmentHandler := handlers.NewSegmentHandler(db)
	syncHandler := handlers.NewSyncHandler(db)
	stocktakeHandler := handlers.NewStocktakeHandler(db)
	apiKeyHandler := handlers.NewAPIKeyHandler(db)
	updateHandler := handlers.NewUpdateHandler(db, options.Updates)
	authHandler := handlers.NewAuthHandler(dataPath)
	authHandler.OnUserChange = auditHandler.RecordUser

	e.Use(BodyLimit())

	// Routes available both to the web app and to external apps.
	registerData := func(g *echo.Group) {
		// Health check
		g.GET("/health", statsHandler.Health)
		g.GET("/stats", statsHandler.GetStats)
		g.GET("/recent", statsHandler.GetRecentItems)
		g.GET("/expiring", statsHandler.GetExpiringItems)
		g.GET("/low-stock", statsHandler.GetLowStockItems)

		// Items
		g.GET("/items", itemHandler.List)
		g.POST("/items", itemHandler.Create)
		g.POST("/items/bulk", itemHandler.Bulk)
		g.GET("/items/trash", itemHandler.Trash)
		g.GET("/items/:id", itemHandler.Get)
		g.PUT("/items/:id", itemHandler.Update)
		g.DELETE("/items/:id", itemHandler.Delete)
		g.POST("/items/:id/move", itemHandler.Move)
		g.GET("/items/:id/history", itemHandler.History)
		g.GET("/categories", itemHandler.Categories)
		g.GET("/sub-categories", itemHandler.SubCategories)
		g.PUT("/categories/rename", categoryHandler.Rename)
		g.POST("/categories/merge", categoryHandler.Merge)
		g.GET("/categories/meta", categoryHandler.ListMeta)
		g.PUT("/categories/meta", categoryHandler.UpsertMeta)
		g.DELETE("/categories/meta/:name", categoryHandler.DeleteMeta)

		// Containers
		g.GET("/containers", containerHandler.List)
		g.POST("/containers", containerHandler.Create)
		g.GET("/containers/:id", containerHandler.Get)
		g.PUT("/containers/:id", containerHandler.Update)
		g.DELETE("/containers/:id", containerHandler.Delete)
		g.GET("/containers/:id/items", containerHandler.GetItems)

		// Segments
		g.GET("/segments", segmentHandler.List)
		g.POST("/segments", segmentHandler.Create)
		g.GET("/segments/:id", segmentHandler.Get)
		g.PUT("/segments/:id", segmentHandler.Update)
		g.DELETE("/segments/:id", segmentHandler.Delete)

		// Floors
		g.GET("/floors", floorHandler.List)
		g.POST("/floors", floorHandler.Create)
		g.GET("/floors/:id", floorHandler.Get)
		g.PUT("/floors/:id", floorHandler.Update)
		g.DELETE("/floors/:id", floorHandler.Delete)
		g.POST("/floors/:id/map", floorHandler.UploadMap)
		g.DELETE("/floors/:id/map", floorHandler.RemoveMap)
		g.GET("/floors/:id/containers", floorHandler.GetContainers)

		// Tags
		g.GET("/tags", tagHandler.List)
		g.POST("/tags", tagHandler.Create)
		g.DELETE("/tags/:id", tagHandler.Delete)

		// Search
		g.GET("/search", searchHandler.Search)
		g.GET("/search/suggest", searchHandler.Suggest)

		// Room and shelf audits: finding things, and what could not be found
		g.GET("/stocktake/lookup", stocktakeHandler.Lookup)
		g.GET("/stocktake/missing", stocktakeHandler.Missing)
		g.POST("/stocktake/mark", stocktakeHandler.Mark)

		// Offline sync (PWA WASM client)
		g.POST("/sync", syncHandler.Sync)
		g.GET("/sync/bootstrap", syncHandler.Bootstrap)

		// Images
		g.POST("/images/:entity_type/:entity_id", imageHandler.Upload)
		g.POST("/images/:entity_type/:entity_id/from-url", imageHandler.DownloadFromURL)
		g.DELETE("/images/:id", imageHandler.Delete)
		g.GET("/images/:entity_type/:entity_id", imageHandler.List)

		// Attached documents and the dates worth a reminder
		g.GET("/items/:id/attachments", attachmentHandler.List)
		g.POST("/items/:id/attachments", attachmentHandler.Upload)
		g.GET("/attachments/:id/file", attachmentHandler.Download)
		g.DELETE("/attachments/:id", attachmentHandler.Delete)
		g.GET("/alerts", alertHandler.List)

		// Backups
		g.POST("/backups/run", backupHandler.Run)
		g.GET("/backups", backupHandler.List)
		g.GET("/backups/download/:filename", backupHandler.Download)
		g.DELETE("/backups/:filename", backupHandler.Delete)
	}

	// API v1 group, used by the web app. Needs a session once login is on.
	v1 := e.Group("/api/v1", authHandler.Require, auditHandler.Track)
	authHandler.Register(v1)
	registerData(v1)

	// Administration: never exposed to API keys.
	v1.GET("/db/tables", dbAdminHandler.ListTables)
	v1.GET("/db/tables/:name", dbAdminHandler.GetTableData)
	v1.PUT("/db/tables/:name/:id", dbAdminHandler.UpdateTableRow)
	v1.POST("/seed-data", seedHandler.Seed)
	v1.DELETE("/seed-data", seedHandler.Wipe)
	v1.GET("/seed-data/status", seedHandler.Status)
	// Copying to the NAS can mount a share, so API keys cannot ask for it.
	v1.POST("/backups/:filename/copy-to-nas", backupHandler.CopyToNAS)
	v1.POST("/backups/restore", backupHandler.Restore)
	v1.GET("/backups/settings", backupHandler.GetSettings)
	v1.PUT("/backups/settings", backupHandler.UpdateSettings)
	v1.POST("/backups/test-connection", backupHandler.TestConnection)
	v1.GET("/backups/s3", backupHandler.GetS3)
	v1.PUT("/backups/s3", backupHandler.UpdateS3)
	v1.POST("/backups/s3/test", backupHandler.TestS3)
	v1.POST("/backups/s3/sync", backupHandler.SyncS3)
	v1.GET("/api-keys", apiKeyHandler.List)
	v1.POST("/api-keys", apiKeyHandler.Create)
	v1.DELETE("/api-keys/:id", apiKeyHandler.Delete)

	// Whether a newer release has been published.
	v1.GET("/updates", updateHandler.Status)
	v1.PUT("/updates", updateHandler.Update)
	v1.POST("/updates/check", updateHandler.Check)

	// Change history and recovery of deleted records.
	v1.GET("/audit", auditHandler.History)
	v1.GET("/trash", auditHandler.Trash)
	v1.POST("/trash/restore", auditHandler.Restore)

	// External apps: the same data routes, but a valid API key is mandatory.
	external := e.Group("/api/external/v1", apiKeyHandler.Require, auditHandler.Track)
	registerData(external)

	// Serve images statically
	e.GET("/images/*", imageHandler.Serve, authHandler.Require)

	// Serve maps statically
	mapsBaseDir := filepath.Join(dataPath, "maps", "floors")
	serveMap := func(c echo.Context) error {
		reqPath := c.Param("*")
		fullPath := filepath.Join(mapsBaseDir, reqPath)

		resolvedPath, err := filepath.Abs(fullPath)
		if err != nil {
			return echo.NewHTTPError(http.StatusBadRequest, "invalid path")
		}
		absMapsBaseDir, _ := filepath.Abs(mapsBaseDir)
		if !strings.HasPrefix(resolvedPath, absMapsBaseDir+string(filepath.Separator)) {
			return echo.NewHTTPError(http.StatusForbidden, "access denied")
		}

		if info, err := os.Stat(resolvedPath); err != nil || info.IsDir() || !handlers.IsPhotoName(resolvedPath) {
			return echo.NewHTTPError(http.StatusNotFound, "file not found")
		}
		handlers.FileHeaders(c)
		c.Response().Header().Set("Cache-Control", "private, max-age=31536000, immutable")
		return c.File(resolvedPath)
	}
	e.GET("/maps/floors/*", serveMap, authHandler.Require)
	external.GET("/files/images/*", imageHandler.Serve)
	external.GET("/files/maps/floors/*", serveMap)

	// Return cleanup function for graceful shutdown
	return func() {
		backupHandler.Stop()
		auditHandler.Stop()
		updateHandler.Stop()
	}
}
