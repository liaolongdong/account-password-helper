<template>
  <el-dialog
    :model-value="modelValue"
    :title="t('identity.title')"
    width="760px"
    align-center
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
    @closed="handleClosed"
  >
    <div class="identity-content">
      <!-- 顶部工具栏：类别过滤 + 排序档位 + 搜索 + 添加 -->
      <div class="identity-toolbar">
        <el-radio-group
          v-model="categoryFilter"
          size="small"
          class="identity-toolbar__filter"
        >
          <el-radio-button value="all">{{ t('identity.filter.all') }}</el-radio-button>
          <el-radio-button value="person">{{ t('identity.category.person') }}</el-radio-button>
          <el-radio-button value="id_card">{{ t('identity.category.id_card') }}</el-radio-button>
          <el-radio-button value="bank_card">{{ t('identity.category.bank_card') }}</el-radio-button>
          <el-radio-button value="address">{{ t('identity.category.address') }}</el-radio-button>
        </el-radio-group>
        <!--
          排序档位：触发器只显示档位名，用途交给 tooltip + aria-label 说明，
          这样最宽的「Category」/「最近修改」也能收进 104px，把宽度留给高频的搜索框。
        -->
        <el-tooltip
          :content="t('identity.sortLabel')"
          :show-after="400"
          placement="top"
        >
          <el-select
            :model-value="sortMode"
            size="small"
            class="identity-toolbar__sort"
            :aria-label="t('identity.sortLabel')"
            @update:model-value="handleSortModeChange"
          >
            <el-option
              v-for="option in sortOptions"
              :key="option.value"
              :value="option.value"
              :label="option.label"
            />
          </el-select>
        </el-tooltip>
        <el-input
          v-model="keyword"
          :prefix-icon="Search"
          clearable
          :placeholder="t('identity.searchPlaceholder')"
          class="identity-toolbar__search"
        />
        <el-button
          type="primary"
          :icon="Plus"
          @click="$emit('add')"
        >
          {{ t('identity.add') }}
        </el-button>
      </div>

      <!--
        回程提示条：页面侧召唤进来时才出现，取完值一键回到刚才那一格。
        值本身仍走既有的逐字段/整卡复制通道，这里只是把「自己找回那个标签页、再点回输入框」
        那两次盲操作换掉——它不读库内数据，因此不构成新的身份库入口。
        文案点名来源站点：这枚按钮会切换标签页，说清它把人送去哪儿才算可预期。
        发现性不靠加重量：这一屏工具栏已经有一颗主色实心的「添加」，再放一颗就是两个焦点在抢，
        所以出口做成主题色文字按钮 + 返回图标；复制成功那一刻让图标向左轻推一下、按钮底短暂点亮
        （0.2s 一次，不放大、不闪烁、不画阴影）。reduced-motion 下这两下都不播，
        静态那一条腿（文字色 + 图标 + 点名站点）不依赖动效。
      -->
      <div
        v-if="returnAvailable"
        :class="['identity-return', { 'is-pulse': returnPulse }]"
      >
        <span class="identity-return__hint">{{ returnHint }}</span>
        <el-button
          class="identity-return__action"
          link
          size="small"
          :icon="Back"
          @click="$emit('returnToSource')"
        >
          {{ t('identity.return.action') }}
        </el-button>
      </div>

      <!-- 备份提醒条：有条目且自上次完整加密导出后有过变更时才显示（判据在 useIdentityVault） -->
      <el-alert
        v-if="identityBackupPending"
        type="info"
        :closable="false"
        :title="t('identity.backupReminder')"
        class="identity-reminder"
      />

      <!--
        放宽说明行：这一屏不是「搜到了值」，而是「这句话读作了某一格的名字」。
        不写这句就会变成一次静默的检索语义切换——用户打的是页面上那行字，
        看到的是几张没有值匹配的卡，只能靠猜。判据与 `searchRelaxed` 同源：
        放宽没产出条目时它是 false，空态那句「建一条同名自定义字段」继续说话。
      -->
      <p
        v-if="searchRelaxed"
        class="identity-relaxed"
      >
        {{ t('identity.searchRelaxed', { keyword: keyword.trim() }) }}
      </p>

      <!--
        选择栏（一行装下全部读数与批量动作）：全选 + 已选/总数摘要（驱动导出作用域）
        + 搜索命中数（仅过滤时）+ 条数上限指示（右推，与批量动作同组）
      -->
      <div
        v-if="rows.length > 0"
        class="identity-selectbar"
      >
        <el-checkbox
          :model-value="allVisibleSelected"
          :indeterminate="selectionIndeterminate"
          @change="selectAllVisible"
        >
          {{ t('identity.selectAll') }}
        </el-checkbox>
        <span class="identity-selectbar__summary">
          {{ t('identity.selection.summary', { selected: selectedCount, total: rows.length }) }}
        </span>
        <span
          v-if="filterActive"
          class="identity-selectbar__matched"
        >
          {{ t('identity.matchCount', { count: filteredRows.length }) }}
        </span>
        <span :class="['identity-selectbar__count', { 'is-limit': atLimit }]">
          {{
            atLimit
              ? t('identity.countAtLimit', { max: MAX_IDENTITIES })
              : t('identity.countIndicator', { count: rows.length, max: MAX_IDENTITIES })
          }}
        </span>
        <div class="identity-selectbar__actions">
          <el-button
            v-if="canRevealAll"
            link
            size="small"
            @click="toggleRevealAll"
          >
            {{ allVisibleRevealed ? t('identity.hideAll') : t('identity.revealAll') }}
          </el-button>
          <el-button
            link
            size="small"
            @click="toggleCollapseAll"
          >
            {{ allVisibleCollapsed ? t('identity.expandAll') : t('identity.collapseAll') }}
          </el-button>
        </div>
      </div>

      <!--
        手排换位的读屏播报区（视觉隐藏、恒在 DOM 里）：文本一变即由 polite 通道播报
        「已移动到第 n 位」。放在 v-if/v-else 链之外，否则会打断空态与列表的分支配对。
      -->
      <span
        class="identity-live"
        aria-live="polite"
        >{{ moveAnnouncement }}</span
      >

      <!-- 空态：未保存任何条目 -->
      <div
        v-if="!loading && rows.length === 0"
        class="identity-empty"
      >
        <el-empty :description="t('identity.empty')">
          <p class="identity-empty__hint">{{ t('identity.emptyHint') }}</p>
          <el-button
            type="primary"
            @click="$emit('add')"
          >
            {{ t('identity.add') }}
          </el-button>
        </el-empty>
      </div>

      <!-- 无匹配（有数据但被过滤） -->
      <div
        v-else-if="!loading && filteredRows.length === 0"
        class="identity-empty"
      >
        <el-empty :description="t('identity.noMatch')">
          <!--
            深链零命中的出路：气泡那句「库里没有这一格，可在自定义字段里存下它」把用户送到这里，
            若他从没建过那一格，落点就是一片空态。这一行只解释「差的是哪个名字」，动作复用工具栏
            那枚同一条 `$emit('add')`——不自建第二套添加流程，也不在这里碰任何明文。
            只在**有搜索词**时说这句话：按类别筛空的那些形里，这句话会把人往错误的落点上引。
          -->
          <p
            v-if="keyword.trim()"
            class="identity-empty__hint"
          >
            {{ t('identity.noMatchHint', { keyword: keyword.trim() }) }}
          </p>
          <el-button
            v-if="filterActive"
            @click="clearFilters"
          >
            {{ t('identity.clearFilters') }}
          </el-button>
          <el-button
            v-if="keyword.trim()"
            type="primary"
            @click="$emit('add')"
          >
            {{ t('identity.add') }}
          </el-button>
        </el-empty>
      </div>

      <!-- 条目卡片列表 -->
      <div
        v-else
        ref="listRef"
        v-loading="loading"
        class="identity-list"
      >
        <div
          v-for="entry in filteredRows"
          :key="entry.id"
          :class="[
            'identity-card',
            {
              'is-collapsed': isCollapsed(entry.id),
              'is-drop-before': dropTargetId === entry.id && dropSide === 'before',
              'is-drop-after': dropTargetId === entry.id && dropSide === 'after',
            },
          ]"
          @dragover="handleDragOver(entry, $event)"
          @drop="handleDrop(entry, $event)"
        >
          <div class="identity-card__header">
            <!--
              手排档抓握把手：渲染在最左、`el-checkbox` 之前，只在 `manual` 档出现。
              `draggable` 只挂把手而不是整张卡——整卡可拖会与文字选中、按钮点击抢事件。
              它也不进 `.identity-card__actions`：档位是全局态，所有卡片同时出现把手，
              不会造成卡间错位，动作行的 5 槽不变量也因此不受影响。
            -->
            <span
              v-if="sortMode === 'manual'"
              class="identity-card__grip"
              draggable="true"
              role="button"
              tabindex="0"
              :aria-label="t('identity.sort.dragHandle', { title: displayTitle(entry) })"
              @dragstart="handleDragStart(entry, $event)"
              @dragend="handleDragEnd"
              @keydown.alt.up.prevent="handleKeyMove(entry, 'before')"
              @keydown.alt.down.prevent="handleKeyMove(entry, 'after')"
            >
              <el-icon><Operation /></el-icon>
            </span>
            <el-checkbox
              class="identity-card__check"
              :aria-label="t('identity.selectOne')"
              :model-value="isSelected(entry.id)"
              @change="toggleSelect(entry.id)"
            />
            <!--
              标题区同时是整行折叠开关：它占满复选框与动作行之间的剩余宽度，
              比右侧 24px 的 chevron 好点得多。只挂标题而不挂 header，是为了让
              复选框、拖拽把手和动作行各自的事件保持原样；键盘与读屏路径仍走右侧 chevron。
            -->
            <div
              class="identity-card__title"
              @click="handleTitleToggle(entry, $event)"
            >
              <SearchHighlight
                v-if="keyword"
                :text="displayTitle(entry)"
                :keyword="keyword"
              />
              <template v-else>{{ displayTitle(entry) }}</template>
              <el-tag
                size="small"
                effect="plain"
                class="identity-card__category"
              >
                {{ t(`identity.category.${entry.payload.category}`) }}
              </el-tag>
            </div>
            <div class="identity-card__actions">
              <el-button
                :icon="isCollapsed(entry.id) ? ArrowDown : ArrowUp"
                :aria-label="isCollapsed(entry.id) ? t('identity.expandOne') : t('identity.collapseOne')"
                :aria-expanded="!isCollapsed(entry.id)"
                link
                @click="toggleCollapse(entry.id)"
              />
              <!--
                眼睛常驻：动作行恒为 5 槽（折叠 / 显隐 / 整卡复制 / 编辑 / 删除）。
                折叠态或无机密字段的卡挂 `.is-void` 占位不隐藏，避免右对齐的按钮行
                随槽位数横移（含机密与不含机密的卡之间同样错开）。
              -->
              <el-button
                :class="{ 'is-void': !cardHasSecret(entry) || isCollapsed(entry.id) }"
                :icon="isRevealed(entry.id) ? Hide : View"
                :aria-label="isRevealed(entry.id) ? t('identity.hide') : t('identity.show')"
                link
                @click="toggleReveal(entry.id)"
              />
              <el-button
                :icon="DocumentCopy"
                :aria-label="t('identity.copyCard')"
                link
                @click="handleCopyCard(entry)"
              />
              <el-button
                :icon="Edit"
                :aria-label="t('common.edit')"
                link
                @click="$emit('edit', entry)"
              />
              <el-button
                :icon="Delete"
                :aria-label="t('common.delete')"
                link
                @click="handleDelete(entry)"
              />
            </div>
          </div>

          <el-descriptions
            v-if="!isCollapsed(entry.id)"
            :column="1"
            border
            class="identity-card__fields"
          >
            <el-descriptions-item
              v-for="field in buildFieldRows(entry)"
              :key="field.key"
              label-class-name="identity-field__label"
            >
              <!--
                标签列也走高亮：字段名进了检索面（搜「银行卡号」命中的就是这一格的名字），
                命中处必须看得见，否则列表里出现一张毫无强调的卡，用户读不出它凭什么匹配。
                各分支都挂关键词或认格集合，空关键词是本弹窗的常态，
                按管理页表格的既有约定（`tests/architecture/optionsRenderIdentity.test.ts`）
                不该为一段纯文本每格建一个组件实例；等价性由 `highlightSegments(text, '')`
                恒等于单段非高亮文本来保证。
              -->
              <template #label>
                <!--
                  放宽那一屏里没有可高亮的命中子串：用户打的 `联系电话号码` 并不出现在屏上
                  那串 `手机号` 里。所以这里高亮的是**整串名字**——它表达的是「你要的就是这一格」，
                  而不是「这一格里有你要的那几个字」。
                -->
                <span
                  v-if="relaxedNameKeys.has(field.key)"
                  class="identity-field__name-hit"
                  >{{ field.label }}</span
                >
                <SearchHighlight
                  v-else-if="keyword"
                  :text="field.label"
                  :keyword="keyword"
                />
                <template v-else>{{ field.label }}</template>
              </template>
              <div class="identity-field">
                <span
                  v-if="field.secret"
                  class="identity-field__text"
                >
                  {{ isRevealed(entry.id) ? field.value : MASK }}
                </span>
                <SearchHighlight
                  v-else-if="keyword"
                  :text="field.value"
                  :keyword="keyword"
                />
                <template v-else>{{ field.value }}</template>
                <el-button
                  :icon="CopyDocument"
                  :aria-label="t('common.copy')"
                  link
                  @click="onCopyField(field.value, field.secret)"
                />
              </div>
            </el-descriptions-item>
          </el-descriptions>
        </div>
      </div>

      <!-- 隐藏的文件输入：导入加密 .aphid 备份或明文 .json 导出（代码内二次校验扩展名） -->
      <input
        ref="fileInputRef"
        type="file"
        accept=".aphid,.json"
        class="identity-file-input"
        @change="handleFileChange"
      />
    </div>

    <template #footer>
      <div class="identity-footer">
        <div class="identity-footer__left">
          <el-button
            :icon="Download"
            :disabled="rows.length === 0"
            @click="handleExport"
          >
            {{ t('identity.export.action') }}
          </el-button>
          <el-button
            type="warning"
            plain
            :icon="WarnTriangleFilled"
            :disabled="rows.length === 0"
            @click="handleExportPlaintext"
          >
            {{ t('identity.export.plainAction') }}
          </el-button>
          <el-button
            :icon="Upload"
            @click="handleImport"
          >
            {{ t('identity.import.action') }}
          </el-button>
          <el-button
            :icon="Delete"
            @click="trashVisible = true"
          >
            {{ trashButtonLabel }}
          </el-button>
        </div>
        <el-button @click="$emit('update:modelValue', false)">{{ t('common.close') }}</el-button>
      </div>
    </template>

    <!-- 身份回收站（嵌套弹窗）：恢复/彻底删除/清空后经 changed 刷新主列表与计数 -->
    <IdentityTrashDialog
      v-model="trashVisible"
      @changed="handleTrashChanged"
    />
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, h, nextTick, ref, watch } from 'vue';
import {
  ArrowDown,
  ArrowUp,
  Back,
  CopyDocument,
  Delete,
  DocumentCopy,
  Download,
  Edit,
  Hide,
  Operation,
  Plus,
  Search,
  Upload,
  View,
  WarnTriangleFilled,
} from '@element-plus/icons-vue';
import type { IdentityEntry, IdentityMoveSide, IdentitySortMode } from '@/utils/identity/types';
import {
  IDENTITY_SORT_MODES,
  MAX_IDENTITIES,
  MAX_IDENTITY_IMPORT_INPUT_BYTES,
  isIdentitySortMode,
} from '@/utils/identity/constants';
import { formatFileSize } from '@/utils/formatFileSize';
import { buildIdentityFieldRows, formatIdentityCardText, hasSecretFields } from '@/utils/identity/fields';
import { shouldToggleCollapseFromTitleClick } from '@/utils/identity/titleToggle';
import { findSearchRevealTarget } from '@/utils/identity/searchReveal';
import { prefersReducedMotion, scrollBehavior } from '@/utils/a11y';
import {
  exportIdentityBackup,
  exportIdentityPlaintext,
  getIdentityBackupErrorCode,
  importIdentityBackup,
  mergeIdentityRecords,
  parseIdentityPlaintextJson,
  resolveExportEntries,
} from '@/utils/identity/backup';
import type { IdentityBackupData } from '@/utils/identity/backup';
import { getIdentityCrudErrorCode, replaceAllIdentity } from '@/utils/storage/identityCrud';
import { getIdentityTrashCount } from '@/utils/storage/identityTrashManager';
import { TRASH_RETENTION_DAYS } from '@/utils/storage/trashRetention';
import { promptAndVerifyMasterPassword } from '@/utils/masterPasswordVerify';
import { logger } from '@/utils/logger';
import { useI18n } from '@/utils/i18n';
import SearchHighlight from '@/components/SearchHighlight.vue';
import IdentityTrashDialog from '@/components/options/IdentityTrashDialog.vue';
import type { IdentityVault } from '@/composables/useIdentityVault';

