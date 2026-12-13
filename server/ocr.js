'use strict';
// AI scanning of purchase bills and medicine strips with Claude (vision + structured JSON output).
// Credentials: ANTHROPIC_API_KEY in .env, or an `ant auth login` profile on the server machine.
const Anthropic = require('@anthropic-ai/sdk');
const config = require('./config');
const { r2, parseExp, bad } = require('./util');

let client = null;
function getClient() {
  if (!config.OCR_ENABLED) bad('AI scanning is switched off on this server.', 503);
  if (!client) client = new Anthropic();
  return client;
}
const ocrConfigured = () => config.OCR_ENABLED && !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE || require('fs').existsSync(require('path').join(require('os').homedir(), '.config', 'anthropic')));

const ITEM = {
  type: 'object', additionalProperties: false,
  required: ['name', 'company', 'pack', 'batch', 'expiry', 'quantity', 'free', 'rate', 'mrp', 'gst_percent', 'hsn'],
  properties: {
    name: { type: 'string', description: 'Product name as printed, e.g. "Dolo 650 Tablet"' },
    company: { type: 'string', description: 'Manufacturer or marketer, empty if not shown' },
    pack: { type: 'string', description: 'Pack as printed, e.g. "1*15", "10 tab", "100ml"; empty if not shown' },
    batch: { type: 'string', description: 'Batch number exactly as printed; empty if not shown' },
    expiry: { type: 'string', description: 'Expiry as MM/YY; empty if not shown' },
    quantity: { type: 'number', description: 'Billed quantity in packs; 0 if not shown' },
    free: { type: 'number', description: 'Free/scheme quantity in packs; 0 if none' },
    rate: { type: 'number', description: 'Purchase rate per pack before GST (PTR); 0 if not shown' },
    mrp: { type: 'number', description: 'MRP per pack; 0 if not shown' },
    gst_percent: { type: 'number', description: 'GST rate in percent (0, 5, 12, 18 or 28); 0 if not shown' },
    hsn: { type: 'string', description: 'HSN code; empty if not shown' },
  },
};
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['kind', 'supplier_name', 'supplier_gstin', 'invoice_no', 'invoice_date', 'items', 'notes'],
  properties: {
    kind: { type: 'string', enum: ['purchase_bill', 'medicine_pack', 'other'] },
    supplier_name: { type: 'string' }, supplier_gstin: { type: 'string' },
    invoice_no: { type: 'string' }, invoice_date: { type: 'string', description: 'YYYY-MM-DD; empty if not shown' },
    items: { type: 'array', items: ITEM },
    notes: { type: 'string', description: 'Anything unreadable or uncertain, in one short sentence; empty if all clear' },
  },
};
const PROMPT = `This image is from an Indian pharmacy: either a distributor's purchase bill (tax invoice) or a medicine strip, bottle or box.
Read it and return every product line.
- For a purchase bill: one item per product row. Quantity and free quantity are in packs. Rate is the purchase rate per pack before tax (often labelled Rate or PTR). Ignore totals, discounts and tax summary rows.
- For a medicine pack: one item, with quantity 0 and rate 0; read name, company, batch (B.No.), expiry (EXP) and MRP.
- Copy batch numbers exactly. Write expiry as MM/YY. Use 0 or an empty string for anything not printed; never guess numbers.`;

async function scan(buffers) {
  const c = getClient();
  const content = buffers.map(f => ({ type: 'image', source: { type: 'base64', media_type: f.mimetype, data: f.buffer.toString('base64') } }));
  content.push({ type: 'text', text: PROMPT });
  let res;
  try {
    res = await c.beta.messages.create({
      model: config.OCR_MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content }],
    });
  } catch (e) {
    if (e && e.name === 'CredentialsError') bad('AI scanning is not set up on the server yet: add ANTHROPIC_API_KEY to .env (see SETUP.md).', 503);
    if (e instanceof Anthropic.PermissionDeniedError) bad('The Anthropic account on this server cannot use AI scanning. Check the API key and its organisation.', 503);
    if (e instanceof Anthropic.AuthenticationError) bad('AI scanning is not set up on the server (no valid Anthropic API key).', 503);
    if (e instanceof Anthropic.RateLimitError) bad('The AI service is busy. Try again in a minute.', 503);
    if (e instanceof Anthropic.BadRequestError) bad('The AI service could not read this image. Try a clearer photo (JPEG or PNG, under 5 MB).', 422);
    if (e instanceof Anthropic.APIConnectionError) bad('Could not reach the AI service. Check the server internet connection.', 503);
    if (e instanceof Anthropic.APIError && e.status >= 500) bad('The AI service is having trouble. Try again in a few minutes.', 503);
    throw e;
  }
  if (res.stop_reason === 'refusal') bad('The AI service declined to read this image.', 422);
  if (res.stop_reason === 'max_tokens') bad('This bill is too long to read in one go. Photograph it in two halves.', 422);
  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  let data;
  try { data = JSON.parse(text); } catch { bad('The AI reply could not be read. Please try again.', 502); }
  // Normalise to the purchase-form shape used by the dashboard.
  data.items = (data.items || []).map(it => ({
    name: String(it.name || '').trim(), mfr: String(it.company || '').trim(), pack: String(it.pack || ''),
    batch: String(it.batch || '').trim(), exp: parseExp(it.expiry) || '', qty: Math.max(0, +it.quantity || 0), free: Math.max(0, +it.free || 0),
    ptr: r2(it.rate), mrp: r2(it.mrp), gst: [0, 5, 12, 18, 28].includes(+it.gst_percent) ? +it.gst_percent : 12, hsn: String(it.hsn || ''),
  })).filter(it => it.name);
  return data;
}

// For tests: swap in a fake client.
const _setClient = c => { client = c; };
module.exports = { scan, ocrConfigured, _setClient };
