/*
 * YEH FILE KYA KARTI HAI: Excel ya CSV se poora menu ek saath jodne ka panel. Pehle dikhata hai ki
 *   kya judega, phir save karta hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - plain: column ke naam ko milaane ke liye saada karta hai
 * - foodTypeOf: "non veg", "egg" jaise shabd se dish ka type samajhta hai
 * - toRows: sheet ki lines ko dishes mein badalta hai aur galtiyan batata hai
 * - ImportSheet: file chunne aur menu jodne ka panel
 * - pick: chuni hui file padhta hai
 * - template: namoone ki file download karta hai
 */

'use client';

import { FOOD_TYPES, type FoodType } from '@pos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { readSheet } from '@/lib/sheet';
import type { TaxGroup } from '@/lib/types';

type Row = {
  category: string;
  name: string;
  portion?: string;
  price: number;
  foodType: FoodType;
  shortCode?: string;
  hsnCode?: string;
  description?: string;
  taxGroupId?: string;
};

// what other billing software calls these columns
const COLUMNS = {
  category: ['category', 'categoryname', 'group', 'section'],
  name: ['name', 'item', 'itemname', 'dish', 'dishname', 'product', 'productname'],
  portion: ['portion', 'variant', 'variation', 'size', 'variationname'],
  price: ['price', 'rate', 'mrp', 'amount', 'sellingprice', 'itemprice'],
  foodType: ['type', 'foodtype', 'vegnonveg', 'veg', 'attributes', 'attribute', 'dietary'],
  shortCode: ['shortcode', 'code', 'itemcode'],
  hsnCode: ['hsn', 'hsncode', 'sac', 'hsnsac'],
  gst: ['gst', 'gstpercent', 'tax', 'taxpercent', 'gstrate'],
  description: ['description', 'details', 'itemdescription'],
};

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/%/g, 'percent')
    .replace(/[^a-z]/g, '');

export function foodTypeOf(text: string): FoodType | undefined {
  const word = plain(text);
  if (!word) return undefined;
  if (/^(nonveg|nv|non|n|no)/.test(word) || /chicken|mutton|fish|meat/.test(word)) return 'NON_VEG';
  if (/^(egg|e$)/.test(word)) return 'EGG';
  if (/^(veg|v$|y)/.test(word)) return 'VEG';
  return undefined;
}

export function toRows(sheet: string[][], taxes: TaxGroup[], fallback: FoodType, tax: string) {
  const [header = [], ...body] = sheet;
  const names = header.map(plain);
  const at = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, known]) => [key, names.findIndex((n) => known.includes(n))]),
  ) as Record<keyof typeof COLUMNS, number>;
  const missing = (['category', 'name', 'price'] as const).filter((key) => at[key] < 0);
  if (missing.length)
    return { rows: [], problems: [`The first row needs these columns: ${missing.join(', ')}`] };

  const rows: Row[] = [];
  const problems: string[] = [];
  for (const [i, line] of body.entries()) {
    const cell = (key: keyof typeof COLUMNS) => line[at[key]]?.trim() ?? '';
    const where = `Row ${i + 2}`;
    const price = Number(cell('price').replace(/[₹,\s]|rs\.?/gi, ''));
    const hsnCode = cell('hsnCode') || undefined;
    const shortCode = cell('shortCode').toUpperCase() || undefined;
    if (!cell('name') || !cell('category')) problems.push(`${where}: name or category is empty`);
    else if (!cell('price') || !Number.isFinite(price) || price < 0)
      problems.push(`${where}: “${cell('name')}” has no proper price`);
    else if (hsnCode && !/^\d{4,8}$/.test(hsnCode))
      problems.push(`${where}: HSN code should be 4–8 digits`);
    else if (shortCode && !/^[A-Z0-9]{1,8}$/.test(shortCode))
      problems.push(`${where}: short code can have up to 8 letters or digits`);
    else {
      const rate = cell('gst') ? Number(cell('gst').replace('%', '')) : undefined;
      const group =
        rate === undefined
          ? undefined
          : taxes.find(
              (t) => Math.abs(t.components.reduce((s, c) => s + Number(c.rate), 0) - rate) < 0.01,
            );
      if (rate && !group) {
        problems.push(`${where}: there is no GST group of ${cell('gst')}`);
        continue;
      }
      rows.push({
        category: cell('category').slice(0, 60),
        name: cell('name').slice(0, 100),
        portion: cell('portion').slice(0, 40) || undefined,
        price: Math.round(price * 100) / 100,
        foodType: foodTypeOf(cell('foodType')) ?? fallback,
        shortCode,
        hsnCode,
        description: cell('description').slice(0, 300) || undefined,
        taxGroupId: rate === undefined ? tax || undefined : group?.id,
      });
    }
  }
  return { rows, problems };
}