/**
 * 身份信息库列表弹窗
 *
 * 展示解密后的身份条目（类别过滤 + 排序档位 + 搜索 + 卡级机密显隐 / 批量展开收起 +
 * 单卡折叠与「折叠 / 展开全部」+
 * 整卡/逐字段复制 + 勾选 + 删除；全选行内一并显示已选摘要、搜索命中数与「已用 n / max 条」
 * 上限指示（原本自占一行的状态栏已并入该行），无匹配时空态提供「清除筛选」）。
 * 眼睛按「卡片」为粒度切换该卡全部机密字段（设计如此，非 bug）；每卡复选框 + 工具栏
 * 全选驱动导出作用域——未勾选=导出全部，勾选=仅导出所选子集。footer 常驻备份导入/导出：
 * 加密 `.aphid` 走主密码解密；「导出明文（不推荐）」与导入均接受明文 `.json`，明文读写都设
 * 主密码复验 + 风险确认双重门槛。明文 `.json` 复用 `.aphid` 数据结构，导入按 id 合并回导。
 * 排序档位里的 `manual` 在卡片最左（`el-checkbox` 之前）挂抓握把手，鼠标拖拽与
 * Alt+↑ / Alt+↓ 两条路径都走 `moveIdentity` 落盘；动作行恒 5 槽，折叠与无机密卡靠
 * `.is-void` 占位不隐藏，保证按钮行在任何状态下不横移。
 * 状态由 App.vue 的 useIdentityVault 单一实例注入
 * （props.vault），本组件不自行实例化，保证会话失效时 App.vue 侧 teardown() 与弹窗
 * 共享同一份内存明文并同步清空（R2）。
 * 从页面侧召唤进来时，工具栏下方多一条「回到原网页」提示条（props.returnAvailable）——
 * 它只切标签页，不读任何库内数据。
 */
