# FAQ

**Can several people use it at the same time?**
Yes. Everyone shares one inventory. Login is optional; once it is on, an admin
can give each person an account with the admin, editor or viewer
[role](security.md#login-users-and-roles).

**Does it need internet access?**
No. It connects out only for the daily
[update check](security.md#update-checks) (which you can turn off), for *Image
from URL*, and to S3 or network storage if you set up backups there.

**How do I find out about new versions?**
Admins see a notice in the app, and **Settings → General → About** has **Check
now**. See [Updating](getting-started/installation.md#updating).

**How many items can it handle?**
Thousands of items and photos on a Raspberry Pi 4. Lists are paginated, search
uses indexed full-text queries, and thumbnails keep pages light.

**What happens when I delete something?**
It can be brought back. Deleted items are under **Items → Archived**;
containers, floors, segments, tags, photos and documents are under
**Settings → History**, which also shows who changed what. Deleted backups are
gone for good.

**Can I change the currency?**
Each item has its own currency field. The default for new items is `INR`; set
another code per item, or in the CSV import.

**Where exactly is my data?**
In the folder you mounted at `/homevault` (`./data` in the examples). Nothing
is stored anywhere else.

**Can I use PostgreSQL or MySQL?**
No. HomeVault is built around embedded SQLite so it stays a single container.

**Is there a mobile app?**
The web app *is* the mobile app. Install it as a PWA.

**Can I contribute translations, features or fixes?**
Yes, please. See [Contributing](development/contributing.md).
