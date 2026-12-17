/**
 * 页面内联填充（字段内钥匙图标 + 迷你面板）
 *
 * 当填充模式为 'inline' 时：登录输入框获焦后，在其右侧内缘叠加一个钥匙图标；
 * 点击图标 → 主动令登录框失焦（关闭 Chrome 原生密码下拉）→ 展开一个类侧边栏的迷你面板
 * （顶部固定搜索、可滚动列表、底部固定“密码管理”）。选择某条后经 background 复用
 * FILL_PASSWORD 管线完成填充。
 *
 * 安全：内容脚本仅从 background 获取「当前域名匹配账号」的展示元数据（账号/标签/备注/网址，绝不含密码）；
 * 明文仅在用户显式选择时经 background 瞬时下发到本 frame，暴露面与侧边栏一致。
 *
 * 隔离：图标与面板同处一个 closed 模式 Shadow DOM，`all: initial` 宿主避免与页面样式互相污染；
 * 主题令牌以内联方式写入宿主，令图标/面板随整体主题换肤。
 */

import { MessageType } from '@/utils/types';
import type { InlineTotpCodeData, MatchingAccountMeta, MatchingAccountsResponse } from '@/utils/types';
import { logger } from '@/utils/logger';
import { STORAGE_KEYS } from '@/utils/storageKeys';
import { applyThemeTokensToHost, DEFAULT_THEME, type ThemeName } from '@/utils/theme';
import { getTagColor, parseTags } from '@/utils/tagUtils';
import { isCrossSubdomainTier } from '@/utils/domain';
import { filterByKeyword, normalizeSearchKeyword, substringMatcher } from '@/utils/keywordMatch';
import { tl, onLiteLocaleChanged } from '@/utils/i18n-lite';
import { copyTextToClipboard } from '@/entrypoints/content/domUtils';
import { attachHostEventIsolation } from './eventIsolation';

/** 钥匙图标（与 components/InlineKeyIcon.vue 保持一致，修改请同步） */
const KEY_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3 21 2"/><path d="m16 7 3 3"/></svg>`;

/** 搜索图标 */
const SEARCH_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>`;

/** 锁图标（锁定态） */
const LOCK_ICON = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;

/** 星形图标（收藏标记） */
const STAR_ICON = `<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" stroke="none"><path d="M12 2l2.9 6.3 6.9.7-5.1 4.6 1.4 6.8L12 17.3 5.9 20.4l1.4-6.8L2.2 9l6.9-.7z"/></svg>`;

/** 填入图标（TOTP 活码胶囊内的填充动作） */
const TOTP_FILL_ICON = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v10"/><path d="m7 8 5 5 5-5"/><path d="M5 21h14"/></svg>`;

/** 加号图标（空状态 CTA 按钮） */
const PLUS_ICON = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14"/><path d="M5 12h14"/></svg>`;

/**
 * 检索请求防抖窗口（毫秒）
 *
 * 逐字输入只在停顿后向 SW 请求一次拼音结果：本地子串过滤即时渲染，SW 那一路是补充而非前置，
 * 因此这个窗口只影响「拼音命中何时补齐」，不影响输入响应速度。取值权衡：
 * 太小会在快速连打时产生多次无效请求，太大使拼音命中迟迟不出现（感知明显）。
 */
const SEARCH_DEBOUNCE_MS = 120;

/**
 * 列表框元素 id（搜索框 `aria-controls` 的指向）
 *
 * 面板宿主是 closed shadow root，id 引用只在所属 shadow tree 内解析，
 * 因此多实例（多 iframe）共用同一常量不会互相指错。
 */
const LISTBOX_ID = 'aph-inline-list';

/** 选项行 id 前缀：`aria-activedescendant` 逐帧指向当前高亮行 */
const OPTION_ID_PREFIX = 'aph-inline-option-';

/** 图标与面板样式（使用主题令牌 var(--aph-*)，由宿主内联提供取值） */
const inlineStyles = `
:host {
  all: initial;
}

* {
  box-sizing: border-box;
}

/* 字段内触发图标 */
.aph-trigger {
  position: fixed;
  z-index: 2147483647;
  display: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  color: var(--aph-primary);
  background: #fff;
  border: 1px solid var(--aph-primary-border);
  border-radius: 6px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.aph-trigger.visible {
  display: inline-flex;
}

.aph-trigger:hover {
  transform: scale(1.08);
  box-shadow: 0 2px 8px rgb(var(--aph-primary-rgb) / 30%);
}

/* 透明点击热区扩展（44×44，满足 Apple HIG / Material 最小触控目标） */
.aph-trigger-hitarea {
  position: absolute;
  inset: -11px;
  z-index: -1;
  cursor: pointer;
  pointer-events: auto;
}

/* 首次引导气泡（终生仅展示一次，锚定钥匙图标上方，避开下方的 Chrome 原生密码下拉） */
.aph-hint {
  position: fixed;
  z-index: 2147483647;
  max-width: 240px;
  padding: 6px 10px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  font-size: 12px;
  line-height: 1.5;
  color: #fff;
  pointer-events: none;
  background: var(--aph-primary);
  border-radius: 8px;
  box-shadow: 0 4px 12px rgb(var(--aph-primary-rgb) / 35%);
  opacity: 0;
  transition: opacity 0.2s ease, transform 0.2s ease;
  transform: translateY(4px);
}

.aph-hint.visible {
  opacity: 1;
  transform: translateY(0);
}

/* 迷你面板 */
.aph-panel {
  position: fixed;
  z-index: 2147483647;
  display: none;
  flex-direction: column;
  width: 300px;
  max-width: 380px;
  max-height: 360px;
  overflow: hidden;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
  background: #fff;
  border: 1px solid var(--aph-primary-border);
  border-radius: 12px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.16), 0 2px 8px rgba(0, 0, 0, 0.08);
}

.aph-panel.visible {
  display: flex;
}

/* 顶部搜索 */
.aph-search {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid #f0f2f5;
}

.aph-search .aph-search-icon {
  display: flex;
  flex-shrink: 0;
  color: #9aa3af;
}

.aph-search input {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: #1f2937;
  background: transparent;
  border: none;
  outline: none;
}

/* 占位色与扩展页共用同一令牌（此前硬编码 #b6bcc6、白底仅 1.9:1，是全仓最浅的一处提示文字）。
   影子树拿不到 tokens.css，取值靠 theme.ts 的 SHADOW_NEUTRAL_TOKENS 内联进宿主，
   由 tests/architecture/shadowTokenCoverage.test.ts 保证两边逐字同值。 */
.aph-search input::placeholder {
  color: var(--aph-text-placeholder, #6e7582);
}

/* 列表 */
.aph-list {
  flex: 1;
  min-height: 0;
  padding: 6px 0;
  overflow-y: auto;
}

.aph-list::-webkit-scrollbar {
  width: 6px;
}

.aph-list::-webkit-scrollbar-thumb {
  background: #d7dbe0;
  border-radius: 3px;
}

.aph-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  cursor: pointer;
  transition: background 0.12s ease;
}

.aph-row:hover,
.aph-row.active {
  background: var(--aph-primary-bg);
}

.aph-row-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  color: var(--aph-primary);
  background: var(--aph-primary-bg);
  border-radius: 50%;
}

.aph-row.active .aph-row-icon {
  color: #fff;
  background: var(--aph-primary);
}

/* 网站图标：与钥匙图标同位展示，尺寸固定零偏移 */
.aph-row-favicon {
  width: 16px;
  height: 16px;
  object-fit: contain;
  border-radius: 3px;
}

.aph-row-main {
  flex: 1;
  min-width: 0;
}

.aph-row-account {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.aph-row-account .aph-star {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  color: #e6a23c;
}

.aph-row-account-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.aph-row-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
  overflow: hidden;
}

.aph-tag {
  flex-shrink: 0;
  max-width: 140px;
  padding: 0 6px;
  overflow: hidden;
  font-size: 11px;
  font-weight: 500;
  line-height: 16px;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid transparent;
  border-radius: 4px;
}

/* 跨子域来源标识：档位放宽后带出的非精确条目，回答「这条为什么出现在这里」 */
.aph-scope-chip {
  flex-shrink: 0;
  padding: 0 5px;
  font-size: 10px;
  line-height: 16px;
  color: var(--aph-text-muted, #9ca3af);
  background: var(--aph-surface-2, rgba(148, 163, 184, 0.12));
  /*
   * 描边取自品牌边框令牌，而非 --aph-border-light：后者是近白的中性分隔色，
   * 贴在同样近白的 --aph-surface-2 底上会几乎看不见，芯片轮廓就没了。
   * 与 TotpHandoffCapsule 的注入胶囊同一口径（浅底 + --aph-primary-border 描边），
   * 且三个变量都已内联写入宿主，换肤时整枚芯片一起跟随。
   */
  border: 1px solid var(--aph-primary-border, rgba(148, 163, 184, 0.35));
  border-radius: 4px;
}

/*
 * 环境来源标识：本地页声明「这一页其实是某环境的前端」后带出的条目。
 * 与跨子域 chip 用同一形状、主题色区分：两者回答的是同一个问题（这条为什么在这里），
 * 但只有环境 chip 需要读出主机名，因此给它更实一点的底色，避免被当成中性备注。
 */
.aph-scope-chip--env {
  color: var(--aph-primary, #409eff);
  background: var(--aph-primary-bg, rgba(64, 158, 255, 0.1));
  border-color: var(--aph-primary-border, rgba(64, 158, 255, 0.35));
}

/* 搜索命中高亮：重置 mark 默认黄底，主题色加重；标签内沿用标签自身配色仅加粗，与侧边栏高亮策略一致 */
.aph-hit {
  padding: 0;
  font-weight: 700;
  color: var(--aph-primary);
  background: transparent;
}

.aph-tag .aph-hit {
  color: inherit;
}

/* 补充信息槽位（备注优先、URL 兜底，二者互斥展示）的弱化样式 */
.aph-url,
.aph-remark {
  overflow: hidden;
  font-size: 11px;
  color: #9aa3af;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 2FA 徽标（button 触发器）：点击后经 background 拉取一次性动态码，原位展开活码胶囊 */
.aph-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  font-family: inherit;
  font-size: 10px;
  line-height: 16px;
  color: var(--aph-primary);
  background: var(--aph-primary-bg);
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}

.aph-badge:hover {
  color: #fff;
  background: var(--aph-primary);
}

/* TOTP 活码胶囊：点击胶囊复制动态码，右侧按钮触发页面填充 */
.aph-totp {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  line-height: 16px;
  color: var(--aph-primary);
  background: var(--aph-primary-bg);
  border-radius: 4px;
  cursor: pointer;
}

.aph-totp-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 1px;
}

.aph-totp-countdown {
  min-width: 16px;
  font-size: 10px;
  color: #9aa3af;
  text-align: right;
}

.aph-totp-fill {
  display: inline-flex;
  align-items: center;
  margin-left: 2px;
  padding: 0;
  color: var(--aph-primary);
  background: transparent;
  border: none;
  cursor: pointer;
  opacity: 0.7;
  transition: opacity 0.15s ease;
}

.aph-totp-fill:hover {
  opacity: 1;
}

.aph-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 26px 16px;
  font-size: 13px;
  color: #9aa3af;
  text-align: center;
}

/* 首帧骨架屏：按真实「搜索栏 + 3 行账号」的比例占位。
   行高固定 53px（与 .aph-row 实测一致），数据回来时面板高度基本不跳，
   避免慢回包下「spinner 小条 → 列表」造成的高度闪烁。 */
.aph-skeleton {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.aph-skeleton-search {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid #f0f2f5;
}

.aph-skeleton-list {
  padding: 6px 0;
}

.aph-skeleton-row {
  display: flex;
  gap: 10px;
  align-items: center;
  height: 53px;
  padding: 8px 12px;
  box-sizing: border-box;
}

.aph-skeleton-icon {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border-radius: 50%;
}

.aph-skeleton-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}

.aph-skeleton-line {
  height: 10px;
  border-radius: 5px;
}

.aph-skeleton-line--primary {
  width: 42%;
}

.aph-skeleton-line--secondary {
  width: 64%;
  height: 8px;
}

.aph-skeleton-bar {
  width: 100%;
  height: 10px;
  border-radius: 5px;
}

.aph-skeleton-icon,
.aph-skeleton-line,
.aph-skeleton-bar {
  background: linear-gradient(
    90deg,
    var(--aph-surface-2, rgba(148, 163, 184, 0.12)) 25%,
    var(--aph-primary-bg, rgba(64, 158, 255, 0.1)) 37%,
    var(--aph-surface-2, rgba(148, 163, 184, 0.12)) 63%
  );
  background-size: 400% 100%;
  animation: aphShimmer 1.4s ease infinite;
}

@keyframes aphShimmer {
  from {
    background-position: 100% 0;
  }

  to {
    background-position: 0 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .aph-skeleton-icon,
  .aph-skeleton-line,
  .aph-skeleton-bar {
    animation: none;
  }
}

/* 骨架屏的无障碍替代文本：视觉隐藏但保持读屏可播报 */
.aph-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  white-space: nowrap;
  clip-path: inset(50%);
}

.aph-empty-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  padding: 6px 14px;
  font-size: 12px;
  font-weight: 500;
  color: var(--aph-primary);
  background: var(--aph-primary-bg);
  border: 1px solid var(--aph-primary-border);
  border-radius: 16px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.aph-empty-add-btn:hover {
  color: #fff;
  background: var(--aph-primary);
  border-color: var(--aph-primary);
}

/* 文字级深链按钮（跨子域匹配 / 到全库找）：与「添加此网站账号」拉开一层权重 */
.aph-empty-domain-btn,
.aph-empty-searchall-btn {
  margin-top: 8px;
  padding: 2px 6px;
  font-size: 11px;
  color: var(--aph-primary);
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: opacity 0.2s ease;
}

.aph-empty-domain-btn:hover,
.aph-empty-searchall-btn:hover {
  text-decoration: underline;
}

/* 列表尾部「还有 N 条」：与空态那两枚深链同级，居中贴在列表末尾 */
.aph-more-btn {
  display: block;
  margin: 2px auto 0;
  padding: 4px 6px;
  font-size: 11px;
  color: var(--aph-primary);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: 4px;
  transition: opacity 0.2s ease;
}

.aph-more-btn:hover {
  text-decoration: underline;
}

/* 底部管理 */
.aph-footer {
  flex-shrink: 0;
  padding: 8px 12px;
  border-top: 1px solid #f0f2f5;
}

.aph-manage {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 8px 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--aph-primary);
  background: var(--aph-primary-bg);
  border: 1px solid var(--aph-primary-border);
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s ease;
}

.aph-manage:hover {
  color: #fff;
  background: var(--aph-primary);
  border-color: var(--aph-primary);
}

/* 锁定态 */
.aph-locked {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px;
  cursor: pointer;
}

.aph-locked:hover {
  background: var(--aph-primary-bg);
}

.aph-locked-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  color: var(--aph-primary);
  background: var(--aph-primary-bg);
  border-radius: 50%;
}

.aph-locked-title {
  font-size: 13px;
  font-weight: 500;
  color: #1f2937;
}

.aph-locked-desc {
  margin-top: 1px;
  font-size: 12px;
  color: #6b7280;
}

.aph-no-master {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px;
  cursor: pointer;
}

.aph-no-master:hover {
  background: var(--aph-primary-bg);
}

.aph-no-master-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  color: var(--aph-primary);
  background: var(--aph-primary-bg);
  border-radius: 50%;
}

.aph-no-master-content {
  flex: 1;
  min-width: 0;
}

.aph-no-master-title {
  font-size: 13px;
  font-weight: 500;
  color: #1f2937;
}

.aph-no-master-desc {
  margin-top: 1px;
  font-size: 12px;
  color: #6b7280;
}

.aph-no-master-btn {
  flex-shrink: 0;
  padding: 4px 12px;
  font-size: 12px;
  font-weight: 500;
  color: #fff;
  background: var(--aph-primary);
  border: none;
  border-radius: 4px;
  cursor: pointer;
}

.aph-no-master-btn:hover {
  opacity: 0.9;
}

/*
 * 减弱动效档：只撤位移与缩放，保留阴影与透明度变化。
 * 触发图标的悬浮反馈由 box-shadow 承担，引导气泡的入场由 opacity 承担——
 * 撤掉整条 transition 会把这两个状态提示一起删掉，故逐项降级。
 */
@media (prefers-reduced-motion: reduce) {
  .aph-trigger {
    transition: box-shadow 0.12s ease;
  }

  .aph-trigger:hover {
    transform: none;
  }

  .aph-hint {
    transform: none;
    transition: opacity 0.2s ease;
  }
}
`;

