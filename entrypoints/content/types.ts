/**
 * content script 模块类型定义
 * 集中管理表单检测、通知弹窗、密码可见性切换等模块的 TypeScript 类型
 */

import type { FillStrategy, SaveRiskHint, SaveTargetNote } from '@/utils/types';

// ── InputFiller 相关 ──

/**
 * 输入框填充结果
 */
export interface InputFillResult {
  /** 是否成功填充 */
  filled: boolean;
  /** 填充值是否在写后复检窗口结束时仍与预期一致（站点脚本稍后改写或清空则判 false） */
  verified: boolean;
  /** 使用的填充策略 */
  strategy: FillStrategy;
}

// ── LoginFormAnalyzer 相关 ──

/**
 * 表单字段集合，用于登录表单分析
 */
export interface FormFieldSets {
  /** 密码输入框列表 */
  passwordFields: HTMLInputElement[];
  /** 用户名输入框列表 */
  usernameFields: HTMLInputElement[];
  /** 手机号输入框列表 */
  mobileFields: HTMLInputElement[];
  /** 验证码输入框列表 */
  verifyCodeFields: HTMLInputElement[];
  /** 登录按钮列表 */
  loginButtons: HTMLElement[];
}

// ── NativeNotification 相关 ──

/**
 * 通知消息类型
 */
export type NotificationType = 'success' | 'warning' | 'info' | 'error';

/**
 * 各类型通知的样式颜色配置
 */
export interface NotificationColors {
  /** 背景色 */
  bgColor: string;
  /** 边框色 */
  borderColor: string;
  /** 文字色 */
  textColor: string;
}

// ── SavePasswordPrompt 相关 ──

/**
 * 保存确认弹窗的展示模式
 *
 * - `save`：新账号，展示「保存」弹窗（默认）
 * - `update`：已存账号且密码发生变化，展示「更新」弹窗
 */
export type SavePromptMode = 'save' | 'update';

/**
 * 保存确认弹窗所需的数据
 */
export interface SavePromptData {
  /** 用户名 */
  username: string;
  /** 密码 */
  password: string;
  /**
   * 本次凭证来自「账号 + 验证码」登录：页面没有可用密码框，`username` 是手机号或邮箱，
   * `password` 为空串。弹窗据此把密码那一行换成「不保存验证码」的说明，而不是渲染一行空点。
   * 判据与写入契约见 `AutoSavePasswordData.mobileLogin`。
   */
  mobileLogin?: boolean;
  /** 网站域名 */
  url: string;
  /** 标签默认值，取自页面标题里的站点名分段（见 `utils/capturedTag`；「密码已变更」时为条目已有标签串） */
  tag: string;
  /** 备注默认值，通常为 "自动保存" */
  remark: string;
  /** 展示模式（save/update），缺省为 save */
  mode?: SavePromptMode;
  /**
   * 保存前风险提示（弱密码/复用计数），缺省表示无风险
   *
   * 由 background 预检查计算，随本结构经 iframe 委托的 postMessage 自动跨帧透传，
   * 无需新增消息类型。仅用于内联警示展示，不阻断保存。
   */
  risk?: SaveRiskHint;
  /**
   * 保存去向提示（本次保存落在哪一条上），缺省表示无需说明
   *
   * 与 `risk` 同源于 background 预检查，随本结构经 iframe 委托的 postMessage 自动跨帧透传，
   * 接收方渲染前会再次校验。只读一行文本，不提供调整判重口径的入口。
   */
  targetNote?: SaveTargetNote;
}

/**
 * 预检查得出的弹窗展示信息
 *
 * 两者都是**基于当次凭证**的派生结论，因此只随弹窗渲染一路传递，既不写入 `pending`、
 * 也不进 sessionStorage —— 一旦持久化，用户改密码或换页恢复后就可能拿到陈旧结论。
 */
export interface SavePromptPrecheckInfo {
  /** 风险提示（弱密码/复用计数），缺省表示无风险 */
  risk?: SaveRiskHint;
  /** 保存去向提示，缺省表示无需说明 */
  targetNote?: SaveTargetNote;
}

/**
 * 用户在弹窗中编辑后的保存数据
 */
export interface SavePromptEditedData {
  /** 用户编辑后的标签 */
  tag: string;
  /** 用户编辑后的备注 */
  remark: string;
  /** 用户是否主动编辑过标签输入框 */
  tagEdited: boolean;
  /** 用户是否主动编辑过备注输入框 */
  remarkEdited: boolean;
}

