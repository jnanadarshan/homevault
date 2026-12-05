# Items and photos

## Adding and editing items

The **Add item** form groups its fields as follows:

- **Basics:** name (required), category and sub-category (pick one or type a
  new one), description, icon.
- **Location:** search or browse for a container, or tap the scan icon and
  scan a box's label.
- **Quantity:** amount, unit (`pcs`, `kg`, `packs`, `bottles`…), and an
  optional **minimum** for low-stock alerts. Fractions are fine (`1.5` kg).
- **Purchase:** price (per unit), currency (default `INR`), purchase date and
  product URL.
- **Dates:** expiry and warranty expiry.
- **Identifiers:** barcode (type it or scan it), SKU and serial number. All
  are searchable.
- **Tags and notes.**
- **Photos:** upload, take a picture, or paste an image URL.

To edit, open an item and use **Edit item**. On the item page you also see the
photo gallery, the location breadcrumb, a floor-plan pin (if one is set), and
the movement history.

## Photos

- Accepted formats are **JPEG, PNG, WebP, GIF and HEIC/HEIF** (the iPhone
  default), up to 20 MB each. HEIC photos are converted on the server and skip
  the crop step, because most browsers can't display them.
- Photos are rotated according to EXIF, resized to 800 px on the long side, and
  stored as WebP. 150, 300 and 600 px thumbnails are generated in the background
  so lists load quickly.
- The first photo becomes the **primary** (cover) image. When you delete the
  primary photo, the next one takes over.
- **From URL:** paste a link to a product image. For safety, the server refuses
  addresses on your local network.
- The **Gallery** page shows every item photo, with a filter.

## Documents

Each item has a **Documents** section for warranties, receipts and manuals:
PDF files or pictures, up to 20 MB each and 20 per item. Choose the kind, attach
the file, and download it again from the same place. Deleted documents can be
restored under **Settings → History**.

## Quick add

To fill a box in one go, open the container and choose **Quick add**. Type a
name and press Enter, then the next one. Quantity, barcode and a photo are
optional.

## Moving items and history

On an item's page, use **Move to container**. The move is recorded with the
source, the destination and the time. History appears on the item page, newest
first. Changing the location through *Edit item* also moves the item, but
doesn't add a history entry.
