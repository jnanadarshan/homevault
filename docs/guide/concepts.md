# Core concepts

```
Floor ─┐
       └─ Room ──┬─ Shelf ──┬─ Box ── Items
                 │          └─ Items
                 └─ Items
```

| Concept | What it is | Example |
|---|---|---|
| **Floor** | A level of your home. It can have a floor-plan image. Optional. | Ground Floor, First Floor, Basement |
| **Container** | Any place things are kept. Containers nest inside each other. The UI offers three types: | |
| ↳ **Room** | Top-level space, usually assigned to a floor. | Kitchen, Garage |
| ↳ **Shelf** | Furniture or storage inside a room. Needs a name or a code. | Pantry shelf 2, Wardrobe |
| ↳ **Box** | Movable storage. **Needs a code**, which you can print on a label. | `GR-07`, `KIT-BIN-3` |
| **Item** | A thing you own. It lives in one container, or none. | AA batteries ×8 |
| **Category / sub-category** | Structured classification on items. | Electronics › Cables |
| **Tag** | Free-form, coloured label. An item can have many. | Fragile, Lent out, Seasonal |
| **Segment** | A separate area of the inventory. See [Segments](organising.md#segments). | Garage, Shop stock |

Deleting something doesn't destroy it straight away. Items go to **Items →
Archived**; containers, floors, segments, tags, photos and documents can be
restored under **Settings → History**. See
[Recovering deleted records](data.md#recovering-deleted-records).
