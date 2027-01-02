// Runs the real edge functions against a local Postgres (PGlite) and stand-ins for Google, Gmail and PayPal.
// No network, real order or real email is used.
//   npm i --prefix <temp folder> @electric-sql/pglite
//   VIAE_PGLITE=<temp folder>/node_modules/@electric-sql/pglite/dist/index.js node scripts/test-viae-drive-delivery.mjs
// Optional: VIAE_ROWS=<JSON list of {id, code, title, metadata}> also resolves every real catalogue row.
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const { PGlite } = await import(pathToFileURL(process.env.VIAE_PGLITE).href);
const B = '3fe4c82d-a659-406b-b290-32d8a49f2bdf', URL_ = 'https://test.supabase.co';
const db = new PGlite();
// Column names come from the function code. The live claim function is not in the repo, so this one is a stand-in.
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table viae_design_catalogue(id uuid primary key default gen_random_uuid(), business_id uuid, catalogue_code text, title text, display_title text, category text, source_metadata jsonb, source_present boolean, internal_only boolean, website_status text, digital_enabled boolean, printed_enabled boolean, digital_price_php numeric, printed_price_php numeric, digital_price_usd_override numeric, design_count int, preview_url text, catalogue_origin text, delivery_asset_metadata jsonb, media_assets jsonb, updated_at timestamptz, unique(business_id, catalogue_code));
create table viae_drive_connections(business_id uuid primary key, google_email text, drive_folder_id text, encrypted_refresh_token text, connected_at timestamptz);
create table viae_gmail_connections(business_id uuid primary key, google_email text, encrypted_refresh_token text, last_error text, last_sent_at timestamptz);
create table viae_drive_files(business_id uuid, relative_path text, drive_file_id text, file_name text, mime_type text, size_bytes bigint, source_last_modified bigint, updated_at timestamptz default now(), primary key(business_id, relative_path));
create table viae_customer_downloads(id uuid primary key default gen_random_uuid(), business_id uuid, web_order_id uuid, token_hash text unique, relative_path text not null, file_name text, test_mode boolean, payment_verified boolean, expires_at timestamptz, download_limit int, used int not null default 0, revoked_at timestamptz);
create table viae_web_orders(id uuid primary key, business_id uuid, buyer_key_hash text, name text, email text, phone text, market text, currency text, amount numeric, php_per_usd numeric, items jsonb, method text, test_mode boolean, status text, checkout_consent jsonb, promo_id uuid, promo_code text, promo_discount numeric, subtotal numeric, quantity_discount numeric, promo_expires_at timestamptz, paypal_order_id text, capture_id text, bank_confirmed boolean, bank_confirmed_at timestamptz, payment_accepted_at timestamptz, evidence_source text, delivery jsonb, email_id text, email_error text, proof_submission_id uuid, receipt_review jsonb, receipt_reference text unique, created_at timestamptz default now());
create table viae_email_jobs(id uuid primary key default gen_random_uuid(), business_id uuid, kind text, reference_id uuid, status text not null default 'pending', attempts int not null default 0, last_error text, locked_until timestamptz, next_attempt_at timestamptz default now(), updated_at timestamptz default now(), unique(kind, reference_id));
create table viae_form_submissions(id uuid primary key, business_id uuid, form_type text, name text, email text, phone text, subject text, message text, details jsonb, email_notification_claimed_at timestamptz, email_notification_parts jsonb, launch_email_sent_at timestamptz, launch_email_attempts int, launch_signup_verified boolean, created_at timestamptz default now());
create table viae_commerce_settings(business_id uuid primary key, international_pricing jsonb);
create table viae_sandbox_sessions(token_hash text, expires_at timestamptz);
create table viae_sandbox_orders(id uuid primary key, paypal_order_id text, currency text, amount numeric, items jsonb, status text, capture_id text, paid_at timestamptz, delivery jsonb, email_id text, email_error text, created_at timestamptz default now());
create table viae_paypal_webhook_events(id text primary key, event_type text, processed_at timestamptz, last_error text);
create table business_memberships(business_id uuid, user_id uuid, role text);
create table shop_staff_accounts(business_id uuid, user_id uuid, active boolean, permissions jsonb);
create table sales(order_id uuid unique);
create function claim_viae_customer_download(p_hash text) returns table(relative_path text, file_name text) language sql as $$
 update viae_customer_downloads d set used = used + 1 where token_hash = p_hash and revoked_at is null and payment_verified and expires_at > now() and used < download_limit returning d.relative_path, d.file_name $$;
create function claim_viae_email_jobs() returns setof viae_email_jobs language sql as $$
 update viae_email_jobs set status = 'processing', attempts = attempts + 1, locked_until = now() + interval '5 minutes' where status in ('pending','retry') and next_attempt_at <= now() and attempts < 5 returning * $$;
