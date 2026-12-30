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

    <!-- 降噪的落点放在这里而不是另开一个设置弹窗：用户来点徽标的那一刻就是「别老催我」这个念头
         发生的时候，为它跑一趟「安全设置」要先做一次归类判断。三档按打扰强度从紧到松排列，
         默认选中 `strict`（= 改造前的行为），改档只影响横幅、不影响上面这两行状态。 -->
    <div class="backup-chip-panel__cadence">
      <span
        id="backup-cadence-label"
        class="backup-chip-panel__cadence-label"
        >{{ t('options.backupChip.cadenceLabel') }}</span
      >
      <el-radio-group
        :model-value="cadence"
        size="small"
        aria-labelledby="backup-cadence-label"
        @change="handleCadenceChange"
      >
        <el-radio-button value="strict">
          {{ t('options.backupChip.cadenceStrict') }}
        </el-radio-button>
        <el-radio-button value="weekly">
          {{ t('options.backupChip.cadenceWeekly') }}
        </el-radio-button>
        <el-radio-button value="bannerOff">
          {{ t('options.backupChip.cadenceOff') }}
        </el-radio-button>
      </el-radio-group>
      <p class="backup-chip-panel__cadence-hint">
        {{ t('options.backupChip.cadenceHint') }}
      </p>
      <!-- 延后与节奏共用同一个字段，所以「每次改动」高亮着、横幅却一声不吭，而且屏上没有任何
           地方能反悔——想撤销只能靠切一档再切回来。这一行把那段隐藏的静默期说出口并给一步撤销。
           只在「每次改动」档、且横幅此刻确实没响时出现（判据见 `bannerSnoozeDisclosure`）：
           另外两档的控件自己已经解释了现在为什么不弹，再补一句只会变成面板里的第三行状态。 -->
      <p
        v-if="snoozedUntil"
        class="backup-chip-panel__snoozed"
      >
        <span class="backup-chip-panel__snoozed-text">
          {{
            t('options.backupChip.snoozedUntil', {
              days: BACKUP_NUDGE_SNOOZE_DAYS,
              date: formatDate(snoozedUntil),
            })
          }}
        </span>
        <el-button
          link
          size="small"
          @click="$emit('resumeSnooze')"
        >
          {{ t('options.backupChip.snoozeResume') }}
        </el-button>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from '@/utils/i18n';
import type { BackupChipState, BackupReminderCadence, BackupVaultKind } from '@/utils/backup/changeDetection';
import { backupLevelOfVerdict } from '@/utils/backup/changeDetection';
import { describeBackupActionLabel, describeVaultBackupState, vaultLabelOf } from '@/utils/backup/backupStateText';
import { BACKUP_NUDGE_SNOOZE_DAYS } from '@/utils/storage/backupReminder';
import { formatDate } from '@/utils/dateFormat';

/**
 * 备份徽标的两库操作面板
 *
 * 徽标点开的落点。此前点击是「按最差那一档单路分派」：最差库是个人信息库就跳库内弹窗，
 * 否则直接导 `.aph`——用户点之前不知道会被送去哪里，备完一份也不知道另一份还欠着。
 * 这里把判据早就算好的 `perVault` 明细变成可点动作：一行一库，状态 + 对应的导出入口。
 * 面板底部另有一档「横幅提醒节奏」：徽标是常驻状态、横幅是一次打扰，用户想调的是后者，
 * 本组件只把选择交出去，落盘与判据都在 `utils/storage/backupReminder` 与 `utils/backup` 里。
 *
 * 纯展示：不读 storage、不碰加密。导出与跳库沿用父层已有的两条链路（`backupExport` 命令与
 * `openIdentity`），本组件不新增任何数据访问面——徽标那条「绝不为提醒解密任何数据」的边界
 * 到此为止，真正要导的时候才付解密成本。
 */
