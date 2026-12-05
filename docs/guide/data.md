# Import, export and Master Data

## Import and export (CSV)

Go to **Settings → Import / Export**.

**Export** downloads every item as a UTF-8 CSV that opens cleanly in Excel,
Numbers and Google Sheets.

**Import:**

1. Click **Download CSV Template**. Its columns are:

   `name, category, sub_category, description, container_name, quantity,
   quantity_unit, quantity_min, price, currency, purchase_date, expiry_date,
   warranty_expiry, product_url, barcode, sku, serial_number, notes, tags`

2. Fill it in. Only `name` is required. Dates must be `YYYY-MM-DD`.
   `container_name` is matched to an existing container by name
   (case-insensitive). Unknown names import the item without a location.
3. **Validate CSV.** Every row is checked and errors are listed by row and
   column.
4. **Import.** Items are created one by one, and you get a created/failed
   summary.

Separate several tags with semicolons (`electronics;cables`). New tags are
created automatically.

## Recovering deleted records

- **Items:** Items → Archived → **Restore**.
- **Containers, floors, segments, tags, photos and documents:** Settings →
  History → **Recently deleted**.

The same tab lists every change with who made it and the values before and
after. Item and container pages link to their own history. History and deleted
files are kept for a year (`AUDIT_RETENTION_DAYS`).

## Master Data editor

**Settings → Master Data** is a raw table browser for power users. It covers
floors, containers, items, tags, item-tag links, images, movements and
segments. It shows up to 1000 rows per table, with search, and lets you edit
individual cells.

Common uses:

- Fix a value that the normal UI can't clear, for example moving a container
  back to the top level by clearing `parent_id`.

> ⚠️ Edits are written straight to the database without validation.
> Take a backup first.