const props = defineProps<{
  /** 弹窗显隐 */
  modelValue: boolean;
  /** 身份库共享实例（App.vue 创建） */
  vault: IdentityVault;
  /** 本轮是否带有可回程的来源标签页（只有页面侧召唤进来时才有） */
  returnAvailable?: boolean;
  /** 来源站点主机名，用于把「这个按钮会把我送去哪」说清楚；拿不到时为空串 */
  returnSite?: string;
}>();

// 事件仅经模板 $emit 触发，无需脚本侧引用 emit 实例
defineEmits<{
  'update:modelValue': [value: boolean];
  /** 新增：请求打开表单弹窗（App.vue 处理） */
  add: [];
  /** 编辑：请求打开表单弹窗并带入条目 */
  edit: [entry: IdentityEntry];
  /** 回到召唤来源的那个标签页（切回与收窗由 App.vue 处理） */
  returnToSource: [];
}>();

const { t } = useI18n();

/**
 * 回程提示文案
 *
 * `file://` 这类页面解析不出主机名，此时换成不点名站点的说法——留一个空的 `{site}`
 * 占位会读成「回到  粘贴」，而编一个「回到来源页面」的泛称又比真实信息更含糊。
 */
const returnHint = computed(() => {
  const site = props.returnSite?.trim();
  return site ? t('identity.return.hint', { site }) : t('identity.return.hintNoSite');
});

// 解构共享实例的 ref（模板中自动解包，脚本中经 .value 访问）
const {
  rows,
  loading,
  keyword,
  categoryFilter,
  sortMode,
  filteredRows,
  searchRelaxed,
  relaxedNameKeys,
  identityBackupPending,
  selectedIds,
  selectedCount,
  allVisibleSelected,
  selectionIndeterminate,
  allVisibleRevealed,
  allVisibleCollapsed,
} = props.vault;
const {
  displayTitle,
  isRevealed,
  toggleReveal,
  toggleRevealAll,
  isCollapsed,
  toggleCollapse,
  toggleCollapseAll,
  setSortMode,
  restoreSortMode,
  moveIdentity,
  isSelected,
  toggleSelect,
  selectAllVisible,
  clearSelection,
  clearFilters,
  copyField,
  copyCard,
  remove,
  teardown,
  load,
  markBackupPending,
  markBackupDone,
} = props.vault;

