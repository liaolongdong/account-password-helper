/**
 * 备份横幅降噪（提醒节奏 + 可落盘的延后）的接线守卫
 *
 * 用户反馈的是「待备份提醒太频繁」，而这类降噪改动最坏的失败方式不是报错，是**悄悄没生效**：
 * 面板里的单选控件照常可点、看起来记住了选择，判据却压根没读它——测试全绿，用户下周还是被追。
 * `pnpm typecheck` 与 `pnpm lint` 都看不见 `.vue` 的 `<script>` 块（本仓无 vue-tsc），
 * 所以「选择有没有喂进判据」「静默有没有落盘」只能由源码使用位来钉。
 *
 * 各条分别守住一个真实漂移方向：
 * 1. 判据层保持纯函数，且静默门只挡「改过没备」——从未备份被挡掉等于劝用户不备份；
 * 2. 入口把节奏与延后喂给判据，且它也是「读全才出声」的一路输入（否则降噪用户每次刷新先被追一条）；
 * 3. 默认档 `strict` 不产生任何自动写盘——「默认保持现状」必须是可断言的事实，不是说明；
 * 4. 手动延后走落盘，不复用「本次不再提示」那条 session 标记（两者有效期不同）；
 * 5. 换档清掉待生效的延后，内存与落盘两侧同口径；
 * 6. 横幅两档各一枚出口：`never` 只关本次、`stale` 才给 N 天延后；
 * 7. 文案念出的天数与真正生效的毫秒同源，且占位符真的进了两套语言；
 * 8. 面板与横幅都不自己落盘：节奏只是受控 prop + 一次上抛，键名只登记在 storage.local 段。
 */
import { describe, expect, it } from 'vitest';
import { extractSpecifiers, functionBody, readSource } from '../helpers/architectureScan';

const APP = 'entrypoints/options/App.vue';
const HEADER_BAR = 'components/options/HeaderBar.vue';
const BANNER = 'components/options/BackupNudgeBanner.vue';
const PANEL = 'components/options/BackupChipPanel.vue';
const DETECTION = 'utils/backup/changeDetection.ts';
const STORAGE = 'utils/storage/backupReminder.ts';
const STORAGE_KEYS = 'utils/storageKeys.ts';
const ZH_OPTIONS = 'utils/i18n/locales/zh-CN/options.json';
const EN_OPTIONS = 'utils/i18n/locales/en/options.json';

describe('降噪判据的边界', () => {
  it('扫描面读到了被测源文件（守卫不得静默空跑）', () => {
    for (const file of [APP, HEADER_BAR, BANNER, PANEL, DETECTION, STORAGE, STORAGE_KEYS, ZH_OPTIONS, EN_OPTIONS]) {
      expect(readSource(file).length, `读不到 ${file}：路径漂移`).toBeGreaterThan(0);
    }
  });

  it('静默规则是纯函数：判据层的本地依赖全部只存在于类型层', () => {
    const detection = readSource(DETECTION);
    expect(detection).toContain('export function isSilencedByNudgeGate');
    // 只扫 `from` 说明符，不扫 `chrome.` 字样：本模块的注释里满是「来自 chrome.storage.local
    // 的时间戳」这类说明，扫字面量会让守卫因为写得清楚而变红。判据必须能被单测直接喂 now，
    // 所以真正的约束是「没有一条运行时依赖」——`import type` 编译期即擦除，不算。
    const runtimeDeps = extractSpecifiers(detection).filter(specifier => !specifier.typeOnly);
    expect(
      runtimeDeps.map(specifier => specifier.spec),
      '判据层开始依赖运行时模块：`tests/utils/backupChangeDetection.test.ts` 那种直接调用的写法会先崩',
    ).toEqual([]);
  });

  it('静默门只挡「改过没备」：从未备份的早退排在门之前', () => {
    const detection = readSource(DETECTION);
    const criticalAt = detection.indexOf("if (chip.level === 'critical') return");
    const gateAt = detection.indexOf('isSilencedByNudgeGate(reminder)');
    expect(criticalAt, 'critical 分支形状变了：本条判据需要跟着重新确认').toBeGreaterThan(-1);
    expect(gateAt, '静默门没有被判据消费：节奏与延后形同不存在').toBeGreaterThan(-1);
    expect(
      criticalAt,
      '从未备份被节奏挡掉了：零退路状态下任何降噪都是在替用户放弃数据（此处只留「本次不再提示」）',
    ).toBeLessThan(gateAt);
  });
});

