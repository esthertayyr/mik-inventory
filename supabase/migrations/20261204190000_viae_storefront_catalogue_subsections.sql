CREATE OR REPLACE VIEW public.viae_storefront_catalogue AS
 SELECT v.id,
    v.catalogue_code,
    v.title,
    v.category,
    v.design_count,
    v.preview_url,
    v.digital_enabled,
    v.printed_enabled,
    v.digital_price_php,
    v.printed_price_php,
    v.preparation_days,
    v.customer_details,
    v.media_assets,
    viae_usd_price(v.digital_price_php, d.digital_price_usd_override) AS digital_price_usd,
    viae_usd_price(v.printed_price_php, NULL::numeric) AS printed_price_usd,
    v.subsection
   FROM ( SELECT viae_design_catalogue.id,
            viae_design_catalogue.catalogue_code,
            COALESCE(NULLIF(viae_design_catalogue.display_title, ''::text), viae_design_catalogue.title) AS title,
            viae_design_catalogue.category,
            viae_design_catalogue.design_count,
            viae_design_catalogue.preview_url,
            viae_design_catalogue.digital_enabled,
            viae_design_catalogue.printed_enabled,
            viae_design_catalogue.digital_price_php,
            viae_design_catalogue.printed_price_php,
            viae_design_catalogue.preparation_days,
            jsonb_build_object('digitalIncludes', (viae_design_catalogue.delivery_asset_metadata -> 'customer_details'::text) ->> 'digitalIncludes'::text, 'printedIncludes', (viae_design_catalogue.delivery_asset_metadata -> 'customer_details'::text) ->> 'printedIncludes'::text, 'includedDesigns', (viae_design_catalogue.delivery_asset_metadata -> 'customer_details'::text) ->> 'includedDesigns'::text, 'fileFormats', (viae_design_catalogue.delivery_asset_metadata -> 'customer_details'::text) ->> 'fileFormats'::text, 'dimensions', (viae_design_catalogue.delivery_asset_metadata -> 'customer_details'::text) ->> 'dimensions'::text, 'printingNotes', (viae_design_catalogue.delivery_asset_metadata -> 'customer_details'::text) ->> 'printingNotes'::text) AS customer_details,
            CASE
                WHEN jsonb_typeof(viae_design_catalogue.media_assets) = 'array'::text THEN ( SELECT COALESCE(jsonb_agg(jsonb_build_object('url', asset.value ->> 'url'::text, 'type',
                        CASE
                            WHEN (asset.value ->> 'type'::text) = 'video'::text THEN 'video'::text
                            ELSE 'image'::text
                        END, 'title', NULLIF(asset.value ->> 'title'::text, ''::text), 'sort_order', COALESCE((asset.value ->> 'sort_order'::text)::integer, 0)) ORDER BY (COALESCE((asset.value ->> 'sort_order'::text)::integer, 0))), '[]'::jsonb) AS coalesce
                   FROM jsonb_array_elements(viae_design_catalogue.media_assets) asset(value)
                  WHERE (asset.value ->> 'url'::text) ~ '^https://'::text AND ((asset.value ->> 'type'::text) = ANY (ARRAY['image'::text, 'video'::text])))
                ELSE '[]'::jsonb
            END AS media_assets,
            viae_design_catalogue.source_metadata ->> 'subsection'::text AS subsection
           FROM viae_design_catalogue
          WHERE viae_design_catalogue.business_id = '3fe4c82d-a659-406b-b290-32d8a49f2bdf'::uuid AND viae_design_catalogue.website_status = 'published'::text AND viae_design_catalogue.source_present AND NOT viae_design_catalogue.internal_only) v
     JOIN viae_design_catalogue d ON d.id = v.id;