/** 统一掩码（'*' × 8，对标 PasswordTable / PasswordDetailDrawer） */
const MASK = '*'.repeat(8);

/** 字段行：复用 utils/identity/fields 展示模型，传入本组件 t 取标签（单一事实来源） */
const buildFieldRows = (entry: IdentityEntry) => buildIdentityFieldRows(entry, t);

/** 该卡片是否含机密字段（决定卡级眼睛是实占位还是空占位；与批量展开/收起作用范围同源） */
const cardHasSecret = (entry: IdentityEntry) => hasSecretFields(entry.payload);

/** 是否已达条目上限（驱动条数指示切换为告警文案） */
const atLimit = computed(() => rows.value.length >= MAX_IDENTITIES);

/** 是否有过滤条件生效（搜索词或非「全部」类别，驱动命中计数与「清除筛选」） */
const filterActive = computed(() => keyword.value.trim() !== '' || categoryFilter.value !== 'all');

/** 可见卡片中是否存在含机密字段的卡（决定「展开 / 收起全部机密」是否出现） */
const canRevealAll = computed(() => filteredRows.value.some(cardHasSecret));

/**
 * 排序档位下拉项
 *
 * 档位顺序与标签在 setup 期一次算好（`IDENTITY_SORT_MODES` 为单一事实来源），
 * 不在模板里逐档写四行 `t()`；标签随界面语言响应，档位本身与语言无关。
 */
const sortOptions = computed<{ value: IdentitySortMode; label: string }[]>(() =>
  IDENTITY_SORT_MODES.map(mode => ({ value: mode, label: t(`identity.sort.${mode}`) })),
);

/** 下拉回调：`el-select` 给出的值是 unknown 形状，过白名单判据收窄后才交给 composable */
const handleSortModeChange = (value: unknown): void => {
  if (isIdentitySortMode(value)) {
    setSortMode(value);
  }
};

/**
 * 标题区点击切换折叠
 *
 * 标题只做指针增强，不挂 `role` / `tabindex`：右侧 chevron 已是键盘与读屏的
 * 等价入口，再给标题一个可聚焦角色会让 Tab 序里出现两个同义控件。
 * 标题内拖选文字时浏览器仍会补发 click，交给纯函数判掉，避免选字把卡片收起。
 */
const handleTitleToggle = (entry: IdentityEntry, event: MouseEvent): void => {
  const title = event.currentTarget as HTMLElement | null;
  if (!shouldToggleCollapseFromTitleClick(event.detail, window.getSelection(), title)) return;
  toggleCollapse(entry.id);
};

// ==================== manual 档：拖拽 + 键盘两条写入路径 ====================

/** 正在被拖动的条目 id（仅本把手发起的拖拽期间非空；`drop` / `dragend` 后复位） */
const draggingId = ref<string | null>(null);
/** 落点指示线所在的目标卡 id */
const dropTargetId = ref<string | null>(null);
/** 落点指示线侧别（指针在目标卡的上半 / 下半） */
const dropSide = ref<IdentityMoveSide>('before');
/** 最近一次手排换位的播报文本（由 `aria-live` 区域消费，视觉隐藏） */
const moveAnnouncement = ref('');

/** 播报一次换位；`null` 表示没有实际位移（原地落下），不播报也不写盘 */
const announceMove = (position: number | null): void => {
  if (position !== null) {
    moveAnnouncement.value = t('identity.sort.moved', { position });
  }
};

/** 清除落点指示线 */
const clearDropIndicator = (): void => {
  dropTargetId.value = null;
};

/** 复位拖拽态（弹窗关闭时一并调用，避免残留 id 影响下一次打开） */
const resetDragState = (): void => {
  draggingId.value = null;
  clearDropIndicator();
  moveAnnouncement.value = '';
};

const handleDragStart = (entry: IdentityEntry, event: DragEvent): void => {
  draggingId.value = entry.id;
  const transfer = event.dataTransfer;
  if (transfer) {
    transfer.effectAllowed = 'move';
    // Firefox 要求 dragstart 里写入数据才真正启动拖拽；载荷是随机 id，不含任何 PII
    transfer.setData('text/plain', entry.id);
  }
};

/**
 * 拖动过程中定位插入侧
 *
 * 只在「值真的变了」时写 ref：`dragover` 每秒可触发几十次，无条件赋值会让整列卡片
 * 按帧重渲染。非本把手发起的拖拽（如把文件拖进弹窗）完全不接管，既不 preventDefault
 * 也不改 `dropEffect`，保持既有页面行为不变。
 */
const handleDragOver = (entry: IdentityEntry, event: DragEvent): void => {
  const dragging = draggingId.value;
  if (!dragging || !event.dataTransfer) return;
  if (dragging === entry.id) {
    clearDropIndicator();
    return;
  }
  const card = event.currentTarget as HTMLElement | null;
  if (!card) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const rect = card.getBoundingClientRect();
  const side: IdentityMoveSide = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
  if (dropTargetId.value !== entry.id) dropTargetId.value = entry.id;
  if (dropSide.value !== side) dropSide.value = side;
};

/** 拖拽生命周期结束（drop 之后浏览器仍会补发 `dragend`；两处清理幂等） */
const handleDragEnd = (): void => {
  draggingId.value = null;
  clearDropIndicator();
};

const handleDrop = (entry: IdentityEntry, event: DragEvent): void => {
  const dragging = draggingId.value;
  if (!dragging) return;
  event.preventDefault();
  const side = dropSide.value;
  // 先复位再落库：指示线必须立刻消失，播报文本则留给 `aria-live` 区域读完
  handleDragEnd();
  if (dragging === entry.id) return;
  announceMove(moveIdentity(dragging, entry.id, side));
};

/**
 * 键盘换位：Alt+↑ 与上一张可见卡交换、Alt+↓ 与下一张交换
 *
 * 邻居取自 `filteredRows`，因此过滤态下会跳过隐藏项，与鼠标拖拽共用同一只
 * `moveIdentity`——两条写入路径的落盘形状与「只在可见子集内重排」口径必然一致。
 * 已在可见列表首 / 末位时无处可去，静默不响应（把手的 aria-label 说明了操作方式）。
 */
const handleKeyMove = (entry: IdentityEntry, side: IdentityMoveSide): void => {
  const list = filteredRows.value;
  const at = list.findIndex(row => row.id === entry.id);
  if (at === -1) return;
  const neighbor = list[at + (side === 'before' ? -1 : 1)];
  if (!neighbor) return;
  announceMove(moveIdentity(entry.id, neighbor.id, side));
};

/**
 * 强调的时长（毫秒）
 *
 * 与 CSS 那两支同源：点亮与箭头轻推都走 `var(--aph-duration-mid)` = 0.2s，一次播完。
 * 改一头不改另一头，标记就会早摘（动效被掐断）或晚摘（下一次复制接不上）。
 * 收场用计时器而不是 `animationend`：入场动画与强调动画挂在同一棵子树上，按事件名收会误把
 * 「入场先结束」当成强调结束。
 */
const RETURN_PULSE_MS = 200;

/** 复制成功后的一次点亮标记 */
const returnPulse = ref(false);
let returnPulseTimer: ReturnType<typeof setTimeout> | null = null;

