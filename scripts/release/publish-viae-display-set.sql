-- Publishes the 17 Display Set items (DS001 to DS017) at the prices the owner approved on 2 January 2027.
-- Run after the files are synced to Drive from MIK, and after the website (photos, category, /download) and
-- Drive delivery are live. It stops without changing anything if a file is missing or its size differs.
-- Safe to rerun: it touches only these 17 codes, and resets them to the values below.
do $publish$
declare
  b constant uuid := '3fe4c82d-a659-406b-b290-32d8a49f2bdf';
  items constant jsonb := $items$[
 {
  "code": "DS001",
  "title": "Folding Case",
  "price": 600,
  "file": "DS001/DS001 - Folding Case.3mf",
  "bytes": 10474283,
  "sha256": "a80261e901695a8038d7e71df72eef1d947e41c51e696833cd12ef2ae304b1f4",
  "includes": "Folding case with handle, 2 trays, 2 rear feet, hook board, 12 hooks, price card clip, top sign, 3 VIAEPH.COM nameplates, 5 boxes and 5 letter tags (A to E).",
  "notes": "Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 2
 },
 {
  "code": "DS002",
  "title": "Five-Tier Stands (Set of 2)",
  "price": 500,
  "file": "DS002/DS002 - Five-Tier Stands (Set of 2).3mf",
  "bytes": 13269430,
  "sha256": "35237d0c877275526698faffc13b52e43d97f99e0019c2f29198ddd3c85f22bf",
  "includes": "Two folding stands with 10 trays, 32 boxes, 2 top covers and 38 tags (A to Z, 0 to 9, heart, star).",
  "notes": "The photo shows one of the two stands. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 1
 },
 {
  "code": "DS003",
  "title": "Boxes and Letter Labels",
  "price": 400,
  "file": "DS003/DS003 - Boxes and Letter Labels.3mf",
  "bytes": 10509841,
  "sha256": "5a30096b23b2ecf2408186592b67b2201c6f4184fe3c711855dfbb625a7a99ca",
  "includes": "Carry crate, 40 single boxes, 1 double box, 1 clicker cover and 38 tags (A to Z, 0 to 9, heart, star).",
  "notes": "Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 3
 },
 {
  "code": "DS004",
  "title": "Hook Boards, Hooks and Signs",
  "price": 350,
  "file": "DS004/DS004 - Hook Boards, Hooks and Signs.3mf",
  "bytes": 5880198,
  "sha256": "22838b9a04e3511c260cdb684caf3e8a869cea033860d753637254370218fdf9",
  "includes": "2 hook boards, 14 long hooks, 3 wave hooks, 9 mini hooks, 4 board keys, price card clip, 2 risers, table sign foot, 3 sign holders and 5 VIAEPH.COM nameplates.",
  "notes": "Hook boards fit the Folding Case and Five-Tier Stands. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 2
 },
 {
  "code": "DS005",
  "title": "Spinning Tower",
  "price": 500,
  "file": "DS005/DS005 - Spinning Tower.3mf",
  "bytes": 4469659,
  "sha256": "f1205e75e717d017cd0c3059bf43ca0aefe747fd5504caf3584e9f9e1da0d6b5",
  "includes": "Turning base, 2 caps, 3 hook boards, post, 9 long hooks, sign holder and 1 VIAEPH.COM nameplate.",
  "notes": "Put weight in the base tray and hold the base steady when you turn or load it. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 2
 },
 {
  "code": "DS006",
  "title": "Rotating Charm Bar",
  "price": 600,
  "file": "DS006/DS006 - Rotating Charm Bar.3mf",
  "bytes": 13233052,
  "sha256": "a1472a86dc423c3344acee7a4e1f6ae0a43890577d0351125e225565504258d7",
  "includes": "Turning base, 3 decks, 18 trays, hook board, 6 long hooks, sign holder, 1 VIAEPH.COM nameplate and 38 tags (A to Z, 0 to 9, heart, star).",
  "notes": "The small shelves in the photo are sold separately (DS008 and DS009). Fill the bottom trays first and keep heavy stock low. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 2
 },
 {
  "code": "DS007",
  "title": "Build-Your-Own Bar",
  "price": 400,
  "file": "DS007/DS007 - Build-Your-Own Bar.3mf",
  "bytes": 4847491,
  "sha256": "6f4372cf72da56ca2c16dd55ef783781eb21d531875a785823ddafb233fd32ff",
  "includes": "Build-your-own tray, charm tray with 6 rooms, round plate, square plate, step signs 1 to 4, START HERE sign and 5 sign stands.",
  "notes": "Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 3
 },
 {
  "code": "DS008",
  "title": "Small Hook Shelf",
  "price": 100,
  "file": "DS008/DS008 - Small Hook Shelf.3mf",
  "bytes": 243546,
  "sha256": "05a8a88457e6013dd05a63da0b9857eb0864b2e79a1ba57e7fa62dd75b10abb4",
  "includes": "1 small shelf and 2 long hooks.",
  "notes": "Needs a VIAE hook board, which is not included. The photo shows both shelf sizes; this item is the small one. Small, light items only. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 1
 },
 {
  "code": "DS009",
  "title": "Big Hook Shelf",
  "price": 150,
  "file": "DS009/DS009 - Big Hook Shelf.3mf",
  "bytes": 417452,
  "sha256": "f8bb85c8c38a68261e1b536ce26ad4eb9eb87b1d88ad3eebd75bffd80526b34e",
  "includes": "1 big shelf and 4 long hooks.",
  "notes": "Needs a VIAE hook board, which is not included. Does not fit the Spinning Tower. The photo shows both shelf sizes; this item is the big one. Small, light items only. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 1
 },
 {
  "code": "DS010",
  "title": "Drawer Stand",
  "price": 400,
  "file": "DS010/DS010 - Drawer Stand.3mf",
  "bytes": 3272712,
  "sha256": "696d8ced80f64b05f251c03189f92843ca6377bb1b87ab7a77241b8c281b35c7",
  "includes": "Flat-pack drawer frame, 3 drawers, 6 boxes, sign holder and 1 VIAEPH.COM nameplate.",
  "notes": "The drawers have no stop, so hold them when you pull them far out. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 3
 },
 {
  "code": "DS011",
  "title": "Counter Display",
  "price": 900,
  "file": "DS011/DS011 - Counter Display.3mf",
  "bytes": 17476658,
  "sha256": "d6e2026eff86f7511921251085599108faf3a6099a2deb1da06d737fd3d5547e",
  "includes": "3 bases, 3 decks, 3 peg boards, 36 boxes, 30 hooks, step signs 1 to 4, START HERE sign, sign holder, 1 VIAEPH.COM nameplate and 38 tags (A to Z, 0 to 9, heart, star).",
  "notes": "Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 3
 },
 {
  "code": "DS012",
  "title": "Box Lids for Counter Display",
  "price": 200,
  "file": "DS012/DS012 - Box Lids for Counter Display.3mf",
  "bytes": 1943010,
  "sha256": "92b20445c73f9e340f162865e22a6fa150ddfd59fea5db028ad2eab60837405b",
  "includes": "9 lids. Each lid covers a row of 4 boxes.",
  "notes": "Made for the Counter Display (DS011), which is not included. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 1
 },
 {
  "code": "DS013",
  "title": "Payment and Price Sign",
  "price": 150,
  "file": "DS013/DS013 - Payment and Price Sign.3mf",
  "bytes": 439897,
  "sha256": "63342b5bca5d6bd6796c083e47558ec25e2e37bff0228c960d2f29911e7b4d89",
  "includes": "Sign frame and foot.",
  "notes": "Attaches to the end of the Counter Display (DS011), which is not included. Cards are not included: price list 105 x 148 mm (A6), QR card 105 x 74 mm. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 1
 },
 {
  "code": "DS014",
  "title": "Sample Stand",
  "price": 150,
  "file": "DS014/DS014 - Sample Stand.3mf",
  "bytes": 387445,
  "sha256": "d91a34bb1a747628510b56ef2d12c5ef2f5c76e540d54defc9ee625aa03e009d",
  "includes": "Display board, foot and 1 hook.",
  "notes": "25 cm tall. Fits a clicker of up to 7 slots. The clicker is not included. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 2
 },
 {
  "code": "DS015",
  "title": "Hook Wing for Counter Display",
  "price": 250,
  "file": "DS015/DS015 - Hook Wing for Counter Display.3mf",
  "bytes": 2030550,
  "sha256": "6b4ecb7e068a1a82bdf24e3c993910a6471545f5fb42c9039b87a1b328721d11",
  "includes": "Side board, foot, 15 hooks, 1 board tie and 2 joining keys.",
  "notes": "Attaches to the end of the Counter Display (DS011), which is not included. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 2
 },
 {
  "code": "DS016",
  "title": "Clicker Display",
  "price": 400,
  "file": "DS016/DS016 - Clicker Display.3mf",
  "bytes": 3732359,
  "sha256": "17f80145bea390a5bc3c351fa613ac160688edbe7fecf57a11230845b8813672",
  "includes": "Base, clicker deck and PICK YOUR CLICKER sign.",
  "notes": "Holds 42 VIAE clickers, 1 to 7 slots. Clickers are not included. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 2
 },
 {
  "code": "DS017",
  "title": "Keycap Board",
  "price": 300,
  "file": "DS017/DS017 - Keycap Board.3mf",
  "bytes": 1129452,
  "sha256": "bc431fe04060f9926b46bbdb51b40137291cc384425c2eacbb2ecb9f66d4d411",
  "includes": "Slanted board, 2 legs, tie bar, SPECIAL KEYCAPS sign and a switch test piece.",
  "notes": "Holds 24 keycaps. Keycaps and the 24 switches it needs are not included. Digital 3MF file for your own printing. Pictures are design previews. Print one test piece first to check the fit.",
  "photos": 2
 }
]$items$;
  photo constant text := 'https://viaeph.com/viae/display-set/';
  problem text;