/** 首次引导气泡自动消失延迟（毫秒） */
const HINT_AUTO_HIDE_MS = 5000;

/** 首次引导气泡淡出过渡时长（毫秒，与 .aph-hint 的 CSS transition 保持一致） */
const HINT_FADE_MS = 200;

/** 面板与输入框/视口边缘的间距（px） */
const PANEL_GAP = 4;

/** 面板水平方向的最小视口边距（px） */
const PANEL_MARGIN = 8;

/** 窄视口（如嵌套 iframe 登录框）下面板高度的压缩下限（px），保证搜索行 + 至少一条账号可用 */
const PANEL_MIN_HEIGHT = 120;

/** 触发图标距输入框右内缘的基础偏移（px，无眼睛图标需要避让时） */
const TRIGGER_BASE_RIGHT_OFFSET = 6;

/** showTriggerFor 选项 */
interface TriggerOptions {
  /** 密码显隐眼睛按钮从该字段右缘向内占去的宽度（px，用于图标避让；无眼睛时为 0） */
  eyeToggleReserve?: number;
}

/**
 * 内联填充管理器（每个内容脚本 frame 一个实例）
 */
/** 面板打开结果：'dismissed' 表示用户在取数返回前主动收起，调用方必须终止回落轮次 */
export type InlinePanelOpenResult = 'opened' | 'failed' | 'dismissed';

export class InlineFillDropdown {
  private shadowHost: HTMLElement | null = null;
  private shadowRoot: ShadowRoot | null = null;
  private triggerEl: HTMLElement | null = null;
  private panelEl: HTMLElement | null = null;

  /** 当前锚定的输入框 */
  private currentInput: HTMLInputElement | null = null;
  /** 触发图标右内缘偏移（避让眼睛图标时增大） */
  private iconRightOffset = TRIGGER_BASE_RIGHT_OFFSET;

  /** 全量匹配账号（打开面板时拉取） */
  private accounts: MatchingAccountMeta[] = [];
  /**
   * 放宽档位后可额外带出的同主域条目数（空态引导用，由 background 按档位算好）
   *
   * 内容脚本不自行解析域名：档位语义只有一个真源，这里只消费结论。
   */
  private crossDomainCount = 0;
  /**
   * 本站匹配集的命中总条数（打开面板那次请求带回，缺省按已下发条数计）
   *
   * 与 `accounts.length` 的差即「被 `INLINE_MAX_RESULT_ROWS` 截掉的条数」，
   * 只用于尾部读数，不参与过滤。
   */
  private totalMatched = 0;
  /**
   * 当前列表尾部还没展示的条数（0 表示不显示尾部读数）
   *
   * 只在**读到的就是权威结果**时为真：无关键词时看 `totalMatched`，有关键词且 SW 拼音结果
   * 已回包时看 `serverTotalMatched`。本地乐观子集是「截断集的子集」，两个上界叠在一起
   * 算出的剩余是个假数，因此那一帧不给读数。
   */
  private hiddenRows = 0;
  /** `serverFiltered` 对应的命中总条数（SW 侧截断前），随回包一起写 */
  private serverTotalMatched = 0;
  /** 搜索过滤后的账号 */
  private filtered: MatchingAccountMeta[] = [];
  /**
   * 搜索关键字
   *
   * 唯一写入点是 `handleSearchInput`，且一律经 `normalizeSearchKeyword` 归一（trim + 64 字上限），
   * 因此读取方无需再 trim；`renderList` 的关键词高亮与发往后台的 `keyword` 用的就是这一个串。
   */
  private searchKeyword = '';
  /**
   * Background 侧的检索结果（拼音 / 首字母缩写）
   *
   * 内容脚本世界加载不了 `pinyin-match` chunk（扩展未声明 web_accessible_resources），
   * 故拼音由 SW 代跑：本地子串结果先乐观渲染，本字段回包且关键词一致时替换为它的超集。
   */
  private serverFiltered: MatchingAccountMeta[] | null = null;
  /** `serverFiltered` 所属的关键词（trim 后），不一致即视为过期结果丢弃 */
  private serverKeyword = '';
  /**
   * 检索请求序号
   *
   * 与 `requestSeq` 分开：打开面板与逐字检索是两条独立链路，
   * 在途检索响应只允许影响列表，绝不能触碰 `panelOpen`。
   */
  private searchSeq = 0;
  /** 检索防抖计时器（逐字输入时只在停顿后请求一次） */
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  /** 键盘高亮索引（-1 未高亮；有结果时由 `applyFilter` 默认为 0） */
  private activeIndex = -1;
  /** 会话是否锁定 */
  private locked = false;
  private noMasterPassword = false;

  /** 图标是否可见 */
  private iconVisible = false;
  /** 面板是否打开 */
  private panelOpen = false;
  /** 请求序号，用于丢弃过期响应 */
  private requestSeq = 0;
  /**
   * 用户主动收起次数（Esc / 外部点击 / 快捷键 toggle）
   *
   * openPanel 在等待取数期间若观察到该计数变化，说明用户已经主动关掉了骨架，
   * 必须返回 dismissed 让 background 终止回落轮次——否则慢回包会把面板重新打开。
   */
  private userDismissCount = 0;
  /** 布局跟随 rAF 句柄（图标/面板可见期间逐帧跟踪输入框 rect） */
  private followRaf: number | null = null;
  /** 布局跟随上一帧的输入框 rect 指纹 */
  private followLastRectKey = '';
  /** 图标失焦隐藏计时器 */
  private hideIconTimer: ReturnType<typeof setTimeout> | null = null;
  /** 首次引导气泡元素（终生仅展示一次） */
  private hintEl: HTMLElement | null = null;
  /** 引导气泡自动隐藏计时器 */
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  /** 引导是否已处理完毕（内存缓存，避免每次获焦重复读 storage） */
  private hintSettled = false;
  /** 当前主题（由 FormDetector 依据配置推送，避免每次获焦读取 storage） */
  private currentTheme: ThemeName = DEFAULT_THEME;

  /** TOTP 活码状态（key: 账号 ID；仅面板打开期间保留，关闭即清空） */
  private totpStates = new Map<string, InlineTotpCodeData>();
  /** TOTP 拉取/刷新中的账号 ID 集合（防抖并发点击与到期重复刷新） */
  private totpPending = new Set<string>();
  /** TOTP 倒计时刷新定时器（有活码展示时运行，每秒一次） */
  private totpTimer: ReturnType<typeof setInterval> | null = null;

  /** 语言变更订阅取消函数（确保 destroy 时清理，防止内存泄漏） */
  private unsubscribeLocale: (() => void) | null = null;

