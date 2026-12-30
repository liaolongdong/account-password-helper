<template>
  <section
    class="backup-nudge"
    :class="`backup-nudge--${state}`"
    role="status"
    aria-labelledby="backup-nudge-title"
  >
    <el-icon
      class="backup-nudge__icon"
      aria-hidden="true"
    >
      <CircleCloseFilled v-if="state === 'never'" />
      <WarningFilled v-else />
    </el-icon>
    <div class="backup-nudge__text">
      <h3
        id="backup-nudge-title"
        class="backup-nudge__title"
      >
        {{ title }}
      </h3>
      <p class="backup-nudge__desc">
        {{ state === 'never' ? t('options.backupNudge.never', { file }) : t('options.backupNudge.stale', { file }) }}
      </p>
      <!-- 另一库不再用一句散文回指「这里点名的这份」——那是全横幅唯一读不出主语的地方。
           改成与徽标面板同构的一行：库名 + 还欠几天 + 它自己的导出入口，
           于是「先备哪一份」由用户点出来，而不是由横幅替他猜。 -->
      <div
        v-if="otherVault"
        class="backup-nudge__other"
      >
        <span class="backup-nudge__other-vault">{{ otherVaultLabel }}</span>
        <span>· {{ otherVaultState }}</span>
        <el-button
          size="small"
          @click="backupOtherVault"
        >
          {{ otherVaultAction }}
        </el-button>
      </div>
    </div>
    <div class="backup-nudge__actions">
      <el-button
        type="primary"
        size="small"
        @click="$emit('backup', vault)"
      >
        {{ primaryAction }}
      </el-button>
      <!-- 两档状态各给一个出口，给的力度不同：
           「从未备份」只给「本次不再提示」——一次都没备过是唯一不可挽回的档位，可以这一次别说，
           但不该由这条横幅顺手把以后也关掉；
           「改过没备」给的是延后 {days} 天——同一句话在同一次开机里被关掉、下次打开又原样出现，
           正是用户反馈的「太频繁」，所以这个按钮必须说到做到（落盘，刷新与重开浏览器都算）。 -->
      <el-button
        v-if="state === 'never'"
        link
        size="small"
        @click="$emit('dismiss')"
      >
        {{ t('options.backupNudge.dismiss') }}
      </el-button>
      <el-button
        v-else
        link
        size="small"
        @click="$emit('snooze')"
      >
        {{ t('options.backupNudge.snooze', { days: BACKUP_NUDGE_SNOOZE_DAYS }) }}
      </el-button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { CircleCloseFilled, WarningFilled } from '@element-plus/icons-vue';
import { useI18n } from '@/utils/i18n';
import type { BackupVaultKind } from '@/utils/backup/changeDetection';
import { BACKUP_FILE_OF_VAULT } from '@/utils/backup/changeDetection';
import {
  describeBackupActionLabel,
  describeOwedVaultState,
  describeOwedVaultTitle,
  vaultLabelOf,
} from '@/utils/backup/backupStateText';
import { BACKUP_NUDGE_SNOOZE_DAYS } from '@/utils/storage/backupReminder';

/**
 * 会话内备份轻提醒（R1）
 *
 * 纯展示：什么时候出现由调用方按「徽标档位 + 本次会话是否真的改过数据 + 用户选的提醒节奏」
 * 决定（判据在 `utils/backup/changeDetection`，节奏与延后落在
 * `chrome.storage.local`，见 `utils/storage/backupReminder`），本组件只负责说出来，
 * 并按档位给出力度不同的出口。刷新与重开管理页都不会把同一条提醒再推一遍。
 * 与「安全起步清单」互斥出现——清单在场时它已经说了同一件事，不叠第二条横幅。
 *
 * 两库是两份互不覆盖的备份，所以横幅的主按钮一次只推一份；`otherVault` 那一行只把下一份
 * 是谁、还欠几天、导哪个文件摆出来，点它才走那一库的出口。标题与副行都从
 * `backupStateText` 取措辞，与头部徽标、徽标面板同字，避免同一个库在三处三种说法。
 */
const props = defineProps<{
  /** `never` = 一次都没通过自检导出过；`stale` = 有备份但期间又改过 / 太久没备 */
  state: 'never' | 'stale';
  /** 距上次成功备份的整天数，仅 `stale` 档使用；`never` 档无天数可念 */
  days: number;
  /** 欠的是哪一份备份：两库互不覆盖，文案必须点名对应的文件形态 */
  vault: BackupVaultKind;
  /** 另一库此刻也到了该备份的时候（`never` / `pending`）；为空则不提第二份 */
  otherVault?: BackupVaultKind | null;
  /** 那一库距上次成功备份的整天数，`never` 档为 null；与 `otherVault` 同步为空 */
  otherAgeDays?: number | null;
}>();

