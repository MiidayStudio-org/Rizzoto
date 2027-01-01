/*
 * YEH FILE KYA KARTI HAI: Data ko CSV (Excel) file mein nikaalna.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - downloadCsv: rows ki CSV file download karta hai
 * - cell: ek value ko CSV ke liye surakshit banata hai
 * - downloadFile: koi bhi text file download karta hai
 */

/** Download rows as a CSV that opens cleanly in Excel. */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    const s = String(v ?? '');
    // stop Excel treating "=..." as a formula
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const text = rows.map((r) => r.map(cell).join(',')).join('\r\n');
  // BOM so Excel reads ₹ and Hindi names correctly
  downloadFile(filename, '﻿' + text, 'text/csv;charset=utf-8');
}

export function downloadFile(filename: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
