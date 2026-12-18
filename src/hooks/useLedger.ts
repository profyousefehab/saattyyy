import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, DEFAULT_SETTINGS } from '@/lib/db';
import type { LedgerData } from '@/lib/calculations';
import { ensureEmployeeSeed, toSettings } from '@/lib/repository';
import { getActiveEmployeeId } from '@/lib/employee-features';

export function useLedger(): LedgerData | undefined {
  const [employeeId, setEmployeeId] = useState(() => getActiveEmployeeId());

  useEffect(() => {
    const handleChange = () => setEmployeeId(getActiveEmployeeId());
    window.addEventListener('saatty_employee_changed', handleChange);
    return () => window.removeEventListener('saatty_employee_changed', handleChange);
  }, []);

  return useLiveQuery(async (): Promise<LedgerData> => {
    if (!db.isOpen()) {
      await db.open();
    }
    await ensureEmployeeSeed(employeeId);
    const [sessions, rates, leaves, settingRows] = await Promise.all([
      db.sessions.where('employeeId').equals(employeeId).sortBy('startedAt'),
      db.rates.where('employeeId').equals(employeeId).sortBy('effectiveFrom'),
      db.leaves.where('employeeId').equals(employeeId).sortBy('date'),
      db.settings.where('employeeId').equals(employeeId).toArray(),
    ]);
    return { sessions, rates, leaves, settings: toSettings(settingRows, DEFAULT_SETTINGS) };
  }, [employeeId]);
}