/** 摘掉点亮与它的计时器（弹窗关闭即调用，幂等；不留跨会话的挂起计时器） */
const clearReturnPulse = (): void => {
  if (returnPulseTimer) {
    clearTimeout(returnPulseTimer);
    returnPulseTimer = null;
  }
  returnPulse.value = false;
};

/**
 * 复制成功后点亮那枚出口按钮
 *
 * 时机才是发现性：用户刚点完复制，注意力正落在「值到手了」这件事上，此刻箭头向左轻推一下、
 * 按钮底闪一层浅底，比任何静态说明都更能把「回去粘贴」这一步接上。0.2s 一次，不循环、不放大。
 * `prefers-reduced-motion` 下整段跳过——CSS 那一档已经把两支动画清空，标记留着也没有可读效果，
 * 还白挂一个永远不会被看见的计时器。
 */
const pulseReturnBar = (): void => {
  if (!props.returnAvailable || prefersReducedMotion()) return;
  if (returnPulseTimer) clearTimeout(returnPulseTimer);
  returnPulse.value = true;
  returnPulseTimer = setTimeout(() => {
    returnPulse.value = false;
    returnPulseTimer = null;
  }, RETURN_PULSE_MS);
};

/** 逐字段复制到剪贴板：成功后强调提示条（复制行为与提示口径一字未动） */
const onCopyField = async (value: string, secret: boolean): Promise<void> => {
  if (await copyField(value, secret)) pulseReturnBar();
};

/**
 * 复制整条身份信息：拼成「标签: 值」多行文本一次性写入剪贴板
 *
 * 与逐字段复制一致——复制的是明文值本身，掩码仅为展示态，故未显隐的机密字段照样复制。
 * 整卡恒含 PII，一律走限时自动清除通道（见 copyCard）。
 */
const handleCopyCard = async (entry: IdentityEntry): Promise<void> => {
  if (await copyCard(formatIdentityCardText(buildIdentityFieldRows(entry, t)))) pulseReturnBar();
};

/** 当前导出作用域：未勾选→全部；已勾选→所选子集 */
const exportTargets = computed(() => resolveExportEntries(rows.value, selectedIds.value));

/** 回收站弹窗显隐（父弹窗关闭时立即收起，避免解密标题随隐藏 DOM 多留一拍） */
const trashVisible = ref(false);

/** 卡片列表的滚动容器（检索首屏定位的落点作用域，同时是逐帧重试的挂载判据） */
const listRef = ref<HTMLElement | null>(null);

/** 定位代际：改词之间作废尚未落地的逐帧链，迟到的那次不得把视野拽去上一轮的结果 */
let revealGeneration = 0;

/**
 * 把当前检索词的首个命中滚进视野
 *
 * 只在「有检索词且有结果」时说这句话：空词与零命中都不该移动视野（那两屏由说明行与空态
 * 负责，用户要看的是「为什么没有」，不是被拖到列表某处）。落点由 `searchReveal` 判定
 * （卡内首个命中节点，折叠卡退回卡头），本函数只负责时序与作废。
 *
 * 逐帧重试而不是固定延时：条目是 `load()` 回来之后才铺进 DOM 的，写死的 150ms 在慢盘
 * （Windows 杀毒扫描）上会赶在卡片出现之前，表现成「深链进来没定位到」；命中即停，
 * 快路径仍只等一轮渲染。约 0.5 秒仍未出现节点则认定这轮渲染没赶上，静默收尾。
 * 减弱动效经 `scrollBehavior()` 收口为瞬时定位，与密码侧 `revealRow` 同一判据。
 */
const revealFirstMatch = (): void => {
  if (!props.modelValue || keyword.value.trim() === '' || filteredRows.value.length === 0) return;

  const generation = ++revealGeneration;
  /** 逐帧寻找命中节点的上限（约 0.5 秒） */
  const MAX_FRAMES = 30;
  let frame = 0;
  const locate = (): void => {
    if (generation !== revealGeneration) return;
    const target = findSearchRevealTarget(listRef.value);
    if (!target) {
      if (++frame < MAX_FRAMES) requestAnimationFrame(locate);
      return;
    }
    target.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
  };
  void nextTick(locate);
};

watch(keyword, revealFirstMatch);

/**
 * 弹窗打开时加载数据，并行恢复落盘的排序档位、拉取回收站计数（对标 TrashDialog 的 watch modelValue）
 *
 * 定位排在条目与档位都落定之后：`restoreSortMode()` 会按落盘档位重排列表，抢在它之前滚过去
 * 的那一张卡届时已不是第一张结果。回收站计数与这两者互不依赖，保持并行、不参与定位门槛。
 */
watch(
  () => props.modelValue,
  visible => {
    if (visible) {
      void refreshTrashCount();
      void Promise.all([load(), restoreSortMode()]).then(revealFirstMatch);
    } else {
      trashVisible.value = false;
    }
  },
);

/**
 * 弹窗关闭动画结束后释放解密明文并复位视图状态
 *
 * 列表数据不进 `passwords` 那条常驻链路，身份 PII 此前会一直留到会话失效才被清；
 * 关闭即释放可把「没在看的敏感数据」从内存驻留集里拿掉，重开由 watch 重新 load 补齐。
 */
const handleClosed = (): void => {
  teardown();
  // 父弹窗关闭（Esc / 外部点击 / 会话锁定）时一并收起嵌套回收站：
  // 否则 trashVisible 会保留到下次打开，带着上一轮的解密标题直接重新出现。
  trashVisible.value = false;
  resetDragState();
  clearReturnPulse();
};

// ==================== 回收站 ====================

/** 回收站条目数（驱动入口按钮计数读数；读失败由数据层降级为 0，不打扰用户） */
const trashCount = ref(0);

/** 入口按钮文案：有条目时附计数，用户不必打开弹窗即可判断回收站是否有货 */
const trashButtonLabel = computed(() =>
  trashCount.value > 0 ? `${t('identity.trash.action')} (${trashCount.value})` : t('identity.trash.action'),
);

/** 刷新回收站计数 */
const refreshTrashCount = async (): Promise<void> => {
  trashCount.value = await getIdentityTrashCount();
};

/** 回收站内容变化（恢复/彻底删除/清空）后同步主列表与计数——恢复的新条目须立刻可见 */
const handleTrashChanged = (): void => {
  void load();
  void refreshTrashCount();
};

/** 删除条目（二次确认；软删除移入回收站，保留期内可恢复） */
const handleDelete = async (entry: IdentityEntry): Promise<void> => {
  try {
    await ElMessageBox.confirm(
      t('identity.deleteConfirm', { days: TRASH_RETENTION_DAYS }),
      t('identity.deleteConfirmTitle'),
      {
        confirmButtonText: t('common.delete'),
        cancelButtonText: t('common.cancel'),
        type: 'warning',
      },
    );
    await remove(entry.id);
    ElMessage.success(t('identity.deleteSuccess', { days: TRASH_RETENTION_DAYS }));
    void refreshTrashCount();
  } catch (error) {
    if (error !== 'cancel') {
      logger.error('删除身份信息失败:', error);
      ElMessage.error(t('message.deleteFailed'));
    }
  }
};

