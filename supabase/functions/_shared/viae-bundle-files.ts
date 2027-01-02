// Full Sets reuse component assets; an accepted order keeps its own file snapshot.
export async function resolveCatalogueBundle(admin, product, trail = []) {
  if (trail.includes(product.catalogue_code)) throw new Error('Circular bundle configuration. Contact VIAE.');
  const source = product.source_metadata || {};
  if (product.category !== 'Full Set' && !source.bundle_only) return {files: (source.master_files || []).map(file => ({...file, catalogue_id: product.id, catalogue_code: product.catalogue_code, product_title: product.display_title || product.title})), components: []};
  const codes = source.bundle_components;
  if (!Array.isArray(codes) || !codes.length || codes.length > 30) throw new Error('Bundle contents are unavailable. Contact VIAE.');
  const {data, error} = await admin.from('viae_design_catalogue').select('*').eq('business_id', product.business_id).in('catalogue_code', codes);
  if (error) throw new Error(error.message);
  const files = new Map(), components = [];
  for (const code of codes) {
    const child = data.find(row => row.catalogue_code === code);
    if (!child || !child.source_present || child.website_status === 'archived' || child.internal_only || !child.digital_enabled || !child.source_metadata?.private_master_ready) throw new Error('A bundle component is unavailable. Contact VIAE.');
    const resolved = await resolveCatalogueBundle(admin, child, [...trail, product.catalogue_code]);
    if (!resolved.files.length || resolved.files.some(file => !file.drive_file_id && !file.storage_key)) throw new Error('A bundle file is unavailable. Contact VIAE.');
    components.push({id: child.id, code, title: child.display_title || child.title});
    for (const file of resolved.files) files.set(file.drive_file_id || file.storage_key, file);
  }
  return {files: [...files.values()], components};
}
