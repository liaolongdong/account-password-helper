import type { Locator, Page } from '@playwright/test';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { createEntry, expect, test } from './harness';
import { templatedOf, textOf } from './i18n';

/**
 * 备份轻提醒的生命周期：退场动画、不闪现、关闭活过刷新、降噪活过刷新
 *
 * 这些情形都是用户实际抱怨过或明确要过的体验，且都只在真浏览器里量得到：
 *
 * 1. **退场动画**。横幅原先是 `v-if` 直接摘掉的，点「本次不再提示」那一瞬整块消失，下面的
 *    搜索条与列表往上跳一次。现在外面套了一层 `grid-template-rows: 1fr → 0fr` 的壳，高度与
 *    透明度一起走 `--aph-duration-mid`（卡片高度由内容决定，`auto` 不可插值，必须有这层壳）。
 *    量法必须在页面里自己走帧：0.2s 的东西靠 CDP 往返采样，读到的永远是结束后的静止值。
 * 2. **不闪现**。条目数在列表到手那一刻就有，备份时间戳还要再读一次；中间那段档位算成
 *    「从未备份」，于是每次刷新都先画一条横幅再收掉。修法是四路输入读全之前一律不出声，
 *    这里用「整个加载过程从未出现过这个节点」来量，而不是「最后看不见」（后者恒真）。
 * 3. **关闭活过刷新**。标记原先只是一个 `ref`，「本次不再提示」实际等于「本次文档不再提示」；
 *    现在记在 `chrome.storage.session`，刷新后不该再出现，而这条判据同样必须靠 reload 才量得到。
 * 4. **延后活过刷新**。用户反馈的是「太频繁」，所以点完「7 天内不再提示」之后，刷新、重开管理页、
 *    再改一条密码都不该把它推回来。单测只证明判据读了 `snoozedUntil`，证明不了那个键真的落盘
 *    并在下次启动被读回——只有 reload 之后重新走一遍「刚改过数据」才量得到。
 * 5. **降噪的边界要说得出口**。面板里选「不弹横幅」治的是「改过没备」被反复重申；从未备份那一档
 *    必须照旧出声，且只给「本次不再提示」这一枚出口。它接在同一条用例的降噪断言之后跑：那时
 *    闸门已经生效，哪天有人把静默挪到 `critical` 之前，这里立刻变红——单测钉住了早退顺序，
 *    但「界面上真的一条都看不见」只有在浏览器里量得到。
 * 6. **延后要看得见、也要退得回去**。手动延后与 `weekly` 的自动静默共用 `snoozedUntil` 一个字段，
 *    于是点完「7 天内不再提示」之后，面板底部的单选控件仍高亮在「每次改动」上——屏上说自己很吵、
 *    实际一声不吭，而且没有反悔入口（想撤销只能切一档再切回来，顺手把用户选的档改掉）。现在面板
 *    念出「安静到 YYYY-MM-DD」并给一枚「撤销延后」。这里必须量到**撤销后横幅当场回来**：只断言那行
 *    字消失，量的就是一个纯装饰；那行字消失得靠判据重算，而判据重算的唯一可见证据就是横幅回来了。
 *
 * 第 4、5、6 条的正对照都是同一个动作序列（刷新 → 等首屏落定 → 把变更时间戳往前推一格）：少了它，
 * `toBe(false)` 与「监听链断了」是同一种绿。
 */

/** 横幅壳与两枚出口（壳是 App.vue 渲染的，卡片是组件自己的根） */
const shell = (page: Page) => page.locator('.backup-nudge-shell');
const dismissButton = (page: Page) => shell(page).getByRole('button', { name: textOf('options.backupNudge.dismiss') });

/**
 * 「7 天内不再提示」这一枚：文案带 `{days}`，`textOf` 会被砍成空前缀，只能把天数代进去匹配
 *
 * 这里的 7 与 `utils/storage/backupReminder.ts` 的 `BACKUP_NUDGE_SNOOZE_DAYS` 同源，
 * `tests/architecture/backupNudgeCadenceWiring.test.ts` 钉住了「文案念出的天数由生效的毫秒推导」；
 * 那边改了天数却没改这里，下面两条用例会因为在横幅里找不到这枚按钮而变红，不会静默放过。
 */