/**
 * `dismiss` 只让这一次开机闭嘴（内存），`snooze` 延后若干天（落盘）：两个动作的有效期不同，
 * 合成一个就没法把按钮文案写诚实。
 *
 * `backup` 带着库名出来：横幅里有两枚导出按钮，各指一份文件，接收方不能再回头猜「当前那一库」。
 */
const emit = defineEmits<{
  backup: [vault: BackupVaultKind];
  dismiss: [];
  snooze: [];
}>();

const { t } = useI18n();

/**
 * 库 → 备份文件形态与库名都取自 `utils/backup` 的公共口径：横幅与徽标面板点名的是同一件事，
 * 各写一遍三元迟早漂移成「这边说 .aph、那边说 .aphid」。
 */
const file = computed(() => BACKUP_FILE_OF_VAULT[props.vault]);

/**
 * 标题点名欠备份的那一库。`never` 档恒无天数（判据里 `days` 为 0），所以按 null 交给
 * `describeOwedVaultState` 换成「从未备份」；`stale` 档当天备完又改过内容时 `days` 也是 0，
 * 同一份推导把它退回「待备份」，横幅就不会说「0 天未备份」这种怪话。
 */
const title = computed(() => describeOwedVaultTitle(props.vault, props.state === 'never' ? null : props.days));

/** 副行点名另一库，状态与文件名都跟着那一个库走，不能沿用主句的那一套 */
const otherVaultLabel = computed(() => vaultLabelOf(props.otherVault ?? props.vault));
const otherVaultState = computed(() => describeOwedVaultState(props.otherAgeDays ?? null));
const otherVaultAction = computed(() => describeBackupActionLabel(props.otherVault ?? props.vault));
const primaryAction = computed(() => describeBackupActionLabel(props.vault));

const backupOtherVault = (): void => {
  if (props.otherVault) emit('backup', props.otherVault);
};
</script>

<style scoped>
.backup-nudge {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 14px 18px;
  margin: 0 32px 16px;
  background: var(--el-color-warning-light-9);
  border: 1px solid var(--el-color-warning-light-7);
  border-radius: 12px;
}

.backup-nudge--never {
  background: var(--el-color-danger-light-9);
  border-color: var(--el-color-danger-light-7);
}

.backup-nudge__icon {
  flex-shrink: 0;

  /* 18px 图标在 24px 首行里光学居中：三块（图标 / 标题 / 动作）都从内容框顶边起，
     不再让动作块飘到多行文本的垂直正中。 */
  margin-top: 3px;
  font-size: 18px;
  color: var(--el-color-warning);
}

.backup-nudge--never .backup-nudge__icon {
  color: var(--el-color-danger);
}

.backup-nudge__text {
  flex: 1;
  min-width: 0;
}

.backup-nudge__title {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 600;
  line-height: 24px;
  color: var(--el-text-color-primary);
}

.backup-nudge__desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
}

/* 副行只说「下一份还欠着、要导哪个文件」这一件事，视觉上低正文一档就够了；刻意不降到
   `--el-text-color-secondary`——那个灰压在告警 / 危险浅底上只有约 2.6:1，不达 WCAG AA。
   库名加粗提到 primary 档，是为了让两库在同一张卡片里一眼分得开。 */
.backup-nudge__other {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-top: 6px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
}

.backup-nudge__other-vault {
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.backup-nudge__actions {
  display: flex;
  flex-shrink: 0;
  gap: 8px;
  align-items: center;
}

/* 两枚动作都要够 24×24 的最小命中区（WCAG 2.5.8）：EP 的 link 小按钮实测只有 18px 高，
   且它挨着主按钮、8px 间距也补不回「足够间距」那条豁免。 */
.backup-nudge__actions :deep(.el-button) {
  min-height: 24px;
}

.backup-nudge__actions :deep(.el-button.is-link) {
  padding: 4px 8px;
}

/* 副行那枚导出按钮同样是可点出口，命中区按同一条标准兜住；
   `flex-shrink: 0` 让窄屏折行时折的是状态文字，按钮不单独掉到下一行。 */
.backup-nudge__other :deep(.el-button) {
  flex-shrink: 0;
  min-height: 24px;
}

/* 左右基线：与搜索条 / 密码列表 / 安全起步清单共用同一条 32px 缩进，窄屏一起降到 16px。
   这里此前只写 `margin-bottom`，于是它是全页唯一贴着视口边缘通栏铺开的色块。 */
@media (width <= 768px) {
  .backup-nudge {
    margin-right: 16px;
    margin-left: 16px;
  }
}

/* 小屏：动作按钮换到下一行，不把正文挤成一列竖条 */
@media (width <= 720px) {
  .backup-nudge {
    flex-wrap: wrap;
  }

  .backup-nudge__actions {
    justify-content: flex-end;
    width: 100%;
  }
}
</style>
