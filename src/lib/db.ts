import Dexie, { type Table } from 'dexie';

export interface WorkSession {
  id?: number;
  startedAt: number;
  endedAt: number | null;
  source?: 'manual' | 'import';
}

export interface RateRecord {
  id?: number;
  effectiveFrom: number;
  piastresPerHour: number;
  note: string;
}

export interface LeaveRecord {
  id?: number;
  date: string;
}

export type SettingKey = 'dailyTargetMinutes' | 'plannedWorkdays' | 'leaveAllowance';
export type Settings = Record<SettingKey, number>;

export interface SettingRecord {
  key: SettingKey;
  value: number;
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
  settings!: Table<SettingRecord, SettingKey>;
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

    this.on('populate', async (tx) => {
      await tx.table<RateRecord, number>('rates').add({
        effectiveFrom: 0,
        piastresPerHour: DEFAULT_PIASTRES_PER_HOUR,
        note: 'السعر الأساسي',
      });
      await tx.table<SettingRecord, SettingKey>('settings').bulkAdd(
        (Object.keys(DEFAULT_SETTINGS) as SettingKey[]).map((key) => ({
          key,
          value: DEFAULT_SETTINGS[key],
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
