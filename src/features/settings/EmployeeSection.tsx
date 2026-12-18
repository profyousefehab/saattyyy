import { useState } from 'react';
import { UserCheck, Users, FileSpreadsheet, RotateCcw, History } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import { useToast } from '@/components/Toast';
import {
  KNOWN_EMPLOYEES,
  setActiveEmployeeId,
  setFeatureEnabled,
  undismissImportCard,
  useActiveEmployeeFeatures,
} from '@/lib/employee-features';
import { ImportHistorySheet } from '@/features/import/ImportHistorySheet';

export function EmployeeSection() {
  const toast = useToast();
  const { employee, isImportEnabled, isDismissed, refresh } = useActiveEmployeeFeatures();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [updating, setUpdating] = useState(false);

  const handleSelectEmployee = (id: string) => {
    setActiveEmployeeId(id);
    toast(`تم التبديل إلى حساب: ${id === 'mariam' ? 'مريم' : id === 'youssef' ? 'يوسف' : id}`);
  };

  const handleToggleImportFeature = async () => {
    setUpdating(true);
    try {
      const nextVal = !isImportEnabled;
      await setFeatureEnabled(employee.id, 'attendanceImport', nextVal);
      await refresh();
      toast(
        nextVal
          ? `تم تفعيل استيراد كشف الحضور لـ ${employee.name}`
          : `تم تعطيل استيراد كشف الحضور لـ ${employee.name}`,
      );
    } catch {
      toast('تعذر تحديث الصلاحية، حاولي مرة تانية', 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleResetDismissal = async () => {
    try {
      await undismissImportCard(employee.id);
      await refresh();
      toast('تمت إعادة إظهار بطاقة الاستيراد في الصفحة الرئيسية');
    } catch {
      toast('تعذر تحديث الحالة', 'error');
    }
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users size={20} className="text-primary-700" />
          <h2 className="text-base font-semibold text-ink">الملف الشخصي وصلاحيات الموظفة</h2>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-ink-muted">
        اختاري الموظفة النشطة لإدارة ميزة استيراد كشف الحضور الخاصة بيها بشكل مستقل.
      </p>

      {/* Employee Selector Pills */}
      <div className="grid grid-cols-2 gap-2">
        {KNOWN_EMPLOYEES.map((emp) => {
          const isSelected = emp.id === employee.id;
          return (
            <button
              key={emp.id}
              type="button"
              onClick={() => handleSelectEmployee(emp.id)}
              className={`flex items-center justify-center gap-2 rounded-xl p-3 text-sm font-semibold transition ${
                isSelected
                  ? 'border-2 border-primary-600 bg-primary-50 text-primary-700 shadow-sm'
                  : 'border border-line bg-surface text-ink-soft hover:bg-canvas-deep'
              }`}
            >
              <UserCheck size={16} className={isSelected ? 'text-primary-700' : 'text-ink-muted'} />
              <span>{emp.name}</span>
              {emp.id === 'mariam' && (
                <span className="text-[10px] font-normal text-primary-600">(الافتراضية)</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Feature Flag Configuration Box */}
      <div className="rounded-2xl border border-line-soft bg-canvas-deep p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={18} className="text-primary-700" />
            <span className="text-sm font-medium text-ink">استيراد كشف الحضور</span>
          </div>
          <button
            type="button"
            disabled={updating}
            onClick={handleToggleImportFeature}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${
              isImportEnabled ? 'bg-primary-600' : 'bg-line-soft'
            }`}
            aria-label="تفعيل أو تعطيل استيراد الحضور"
          >
            <span
              className={`inline-block size-4 transform rounded-full bg-white transition-transform ${
                isImportEnabled ? '-translate-x-6' : '-translate-x-1'
              }`}
            />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-ink-muted">
          الحالة الحالية لـ <strong className="text-ink">{employee.name}</strong>:{' '}
          {isImportEnabled ? (
            <span className="font-semibold text-emerald-700">مفعلة (تظهر البطاقة وزر الاستيراد)</span>
          ) : (
            <span className="font-semibold text-ink-soft">معطلة (مخفية بالكامل من الحساب)</span>
          )}
        </p>

        {/* Reset Dismissal button if card was dismissed */}
        {isDismissed && isImportEnabled && (
          <div className="border-t border-line-soft pt-3">
            <Button
              variant="secondary"
              block
              className="h-10 text-xs"
              onClick={handleResetDismissal}
            >
              <RotateCcw size={14} />
              إعادة إظهار بطاقة الاستيراد في الرئيسية
            </Button>
          </div>
        )}

        {/* History Action */}
        <div className="border-t border-line-soft pt-3">
          <Button
            variant="ghost"
            block
            className="h-10 text-xs"
            onClick={() => setHistoryOpen(true)}
          >
            <History size={15} />
            عرض سجل عمليات الاستيراد لـ {employee.name}
          </Button>
        </div>
      </div>

      {historyOpen && (
        <ImportHistorySheet
          employeeId={employee.id}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </Card>
  );
}