  /**
   * 为登录字段展示触发图标（获焦触发，不拉取数据）
   * @param input 目标输入框
   * @param options 触发选项（图标避让等）
   */
  showTriggerFor(input: HTMLInputElement, options: TriggerOptions = {}): void {
    // 面板已针对同一输入框打开时，无需重复处理
    if (this.panelOpen && this.currentInput === input) return;

    // 清除上一字段遗留的隐藏计时器，避免其在新字段展示图标后误触发隐藏
    if (this.hideIconTimer) {
      clearTimeout(this.hideIconTimer);
      this.hideIconTimer = null;
    }
    // 切换到新字段前解绑旧输入框的 blur 监听，避免监听器泄漏
    if (this.currentInput && this.currentInput !== input) {
      this.currentInput.removeEventListener('blur', this.handleFieldBlur);
    }

    this.currentInput = input;
    // 钥匙右缘贴住眼睛按钮左缘：眼睛只压进字段一截时只让出那一截，压得比基础偏移还浅则不必让
    this.iconRightOffset = Math.max(TRIGGER_BASE_RIGHT_OFFSET, options.eyeToggleReserve ?? 0);
    this.ensureShadow();

    this.iconVisible = true;
    this.positionTrigger();
    this.triggerEl?.classList.add('visible');
    this.attachTriggerInteractions();
    // 逐帧跟踪入场动画/iframe 二次布局期间的 rect 变化，避免图标停留在瞬态坐标
    this.syncFollow();
    // 首次使用引导：内联为默认填充方式后，用一次性气泡补偿钥匙图标的可发现性
    void this.maybeShowFirstUseHint();
  }

  /**
   * 直接为指定输入框展开面板（快捷键 / Popup / 右键菜单引导触发）
   *
   * 跳过图标展示阶段，复用 openPanel 的完整链路（失焦登录框 → 拉取匹配账号 → 渲染定位）。
   * 回传「面板是否真的可见」而非「是否发起了打开」：调用方（background 的会话失效引导）
   * 据此决定要不要回退到通知/提示条反馈，否则取数失败时会出现「点了什么都没发生」的静默窗口。
   * @param input 目标输入框（面板锚定其下方）
   * @returns 面板最终状态：已打开 / 失败 / 取数期间被用户主动收起
   */
  openPanelFor(input: HTMLInputElement): Promise<InlinePanelOpenResult> {
    // 面板已针对同一输入框打开时，无需重复处理
    if (this.panelOpen && this.currentInput === input) return Promise.resolve('opened');

    // 清除上一字段遗留的隐藏计时器，避免其在面板打开后误触发图标态清理
    if (this.hideIconTimer) {
      clearTimeout(this.hideIconTimer);
      this.hideIconTimer = null;
    }
    // 切换到新字段前解绑旧输入框的 blur 监听，避免监听器泄漏
    if (this.currentInput && this.currentInput !== input) {
      this.currentInput.removeEventListener('blur', this.handleFieldBlur);
    }

    this.currentInput = input;
    this.ensureShadow();
    return this.openPanel();
  }

  /**
   * 隐藏触发图标
   */
  private hideIcon(): void {
    this.iconVisible = false;
    this.syncFollow();
    this.triggerEl?.classList.remove('visible');
    this.detachTriggerInteractions();
    this.hideHint();
  }

  /**
   * 取数失败时把 UI 回滚到「图标可见」态
   *
   * `openPanel` 一进入就 `hideIcon()`，成功路径由面板接管可见 UI；失败早退若不回滚，
   * 图标消失且 blur 监听已解绑，用户必须失焦再获焦才能重新唤起面板，表现为
   * 「点了图标什么都没发生」。回滚复用与 `showTriggerFor` 相同的展示序列。
   * 仅在结果仍归属本次请求（seq 未被取代、期间无人打开面板）时执行，避免覆盖并发链路的终态。
   * @param seq 本次 openPanel 的请求序号
   * @param hadIcon 进入 openPanel 前图标是否可见——快捷键 / Popup 引导路径本就没有图标，
   *   失败时不该凭空造一个出来，因此只在点击图标展开的场景回滚
   */
  private restoreIconAfterFailedOpen(seq: number, hadIcon: boolean): void {
    if (!hadIcon) return;
    if (seq !== this.requestSeq || this.panelOpen) return;
    if (!this.currentInput || !this.triggerEl) return;
    // 期间遗留的失焦计时器会在 150ms 后再次隐藏图标，先取消
    if (this.hideIconTimer) {
      clearTimeout(this.hideIconTimer);
      this.hideIconTimer = null;
    }

    this.iconVisible = true;
    this.positionTrigger();
    // positionTrigger 判定输入框已滚出视口时会自行 hideIcon，此时不再强显
    if (!this.iconVisible) return;
    this.triggerEl.classList.add('visible');
    this.attachTriggerInteractions();
    this.syncFollow();
  }

  /**
   * 关闭面板并隐藏图标（回到无 UI 状态）
   */
  hide(): void {
    this.closePanel();
    this.hideIcon();
  }

  /**
   * 面板已打开时收起它（快捷键"再按一次隐藏"的语义）
   *
   * 与 Esc 收起保持同一终态：不恢复钥匙图标，用户重新聚焦输入框后图标才会出现。
   *
   * @returns 是否真的收起了一个已打开的面板
   */
  closePanelIfOpen(): boolean {
    if (!this.panelOpen) return false;
    this.userDismissCount += 1;
    this.closePanel();
    return true;
  }

  /**
   * 销毁实例，移除 DOM 与监听
   */
  destroy(): void {
    this.detachTriggerInteractions();
    this.detachPanelInteractions();
    if (this.followRaf !== null) {
      cancelAnimationFrame(this.followRaf);
      this.followRaf = null;
    }
    this.followLastRectKey = '';
    this.unsubscribeLocale?.();
    this.unsubscribeLocale = null;
    if (this.hideIconTimer) {
      clearTimeout(this.hideIconTimer);
      this.hideIconTimer = null;
    }
    if (this.hintTimer) {
      clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
    this.clearTotpStates();
    this.clearSearchState();
    this.hintEl = null;
    this.shadowHost?.remove();
    this.shadowHost = null;
    this.shadowRoot = null;
    this.triggerEl = null;
    this.panelEl = null;
    this.currentInput = null;
    this.accounts = [];
    this.filtered = [];
    this.iconVisible = false;
    this.panelOpen = false;
  }

  /**
   * 惰性创建 Shadow DOM（图标 + 面板同处一个宿主）
   */
  private ensureShadow(): void {
    if (this.shadowRoot) return;

    this.shadowHost = document.createElement('aph-inline-fill-root');
    this.shadowHost.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; z-index: 2147483647;';
    this.shadowRoot = this.shadowHost.attachShadow({ mode: 'closed' });

    const styleEl = document.createElement('style');
    styleEl.textContent = inlineStyles;
    this.shadowRoot.appendChild(styleEl);

    this.triggerEl = document.createElement('button');
    this.triggerEl.className = 'aph-trigger';
    this.triggerEl.setAttribute('title', tl('cs.inline.trigger'));
    this.triggerEl.innerHTML = KEY_ICON;
    // 透明点击热区：绝对定位扩展至 44×44px，事件冒泡至 trigger 按钮
    const hitArea = document.createElement('div');
    hitArea.className = 'aph-trigger-hitarea';
    this.triggerEl.appendChild(hitArea);
    // mousedown 阻止默认，避免点击图标令登录框失焦（保持后续 blur 时序可控）
    this.triggerEl.addEventListener('mousedown', e => e.preventDefault());
    this.triggerEl.addEventListener('click', this.handleTriggerClick);
    this.shadowRoot.appendChild(this.triggerEl);

    this.panelEl = document.createElement('div');
    this.panelEl.className = 'aph-panel';
    this.shadowRoot.appendChild(this.panelEl);

    document.body.appendChild(this.shadowHost);

    // 宿主级事件隔离：图标/面板内的事件在宿主冒泡阶段统一终结，不再冒泡到页面 document——
    // 弹窗组件（如豆包手机号登录）的「点击外部关闭」多监听 pointerdown/mousedown，
    // 元素级 click stopPropagation 拦不住这些更早的类型，点击钥匙图标会被判为外部交互导致弹窗意外关闭。
    // 隔离挂在宿主上覆盖整棵注入子树（含引导气泡与运行时动态节点），新增 UI 不会遗漏。
    attachHostEventIsolation(this.shadowHost);

    // 应用当前缓存的主题令牌到宿主（取值由 FormDetector 依据配置推送）
    applyThemeTokensToHost(this.shadowHost, this.currentTheme);

    // 语言切换时就地刷新面板文案与引导气泡（含初始化异步加载完成后的首次通知）
    this.unsubscribeLocale?.();
    this.unsubscribeLocale = onLiteLocaleChanged(() => this.refreshPanelLocale());
  }

  /**
   * 更新主题：缓存主题名并对已创建的宿主实时换肤
   *
   * 由 FormDetector 在配置加载/变更时推送，避免本实例在每次获焦时读取 storage。
   * @param theme 主题名
   */
  setTheme(theme: ThemeName): void {
    this.currentTheme = theme;
    if (this.shadowHost) applyThemeTokensToHost(this.shadowHost, theme);
  }

  /**
   * 语言切换时就地刷新面板文案与引导气泡（由 onLiteLocaleChanged 订阅触发）
   *
   * 面板打开中：复用已缓存的 accounts/locked/searchKeyword 状态重建面板，
   * 无需重新请求匹配账号数据，开销与 openPanel 的 buildPanel 调用一致。
   * 引导气泡可见时同步更新文案。触发图标 title 一并刷新。
   */
  private refreshPanelLocale(): void {
    // 触发图标 tooltip
    if (this.triggerEl) this.triggerEl.setAttribute('title', tl('cs.inline.trigger'));

    // 引导气泡
    if (this.hintEl) this.hintEl.textContent = tl('cs.inline.firstUseHint');

    // 面板打开中则重建（状态已缓存，无需重新拉取账号数据）
    if (this.panelOpen && this.panelEl) {
      this.detachPanelInteractions();
      this.buildPanel();
      this.attachPanelInteractions();
    }
  }

  // ==================== 触发图标 ====================

  /**
   * 图标点击：打开面板
   */
  private handleTriggerClick = (e: Event): void => {
    e.stopPropagation();
    void this.openPanel();
  };

  /**
   * 定位触发图标到输入框右内缘（垂直居中）
   */
  private positionTrigger(): void {
    if (!this.triggerEl || !this.currentInput) return;
    const rect = this.currentInput.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.width === 0 || rect.height < 18) {
      this.hideIcon();
      return;
    }
    const size = 22;
    const left = rect.right - size - this.iconRightOffset;
    const top = rect.top + (rect.height - size) / 2;
    this.triggerEl.style.left = `${Math.round(left)}px`;
    this.triggerEl.style.top = `${Math.round(top)}px`;
    this.positionHint();
  }

  /**
   * 开启布局跟随：图标或面板可见期间逐帧跟踪输入框 rect，变化即重定位
   *
   * iframe 二次布局、入场动画、异步样式加载等场景下，输入框 rect 可能在短暂稳定后
   * 再次漂移，且全程不产生 window scroll/resize 事件；短时观察窗口（稳定即结束）
   * 覆盖不到，图标/面板会停留在瞬态坐标（部分 iframe 登录页图标偏移的根因）。
   * 跟随仅在 rect 变化时重定位，稳定帧只读一次 rect、不写样式；UI 隐藏后自动停止。
   */
  private syncFollow(): void {
    if (!this.iconVisible && !this.panelOpen) {
      if (this.followRaf !== null) {
        cancelAnimationFrame(this.followRaf);
        this.followRaf = null;
      }
      this.followLastRectKey = '';
      return;
    }
    if (this.followRaf !== null) return;
    this.followLastRectKey = '';
    this.followRaf = requestAnimationFrame(this.followTick);
  }

