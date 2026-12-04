# VIAE checkout verification - 3 December 2026

Scope: laptop checkout process. Mobile layout review follows separately.

## Verified
- Mandatory valid delivery email, email confirmation and purchase-terms acceptance, checked in browser and server.
- International prices are USD. The public bag renders PayPal and eligible guest-card buttons when checkout is enabled (tested with private sandbox access).
- Server calculates catalogue prices and 3-4-item 5% discount. Five or more eligible items require a reseller quote.
- Printed orders, including unpriced printed items, are saved for manual confirmation and cannot start PayPal payment.
- Sandbox order 605a3df0-2a8d-4634-bb2a-4af3e41bf103: USD13, captured, actual 11,185,604-byte 3MF plus terms email received in Gmail. Private download SHA256 ea2656dd86a7b2e2fcd08cb1159eab300d237e6007a343c46112e0bc2da32151 matched storage.
- Browser bag order 4dbc72bc-3adf-44fb-ad59-fc7175aecd7a: three units, USD28.50 after discount, sandbox card approved through PayPal API, captured from the browser Check Payment control, Payment Received shown, email sent. This does not claim every PayPal-hosted browser interaction was exercised.
- Synthetic Maya receipt order 36ea79ca-0a62-4fbd-bc60-6c8b7d20e33f: trusted deployed server OCR matched amount, Manila date, recipient and reference; delivery completed; bank_confirmed=false and no sale_id.
- Live server negative tests: reused receipt reference returned 409; wrong amount remained proof_review without payment acceptance or delivery.
- Browser verified PHP1330 after discount, exact Maya number, QR image and upload control. Automated file selection was blocked by the browser extension file-access setting; storage upload and trusted OCR were tested through API.
- Eight receipt parser checks pass: complete receipt, excluded fees, wrong date, wrong recipient, missing reference, negative status, generic sent wording, missing amount.
- Invalid buyer access 403; unauthorized delivery 403; unsigned PayPal event 401; no-login Maya confirmation 401; missing email consent 400.
- Sale-recording transaction tested and rolled back: PHP831.86 total equals allocated item totals; payment channel PayPal. No real test sale retained.
- Durable email worker retries every minute, prioritizes customer deliveries, claims three jobs at a time. Observed 14 sent jobs with none waiting/failed at the checkpoint.
- Live PayPal webhook registered, signature verification required; capture recovery and refund/reversal download revocation implemented. A genuine live signed webhook and real-money charge have not been tested.

## Launch gate
Release update - 4 December 2026: Google app observed In production. Gmail reconnected at 05:03 UTC with a successful test send at 05:03:38 UTC. Live PayPal credentials and registered webhook checked successfully. Live PayPal and public automatic receipt acceptance enabled. Unpaid live connection order 57ce8cbb-1850-4760-a5a5-3209d1677280 successfully created a USD13 PayPal order; it was then marked as a test connection check, with no approval, capture or sale. No real-money payment has been made by the agent.

## Limits
Gmail attachment size requires large purchases to use private expiring download links; smaller purchases include actual working-file attachments. Screenshot validation is not bank confirmation. Email acceptance and received test inbox were verified; continuous delivery cannot be guaranteed against provider outages or revoked authorization. MIK exposes waiting/failed delivery status and retry.

## Follow-up checks - 4 December 2026
- Live public checkout rendered PayPal and Debit or Credit Card buttons for USD28.50. No charge was approved or captured. The check was labelled as test-only afterwards.
- All 106 published digital entries report private masters ready; their referenced storage objects have zero missing files.
- All 27 email jobs were sent at this checkpoint, with none waiting or failed.
- Sale recording was exercised inside a rolled-back transaction: two calls returned the same sale ID, allocated product totals matched the order total, and the channel was PayPal. No test sale remains in reports.
- Receipt parser: eight tests passed, including fees, date, recipient, reference and failed-status safeguards.
- Customer delivery and merchant notification now retry independently. Two repeated deliveries of an already-delivered test order kept the existing customer email and created exactly one deterministic merchant notification.
- Shared Vercel ignore rules had removed admin and API manifests. Corrected; storefront, admin and API production deployments all reached READY at commit bc1de9e.
- Visual refinements checked on desktop and at 390px: wider two-column bag, one mobile scroll surface, compact mobile navigation, product preview controls and country dialog. Existing product media retained.
