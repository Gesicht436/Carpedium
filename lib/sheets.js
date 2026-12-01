// Spreadsheet output: CSV (Excel / Google Sheets IMPORTDATA) and the Google Apps Script webhook push.
'use strict';

// Spreadsheet-safe cell: stop formula injection, but leave plain numbers/phones like +91 98765 alone.
const sheetCell = v => {
  const s = String(v ?? '');
  return /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s) ? "'" + s : s;
};
const headersOf = form => ['Submitted at', ...form.fields.map(f => f.label), 'Member', 'Member email'];
const rowOf = (form, r) => [r.at.replace('T', ' ').slice(0, 19), ...form.fields.map(f => r.data[f.id] ?? ''), r.data._m?.name ?? '', r.data._m?.email ?? ''].map(sheetCell);
const toCsv = (form, responses) =>
  '﻿' + [headersOf(form), ...responses.map(r => rowOf(form, r))]
    .map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');

/**
 * Push rows to a Google Apps Script web app and record the outcome on the form — by re-reading the form first and
 * saving only that one document, so a slow Google call can never overwrite someone else's concurrent edit.
 * Awaited because serverless functions stop running once the response is sent.
 */
async function pushToSheet(store, form, rows) {
  if (!form.sheetWebhook) return null;
  let status;
  try {
    const res = await fetch(form.sheetWebhook, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ form: form.title, headers: headersOf(form), rows: rows.map(r => rowOf(form, r)) }),
      signal: AbortSignal.timeout(6000),
    });
    const text = (await res.text()).trim();
    if (!res.ok || text !== 'ok') throw new Error('Script did not reply "ok" — check it is deployed with access "Anyone"');
    status = { ok: true, at: new Date().toISOString(), msg: rows.length ? `Sent ${rows.length} row(s)` : 'Connected — header row sent' };
  } catch (e) {
    status = { ok: false, at: new Date().toISOString(), msg: e.name === 'TimeoutError' ? 'Google did not answer in time' : e.message };
  }
  const fresh = await store.get('forms', form.id);
  if (fresh) await store.put('forms', { ...fresh, sheetStatus: status });
  return status;
}

module.exports = { toCsv, headersOf, rowOf, pushToSheet, sheetCell };