  /**
   * 布局跟随每帧：rect 变化时重定位图标/面板；UI 均隐藏时停止跟随
   */
  private followTick = (): void => {
    this.followRaf = null;
    if (!this.iconVisible && !this.panelOpen) return;
    if (this.currentInput) {
      const rect = this.currentInput.getBoundingClientRect();
      const key = `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)},${Math.round(rect.height)}`;
      if (key !== this.followLastRectKey) {
        this.followLastRectKey = key;
        if (this.panelOpen) this.positionPanel();
        else this.positionTrigger();
      }
    }
    // positionTrigger/positionPanel 可能因输入框滚出视口隐藏 UI，此时停止跟随
    if (!this.iconVisible && !this.panelOpen) {
      this.followLastRectKey = '';
      return;
    }
    this.followRaf = requestAnimationFrame(this.followTick);
  };

  // ==================== 首次引导气泡 ====================

  /**
   * 首次展示钥匙图标时展示一次性引导气泡（终生仅一次，展示即写入标记）
   *
   * 默认填充方式切换为内联后，钥匙图标相比自动弹出的侧边栏更隐蔽，
   * 用气泡提示补偿可发现性；5 秒后自动淡出，图标点击/面板展开/失焦时立即移除。
   */
  private async maybeShowFirstUseHint(): Promise<void> {
    if (this.hintSettled || this.hintEl) return;
    // 先行占位，避免快速多次获焦并发重复展示
    this.hintSettled = true;
    try {
      const result = await chrome.storage.local.get(STORAGE_KEYS.INLINE_FILL_HINT_SHOWN);
      if (result[STORAGE_KEYS.INLINE_FILL_HINT_SHOWN]) return;
      // 异步窗口内图标可能已隐藏/面板已打开，不再展示（标记未写入，下次获焦仍有机会）
      if (!this.iconVisible || this.panelOpen || !this.shadowRoot) {
        this.hintSettled = false;
        return;
      }
      // 先写标记再渲染：把多 frame / 多标签页并发窗口从“渲染+写入”压缩至单次 get/set 间隙
      await chrome.storage.local.set({ [STORAGE_KEYS.INLINE_FILL_HINT_SHOWN]: true });
      // 写标记期间的 await 窗口内状态可能再变，渲染前复查一次
      if (this.iconVisible && !this.panelOpen && this.shadowRoot) {
        this.renderHint();
      }
    } catch (error) {
      logger.debug('内联首次引导气泡处理失败（扩展上下文可能失效）:', error);
    }
  }

  /**
   * 渲染引导气泡并启动自动消失计时
   */
  private renderHint(): void {
    if (!this.shadowRoot) return;
    this.hintEl = document.createElement('div');
    this.hintEl.className = 'aph-hint';
    this.hintEl.textContent = tl('cs.inline.firstUseHint');
    this.shadowRoot.appendChild(this.hintEl);
    this.positionHint();
    // 下一帧再添加 visible，确保淡入过渡生效
    requestAnimationFrame(() => this.hintEl?.classList.add('visible'));
    this.hintTimer = setTimeout(() => this.hideHint(), HINT_AUTO_HIDE_MS);
  }

  /**
   * 将引导气泡定位到钥匙图标上方（右对齐，随滚动/缩放重定位）
   *
   * 放上方而非下方：Chrome 原生密码下拉固定出现在输入框正下方，
   * 且作为浏览器级 UI 层级永远高于页面内容，下方放置会被其遮挡；
   * 仅当输入框贴近视口顶部、上方放不下时降级回下方。
   */
  private positionHint(): void {
    if (!this.hintEl || !this.triggerEl) return;
    const triggerLeft = parseFloat(this.triggerEl.style.left) || 0;
    const triggerTop = parseFloat(this.triggerEl.style.top) || 0;
    const left = Math.max(8, triggerLeft + 22 - this.hintEl.offsetWidth);
    const above = triggerTop - this.hintEl.offsetHeight - 10;
    const top = above >= 8 ? above : triggerTop + 28;
    this.hintEl.style.left = `${Math.round(left)}px`;
    this.hintEl.style.top = `${Math.round(top)}px`;
  }

  /**
   * 淡出并移除引导气泡
   */
  private hideHint(): void {
    if (this.hintTimer) {
      clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
    const el = this.hintEl;
    if (!el) return;
    this.hintEl = null;
    el.classList.remove('visible');
    // 过渡结束后移除节点
    setTimeout(() => el.remove(), HINT_FADE_MS);
  }

  /**
   * 绑定图标阶段监听（失焦隐藏）
   *
   * 滚动/缩放重定位由布局跟随（syncFollow）逐帧覆盖，无需额外监听
   */
  private attachTriggerInteractions(): void {
    this.currentInput?.addEventListener('blur', this.handleFieldBlur);
  }

  /**
   * 解绑图标阶段监听
   */
  private detachTriggerInteractions(): void {
    this.currentInput?.removeEventListener('blur', this.handleFieldBlur);
  }

  /**
   * 登录框失焦：延迟隐藏图标（面板打开中则不隐藏）
   */
  private handleFieldBlur = (): void => {
    if (this.hideIconTimer) clearTimeout(this.hideIconTimer);
    this.hideIconTimer = setTimeout(() => {
      this.hideIconTimer = null;
      if (!this.panelOpen) this.hideIcon();
    }, 150);
  };

  // ==================== 面板 ====================

  /**
   * 首帧骨架屏
   *
   * 按真实「搜索栏 + 3 行账号」的比例占位（行高 53px 与 .aph-row 一致），
   * 数据回来时面板高度基本不变；不渲染任何账号文本，避免旧结果闪现。
   * 读屏通过视觉隐藏的 loading 文案获知状态；骨架阶段已绑定 Esc / 外部点击。
   */
  private renderLoadingPanel(): void {
    if (!this.panelEl) return;
    const root = document.createElement('div');
    root.className = 'aph-skeleton';
    root.setAttribute('role', 'status');
    root.setAttribute('aria-live', 'polite');

    const srText = document.createElement('span');
    srText.className = 'aph-sr-only';
    srText.textContent = tl('cs.inline.loading');
    root.append(srText);

    const search = document.createElement('div');
    search.className = 'aph-skeleton-search';
    const bar = document.createElement('div');
    bar.className = 'aph-skeleton-bar';
    search.append(bar);
    root.append(search);

    const list = document.createElement('div');
    list.className = 'aph-skeleton-list';
    for (let index = 0; index < 3; index += 1) {
      const row = document.createElement('div');
      row.className = 'aph-skeleton-row';
      const icon = document.createElement('div');
      icon.className = 'aph-skeleton-icon';
      const main = document.createElement('div');
      main.className = 'aph-skeleton-main';
      const primary = document.createElement('div');
      primary.className = 'aph-skeleton-line aph-skeleton-line--primary';
      const secondary = document.createElement('div');
      secondary.className = 'aph-skeleton-line aph-skeleton-line--secondary';
      main.append(primary, secondary);
      row.append(icon, main);
      list.append(row);
    }
    root.append(list);

    this.panelEl.replaceChildren(root);
  }

  /**
   * 打开面板：失焦登录框（关闭 Chrome 原生下拉）→ 首帧骨架 → 拉取匹配账号 → 渲染
   *
   * 骨架先于取数可见，因此快捷键与图标点击的"按下到见面板"不再包含 SW 往返；
   * 取数完成后的渲染仍在同一请求序号保护下，不会覆盖期间的新打开/已关闭状态。
   *
   * @returns 打开结果：opened / failed（取数或定位失败）/ dismissed（取数期间被用户收起）
   */
  private async openPanel(): Promise<InlinePanelOpenResult> {
    if (!this.currentInput) return 'failed';
    const input = this.currentInput;

    this.panelOpen = true;
    const hadIcon = this.iconVisible;
    this.hideIcon();
    // 立即失焦登录框，令 Chrome 原生密码下拉关闭，避免与本面板重叠
    try {
      input.blur();
    } catch {
      // 忽略 blur 异常
    }

    const seq = ++this.requestSeq;
    const dismissMark = this.userDismissCount;

    // 首帧先亮骨架：唤起延迟不再包含 SW 往返（缓存解密 + 排序 + 站点图标），
    // 数据回来前用户也能看到面板已经打开，且此时就能用 Esc / 外部点击收起
    this.renderLoadingPanel();
    this.panelEl?.classList.add('visible');
    this.positionPanel();
    if (!this.panelOpen) return 'failed';
    this.syncFollow();
    this.attachPanelInteractions();

    let response: { success?: boolean; data?: MatchingAccountsResponse } | undefined;
    try {
      response = await chrome.runtime.sendMessage({ type: MessageType.GET_MATCHING_ACCOUNTS });
    } catch (error) {
      logger.debug('内联面板：获取匹配账号失败（扩展上下文可能失效）:', error);
      // 只有结果仍归属本次请求才收尾：旧请求的失败不能把 `panelOpen` 置回 false，
      // 否则同期在途的新请求即便取数成功，也会在下面的守卫处被判定为「已被关闭」而丢弃
      if (seq === this.requestSeq) {
        if (this.userDismissCount !== dismissMark || !this.panelOpen) return 'dismissed';
        this.closePanel();
        this.restoreIconAfterFailedOpen(seq, hadIcon);
      }
      return 'failed';
    }
    // 期间用户已收起（Esc / 外部点击 / 快捷键 toggle）：报告 dismissed，
    // 让 background 终止后续回落轮次，绝不把用户刚关掉的面板再打开
    if (seq !== this.requestSeq) return 'dismissed';
    if (this.userDismissCount !== dismissMark || !this.panelOpen) return 'dismissed';
    if (!response || !response.success || !response.data) {
      this.closePanel();
      this.restoreIconAfterFailedOpen(seq, hadIcon);
      return 'failed';
    }

    this.locked = response.data.locked;
    this.noMasterPassword = !!response.data.noMasterPassword;
    this.accounts = response.data.accounts || [];
    this.totalMatched = response.data.totalMatched ?? this.accounts.length;
    this.crossDomainCount = response.data.crossDomainCount ?? 0;
    this.clearSearchState();
    this.activeIndex = -1;

    this.buildPanel();
    // 先置可见再定位：.aph-panel 默认 display:none，不可见时 offsetHeight 恒为 0，
    // 会导致首开时上下空间判断失效（嵌套 iframe 等窄视口下面板被裁切）。
    // 定位与置可见在同一同步任务内完成，不会闪现错误位置。
    this.panelEl?.classList.add('visible');
    this.positionPanel();
    // positionPanel 可能因输入框滚出视口而关闭面板，此时不再继续绑定与聚焦
    if (!this.panelOpen) return 'failed';
    this.syncFollow();
    this.attachPanelInteractions();
    if (!this.locked) this.focusSearch();
    return 'opened';
  }

  /**
   * 关闭面板
   */
  private closePanel(): void {
    if (!this.panelOpen && !this.panelEl?.classList.contains('visible')) return;
    this.panelOpen = false;
    this.panelEl?.classList.remove('visible');
    this.detachPanelInteractions();
    this.syncFollow();
    this.activeIndex = -1;
    this.clearSearchState();
    this.clearTotpStates();
    this.clearRenderedAccounts();
  }

  /**
   * 关闭面板后清空已渲染的账号文本
   *
   * `closePanel` 只摘掉 `.visible`（隐藏而非移除节点），不清的话用户名、标签、备注全文
   * （行级 title）与用户刚输入的关键词会以 `display:none` 的形态留在页面 DOM 里，
   * 直到下一次打开面板才被 innerHTML 覆写。面板本来就常驻在宿主页面里，不该在收起状态下
   * 兜着这些内容。这里只清渲染结果，不动 shadow 骨架，样式与事件绑定（挂在容器上）不受影响。
   *
   * 刻意不清 `this.accounts` / `this.filtered`：它们是 JS 侧既有状态，重新打开时
   * `openPanelFor` 会重新拉取并覆写；DOM 层面的残留才是本方法要消除的对象。
   */
  private clearRenderedAccounts(): void {
    const searchInput = this.panelEl?.querySelector<HTMLInputElement>('.aph-search input');
    if (searchInput) searchInput.value = '';
    const emptySlot = this.panelEl?.querySelector<HTMLElement>('.aph-empty-slot');
    if (emptySlot) emptySlot.innerHTML = '';
    // 尾部读数虽不含凭据，但它是「上一次匹配集有多大」的读数，同样随面板收起而失效
    const moreSlot = this.panelEl?.querySelector<HTMLElement>('.aph-more-slot');
    if (moreSlot) moreSlot.innerHTML = '';
    const options = this.panelEl?.querySelector<HTMLElement>('.aph-options');
    if (options) options.innerHTML = '';
  }

  /**
   * 复位检索状态（关键词、防抖计时器、在途请求与 SW 结果）
   *
   * 面板关闭与重新打开都必须走这里：在途的检索响应以 `searchSeq` 作废，
   * 否则上一次输入或上一个站点的拼音结果会串进新面板的首帧列表；
   * 计时器若遗留，会在面板已关后继续发一次无意义的 runtime 请求。
   */
  private clearSearchState(): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    this.searchSeq += 1;
    this.serverFiltered = null;
    this.serverKeyword = '';
    this.serverTotalMatched = 0;
    this.searchKeyword = '';
  }