begin
  select string_agg(i->>'code', ', ' order by i->>'code') into problem from jsonb_array_elements(items) i
  where (select count(*) from public.viae_drive_files d where d.business_id = b
    and d.relative_path like (i->>'code') || '/%' and d.size_bytes = (i->>'bytes')::bigint) <> 1;
  if problem is not null then raise exception 'Not published. Sync these files to Google Drive from MIK first: %', problem; end if;

  insert into public.viae_design_catalogue as c (business_id, catalogue_code, title, category, design_count, preview_url, source_metadata,
    source_present, digital_enabled, printed_enabled, digital_price_php, website_status, catalogue_origin, internal_only, delivery_asset_metadata, media_assets)
  select b, i->>'code', i->>'title', 'Display Set', 1, photo || (i->>'code') || '-1.jpg',
    jsonb_build_object('serial', i->>'code', 'name', i->>'title', 'main', 'Display Set', 'kind', 'Display Set', 'series', 'VIAE_Display_Set',
      'preview', photo || (i->>'code') || '-1.jpg', 'note', i->>'includes', 'download_format', 'master_3mf_only',
      'private_master_ready', true, 'downloads', jsonb_build_array(f.entry), 'master_files', jsonb_build_array(f.entry)),
    true, true, false, (i->>'price')::numeric, 'published', 'catalogue', false,
    jsonb_build_object('customer_details', jsonb_build_object('digitalIncludes', i->>'includes', 'fileFormats', '3MF', 'printingNotes', i->>'notes')),
    (select jsonb_agg(jsonb_build_object('url', photo || (i->>'code') || '-' || n || '.jpg', 'path', '', 'type', 'image', 'title', i->>'title', 'sort_order', n - 1) order by n)
      from generate_series(1, (i->>'photos')::int) n)
  from jsonb_array_elements(items) i
  cross join lateral (select jsonb_build_object('file', i->>'file', 'label', i->>'title', 'bytes', (i->>'bytes')::bigint, 'sha256', i->>'sha256',
      'storage_key', d.relative_path, 'drive_file_id', d.drive_file_id) entry
    from public.viae_drive_files d where d.business_id = b and d.relative_path like (i->>'code') || '/%' and d.size_bytes = (i->>'bytes')::bigint) f
  on conflict (business_id, catalogue_code) do update set title = excluded.title, category = excluded.category, design_count = excluded.design_count,
    preview_url = excluded.preview_url, source_metadata = excluded.source_metadata, source_present = true, digital_enabled = true, printed_enabled = false,
    digital_price_php = excluded.digital_price_php, website_status = 'published', internal_only = false,
    delivery_asset_metadata = excluded.delivery_asset_metadata, media_assets = excluded.media_assets, updated_at = now();
end $publish$;