export function ImportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<{ name: string; sheet: string[][] } | null>(null);
  const [error, setError] = useState('');
  const [foodType, setFoodType] = useState<FoodType>('VEG');
  const [tax, setTax] = useState('');
  const taxes = useQuery({
    queryKey: ['tax-groups'],
    queryFn: () => api<TaxGroup[]>('/menu/tax-groups'),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setError('');
  }, [open]);
  useEffect(() => setTax((t) => t || (taxes.data?.[0]?.id ?? '')), [taxes.data]);

  const result = useMemo(
    () => file && toRows(file.sheet, taxes.data ?? [], foodType, tax),
    [file, taxes.data, foodType, tax],
  );
  const dishes = new Set(result?.rows.map((r) => `${r.category}|${r.name}`.toLowerCase())).size;

  async function pick(input: HTMLInputElement) {
    const chosen = input.files?.[0];
    input.value = ''; // so the same file can be picked again after a fix
    if (!chosen) return;
    setError('');
    try {
      setFile({ name: chosen.name, sheet: await readSheet(chosen) });
    } catch (err) {
      setFile(null);
      setError(errorMessage(err));
    }
  }

  const template = () =>
    downloadCsv('rizzoto-menu.csv', [
      ['Category', 'Name', 'Portion', 'Price', 'Type', 'GST', 'HSN', 'Short code', 'Description'],
      ['Starters', 'Paneer Tikka', 'Half', 160, 'Veg', 5, '', 'PT', ''],
      ['Starters', 'Paneer Tikka', 'Full', 280, 'Veg', 5, '', '', ''],
      ['Main course', 'Butter Chicken', '', 340, 'Non-veg', 5, '', 'BC', ''],
    ]);

  const save = useMutation({
    mutationFn: () =>
      api<{ added: number; skipped: string[] }>('/menu/import', {
        method: 'POST',
        body: { rows: result!.rows },
      }),
    onSuccess: ({ added, skipped }) => {
      for (const key of ['categories', 'menu-items', 'pos-menu'])
        queryClient.invalidateQueries({ queryKey: [key] });
      toast.success(`${added} ${added === 1 ? 'dish' : 'dishes'} added`, {
        description: skipped.length ? `${skipped.length} were on the menu already` : undefined,
      });
      onClose();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Import menu"
      description="From an Excel (.xlsx) or CSV file. Dishes already on the menu are not changed."
      width="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!result?.rows.length || result.problems.length > 0}
            onClick={() => save.mutate()}
          >
            {dishes ? `Add ${dishes} ${dishes === 1 ? 'dish' : 'dishes'}` : 'Add dishes'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong p-8 text-center focus-within:outline-2 focus-within:outline-ink hover:bg-paper">
          <FileSpreadsheet className="size-6 text-ink-faint" />
          <span className="text-sm font-medium">{file?.name ?? 'Choose a file'}</span>
          <span className="text-xs text-ink-faint">Columns: Category, Name, Price, and more</span>
          <input
            type="file"
            accept=".xlsx,.csv,text/csv"
            className="sr-only"
            aria-label="Menu file"
            onChange={(e) => void pick(e.target)}
          />
        </label>
        <Button variant="ghost" size="sm" onClick={template}>
          <Download className="size-3.5" /> Sample file
        </Button>

        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}

        {result && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Veg or not" hint="Where the file doesn’t say">
                {(id) => (
                  <Select
                    id={id}
                    value={foodType}
                    onChange={(e) => setFoodType(e.target.value as FoodType)}
                  >
                    {Object.entries(FOOD_TYPES).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="GST" hint="Where the file doesn’t say">
                {(id) => (
                  <Select id={id} value={tax} onChange={(e) => setTax(e.target.value)}>
                    <option value="">No tax</option>
                    {taxes.data?.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>

            {result.problems.length > 0 && (
              <div role="alert" className="rounded-xl bg-danger/[0.06] p-4 text-[13px] text-danger">
                <p className="font-medium">Fix these in the file, then choose it again</p>
                <ul className="mt-2 space-y-1">
                  {result.problems.slice(0, 8).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                  {result.problems.length > 8 && <li>and {result.problems.length - 8} more</li>}
                </ul>
              </div>
            )}

            {result.rows.length > 0 && (
              <div className="max-h-80 overflow-y-auto rounded-xl border border-line">
                <table className="tabular w-full text-[13px]">
                  <tbody className="divide-y divide-line">
                    {result.rows.slice(0, 200).map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 text-ink-faint">{r.category}</td>
                        <td className="py-2">
                          {r.name}
                          {r.portion && <span className="text-ink-faint"> · {r.portion}</span>}
                        </td>
                        <td className="py-2 text-xs text-ink-faint">{FOOD_TYPES[r.foodType]}</td>
                        <td className="px-3 py-2 text-right">₹{r.price}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
