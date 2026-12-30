import type { Locator, Page } from '@playwright/test';
import { createEntry, expect, footerPrimary, MASTER_PASSWORD, test } from './harness';
import { addIdentity, closeVault, openVaultFromHeader, vaultDialog, verifyDialog } from './identityVaultDom';
import { textOf } from './i18n';

/**
 * 备份徽标点开的两库面板（F1）
 *
 * 用户原话是「点击待备份不能选择是备份密码列表还是个人信息库」。`backupChipWiring.test.ts`
 * 已经钉住了分派形状（面板存在、出口按点的那一库走），但那些是源码文本断言，量不到只有真浏览器
 * 才暴露的三件事：
 *
 * 1. **浮层真的画得出来**。徽标在 `el-dropdown` 旁边、`el-popover` 的内容会被 teleport 到 body，
 *    管理页头部又有自己的堆叠上下文与窄屏重排——落点算错就是「点了没反应」这种最难报的 bug。
 * 2. **两行各说各的文件名**。`.aphid` 里含 `.aph` 这串前缀，所以断言必须锚在行末；一旦面板
 *    复用同一个 label，界面上两行按钮长得一样，用户又回到「不知道该点哪个」。
 * 3. **按下去真的走对应那条链路**。导 `.aph` 要出复验弹窗并落一个 `backup_*.aph` 下载，
 *    导 `.aphid` 要打开身份库（`.aphid` 只能在库内导出，面板不该为它解密任何东西）。
 *
 * 空库那一行不给按钮也是这条链路的反面：没有条目就没有可导出的东西，摆一颗按了没反应的按钮
 * 比少一颗按钮更糟。
 */

const chip = (page: Page): Locator => page.locator('.backup-chip');
const panel = (page: Page): Locator => page.locator('.backup-chip-panel');
const rowOf = (page: Page, labelKey: string): Locator =>
  panel(page)
    .locator('.backup-chip-panel__row')
    .filter({ hasText: textOf(labelKey) });

/** 面板只有一处出现，按行标签取那一条的动作按钮 */
const actionOf = (page: Page, labelKey: string): Locator => rowOf(page, labelKey).getByRole('button');

test.describe('备份徽标的两库面板', () => {
  test('空个人信息库那行说「无条目」，并且不给死按钮', async ({ optionsPage: page }) => {
    await createEntry(page, { username: 'chip-empty-id', password: 'Pw1!abcdef' });

    await expect(chip(page)).toBeVisible();
    await chip(page).click();
    await expect(panel(page)).toBeVisible();

    // 两行都在：顺序固定「密码库 → 个人信息库」，与徽标 tooltip 的两行同一读法
    await expect(panel(page).locator('.backup-chip-panel__row')).toHaveCount(2);

    await expect(rowOf(page, 'options.header.backupChipPasswordsLabel')).toContainText(
      textOf('options.header.backupChipNever'),
    );
    await expect(rowOf(page, 'options.header.backupChipIdentityLabel')).toContainText(
      textOf('options.header.backupChipEmpty'),
    );
    await expect(actionOf(page, 'options.header.backupChipPasswordsLabel')).toHaveCount(1);
    await expect(actionOf(page, 'options.header.backupChipIdentityLabel')).toHaveCount(0);
  });

  test('两行各自点名自己的文件，点了各走自己那条链路', async ({ optionsPage: page }) => {
    await createEntry(page, { username: 'chip-vault-a', password: 'Pw1!abcdef' });
    await openVaultFromHeader(page, true);
    await addIdentity(page, '_chip_id', '13800000001');
    await closeVault(page);

    await chip(page).click();
    await expect(panel(page)).toBeVisible();

    // 行末锚定：`.aphid` 含 `.aph` 前缀，宽松匹配会让「两行都写成 .aph」也读成绿
    await expect(actionOf(page, 'options.header.backupChipPasswordsLabel')).toHaveText(/\.aph$/);
    await expect(actionOf(page, 'options.header.backupChipIdentityLabel')).toHaveText(/\.aphid$/);

    // 第一行：走既有的 `.aph` 导出链路（复验 → 加密自检 → 落盘下载），面板先收起
    await actionOf(page, 'options.header.backupChipPasswordsLabel').click();
    await expect(panel(page)).toBeHidden();

    const verify = page.getByRole('dialog').filter({ hasText: textOf('options.backup.exportPrompt') });
    await expect(verify, '点密码库那一行没有把用户带到 .aph 导出').toBeVisible();
    await verify.getByPlaceholder(textOf('auth.verifyPasswordPlaceholder')).fill(MASTER_PASSWORD);
    const downloadPromise = page.waitForEvent('download');
    await footerPrimary(verify).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^backup_\d{8}_\d{6}\.aph$/);

    // 第二行：`.aphid` 只能在库内导出，所以它做的是「打开身份库」，不是当场解密导出
    await chip(page).click();
    await expect(panel(page)).toBeVisible();
    await actionOf(page, 'options.header.backupChipIdentityLabel').click();
    await expect(panel(page)).toBeHidden();
    await expect(vaultDialog(page)).toBeVisible();

    // 同一文档会话内第二次开库不再复验（`perSession`），上面那一步直接落到列表即为证据
    await expect(verifyDialog(page)).toBeHidden();
    await closeVault(page);
  });
});