describe('入口接线', () => {
  it('节奏与延后真的喂进了判据，且「读全才出声」把它算作一路输入', () => {
    const app = readSource(APP);
    expect(app, 'decideBackupNudge 又拿不到 reminder：用户选的档与点的延后都不生效').toContain(
      'reminder: { ...backupReminder.value, now: Date.now() }',
    );
    // 未读回之前的默认档不能用来出声：否则降噪用户每次刷新都会先看到横幅再消失
    const gateAt = app.indexOf('const backupNudgeInputsReady = computed(');
    expect(gateAt, '读全门的声明形状变了：本条判据需要跟着重新确认').toBeGreaterThan(-1);
    const gate = app.slice(gateAt, app.indexOf(');', gateAt));
    for (const flag of ['backupChipReady', 'activationStateReady', 'backupNudgeDismissalRead', 'backupReminderRead']) {
      expect(gate, `读全门少了 ${flag}：这一路没读到位就出声，等于每次刷新先闪一条横幅`).toContain(`${flag}.value`);
    }
    expect(app).toContain('void getBackupReminderState().then(state => {');
    expect(app).toContain('backupReminderRead.value = true');
  });

  it('默认档零自动写盘：strict 的自动静默时长必须是 null，且写盘排在判空之后', () => {
    const storage = readSource(STORAGE);
    const app = readSource(APP);
    expect(
      storage.match(/export const AUTO_SILENCE_MS_OF_CADENCE[^=]*=\s*\{\s*strict: null,/),
      'strict 档出现了自动静默时长：默认行为被悄悄改松了（用户确认口径是「默认保持现状」）',
    ).not.toBeNull();
    const watchAt = app.indexOf('watch(backupNudge,');
    expect(watchAt, 'weekly 档的自动静默没接线：横幅还会每次改动都弹').toBeGreaterThan(-1);
    const body = app.slice(watchAt, app.indexOf('\n});', watchAt));
    const nullGuardAt = body.indexOf('if (autoSilenceMs === null) return;');
    const writeAt = body.indexOf('void snoozeBackupNudge(Date.now() + autoSilenceMs)');
    expect(nullGuardAt).toBeGreaterThan(-1);
    expect(writeAt).toBeGreaterThan(nullGuardAt);
    // 只写存储、不碰内存 ref：否则这条 watch 会在横幅出现的同一帧把它判成静默
    expect(body, '自动静默顺手改了内存状态：横幅会刚出现就自己收掉').not.toContain('backupReminder.value =');
  });

  it('手动延后落盘，而不是复用「本次不再提示」那条 session 标记', () => {
    const body = functionBody(readSource(APP), 'handleBackupNudgeSnooze');
    expect(body).toContain('void snoozeBackupNudge(until)');
    expect(body, '延后又被接回 session 标记：关浏览器就失效，正是用户反馈的「太频繁」').not.toContain(
      'writeBackupNudgeDismissed',
    );
    // 反向对照：真正的「本次不再提示」仍走 session，两条出口没被合并成一条
    const dismiss = functionBody(readSource(APP), 'handleBackupNudgeDismiss');
    expect(dismiss).toContain('void writeBackupNudgeDismissed()');
    expect(dismiss).not.toContain('snoozeBackupNudge(');
  });

  it('换档清掉待生效的延后：内存与落盘两侧同口径', () => {
    const app = readSource(APP);
    const handler = functionBody(app, 'handleReminderCadenceChange');
    expect(handler, '界面还留着上一档的静默期：切回更紧的档却照样收不到横幅').toContain(
      'backupReminder.value = { cadence, snoozedUntil: null };',
    );
    expect(handler).toContain('void setBackupReminderCadence(cadence)');
    const storage = readSource(STORAGE);
    expect(storage, '落盘侧只写 cadence：旧静默期会继续挡着横幅').toContain('{ cadence, snoozedUntil: null }');
  });
});

describe('横幅出口与文案诚实度', () => {
  it('两档各一枚出口：never 只关本次，stale 才给 N 天延后', () => {
    const banner = readSource(BANNER);
    const dismissAt = banner.indexOf("$emit('dismiss')");
    const snoozeAt = banner.indexOf("$emit('snooze')");
    expect(dismissAt).toBeGreaterThan(-1);
    expect(snoozeAt).toBeGreaterThan(-1);
    // 各只有一个：合成一个按钮就没法把「本次」与「7 天」两种有效期写诚实
    expect(banner.match(/\$emit\('dismiss'\)/g)?.length).toBe(1);
    expect(banner.match(/\$emit\('snooze'\)/g)?.length).toBe(1);
    // dismiss 绑在 `never` 上（它前面最近的分支条件是 state === 'never'），snooze 走 v-else
    expect(banner.slice(Math.max(0, dismissAt - 300), dismissAt)).toContain(`v-if="state === 'never'"`);
    expect(banner.slice(Math.max(0, snoozeAt - 300), snoozeAt)).toContain('v-else');
  });

  it('文案念出的天数与生效的毫秒同源，且占位符真的进了两套语言', () => {
    expect(readSource(STORAGE)).toContain('BACKUP_NUDGE_SNOOZE_DAYS = BACKUP_NUDGE_SNOOZE_MS /');
    expect(readSource(BANNER)).toContain("t('options.backupNudge.snooze', { days: BACKUP_NUDGE_SNOOZE_DAYS })");
    for (const file of [ZH_OPTIONS, EN_OPTIONS]) {
      const value = readSource(file).match(/"options\.backupNudge\.snooze":\s*"([^"]*)"/);
      expect(value, `缺少 options.backupNudge.snooze：${file}`).not.toBeNull();
      expect(value![1], `按钮承诺了天数却没插值：${file}`).toContain('{days}');
    }
  });
});