/**
 * 导出备份（加密 .aphid）：按当前导出作用域（未勾选=全部），主密码复验门槛
 *
 * 导出成功后只在**作用域覆盖全库**时撤下备份提醒：子集导出落盘的仍是残缺备份，
 * 此时撤下提醒等于谎报「已经备好了」；明文导出不属于可长期保管的备份形态，
 * 因此 `handleExportPlaintext` 刻意不调 `markBackupDone`。
 * 子集那一支不再只发一句「导出成功」就完事——见 `confirmFullVaultExport`。
 */
const handleExport = async (): Promise<void> => {
  const targets = exportTargets.value;
  if (targets.length === 0) {
    ElMessage.warning(t('message.noDataToBackup'));
    return;
  }
  const masterPassword = await promptAndVerifyMasterPassword(t('identity.export.title'), t('identity.export.prompt'));
  if (!masterPassword) return;
  try {
    await exportIdentityBackup(targets, masterPassword);
    clearSelection();
    // 勾选恰好覆盖全部条目时同样算「完整备份」：targets 恒是 rows 的子集，
    // 故条数相等即集合相等（id 唯一），不必再比对 id 序列。
    if (targets.length === rows.value.length) {
      await markBackupDone();
      ElMessage.success(t('identity.export.success'));
      return;
    }
    await confirmFullVaultExport(targets.length, rows.value.length);
  } catch (error) {
    logger.error('导出身份信息备份失败:', error);
    ElMessage.error(t('identity.export.failed'));
  }
};

/**
 * 子集导出完成后，把「提醒为什么还在」说清并给一步到位的出口
 *
 * 这是用户反馈里最炸的一条：动作真的成功了（文件已落盘），徽标却纹丝不动，而屏上没有
 * 任何一句话解释它不算数——体感就成了「备份了还在催」。这里补上差额与出路：确认后再走一遍
 * `handleExport`，此刻选择已清空、作用域自然覆盖全库，提醒按既有判据清掉。
 *
 * 复验不省：每一次导出都过一次主密码，是本仓对导出链路的既有不变量（e2e 也钉着这条），
 * 复用上一次输入的明文去签第二份文件，等于把明文的多活时间交到一个「用户什么时候点按钮」
 * 都说不准的等待上。
 *
 * 文案用 `h()` 组装而不是 `dangerouslyUseHTMLString`：条数是运行时插值，拼 HTML 就是把
 * 数字送进 innerHTML，而这两行本就是纯文本，没有任何需要富格式化的部分。样式写成内联，
 * 因为 messagebox 挂在 `document.body` 下，本组件的 scoped 样式选不到它。
 */
const confirmFullVaultExport = async (exported: number, total: number): Promise<void> => {
  const goFullExport = await ElMessageBox.confirm(
    h('div', { style: 'display: flex; flex-direction: column; gap: 8px;' }, [
      h('p', t('identity.export.partialLead', { exported, total, remaining: total - exported })),
      h('p', { style: 'color: var(--aph-text-secondary);' }, t('identity.export.partialNote')),
    ]),
    t('identity.export.partialTitle', { exported, total }),
    {
      confirmButtonText: t('identity.export.exportAll', { total }),
      cancelButtonText: t('identity.export.keepPartial'),
      type: 'info',
    },
  )
    .then(() => true)
    .catch(() => false);
  if (!goFullExport) return;
  await handleExport();
};

/**
 * 导出明文（不推荐）：非加密 JSON 落盘，属隐私边界例外通道。
 * 先弹风险提示（误点可在输入主密码前取消）→ 主密码复验 → 导出。
 */
const handleExportPlaintext = async (): Promise<void> => {
  const targets = exportTargets.value;
  if (targets.length === 0) {
    ElMessage.warning(t('message.noDataToBackup'));
    return;
  }
  try {
    await ElMessageBox.confirm(
      t('identity.export.plainWarning', { count: targets.length }),
      t('identity.export.plainWarningTitle'),
      {
        confirmButtonText: t('identity.export.plainConfirm'),
        cancelButtonText: t('common.cancel'),
        type: 'warning',
      },
    );
  } catch {
    return;
  }
  const masterPassword = await promptAndVerifyMasterPassword(
    t('identity.export.plainTitle'),
    t('identity.export.plainPrompt'),
  );
  if (!masterPassword) return;
  try {
    exportIdentityPlaintext(targets);
    clearSelection();
    ElMessage.success(t('identity.export.plainSuccess', { count: targets.length }));
  } catch (error) {
    logger.error('导出身份信息明文失败:', error);
    ElMessage.error(t('identity.export.plainFailed'));
  }
};

/** 隐藏文件输入引用（导入用） */
const fileInputRef = ref<HTMLInputElement | null>(null);

/** 触发文件选择 */
const handleImport = (): void => {
  fileInputRef.value?.click();
};

/**
 * 导入备份数据的共享写回流程：预览计数 → 风险确认 → 以磁盘当前态为基重合并 → 写回
 *
 * @param data 已解析（解密后的 .aphid，或明文 .json）的备份数据
 * @param plaintext 是否来自明文 .json：true 时确认弹窗额外提示「未加密明文 + 请确认来源可信」
 * @throws 用户在确认弹窗取消时抛出 'cancel'，由调用方 catch 静默处理
 */
const applyImportedData = async (data: IdentityBackupData, plaintext: boolean): Promise<void> => {
  // B14：空备份（0 条记录）不再走确认流程并误报「成功导入 0 条」，直接提示无可导入条目
  if (data.records.length === 0) {
    ElMessage.warning(t('identity.import.empty'));
    return;
  }
  // 预览计数基于当前内存快照（advisory，仅用于确认弹窗展示）
  const preview = mergeIdentityRecords(rows.value, data.records);
  if (preview.records.length > MAX_IDENTITIES) {
    ElMessage.error(t('identity.import.limitReached', { max: MAX_IDENTITIES }));
    return;
  }

  const countArgs = {
    added: preview.added,
    updated: preview.updated,
    skipped: preview.skipped,
    total: preview.records.length,
  };
  await ElMessageBox.confirm(
    plaintext ? t('identity.import.plainPreviewDesc', countArgs) : t('identity.import.previewDesc', countArgs),
    plaintext ? t('identity.import.plainPreviewTitle') : t('identity.import.previewTitle'),
    {
      confirmButtonText: t('identity.import.confirmImport'),
      cancelButtonText: t('common.cancel'),
      type: 'warning',
    },
  );

  // 确认到写回之间可能有其他标签页/设备导入的改动：重读磁盘与逐 id 择优合并、
  // 容量复核与整体写回都在存储层的同一个提交锁事务里完成（`replaceAllIdentity`），
  // 因此这里只递交导入文件里的记录，不再用陈旧内存快照预先合并。
  await load();
  try {
    await replaceAllIdentity(data.records);
  } catch (error) {
    // 并发新增把总量推过上限：整批拒绝（不截断、不静默丢条），提示用户先清理再导入
    if (getIdentityCrudErrorCode(error) === 'LIMIT_REACHED') {
      ElMessage.error(t('identity.import.limitReached', { max: MAX_IDENTITIES }));
      return;
    }
    throw error;
  }
  // 导入绕开 create/update/remove，这里补上会话内即时信号：`LAST_IDENTITY_CHANGE_AT`
  // 由 Service Worker 的 storage.onChanged 异步写入，紧随其后的 load() 大概率读不到，
  // 只靠落盘时间戳会让「刚导入完却看不见提醒」成为下一次开弹窗才自愈的假阴性。
  // 导入的子集文件不等于全库备份，故此处只置「待备份」，不做反向的 markBackupDone。
  markBackupPending();
  await load();
  ElMessage.success(t('identity.import.importSuccess', { count: preview.added + preview.updated }));
};

