# Barcodes, QR codes and labels

HomeVault reads barcodes and QR codes with the device camera. This needs
[HTTPS](../getting-started/https.md) or `localhost`.

| Where | What scanning does |
|---|---|
| Dashboard / Search scan button | Looks up the scanned text and jumps to the matching container. This is how you open a box from its label. |
| Add item → Location | Picks the container whose code you scanned. |
| Item → Barcode field | Fills in the product barcode (EAN, UPC, Code-128, QR…). |

**Labeling workflow:** give every box a short, unique code, such as
`GR-SHELF-B-03`. Print it as a QR code with any label maker or online
generator, and stick it on the box. Scanning it later opens the box with its
full contents.