describe('呈现层不落盘', () => {
  it('面板只交出一个选择：受控 prop + 一次上抛，不自己读写存储', () => {
    const panel = readSource(PANEL);
    expect(panel).toContain('cadence: BackupReminderCadence');
    expect(panel).toContain('cadenceChange: [cadence: BackupReminderCadence]');
    expect(panel, '面板开始自己落盘：徽标面板变成了第二处状态源').not.toMatch(/chrome\.storage|STORAGE_KEYS/);
    // 单选控件必须回显 prop，而不是内部另存一份
    expect(panel).toContain(':model-value="cadence"');
    expect(panel).not.toMatch(/\bref[<(]/);
  });

  it('HeaderBar 只做透传：既不解释节奏，也不落盘', () => {
    const header = readSource(HEADER_BAR);
    expect(header).toContain(':cadence="reminderCadence"');
    expect(header).toContain('@cadence-change="$emit(\'reminderCadenceChange\', $event)"');
    expect(header, '头部组件开始碰存储：落盘只应发生在入口的装配层').not.toContain('utils/storage/backupReminder');
  });

  it('节奏键登记在存储键表，且与 session 那条关闭标记分属两档有效期', () => {
    const keys = readSource(STORAGE_KEYS);
    expect(keys).toContain("BACKUP_REMINDER_STATE: 'backup_reminder_state'");
    expect(keys).toContain("BACKUP_NUDGE_DISMISSED: 'backup_nudge_dismissed'");
    expect(readSource(STORAGE)).toContain('STORAGE_KEYS.BACKUP_REMINDER_STATE');
    expect(readSource('utils/backup/nudgeDismissal.ts')).toContain('SESSION_MEMORY_KEYS.BACKUP_NUDGE_DISMISSED');
  });

  it('三档标签与说明中英两套齐全，说明里保留了「徽标照实显示」这条承诺', () => {
    for (const key of ['cadenceLabel', 'cadenceStrict', 'cadenceWeekly', 'cadenceOff', 'cadenceHint']) {
      for (const file of [ZH_OPTIONS, EN_OPTIONS]) {
        expect(readSource(file), `${file} 缺少 options.backupChip.${key}`).toContain(`"options.backupChip.${key}"`);
      }
    }
    // 这句说明是降噪的安全代价的披露位：改了判据却没改它，用户会以为降噪也藏掉了状态
    expect(readSource(ZH_OPTIONS)).toMatch(/"options\.backupChip\.cadenceHint":\s*"[^"]*徽标[^"]*"/);
    expect(readSource(EN_OPTIONS)).toMatch(/"options\.backupChip\.cadenceHint":\s*"[^"]*badge[^"]*"/i);
  });
});
