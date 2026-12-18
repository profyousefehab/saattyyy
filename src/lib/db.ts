import Dexie, { type Table } from 'dexie';

export interface WorkSession {
  id?: number;
  employeeId: string;
  startedAt: number;
  endedAt: number | null;
  source?: 'manual' | 'import';
}

export interface RateRecord {
  id?: number;
  employeeId: string;
  effectiveFrom: number;
  piastresPerHour: number;
  note: string;
}

export interface LeaveRecord {
  id?: number;
  employeeId: string;
  date: string;
}

export type SettingKey = 'dailyTargetMinutes' | 'plannedWorkdays' | 'leaveAllowance';
export type Settings = Record<SettingKey, number>;

export interface SettingRecord {
  /** Composite storage key: `${employeeId}:${settingKey}` */
  key: string;
  employeeId: string;
  settingKey: SettingKey;
  value: number;
}

export function settingStorageKey(employeeId: string, settingKey: SettingKey): string {
  return `${employeeId}:${settingKey}`;
}

export interface EmployeeFeaturesRecord {
  employeeId: string;
  features: Record<string, boolean>;
}

export interface ImportHistoryRecord {
  id?: number;
  employeeId: string;
  importedAt: number;
  fileName: string;
  recordsDetected: number;
  recordsAdded: number;
  recordsSkipped: number;
  status: 'success' | 'partial' | 'failed';
}

export interface ImportDismissalRecord {
  employeeId: string;
  dismissedAt: number;
}

export const DEFAULT_SETTINGS: Settings = {
  dailyTargetMinutes: 420,
  plannedWorkdays: 26,
  leaveAllowance: 4,
};

export const DEFAULT_PIASTRES_PER_HOUR = 1500;

class SaatyDatabase extends Dexie {
  sessions!: Table<WorkSession, number>;
  rates!: Table<RateRecord, number>;
  leaves!: Table<LeaveRecord, number>;
  settings!: Table<SettingRecord, string>;
  employeeFeatures!: Table<EmployeeFeaturesRecord, string>;
  importHistory!: Table<ImportHistoryRecord, number>;
  importDismissals!: Table<ImportDismissalRecord, string>;

  constructor() {
    super('saaty');
    this.version(1).stores({
      sessions: '++id, startedAt',
      rates: '++id, effectiveFrom',
      leaves: '++id, &date',
      settings: 'key',
    });

    this.version(2)
      .stores({
        sessions: '++id, startedAt',
        rates: '++id, effectiveFrom',
        leaves: '++id, &date',
        settings: 'key',
        employeeFeatures: '&employeeId',
        importHistory: '++id, employeeId, importedAt',
        importDismissals: '&employeeId',
      })
      .upgrade(async (tx) => {
        // Mark all existing sessions as 'manual'
        await tx
          .table<WorkSession, number>('sessions')
          .toCollection()
          .modify((session) => {
            session.source = 'manual';
          });

        // Seed feature flags for known employees
        const featuresTable = tx.table<EmployeeFeaturesRecord, string>('employeeFeatures');
        const mariam = await featuresTable.get('mariam');
        if (!mariam) {
          await featuresTable.add({ employeeId: 'mariam', features: { attendanceImport: true } });
        }
        const youssef = await featuresTable.get('youssef');
        if (!youssef) {
          await featuresTable.add({ employeeId: 'youssef', features: { attendanceImport: false } });
        }
      });

    this.version(3)
      .stores({
        sessions: '++id, employeeId, startedAt, [employeeId+startedAt]',
        rates: '++id, employeeId, effectiveFrom, [employeeId+effectiveFrom]',
        leaves: '++id, employeeId, date, [employeeId+date]',
        settings: 'key, employeeId',
        employeeFeatures: '&employeeId',
        importHistory: '++id, employeeId, importedAt',
        importDismissals: '&employeeId',
      })
      .upgrade(async (tx) => {
        // Existing data predates per-employee separation. Assign it to the
        // employee who was active on this device (falling back to the
        // original default, mariam) so nothing is lost or reassigned
        // silently to someone else.
        let ownerId = 'mariam';
        try {
          ownerId = localStorage.getItem('saatty_active_employee_id') || ownerId;
        } catch {
          // localStorage unavailable (tests) — keep default owner.
        }
        for (const tableName of ['sessions', 'rates', 'leaves'] as const) {
          await tx
            .table(tableName)
            .toCollection()
            .modify((row: Record<string, unknown>) => {
              if (!row.employeeId) row.employeeId = ownerId;
            });
        }
        const settingsTable = tx.table<SettingRecord, string>('settings');
        const oldSettings = await settingsTable.toArray();
        await settingsTable.clear();
        for (const row of oldSettings as unknown as Array<{ key: SettingKey; value: number }>) {
          await settingsTable.add({
            key: settingStorageKey(ownerId, row.key),
            employeeId: ownerId,
            settingKey: row.key,
            value: row.value,
          });
        }
      });

    this.on('populate', async (tx) => {
      await tx.table<RateRecord, number>('rates').add({
        employeeId: 'mariam',
        effectiveFrom: 0,
        piastresPerHour: DEFAULT_PIASTRES_PER_HOUR,
        note: 'السعر الأساسي',
      });
      await tx.table<SettingRecord, string>('settings').bulkAdd(
        (Object.keys(DEFAULT_SETTINGS) as SettingKey[]).map((settingKey) => ({
          key: settingStorageKey('mariam', settingKey),
          employeeId: 'mariam',
          settingKey,
          value: DEFAULT_SETTINGS[settingKey],
        })),
      );
      await tx.table<EmployeeFeaturesRecord, string>('employeeFeatures').bulkAdd([
        { employeeId: 'mariam', features: { attendanceImport: true } },
        { employeeId: 'youssef', features: { attendanceImport: false } },
      ]);
    });
  }
}

export const db = new SaatyDatabase();
