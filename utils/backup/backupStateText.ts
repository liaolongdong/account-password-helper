/**
 * 备份档位的文案层（把判据结果翻译成人话）
 *
 * 与 `changeDetection.ts` 分开放的理由：那边是刻意零依赖的纯判据（content / background 也要引），
 * 这边依赖 i18n，只服务 Vue UI。原先这三个函数写在 `HeaderBar.vue` 的 `<script>` 里，
 * 徽标要点、tooltip 要点、面板每一行也要点——同一个「档位怎么念」在两份文件里各写一遍，
 * 改档位措辞就会只改到一处。抽到这里后，头部徽标与徽标面板共用同一份口径。
 *
 * 「不能只用颜色表达状态」这条无障碍前提依赖本模块：四档各有各的措辞，颜色只是冗余通道。
 *
 * @module utils/backup/backupStateText
 */
import { t } from '@/utils/i18n';
import type { BackupChipState, BackupVaultChipDetail, BackupVaultKind } from './changeDetection';
import { BACKUP_FILE_OF_VAULT } from './changeDetection';

/** 库名（徽标 tooltip、面板行标题、横幅副句共用，避免「密码库 / 账号密码」两种叫法并存） */
export const vaultLabelOf = (vault: BackupVaultKind): string =>
  vault === 'identity' ? t('options.header.backupChipIdentityLabel') : t('options.header.backupChipPasswordsLabel');

/**
 * 单库档位 → 该库的状态文案
 *
 * `stale` 与 `ok` 都带天数，区别在颜色与「未 / 已」两个字的语义，不靠颜色单独表达状态。
 */
export const describeVaultBackupState = (detail: BackupVaultChipDetail): string => {
  switch (detail.verdict) {
    case 'never':
      return t('options.header.backupChipNever');
    case 'pending':
      return t('options.header.backupChipPending');
    case 'stale':
      return t('options.header.backupChipStale', { days: detail.ageDays ?? 0 });
    case 'ok':
      return (detail.ageDays ?? 0) <= 0
        ? t('options.header.backupChipToday')
        : t('options.header.backupChipDays', { days: detail.ageDays ?? 0 });
    default:
      return t('options.header.backupChipEmpty');
  }
};

/**
 * 徽标可见文字：取最差库的状态
 *
 * 最差库不是默认被读到的「密码库」时才补库名标签——否则「个人信息库从未备份」
 * 会被读成整库都没备份，而反过来一库绿一库红时，徽标也必须说清红在哪。
 */
export const describeBackupChipText = (chip: BackupChipState): string => {
  const state = describeVaultBackupState(chip.perVault[chip.worstVault]);
  if (chip.worstVault === 'identity' && chip.perVault.identity.verdict !== chip.perVault.passwords.verdict) {
    return `${t('options.header.backupChipIdentityTag')} · ${state}`;
  }
  return state;
};

/** 徽标 `aria-label` 的明细：两库各自陈述，空库也写出来，不让徽标替它报平安 */
export const describeBackupChipDetail = (chip: BackupChipState): string =>
  (['passwords', 'identity'] as const)
    .map(vault =>
      t('options.header.backupChipVaultState', {
        vault: vaultLabelOf(vault),
        state: describeVaultBackupState(chip.perVault[vault]),
      }),
    )
    .join(' · ');

/** 某库的备份动作文案：点名它导出的那个文件形态，不写死 `.aph` */
export const describeBackupActionLabel = (vault: BackupVaultKind): string =>
  t('options.backupChip.action', { file: BACKUP_FILE_OF_VAULT[vault] });

/**
 * 「欠备份」这一档按天数念出来的说法，供横幅标题与副行共用
 *
 * 与 `describeVaultBackupState` 的分工：那边按 `verdict` 说话，而横幅够格出现的两档
 * （`never` / `pending`）里，pending 只会念出「待备份」、不带天数——横幅要说清「还欠几天」，
 * 所以这里直接吃 `ageDays`。`null` 是「从未备份」（那时无天数可念），`0` 是当天备完又改了内容，
 * 说「0 天未备份」是句怪话，退回面板那句「待备份」，两处措辞就此对齐。
 */
export const describeOwedVaultState = (ageDays: number | null): string => {
  if (ageDays === null) return t('options.header.backupChipNever');
  if (ageDays <= 0) return t('options.header.backupChipPending');
  return t('options.header.backupChipStale', { days: ageDays });
};

/** 横幅标题：`{库名}：{还欠几天}`，与徽标 tooltip、面板行读同一份 `{vault}：{state}` 模板 */
export const describeOwedVaultTitle = (vault: BackupVaultKind, ageDays: number | null): string =>
  t('options.header.backupChipVaultState', { vault: vaultLabelOf(vault), state: describeOwedVaultState(ageDays) });
