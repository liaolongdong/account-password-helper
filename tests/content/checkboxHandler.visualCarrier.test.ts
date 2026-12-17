/** @vitest-environment jsdom */

/**
 * 原生复选框「可视载体已勾选、input.checked 未同步」时不得误点（CheckboxHandler）
 *
 * 缺陷背景（微信公众平台登录页实测）：「记住账号」是 `<label class="frm_checkbox_label">`
 * 包着一枚移出视口的原生 input。页面从 `remember_acct` cookie 恢复勾选时只给 label 加
 * `selected`，不同步 input.checked。旧判定只读 checked，把已勾选读成未勾选并发出 click，
 * 页面的点击处理（切换 rememberCheck）随即把勾选翻回未勾选——填完账号密码后「记住账号」被取消。
 *
 * 修复后勾选态同时参考专属可视载体（关联 label / 直接父元素）上的勾选态 class 或 aria-checked。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CheckboxHandler } from '@/entrypoints/content/CheckboxHandler';

describe('CheckboxHandler 参考可视载体的勾选态', () => {
  let handler: CheckboxHandler;

  const makePasswordField = (): HTMLInputElement => {
    const pwd = document.createElement('input');
    pwd.type = 'password';
    document.body.appendChild(pwd);
    return pwd;
  };

  /**
   * 复刻公众平台「记住账号」：label 包着图标与原生 input，勾选外观只由 label 的 class 表达，
   * 点击（含从 input 冒泡上来的）切换 label 的 class，input.checked 交给浏览器默认动作
   * @param labelClass label 的初始 class
   */
  const makeStyledRemember = (labelClass: string): { label: HTMLLabelElement; input: HTMLInputElement } => {
    const label = document.createElement('label');
    label.className = labelClass;
    const icon = document.createElement('i');
    icon.className = 'icon_checkbox';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'frm_checkbox';
    label.append(icon, input, document.createTextNode('记住账号'));
    label.addEventListener('click', () => {
      label.classList.toggle('selected');
    });
    document.body.appendChild(label);
    return { label, input };
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useFakeTimers();
    handler = new CheckboxHandler();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('label 已呈勾选态而 input.checked 未同步：不点击，用户的「记住账号」保持勾选', () => {
    const { label, input } = makeStyledRemember('frm_checkbox_label selected');
    let clicks = 0;
    input.addEventListener('click', () => {
      clicks++;
    });

    handler.autoCheckNearestCheckbox([input], [makePasswordField()], []);
    vi.runAllTimers();

    expect(clicks).toBe(0);
    expect(label.classList.contains('selected')).toBe(true);
  });

  it('label 与 input 都未勾选：照常点击勾选（既有行为）', () => {
    const { label, input } = makeStyledRemember('frm_checkbox_label');

    handler.autoCheckNearestCheckbox([input], [makePasswordField()], []);
    vi.runAllTimers();

    expect(input.checked).toBe(true);
    expect(label.classList.contains('selected')).toBe(true);
  });

  it('组件库 is-checked 形态的父元素同样视为已勾选', () => {
    const wrapper = document.createElement('span');
    wrapper.className = 'el-checkbox__input is-checked';
    const input = document.createElement('input');
    input.type = 'checkbox';
    wrapper.appendChild(input);
    document.body.appendChild(wrapper);
    let clicks = 0;
    input.addEventListener('click', () => {
      clicks++;
    });

    handler.autoCheckNearestCheckbox([input], [makePasswordField()], []);
    vi.runAllTimers();

    expect(clicks).toBe(0);
  });

  it('「未勾选」语义的 class（un-checked）不被误读成已勾选', () => {
    const { input } = makeStyledRemember('frm_checkbox_label un-checked');

    handler.autoCheckNearestCheckbox([input], [makePasswordField()], []);
    vi.runAllTimers();

    expect(input.checked).toBe(true);
  });

  it('父元素还装着别的表单控件时不借用它的 class（整行/面板的 selected 与这枚复选框无关）', () => {
    const row = document.createElement('div');
    row.className = 'form-row selected';
    const other = document.createElement('input');
    other.type = 'text';
    const input = document.createElement('input');
    input.type = 'checkbox';
    row.append(other, input);
    document.body.appendChild(row);

    handler.autoCheckNearestCheckbox([input], [makePasswordField()], []);
    vi.runAllTimers();

    expect(input.checked).toBe(true);
  });
});
