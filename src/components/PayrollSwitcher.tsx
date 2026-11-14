import { ChevronLeft, ChevronRight } from 'lucide-react';
import { IconButton } from '@/components/ui';
import { formatPayrollLabels, shiftPayrollKey } from '@/lib/time';

interface PayrollSwitcherProps {
  payrollKey: string;
  currentPayrollKey?: string;
  onChange: (payrollKey: string) => void;
}

export function PayrollSwitcher({ payrollKey, currentPayrollKey, onChange }: PayrollSwitcherProps) {
  const labels = formatPayrollLabels(payrollKey);

  return (
    <div className="rounded-2xl bg-surface px-4 py-3 shadow-card">
      <div className="flex items-center justify-between">
        <IconButton label="الفترة السابقة" onClick={() => onChange(shiftPayrollKey(payrollKey, -1))}>
          <ChevronRight size={22} />
        </IconButton>
        <div className="text-center">
          <p className="text-base font-semibold text-ink">{labels.title}</p>
        </div>
        <IconButton
          label="الفترة التالية"
          onClick={() => onChange(shiftPayrollKey(payrollKey, 1))}
        >
          <ChevronLeft size={22} />
        </IconButton>
      </div>
      <div className="mt-2 flex flex-col items-center gap-0.5 text-xs text-ink-muted">
        <span>{labels.subtitle}</span>
        <span>{labels.payday}</span>
      </div>
    </div>
  );
}

