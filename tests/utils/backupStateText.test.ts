import { describe, expect, it } from 'vitest';
import { registerMessages } from '@/utils/i18n';
import zhOptions from '@/utils/i18n/locales/zh-CN/options.json';
import enOptions from '@/utils/i18n/locales/en/options.json';
import type { BackupChipState, BackupVaultVerdict } from '@/utils/backup/changeDetection';
import {
  describeBackupActionLabel,
  describeBackupChipDetail,
  describeBackupChipText,
  describeVaultBackupState,
} from '@/utils/backup/backupStateText';

/**
 * 备份档位文案层
 *
 * 这批函数原先埋在 `HeaderBar.vue` 的 `<script>` 里，随「徽标点击改成两库面板」一并抽到
 * `utils/backup/backupStateText`——搬迁的风险是把「一库绿一库红时补不补库名标签」这类
 * 条件写反，而视觉回归测试只看渲染结果、不看措辞。这里把措辞本身钉住：
 *
 * 1. 四档各有各的文字，颜色不是唯一通道（无障碍前提）；
 * 2. 最差库是个人信息库且两库档位不同时才补库名标签，相同则不补；
 * 3. 每库的动作文案点名自己那份文件形态，`.aph` 与 `.aphid` 不许互换。
 */

registerMessages('zh-CN', zhOptions as Record<string, string>);
registerMessages('en', enOptions as Record<string, string>);

/** 造一个徽标状态：只关心 perVault 与 worstVault，其余取默认 */
const chipOf = (
  passwords: BackupVaultVerdict,
  identity: BackupVaultVerdict,
  worstVault: 'passwords' | 'identity' = 'passwords',
): BackupChipState => ({
  visible: true,
  level: 'urgent',
  worstVault,
  perVault: {
    passwords: { verdict: passwords, ageDays: passwords === 'never' ? null : 5 },
    identity: { verdict: identity, ageDays: identity === 'never' ? null : 3 },
  },
  ageDays: 5,
});

describe('describeVaultBackupState 四档措辞', () => {
  it('每一档说出不同的话，不靠颜色区分', () => {
    const texts = (['never', 'pending', 'stale', 'ok', 'hidden'] as const).map(verdict =>
      describeVaultBackupState({ verdict, ageDays: verdict === 'never' ? null : 5 }),
    );
    expect(new Set(texts).size, `档位措辞出现重复：${texts.join(' / ')}`).toBe(texts.length);
    expect(describeVaultBackupState({ verdict: 'never', ageDays: null })).toBe('从未备份');
    expect(describeVaultBackupState({ verdict: 'pending', ageDays: 5 })).toBe('待备份');
    expect(describeVaultBackupState({ verdict: 'stale', ageDays: 5 })).toBe('5 天未备份');
    expect(describeVaultBackupState({ verdict: 'hidden', ageDays: null })).toBe('无条目');
  });

  it('ok 档按天数换措辞：当天是「今日已备份」，跨天说「N 天前已备份」', () => {
    expect(describeVaultBackupState({ verdict: 'ok', ageDays: 0 })).toBe('今日已备份');
    expect(describeVaultBackupState({ verdict: 'ok', ageDays: 9 })).toBe('9 天前已备份');
  });
});

describe('describeBackupChipText 徽标可见文字', () => {
  it('最差库是密码库时不补库名标签，读起来就是整库的状态', () => {
    expect(describeBackupChipText(chipOf('pending', 'ok'))).toBe('待备份');
  });

  it('最差库是个人信息库且两库档位不同 → 必须点出「个人信息」，否则用户以为整库都没备', () => {
    expect(describeBackupChipText(chipOf('ok', 'never', 'identity'))).toBe('个人信息 · 从未备份');
  });

  it('两库同档时不补标签——说了反而暗示只有一库是这样', () => {
    expect(describeBackupChipText(chipOf('pending', 'pending', 'identity'))).toBe('待备份');
  });
});

describe('describeBackupChipDetail 两库明细', () => {
  it('两行都在，空库也被陈述，不让徽标替它报平安', () => {
    const detail = describeBackupChipDetail(chipOf('hidden', 'never', 'identity'));
    expect(detail).toContain('密码库：无条目');
    expect(detail).toContain('个人信息库：从未备份');
  });
});

describe('describeBackupActionLabel 动作文案点名哪份文件', () => {
  it('两个库各指自己那份，不写成同一个文件', () => {
    expect(describeBackupActionLabel('passwords')).toBe('导出 .aph');
    expect(describeBackupActionLabel('identity')).toBe('导出 .aphid');
  });
});
