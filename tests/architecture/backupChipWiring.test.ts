/**
 * 备份徽标与轻提醒的接线守卫
 *
 * 档位判据本身由 `tests/utils/backupChipState.test.ts` 覆盖（纯函数），这里钉的是
 * **只有源码能证明、断掉后不会有任何测试变红**的那一类：
 *
 * 1. 徽标不再有两份事实来源。菜单顶部那条 `backup-status-bar` 已随本次改版下线，
 *    留着文案键等于给下一位改动者留一个「哪边才是真的」的坑。
 * 2. 徽标不偷偷变重。它常驻管理页头部，一旦有人为「拿准确条数」在这里整包读 `PASSWORDS`
 *    或解密身份库，代价直接落在 Options 首屏 SLA 上，而功能测试只会看到「显示对了」。
 * 3. 轻提醒保持收紧。它的触发条件是「从未备份」或「本页会话内确实改过数据」，
 *    退回「档位一到待备份就每次打开都推一条」就是把它变成噪音。
 * 4. 提醒文案的两条口径：点名哪个库就写哪个库的扩展名（一份映射，不是两处三元），
 *    以及**不许宣称导出耗时**——`.aph` 付 3 次、`.aphid` 付 2 次 PBKDF2 600k，
 *    同一个动作在不同机器上差好几倍，写死的秒数一定会变成假话。
 * 5. 备份补齐的「落袋」反馈只在两库同时补齐时放，动画自摘且不污染 `mutatedThisSession`。
 */
import { describe, expect, it } from 'vitest';
import { readSource } from '../helpers/architectureScan';

const HEADER_BAR = 'components/options/HeaderBar.vue';
const APP = 'entrypoints/options/App.vue';
const CHIP_COMPOSABLE = 'composables/useBackupChip.ts';
const NUDGE_BANNER = 'components/options/BackupNudgeBanner.vue';
const BACKUP_CHIP_PANEL = 'components/options/BackupChipPanel.vue';
const STATE_TEXT = 'utils/backup/backupStateText.ts';
const DETECTION = 'utils/backup/changeDetection.ts';
const ZH_OPTIONS = 'utils/i18n/locales/zh-CN/options.json';
const EN_OPTIONS = 'utils/i18n/locales/en/options.json';

describe('备份状态只有一份事实来源', () => {
  it('菜单顶部的旧状态条已下线，样式与文案键一并清掉', () => {
    const header = readSource(HEADER_BAR);
    expect(header).not.toContain('backup-status-bar');
    expect(header).not.toContain('backupStatusText');
    expect(readSource(ZH_OPTIONS)).not.toMatch(/options\.header\.backupStatus/);
    expect(readSource(EN_OPTIONS)).not.toMatch(/options\.header\.backupStatus/);
  });

  it('徽标显隐只认判据的 visible，不在组件里另算一套空库规则', () => {
    expect(readSource(HEADER_BAR)).toContain('v-if="backupChip.visible"');
  });

  it('档位到颜色的映射只有一处定义（VERDICT_TO_LEVEL），组件不再复制字面量档名', () => {
    const detection = readSource('utils/backup/changeDetection.ts');
    expect(detection).toContain('const VERDICT_TO_LEVEL');
    expect(readSource(NUDGE_BANNER)).not.toMatch(/'never'\s*\|\s*'stale'\s*\|\s*'pending'/);
  });
});