  /**
   * 构建面板骨架（锁定态 / 搜索 + 列表 + 底部管理），每次打开重建一次
   */
  private buildPanel(): void {
    if (!this.panelEl) return;

    // 面板事件隔离（统一挂载于面板容器，覆盖列表项/底部按钮/锁定态行/搜索区）：
    // Shadow DOM 只隔离样式，不隔离事件冒泡与焦点变化——面板宿主挂在 body 下，
    // 点击泄漏到页面 document 会被弹窗「点击外部关闭」监听判定为外部交互，
    // 焦点从面板跌落 body 亦会触发「焦点逃出容器即关闭」类弹窗逻辑。
    // 传播终结现由宿主层隔离兜底（ensureShadow → attachHostEventIsolation），
    // 此处保留 click 拦截作双保险，mousedown 的 preventDefault 仍负责防焦点跌落，不可移除。
    // 监听器引用稳定，重复调用 buildPanel 不会产生重复绑定。
    this.panelEl.addEventListener('mousedown', this.handlePanelMouseDown);
    this.panelEl.addEventListener('click', this.handlePanelClick);

    if (this.locked) {
      if (this.noMasterPassword) {
        // 未设置主密码：引导用户前往设置
        this.panelEl.innerHTML = `
          <div class="aph-no-master" data-action="setup-master">
            <div class="aph-no-master-icon">${LOCK_ICON}</div>
            <div class="aph-no-master-content">
              <div class="aph-no-master-title">${tl('cs.inline.noMasterTitle')}</div>
              <div class="aph-no-master-desc">${tl('cs.inline.noMasterDesc')}</div>
            </div>
            <button class="aph-no-master-btn" type="button">${tl('cs.inline.noMasterAction')}</button>
          </div>
        `;
        const setupBtn = this.panelEl.querySelector('[data-action="setup-master"]');
        setupBtn?.addEventListener('click', () => this.openOptions());
        return;
      }

      this.panelEl.innerHTML = `
        <div class="aph-locked" data-action="unlock">
          <div class="aph-locked-icon">${LOCK_ICON}</div>
          <div>
            <div class="aph-locked-title">${tl('cs.inline.lockedTitle')}</div>
            <div class="aph-locked-desc">${tl('cs.inline.lockedDesc')}</div>
          </div>
        </div>
      `;
      const unlock = this.panelEl.querySelector('[data-action="unlock"]');
      unlock?.addEventListener('click', () => this.openUnlock());
      return;
    }

    this.panelEl.innerHTML = `
      <div class="aph-search">
        <span class="aph-search-icon">${SEARCH_ICON}</span>
        <input type="text" value="${escapeHtml(this.searchKeyword)}" placeholder="${tl('cs.inline.searchPlaceholder')}" aria-label="${tl('cs.inline.searchPlaceholder')}" spellcheck="false" autocomplete="off"
          role="combobox" aria-controls="${LISTBOX_ID}" aria-expanded="false" aria-autocomplete="list" />
      </div>
      <div class="aph-list">
        <div class="aph-options" id="${LISTBOX_ID}" role="listbox" aria-label="${tl('cs.inline.listboxLabel')}"></div>
        <div class="aph-empty-slot"></div>
        <div class="aph-more-slot"></div>
      </div>
      <div class="aph-footer">
        <button class="aph-manage" type="button">${KEY_ICON}<span>${tl('cs.inline.manage')}</span></button>
      </div>
    `;

    const searchInput = this.panelEl.querySelector('.aph-search input') as HTMLInputElement | null;
    searchInput?.addEventListener('input', this.handleSearchInput);

    const manageBtn = this.panelEl.querySelector('.aph-manage');
    manageBtn?.addEventListener('click', () => this.openOptions());

    const listEl = this.panelEl.querySelector('.aph-list');
    listEl?.addEventListener('click', this.handleListClick);

    this.applyFilter();
  }

  /**
   * 应用搜索过滤并渲染列表（不重建搜索框，保持输入焦点）
   *
   * @param options.keepActiveId 需要保住高亮的账号 id：SW 的拼音超集是「后到的替换」，
   *   此刻用户可能正用 ↑↓ 停在第 N 条上，归零会把「回车要填的那一条」悄悄换成首行；
   *   该 id 已不在新列表里时照常归零。缺省即归零（输入新关键词、重建面板）。
   */
  private applyFilter(options: { keepActiveId?: string } = {}): void {
    // `searchKeyword` 由 `handleSearchInput` 经 `normalizeSearchKeyword` 归一（已 trim），
    // 这里直接取值即可，两侧（本地过滤 / 结果交换键 / 发往后台的串）因此天然是同一个串。
    const kw = this.searchKeyword;
    // 检索字段清单、字段归一（历史/异常数据里任一字段都可能缺失）与大小写口径
    // 全部来自 `utils/keywordMatch`，与侧边栏共用同一份定义；内联只注入子串匹配器，
    // 拼音命中经 `GET_MATCHING_ACCOUNTS` 的 keyword 由 background 代跑（见方案 B）。
    // 抛点曾在 buildPanel 末尾的这里：任何一处抛错都会让 `panelOpen` 停在 true，
    // 之后对同一输入框的 openPanelFor 因「已打开」短路返回 true，表现为永久打不开。
    const local = !kw ? this.accounts : filterByKeyword(this.accounts, kw, substringMatcher);
    // SW 的拼音结果是本地子串结果的超集，同一关键词下已回包即以它为准；
    // 未回包（首帧、防抖窗口内、请求失败）保持本地结果，输入响应不受网络影响。
    this.filtered = kw && this.serverKeyword === kw && this.serverFiltered ? this.serverFiltered : local;
    // 尾部「还有 N 条」读数：只有当前列表就是权威结果时才给（见 `hiddenRows` 声明处）
    const serverAuthoritative = !!kw && this.serverKeyword === kw && !!this.serverFiltered;
    const authoritativeTotal = !kw ? this.totalMatched : serverAuthoritative ? this.serverTotalMatched : 0;
    this.hiddenRows = Math.max(0, authoritativeTotal - this.filtered.length);
    // 默认选中首条：列表已按「匹配层级 → 收藏 → 侧边栏排序配置」排好，首行即最优候选，
    // 空输入直接回车可填、敲 ↓ 是「看第二名」而非「从第一名开始」。与侧边栏的
    // `handleSearch` 归零口径一致（无结果时无高亮，回车保持空操作）。
    const keptIndex = options.keepActiveId ? this.filtered.findIndex(entry => entry.id === options.keepActiveId) : -1;
    this.activeIndex = keptIndex >= 0 ? keptIndex : this.filtered.length > 0 ? 0 : -1;
    this.renderList();
    // 跟随到第 N 行时补一次滚动：列表可滚动，落在可视区之外的高亮等于「回车会填哪条」不可见
    if (keptIndex > 0) this.updateActive();
  }

