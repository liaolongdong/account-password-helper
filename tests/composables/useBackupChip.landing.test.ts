/**
 * 备份「落袋」信号的回归测试（useBackupChip）
 *
 * 用户反馈「待备份提醒太频繁」的另一半解法是给完成时刻一个确认，而确认必须是**真**确认。
 * 这里钉住三条只有运行时能证明的行为：
 *
 * 1. 备份时间戳向前落盘才算「刚补齐」，页面初读拿到的既有值不算——否则每次进管理页
 *    都会播一次动画，把「确认」变成新的噪音；
 * 2. 只补齐一库时不庆祝：档位仍是待备份，此刻放绿色涟漪就是在谎报安全；
 * 3. 备份键的推进**不得**置位 `mutatedThisSession`。这个标志位的意思是「本会话改过数据」，
 *    它是「待备份」档轻提醒的出声前提；一旦导出动作把自己算成一次改动，用户刚备完
 *    下一次改动就会被立刻推一条横幅，正是本次改版要治的过度打扰。
 *
 * `firstBackupEver` 另有一层含义：它只在进页面时确实一份备份都没有才成立，
 * 所以「第一次」这句话每台机器只说一次，说过的用户不会再被打扰。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, type EffectScope } from 'vue';
import { useBackupChip } from '@/composables/useBackupChip';
import { STORAGE_KEYS } from '@/utils/storageKeys';

/** `chrome.storage.onChanged` 的派发签名 */
type StorageChangeHandler = (
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: chrome.storage.AreaName,
) => void;

const DAY = 86_400_000;

/**
 * 装一份只覆盖本模块用到的 storage 面的 chrome 桩
 *
 * 每个用例新建实例：`write` 之后要断言「监听器收到的是新值」，同引用返回会让这类断言
 * 只测到引用相等（沿用 `useSearchHistory.test.ts` 的口径）。
 */
function installChromeStub(initial: Record<string, unknown>) {
  const store = { ...initial };
  const listeners: StorageChangeHandler[] = [];
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        get: vi.fn(async (keys: string[]) =>
          Object.fromEntries(keys.filter(key => key in store).map(key => [key, store[key]])),
        ),
      },
      onChanged: {
        addListener: vi.fn((handler: StorageChangeHandler) => listeners.push(handler)),
        removeListener: vi.fn((handler: StorageChangeHandler) => {
          const at = listeners.indexOf(handler);
          if (at >= 0) listeners.splice(at, 1);
        }),
      },
    },
  };
  return {
    /** 落盘并广播，等价于「另一个上下文刚写完这个键」 */
    write: (patch: Record<string, unknown>): void => {
      Object.assign(store, patch);
      const changes: Record<string, chrome.storage.StorageChange> = {};
      for (const [key, newValue] of Object.entries(patch)) changes[key] = { newValue };
      for (const handler of [...listeners]) handler(changes, 'local');
    },
  };
}

/** 在真实响应式作用域里挂载徽标，返回其对外信号与用例驱动器 */
async function mountChip(initial: Record<string, unknown>, passwordCount: number) {
  const stub = installChromeStub(initial);
  const scope: EffectScope = effectScope();
  const chip = scope.run(() => useBackupChip())!;
  chip.setPasswordCount(passwordCount);
  await chip.refresh();
  return { ...chip, stub, scope };
}

describe('useBackupChip 的落袋信号', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('导出落盘的那一刻才庆祝，且不把这次导出算成本页改过数据', async () => {
    const now = Date.now();
    const { landTick, firstBackupEver, mutatedThisSession, backupChip, stub } = await mountChip(
      { [STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT]: now - 3 * DAY },
      3,
    );
    expect(backupChip.value.level).toBe('critical');
    expect(mutatedThisSession.value, '初读的时间戳不该算变更').toBe(false);
    expect(landTick.value, '进页面就庆祝一次：每次打开都会闪').toBe(0);

    stub.write({ [STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT]: now });

    expect(backupChip.value.level).toBe('ok');
    expect(landTick.value, '备份补齐后没有任何落袋反馈').toBe(1);
    expect(mutatedThisSession.value, '导出把自己算成一次数据改动：下一次改动会被立刻推横幅').toBe(false);
    expect(firstBackupEver.value, '这台机器上的第一次备份没被认出来').toBe(true);
  });

  it('只补齐一库时不庆祝，但第一次有备份仍然说一次', async () => {
    const now = Date.now();
    const { landTick, firstBackupEver, backupChip, stub } = await mountChip(
      {
        [STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT]: now - DAY,
        [STORAGE_KEYS.IDENTITY]: [{}, {}],
      },
      3,
    );
    expect(backupChip.value.level).toBe('critical');

    // 密码库那份 .aph 导完了，身份库还空着：档位仍是最差那档，庆祝就是撒谎
    stub.write({ [STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT]: now });
    expect(backupChip.value.level).toBe('critical');
    expect(landTick.value).toBe(0);
    expect(firstBackupEver.value, '手里已经有文件了，这句提醒不该省').toBe(true);

    // 第二份补齐，档位翻绿，这一次才值得演
    stub.write({ [STORAGE_KEYS.LAST_IDENTITY_BACKUP_AT]: now });
    expect(backupChip.value.level).toBe('ok');
    expect(landTick.value).toBe(1);
  });

  it('进页面时已有备份记录：不再庆祝，也不再宣称第一次', async () => {
    const now = Date.now();
    const { landTick, firstBackupEver, stub } = await mountChip(
      {
        [STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT]: now - DAY,
        [STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT]: now - 2 * DAY,
      },
      3,
    );
    expect(landTick.value).toBe(0);
    expect(firstBackupEver.value).toBe(false);

    stub.write({ [STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT]: now });
    expect(landTick.value, '老用户重新导出时该有确认').toBe(1);
    expect(firstBackupEver.value, '「第一次」这句话被说了第二遍').toBe(false);
  });

  it('时间戳原地不动或倒退都不算落盘', async () => {
    const now = Date.now();
    const { landTick, firstBackupEver, stub } = await mountChip(
      { [STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT]: now - DAY, [STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT]: now - 2 * DAY },
      3,
    );

    stub.write({ [STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT]: now - DAY });
    stub.write({ [STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT]: now - 2 * DAY });

    expect(landTick.value, '相等或倒退的时间戳被当成了新的一次备份').toBe(0);
    expect(firstBackupEver.value).toBe(false);
  });

  it('作用域停止后监听器回收，不再累积状态', async () => {
    const now = Date.now();
    const { landTick, stub, scope } = await mountChip({ [STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT]: now - DAY }, 2);

    scope.stop();
    stub.write({ [STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT]: now });

    expect(landTick.value, '监听器没随作用域摘掉，反复进出管理页会累积').toBe(0);
  });
});
