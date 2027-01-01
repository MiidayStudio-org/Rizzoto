/*
 * YEH FILE KYA KARTI HAI: POS ke chhote popup: discount, guest, wajah aur table badalna.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - DiscountDialog: discount daalne ka popup; limit se zyada par manager maangta hai
 * - CustomerDialog: guest ka phone, naam aur note likhne ka popup
 * - ReasonDialog: cancel ya void ki wajah puchhta hai
 * - MoveTableDialog: order ko doosri table par le jaane deta hai
 */

'use client';

import { discountRefusal, needsManager, type OutletSettings } from '@pos/shared';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Dialog, Sheet } from '@/components/ui/sheet';
import { Tabs } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { t } from '@/lib/lang';
import type { Order, PosMenu } from '@/lib/pos-types';

type Saving = { busy: boolean };

export function DiscountDialog({
  order,
  open,
  onClose,
  onSave,
  onRemove,
  busy,
  canExceed,
  subtotal,
  settings,
}: {
  order: Order;
  open: boolean;
  onClose: () => void;
  onSave: (body: { type: 'PERCENT' | 'FLAT'; value: number; reason?: string }) => void;
  onRemove: () => void;
  /** managers are not held to the limit */
  canExceed: boolean;
  subtotal: number;
  settings: OutletSettings;
} & Saving) {
  const [type, setType] = useState<'PERCENT' | 'FLAT'>('PERCENT');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const refused = !canExceed && needsManager({ type, value: Number(value) }, subtotal, settings);

  useEffect(() => {
    if (!open) return;
    setType(order.discount?.type ?? 'PERCENT');
    setValue(order.discount ? String(Number(order.discount.value)) : '');
    setReason(order.discount?.reason ?? '');
  }, [open]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Discount')}
      description={t('Applied before tax, on the whole bill.')}
      footer={
        <>
          {order.discount && (
            <Button variant="danger" className="mr-auto" onClick={onRemove} disabled={busy}>
              {t('Remove')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            loading={busy}
            disabled={!Number(value) || refused || (type === 'PERCENT' && Number(value) > 100)}
            onClick={() =>
              onSave({ type, value: Number(value), reason: reason.trim() || undefined })
            }
          >
            {t('Apply')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Tabs
          value={type}
          onChange={setType}
          options={[
            { value: 'PERCENT', label: t('Percent') },
            { value: 'FLAT', label: t('Amount') },
          ]}
        />
        <Field label={type === 'PERCENT' ? t('Percent off') : t('Rupees off')}>
          {(id) => (
            <Input
              id={id}
              value={value}
              inputMode="decimal"
              onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setValue(e.target.value)}
              className="tabular"
              autoFocus
            />
          )}
        </Field>
        {type === 'PERCENT' && (
          <div className="flex flex-wrap gap-1.5">
            {[5, 10, 15, 20, 25]
              .filter((p) => canExceed || !needsManager({ type, value: p }, subtotal, settings))
              .map((p) => (
                <button
                  key={p}
                  onClick={() => setValue(String(p))}
                  className="tabular rounded-lg border border-line px-3 py-1.5 text-[13px] hover:border-line-strong"
                >
                  {p}%
                </button>
              ))}
          </div>
        )}
        {refused && (
          <p role="alert" className="text-[13px] text-danger">
            {discountRefusal(settings)}
          </p>
        )}
        <Field label={t('Reason')} optional>
          {(id) => (
            <Input
              id={id}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Regular customer, complaint…"
              maxLength={200}
            />
          )}
        </Field>
      </div>
    </Sheet>
  );
}

export function CustomerDialog({
  order,
  open,
  onClose,
  onSave,
  busy,
}: {
  order: Order;
  open: boolean;
  onClose: () => void;
  onSave: (body: {
    customerPhone?: string | null;
    customerName?: string | null;
    covers?: number | null;
    notes?: string | null;
  }) => void;
} & Saving) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [covers, setCovers] = useState('');
  const [notes, setNotes] = useState('');
  const [known, setKnown] = useState<{
    name: string | null;
    visits: number;
    creditBalance: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setPhone(order.customerPhone ?? '');
    setName(order.customerName ?? '');
    setCovers(order.covers ? String(order.covers) : '');
    setNotes(order.notes ?? '');
    setKnown(null);
  }, [open]);

  // look the number up once it is complete
  useEffect(() => {
    if (phone.length !== 10) return setKnown(null);
    let live = true;
    api<{ name: string | null; visits: number; creditBalance: string } | null>(
      `/customers/lookup?phone=${phone}`,
    )
      .then((c) => {
        if (!live) return;
        setKnown(c);
        if (c?.name && !name) setName(c.name);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [phone]);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Guest details')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            loading={busy}
            disabled={phone.length > 0 && phone.length !== 10}
            onClick={() =>
              onSave({
                // null only when something is being removed: older desktop apps
                // don't know it
                customerPhone: phone || (order.customerPhone ? null : undefined),
                customerName: name.trim() || (order.customerName ? null : undefined),
                covers: Number(covers) || (order.covers ? null : undefined),
                notes: notes.trim() || (order.notes ? null : undefined),
              })
            }
          >
            {t('Save')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field
          label={t('Mobile number')}
          hint={
            known
              ? `${known.visits} visits${Number(known.creditBalance) ? ` · owes ₹${Number(known.creditBalance)}` : ''}`
              : undefined
          }
        >
          {(id) => (
            <Input
              id={id}
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              inputMode="numeric"
              autoFocus
              className="tabular"
            />
          )}
        </Field>
        <Field label={t('Name')} optional>
          {(id) => (
            <Input id={id} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          )}
        </Field>
        {order.type === 'DINE_IN' && (
          <Field label={t('Guests')} optional>
            {(id) => (
              <Input
                id={id}
                value={covers}
                onChange={(e) => setCovers(e.target.value.replace(/\D/g, '').slice(0, 2))}
                inputMode="numeric"
                className="tabular w-24"
              />
            )}
          </Field>
        )}
        <Field label={t('Order note')} optional>
          {(id) => (
            <Input
              id={id}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={200}
            />
          )}
        </Field>
      </div>
    </Sheet>
  );
}

export function ReasonDialog({
  open,
  title,
  body,
  confirm,
  onClose,
  onConfirm,
  busy,
}: {
  open: boolean;
  title: string;
  body?: string;
  confirm: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
} & Saving) {
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('Back')}
          </Button>
          <Button
            variant="danger"
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={() => onConfirm(reason.trim())}
          >
            {confirm}
          </Button>
        </>
      }
    >
      {body && <p className="mb-3">{body}</p>}
      <Input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={t('Reason')}
        autoFocus
        maxLength={200}
      />
    </Dialog>
  );
}

export function MoveTableDialog({
  open,
  menu,
  busyTables,
  current,
  onClose,
  onMove,
}: {
  open: boolean;
  menu: PosMenu;
  busyTables: Set<string>;
  current: string | null;
  onClose: () => void;
  onMove: (tableId: string) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={t('Move to table')}>
      <div className="grid grid-cols-3 gap-2">
        {menu.tables.map((t) => {
          const taken = busyTables.has(t.id) && t.id !== current;
          return (
            <button
              key={t.id}
              disabled={taken || t.id === current}
              onClick={() => onMove(t.id)}
              className="h-14 rounded-xl border border-line text-sm font-medium transition-colors hover:border-line-strong disabled:opacity-35"
            >
              {t.name}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