const props = defineProps<{
  /** 徽标档位状态，与头部徽标同一份判据结果 */
  chip: BackupChipState;
  /** 当前横幅提醒节奏（回显用户上一次的选择） */
  cadence: BackupReminderCadence;
  /**
   * 此刻确实正在被静默、且面板上没有别的控件能解释它的延后截止；null 表示无需披露
   *
   * 判据在 `bannerSnoozeDisclosure`，由页面层连同本拍的出声结果一起算好喂进来：本组件因此不需要
   * 知道「哪一档该披露、横幅响着时不披露」这两条规则，也不会出现面板与横幅各判一次静默——
   * 「从未备份」那一档不吃延后，此时若仍念一句「安静到 X 日」就是当着用户的面撒谎。
   * 传进来的是一个纯时间戳，这里只负责念出日期。
   */
  snoozedUntil: number | null;
}>();

/**
 * 用户点了哪一库的导出 / 改了提醒节奏：父层据此分派到既有链路与落盘
 *
 * 节奏改动不在组件内本地暂存，选择只从 `cadence` prop 回显：本组件因此不可能出现
 * 「界面已经勾上新档、存储里还是旧档」的私有状态，最坏情况是写盘失败后下次打开管理页
 * 自动回到真实值（写失败已由 `utils/storage/backupReminder` 记日志）。
 */
const emit = defineEmits<{
  action: [vault: BackupVaultKind];
  cadenceChange: [cadence: BackupReminderCadence];
  /** 用户要撤销那次延后：只交出「把静默收掉」这一步，落盘与内存都在页面层 */
  resumeSnooze: [];
}>();

const { t } = useI18n();

/** 行序固定「密码库 → 个人信息库」，与徽标 tooltip 的两行同一读法 */
const VAULTS = ['passwords', 'identity'] as const;

/** EP 的 `change` 回抛的是选中值，收窄成本组件真正认识的三档 */
const handleCadenceChange = (value: string | number | boolean): void => {
  if (value === 'strict' || value === 'weekly' || value === 'bannerOff') {
    emit('cadenceChange', value);
  }
};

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

/* 降噪设置与上面的两库状态之间划一条分隔：它改的是「多久打扰你一次」，
   不是「你欠不欠备份」，视觉上必须与那两行分属两段，否则会被读成第三行状态。 */
.backup-chip-panel__cadence {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 10px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.backup-chip-panel__cadence-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--aph-text-primary);
}

.backup-chip-panel__cadence-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--aph-text-secondary);
}

/* 延后回显是一段「现在正处于什么状态」，不是第三档说明文字，所以取主文本色；
   撤销入口跟在句尾，随文字换行而不与日期串挤成两行。 */
.backup-chip-panel__snoozed {
  display: flex;
  flex-wrap: wrap;
  gap: 0 6px;
  align-items: baseline;
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--aph-text-primary);
}

.backup-chip-panel__snoozed :deep(.el-button.is-link) {
  height: auto;
  padding: 0;
  font-size: 12px;
}

/* 三档标签各 4 个汉字，等宽排布比自然宽度整齐，也不会让最宽那档看着像当前选项 */
.backup-chip-panel__cadence :deep(.el-radio-group) {
  display: flex;
  width: 100%;
}

.backup-chip-panel__cadence :deep(.el-radio-button) {
  flex: 1;
}

.backup-chip-panel__cadence :deep(.el-radio-button__inner) {
  width: 100%;
  font-size: 12px;
}

/* 白底面板上的状态灯：取 EP 语义色（与横幅底色同一族），不用徽标里那支 #86efac——
   它靠半透明蓝底才立得住，落到白底上对比度不够。空库用中性灰，不报平安也不报警。
   色相分界与头部徽标一致：琥珀=期间没改过（stale），红=有新数据正冒着丢失（pending / never），
   面板里 urgent 与 critical 都是红点，靠每行自己的状态文字区分，不再多造一档颜色。 */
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

.backup-chip-panel__dot--warning {
  background: var(--el-color-warning);
}

.backup-chip-panel__dot--urgent {
  background: var(--el-color-danger);
}

.backup-chip-panel__dot--critical {
  background: var(--el-color-danger);
  box-shadow: 0 0 0 3px var(--el-color-danger-light-8);
}
</style>
