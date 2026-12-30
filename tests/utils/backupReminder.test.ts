import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTO_SILENCE_MS_OF_CADENCE,
  BACKUP_NUDGE_SNOOZE_DAYS,
  BACKUP_NUDGE_SNOOZE_MS,
  getBackupReminderState,
  normalizeBackupReminderState,
  resumeBackupNudge,
  setBackupReminderCadence,
  snoozeBackupNudge,
} from '@/utils/storage/backupReminder';
import { STORAGE_KEYS } from '@/utils/storageKeys';

/**
 * 备份横幅提醒节奏的落盘层
 *
 * 这个模块决定「以后多久弹一次横幅」，是用户降噪诉求唯一的事实来源，因此三件事必须钉住：
 * 脏数据不能把用户永久静音、切档要立刻生效、默认档不得新增任何落盘写入（否则
 * 「默认保持现状」这句承诺就没有证据）。
 */
describe('backupReminder 存储', () => {
  beforeEach(() => {
    (globalThis as any).chrome = {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: undefined })),
          set: vi.fn(async (_value: Record<string, unknown>) => {}),
        },
      },
    };
  });

  afterEach(() => {
    delete (globalThis as any).chrome;
    vi.restoreAllMocks();
  });

  it('脏数据一律回到默认档：未知枚举、负数与字符串时间戳都不算延后', () => {
    expect(normalizeBackupReminderState(undefined)).toEqual({ cadence: 'strict', snoozedUntil: null });
    expect(normalizeBackupReminderState('weekly')).toEqual({ cadence: 'strict', snoozedUntil: null });
    expect(normalizeBackupReminderState({ cadence: 'forever' })).toEqual({
      cadence: 'strict',
      snoozedUntil: null,
    });
    expect(normalizeBackupReminderState({ cadence: 'weekly', snoozedUntil: -1 })).toEqual({
      cadence: 'weekly',
      snoozedUntil: null,
    });
    expect(normalizeBackupReminderState({ cadence: 'weekly', snoozedUntil: '2027-01-01' })).toEqual({
      cadence: 'weekly',
      snoozedUntil: null,
    });
    // 一个非法时间戳不该顺手把合法节奏一起吃掉：两个字段各判各的
    expect(normalizeBackupReminderState({ cadence: 'bannerOff', snoozedUntil: Number.NaN }).cadence).toBe('bannerOff');
  });

  it('读取失败降级为默认档（宁可多说一句，也不替用户永久静音）', async () => {
    (globalThis as any).chrome.storage.local.get.mockRejectedValue(new Error('storage unavailable'));

    await expect(getBackupReminderState()).resolves.toEqual({ cadence: 'strict', snoozedUntil: null });
  });

  it('切档是整键覆盖写，并且清掉上一档留下的延后（新节奏立刻生效）', async () => {
    (globalThis as any).chrome.storage.local.get.mockResolvedValue({
      [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { cadence: 'weekly', snoozedUntil: Date.now() + 999_999 },
    });

    await setBackupReminderCadence('strict');

    expect((globalThis as any).chrome.storage.local.set).toHaveBeenCalledWith({
      [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { cadence: 'strict', snoozedUntil: null },
    });
    // 覆盖写不需要先读：先读会把「清延后」变成一次读-改-写，读失败就悄悄不生效
    expect((globalThis as any).chrome.storage.local.get).not.toHaveBeenCalled();
  });

  it('延后只改截止时间，保留用户已经选好的节奏', async () => {
    (globalThis as any).chrome.storage.local.get.mockResolvedValue({
      [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { cadence: 'bannerOff', snoozedUntil: null },
    });

    await snoozeBackupNudge(4_000);

    expect((globalThis as any).chrome.storage.local.set).toHaveBeenCalledWith({
      [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { cadence: 'bannerOff', snoozedUntil: 4_000 },
    });
  });

  it('读失败时放弃延后写入——把降级出来的默认档写回去等于替用户改回 strict', async () => {
    (globalThis as any).chrome.storage.local.get.mockRejectedValue(new Error('storage unavailable'));

    await snoozeBackupNudge(4_000);

    expect((globalThis as any).chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it('撤销延后只清截止时间：用户选的节奏一位都不动', async () => {
    (globalThis as any).chrome.storage.local.get.mockResolvedValue({
      [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { cadence: 'weekly', snoozedUntil: 4_000 },
    });

    await resumeBackupNudge();

    expect((globalThis as any).chrome.storage.local.set).toHaveBeenCalledWith({
      [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { cadence: 'weekly', snoozedUntil: null },
    });
  });

  it('撤销时读失败就放弃写入——把降级出来的默认档写回去等于替用户改回 strict', async () => {
    (globalThis as any).chrome.storage.local.get.mockRejectedValue(new Error('storage unavailable'));

    await resumeBackupNudge();

    expect((globalThis as any).chrome.storage.local.set).not.toHaveBeenCalled();
  });

  it('默认档不自动静默：strict 逐字节等于改造前的行为（零新增落盘写入）', () => {
    expect(AUTO_SILENCE_MS_OF_CADENCE.strict).toBeNull();
    expect(AUTO_SILENCE_MS_OF_CADENCE.bannerOff).toBeNull();
    expect(AUTO_SILENCE_MS_OF_CADENCE.weekly).toBe(BACKUP_NUDGE_SNOOZE_MS);
    // 文案念出的天数与毫秒值同源，改一处不会让另一处变成谎话
    expect(BACKUP_NUDGE_SNOOZE_DAYS).toBe(7);
    expect(BACKUP_NUDGE_SNOOZE_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});