const SNOOZE_DAYS = 7;
const snoozeButton = (page: Page) =>
  shell(page).getByRole('button', { name: templatedOf('options.backupNudge.snooze', { days: SNOOZE_DAYS }) });

/**
 * 装一个「这个节点有没有出现过」的探针，作用域覆盖接下来的每一次导航
 *
 * 只能靠 `addInitScript` 装在文档脚本之前：横幅是在首帧之后、异步读回的那一瞬间画出来的，
 * 等测试侧拿到 page 再去 `querySelector` 早就错过了。`MutationObserver` 盯整棵树的 childList，
 * 出现过一次就永久记真，正是「闪一下」的形状。
 *
 * 观察对象必须是 `document` 而不是 `document.documentElement`：init script 的执行点早于解析器
 * 造出 `<html>`，那一刻 `documentElement` 还是 `null`，`observe(null)` 抛 TypeError，于是探针
 * **静默失效**——而一个永不置真的探针会让下面每一条 `toBe(false)` 都恒绿（实测就是这样把
 * 「刷新后确实出现过横幅」这条正对照读成 `false` 的）。顺带记一个 `__nudgeProbeArmed`，
 * 让「探针没装上」和「装上后没看见」这两种失败在读数上就能分开。
 */
async function armNudgeProbe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const store = window as unknown as { __sawNudge: boolean; __nudgeProbeArmed?: boolean };
    store.__sawNudge = false;
    const check = (): void => {
      if (document.querySelector('.backup-nudge-shell')) store.__sawNudge = true;
    };
    new MutationObserver(check).observe(document, { childList: true, subtree: true });
    store.__nudgeProbeArmed = true;
    check();
  });
}

/** 等首屏真的画完（列表在，说明已解锁且数据到手），再给异步读留一段余量 */
async function settleUnlockedList(page: Page): Promise<void> {
  await expect(page.locator('.filters'), '刷新后没回到已解锁的列表页').toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
}

/** 取探针读数 */
async function readProbe(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const store = window as unknown as { __sawNudge: boolean; __nudgeProbeArmed?: boolean };
    // 页内没有 Playwright 的 expect，也不能有：探针失效能直接抛，比让调用方拿到一个假 `false` 好定位
    if (store.__nudgeProbeArmed !== true) throw new Error('探针没装上：这条读数没有意义');
    return store.__sawNudge;
  });
}

/** 等首屏落定后取探针读数 */
async function settleAndReadProbe(page: Page): Promise<boolean> {
  await settleUnlockedList(page);
  return readProbe(page);
}

/**
 * 起一段页内录像：接下来 1.2s 里逐帧记壳的高度变化与在跑的过渡属性名
 *
 * 高度只记「与上一帧不同」的读数，这样数组本身就是塌缩轨迹；元素被摘掉后不再采样。
 * 过渡属性必须只认壳**自己**那一条：`document.getAnimations()` 是全文档的，而 `.contains()`
 * 还会把横幅里那枚 link 按钮自己的 `color` 过渡也算进来（实测就是这么混进 `color, transform`
 * 的）。被评审的这条声明只挂在壳上，读数也只看壳。
 */
