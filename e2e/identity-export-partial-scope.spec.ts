import type { Page } from '@playwright/test';
import { STORAGE_KEYS } from '../utils/storageKeys';
import { addIdentity, cards, openVaultFromHeader, vaultDialog } from './identityVaultDom';
import { expect, expectSuccessToastFor, readStoredConfig, test, verifyMasterPassword } from './harness';
import { templatedOf, textOf } from './i18n';

/**
 * 个人信息库「子集导出」的反馈闭环
 *
 * 勾选若干条再导出，落盘的是残缺 `.aphid`，按既有判据不算全库备齐，所以提醒不会清掉
 * （`markBackupDone` 只在作用域覆盖全库时调用）。这条本来是对的，坏在**它一声不吭**：
 * 文件真的下载了、toast 真的报「导出成功」，徽标和提醒条却纹丝不动——用户读到的是
 * 「我备了，它还在催」，正是「待备份提醒太频繁」里最炸的一种成因。
 *
 * 本用例钉三件事：
 * 1. 子集导出后出现的是**说清差额并给出路**的弹窗，而不是那句「导出成功」；
 * 2. 提醒确实没被撤（`LAST_IDENTITY_BACKUP_AT` 仍为空）——降噪不等于谎报备好了；
 * 3. 点「改为导出全部」会把动作真正接上：再验一次主密码、再落一份覆盖全库的文件，
 *    此时时间戳才写、提醒条才消失。选「知道了」则一切保持原样，不偷偷多导一份。
 */

/** 两条条目：只有全库 ≥2 条时「勾一条」才是真子集 */
const FIRST = { name: 'e2e-scope-a', phone: '13800000001' };
const SECOND = { name: 'e2e-scope-b', phone: '13800000002' };

/** 弹窗里的两条出口 */
const exportAllButton = (page: Page, total: number) =>
  page.locator('.el-message-box').getByRole('button', { name: templatedOf('identity.export.exportAll', { total }) });
const keepPartialButton = (page: Page) =>
  page.locator('.el-message-box').getByRole('button', { name: textOf('identity.export.keepPartial') });

/** 打开库、录两条、勾第一条——返回时导出作用域 = 1 / 2 */
async function seedTwoAndSelectOne(page: Page): Promise<void> {
  await openVaultFromHeader(page, true);
  await addIdentity(page, FIRST.name, FIRST.phone);
  await addIdentity(page, SECOND.name, SECOND.phone);
  await expect(cards(page)).toHaveCount(2);
  // 点 `.el-checkbox` 那颗 label，不点原始 input：EP 把 `.el-checkbox__original` 藏成不可见，
  // `check()` 会一直等可见而超时（口径同 offline-recovery.spec.ts 里那句注释）。
  const cardCheck = cards(page).first().locator('.identity-card__check');
  await cardCheck.click();
  await expect(cardCheck).toHaveClass(/is-checked/);
}

/** 点「导出备份」并过主密码复验，取回那一份 `.aphid` */
async function runExport(page: Page): Promise<string> {
  await vaultDialog(page)
    .locator('.identity-footer')
    .getByRole('button', { name: textOf('identity.export.action') })
    .click();
  const downloadPromise = page.waitForEvent('download');
  await verifyMasterPassword(page, 'identity.export.prompt');
  const download = await downloadPromise;
  return download.suggestedFilename();
}

test('子集导出把差额说清，但不撤提醒；选「知道了」就到此为止', async ({ optionsPage: page }) => {
  test.setTimeout(240_000);
  await seedTwoAndSelectOne(page);

  expect(await runExport(page)).toMatch(/\.aphid$/);

  // 说清差额：标题报的是「1 / 2」这组数，正文解释这条链路为什么不算数
  const box = page.locator('.el-message-box');
  await expect(box).toBeVisible();
  await expect(box.locator('.el-message-box__title')).toContainText(
    templatedOf('identity.export.partialTitle', { exported: 1, total: 2 }),
  );
  await expect(box).toContainText(textOf('identity.export.partialNote'));

  // 那句「导出成功」不再出现——子集导出配一句无条件成功就是本次要修的谎报。
  // 判据按文案过滤而不是数 `.el-message` 的条数：前面录条目时同门成功提示可能还活着
  // （口径见 harness 的 expectSuccessToastFor），而提示活 3s、弹窗与它几乎同帧出现，
  // 因此弹窗可见后再观察一小段就足够把「这一句没弹」钉住。
  const successToastAppeared = await page
    .getByRole('alert')
    .filter({ hasText: textOf('identity.export.success') })
    .waitFor({ state: 'visible', timeout: 2_000 })
    .then(() => true)
    .catch(() => false);
  expect(successToastAppeared, '子集导出仍然弹了「导出成功」').toBe(false);

  // 提醒没被撤：残缺备份不能替用户兜住整库，这是判据而不是文案
  expect(await readStoredConfig(page, STORAGE_KEYS.LAST_IDENTITY_BACKUP_AT)).toBeNull();
  await expect(vaultDialog(page).locator('.identity-reminder')).toBeVisible();

  await keepPartialButton(page).click();
  await expect(box).toBeHidden();
  expect(await readStoredConfig(page, STORAGE_KEYS.LAST_IDENTITY_BACKUP_AT)).toBeNull();
});

test('点「改为导出全部」把动作接上：再验一次主密码、时间戳落盘、提醒条退场', async ({ optionsPage: page }) => {
  test.setTimeout(300_000);
  await seedTwoAndSelectOne(page);

  await runExport(page);
  await exportAllButton(page, 2).click();

  // 复验不省：每一次导出都过一次主密码，这里等的是第二次复验弹窗
  await expectSuccessToastFor(page, 'identity.export.success', async () => {
    const downloadPromise = page.waitForEvent('download');
    await verifyMasterPassword(page, 'identity.export.prompt');
    await expect((await downloadPromise).suggestedFilename()).toMatch(/\.aphid$/);
  });

  const backupAt = await readStoredConfig(page, STORAGE_KEYS.LAST_IDENTITY_BACKUP_AT);
  expect(typeof backupAt, '覆盖全库的导出没落备份时间戳').toBe('number');
  await expect(vaultDialog(page).locator('.identity-reminder')).toHaveCount(0);
});