describe('徽标的成本边界', () => {
  it('不为徽标解密任何数据：不 import 加密、会话与整包读密码库', () => {
    const source = readSource(CHIP_COMPOSABLE);
    expect(source).not.toMatch(/from '@\/utils\/(encryption|sessionManager)/);
    expect(source).not.toContain('STORAGE_KEYS.PASSWORDS');
    expect(source).not.toMatch(/getAllPasswords|decryptPasswordEntry/);
  });

  it('不轮询：天数级信息靠事件刷新，不装定时器', () => {
    const source = readSource(CHIP_COMPOSABLE);
    // 判据只看调用面：注释里写「不装 setInterval」正是在解释为什么没有，不该被当成违规
    expect(source).not.toMatch(/setInterval\s*\(/);
    expect(source).toContain('chrome.storage.onChanged.addListener');
  });

  it('监听器成对注册与回收，避免管理页反复进出累积', () => {
    const source = readSource(CHIP_COMPOSABLE);
    expect(source).toContain('onScopeDispose(');
    expect(source).toContain('chrome.storage.onChanged.removeListener(handleStorageChanged)');
  });
});

describe('徽标与轻提醒的出口', () => {
  it('徽标点开是逐库选，出口按用户点的那一库分派', () => {
    const header = readSource(HEADER_BAR);
    // 两个库是两份互不覆盖的备份：密码库走 `.aph` 导出，个人信息库的 `.aphid`
    // 只在库内弹窗里。原先「点徽标」由组件替用户猜哪一库（单路分派），猜错就是
    // 备完一份红色纹丝不动；现在面板把两行摆出来，出口只跟着用户点的行走。
    expect(header).toContain('v-model:visible="backupPanelOpen"');
    expect(header).toContain('<BackupChipPanel');
    expect(header).toContain('@action="handleBackupAction"');
    expect(header).toContain("if (vault === 'identity') {");
    expect(header).toContain("emit('openIdentity');");
    expect(header).toContain("emit('dataCommand', 'backupExport');");
    // 面板自身不得再去读存储或碰加密：它只消费徽标已经算好的 `perVault`
    const panel = readSource(BACKUP_CHIP_PANEL);
    expect(panel).toContain('chip: BackupChipState');
    expect(panel).not.toMatch(/chrome\.storage|STORAGE_KEYS/);

    const app = readSource(APP);
    expect(app).toContain('const handleBackupNudgeAction = (vault: BackupVaultKind): void => {');
    expect(app).toContain("if (vault === 'identity') {");
    expect(app).toContain('void openIdentityVaultWithVerify();');
    expect(app).toContain('@backup="handleBackupNudgeAction"');
    // 横幅有两枚导出按钮，出口只能跟着事件里那份库走；回头读 `backupNudge.vault`
    // 会让副行那枚按钮导出另一份文件——用户点了 .aph 却拿到 .aphid。
    expect(app).not.toContain("backupNudge.value?.vault === 'identity'");
  });

  it('提醒文案点名对应的文件形态，且库→扩展名全仓只有一份映射', () => {
    // 徽标 tooltip / 面板按钮 / 横幅主句与副句点名的是同一批文件。此前 `.aph`/`.aphid`
    // 的三元写在横幅里一份，面板再来一份就会各说各话——所以映射登记在判据模块，消费方只查表。
    const detection = readSource(DETECTION);
    expect(detection).toMatch(
      /export const BACKUP_FILE_OF_VAULT: Record<BackupVaultKind, string> = \{\s*passwords: '\.aph',\s*identity: '\.aphid',/,
    );
    const banner = readSource(NUDGE_BANNER);
    expect(banner).toContain('BACKUP_FILE_OF_VAULT[props.vault]');
    expect(banner).toContain('describeBackupActionLabel(props.otherVault ?? props.vault)');
    expect(banner).toContain('describeBackupActionLabel(props.vault)');
    expect(banner, '横幅又自己写了一遍三元映射').not.toContain("'.aphid' : '.aph'");
    // 文件名要真的插进句子，而不是只算了没用
    expect(banner).toMatch(/t\('options\.backupNudge\.(never|stale)', \{[^}]*file[^}]*\}\)/);
    expect(readSource(BACKUP_CHIP_PANEL)).toContain('describeBackupActionLabel(vault)');
    expect(readSource(ZH_OPTIONS)).toContain('导出一份 {file}');
    expect(readSource(EN_OPTIONS)).toContain('Export a {file}');
    expect(readSource(ZH_OPTIONS)).toContain('options.backupChip.action": "导出 {file}"');
    expect(readSource(EN_OPTIONS)).toContain('options.backupChip.action": "Export {file}"');
  });

  /**
   * 横幅必须点名，不许再回到「这个库」
   *
   * 用户反馈读不出欠的是密码库还是个人信息库：旧标题 `backupNudge.title` 那句
   * 「备份仍是这个库最完整的退路」没有先行词，两档共用，天数也只念主句那一份。
   * 现在标题与副行都从 `backupStateText` 派生（`{vault}：{state}` + 各自天数），
   * 与徽标 tooltip、面板行同字。这三条断言钉的是「漂不回去」：
   * 措辞只准有一处，键只准有一份，副行必须带自己的导出入口。
   */
  it('横幅标题与副行都点名到库，措辞复用徽标面板那一份而不是另写一句', () => {
    const banner = readSource(NUDGE_BANNER);
    const stateText = readSource(STATE_TEXT);
    expect(banner).toContain('describeOwedVaultTitle(props.vault');
    expect(banner).toContain('describeOwedVaultState(props.otherAgeDays ?? null)');
    expect(banner).toContain('vaultLabelOf(props.otherVault ?? props.vault)');
    // 派生用的模板键只有一处定义，横幅不得自己拼一句「这个库」
    expect(stateText).toContain("t('options.header.backupChipVaultState'");
    expect(stateText).toContain("t('options.header.backupChipStale'");
    for (const file of [ZH_OPTIONS, EN_OPTIONS]) {
      const source = readSource(file);
      expect(source, `无主语的横幅标题又回来了：${file}`).not.toContain('options.backupNudge.title"');
      expect(source, `散文式副句读不出主语，已由副行取代：${file}`).not.toContain('options.backupNudge.otherOwed"');
      expect(source, `按钮不点名文件就退回「立即备份」那种猜库写法：${file}`).not.toContain(
        'options.backupNudge.action"',
      );
    }
  });

  it('0 天不念成「0 天未备份」：当天备完又改过内容时退回面板那句「待备份」', () => {
    const stateText = readSource(STATE_TEXT);
    const fn = stateText.match(/export const describeOwedVaultState[\s\S]*?\n};/)?.[0];
    expect(fn, '档位措辞被搬出 backupStateText').toBeDefined();
    expect(fn).toContain("if (ageDays === null) return t('options.header.backupChipNever')");
    expect(fn).toContain("if (ageDays <= 0) return t('options.header.backupChipPending')");
  });

  it('提醒不再宣称导出耗时：那是「派生次数 × 机器速度」的乘积，文案侧无法验证', () => {
    // .aph 走 3 次 PBKDF2 600k（复验 + 加密 + 自检）、.aphid 走 2 次，同一次导出在不同机器上
    // 差好几倍；写死的秒数迟早变成假话。允许的事实是「再验一次主密码」「不改动库里的数据」。
    for (const file of [ZH_OPTIONS, EN_OPTIONS]) {
      const stale = readSource(file).match(/"options\.backupNudge\.stale":\s*"([^"]*)"/);
      expect(stale, `缺少 options.backupNudge.stale：${file}`).not.toBeNull();
      expect(stale![1]).not.toMatch(/秒|second|sec\b/);
    }
  });

  it('横幅点名「下一份」时按同一条出声判据筛库，不把 ok / 空库也说成欠着', () => {
    // 判据已下沉到同域模块（`decideBackupNudge`），入口组件只留装配；两处都要还在：
    // 组件不再自己筛库，改由判据侧用同一条 `isVerdictOwedNow` 决定「下一份」点不点名。
    const app = readSource(APP);
    const detection = readSource(DETECTION);
    expect(app).toMatch(/decideBackupNudge\(\{[\s\S]{0,200}chip: backupChip\.value,/);
    expect(app).toContain(':other-vault="backupNudgeOtherVault"');
    expect(app, '副行的天数没接上，那一行只能空着说「待备份」').toContain(':other-age-days="backupNudgeOtherAgeDays"');
    expect(detection).toContain('isVerdictOwedNow(chip.perVault[other].verdict)');
  });

  it('实心主按钮保持品牌浅蓝：主题色由用户拍板，不许为了对比度自行换成深档', () => {
    // 2026-10-26 用户明确要求：按钮主题色必须与品牌图标一致的那支浅蓝。
    // 白字压 `--aph-primary` 确实只有 2.78:1（不达 WCAG AA），但那是**已知取舍**，
    // 由这条锁住，防止下一轮又以「修对比度」的名义把它换成 `--aph-primary-strong`。
    // 要改这个决定，得先改这条判据并拿到用户确认。
    const css = readSource('entrypoints/options/styles.css');
    const solid = css.match(/:deep\(\.el-button--primary:not\(\.is-link, \.is-text\)\)\s*\{([^}]*)\}/)?.[1];
    expect(solid, '实心主按钮规则被改名或删掉').toContain('background: var(--aph-primary)');
    expect(solid, '实心主按钮不许改用强档').not.toContain('--aph-primary-strong');
    const hover = css.match(/:deep\(\.el-button--primary:not\(\.is-link, \.is-text\):hover\)\s*\{([^}]*)\}/)?.[1];
    expect(hover, 'hover 应保持仓库惯例的「提亮一档」').toContain('background: var(--aph-primary-hover)');
    expect(hover, 'hover 不许改用强档或混黑').not.toMatch(/--aph-primary-strong|color-mix/);
  });

  it('横幅的两枚动作都够 24px 最小命中区（WCAG 2.5.8）', () => {
    const banner = readSource(NUDGE_BANNER);
    expect(banner).toMatch(/\.backup-nudge__actions :deep\(\.el-button\)\s*\{[^}]*min-height: 24px/);
  });

  it('轻提醒保持收紧：清单在场不出，待备份档还要求本页会话内真的改过数据', () => {
    const app = readSource(APP);
    const detection = readSource(DETECTION);
    expect(app).toMatch(/backupNudgeDismissed\.value\s*\|\|\s*showActivationChecklist\.value/);
    expect(detection).toContain(
      "return { state: 'never', days: 0, vault: chip.worstVault, otherVault, otherAgeDays };",
    );
    expect(detection, '「待备份」档若不再要求本会话真的改过数据，每次打开管理页都会推一条噪音').toContain(
      "chip.level === 'urgent' && mutatedThisSession",
    );
  });

  /**
   * 「输入读全才出声」与「关闭态跨刷新存活」
   *
   * 两条都是被用户实际抱怨过的：条目数在列表到手那一刻就有、备份时间戳还要再读一次，
   * 中间那段档位算成「从未备份」——每次刷新先闪一条再消失；而关闭标记原先只是一个
   * `ref`，「本次不再提示」实际只等于「本次文档不再提示」，刷新就要重新关一次。
   * 判据钉的是形状：读全门必须排在出声之前，标记必须走内存存储而不是落盘或退回 `ref`。
   * 第四路输入（用户选的提醒节奏）由 `backupNudgeCadenceWiring.test.ts` 单独守。
   */
  it('轻提醒读全输入才出声，关闭态活过刷新但不落盘', () => {
    const app = readSource(APP);
    const dismissal = readSource('utils/backup/nudgeDismissal.ts');
    const chip = readSource(CHIP_COMPOSABLE);
    const keys = readSource('utils/storageKeys.ts');

    expect(app, '横幅又回到「先画一条再收掉」：读全门被摘掉了').toContain('!backupNudgeInputsReady.value');
    for (const flag of [
      'backupChipReady.value &&',
      'activationStateReady.value &&',
      'backupNudgeDismissalRead.value &&',
    ]) {
      expect(app, `读全门少了一路输入：${flag.replace(' &&', '')}`).toContain(flag);
    }
    expect(chip, '徽标不再暴露「第一轮读完了没」，消费方只能继续猜时序').toContain('ready.value = true');

    expect(keys, '关闭标记没登记进 storage.session 键表').toContain("BACKUP_NUDGE_DISMISSED: 'backup_nudge_dismissed'");
    expect(dismissal, '关闭态改走落盘：一次「本次不再提示」不该变成永久静默').toContain('chrome.storage.session');
    expect(dismissal, '同一个模块顺手开始读落盘存储，边界就不清楚了').not.toContain('chrome.storage.local');
    expect(app).toContain('handleBackupNudgeDismiss');
    expect(app, '模板又直接改 ref：关闭只活到本次刷新').toContain('@dismiss="handleBackupNudgeDismiss"');
  });

  it('状态不只靠颜色：徽标挂 title 与 aria-label，面板逐行写状态，四档措辞一处定义', () => {
    const header = readSource(HEADER_BAR);
    const stateText = readSource(STATE_TEXT);
    // 面板开合后原生 tooltip 会与浮层重叠，所以 title 改说「点它做什么」；
    // 「不只靠颜色」这条无障碍前提由 aria-label（两库明细）+ 面板逐行文字承担，仍然双通道。
    expect(header).toContain(':title="t(\'options.header.backupChipTitle\')"');
    expect(header).toContain(':aria-label="t(\'options.header.backupChipAria\', { detail: backupChipDetail })"');
    // 档位→措辞的表只准有一份，徽标与面板都从 `backupStateText` 取
    expect(header).toContain('describeBackupChipText(props.backupChip)');
    expect(header).toContain('describeBackupChipDetail(props.backupChip)');
    expect(header, '组件里又复制了一份档位措辞表').not.toContain('const vaultStateText');
    for (const key of ['Never', 'Pending', 'Stale', 'Today', 'Days', 'Empty']) {
      expect(stateText, `档位措辞少了 backupChip${key} 一条`).toContain(`options.header.backupChip${key}`);
    }
    expect(readSource(BACKUP_CHIP_PANEL)).toContain('describeVaultBackupState');
  });

  /**
   * 面板逐行着色不得另起一张表
   *
   * 徽标整体取最差档、面板逐行取各自档，两处若各写一张「verdict → 颜色」，就会出现
   * 「徽标红、面板那一行显示绿」——颜色本来是解释「红在哪」的，此时反过来骗人。
   * 判据钉的是映射的唯一性：只有 `changeDetection` 里那份 `VERDICT_TO_LEVEL`，
   * 面板通过 `backupLevelOfVerdict` 读它。
   */
  it('面板的状态灯沿用徽标同一份档位→颜色映射，不再复制表', () => {
    const detection = readSource(DETECTION);
    expect(detection).toContain('export function backupLevelOfVerdict');
    expect(detection.match(/ok:\s*'ok'/g)?.length, '档位到颜色的映射出现第二份').toBe(1);
    expect(readSource(BACKUP_CHIP_PANEL)).toContain('backupLevelOfVerdict(props.chip.perVault[vault].verdict)');
  });

  /**
   * 「落袋」反馈的两条硬约束
   *
   * 徽标翻绿是本页唯一一次「你做完了」的确认，所以庆祝只在两库同时补齐时放：只备完一库时
   * 档位仍是待备份，此刻播动画就是在谎报安全。另一条更容易踩——备份时间戳也是 `onChanged`
   * 送进来的键，若它推进时被当成「库里改过数据」，刚导完那一刻 `mutatedThisSession` 会被误置，
   * 于是下一次到待备份档时横幅会在「其实没动过数据」的情况下出声。判据钉这两条 + 动画自摘。
   */
  it('落袋庆祝只认「补齐」，且备份时间戳不被算成本页改过数据', () => {
    // 本文件的 `const` 全部缩进在 `useBackupChip()` 里，`functionBody` 的顶格 `};` 口径不适用，
    // 判据因此按整份源码取——这几条字面量在文件里各自唯一，不会跨函数误配。
    const chip = readSource(CHIP_COMPOSABLE);
    expect(chip, '变更判定不再区分「改动时间戳」与「备份时间戳」：导出的那一刻会误置 mutatedThisSession').toContain(
      'if (isChangeStamp && value !== null && previous !== null && value > previous) mutatedThisSession.value = true;',
    );
    expect(chip, '备份落盘没有出口，徽标不会再有补齐反馈').toContain(
      'if (!isChangeStamp && value !== null && value > (previous ?? 0)) backupLanded = true;',
    );
    expect(chip, '档位还没到「两库齐」就放庆祝：那是谎报安全').toContain(
      "if (backupChip.value.visible && backupChip.value.level === 'ok') landTick.value += 1;",
    );
    // 补齐判定必须排在同一批变更全部写进 ref 之后，否则 computed 读到的还是旧档位
    const landedAt = chip.indexOf('backupLanded = true');
    const okAt = chip.indexOf("level === 'ok'");
    expect(landedAt).toBeLessThan(okAt);
    expect(chip.indexOf('IDENTITY in changes')).toBeLessThan(okAt);
    // 「第一次」只在第一轮读盘确实没有任何备份记录时才成立，读失败时不得宣称
    expect(chip).toContain('if (hadNoBackupAtLoad.value === null) {');
    expect(chip).toContain(
      'hadNoBackupAtLoad.value = lastVerifiedBackupAt.value === null && lastIdentityBackupAt.value === null;',
    );
  });

  it('落袋动画 180ms 后自摘、随作用域清理定时器，减动效档整条撤掉', () => {
    const header = readSource(HEADER_BAR);
    // 计数要一路走到动画：解构起别名 + 模板显式传参 + props 声明，三处任一漂移都只是
    // 静默少一次动画，`pnpm typecheck` 看不见 SFC，只能由这条守卫拦住。
    expect(readSource(APP)).toContain('landTick: backupLandTick,');
    expect(readSource(APP)).toContain(':backup-land-tick="backupLandTick"');
    expect(header).toContain('backupLandTick: number;');
    expect(header).toContain("{ 'backup-chip--settled': isSettling.value }");
    expect(header, '动画时长超过 200ms：确认信号变成页面在抢注意力').toContain(
      'animation: backup-chip-settle 180ms ease-out;',
    );
    // 抑制规则必须写在基础规则之后：两条同特异度，后写的赢。写反了「关掉动效」就是空的，
    // 而 computed 读数之外的任何静态工具都读不到 `<style>`（真机侧由 e2e/backup-chip-signal.spec.ts 兜）。
    const settledBase = header.indexOf('.backup-chip--settled {\n  animation: backup-chip-settle');
    // 抑制那条缩进在 @media 块里，只能按形状找
    const settledSuppressed = /\.backup-chip--settled \{\s*\n\s*animation: none;/.exec(header);
    expect(settledBase, '落袋动画的基础规则被改名或删掉').toBeGreaterThan(-1);
    expect(settledSuppressed, 'reduced-motion 里没有落袋动画的抑制规则').not.toBeNull();
    expect(settledSuppressed!.index, 'reduced-motion 的抑制规则没跟在同名选择器后面').toBeGreaterThan(settledBase);
    expect(header).toMatch(/settleTimer = setTimeout\(\(\) => \{\s*isSettling\.value = false;\s*\}, 200\);/);
    expect(header, '组件卸载后定时器还在写已销毁的 ref').toContain('onScopeDispose(() => clearTimeout(settleTimer));');
    expect(header).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.backup-chip--settled \{\s*animation: none;/,
    );
    // 一次性说明只在第一次补齐时念，且中英文都有这条文案
    const app = readSource(APP);
    expect(app).toContain('watch(firstBackupEver, landed => {');
    expect(app).toContain("if (landed) ElMessage.success(t('options.backupChip.firstBackupToast'));");
    expect(readSource(ZH_OPTIONS)).toContain('options.backupChip.firstBackupToast');
    expect(readSource(EN_OPTIONS)).toContain('options.backupChip.firstBackupToast');
  });

  it('横幅的两档也不只靠红 / 橙：图标形状跟着档位换，装饰图标对读屏器隐藏', () => {
    const banner = readSource(NUDGE_BANNER);
    expect(banner).toContain(`<CircleCloseFilled v-if="state === 'never'" />`);
    expect(banner).toMatch(/<el-icon[\s\S]{0,60}aria-hidden="true"/);
    expect(banner).toMatch(/import \{ CircleCloseFilled, WarningFilled \} from '@element-plus\/icons-vue'/);
  });

  it('横幅退场收的是高度、不只是淡出，且减动效档整段摘掉', () => {
    // 卡片高度由内容决定，CSS 无法在 `auto` 与 0 之间插值：只挂 opacity 的话，动画结束时
    // 下方内容会整块往上跳一次，比没有动画更扎眼。判据钉三件事——壳在、壳按 grid 收、
    // 减动效档不播（真机侧由 e2e/backup-nudge-lifecycle.spec.ts 量中间高度）。
    const app = readSource(APP);
    const css = readSource('entrypoints/options/styles.css');
    expect(app, '横幅又变回裸 v-if：关闭时那一下跳动回来了').toContain('<Transition name="backup-nudge">');
    expect(app).toContain('class="backup-nudge-shell"');
    expect(css, '壳不是 grid 收放：`auto → 0` 在 CSS 里根本不插值').toMatch(
      /\.backup-nudge-shell \{[^}]*display: grid;[^}]*grid-template-rows: 1fr;/,
    );
    expect(css, 'grid 项没让出自动最小尺寸，0fr 收不动').toMatch(/\.backup-nudge-shell > \* \{[^}]*min-height: 0;/);
    expect(css, '退场只淡不收').toMatch(
      /\.backup-nudge-enter-from,\s*\.backup-nudge-leave-to \{[^}]*grid-template-rows: 0fr;[^}]*opacity: 0;/,
    );
    expect(css, '减动效档没有摘掉横幅过渡：动画成了关不掉的项').toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.backup-nudge-enter-active,[\s\S]*?transition: none;/,
    );
  });
});