/**
 * showSavePasswordPrompt 返回的弹窗实时更新控制接口
 *
 * 用于弹窗显示期间，宿主页面表单字段变化时实时同步弹窗内展示的用户名和密码文本。
 */
export interface SavePromptControls {
  /** 更新弹窗中展示的用户名文本 */
  updateUsername: (username: string) => void;
  /** 更新弹窗中展示的密码文本（自动转为圆点显示） */
  updatePassword: (password: string) => void;
}

// ── LoginAutoSave 相关 ──

/**
 * 存储到 sessionStorage 的待确认凭证结构
 */
export interface PendingCredentials {
  /** 用户名 */
  username: string;
  /** 密码 */
  password: string;
  /**
   * 本次凭证来自「账号 + 验证码」登录（手机号或邮箱，页面无可用密码框）
   *
   * 必须随本结构一起进 sessionStorage：跳转后由 `checkPendingCredentials` 恢复弹窗时，
   * 这一位决定「空密码是合法形态」还是「脏数据」——丢了它，恢复路径会按空字段把凭证扔掉。
   * 判据与写入契约见 `AutoSavePasswordData.mobileLogin`。
   */
  mobileLogin?: boolean;
  /** 网站域名 */
  url: string;
  /** 标签，取自页面标题的站点名分段（见 `utils/capturedTag`） */
  tag: string;
  /** 备注，默认为 "自动保存" */
  remark: string;
  /** 用户是否在弹窗中主动编辑了标签字段 */
  tagEdited: boolean;
  /** 用户是否在弹窗中主动编辑了备注字段 */
  remarkEdited: boolean;
  /** 凭证捕获时的时间戳 */
  timestamp: number;
  /** 弹窗展示模式（save/update），由库级预检查判定，缺省为 save */
  mode?: SavePromptMode;
  /**
   * 捕获帧的协议（`location.protocol`，如 `https:`）
   *
   * 随待确认凭据一起持久化，是为了让跨页面恢复后的保存仍按**登录那一页**的端点判归属——
   * 恢复路径上的 `location` 已经是目标页面，就地取协议会把跳转后的站点当成登录站点。
   * `url` 用的是 `location.host`，协议默认端口被它省略，端口隔离必须有这一位才能判定。
   */
  protocol?: string;
}

// ── PasswordVisibilityToggle 相关 ──

/**
 * 每个被托管的密码输入框的状态记录
 *
 * 采用零侵入 + Closed Shadow DOM 方案：定位盒（无 class/id 的 span）作为 input 的兄弟节点
 * 插入同一父元素，切换按钮在其 closed 影子树内（样式与图标都在树内，页面 CSS 无从覆写）。
 * 不对 input 做任何 DOM 包裹或样式修改，仅将父元素设为 position: relative 以创建定位上下文
 * （无视觉影响）。
 *
 * 垂直居中由 CSS（top: 50%; transform: translateY(-50%)）处理，
 * 水平位置由 JS 计算，并经布局跟随（rAF 逐帧比对矩形指纹，仅在按钮可见期间运行）自动修正。
 *
 * 宿主父元素的 position 改写不在本结构里记账：同父元素可有多个密码框共享同一份 relative，
 * 因此改写归属（原值 + 引用计数）按父元素记在管理器的 parentPositionOverrides 上。
 */
export interface ToggleEntry {
  /** 原始密码输入框 */
  input: HTMLInputElement;
  /** input 的父元素（定位盒挂载在此，设为 position: relative 作为定位上下文） */
  parent: HTMLElement;
  /** 定位盒（影子宿主，light DOM 里唯一可见的注入节点；内联 left 与可见态写在它身上） */
  host: HTMLElement;
  /** 切换按钮（closed 影子树内，页面选择器不可达） */
  button: HTMLButtonElement;
  /** 可见态同步监听器引用（input/focus/change 共用，用于解绑） */
  onSync: () => void;
  /** click 事件监听器引用（用于解绑） */
  onClick: () => void;
  /** 布局跟随上一帧的 input/parent 矩形指纹（变化时才重定位；跟随冷启动时被清空） */
  lastRectKey: string;
  /** 最近一次定位时按钮从 input 右缘向内占去的宽度（px，供钥匙图标避让偏移） */
  trailingReserve: number;
}