  /**
   * 安排一次 SW 侧检索（防抖）
   *
   * 空关键词直接作废在途请求并回到全量列表；已有同一关键词的权威结果时不重复请求
   * （用户删字再打回同一串的场景）。
   */
  private scheduleServerFilter(): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
      this.searchTimer = null;
    }
    const kw = this.searchKeyword; // 已在 `handleSearchInput` 归一
    if (!kw) {
      this.searchSeq += 1; // 丢弃在途响应，避免旧关键词的拼音结果覆盖已清空关键词的全量列表
      this.serverFiltered = null;
      this.serverKeyword = '';
      return;
    }
    if (this.serverKeyword === kw) return;
    this.searchTimer = setTimeout(() => {
      this.searchTimer = null;
      void this.requestServerFilter(kw);
    }, SEARCH_DEBOUNCE_MS);
  }

  /**
   * 向 background 请求拼音检索结果，命中即替换当前列表
   *
   * 三重丢弃：序号被更新（更新的请求已在途）、面板已关、关键词已变——
   * 任何一路都只放弃本次结果，不触碰 `panelOpen`，也不抛错（本地子串结果即兜底）。
   *
   * @param kw 已 trim 的关键词
   */
  private async requestServerFilter(kw: string): Promise<void> {
    const seq = ++this.searchSeq;
    let response: { success?: boolean; data?: MatchingAccountsResponse } | undefined;
    try {
      response = await chrome.runtime.sendMessage({ type: MessageType.GET_MATCHING_ACCOUNTS, data: { keyword: kw } });
    } catch (error) {
      // 上下文失效等异常静默降级：本地子串过滤已覆盖大部分检索需求（logger 只记原因，不记关键词）
      logger.debug('内联面板：检索请求失败，保持本地子串结果:', error);
      return;
    }
    if (seq !== this.searchSeq || !this.panelOpen) return;
    if (this.searchKeyword !== kw) return;
    if (!response || response.success === false || !response.data?.accounts) return;

    // 会话在检索途中失效：后台四路（启动重锁 / 未设主密码 / 会话失效 / 缓存丢失）都回
    // `locked + 空数组`，与「本关键词无匹配」在渲染层同形。只认 success/accounts 会把锁
    // 误渲成空态——用户对着「没有匹配」找不到解锁入口，故此处与载入路径同样切卡片。
    if (response.data.locked || response.data.noMasterPassword) {
      this.switchToLockedView(!!response.data.noMasterPassword);
      return;
    }

    this.serverFiltered = response.data.accounts;
    this.serverTotalMatched = response.data.totalMatched ?? response.data.accounts.length;
    this.serverKeyword = kw;
    // 与已渲染完全一致（英文账号等常见场景：子串已覆盖拼音命中）时跳过重渲染，
    // 不打断用户此刻的 ↑↓ 导航，也不产生一次无谓的 innerHTML 重写。
    // 尾部读数必须一并比对：同一批 id 下 SW 的命中总数仍可能大于本地子集，
    // 只比 id 会把「还有 N 条」这一行永久留在旧读数上。
    const nextHiddenRows = Math.max(0, this.serverTotalMatched - this.serverFiltered.length);
    if (this.filteredIdsEqual(this.serverFiltered) && nextHiddenRows === this.hiddenRows) return;
    this.applyFilter({ keepActiveId: this.filtered[this.activeIndex]?.id });
  }

  /**
   * 就地切到锁定 / 未设置主密码卡片
   *
   * 与 `openPanel` 的成功分支写入同一组状态，避免两条路径各自维护出分歧的脏状态：
   * 卡片不含检索框，旧关键词与其权威结果必须一并作废（否则残留的 `serverKeyword`
   * 会让下一次同关键词短路命中，把锁定前的列表当成新结果）。
   *
   * @param noMasterPassword 是否未设置主密码（true 时渲染设置引导卡片而非解锁卡片）
   */
  private switchToLockedView(noMasterPassword: boolean): void {
    this.locked = true;
    this.noMasterPassword = noMasterPassword;
    this.accounts = [];
    this.filtered = [];
    this.totalMatched = 0;
    this.crossDomainCount = 0;
    this.clearSearchState();
    // 与 closePanel 同一步清理：卡片已经把活码胶囊从 DOM 里换掉，留着 `totpStates`
    // 等于在「会话已锁定」的面板背后继续持有解密出来的动态码，并让 1s 倒计时白跑
    this.clearTotpStates();
    this.activeIndex = -1;
    this.buildPanel();
    // 卡片与列表高度不同，按新高度重新锚定（锚点已滚出视口时 positionPanel 自行关闭）
    this.positionPanel();
  }

  /**
   * 判断待渲染列表与当前列表是否为「同序同 id」
   * @param next 待应用的账号元数据列表
   * @returns 长度与逐项 id 全等时为 true
   */
  private filteredIdsEqual(next: readonly MatchingAccountMeta[]): boolean {
    const current = this.filtered;
    if (current.length !== next.length) return false;
    return current.every((entry, index) => entry.id === next[index]!.id);
  }

  /**
   * 渲染列表区
   *
   * 列表区拆成「选项容器 `.aph-options` + 空态容器 `.aph-empty-slot` + 尾部读数容器
   * `.aph-more-slot`」三个常驻子节点，
   * `role="listbox"` 只包住真正的选项：空态文案和它的两枚按钮若塞进列表框内，
   * 就等于在 combobox 的可选项里混入非 option 节点，读屏会把引导按钮念成「第 3 个账号」。
   * 三个容器本身无样式，空置的一侧 innerHTML 为空、高度为 0，视觉与拆分前一致。
   */
  private renderList(): void {
    const optionsEl = this.panelEl?.querySelector<HTMLElement>('.aph-options');
    const emptyEl = this.panelEl?.querySelector<HTMLElement>('.aph-empty-slot');
    const moreEl = this.panelEl?.querySelector<HTMLElement>('.aph-more-slot');
    if (!optionsEl || !emptyEl || !moreEl) return;

    if (this.filtered.length === 0) {
      optionsEl.innerHTML = '';
      moreEl.innerHTML = '';
      const emptyText = this.accounts.length === 0 ? tl('cs.inline.emptyNoAccounts') : tl('cs.inline.emptyNoMatch');
      // 空态深链「到全库找」：内联列表只覆盖本站匹配集，"我库里明明有、但不在这台站点"
      // 这一类没有去处。带当前关键词跳密码管理页做全库检索——不把外站条目塞进内联列表，
      // 那会造出一条"点了填不进当前页"的死路（侧边栏为此专门设计了 notFillableIds 语义）。
      const keyword = this.searchKeyword;
      // 按钮上只回显截断后的关键词（面板宽度由锚点决定，长串会撑成多行），检索仍带完整值
      const displayKeyword = keyword.length > 24 ? `${keyword.slice(0, 24)}…` : keyword;
      const searchAllHint = keyword
        ? `<button class="aph-empty-searchall-btn" type="button" data-action="search-all">${escapeHtml(
            tl('cs.inline.searchAllHint', { keyword: displayKeyword }),
          )}</button>`
        : '';
      // 本站无账号、但同主域还有条目：把「跨子域匹配」这项能力递到用户眼前（只读引导，不改可见集）
      const domainMatchHint =
        this.accounts.length === 0 && this.crossDomainCount > 0
          ? `<button class="aph-empty-domain-btn" type="button" data-action="domain-match">${escapeHtml(
              tl('cs.inline.crossSubdomainHint', { count: this.crossDomainCount }),
            )}</button>`
          : '';
      emptyEl.innerHTML = `<div class="aph-empty">${emptyText}<button class="aph-empty-add-btn" type="button" data-action="add-site">${PLUS_ICON}<span>${tl('cs.inline.emptyAddSite')}</span></button>${domainMatchHint}${searchAllHint}</div>`;
      const addBtn = emptyEl.querySelector('[data-action="add-site"]');
      addBtn?.addEventListener('click', () => this.openOptionsAndAdd());
      const domainMatchBtn = emptyEl.querySelector('[data-action="domain-match"]');
      domainMatchBtn?.addEventListener('click', () => this.openDomainMatchSetting());
      const searchAllBtn = emptyEl.querySelector('[data-action="search-all"]');
      searchAllBtn?.addEventListener('click', () => this.openOptionsAndSearch(keyword));
      this.syncComboboxAria();
      return;
    }

    emptyEl.innerHTML = '';
    // 高亮关键字与 applyFilter 的过滤口径一致（trim 后不区分大小写）
    const highlightKw = this.searchKeyword;

    optionsEl.innerHTML = this.filtered
      .map((acc, index) => {
        const star = acc.favorite ? `<span class="aph-star">${STAR_ICON}</span>` : '';
        const badge = acc.hasTotp ? this.renderTotpCell(acc.id, index) : '';
        const account = highlightHtml(acc.username || tl('cs.inline.noUsername'), highlightKw);
        // 标签与侧边栏保持一致：按分隔符拆分为多枚，并按标签内容生成稳定的哈希配色
        const tagsHtml = parseTags(acc.tag)
          .map(t => {
            const c = getTagColor(t);
            return `<span class="aph-tag" style="color:${c.text};background:${c.background};border-color:${c.border}" title="${escapeHtml(t)}">${highlightHtml(t, highlightKw)}</span>`;
          })
          .join('');
        // 补充信息槽位：备注优先、URL 兜底，二者互斥——备注是事实上的账号标签且参与搜索过滤，
        // 必须行内可见；截断后的全文由行级 title 兜底展示。
        // 跨子域命中时（tier 1~3）URL 槽位本身已带出「这不是本站条目」的信息，但那一层判断
        // 留给 background：tier 由后端按档位下发，这里只翻成一枚来源 chip，回答「这条为什么在这里」。
        const scopeChip = isCrossSubdomainTier(acc.tier)
          ? `<span class="aph-scope-chip">${tl('cs.inline.scopeCrossSubdomain')}</span>`
          : '';
        // 环境来源 chip：本地页声明了「这一页其实是某环境的前端」，被绑定带出的条目必须在这里
        // 说明自己来自哪个主机——下拉贴在登录框上，用户看不见侧边栏头部那颗芯片。
        const envChip = acc.envHost
          ? `<span class="aph-scope-chip aph-scope-chip--env">${tl('cs.inline.scopeEnv', {
              host: escapeHtml(acc.envHost),
            })}</span>`
          : '';
        const supplementText = acc.remark || acc.url || '';
        const supplementClass = acc.remark ? 'aph-remark' : 'aph-url';
        const supplement = supplementText
          ? `<span class="${supplementClass}">${highlightHtml(supplementText, highlightKw)}</span>`
          : '';
        const sub =
          tagsHtml || supplement || scopeChip || envChip
            ? `<div class="aph-row-sub">${scopeChip}${envChip}${tagsHtml}${supplement}</div>`
            : '';
        const titleAttr = acc.remark
          ? ` title="${tl('cs.inline.remarkTitle', { remark: escapeHtml(acc.remark) })}"`
          : '';
        // 网站图标（background 下发的 dataURL，严格校验前缀 + 转义，防属性注入），
        // 无图标时降级为原钥匙图标
        const rowIcon = acc.favicon?.startsWith('data:image/')
          ? `<img class="aph-row-favicon" src="${escapeHtml(acc.favicon)}" alt="" draggable="false" />`
          : KEY_ICON;
        // 选项可访问名刻意不设 aria-label：role=option 的名字由内容计算，
        // 读屏因此念全「用户名 + 标签 + 备注/网址」，与眼睛看到的行内容一致。
        return `
          <div class="aph-row${index === this.activeIndex ? ' active' : ''}" id="${OPTION_ID_PREFIX}${index}" role="option" aria-selected="${index === this.activeIndex}" data-index="${index}"${titleAttr}>
            <div class="aph-row-icon">${rowIcon}</div>
            <div class="aph-row-main">
              <div class="aph-row-account">${star}<span class="aph-row-account-text">${account}</span></div>
              ${sub}
            </div>
            ${badge}
          </div>
        `;
      })
      .join('');
    // 尾部读数：本站匹配集被 `INLINE_MAX_RESULT_ROWS` 截断时说明「下面没有更多了、但库里还有」，
    // 不给滚动加载——下拉面板里翻页式加载会把「回车填哪条」这件事变得不可预期。
    // 按钮去向与空态的「到全库找」同一套：带关键词进管理页检索，无关键词进列表。
    moreEl.innerHTML =
      this.hiddenRows > 0
        ? `<button class="aph-more-btn" type="button" data-action="more-accounts">${escapeHtml(
            tl('cs.inline.moreRowsHint', { count: this.hiddenRows }),
          )}</button>`
        : '';
    moreEl.querySelector('[data-action="more-accounts"]')?.addEventListener('click', () => {
      if (this.searchKeyword) this.openOptionsAndSearch(this.searchKeyword);
      else this.openOptions();
    });
    this.syncComboboxAria();
  }

  /**
   * 同步搜索框上的 combobox 状态
   *
   * 焦点始终留在输入框（面板不使用逐行 focus），读屏靠 `aria-expanded` 判断
   * 弹层是否有内容、靠 `aria-activedescendant` 播报当前高亮行，
   * 因此每次列表重渲染与每次 ↑↓ 之后都要走这里。
   */
  private syncComboboxAria(): void {
    const searchInput = this.panelEl?.querySelector<HTMLInputElement>('.aph-search input');
    if (!searchInput) return;

    const hasOptions = this.filtered.length > 0;
    searchInput.setAttribute('aria-expanded', hasOptions ? 'true' : 'false');
    if (hasOptions && this.activeIndex >= 0) {
      searchInput.setAttribute('aria-activedescendant', `${OPTION_ID_PREFIX}${this.activeIndex}`);
    } else {
      searchInput.removeAttribute('aria-activedescendant');
    }
  }

  /**
   * 面板 mousedown 拦截：阻止默认行为，避免焦点从面板（搜索框）跌落至 body
   */
  private handlePanelMouseDown = (e: MouseEvent): void => {
    e.preventDefault();
  };

  /**
   * 面板 click 拦截：阻止冒泡穿透 Shadow DOM 到达页面 document
   */
  private handlePanelClick = (e: MouseEvent): void => {
    e.stopPropagation();
  };

  /**
   * 搜索输入处理
   */
  private handleSearchInput = (e: Event): void => {
    // 与后台同一口径（trim + 长度上限）：两侧必须是同一个串，否则「拼音结果是本地子串
    // 结果的超集」这一前提失效——本地按完整值过滤、发给 SW 的却是截断值时，
    // 回包替换掉的可能正是用户此刻筛出来的那一条。
    this.searchKeyword = normalizeSearchKeyword((e.target as HTMLInputElement).value);
    this.applyFilter();
    this.scheduleServerFilter();
  };

  /**
   * 列表点击（委托）：TOTP 填充/展开复制优先判定，其次选择账号填充
   */
  private handleListClick = (e: Event): void => {
    const target = e.target as HTMLElement;

    const fillBtn = target.closest('[data-action="totp-fill"]') as HTMLElement | null;
    if (fillBtn) {
      const index = Number(fillBtn.getAttribute('data-index'));
      if (!Number.isNaN(index)) void this.handleTotpFill(index, fillBtn);
      return;
    }

    const totpEl = target.closest('[data-action="totp"]') as HTMLElement | null;
    if (totpEl) {
      const index = Number(totpEl.getAttribute('data-index'));
      if (!Number.isNaN(index)) void this.handleTotpToggle(index, totpEl);
      return;
    }

    const row = target.closest('.aph-row') as HTMLElement | null;
    if (!row) return;
    const index = Number(row.getAttribute('data-index'));
    if (!Number.isNaN(index)) this.select(index);
  };

  /**
   * 聚焦搜索框
   */
  private focusSearch(): void {
    const searchInput = this.panelEl?.querySelector('.aph-search input') as HTMLInputElement | null;
    searchInput?.focus();
  }

  /**
   * 选择某个账号，经 background 复用 FILL_PASSWORD 完成填充
   *
   * 面板点击即收起；失败反馈由 background 按结构化 reason 补发页面提示条
   * （handleFillById），这里只留日志，不再叠加第二条提示。
   * @param index 过滤后列表中的索引
   */
  private async select(index: number): Promise<void> {
    const account = this.filtered[index];
    if (!account) return;
    this.hide();
    try {
      const res = await chrome.runtime.sendMessage({ type: MessageType.FILL_BY_ID, data: { id: account.id } });
      if (!res || res.success === false) {
        logger.warn('内联面板：填充未成功:', res?.message);
      }
    } catch (error) {
      logger.error('内联面板：填充请求失败:', error);
    }
  }

  /**
   * 打开选项页以验证主密码解锁会话
   */
  private openUnlock(): void {
    this.hide();
    chrome.runtime.sendMessage({ type: MessageType.OPEN_OPTIONS_PAGE }).catch(() => {
      // 无接收者时忽略
    });
  }

  /**
   * 打开密码管理（选项页）
   */
  private openOptions(): void {
    this.hide();
    chrome.runtime.sendMessage({ type: MessageType.OPEN_OPTIONS_PAGE }).catch(() => {
      // 无接收者时忽略
    });
  }

  /**
   * 打开密码管理并自动进入添加模式，携带当前网站域名预填 URL 字段
   *
   * 用 `location.host` 而非 `hostname`：端口隔离开启时，用户正是为了「给这个端口的服务单独存一条」
   * 才从下拉里点添加的，丢掉端口会让他必须手输，或存成一条对所有端口都可见的泛条目。
   * host 在协议默认端口上本就不含端口，所以默认场景的预填结果与改动前逐字一致。
   */
  private openOptionsAndAdd(): void {
    this.hide();
    const host = location.host;
    chrome.runtime
      .sendMessage({
        type: MessageType.OPEN_OPTIONS_AND_ADD,
        data: host ? { url: host } : undefined,
      })
      .catch(() => {
        // 无接收者时忽略
      });
  }

  /**
   * 打开 Options 的「跨子域匹配」设置对话框（空态深链）
   *
   * 不携带域名等自报参数：档位是全局设置，收口在 Options 侧，避免 background 新增 sender 校验分支。
   */
  private openDomainMatchSetting(): void {
    this.hide();
    chrome.runtime.sendMessage({ type: MessageType.OPEN_OPTIONS_AND_DOMAIN_MATCH }).catch(() => {
      // 无接收者时忽略
    });
  }

  /**
   * 打开密码管理页并带上当前关键词做全库检索（空态深链「到全库找」）
   *
   * 关键词在后台边界统一收口（`normalizeSearchKeyword`），这里只负责带过去；
   * 取值不落日志、不出扩展。
   * @param keyword 已 trim 的搜索关键词
   */
  private openOptionsAndSearch(keyword: string): void {
    this.hide();
    chrome.runtime
      .sendMessage({
        type: MessageType.OPEN_OPTIONS_AND_SEARCH,
        data: keyword ? { keyword } : undefined,
      })
      .catch(() => {
        // 无接收者时忽略
      });
  }

  // ==================== TOTP 活码（2FA） ====================

  /**
   * 渲染条目行末的 TOTP 单元格：已拉取且未过期时展示活码胶囊，否则展示 2FA 徽标触发器
   * @param id 账号条目 ID
   * @param index 过滤后列表中的索引
   * @returns 单元格 HTML 字符串
   */
  private renderTotpCell(id: string, index: number): string {
    const state = this.totpStates.get(id);
    if (state && state.expiresAt > Date.now()) {
      return this.buildTotpCapsule(id, index, state).outerHTML;
    }
    if (state) this.totpStates.delete(id);
    return this.buildTotpBadge(id, index).outerHTML;
  }

  /**
   * 构建 2FA 徽标触发器元素（点击后经 background 拉取动态码）
   * @param id 账号条目 ID
   * @param index 过滤后列表中的索引
   * @returns 徽标元素
   */
  private buildTotpBadge(id: string, index: number): HTMLElement {
    const el = document.createElement('button');
    el.className = 'aph-badge';
    el.type = 'button';
    el.setAttribute('data-action', 'totp');
    el.setAttribute('data-index', String(index));
    el.setAttribute('data-totp-id', id);
    el.setAttribute('title', tl('cs.inline.totpShow'));
    el.textContent = '2FA';
    return el;
  }

  /**
   * 构建 TOTP 活码胶囊元素（点击胶囊复制动态码，内置「填入」按钮触发页面填充）
   * @param id 账号条目 ID
   * @param index 过滤后列表中的索引
   * @param state 活码状态（动态码 + 到期时间）
   * @returns 胶囊元素
   */
  private buildTotpCapsule(id: string, index: number, state: InlineTotpCodeData): HTMLElement {
    const remaining = Math.max(1, Math.ceil((state.expiresAt - Date.now()) / 1000));
    const el = document.createElement('span');
    el.className = 'aph-totp';
    el.setAttribute('data-action', 'totp');
    el.setAttribute('data-index', String(index));
    el.setAttribute('data-totp-id', id);
    el.setAttribute('title', tl('cs.inline.totpCopyTitle'));
    el.innerHTML = `
      <span class="aph-totp-code">${escapeHtml(state.code)}</span>
      <span class="aph-totp-countdown">${remaining}s</span>
      <button class="aph-totp-fill" type="button" data-action="totp-fill" data-index="${index}" title="${tl('cs.inline.totpFill')}">${TOTP_FILL_ICON}</button>
    `;
    return el;
  }

  /**
   * TOTP 徽标/胶囊点击：未展开时经 background 拉取活码；已展开时复制当前动态码
   *
   * 安全：TOTP 密钥始终驻留 background，内容脚本仅接收 30 秒自失效的一次性动态码。
   * @param index 过滤后列表中的索引
   * @param triggerEl 被点击的徽标或胶囊元素
   */
  private async handleTotpToggle(index: number, triggerEl: HTMLElement): Promise<void> {
    const account = this.filtered[index];
    if (!account) return;
    const id = account.id;

    const state = this.totpStates.get(id);
    if (state && state.expiresAt > Date.now()) {
      await this.copyTotp(state.code, triggerEl);
      return;
    }
    if (this.totpPending.has(id)) return;
    this.totpPending.add(id);

    // 加载态：徽标原位文案提示（过期胶囊场景无文案槽位，静默等待即可）
    const badge = triggerEl.classList.contains('aph-badge') ? triggerEl : null;
    if (badge) badge.textContent = tl('cs.inline.totpLoading');

    const data = await this.fetchTotpCode(id);
    this.totpPending.delete(id);
    if (!this.panelOpen || !triggerEl.isConnected) return;

    if (!data) {
      logger.warn('内联面板：两步验证码获取失败（会话可能已锁定）');
      if (badge) {
        badge.textContent = tl('cs.inline.totpFailed');
        window.setTimeout(() => {
          if (badge.isConnected) badge.textContent = '2FA';
        }, 1400);
      }
      return;
    }

    this.totpStates.set(id, data);
    triggerEl.replaceWith(this.buildTotpCapsule(id, index, data));
    this.syncTotpTimer();
  }

  /**
   * TOTP「填入」按钮点击：委托 background 现算动态码并经 FILL_TOTP 回填发起 frame
   *
   * 不先隐藏面板：填充失败（如无验证码输入框）时保留面板并给出反馈，
   * 成功由 FormDetector 的填充链路完成后主动 hide。
   * @param index 过滤后列表中的索引
   * @param fillEl 填入按钮元素
   */
  private async handleTotpFill(index: number, fillEl: HTMLElement): Promise<void> {
    const account = this.filtered[index];
    if (!account) return;

    // 失败时优先展示 FormDetector 透传的本地化原因（如「未找到验证码输入框」）
    let message = '';
    try {
      const res = await chrome.runtime.sendMessage({ type: MessageType.FILL_TOTP_BY_ID, data: { id: account.id } });
      if (res && res.success) {
        this.hide();
        return;
      }
      message = res?.message || '';
      logger.warn('内联面板：验证码填充未成功:', message);
    } catch (error) {
      logger.error('内联面板：验证码填充请求失败:', error);
    }
    if (fillEl.isConnected)
      this.flashCapsuleMessage(fillEl.closest('.aph-totp'), message || tl('cs.inline.totpFailed'));
  }

  /**
   * 复制 TOTP 动态码并在胶囊上给出短暂反馈（动态码 30 秒自失效，无需剪贴板定时清除）
   * @param code 当前动态码
   * @param capsuleEl 活码胶囊元素
   */
  private async copyTotp(code: string, capsuleEl: HTMLElement): Promise<void> {
    const ok = await copyTextToClipboard(code);
    if (!this.panelOpen || !capsuleEl.isConnected) return;
    this.flashCapsuleMessage(capsuleEl, ok ? tl('cs.inline.totpCopied') : tl('cs.inline.totpFailed'));
  }

  /**
   * 在胶囊动态码槽位短暂展示反馈文案，随后还原动态码
   * @param capsuleEl 活码胶囊元素（可能为 null）
   * @param message 反馈文案
   */
  private flashCapsuleMessage(capsuleEl: Element | null | undefined, message: string): void {
    const codeEl = capsuleEl?.querySelector('.aph-totp-code');
    if (!codeEl) return;
    const id = capsuleEl?.getAttribute('data-totp-id') ?? '';
    const prev = codeEl.textContent;
    codeEl.textContent = message;
    window.setTimeout(() => {
      // 取实时活码还原，避免闪光窗口跨越周期边界时写回旧码
      if (codeEl.isConnected) codeEl.textContent = this.totpStates.get(id)?.code ?? prev;
    }, 1400);
  }

  /**
   * 经 background 获取当前 TOTP 动态码（仅返回一次性动态码，绝不含密钥）
   * @param id 账号条目 ID
   * @returns 活码数据，失败/未配置时返回 null
   */
  private async fetchTotpCode(id: string): Promise<InlineTotpCodeData | null> {
    try {
      const res = await chrome.runtime.sendMessage({ type: MessageType.GET_INLINE_TOTP, data: { id } });
      if (res && res.success && res.data) return res.data as InlineTotpCodeData;
      return null;
    } catch (error) {
      logger.debug('内联面板：请求两步验证码失败（扩展上下文可能失效）:', error);
      return null;
    }
  }

  /**
   * 按需启停 TOTP 倒计时定时器（面板打开且有展示中的活码才运行）
   */
  private syncTotpTimer(): void {
    if (this.totpStates.size > 0 && this.panelOpen) {
      if (!this.totpTimer) this.totpTimer = setInterval(this.tickTotp, 1000);
    } else if (this.totpTimer) {
      clearInterval(this.totpTimer);
      this.totpTimer = null;
    }
  }

  /**
   * TOTP 每秒心跳：刷新各胶囊倒计时；到期后向 background 请求下一周期动态码，
   * 不在列表中的过期状态直接清除
   */
  private tickTotp = (): void => {
    if (!this.panelOpen || this.totpStates.size === 0) {
      this.syncTotpTimer();
      return;
    }
    const now = Date.now();
    for (const [id, state] of this.totpStates) {
      const remaining = Math.ceil((state.expiresAt - now) / 1000);
      const cell = this.panelEl?.querySelector(`.aph-totp[data-totp-id=${CSS.escape(id)}]`);
      if (remaining <= 0) {
        if (cell) void this.refreshTotpCode(id);
        else this.totpStates.delete(id);
        continue;
      }
      const countdown = cell?.querySelector('.aph-totp-countdown');
      if (countdown) countdown.textContent = `${remaining}s`;
    }
  };

  /**
   * 刷新某条目下一周期的 TOTP 动态码：成功原位替换胶囊；
   * 失败（会话锁定/配置失效）降级回 2FA 徽标
   * @param id 账号条目 ID
   */
  private async refreshTotpCode(id: string): Promise<void> {
    if (this.totpPending.has(id)) return;
    this.totpPending.add(id);
    const data = await this.fetchTotpCode(id);
    this.totpPending.delete(id);
    if (!this.panelOpen) return;

    const cell = this.panelEl?.querySelector(`.aph-totp[data-totp-id=${CSS.escape(id)}]`);
    const index = cell ? Number(cell.getAttribute('data-index')) : -1;
    if (!data) {
      this.totpStates.delete(id);
      if (cell && index >= 0) cell.replaceWith(this.buildTotpBadge(id, index));
      this.syncTotpTimer();
      return;
    }
    this.totpStates.set(id, data);
    if (cell && index >= 0) cell.replaceWith(this.buildTotpCapsule(id, index, data));
  }

  /**
   * 清空 TOTP 活码状态并停止倒计时（面板关闭/销毁时调用）
   */
  private clearTotpStates(): void {
    this.totpStates.clear();
    this.totpPending.clear();
    if (this.totpTimer) {
      clearInterval(this.totpTimer);
      this.totpTimer = null;
    }
  }

  /**
   * 计算并应用面板位置（锚定输入框下方，空间不足时上翻）
   *
   * 窄视口（嵌套 iframe 登录框等）下上下两侧都放不下自然高度时，
   * 按空间较大一侧压缩面板高度（列表内部滚动），极端情况降级为视口内贴合，
   * 避免面板超出 iframe 边界被裁切。调用方须保证面板已处于可见态以便测量。
   */
  private positionPanel(): void {
    if (!this.panelEl || !this.currentInput) return;
    const rect = this.currentInput.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.width === 0) {
      this.closePanel();
      return;
    }

    const width = Math.min(380, Math.max(300, rect.width));
    let left = rect.left;
    if (left + width > window.innerWidth - PANEL_MARGIN) {
      left = Math.max(PANEL_MARGIN, window.innerWidth - PANEL_MARGIN - width);
    }

    // 先解除上一次的高度压缩再测量自然高度（受 CSS max-height 上限约束）
    this.panelEl.style.maxHeight = '';
    const naturalHeight = this.panelEl.offsetHeight || 0;
    const spaceBelow = window.innerHeight - rect.bottom - PANEL_GAP;
    const spaceAbove = rect.top - PANEL_GAP;
    const placeAbove = spaceBelow < naturalHeight && spaceAbove > spaceBelow;
    const available = placeAbove ? spaceAbove : spaceBelow;
    const height = Math.min(naturalHeight, Math.max(PANEL_MIN_HEIGHT, available));
    if (height < naturalHeight) {
      this.panelEl.style.maxHeight = `${Math.round(height)}px`;
    }

    let top: number;
    if (height < naturalHeight) {
      // 压缩态：锚定侧可能仍放不下（视口低于下限），降级为视口内贴合（宁可遮挡输入框也不裁切列表）
      const anchorTop = placeAbove ? rect.top - PANEL_GAP - height : rect.bottom + PANEL_GAP;
      top = Math.min(
        Math.max(PANEL_MARGIN, anchorTop),
        Math.max(PANEL_MARGIN, window.innerHeight - height - PANEL_MARGIN),
      );
    } else {
      // 自然高度可完整放入锚定侧，仅上翻时保留顶部最小边距（与既有行为一致）
      top = placeAbove ? Math.max(PANEL_MARGIN, rect.top - PANEL_GAP - height) : rect.bottom + PANEL_GAP;
    }

    this.panelEl.style.left = `${Math.round(left)}px`;
    this.panelEl.style.top = `${Math.round(top)}px`;
    this.panelEl.style.width = `${Math.round(width)}px`;
  }

  /**
   * 更新键盘高亮态并滚动到可见
   */
  private updateActive(): void {
    const rows = Array.from(this.panelEl?.querySelectorAll<HTMLElement>('.aph-row') ?? []);
    rows.forEach((row, index) => {
      const isActive = index === this.activeIndex;
      row.classList.toggle('active', isActive);
      row.setAttribute('aria-selected', String(isActive));
      if (isActive) row.scrollIntoView({ block: 'nearest' });
    });
    this.syncComboboxAria();
  }

  /**
   * 绑定面板阶段监听（外部点击、键盘）
   *
   * 滚动/缩放重定位由布局跟随（syncFollow）逐帧覆盖，无需额外监听
   */
  private attachPanelInteractions(): void {
    document.addEventListener('mousedown', this.handleOutsideMouseDown, true);
    // 导航与填充绑在 shadow root 内部：本实例用的是 closed root，页面既拿不到它的引用、
    // 也不能把事件直接派发到里面的节点（真实按键的目标只能是已聚焦的面板内元素）。
    // 挂在 document 捕获阶段时，宿主页面一句 `dispatchEvent(new KeyboardEvent(...))`
    // 就能被读成「用户选中了高亮那条凭据」，叠加默认高亮首条即可把密码敲进页面。
    this.shadowRoot?.addEventListener('keydown', this.handlePanelKeydown, true);
    // Esc 单独留一层 document 兜底：锁定卡片里没有可聚焦的检索框（`focusSearch` 也被跳过），
    // 焦点仍在页面登录框上时按键路径不经过 shadow root，否则「Esc 关掉面板」这条会在锁定态失效。
    // 该层只关闭、不填充，页面伪造 Esc 的最坏后果是面板收起，故不按来源收窄。
    document.addEventListener('keydown', this.handleGlobalEscape, true);
  }

  /**
   * 解绑面板阶段监听
   */
  private detachPanelInteractions(): void {
    document.removeEventListener('mousedown', this.handleOutsideMouseDown, true);
    this.shadowRoot?.removeEventListener('keydown', this.handlePanelKeydown, true);
    document.removeEventListener('keydown', this.handleGlobalEscape, true);
  }

  /**
   * Esc 兜底关闭：焦点不在面板内（锁定卡片、焦点被页面夺回）时也能收起面板
   *
   * 合成期间的 Esc 语义是「取消输入法候选」，必须先让位，否则用户在选词途中面板凭空消失。
   */
  private handleGlobalEscape = (e: KeyboardEvent): void => {
    if (!this.panelOpen) return;
    if (e.isComposing) return;
    if (e.key !== 'Escape') return;
    e.preventDefault();
    this.dismissByUser();
  };

  /**
   * 用户主动收起（Esc / 外部点击）
   *
   * 记一次 dismiss 再隐藏：openPanel 若仍在等取数，据此返回 dismissed，
   * 避免 background 的回落轮次把面板重新打开。
   */
  private dismissByUser(): void {
    this.userDismissCount += 1;
    this.hide();
  }

  /**
   * 面板键盘导航：↑/↓ 遍历、Enter 填充高亮项
   *
   * 安全边界：本方法由 shadow root 内的监听调用，宿主页面无法把伪造事件派发进来；
   * 因此「选中即填充」只可能来自用户在面板里的真实按键。真实按键里 Enter 还要再让一步：
   * 用户用 Tab 停在面板内某个按钮上时，回车的主人是那个按钮（见 `isPanelActionTarget`）。
   * Esc 不在此处理，见 `handleGlobalEscape`。
   *
   * 入参按 `Event` 承接是 DOM 类型决定的：`ShadowRoot` 的事件表只有 `slotchange`，
   * 按键需在使用前收窄（非 KeyboardEvent 无导航语义，直接放行）。
   */
  private handlePanelKeydown = (e: Event): void => {
    if (!(e instanceof KeyboardEvent)) return;
    if (!this.panelOpen) return;
    // 输入法合成期间的按键语义属于「选词」而非「导航/确认」：Enter 是上屏、↑↓ 是候选翻页。
    // 此处接管会与 IME 抢按键（中文输入确认候选时直接触发填充），
    // 故整段放行给浏览器，合成结束后再由正常按键接管面板。
    if (e.isComposing) return;
    if (this.locked) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this.activeIndex = Math.min(this.activeIndex + 1, this.filtered.length - 1);
        this.updateActive();
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.activeIndex = Math.max(this.activeIndex - 1, 0);
        this.updateActive();
        break;
      case 'Enter':
        // 「填充哪一条」跟随高亮，但前提是这个 Enter 本就没有别的主人：面板内的原生可聚焦动作节点
        // （页脚「密码管理」、尾部「还有 N 条」、TOTP 填充、空态按钮）自己消化 Enter。
        // 此处若照常填充，等于用排序首条抢走用户正指向的动作——而 `activeIndex` 默认就是 0，
        // 于是 Tab 到「密码管理」按回车变成「把第一个账号写进页面表单」，
        // 且 preventDefault 还会连带取消 button 的原生激活，页脚动作在键盘下彻底不可达。
        if (isPanelActionTarget(e.target)) return;
        if (this.activeIndex >= 0) {
          e.preventDefault();
          this.select(this.activeIndex);
        }
        break;
    }
  };

  /**
   * 外部按下：点击面板与宿主之外时关闭
   */
  private handleOutsideMouseDown = (e: MouseEvent): void => {
    const target = e.target as Node | null;
    if (!target) return;
    if (this.shadowHost && (target === this.shadowHost || this.shadowHost.contains(target))) return;
    this.dismissByUser();
  };
}