/** 导入：按扩展名分支——.aphid 走主密码解密导入，.json 走明文双门槛回导，共用同一写回流程 */
const handleFileChange = async (event: Event): Promise<void> => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  // 字节闸门：条数与逐字段上限要等整份文件读进内存并解析后才生效，挡不住
  // 「一次读取把任意大的输入拉进内存」；`.aphid` 与 `.json` 两种格式共用此闸门。
  if (file.size > MAX_IDENTITY_IMPORT_INPUT_BYTES) {
    ElMessage.error(t('identity.import.fileTooLarge', { max: formatFileSize(MAX_IDENTITY_IMPORT_INPUT_BYTES) }));
    return;
  }
  const name = file.name.toLowerCase();

  try {
    if (name.endsWith('.aphid')) {
      const { value: password } = await ElMessageBox.prompt(
        t('identity.import.passwordPrompt'),
        t('identity.import.title'),
        {
          confirmButtonText: t('common.confirm'),
          cancelButtonText: t('common.cancel'),
          inputType: 'password',
          inputValidator: value => (value ? true : t('identity.import.passwordPrompt')),
        },
      );
      const data = await importIdentityBackup(file, password);
      await applyImportedData(data, false);
      return;
    }

    if (name.endsWith('.json')) {
      // 门槛一：主密码复验（纯身份门，丢弃返回的密码；取消或验证失败返回 null）
      const verified = await promptAndVerifyMasterPassword(
        t('identity.import.plainVerifyTitle'),
        t('identity.import.plainVerifyPrompt'),
      );
      if (!verified) return;
      // 解析不可信明文（不解密）；门槛二：applyImportedData 内的明文风险确认
      const data = parseIdentityPlaintextJson(await file.text());
      await applyImportedData(data, true);
      return;
    }

    ElMessage.error(t('identity.import.unsupportedFormat'));
  } catch (error) {
    if (error === 'cancel' || error === 'close') return;
    const code = getIdentityBackupErrorCode(error);
    if (code) {
      const keyByCode: Record<string, string> = {
        WRONG_PASSWORD: 'identity.import.wrongPassword',
        NOT_APHID: 'identity.import.notAphid',
        INVALID_FILE: 'identity.import.invalidFile',
        INVALID_STRUCTURE: 'identity.import.invalidStructure',
        EXPORT_FAILED: 'identity.import.importFailed',
      };
      ElMessage.error(t(keyByCode[code] ?? 'identity.import.importFailed'));
    } else {
      logger.error('导入身份信息失败:', error);
      ElMessage.error(t('identity.import.importFailed'));
    }
  }
};
</script>

<style scoped>
.identity-content {
  min-height: 320px;
}

.identity-toolbar {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

.identity-toolbar__search {
  flex: 1;
  min-width: 0;
}

/*
 * 排序档位：固定窄宽，把剩余宽度留给搜索框。
 * 104px 是实测下限——弹窗 760px（内容区 728）下，档位触发器显示最宽标签
 * （en「Category」/ zh「最近修改」）时不出现省略号，搜索框仍保有 zh 210px / en 174px；
 * 再宽就要动搜索框，而搜索是高频入口。
 */
.identity-toolbar__sort {
  flex: none;
  width: 104px;
}

/*
 * 回程提示条：紧贴工具栏下方（它挨着的是列表），文案与按钮同行、按钮右推。
 * 与 `.identity-relaxed` 同档字号与次要色，不抢备份提醒那条 el-alert 的注意力；
 * `flex-wrap` 同样是英文态的兜底，理由与 `.identity-selectbar` 一致。
 * 出现时滑入淡入一次：一条只在召唤态存在的横幅，静态画出来会被当成说明文字掠过去，
 * 一点位移把它归进「刚发生的事」那一类，眼角捕得到——位移之外不加持续抖动。
 */
.identity-return {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
  animation: identity-return-in var(--aph-duration-slow) ease-out;
}

.identity-return__hint {
  font-size: 13px;
  line-height: 1.6;
  color: var(--aph-text-secondary);
}

@keyframes identity-return-in {
  from {
    opacity: 0;
    transform: translateY(-6px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/*
 * 复制成功后点亮那枚出口按钮：一层浅底闪一下 + 箭头向左轻推 2px，都只播一次 0.2s。
 * 两支时长都取 `--aph-duration-mid`，与脚本侧 `RETURN_PULSE_MS` 同源，改一头必须改另一头。
 * 选底色而不是 `box-shadow` 光环：环画在盒外，在浅底弹窗上会糊成一团蓝雾；底色吃按钮自己的
 * 圆角与内边距，不碰布局、不碰邻居，也不会跟工具栏那颗实心主按钮抢焦点。
 */
.identity-return.is-pulse .identity-return__action {
  animation: identity-return-flash var(--aph-duration-mid) ease-out;
}

.identity-return.is-pulse .identity-return__action :deep(.el-icon) {
  animation: identity-return-nudge var(--aph-duration-mid) ease-out;
}

@keyframes identity-return-flash {
  0%,
  100% {
    background-color: transparent;
  }

  35% {
    background-color: color-mix(in srgb, var(--aph-primary) 14%, transparent);
  }
}

@keyframes identity-return-nudge {
  0%,
  100% {
    transform: translateX(0);
  }

  40% {
    transform: translateX(-2px);
  }
}

.identity-reminder {
  margin-bottom: 12px;
}

.identity-selectbar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

/*
 * 三个读数共用一档字号与次要色。`flex-wrap` 是英文态的兜底，口径同 `.identity-footer__left`：
 * 摘要与「已用 n / max」在 en 下比 zh 长，挤满 728px 内容区时换行，而不是把动作组推出圆角外。
 */
.identity-selectbar__summary,
.identity-selectbar__matched,
.identity-selectbar__count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* 上限指示顶到右侧批量动作之前，取代此前单独占一行的状态栏 */
.identity-selectbar__count {
  margin-left: auto;
}

.identity-selectbar__count.is-limit {
  color: var(--aph-warning-strong);
}

.identity-selectbar__actions {
  display: flex;
  gap: 8px;
  margin-left: auto;
}

/*
 * 容器写了 gap，就必须接管 Element Plus 的 `.el-button + .el-button { margin-left: 12px }`，
 * 否则净间距读成两者之和（接管前是 24px）。取 8px 而不是 footer 那一档的 12px：
 * `link` 按钮盒子含 1px 透明边框 + `is-link` 的 2px 内边距（特异性 (0,2,0) 压过
 * `.el-button--small` 的 `padding:5px 11px`），故字面可见间距 = 8 + 3×2 = 14px，
 * 与本弹窗卡片动作行的 8px 净间距同档。真机读数见 `e2e/identity-vault-selectbar-density.spec.ts`，
 * 声明值登记在 `tests/architecture/dialogFooterDensityWiring.test.ts`。
 */
.identity-selectbar__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

/* 读屏播报区：不能用 display:none / visibility:hidden——那样读屏也读不到，只能裁出可视区 */
.identity-live {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  white-space: nowrap;
  clip-path: inset(50%);
}

.identity-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 260px;
}

/* 零命中那一行的上下文说明：说清差的是哪个名字，不改变弹窗里任何其他文字的层级 */
.identity-empty__hint {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--aph-text-secondary);
  text-align: center;
}

/* 放宽说明行：紧贴指标行下方，与空态那句说明同一字号，靠边而不居中（它挨着的是列表） */
.identity-relaxed {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--aph-text-secondary);
}

/*
 * 放宽那一屏里被认中的格子名：与 `SearchHighlight` 的命中段同一套强调（主题色 + 加粗），
 * 但不借用它的类名——那一层的语义是「命中的那几个字」，这里的语义是「你要的这一格」。
 */
.identity-field__name-hit {
  font-weight: 600;
  color: var(--aph-primary, var(--el-color-primary));
}

.identity-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 55vh;
  padding: 6px 4px;
  overflow-y: auto;
}