async function startDismissWatch(page: Page): Promise<void> {
  await page.evaluate(() => {
    const store = window as unknown as { __heights: number[]; __props: string[] };
    store.__heights = [];
    store.__props = [];
    const end = performance.now() + 1_200;
    const tick = (): void => {
      const el = document.querySelector<HTMLElement>('.backup-nudge-shell');
      if (el) {
        const height = Math.round(el.getBoundingClientRect().height);
        if (store.__heights[store.__heights.length - 1] !== height) store.__heights.push(height);
        for (const animation of document.getAnimations()) {
          const target = (animation.effect as unknown as { target?: Node } | null)?.target;
          if (target !== el) continue;
          const property = (animation as unknown as { transitionProperty?: string }).transitionProperty;
          if (property && !store.__props.includes(property)) store.__props.push(property);
        }
      }
      if (performance.now() < end) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/** 读回录像（录像自带截止时间，不必显式停） */
async function readDismissWatch(page: Page): Promise<{ heights: number[]; props: string[] }> {
  await page.waitForTimeout(500);
  return page.evaluate(() => ({
    heights: (window as unknown as { __heights: number[] }).__heights,
    props: (window as unknown as { __props: string[] }).__props,
  }));
}

/** 收掉安全起步清单：它在场时横幅被互斥掉，任何关于横幅的断言都读不到东西 */
async function dismissChecklist(page: Page): Promise<void> {
  const checklist = page.locator('.activation');
  if (await checklist.isVisible().catch(() => false)) {
    await checklist.getByRole('button', { name: textOf('options.activation.dismiss') }).click();
    await expect(checklist, '清单没收起，横幅会被它互斥掉').toBeHidden();
  }
}

/** 让「从未备份」档的横幅出现在屏上：建一条条目 → 收掉与之互斥的安全起步清单 */
async function revealNudge(page: Page): Promise<number> {
  await createEntry(page, { username: 'nudge-motion@qa.test', password: 'Synthetic!Motion1' });
  await dismissChecklist(page);

  await expect(shell(page), '从未备份时备份提醒横幅应当出现').toBeVisible({ timeout: 15_000 });

  // 基线必须等入场收口之后再取：`toBeVisible` 在元素一出现就通过，那时高度还停在入场动画中途
  // （实测读到过 46px，收口后是 136px）。拿中途值当「初始高度」，退场途中那些比它大的读数
  // 会被全部判成「没收高度」，红的是量法，不是动画。
  let height = 0;
  await expect
    .poll(
      async () => {
        const next = await shell(page).evaluate(el => Math.round(el.getBoundingClientRect().height));
        const settled = next > 0 && next === height;
        height = next;
        return settled;
      },
      { message: '横幅高度迟迟不稳定，入场动画没有收口？', timeout: 5_000 },
    )
    .toBe(true);
  return height;
}

/**
 * 把「与备份相关的变更」时间戳往前推一格
 *
 * 等价于用户刚改完一条密码：`useBackupChip` 只在时间戳**向前移动**时置 `mutatedThisSession`，
 * 而「改过没备」这一档的横幅正是靠它才会出声（否则每次打开管理页都推一遍，那才是噪音本身）。
 */
async function bumpPasswordChange(page: Page): Promise<void> {
  await page.evaluate(async key => {
    await chrome.storage.local.set({ [key]: Date.now() });
  }, STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT);
}

/**
 * 起一个「2 天前备过、1 天前改过」的现场，并走到该出声的那一刻
 *
 * 必须刷新一次再推时间戳：`mutatedThisSession` 是内存标志，刷新即归零，直接在本页推一次
 * 只能证明「刚改过」，证不了降噪后的**下一次**启动是什么行为。这条序列同时是给后面两条
 * 负断言用的正对照——默认节奏下它确实会弹，于是「不弹」才读得出含义。
 */
async function revealStaleNudge(page: Page): Promise<void> {
  await createEntry(page, { username: 'nudge-snooze@qa.test', password: 'Synthetic!Snooze1' });
  await dismissChecklist(page);
  await page.evaluate(
    async keys => {
      const now = Date.now();
      await chrome.storage.local.set({ [keys.backup]: now - 2 * 86_400_000, [keys.change]: now - 86_400_000 });
    },
    { backup: STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT, change: STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT },
  );

  await page.reload({ waitUntil: 'domcontentloaded' });
  await settleUnlockedList(page);
  await dismissChecklist(page);
  await bumpPasswordChange(page);

  await expect(shell(page), '默认节奏下「改过没备」应当出声（后面几条负断言的正对照）').toBeVisible({
    timeout: 15_000,
  });
  await expect(snoozeButton(page), '「改过没备」这一档该给一个能落盘的延后出口').toBeVisible();
}

/** 点开头部备份徽标的面板——降噪三档控件就在面板底部 */
async function openBackupPanel(page: Page): Promise<Locator> {
  await page.locator('.backup-chip').click();
  const panel = page.locator('.backup-chip-panel');
  await expect(panel, '点徽标没开出备份面板').toBeVisible();
  return panel;
}

test('点「本次不再提示」时高度与透明度一起收，退场途中能读到中间值', async ({ optionsPage }) => {
  test.setTimeout(180_000);
  const page = optionsPage;
  const initial = await revealNudge(page);

  await startDismissWatch(page);
  await dismissButton(page).click();

  const { heights, props } = await readDismissWatch(page);
  await expect(shell(page), '退场结束后壳应当真的不在了').toBeHidden();

  const middle = heights.filter(h => h > 0 && h < initial - 4);
  expect(
    middle.length,
    `退场没有收高度（初始 ${initial}px，采样轨迹 ${heights.join(' → ') || '<空>'}）`,
  ).toBeGreaterThanOrEqual(2);
  expect(props, `在跑的过渡里没有收高度那一条：${props.join(', ') || '<无>'}`).toContain('grid-template-rows');
  expect(props, `在跑的过渡里没有淡出那一条：${props.join(', ') || '<无>'}`).toContain('opacity');
});

test('reduced-motion 下不播这两下，横幅当场消失', async ({ optionsPage }) => {
  test.setTimeout(180_000);
  const page = optionsPage;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const initial = await revealNudge(page);

  await startDismissWatch(page);
  await dismissButton(page).click();

  const { heights, props } = await readDismissWatch(page);
  await expect(shell(page)).toBeHidden();

  const middle = heights.filter(h => h > 0 && h < initial - 4);
  expect(middle, `减动效档还在收高度，轨迹 ${heights.join(' → ')}`).toHaveLength(0);
  expect(props, `减动效档还挂着过渡：${props.join(', ') || '<无>'}`).toEqual([]);
});

test('关掉之后刷新不再出现：「本次不再提示」活过刷新', async ({ optionsPage }) => {
  test.setTimeout(180_000);
  const page = optionsPage;
  await revealNudge(page);
  await dismissButton(page).click();
  await expect(shell(page), '退场结束后壳应当真的不在了').toBeHidden();

  await armNudgeProbe(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  expect(await settleAndReadProbe(page), '刷新又把同一条提醒画出来了：关闭只活到本次文档').toBe(false);
});

test('档位本不该出声时，整个加载过程从未画出横幅（不闪现）', async ({ optionsPage }) => {
  test.setTimeout(180_000);
  const page = optionsPage;
  // 借这一步收掉与之互斥的安全起步清单，让横幅成为唯一的候选横幅
  await revealNudge(page);

  // 正对照（这条判据的刀）：探针必须看得见一条**本该出现**的横幅。少了这一步，
  // 下面那句 `toBe(false)` 与「探针根本没装上」是同一种绿。
  await armNudgeProbe(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  expect(await settleAndReadProbe(page), '探针连合法出现的横幅都读不到，负对照就没有意义').toBe(true);

  // 把「已通过自检的备份时间戳」写成刚刚：终态档位是 ok，横幅不该出现。而条目数在列表到手
  // 那一刻就有、时间戳要等 `refresh()` 读回来，中间那段档位是 critical——就是闪一下的来源。
  await page.evaluate(
    async keys => {
      const now = Date.now();
      await chrome.storage.local.set({ [keys.backup]: now, [keys.change]: now - 86_400_000 });
    },
    { backup: STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT, change: STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT },
  );

  await armNudgeProbe(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  expect(await settleAndReadProbe(page), '加载途中画过一次再收掉：四路输入读全之前不该出声').toBe(false);
});

test('点「7 天内不再提示」之后，刷新再改一条也不出声：延后是落盘的', async ({ optionsPage }) => {
  test.setTimeout(240_000);
  const page = optionsPage;
  await revealStaleNudge(page);

  await snoozeButton(page).click();
  await expect(shell(page), '点了延后之后横幅应当退场').toBeHidden();

  // 正对照已经证明「刷新 → 推时间戳」这条路会弹一次，这里走完全相同的序列，唯一的差别是
  // 那份延后已经落盘。余量取 4s，明显大于正对照那 15s 上限内实际用到的时间：负断言等得太短，
  // 量到的是「还没来得及弹」而不是「不弹」。
  await armNudgeProbe(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settleUnlockedList(page);
  await dismissChecklist(page);
  await bumpPasswordChange(page);
  await page.waitForTimeout(4_000);

  expect(await readProbe(page), '延后只活到本次文档：用户点的「7 天」刷新一下就失效').toBe(false);
});

test('面板里选「不弹横幅」：改过没备被静音，从未备份照旧只给「本次不再提示」', async ({ optionsPage }) => {
  test.setTimeout(240_000);
  const page = optionsPage;
  await revealStaleNudge(page);

  const panel = await openBackupPanel(page);
  // 三档标签互不包含（每次改动 / 每周一次 / 不弹横幅），子串匹配不会串到别的选项
  await panel
    .locator('.el-radio-button__inner')
    .filter({ hasText: textOf('options.backupChip.cadenceOff') })
    .click();
  await expect(shell(page), '选了不弹横幅之后，眼前这条应当当场收掉').toBeHidden();

  // 同一份文档里再改一条：此刻还能挡住横幅的只有刚选的节奏
  await bumpPasswordChange(page);
  await expect(shell(page), '「不弹横幅」在本页没生效：改一条就又弹了').toBeHidden();

  // 节奏必须落盘：刷新之后重演「刚改过数据」，还是不该出声（序列同上一条用例）
  await armNudgeProbe(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settleUnlockedList(page);
  await dismissChecklist(page);
  await bumpPasswordChange(page);
  await page.waitForTimeout(4_000);
  expect(await readProbe(page), '「不弹横幅」只活到本次文档：下次打开管理页又开始追人').toBe(false);

  // 降噪的边界：抹掉备份记录 → 从未备份（critical），这一档不受节奏约束，且只允许关掉本次
  await page.evaluate(
    async keys => {
      await chrome.storage.local.remove([keys.backup, keys.change]);
    },
    { backup: STORAGE_KEYS.LAST_VERIFIED_BACKUP_AT, change: STORAGE_KEYS.LAST_PASSWORD_CHANGE_AT },
  );

  await expect(shell(page), '从未备份被节奏静音了：等于替用户放弃唯一的退路').toBeVisible({ timeout: 15_000 });
  await expect(snoozeButton(page), '从未备份这一档不该提供 7 天延后：它只允许关掉本次').toHaveCount(0);
  await expect(dismissButton(page), '从未备份仍应保留「本次不再提示」').toBeVisible();
});

test('延后会在面板里念出截止日，也能一步撤销；撤销只收静默、不换档', async ({ optionsPage }) => {
  test.setTimeout(240_000);
  const page = optionsPage;
  await revealStaleNudge(page);

  await snoozeButton(page).click();
  await expect(shell(page), '点了延后之后横幅应当退场').toBeHidden();

  const readout = (panel: Locator) => panel.locator('.backup-chip-panel__snoozed');
  const panel = await openBackupPanel(page);
  await expect(readout(panel), '延后与节奏共用同一个字段，面板却只高亮「每次改动」：静默期没人说出口').toBeVisible();
  // 只匹配日期形状，不断言具体某天：跨月边界上写死数字会偶发变红
  await expect(readout(panel)).toContainText(/\d{4}-\d{2}-\d{2}/);

  // 重启之后这行字必须在：它读的是落盘的 `snoozedUntil`，不是内存里那个刚点完就没了的标志
  await page.reload({ waitUntil: 'domcontentloaded' });
  await settleUnlockedList(page);
  await dismissChecklist(page);
  const reopened = await openBackupPanel(page);
  await expect(readout(reopened), '延后没落盘：重开管理页就没人记得用户点过什么').toBeVisible();

  // 正对照：延后仍在挡着横幅，所以下面「撤销之后横幅回来」才读得出含义（否则它本来就该在）
  await bumpPasswordChange(page);
  await expect(shell(page), '延后没挡住这一拍：撤销前后的差别就量不出来了').toBeHidden();

  await reopened.getByRole('button', { name: textOf('options.backupChip.snoozeResume') }).click();

  await expect(shell(page), '点了撤销延后之后横幅应当回来：那行字若不影响判据就只是个装饰').toBeVisible({
    timeout: 15_000,
  });
  await expect(readout(reopened), '撤销之后面板还在说安静中').toBeHidden();
  // 撤销的是延后，不是用户选的档：单选控件必须仍停在「每次改动」，不能被他没碰过的地方改掉
  await expect(
    reopened.locator('.el-radio-button.is-active .el-radio-button__inner'),
    '撤销延后顺带改了提醒节奏',
  ).toContainText(textOf('options.backupChip.cadenceStrict'));
});