/**
 * Enter 的目标是否是「自己会响应 Enter 的动作节点」
 *
 * 检索框是唯一的例外：它没有原生的 Enter 语义，所以它的回车归面板导航（填充高亮条）。
 * 列表行是 `role="option"` 的 div 且不带 tabindex，点选后焦点落回 body，不会命中这里——
 * 因此本判据只把「用户用 Tab 明确停在某个按钮/链接上」这一种情形让出去。
 */
const isPanelActionTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof Element)) return false;
  if (target.matches('.aph-search input')) return false;
  return target.closest('button, a[href], input, select, textarea') !== null;
};

/**
 * HTML 转义，防止账号元数据破坏结构或注入属性
 * @param value 原始文本
 * @returns 转义后的文本
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 搜索命中高亮（XSS 安全）：先在原文上按关键字不区分大小写切分，
 * 逐段转义后再包裹命中片段，避免先转义再匹配导致实体串被误命中
 * @param text 原始文本
 * @param keyword 搜索关键字（空串时仅转义）
 * @returns 可安全注入 innerHTML 的片段
 */
function highlightHtml(text: string, keyword: string): string {
  if (!keyword) return escapeHtml(text);
  const lowerText = text.toLowerCase();
  const lowerKw = keyword.toLowerCase();
  let html = '';
  let cursor = 0;
  let idx = lowerText.indexOf(lowerKw);
  while (idx !== -1) {
    html += escapeHtml(text.slice(cursor, idx));
    html += `<mark class="aph-hit">${escapeHtml(text.slice(idx, idx + keyword.length))}</mark>`;
    cursor = idx + keyword.length;
    idx = lowerText.indexOf(lowerKw, cursor);
  }
  return html + escapeHtml(text.slice(cursor));
}

// ==================== 单例（每个 frame 一个） ====================

let inlineFillDropdownInstance: InlineFillDropdown | null = null;

/**
 * 获取内联填充管理器单例
 * @returns InlineFillDropdown 实例
 */
export function getInlineFillDropdown(): InlineFillDropdown {
  if (!inlineFillDropdownInstance) {
    inlineFillDropdownInstance = new InlineFillDropdown();
  }
  return inlineFillDropdownInstance;
}

/**
 * 销毁内联填充管理器单例
 */
export function destroyInlineFillDropdown(): void {
  if (inlineFillDropdownInstance) {
    inlineFillDropdownInstance.destroy();
    inlineFillDropdownInstance = null;
  }
}
