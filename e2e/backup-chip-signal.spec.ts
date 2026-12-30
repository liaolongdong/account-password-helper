import type { Page } from '@playwright/test';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { createEntry, expect, expectSuccessToast, test } from './harness';
import { anchoredTextOf } from './i18n';

/**
 * 头部备份徽标的信号形状：底色不随档位变，档位全部落在状态灯上
 *
 * 用户反馈「待备份提醒太频繁」，其中包含头部那枚实心橙/红色块——它与会话倒计时、锁定按钮同行，
 * 一整块告警色会把整行读成「出事了」，而徽标表达的是天级状态。现在四档共用同一枚中性底，
 * 差异改由状态灯的色相 / 尺寸 / 呼吸表达（与安全体检那颗圆点同一套语言）。
 *
 * 这条用例要钉住的是三件只在真浏览器里量得到的事：
 *
 * 1. **底色真的不随档位变**。CSS 里少写一条规则、或多写一条 `.backup-chip--urgent { background }`，
 *    单测与 `pnpm typecheck` 都看不见（`.vue` 的 `<style>` 没有任何静态检查读它），只有computed
 *    读数能证明「告警色没有偷偷长回一整块」。
 * 2. **四档彼此分得开**。灯的四组读数必须两两不同，否则降噪就变成了丢信息。
 * 3. **色相划在有意义的那条线上**。琥珀=期间没改过（没有新数据要丢），红=有东西正冒着丢失
 *    （待备份 / 从未备份），与 `isVerdictOwedNow` 同一判据；唯一的动态通道只留给「从未备份」。
 *
 * 档位靠写入 storage 时间戳现场制造：徽标由 `storage.onChanged` 事件驱动重算，改完就会变，
 * 不需要刷新。每一档都先断言 `backup-chip--{level}` 类名落到，再读样式——否则量到的可能是
 * 上一档的静止值。文字通道（`backupChipText`）同时断言，因为「不只靠颜色」是这版设计的承诺。
 */

/** 四档的期望读数：值即 `HeaderBar.vue` 里那四行 CSS，改样式要一起改这里 */
const SIGNALS = {
  'backup-chip--ok': { dotWidth: '6px', dotColor: 'rgb(134, 239, 172)', animates: false },
  'backup-chip--warning': { dotWidth: '6px', dotColor: 'rgb(230, 162, 60)', animates: false },
  'backup-chip--urgent': { dotWidth: '7px', dotColor: 'rgb(245, 108, 108)', animates: false },
  'backup-chip--critical': { dotWidth: '8px', dotColor: 'rgb(245, 108, 108)', animates: true },
} as const;

type ChipLevel = keyof typeof SIGNALS;

/** 徽标当前读数：档位类名 + chip 底色 + 状态灯形状 */
interface ChipSignal {
  level: string;
  chipBg: string;
  chipColor: string;
  chipBorder: string;
  dotWidth: string;
  dotColor: string;
  dotShadow: string;
  dotAnimation: string;
  text: string;
}

const readSignal = (page: Page): Promise<ChipSignal> =>
  page.locator('.backup-chip').evaluate(el => {
    const chip = getComputedStyle(el);
    const dot = el.querySelector<HTMLElement>('.backup-chip__dot');
    // 状态灯节点被摘掉，等于档位无处表达——直接抛，别让调用方读到一个空字符串
    if (!dot) throw new Error('徽标里没有 .backup-chip__dot 节点');
    const dotStyle = getComputedStyle(dot);
    return {
      level: [...el.classList].find(name => name.startsWith('backup-chip--')) ?? '',
      chipBg: chip.backgroundColor,
      chipColor: chip.color,
      chipBorder: chip.borderTopColor,
      dotWidth: dotStyle.width,
      dotColor: dotStyle.backgroundColor,
      dotShadow: dotStyle.boxShadow,
      dotAnimation: dotStyle.animationName,
      text: el.querySelector<HTMLElement>('.backup-chip__text')?.textContent?.trim() ?? '',
    };
  });

/**
 * 把密码库的「上次备份 / 上次变更」推到指定位次（相对现在的毫秒偏移，null 表示删键）
 *
 * 只动密码库：个人信息库没有条目时判为 `hidden`、不参与档位，所以徽标结论必然由这一库决定，
 * 断言里不必再处理「另一库更差」的分支。
 */
