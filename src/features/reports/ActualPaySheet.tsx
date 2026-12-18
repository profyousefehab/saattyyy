import { useState, type FormEvent } from 'react';
import { Button, Field, FormError, inputClass } from '@/components/ui';
import { Sheet } from '@/components/Sheet';
import { useToast } from '@/components/Toast';
import type { ActualPayRecord } from '@/lib/db';
import { deleteActualPay, saveActualPay } from '@/lib/repository';
import { getErrorMessage } from '@/lib/errors';
import { formatEgp, parseArabicNumber } from '@/lib/format';
import { formatPayrollLabels } from '@/lib/time';

interface ActualPaySheetProps {
  payrollKey: string;
  calculatedPiastres: number;
  actualPay?: ActualPayRecord;
  onClose: () => void;
}

export function ActualPaySheet({ payrollKey, calculatedPiastres, actualPay, onClose }: ActualPaySheetProps) {
  const toast = useToast();
  const [amount, setAmount] = useState(() =>
    actualPay ? String(actualPay.amountPiastres / 100) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const labels = formatPayrollLabels(payrollKey);

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    const amountPiastres = Math.round(parseArabicNumber(amount) * 100);
    if (!Number.isFinite(amountPiastres) || amountPiastres < 0) {
      setError('اكتبي مبلغ القبض اللي استلمتيه فعلاً');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveActualPay(payrollKey, amountPiastres);
      toast('اتسجل القبض الفعلي');
      onClose();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setSaving(true);
    setError(null);
    try {
      await deleteActualPay(payrollKey);
      toast('اتمسح تسجيل القبض الفعلي');
      onClose();
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet title={actualPay ? 'تعديل القبض الفعلي' : 'تسجيل القبض الفعلي'} onClose={onClose}>
      <form onSubmit={handleSave} className="space-y-4">
        <p className="text-sm leading-relaxed text-ink-muted">
          {labels.title} — المحسوب من ساعات الشغل {formatEgp(calculatedPiastres)} جنيه. اكتبي المبلغ
          اللي استلمتيه فعلاً يوم القبض عشان يفضل متسجل معاكي.
        </p>
        <Field label="القبض الفعلي بالجنيه">
          <input
            type="text"
            inputMode="decimal"
            className={inputClass}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="مثال: ٤٥٠٠"
            autoFocus
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" block disabled={saving}>
          حفظ القبض الفعلي
        </Button>
        {actualPay && (
          <Button type="button" variant="danger" block disabled={saving} onClick={handleDelete}>
            مسح التسجيل
          </Button>
        )}
      </form>
    </Sheet>
  );
}
