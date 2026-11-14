import { FileSpreadsheet, X } from 'lucide-react';
import { Card, IconButton } from '@/components/ui';
import { Button } from '@/components/ui';

interface AttendanceImportCardProps {
  employeeName: string;
  onImport: () => void;
  onDismiss: () => void;
}

export function AttendanceImportCard({ employeeName, onImport, onDismiss }: AttendanceImportCardProps) {
  return (
    <Card className="relative border border-amber-200 bg-amber-50 animate-fade-in">
      <div className="absolute end-2 top-2">
        <IconButton label="إغلاق" onClick={onDismiss}>
          <X size={18} strokeWidth={1.75} />
        </IconButton>
      </div>

      <div className="flex items-start gap-3 pe-8">
        <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <FileSpreadsheet size={22} strokeWidth={1.75} />
        </span>
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ink">
            يا {employeeName}، عندك أيام شغل محتاجة تتسجل
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
            استوردي كشف الحضور والانصراف وراجعي المواعيد قبل إضافتها لسجلك.
          </p>
        </div>
      </div>

      <Button variant="primary" block className="mt-4" onClick={onImport}>
        <FileSpreadsheet size={18} strokeWidth={2} />
        استيراد المواعيد
      </Button>
    </Card>
  );
}