async function setTimeline(page: Page, backupOffset: number | null, changeOffset: number | null): Promise<void> {
  await page.evaluate(
    async ({ keys, backup, change }) => {
      const now = Date.now();
      const removals = [backup === null ? keys.backup : null, change === null ? keys.change : null].filter(
        (key): key is string => key !== null,
      );
      const patch: Record<string, number> = {};
      if (backup !== null) patch[keys.backup] = now + backup;
      if (change !== null) patch[keys.change] = now + change;
      if (removals.length) await chrome.storage.local.remove(removals);
      if (Object.keys(patch).length) await chrome.storage.local.set(patch);
    },
    {
      keys: { backup: STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT, change: STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT },
      backup: backupOffset,
      change: changeOffset,
    },
  );
}

const DAY = 86_400_000;

/** 造好现场并把档位逼到指定位次：等类名落到，才允许读样式 */
async function forceLevel(page: Page, level: ChipLevel): Promise<void> {
  const offsets: Record<ChipLevel, [number | null, number | null]> = {
    'backup-chip--critical': [null, null],
    'backup-chip--ok': [0, null],
    'backup-chip--warning': [-30 * DAY, null],
    'backup-chip--urgent': [-DAY, 0],
  };
  const [backup, change] = offsets[level];
  await setTimeline(page, backup, change);
  await expect(page.locator('.backup-chip'), `档位没有落在 ${level}`).toHaveClass(new RegExp(level));
}

test('四档共用同一枚中性底色，档位差异全部落在状态灯上', async ({ optionsPage }) => {
  test.setTimeout(180_000);
  const page = optionsPage;

  await createEntry(page, { username: 'chip-signal@qa.test', password: 'Synthetic!Signal1' });
  // 徽标要等第一轮时间戳读回才亮，否则读到的是骨架
  await expect(page.locator('.backup-chip')).toBeVisible({ timeout: 15_000 });

  const readings: Record<string, ChipSignal> = {};
  for (const level of Object.keys(SIGNALS) as ChipLevel[]) {
    await forceLevel(page, level);
    readings[level] = await readSignal(page);
  }

  // 1. 底色三值全等：告警色不再随档位长出来
  const backgrounds = new Set(Object.values(readings).map(r => r.chipBg));
  const colors = new Set(Object.values(readings).map(r => r.chipColor));
  const borders = new Set(Object.values(readings).map(r => r.chipBorder));
  expect(backgrounds.size, `徽标底色随档位变了：${[...backgrounds].join(' / ')}`).toBe(1);
  expect(colors.size, `徽标文字色随档位变了：${[...colors].join(' / ')}`).toBe(1);
  expect(borders.size, `徽标边框随档位变了：${[...borders].join(' / ')}`).toBe(1);

  // 2. 四档彼此分得开（尺寸 / 色相 / 呼吸，任一通道不同即可区分）
  const encodings = Object.values(readings).map(r => `${r.dotWidth} ${r.dotColor} ${r.dotShadow} ${r.dotAnimation}`);
  expect(new Set(encodings).size, '四档状态灯出现了完全相同的读数').toBe(4);

  // 3. 每一档的读数与 CSS 一致，且只有 critical 在动
  for (const [level, want] of Object.entries(SIGNALS)) {
    const got = readings[level];
    expect(got.dotWidth, `${level} 状态灯尺寸`).toBe(want.dotWidth);
    expect(got.dotColor, `${level} 状态灯色相`).toBe(want.dotColor);
    expect(got.dotAnimation === 'none', `${level} 不该有常驻动画`).toBe(!want.animates);
  }

  // 4. 色相划在「有没有新数据要丢」那条线上：warning 琥珀，urgent / critical 同族红
  expect(readings['backup-chip--warning'].dotColor).not.toBe(readings['backup-chip--urgent'].dotColor);
  expect(readings['backup-chip--urgent'].dotColor).toBe(readings['backup-chip--critical'].dotColor);

  // 5. 文字通道同时在报档位——颜色与灯都不是唯一表达
  expect(readings['backup-chip--critical'].text).toMatch(anchoredTextOf('options.header.backupChipNever'));
  expect(readings['backup-chip--urgent'].text).toMatch(anchoredTextOf('options.header.backupChipPending'));
});