/* 条目卡片：对齐 PasswordTable 卡片观感（主题 surface 底 + 主题描边 + 轻阴影 + hover 上浮） */
.identity-card {
  padding: 12px 16px;
  background: var(--aph-surface-2);
  border: 1px solid var(--aph-surface-line);
  border-radius: 8px;
  box-shadow: 0 1px 4px rgb(var(--aph-primary-rgb) / 8%);
  transition: transform 0.2s ease;
}

.identity-card:hover {
  transform: translateY(-2px);
}

/*
 * 落点指示线：把手拖到目标卡上半 / 下半时，用卡片边缘的一道主色线标示插入位置。
 * 走 box-shadow 而非 border 或伪元素——它不占布局、不改元素数量，拖动过程中卡片
 * 不会因为多出一圈边框而抖动（覆盖的是 .identity-card 那层轻阴影，拖动结束即复原）。
 */
.identity-card.is-drop-before {
  box-shadow: 0 -3px 0 0 var(--aph-primary);
}

.identity-card.is-drop-after {
  box-shadow: 0 3px 0 0 var(--aph-primary);
}

.identity-card__header {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.identity-card.is-collapsed .identity-card__header {
  margin-bottom: 0;
}

/*
 * 手排档抓握把手：`draggable` 只挂它（不挂整卡），`tabindex` + `role=button`
 * 让 Alt+↑ / Alt+↓ 在纯键盘路径下也能换位。
 */
.identity-card__grip {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  font-size: 16px;
  color: var(--el-text-color-secondary);
  cursor: grab;
  user-select: none;
}

.identity-card__grip:active {
  cursor: grabbing;
}

.identity-card__grip:focus-visible {
  outline: 2px solid var(--aph-primary);
  outline-offset: 2px;
}

.identity-card__check {
  flex-shrink: 0;
  margin-right: 0;
}

.identity-card__title {
  display: flex;
  flex: 1;
  gap: 8px;
  align-items: center;
  min-width: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  cursor: pointer;
}

.identity-card__category {
  flex-shrink: 0;
}

.identity-card__actions {
  display: flex;
  flex-shrink: 0;
  gap: 4px;
}

/*
 * 图标之间的净间距归一到 8px（实测原先是 16px）：Element Plus 的
 * `.el-button + .el-button { margin-left: 12px }` 与这里的 `gap: 4px` 叠加，两处都没意识到
 * 对方存在。取值与条目详情抽屉的 `.detail-value` 对齐，让两处动作图标同一密度。
 * 5 槽恒在（见上方注释），间距收窄不会让按钮行横移。
 * 量的是盒子之间的净间距；按可见图标量，同步从 22px 收到 14px。
 */
.identity-card__actions .el-button + .el-button {
  margin-left: 4px;
}

/*
 * 命中区补到 WCAG 2.5.8 的 24px 下限：`link` 按钮的盒子只有 20×20（14px 图标 + 2×2px padding
 * + 2×1px 边框）。视觉尺寸与 DOM 都不动，`::after` 向外扩——`inset` 以 padding box 为基准，被 EP 按钮那 1px
 * 边框吃掉一格，故 −4px 实际外扩 3px，相邻热区之间仍留约 2px 中性带（抽屉侧真鼠标实测过）。
 * `.is-void` 用 `visibility: hidden` 占位，而该属性继承进伪元素，整块热区随之不参与命中，
 * 因此占位槽不会留下一个透明的可点区。
 */
.identity-card__actions .el-button {
  position: relative;
}

.identity-card__actions .el-button::after {
  position: absolute;
  inset: -4px;
  content: '';
}

/*
 * 动作行恒为 5 槽（折叠 / 显隐 / 整卡复制 / 编辑 / 删除）：折叠态或无机密字段的卡
 * 让眼睛按钮挂 `.is-void` 占位而不卸载，右对齐的按钮行因此在任何状态、任何卡型下
 * 横坐标完全一致。用 `visibility` 而不是 `opacity: 0`——它同时把按钮移出 Tab 序与
 * 无障碍树，不需要额外的 `aria-hidden` 或禁用逻辑。
 */
.identity-card__actions .is-void {
  visibility: hidden;
}

/* 字段行：文本 + 行内操作按钮（对标 PasswordDetailDrawer 的 .detail-value） */
.identity-field {
  display: flex;
  gap: 4px;
  align-items: center;
  min-width: 0;
}

.identity-field__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.identity-footer {
  display: flex;
  justify-content: space-between;
  width: 100%;
}

.identity-footer__left {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

/*
 * 与 `.identity-card__actions` 那条不同源：这里是文字按钮行，净间距跟弹窗 footer 一致取 12px，
 * 故接管掉 Element Plus 的相邻按钮边距——原先 `gap: 8px` 与它叠加成 20px。
 * 上面那条 `flex-wrap` 是给英文态兜底的：真机量具实测四颗按钮 751.68px，超出 760px 弹窗
 * footer 的 728px 可用宽（旧 20px 档下要 775.68px，且 `.el-dialog` 无 `overflow: hidden`，
 * 多出来的部分会直接探出弹窗圆角外）。中文态 545.08px 放得下，换行只在英文态发生。
 * 口径由 tests/architecture/dialogFooterDensityWiring.test.ts 守卫。
 */
.identity-footer__left :deep(.el-button + .el-button) {
  margin-left: 0;
}

.identity-file-input {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .identity-card {
    transition: none;
  }

  /* 回程条的三支动画一起摘掉（入场、底色点亮、箭头轻推）：发现性由「主题色文字 + 图标 + 点名站点」
     这三条静态线索承担，它们不依赖任何动效 */
  .identity-return,
  .identity-return.is-pulse .identity-return__action,
  .identity-return.is-pulse .identity-return__action :deep(.el-icon) {
    animation: none;
  }
}
</style>
