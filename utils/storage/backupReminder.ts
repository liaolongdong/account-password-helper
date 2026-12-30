import { logger } from '@/utils/logger';
import { STORAGE_KEYS } from '@/utils/storageKeys';
import type { BackupReminderCadence } from '@/utils/backup/changeDetection';

/**
 * 备份横幅的提醒偏好（用户选的节奏 + 一次延后的截止时间）
 *
 * 只有两个字段：一个枚举与一个时间戳，不含账号、条目数、备份时间或任何库内内容，
 * 也不上传，因此不构成隐私面。
 *
 * 为什么和「本次不再提示」分开放：那个标记落在 `chrome.storage.session`（见
 * `utils/backup/nudgeDismissal.ts`），说的是「这一次开机别再说」；这里说的是
 * 「以后多久说一次」，刷新与重开浏览器都必须活下来，只能落盘。
 */
export interface BackupReminderState {
  /** 提醒节奏，缺省 `strict` = 改造前的既有行为 */
  cadence: BackupReminderCadence;
  /** 延后截止：到点前不再自动弹横幅；null 表示没有待生效的延后 */
  snoozedUntil: number | null;
}

/** 手动「稍后提醒」与 `weekly` 档共用的静默时长 */
export const BACKUP_NUDGE_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

/** 文案里念出的天数，与 `BACKUP_NUDGE_SNOOZE_MS` 同源，改一处不会让另一处变成谎话 */
export const BACKUP_NUDGE_SNOOZE_DAYS = BACKUP_NUDGE_SNOOZE_MS / (24 * 60 * 60 * 1000);

/**
 * 各档在横幅出现一次之后自动写入的静默时长；`null` 表示不自动静默
 *
 * `strict` 必须是 `null`：默认档要在**零新增落盘写入**的前提下逐字节等于改造前的行为，
 * 否则「默认保持现状」只是句口号。`bannerOff` 也不需要时间戳——它靠节奏本身就不出声。
 */
export const AUTO_SILENCE_MS_OF_CADENCE: Record<BackupReminderCadence, number | null> = {
  strict: null,
  weekly: BACKUP_NUDGE_SNOOZE_MS,
  bannerOff: null,
};

const CADENCES: readonly BackupReminderCadence[] = ['strict', 'weekly', 'bannerOff'];

const DEFAULT_STATE: BackupReminderState = { cadence: 'strict', snoozedUntil: null };

/** 把不可信的时间戳收敛为 null 或正数 */
function asPositiveTimestamp(input: unknown): number | null {
  return typeof input === 'number' && Number.isFinite(input) && input > 0 ? input : null;
}

/** 把不可信的枚举值收敛回默认档：脏数据不能让用户永远收不到提醒 */
function asCadence(input: unknown): BackupReminderCadence {
  return CADENCES.includes(input as BackupReminderCadence) ? (input as BackupReminderCadence) : 'strict';
}

/** 把 storage 里的不可信数据收敛为合法状态 */
export function normalizeBackupReminderState(value: unknown): BackupReminderState {
  if (!value || typeof value !== 'object') return { ...DEFAULT_STATE };
  const { cadence, snoozedUntil } = value as { cadence?: unknown; snoozedUntil?: unknown };
  return { cadence: asCadence(cadence), snoozedUntil: asPositiveTimestamp(snoozedUntil) };
}

/**
 * 读取提醒偏好（展示与判据用，失败降级为默认档）
 *
 * 降级方向刻意选「更爱说话」那一侧：读不到就当用户没降噪，横幅照常出现。
 * 写入路径不要用这个——降级值会被当成「没有值」写回去，抹掉用户已经选好的节奏。
 */
export async function getBackupReminderState(): Promise<BackupReminderState> {
  try {
    return await readBackupReminderStateOrThrow();
  } catch (error) {
    logger.debug('读取备份提醒节奏失败（按默认档处理）:', error);
    return { ...DEFAULT_STATE };
  }
}

/** 读取原始状态，读失败直接抛；只有需要「先读再合并」的写入路径用它 */
async function readBackupReminderStateOrThrow(): Promise<BackupReminderState> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.BACKUP_REMINDER_STATE);
  return normalizeBackupReminderState(result[STORAGE_KEYS.BACKUP_REMINDER_STATE]);
}

/**
 * 切换提醒节奏，同时清掉待生效的延后
 *
 * 整键覆盖写（不需要先读）：本键只有这两个字段，且这次改动就要立刻生效。
 * 不清 `snoozedUntil` 的话，从 `weekly` 换回 `strict` 的用户最长还要再等 7 天才看到
 * 第一条横幅——他刚刚明确说过要更频繁，不能拿一条上一档留下的静默期挡回去。
 */
export async function setBackupReminderCadence(cadence: BackupReminderCadence): Promise<void> {
  try {
    await chrome.storage.local.set({ [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { cadence, snoozedUntil: null } });
  } catch (error) {
    logger.error('保存备份提醒节奏失败:', error);
  }
}

/**
 * 延后横幅到 `until` 之前不再出现
 *
 * 读失败时放弃本次延后，而不是把降级出来的默认档写回去：后者等于替用户把 `weekly`
 * 改回 `strict`，比少延后一次严重得多。写失败也只记日志——延后是「少说一句」，
 * 没落盘的最坏结果是多被提醒一次，与降噪诉求同向、不构成风险。
 */
export async function snoozeBackupNudge(until: number): Promise<void> {
  try {
    const current = await readBackupReminderStateOrThrow();
    await chrome.storage.local.set({
      [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { ...current, snoozedUntil: until },
    });
  } catch (error) {
    logger.error('保存备份提醒延后截止失败:', error);
  }
}

/**
 * 撤销待生效的延后，保留用户选的节奏（徽标面板上那枚「撤销延后」）
 *
 * 与 `snoozeBackupNudge` 对称：先读再合并，只把 `snoozedUntil` 收回 null。这里不能用
 * `setBackupReminderCadence` 代替——那会把用户选好的 `weekly` 一并改回 `strict`，
 * 而用户此刻要撤销的只是延后，不是节奏。读失败时放弃本次改动，理由与延后侧一致。
 */
export async function resumeBackupNudge(): Promise<void> {
  try {
    const current = await readBackupReminderStateOrThrow();
    await chrome.storage.local.set({
      [STORAGE_KEYS.BACKUP_REMINDER_STATE]: { ...current, snoozedUntil: null },
    });
  } catch (error) {
    logger.error('撤销备份横幅延后失败:', error);
  }
}
