# VIAE Drive delivery: evidence for Codex

Status: built and tested locally on 2 January 2027. Nothing is pushed, deployed or migrated. No live data, Drive file, sharing setting or credential was changed.

- MIK branch `claude/drive-delivery`, based on `origin/codex/name-maker-catalogue` (`b12420d`).
- Website branch `claude/website-collaboration` adds the `/download` page. That branch still contains `df4d04e`.

## How it works

1. MIK finds a product's files by catalogue record ID, then uses each file's Drive ID. Names are only labels.
2. After PayPal capture, an accepted Maya receipt or a staff Maya confirmation, the existing email job creates one private link per purchased file.
3. The customer opens `viaeph.com/download#…` and presses Download. Our server reads the file from Drive and sends it.
4. Links last 7 days and allow one download per file (owner decision, later on 2 January). Design files are no longer attached. The receipt, terms and Facebook footer stay.

**Customer access:** customers never receive a Google link, so Drive sharing stays closed. They need no Google account and any email address works. Sharing files with each buyer was rejected because it can require a Google sign-in and leaves permissions to clean up. The trade-off is that downloads count towards Supabase data transfer and must finish within the function time limit.

**Full Sets:** each component is found by its own record, then repeated Drive IDs are removed. Nothing is copied.

**Older orders:** old links keep reading the Supabase copy. On a resend, an old file moves to Drive only if its checksum matches the current file. Otherwise the stored copy is used. **Keep the bucket.**

**Resend files:** sales staff only, paid orders only. Old links stop, one new email is queued, and the action is logged on the order.

## Changes

| Area | File |
| --- | --- |
| Drive access and checks | `supabase/functions/_shared/viae-drive.ts` (new) |
| Links and older orders | `supabase/functions/_shared/viae-delivery.ts` (new) |
| Full Set resolution | `supabase/functions/_shared/viae-bundle-files.ts` |
| Checkout, sandbox, download | `viae-web-checkout`, `viae-sandbox-checkout`, `viae-customer-download` |
| MIK file links and full check | `viae-drive-connector` (`catalogue_files`, `audit`), `viae-drive-download` |
| Database | `supabase/migrations/20270102150000_viae_drive_customer_delivery.sql` |
| MIK screens | `ViaeCatalogueScreen.tsx`, `ViaeWebOrders.tsx`, `viaeCatalogueFiles.ts`, `viaeGoogleDrive.ts` |

Drive sync now updates the file whose ID is in the catalogue. Before, it searched by folder and name and could have uploaded second copies after the renumbering.

## Test evidence

`scripts/test-viae-drive-delivery.mjs` runs the real functions and this migration on a local Postgres. Google, Gmail and PayPal are stand-ins. Result: **20 of 20 passed**.

- Payment: nothing is released when the browser says paid but PayPal does not. Maya waits for staff.
- Purchases: one file, several files, Full Set, a Full Set plus one of its parts, and a licensed generator with an HTML file.
- Email: correct buyer, items, total, terms attached, no design attachment, no Google link.
- Retries: two Gmail failures, then one email, the same links and one sale. An interrupted delivery reuses its links.
- Access: 5-download limit, expiry, invalid links, refund, Drive outage (not counted), trashed file.
- Resend: wrong account refused, two presses send one email, old link stops.
- Older orders: old link works, checksum match uses Drive, no match uses the stored copy.
- Catalogue: all 167 rows in `MIK_Final_Rows.json` resolve to 159 Drive IDs. Only G007 has no file. SET001 to SET007 match their own file lists.

MIK type check and the website production build passed. Both screens and the download page were checked in a browser with fake data, including 375 px.

## Not tested

- Live Drive. The 167-row check used the saved export, not Google.
- A real sandbox purchase, a received email and a download by a real customer.
- A second MIK account opening a file in Drive. That person's Google account needs access to the file.
- The largest file through the live server.
- The full Expo build. The screens were bundled separately for the browser check.
- The live `claim_viae_customer_download` function. Its SQL is not in the repo, so the test uses a stand-in based on how the code calls it.

## Before release, in this order

**Replaced** by `COLLABORATION/RELEASE-STEPS.md` on the website branch, which adds PayPal receipts and the Display Set.

1. Confirm the live table `viae_customer_downloads` and the claim function match the test's assumptions: it returns one row when allowed and none when not, and it enforces `download_limit`.
2. Deploy the website `/download` page. Emails depend on it.
3. Apply the migration.
4. Deploy `viae-web-checkout`, `viae-sandbox-checkout`, `viae-customer-download`, `viae-drive-connector` and `viae-drive-download`. Keep their current JWT settings.
5. Deploy MIK, then run **File library > Check file links** as the owner. Expect 159 files and no problems.
6. Run sandbox purchases: one file, several files, one Full Set. Download from a phone without a Google sign-in. Test Resend.

Do not remove Supabase files until step 6 passes and older orders have been checked.

## Owner decision: generators G002 to G006

Decided by the owner on 2 January 2027: keep sending the HTML file to buyers, as checkout already does. Each buyer gets it through the same private link, and licence activation is unchanged. G007 has no file, and its orders still need manual confirmation.
