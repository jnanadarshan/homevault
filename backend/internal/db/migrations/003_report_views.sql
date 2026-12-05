-- Read-only views for common reports. Deleted (archived) items are left out.

-- Item count and value per category and currency.
CREATE VIEW IF NOT EXISTS report_items_by_category AS
SELECT COALESCE(NULLIF(category, ''), 'Uncategorised') AS category,
       currency,
       COUNT(*) AS item_count,
       SUM(quantity) AS total_quantity,
       SUM(COALESCE(price, 0) * quantity) AS total_value
FROM items
WHERE archived = 0
GROUP BY 1, 2;

-- Total value per currency.
CREATE VIEW IF NOT EXISTS report_value_summary AS
SELECT currency,
       COUNT(*) AS item_count,
       SUM(COALESCE(price, 0) * quantity) AS total_value
FROM items
WHERE archived = 0
GROUP BY currency;

-- Every container with its full path, e.g. "House / Kitchen / Shelf 2".
CREATE VIEW IF NOT EXISTS report_location_hierarchy AS
WITH RECURSIVE tree(id, name, type, depth, path) AS (
    SELECT id, name, type, 0, name FROM containers WHERE parent_id IS NULL
    UNION ALL
    SELECT c.id, c.name, c.type, t.depth + 1, t.path || ' / ' || c.name
    FROM containers c JOIN tree t ON c.parent_id = t.id
    WHERE t.depth < 20
)
SELECT id, name, type, depth, path,
       (SELECT COUNT(*) FROM items i WHERE i.container_id = tree.id AND i.archived = 0) AS item_count
FROM tree;