create function record_viae_web_sale(p_order uuid) returns void language sql as $$ insert into sales values(p_order) on conflict do nothing $$;
create function create_viae_promoted_web_order(p_order jsonb, p_code text default null) returns viae_web_orders language plpgsql as $$
declare o viae_web_orders; begin insert into viae_web_orders select (jsonb_populate_record(null::viae_web_orders, p_order || jsonb_build_object('created_at', now(), 'delivery_revision', 0, 'delivery_log', '[]'::jsonb))).* returning * into o; return o; end $$;
`);
// Migration applied twice to prove it can be rerun.
const migration = readFileSync(new URL('../supabase/migrations/20270102150000_viae_drive_customer_delivery.sql', import.meta.url), 'utf8');
await db.exec(migration); await db.exec(migration);

// --- supabase-js stand-in backed by that database ---
const bucket = new Map(); // stored copies: key -> bytes
const q = async (sql, params = []) => { try { return { data: (await db.query(sql, params)).rows, error: null }; } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; } };
class Query {
  constructor(t) { this.t = t; this.w = []; this.p = []; this.op = 'select'; }
  select(c) { this.ret = true; return this; } order() { return this; } limit(n) { this.n = n; return this; }
  cond(c, o, v) { this.p.push(v === null ? null : typeof v === 'object' ? JSON.stringify(v) : String(v)); this.w.push(`t.${c} ${o} ($${this.p.length}::text::${Query.types[this.t][c]})`); return this; }
  eq(c, v) { return this.cond(c, '=', v); } neq(c, v) { return this.cond(c, '<>', v); } gt(c, v) { return this.cond(c, '>', v); } lt(c, v) { return this.cond(c, '<', v); } gte(c, v) { return this.cond(c, '>=', v); }
  in(c, v) { this.w.push(v.length ? `t.${c}::text in (${v.map(x => { this.p.push(String(x)); return '$' + this.p.length; })})` : 'false'); return this; }
  insert(v) { this.op = 'insert'; this.v = v; return this; } upsert(v, o = {}) { this.op = 'upsert'; this.v = v; this.o = o; return this; } update(v) { this.op = 'update'; this.v = v; return this; }
  single() { this.one = 1; return this; } maybeSingle() { this.one = 2; return this; }
  async run() {
    const where = this.w.length ? ' where ' + this.w.join(' and ') : ''; let r;
    if (this.op === 'select') r = await q(`select to_jsonb(t) j from ${this.t} t${where}${this.n ? ' limit ' + this.n : ''}`, this.p);
    else {
      const cols = Object.keys(this.v); this.p.push(JSON.stringify(this.v)); const rec = `jsonb_populate_record(null::${this.t}, $${this.p.length}::text::jsonb)`;
      const missing = cols.find(c => !Query.types[this.t][c]); if (missing) return { data: null, error: { message: `column ${missing} does not exist in ${this.t}` } };
      if (this.op === 'update') r = await q(`update ${this.t} t set ${cols.map(c => `${c} = (${rec}).${c}`)}${where} returning to_jsonb(t) j`, this.p);
      else { const key = this.o?.onConflict || { viae_drive_files: 'business_id,relative_path' }[this.t] || 'id';
        r = await q(`insert into ${this.t} as t (${cols}) select ${cols.map(c => 'r.' + c)} from ${rec} r${this.op === 'upsert' ? ` on conflict (${key}) do ${this.o?.ignoreDuplicates ? 'nothing' : 'update set ' + cols.map(c => `${c} = excluded.${c}`)}` : ''} returning to_jsonb(t) j`, this.p); }
    }
    if (r.error) return r;
    const rows = r.data.map(x => x.j);
    if (this.one) return rows.length === 1 ? { data: rows[0], error: null } : rows.length || this.one === 1 ? { data: null, error: { message: 'Expected one row' } } : { data: null, error: null };
    return { data: rows, error: null };
  }
  is(c, v) { assert.equal(v, null); this.w.push(`t.${c} is null`); return this; }
  then(a, b) { return this.run().then(a, b); }
}
Query.types = {};
for (const c of (await db.query(`select table_name t, column_name c, udt_name u from information_schema.columns where table_schema='public'`)).rows) (Query.types[c.t] ||= {})[c.c] = c.u;
const users = { 'owner-token': '11111111-1111-4111-8111-111111111111', 'sales-token': '22222222-2222-4222-8222-222222222222', 'stranger-token': '33333333-3333-4333-8333-333333333333' };
const keyText = Buffer.alloc(32, 7).toString('base64url');
const config = { client_id: 'x', client_secret: 'y', access: 'sandbox-access', enabled: true, webhook_id: 'hook', receipt_key: 'k' };
const constants = { viae_google_drive_encryption_key: keyText, viae_email_worker_key: 'worker', viae_live_checkout_config: config, viae_sandbox_credentials: config };
globalThis.__createClient = (_u, _k, o) => ({
  from: t => new Query(t),
  async rpc(name, a = {}) {
    if (name === 'viae_usd_price') return { data: a.p_override ?? Math.ceil(Number(a.p_php) / 58), error: null }; // stand-in: the live price function is not in the repo
    if (name in constants) return { data: constants[name], error: null };
    if (name === 'has_shop_permission') return { data: ['Bearer owner-token', 'Bearer sales-token'].includes(o?.global?.headers?.Authorization), error: null };
    const keys = Object.keys(a), vals = keys.map(k => a[k] !== null && typeof a[k] === 'object' ? JSON.stringify(a[k]) : a[k]);
    const r = await q(`select to_jsonb(f) j from ${name}(${keys.map((k, i) => `${k} => $${i + 1}`)}) f`, vals); if (r.error) return r;
    const rows = r.data.map(x => x.j); return { data: name.startsWith('claim_') ? rows : rows[0], error: null };
  },
  auth: { getUser: async t => users[t] ? { data: { user: { id: users[t] } }, error: null } : { data: {}, error: { message: 'bad' } } },
  storage: { from: () => ({ createSignedUrl: async key => bucket.has(key) ? { data: { signedUrl: `${URL_}/signed/${encodeURIComponent(key)}` }, error: null } : { data: null, error: { message: 'Object not found' } } }) },
});

// --- Google Drive, Gmail, PayPal and website stand-ins ---
const drive = new Map(); // id -> { body, size, trashed }
const mails = [], handlers = {}; let driveDown = false, gmailDown = 0, paid = {}, seq = 0, sharingCalls = 0;
const receiptCalls = []; let receiptReview = { accepted: false, issues: ['unreadable'] };
globalThis.fetch = async (input, init = {}) => {
  const url = String(input), J = (v, s = 200) => Response.json(v, { status: s });
  if (url.startsWith(`${URL_}/functions/v1/`)) { const name = new URL(url).pathname.split('/').pop(); return name in handlers ? handlers[name](new Request(url, init)) : J({ sent: true }); }
  if (url.startsWith(`${URL_}/signed/`)) return new Response(bucket.get(decodeURIComponent(url.split('/signed/')[1])));
  if (url.startsWith('https://oauth2.googleapis.com/')) return J({ access_token: 'google' });
  if (url.startsWith('https://www.googleapis.com/drive/')) {
    if (/permissions/.test(url) || (init.method && init.method !== 'GET')) sharingCalls++;
    if (driveDown) return J({}, 503);
    const u = new URL(url), id = u.pathname.split('/files/')[1];
    if (!id) return J({ files: [...drive].map(([id, f]) => ({ id, size: String(f.size), trashed: !!f.trashed })) });
    const f = drive.get(decodeURIComponent(id)); if (!f) return J({}, 404);
    return u.searchParams.get('alt') ? new Response(f.body, { headers: { 'content-length': String(f.body.length) } }) : J({ id, size: String(f.size), trashed: !!f.trashed });
  }
  if (url.startsWith('https://gmail.googleapis.com/')) { if (gmailDown > 0) { gmailDown--; return J({ error: { message: 'Gmail is down' } }, 500); } mails.push(init.body); return J({ id: 'mail-' + mails.length }); }
  if (url.includes('verify-webhook-signature')) return J({ verification_status: JSON.parse(init.body).transmission_sig === 'good' ? 'SUCCESS' : 'FAILURE' });
  if (url.includes('paypal.com/v1/oauth2')) return J({ access_token: 'pp' });
  if (url.includes('paypal.com/v2/checkout/orders')) {
    const id = url.split('/orders/')[1]?.split('/')[0];
    if (!id) { const unit = JSON.parse(init.body).purchase_units[0], n = 'PP' + ++seq; paid[n] = { id: n, status: 'CREATED', purchase_units: [{ ...unit }] }; return J({ id: n, links: [] }); }
    const o = paid[id];
    if (url.endsWith('/capture') && o.approved) { o.status = 'COMPLETED'; o.purchase_units[0].payments = { captures: [{ id: 'CAP' + id, status: 'COMPLETED', amount: o.purchase_units[0].amount }] }; }
    return J(o);
  }
  if (url === 'https://viaeph.com/api/receipt-check') { receiptCalls.push(JSON.parse(init.body)); return J(receiptReview); }
  if (url.startsWith('https://viaeph.com/viae-studio/')) return new Response('TERMS ' + url.split('/').pop());
  throw new Error('Unexpected request: ' + url);
};
globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: 'service', SUPABASE_ANON_KEY: 'anon', GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 's' })[k] }, serve: h => { globalThis.__handler = h; } };
registerHooks({ resolve: (s, c, next) => s.startsWith('jsr:') ? { url: 'data:text/javascript,', shortCircuit: true } : s.startsWith('npm:') ? { url: 'data:text/javascript,export const createClient=globalThis.__createClient;', shortCircuit: true } : next(s, c) });
for (const name of ['viae-web-checkout', 'viae-sandbox-checkout', 'viae-customer-download', 'viae-drive-connector', 'viae-drive-download', 'viae-email-worker', 'viae-paypal-webhook', 'notify-viae-enquiry']) { await import(`../supabase/functions/${name}/index.ts`); handlers[name] = globalThis.__handler; }
console.error = () => {};

// --- fixtures ---
const { seal } = await import('../supabase/functions/_shared/viae-email.ts');
const admin = globalThis.__createClient();
const must = r => { assert.equal(r.error, null, r.error?.message); return r.data; };
for (const t of ['viae_drive_connections', 'viae_gmail_connections']) must(await admin.from(t).insert({ business_id: B, google_email: 'viaeph@gmail.com', encrypted_refresh_token: await seal('refresh', keyText) }));
must(await admin.from('viae_commerce_settings').insert({ business_id: B, international_pricing: { php_per_usd: 58 } }));
must(await admin.from('business_memberships').insert({ business_id: B, user_id: users['owner-token'], role: 'owner' }));
must(await admin.from('shop_staff_accounts').insert({ business_id: B, user_id: users['sales-token'], active: true }));
const asset = (code, n = 1, id = `drive-${code}-${n}`) => { const body = `contents of ${code} ${n}`; drive.set(id, { body, size: body.length }); return { file: `09_Ordered_Catalogue/${code}/${code} - part ${n}.3mf`, label: `Part ${n}`, bytes: body.length, sha256: `sha-${code}-${n}`, storage_key: `OLD${code}/parts/${n}.3mf`, drive_file_id: id }; };
const add = async (code, category, files, extra = {}) => { for (const f of files) if (f.drive_file_id) must(await admin.from('viae_drive_files').upsert({ business_id: B, relative_path: f.file, drive_file_id: f.drive_file_id, file_name: f.file.split('/').pop(), size_bytes: f.bytes })); return must(await admin.from('viae_design_catalogue').insert({ business_id: B, catalogue_code: code, title: `${code} title`, category, source_metadata: { private_master_ready: files.length > 0, master_files: files, ...extra }, source_present: true, internal_only: false, website_status: 'published', digital_enabled: true, printed_enabled: false, digital_price_php: 500 }).select().single()); };
const c1 = asset('C001'), shared = asset('C002'), multi = [1, 2, 3].map(n => asset('K001', n));
const single = await add('C001', 'Charms', [c1]); await add('C002', 'Charms', [shared]); const k001 = await add('K001', 'Keycaps', multi);
await add('C003', 'Charms', [{ ...shared, storage_key: 'another-copy.3mf' }]); // same Drive file, different stored copy
const fullSet = await add('SET001', 'Full Set', [c1, shared, ...multi], { bundle_only: true, bundle_components: ['C001', 'K001', 'C002', 'C003'] });
await add('G007', 'Generator', [], { purchase_fulfilment: 'member_licence_activation' });

const call = async (name, body, headers = {}) => { const r = await handlers[name](new Request(`${URL_}/functions/v1/${name}`, { method: 'POST', headers, body: JSON.stringify(body) })); return { ...(await r.json()), status: r.status }; };
const checkout = (body, headers) => call('viae-web-checkout', body, headers);
const buyerKey = 'a'.repeat(64);
const prepare = async (codes, method = 'PayPal', market = 'PH') => { const id = crypto.randomUUID(); const r = await checkout({ action: 'prepare', id, buyerKey, name: 'Test Buyer', email: 'buyer@outlook.com', emailConfirmed: true, termsAccepted: true, market, paymentMethod: method, items: codes.map(code => ({ code, format: 'digital', quantity: 1, driveUrl: 'https://drive.google.com/evil', files: [{ drive_file_id: 'evil' }] })) }); assert.equal(r.status, 200, r.error); return { id, ...r }; };
const pay = async id => { const o = await checkout({ action: 'create', orderId: id, buyerKey }); paid[o.id].approved = true; const r = await checkout({ action: 'capture', orderId: id, buyerKey }); assert.equal(r.paid, true, r.error); return r; };
const work = () => call('viae-email-worker', {}, { 'x-viae-worker': 'worker' });
const due = () => db.query(`update viae_email_jobs set next_attempt_at = now(), locked_until = null`);
const order = async id => must(await admin.from('viae_web_orders').select('*').eq('id', id).single());
const body = mail => mail.split(/\r\n--[^\r\n]+/).filter(p => /base64/.test(p) && !/multipart/.test(p.split('\r\n\r\n')[0])).map(p => ({ head: p.split('\r\n\r\n')[0], text: Buffer.from(p.split('\r\n\r\n')[1], 'base64').toString() }));
const links = mail => [...body(mail)[0].text.matchAll(/https:\/\/viaeph\.com\/download#([a-f0-9]{64})/g)].map(m => m[1]);
const get = (token, extra = '', headers = {}) => handlers['viae-customer-download'](new Request(`${URL_}/functions/v1/viae-customer-download?token=${token}${extra}`, { headers }));
const open = async token => { const r = await get(token); return { status: r.status, text: await r.text(), name: r.headers.get('content-disposition') }; };

let passed = 0; const test = async (name, fn) => { try { await fn(); passed++; console.log('PASS', name); } catch (e) { console.log('FAIL', name, '\n', e.stack); process.exitCode = 1; } };

let first;
await test('live quote endpoint remains a dry run with no saved order', async () => {
  const id=crypto.randomUUID();const r=await checkout({action:'quote',id,buyerKey,name:'Quote test',email:'buyer@outlook.com',emailConfirmed:true,termsAccepted:true,market:'PH',items:[{code:'C001',format:'digital',quantity:1}]});
  assert.equal(r.status,200,r.error);assert.equal(r.status==='quote',false);assert.ok(r.amount>0);assert.equal((await db.query('select count(*)::int as n from viae_web_orders where id=$1',[id])).rows[0].n,0);
});
await test('one file: nothing is sent before PayPal confirms; then one link, receipt and terms', async () => {
  const o = await prepare(['C001']); first = o.id;
  const pp = await checkout({ action: 'create', orderId: o.id, buyerKey });
  const early = await checkout({ action: 'capture', orderId: o.id, buyerKey }); assert.equal(early.status, 409); // browser says paid, PayPal does not
  assert.equal((await checkout({ action: 'delivery', orderId: o.id }, { 'x-viae-worker': 'worker' })).status, 409);
  assert.equal((await work()).processed, 0); assert.equal(mails.length, 0);
  paid[pp.id].approved = true; await checkout({ action: 'capture', orderId: o.id, buyerKey });
  assert.equal((await work()).sent, 1); assert.equal(mails.length, 1);
  const parts = body(mails[0]), text = parts[0].text;
  assert.match(mails[0], /To: buyer@outlook\.com/); assert.match(text, /C001 title/); assert.match(text, /TOTAL AMOUNT PAID: PHP 500\.00/); assert.match(text, /facebook\.com\/viae\.ph/);
  assert.deepEqual(parts.slice(2).map(p => p.head.match(/filename="([^"]+)"/)[1]), ['VIAE-Purchase-Terms-v1.1.md']); // terms only, no design file
  assert.doesNotMatch(text + parts[1].text, /drive\.google|evil/);
  const tokens = links(mails[0]); assert.equal(tokens.length, 1);
  const file = await open(tokens[0]); assert.equal(file.status, 200); assert.equal(file.text, 'contents of C001 1'); assert.match(file.name, /C001 - part 1\.3mf/);
});
await test('several files: each purchased file has its own working link', async () => {
  const o = await prepare(['K001', 'C002']); await pay(o.id); await work();
  const got = []; for (const t of links(mails.at(-1))) got.push((await open(t)).text);
  assert.deepEqual(got.sort(), ['contents of C002 1', 'contents of K001 1', 'contents of K001 2', 'contents of K001 3']);
});
await test('Full Set: every component once, matched by Drive ID, one price, nothing copied', async () => {
  const before = drive.size, o = await prepare(['SET001']); assert.equal(Number(o.amount), 500); await pay(o.id); await work();
  const got = []; for (const t of links(mails.at(-1))) got.push((await open(t)).text);
  assert.equal(got.length, 5); assert.equal(new Set(got).size, 5); assert.match(body(mails.at(-1))[0].text, /Included: K001 title/);
  assert.equal(drive.size, before); assert.equal(bucket.size, 0);
});
await test('Full Set bought with one of its parts does not repeat the shared file', async () => {
  const o = await prepare(['SET001', 'C001']); await pay(o.id); await work(); assert.equal(links(mails.at(-1)).length, 5);
});
await test('failed email: retry sends once with the same links and records one sale', async () => {
  const o = await prepare(['C001']); await pay(o.id); const n = mails.length; gmailDown = 2;
  assert.equal((await work()).failed, 1); const made = (await order(o.id)).delivery; await due();
  assert.equal((await work()).failed, 1); await due(); assert.equal((await work()).sent, 1); await due(); await work();
  assert.equal(mails.length, n + 1); assert.deepEqual((await order(o.id)).delivery, made);
  await checkout({ action: 'capture', orderId: o.id, buyerKey }); await work(); assert.equal(mails.length, n + 1);
  assert.equal(must(await admin.from('viae_customer_downloads').select('*').eq('web_order_id', o.id)).length, 1);
  assert.equal(must(await admin.from('sales').select('*').eq('order_id', o.id)).length, 1);
});
await test('interrupted delivery: links are reused, not duplicated', async () => {
  const o = await prepare(['K001']); await pay(o.id); const d = { action: 'delivery', orderId: o.id }, w = { 'x-viae-worker': 'worker' }; gmailDown = 1;
  await checkout(d, w); await db.query(`update viae_web_orders set delivery = null where id = '${o.id}'`); await checkout(d, w);
  assert.equal(must(await admin.from('viae_customer_downloads').select('*').eq('web_order_id', o.id)).length, 3); await work();
});
await test('link limits: preview is free, one download only even when pressed twice at once, expiry, bad tokens', async () => {
  const o = await prepare(['C001']); await pay(o.id); await work(); const [t] = links(mails.at(-1));
  for (let i = 0; i < 8; i++) { const r = await get(t, '&info=1'); assert.equal(r.status, 200); assert.equal((await r.json()).limit, 1); }
  assert.match(body(mails.at(-1))[0].text, /Each link works once, within 7 days/);
  assert.deepEqual((await Promise.all([open(t), open(t), open(t)])).map(r => r.status).sort(), [200, 403, 403]);
  assert.equal((await open(t)).status, 403);
  const page = await get(t, '', { accept: 'text/html' }); assert.equal(page.status, 303); assert.equal(page.headers.get('location'), 'https://viaeph.com/download#ended');
  assert.equal((await open('f'.repeat(64))).status, 403); assert.equal((await open('nope')).status, 403);
  const e = await prepare(['C001']); await pay(e.id); await work(); const [x] = links(mails.at(-1));
  const g = must(await admin.from('viae_customer_downloads').select('*').eq('web_order_id', e.id).single()); const days = (new Date(g.expires_at) - Date.now()) / 864e5; assert.ok(days > 6.9 && days <= 7);
  await db.query(`update viae_customer_downloads set expires_at = now() - interval '1 second' where web_order_id = '${e.id}'`); assert.equal((await open(x)).status, 403);
});
await test('Drive outage: no download is counted; email waits, then sends', async () => {
  const o = await prepare(['C001']); await pay(o.id); await work(); const [t] = links(mails.at(-1)); driveDown = true;
  assert.equal((await open(t)).status, 503); driveDown = false;
  assert.equal(must(await admin.from('viae_customer_downloads').select('*').eq('web_order_id', o.id).single()).used, 0);
  const p = await prepare(['C002']); await pay(p.id); driveDown = true; const n = mails.length; assert.equal((await work()).failed, 1); assert.equal(mails.length, n);
  driveDown = false; await due(); assert.equal((await work()).sent, 1);
});
await test('trashed or missing Drive file stops the email with a clear reason', async () => {
  const o = await prepare(['C002']); await pay(o.id); drive.get('drive-C002-1').trashed = true; await work();
  assert.match(must(await admin.from('viae_email_jobs').select('*').eq('reference_id', o.id).single()).last_error, /C002 - part 1\.3mf: .*trash/);
  drive.get('drive-C002-1').trashed = false; await due(); assert.equal((await work()).sent, 1);
});
await test('resend: sales staff only, old links stop, new links work, double press sends once', async () => {
  const old = links(mails[0])[0], r = { action: 'resend_files', orderId: first, revision: 0 };
  assert.equal((await checkout(r)).status, 401); assert.equal((await checkout(r, { authorization: 'Bearer stranger-token' })).status, 403);
  const n = mails.length, two = await Promise.all([checkout(r, { authorization: 'Bearer sales-token' }), checkout(r, { authorization: 'Bearer sales-token' })]);
  assert.deepEqual(two.map(x => x.status).sort(), [200, 409]); await work(); await due(); await work(); assert.equal(mails.length, n + 1);
  assert.equal((await open(old)).status, 403); const [fresh] = links(mails.at(-1)); assert.notEqual(fresh, old); assert.equal((await open(fresh)).status, 200);
  const o = await order(first); assert.equal(o.delivery_revision, 1); assert.equal(o.delivery_log[0].by, users['sales-token']);
  assert.equal(must(await admin.from('sales').select('*').eq('order_id', first)).length, 1);
});
await test('resend refused before payment', async () => {
  const o = await prepare(['C001']); const r = await checkout({ action: 'resend_files', orderId: o.id, revision: 0 }, { authorization: 'Bearer owner-token' }); assert.equal(r.status, 409); assert.match(r.error, /not been accepted/);
});
await test('refund: links stop and cannot be resent; unsigned webhook ignored', async () => {
  const o = await prepare(['C001']); await pay(o.id); await work(); const [t] = links(mails.at(-1)), cap = (await order(o.id)).capture_id;
  const event = id => JSON.stringify({ id, event_type: 'PAYMENT.CAPTURE.REFUNDED', resource: { id: 'R', supplementary_data: { related_ids: { capture_id: cap } } } });
  const hook = (sig, id) => handlers['viae-paypal-webhook'](new Request(URL_, { method: 'POST', headers: { 'paypal-transmission-sig': sig }, body: event(id) }));
  assert.equal((await hook('bad', 'E1')).status, 401); assert.equal((await open(t)).status, 200);
  assert.equal((await hook('good', 'E2')).status, 200); assert.equal((await open(t)).status, 403);
  assert.equal((await checkout({ action: 'resend_files', orderId: o.id, revision: 0 }, { authorization: 'Bearer owner-token' })).status, 409);
});
await test('Maya review flow: no files until staff confirm', async () => {
  const o = await prepare(['C001'], 'Maya'); const confirm = () => checkout({ action: 'confirm_maya', orderId: o.id }, { authorization: 'Bearer sales-token' });
  assert.equal((await confirm()).status, 409); await db.query(`update viae_web_orders set status = 'proof_review' where id = '${o.id}'`);
  const n = mails.length; await work(); assert.equal(mails.length, n); assert.equal((await confirm()).status, 200); await work(); assert.equal(links(mails.at(-1)).length, 1); assert.equal(mails.length, n + 1);
});
// Uploads a receipt the way the website does, then asks checkout to review it.
const sendReceipt = async (o, { orderId = o.id, ...extra } = {}) => {
  const submission = crypto.randomUUID(), path = `${B}/${submission}/${crypto.randomUUID()}.png`; bucket.set(path, 'image');
  must(await admin.from('viae_form_submissions').insert({ id: submission, business_id: B, email: 'buyer@outlook.com', details: { source: 'paypal_payment_proof', orderRequestId: orderId, attachments: [{ storage_path: path }] } }));
  return checkout({ action: 'proof', orderId: o.id, buyerKey, submissionId: submission, ...extra });
};
const staffConfirm = (o, token = 'sales-token', action = 'confirm_payment') => checkout({ action, orderId: o.id }, { authorization: `Bearer ${token}` });
await test('PayPal QR receipt, PHP and USD: no files until staff confirm, then one email and one sale', async () => {
  for (const [market, currency] of [['PH', 'PHP'], ['INT', 'USD']]) {
    receiptReview = { accepted: true, reference: 'REF-' + market }; // a good receipt still waits while automatic acceptance is off
    const o = await prepare(['C001'], 'PayPal', market), n = mails.length;
    assert.equal((await staffConfirm(o)).status, 409); // no receipt yet
    const sent = await sendReceipt(o); assert.equal(sent.status, 200, sent.error); assert.equal(sent.status && sent.paid, false); assert.equal((await order(o.id)).status, 'proof_review');
    const call = receiptCalls.at(-1); assert.equal(call.method, 'PayPal'); assert.equal(call.currency, currency); assert.equal(Number(call.amount), Number((await order(o.id)).amount));
    await work(); assert.equal(mails.length, n);
    assert.equal((await staffConfirm(o, 'stranger-token')).status, 403); assert.equal((await staffConfirm(o)).status, 200); assert.equal((await staffConfirm(o)).status, 200);
    await work(); assert.equal(mails.length, n + 1); assert.equal((await open(links(mails.at(-1))[0])).status, 200);
    assert.equal((await order(o.id)).evidence_source, 'paypal_manual_confirmation');
    assert.equal((await db.query(`select count(*)::int n from sales where order_id = '${o.id}'`)).rows[0].n, 1);
    assert.equal((await sendReceipt(o)).status, 409); // already accepted
  }
});
await test('PayPal and Maya automatic acceptance are separate switches; failed checks and reused receipts release nothing', async () => {
  const n = mails.length; receiptReview = { accepted: true, reference: 'REF-AUTO' };
  config.maya_auto_accept = true; const a = await prepare(['C001']); await sendReceipt(a); assert.equal((await order(a.id)).status, 'proof_review');
  const reused = await prepare(['C001']); assert.equal((await sendReceipt(reused)).status, 409); assert.equal((await order(reused.id)).payment_accepted_at, null);
  config.maya_auto_accept = false; config.paypal_auto_accept = true;
  receiptReview = { accepted: true, reference: 'REF-MAYA' }; const maya = await prepare(['C001'], 'Maya'); await sendReceipt(maya); assert.equal((await order(maya.id)).status, 'proof_review'); assert.equal(receiptCalls.at(-1).method, 'Maya');
  receiptReview = { accepted: false, issues: ['amount_mismatch'] }; const bad = await prepare(['C001']); await sendReceipt(bad); assert.equal((await order(bad.id)).status, 'proof_review');
  await work(); assert.equal(mails.length, n);
  receiptReview = { accepted: true, reference: 'REF-GOOD' }; const good = await prepare(['C001']); await sendReceipt(good); assert.equal((await order(good.id)).status, 'receipt_accepted'); await work(); assert.equal(mails.length, n + 1);
  delete config.paypal_auto_accept; delete config.maya_auto_accept;
});
await test('receipts for another order, another buyer or a quote order are refused', async () => {
  const o = await prepare(['C001']), other = await prepare(['C001']);
  assert.equal((await sendReceipt(o, { orderId: other.id })).status, 400); assert.equal((await sendReceipt(o, { buyerKey: 'f'.repeat(64) })).status, 403);
  assert.equal((await sendReceipt(await prepare(['G007']))).status, 409); assert.equal((await order(o.id)).status, 'awaiting_payment');
});
await test('display items: publishing stops if a file is missing, then all 17 publish and deliver from Drive', async () => {
  const sql = readFileSync(new URL('./release/publish-viae-display-set.sql', import.meta.url), 'utf8'), list = JSON.parse(sql.split('$items$')[1]);
  const before = JSON.stringify((await db.query(`select * from viae_design_catalogue order by catalogue_code`)).rows);
  const sync = async i => { const name = i.file.split('/').pop(), id = 'drive-' + i.code; drive.set(id, { body: 'contents of ' + i.code, size: i.bytes }); must(await admin.from('viae_drive_files').upsert({ business_id: B, relative_path: `${i.code}/parts/1-${name}`, drive_file_id: id, file_name: name, size_bytes: i.bytes })); };
  for (const i of list.slice(0, 16)) await sync(i);
  await assert.rejects(db.exec(sql), /DS017/); assert.equal((await db.query(`select count(*)::int n from viae_design_catalogue where category = 'Display Set'`)).rows[0].n, 0);
  await sync(list[16]); await db.exec(sql); await db.exec(sql); // safe to rerun
  const rows = (await db.query(`select * from viae_design_catalogue where category = 'Display Set' order by catalogue_code`)).rows;
  assert.equal(rows.length, 17); assert.equal(rows.reduce((sum, row) => sum + Number(row.digital_price_php), 0), 6350);
  assert.equal(JSON.stringify((await db.query(`select * from viae_design_catalogue where category <> 'Display Set' order by catalogue_code`)).rows), before);
  const o = await prepare(['DS001', 'DS017']); assert.equal(o.manual, false); receiptReview = { accepted: false }; await sendReceipt(o); await staffConfirm(o); await work();
  const got = []; for (const t of links(mails.at(-1))) got.push(await open(t)); assert.deepEqual(got.map(g => g.text).sort(), ['contents of DS001', 'contents of DS017']); assert.match(got[0].name, /filename="DS001 - Folding Case\.3mf"/);
  const audit = await call('viae-drive-connector', { action: 'audit' }, { authorization: 'Bearer owner-token' }); assert.deepEqual((audit.issues || []).filter(x => x.code.startsWith('DS')), [], JSON.stringify(audit).slice(0, 300)); assert.ok(audit.files >= 17);
});
await test('payment proof emails name the right payment method', async () => {
  must(await admin.from('viae_form_submissions').select('*').limit(1));
  for (const [source, subject] of [['paypal_payment_proof', 'PayPal payment proof'], ['maya_payment_proof', 'Maya payment proof'], ['contact', 'New enquiry']]) {
    const id = crypto.randomUUID(), n = mails.length; must(await admin.from('viae_form_submissions').insert({ id, business_id: B, name: 'Test Buyer', email: 'buyer@outlook.com', message: 'Hello', details: { source } }));
    const r = await call('notify-viae-enquiry', { submissionId: id }); assert.equal(r.sent, true, r.error); assert.equal(mails.length, n + 1); assert.ok(mails.at(-1).includes(subject) || mails.at(-1).includes(Buffer.from('[VIAE] ' + subject).toString('base64').slice(0, 20)), mails.at(-1).slice(0, 300));
  }
});
await test('historical order: old link still reads its stored copy; resend uses Drive only on a checksum match', async () => {
  bucket.set('C900/old.3mf', 'stored original'); bucket.set('OLDC001/parts/1.3mf', 'stored C001');
  const id = crypto.randomUUID(), t = 'b'.repeat(64), hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))).toString('hex');
  must(await admin.from('viae_form_submissions').insert({ id, business_id: B, details: {} }));
  must(await admin.from('viae_web_orders').insert({ id, business_id: B, name: 'Past Buyer', email: 'past@yahoo.com', currency: 'PHP', amount: 900, method: 'Maya', test_mode: false, status: 'delivered', payment_accepted_at: new Date().toISOString(), email_id: 'old', checkout_consent: {}, items: [
    { id: single.id, code: 'C777', title: 'Renumbered', quantity: 1, format: 'digital', files: [{ file: 'old/C777.3mf', sha256: 'sha-C001-1', storage_key: 'OLDC001/parts/1.3mf' }] },
    { id: k001.id, code: 'K900', title: 'Changed since', quantity: 1, format: 'digital', files: [{ file: 'old/K900.3mf', sha256: 'sha-older-version', storage_key: 'C900/old.3mf' }] }] }));
  must(await admin.from('viae_customer_downloads').insert({ business_id: B, web_order_id: id, token_hash: hash, relative_path: 'C900/old.3mf', file_name: 'K900.3mf', payment_verified: true, expires_at: new Date(Date.now() + 864e5).toISOString(), download_limit: 20 }));
  assert.equal((await open(t)).text, 'stored original');
  assert.equal((await checkout({ action: 'resend_files', orderId: id, revision: 0 }, { authorization: 'Bearer owner-token' })).status, 200); assert.equal((await work()).sent, 1);
  const got = []; for (const l of links(mails.at(-1))) got.push((await open(l)).text); assert.deepEqual(got, ['contents of C001 1', 'stored original']);
});
await test('G007 stays a manual licence order and no generator file is created', async () => {
  const o = await prepare(['G007']); assert.equal(o.manual, true); assert.deepEqual((await order(o.id)).items[0].files, []);
});
await test('licensed generator with an HTML file: buyer gets that file through a private link', async () => {
  const g = { ...asset('G002'), file: 'generators/G002 - Phone Grip Generator.html' }; await add('G002', 'Generator', [g], { purchase_fulfilment: 'member_licence_activation' });
  const o = await prepare(['G002']); assert.equal(o.manual, false); await pay(o.id); await work(); const t = links(mails.at(-1)); assert.equal(t.length, 1);
  const f = await open(t[0]); assert.equal(f.status, 200); assert.match(f.name, /^attachment; filename="G002 - Phone Grip Generator\.html"/);
});
await test('MIK buttons: found by catalogue record ID, grouped for Full Sets, problems explained', async () => {
  const files = (id, t = 'sales-token') => call('viae-drive-connector', { action: 'catalogue_files', catalogueId: id }, { authorization: `Bearer ${t}` });
  assert.equal((await files(single.id, 'stranger-token')).status, 403);
  const one = (await files(single.id)).files; assert.equal(one.length, 1); assert.equal(one[0].url, 'https://drive.google.com/file/d/drive-C001-1/view'); assert.equal(one[0].problem, null);
  const set = (await files(fullSet.id)).files; assert.equal(set.length, 5); assert.deepEqual([...new Set(set.map(f => f.productCode))].sort(), ['C001', 'C003', 'K001']);
  const f = drive.get('drive-C001-1'); f.trashed = true; assert.match((await files(single.id)).files[0].problem, /trash/); f.trashed = false;
  f.size++; assert.match((await files(single.id)).files[0].problem, /differs/); f.size--;
  drive.delete('drive-C001-1'); assert.match((await files(single.id)).files[0].problem, /cannot open/); drive.set('drive-C001-1', f);
  const noId = await add('C050', 'Charms', [{ file: 'x/C050.3mf', storage_key: 's' }]); const miss = (await files(noId.id)).files[0]; assert.equal(miss.url, null); assert.match(miss.problem, /no Google Drive link/);
  const wrong = await add('C051', 'Charms', []); must(await admin.from('viae_design_catalogue').update({ source_metadata: { private_master_ready: true, master_files: [{ ...c1, file: 'x/C051.3mf', storage_key: 'x' }] } }).eq('id', wrong.id)); assert.match((await files(wrong.id)).files[0].problem, /different catalogue file/);
  const a = await call('viae-drive-connector', { action: 'audit' }, { authorization: 'Bearer owner-token' }); assert.deepEqual(a.issues.map(i => i.code), ['C050']); assert.equal((await call('viae-drive-connector', { action: 'audit' }, { authorization: 'Bearer sales-token' })).status, 403);
  const dl = id => handlers['viae-drive-download'](new Request(URL_, { method: 'POST', headers: { authorization: 'Bearer sales-token' }, body: JSON.stringify({ fileId: id }) }));
  assert.equal(await (await dl('drive-C001-1')).text(), 'contents of C001 1'); assert.equal((await dl('unregistered-file')).status, 404);
});
await test('sandbox purchase of a Full Set delivers every component', async () => {
  const h = { 'x-viae-test-key': 'sandbox-access', 'x-viae-worker': 'worker' }, o = await call('viae-sandbox-checkout', { action: 'create', productId: fullSet.id, currency: 'PHP' }, h); assert.equal(o.status, 200, o.error);
  paid[o.id].approved = true; const c = await call('viae-sandbox-checkout', { action: 'capture', orderId: o.id }, h); assert.equal(c.files?.length, 5, c.error);
  const d = await call('viae-sandbox-checkout', { action: 'delivery', orderId: o.id }, h); assert.equal(d.emailAccepted, true, d.error); assert.match(mails.at(-1), /To: viaeph@gmail\.com/); const t = links(mails.at(-1)); assert.equal(t.length, 5); assert.equal((await open(t[0])).status, 200);
});
await test('Drive sharing is never changed', () => assert.equal(sharingCalls, 0));
if (process.env.VIAE_ROWS) await test('every real catalogue row resolves to known Drive files', async () => {
  const { resolveCatalogueBundle } = await import('../supabase/functions/_shared/viae-bundle-files.ts');
  const rows = JSON.parse(readFileSync(process.env.VIAE_ROWS, 'utf8')), ids = new Set(), none = []; await db.query('delete from viae_design_catalogue');
  for (const r of rows) must(await admin.from('viae_design_catalogue').insert({ id: r.id, business_id: B, catalogue_code: r.code, title: r.title, category: r.metadata.bundle_only ? 'Full Set' : 'Other', source_metadata: r.metadata, source_present: true, internal_only: false, website_status: 'published', digital_enabled: true }));
  for (const r of rows) { const p = must(await admin.from('viae_design_catalogue').select('*').eq('id', r.id).single()); const { files } = await resolveCatalogueBundle(admin, p); if (!files.length) none.push(r.code); for (const f of files) { assert.ok(f.drive_file_id, r.code); ids.add(f.drive_file_id); }
    if (r.metadata.bundle_only) { assert.deepEqual(files.map(f => f.drive_file_id).sort(), r.metadata.master_files.map(f => f.drive_file_id).sort(), r.code); console.log('    ', r.code, files.length, 'files'); } }
  console.log(`     ${rows.length} rows, ${ids.size} unique Drive IDs, no file: ${none.join(', ') || 'none'}`);
});
console.log(passed, 'passed');