test('reduced-motion 下呼吸摘掉，但从未备份仍是最大最红的那颗灯', async ({ optionsPage }) => {
  test.setTimeout(120_000);
  const page = optionsPage;

  await createEntry(page, { username: 'chip-signal-rm@qa.test', password: 'Synthetic!Signal2' });
  await expect(page.locator('.backup-chip')).toBeVisible({ timeout: 15_000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });

  await forceLevel(page, 'backup-chip--critical');
  const critical = await readSignal(page);
  expect(critical.dotAnimation, 'reduced-motion 下状态灯仍在常驻动画里').toBe('none');

  // 关掉动画后档位不能塌成一样：退回尺寸与描边这一层
  await forceLevel(page, 'backup-chip--urgent');
  const urgent = await readSignal(page);
  expect(urgent.dotAnimation).toBe('none');
  expect(critical.dotWidth, 'reduced-motion 下 urgent 与 critical 的灯分不开').not.toBe(urgent.dotWidth);
  expect(critical.dotShadow, 'reduced-motion 下只剩 1px 尺寸差，外环才是兜底').not.toBe(urgent.dotShadow);
});

/**
 * 备份补齐那一刻的「落袋」反馈
 *
 * 徽标由 `storage.onChanged` 驱动，导出完成后它从红翻绿——但 6px 状态灯的色相变化很容易被漏看，
 * 而「刚做完的那件事成功了」正是这次操作唯一想要的确认。所以补一次 180ms 的收口动画。
 *
 * 这段只能在真浏览器里量：动画名要读 computed style，减动效档的抑制也要读同一个读数。
 * 现场用 `chrome.storage.local.set` 制造（导出链路落盘的就是这个键），比跑一次真 PBKDF2 导出
 * 便宜两个数量级，且走的仍是徽标真实的事件驱动路径。动画只活 200ms，靠轮询等它不可靠，
 * 因此在页内一边观察类名一边取当时的 animationName，最后再验它自摘。
 * 途中顺带验一次「这台机器上第一次备份」那句提示：它走 composable → App watcher → i18n 文案
 * 的完整链路，任何一环写错键名都不会有编译错误，只会静默什么都不弹。
 */
test('备份补齐时徽标播一次落袋动画，演完自摘；减动效档整条撤掉', async ({ optionsPage }) => {
  test.setTimeout(150_000);
  const page = optionsPage;

  await createEntry(page, { username: 'chip-settle@qa.test', password: 'Synthetic!Settle1' });
  await expect(page.locator('.backup-chip')).toBeVisible({ timeout: 15_000 });

  /** 落盘一次「刚导出」，返回动画读数与演完后的类名状态 */
  const landAndWatch = () =>
    page.evaluate(
      async keys => {
        const chip = document.querySelector<HTMLElement>('.backup-chip');
        if (!chip) throw new Error('页面上没有 .backup-chip 节点');
        await chrome.storage.local.set({ [keys.backup]: Date.now() });
        const deadline = Date.now() + 3_000;
        while (!chip.classList.contains('backup-chip--settled')) {
          if (Date.now() > deadline) return { settled: false, animationName: '', stillOn: false };
          await new Promise(resolve => setTimeout(resolve, 16));
        }
        const animationName = getComputedStyle(chip).animationName;
        // 动画 180ms、状态位 200ms 后摘掉：等过这个窗口还在，就是变成常驻动画了
        await new Promise(resolve => setTimeout(resolve, 400));
        return { settled: true, animationName, stillOn: chip.classList.contains('backup-chip--settled') };
      },
      { backup: STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT },
    );

  await forceLevel(page, 'backup-chip--urgent');
  // 夹具每个用例一份全新临时 profile，所以这第一次落盘就是「这台机器的第一次备份」，
  // 一次性提示应当随之出现——它验证的是 App 到 i18n 的整条接线，而不只是 composable 里的标志位。
  await expectSuccessToast(page, 'options.backupChip.firstBackupToast');
  const normal = await landAndWatch();
  expect(normal.settled, '备份补齐后徽标没有任何落袋反馈').toBe(true);
  // 产物给 scoped SFC 的 keyframes 名加了哈希后缀（`backup-chip-settle-1ff7b92c`），只能按前缀认
  expect(normal.animationName, '落袋类挂上了但动画没生效（scoped 样式没进产物？）').toMatch(/^backup-chip-settle/);
  expect(normal.stillOn, '落袋动画没自摘：徽标从此带一条常驻动画').toBe(false);
  await expect(page.locator('.backup-chip')).toHaveClass(/backup-chip--ok/);

  // 减动效档：状态照旧翻绿，但不演
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await forceLevel(page, 'backup-chip--urgent');
  const reduced = await landAndWatch();
  expect(reduced.settled, '减动效档下补齐备份应该仍有档位变化').toBe(true);
  expect(reduced.animationName, 'reduced-motion 下落袋动画没被摘掉').toBe('none');
});
