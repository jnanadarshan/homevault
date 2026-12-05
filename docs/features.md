# Features

| Area | What you get |
|---|---|
| **Items** | Name, description, quantity with unit (pcs, kg, packs…), minimum quantity, price and currency, purchase, expiry and warranty dates, product URL, barcode, SKU, serial number, category and sub-category, notes, icon, tags, and multiple photos. |
| **Location hierarchy** | Rooms, shelves and boxes nested to any depth, each with an optional floor, colour, icon, notes and a unique **code** for labels. Every item and container shows a clickable breadcrumb. |
| **Segments** | Keep areas such as a garage, outhouse or a shop's stock out of your everyday inventory. Browse and search them separately, or include everything. |
| **Search** | Search-as-you-type suggestions and full-text search (SQLite FTS5) across names, descriptions, notes, barcodes, SKUs, serial numbers, categories, container codes and location names. |
| **Camera scanning** | Scan a barcode or QR code to find a container instantly, or to fill in an item's barcode or location. |
| **Photos** | Upload from the camera or gallery, or pull an image from a URL. Photos are auto-rotated, resized and converted to WebP, with thumbnails generated in the background. |
| **Floor plans** | Under **Settings → Floors**, upload a plan for each floor, assign containers to it and pin them on the map. Pins can be dragged, recoloured and removed, and the map can be zoomed. |
| **Dashboard** | Totals for items, containers and value, plus low-stock, expiring-soon and warranty alerts, recently added items, and quick links to segments and rooms. Hide and reorder its sections. |
| **Quick add** | On a box's page, enter items one after another: a name and Enter, with optional quantity, barcode and photo. |
| **Audits and missing things** | Walk a room or shelf, scanning or ticking what you find. Anything out of place can be moved there at once, and whatever cannot be found goes on a Missing list with its last known location. |
| **Documents** | Attach warranties, receipts and manuals (PDF or picture) to an item. |
| **Users and roles** | Optional login with admin, editor and viewer accounts. |
| **History and recovery** | Who changed what, with before and after values, and restoring of deleted records. |
| **Command palette** | Ctrl/⌘+K jumps to any page, item or container, or runs an action. |
| **Date alerts** | Warranties and expiry dates that are about to end, with an adjustable warning period for warranties. |
| **Bulk changes** | Select many items to move, categorise, tag or archive them together. |
| **Update notices** | Admins are told when a new release is out. A daily GitHub check that can be turned off; nothing is installed by itself. |
| **Low stock** | A dedicated page for everything below its minimum quantity, useful as a shopping list. |
| **Movement history** | Every move between containers is logged with a timestamp and an optional note. |
| **Categories and tags** | Rename and merge categories and sub-categories in bulk, give categories icons and descriptions, and use colour-coded tags for cross-cutting labels. |
| **Views** | List, grid, gallery and tile layouts, plus a photo gallery of everything. Sort order, columns and page size are remembered. Light, dark and system themes. |
| **Backups** | Manual or scheduled (hourly, daily, weekly, monthly). Data and images are archived separately and only when they changed. Retention, one-click download, copy to a NAS over a mounted folder, NFS or SMB, and upload to S3-compatible storage. Restore from the UI. |
| **CSV import/export** | Export all items to a spreadsheet, or bulk-import from a validated CSV template. |
| **Master Data** | A table browser and editor for power users. |
| **PWA and offline** | Installable on Android and iOS. Pages, images and data are cached for offline viewing. |
| **REST API** | Every feature is available over a documented JSON API ([reference](API.md), [OpenAPI](api-explorer.md)). |
| **API keys** | Read-only or read-write keys with optional expiry for scripts and integrations, created in Settings. |

## Screenshots

All screenshots show the built-in [demo data](getting-started/first-setup.md#demo-data).

=== "Items"

    ![Items list with location, category, quantity and price](assets/screenshots/items.png){ .hv-shot }

=== "Item"

    ![Item page with its location breadcrumb and details](assets/screenshots/item.png){ .hv-shot }

=== "Containers"

    ![Containers page](assets/screenshots/containers.png){ .hv-shot }

=== "Backups"

    ![Backup page with create and restore actions](assets/screenshots/backups.png){ .hv-shot }

## On your phone

<div class="hv-phones hv-shot" markdown>
![Dashboard on a phone](assets/screenshots/dashboard-mobile.png)
![Items on a phone](assets/screenshots/items-mobile.png)
![An item on a phone](assets/screenshots/item-mobile.png)
</div>
