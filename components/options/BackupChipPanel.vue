<template>
  <div class="backup-chip-panel">
    <h4 class="backup-chip-panel__title">
      {{ t('options.backupChip.title') }}
    </h4>
    <!-- 两库分列：一枚徽标只能报一个最坏值，「哪个库欠着、各该导哪份文件」必须逐行说清，
         否则用户按最坏那档导完一份，另一份依旧欠着而毫不知情 -->
    <ul class="backup-chip-panel__list">
      <li
        v-for="vault in VAULTS"
        :key="vault"
        class="backup-chip-panel__row"
      >
        <div class="backup-chip-panel__meta">
          <span class="backup-chip-panel__vault">
            <span
              class="backup-chip-panel__dot"
              :class="dotClass(vault)"
              aria-hidden="true"
            ></span>
            {{ vaultLabelOf(vault) }}
          </span>
          <span class="backup-chip-panel__state">{{ describeVaultBackupState(props.chip.perVault[vault]) }}</span>
        </div>
        <!-- 空库没有可备份的东西，不摆一枚按了没反应的按钮 -->
        <el-button
          v-if="props.chip.perVault[vault].verdict !== 'hidden'"
          size="small"
          @click="$emit('action', vault)"
        >
          {{ describeBackupActionLabel(vault) }}
        </el-button>
      </li>
    </ul>
    <p class="backup-chip-panel__note">
      {{ t('options.backupChip.note') }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from '@/utils/i18n';
import type { BackupChipState, BackupVaultKind } from '@/utils/backup/changeDetection';
import { backupLevelOfVerdict } from '@/utils/backup/changeDetection';
import { describeBackupActionLabel, describeVaultBackupState, vaultLabelOf } from '@/utils/backup/backupStateText';

/**
 * 备份徽标的两库操作面板
 *
 * 徽标点开的落点。此前点击是「按最差那一档单路分派」：最差库是个人信息库就跳库内弹窗，
 * 否则直接导 `.aph`——用户点之前不知道会被送去哪里，备完一份也不知道另一份还欠着。
 * 这里把判据早就算好的 `perVault` 明细变成可点动作：一行一库，状态 + 对应的导出入口。
 *
 * 纯展示：不读 storage、不碰加密。导出与跳库沿用父层已有的两条链路（`backupExport` 命令与
 * `openIdentity`），本组件不新增任何数据访问面——徽标那条「绝不为提醒解密任何数据」的边界
 * 到此为止，真正要导的时候才付解密成本。
 */
const props = defineProps<{
  /** 徽标档位状态，与头部徽标同一份判据结果 */
  chip: BackupChipState;
}>();

/** 用户点了哪一库的导出：父层据此分派到对应的既有链路 */
defineEmits<{
  action: [vault: BackupVaultKind];
}>();

const { t } = useI18n();

/** 行序固定「密码库 → 个人信息库」，与徽标 tooltip 的两行同一读法 */
const VAULTS = ['passwords', 'identity'] as const;

/**
 * 逐行状态灯的颜色档
 *
 * 走 `backupLevelOfVerdict` 而不是在本组件另写一张「verdict → 颜色」表：徽标整体取最差档、
 * 面板逐行取各自档，两处必须同源，否则「徽标红、面板那一行却绿」这种自相矛盾的显示没人能发现。
 * 空库不着色（无档位可言），只留一枚中性点。
 */
const dotClass = (vault: BackupVaultKind): string => {
  const level = backupLevelOfVerdict(props.chip.perVault[vault].verdict);
  return level ? `backup-chip-panel__dot--${level}` : '';
};
</script>

<style scoped>
.backup-chip-panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.backup-chip-panel__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--aph-text-primary);
}

.backup-chip-panel__list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.backup-chip-panel__row {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.backup-chip-panel__meta {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.backup-chip-panel__vault {
  display: flex;
  gap: 6px;
  align-items: center;
  font-size: 13px;
  color: var(--aph-text-primary);
}

.backup-chip-panel__state {
  /* 状态文字是这一行唯一的「为什么催我」，不能与库名同字号抢注意力 */
  padding-left: 14px;
  font-size: 12px;
  color: var(--aph-text-secondary);
}

.backup-chip-panel__note {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--aph-text-secondary);
}

/* 白底面板上的状态灯：取 EP 语义色（与横幅底色同一族），不用徽标里那支 #86efac——
   它靠半透明蓝底才立得住，落到白底上对比度不够。空库用中性灰，不报平安也不报警。 */
.backup-chip-panel__dot {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  background: var(--aph-icon-muted);
  border-radius: 50%;
}

.backup-chip-panel__dot--ok {
  background: var(--el-color-success);
}

.backup-chip-panel__dot--warning,
.backup-chip-panel__dot--urgent {
  background: var(--el-color-warning);
}

.backup-chip-panel__dot--critical {
  background: var(--el-color-danger);
}
</style>
