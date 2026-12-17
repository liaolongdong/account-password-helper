/** @vitest-environment jsdom */
/**
 * 钥匙触发图标对密码显隐眼睛按钮的避让落位
 *
 * 缺陷背景：可视字段盒只比 input 宽十几像素时（微信公众平台登录页一类），眼睛按钮锚到字段盒右缘，
 * 却仍有一截压在 input 内。旧契约只传布尔「是否锚定 input 右缘」，这一档被当成「不用让」，
 * 钥匙落在 6px 偏移处，与眼睛重叠半枚图标。新契约传眼睛压进 input 的实际宽度，
 * 钥匙右缘贴住眼睛左缘；压得比基础偏移还浅时维持基础偏移。
 *
 * 图标宿主是 closed Shadow DOM，经 `attachShadow` 桩取回 root；jsdom 无布局，
 * 输入框矩形桩成视口内的固定值，钥匙 left = input.right - 22 - 偏移。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InlineFillDropdown } from '@/entrypoints/content/inlineDropdown/InlineFillDropdown';

/** 输入框右缘（视口坐标） */
const INPUT_RIGHT = 400;

/** 钥匙图标边长（与 InlineFillDropdown 的 positionTrigger 一致） */
const TRIGGER_SIZE = 22;

const inputRect = (): DOMRect =>
  ({
    x: 100,
    y: 100,
    left: 100,
    top: 100,
    right: INPUT_RIGHT,
    bottom: 136,
    width: INPUT_RIGHT - 100,
    height: 36,
    toJSON: () => ({}),
  }) as DOMRect;

describe('InlineFillDropdown 钥匙图标对眼睛按钮的避让', () => {
  let dropdown: InlineFillDropdown;
  let input: HTMLInputElement;
  let root: ShadowRoot | null;

  /** 钥匙图标右缘距输入框右缘的距离（px） */
  const triggerRightGap = (): number => {
    const trigger = root?.querySelector<HTMLElement>('.aph-trigger');
    if (!trigger) throw new Error('测试前置失败：钥匙图标未创建');
    return INPUT_RIGHT - (parseFloat(trigger.style.left) + TRIGGER_SIZE);
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    root = null;
    const originalAttachShadow = Element.prototype.attachShadow;
    vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init: ShadowRootInit) {
      const created = originalAttachShadow.call(this, init);
      root = created;
      return created;
    });
    vi.spyOn(HTMLInputElement.prototype, 'getBoundingClientRect').mockImplementation(inputRect);
    input = document.createElement('input');
    document.body.appendChild(input);
    dropdown = new InlineFillDropdown();
  });

  afterEach(() => {
    dropdown.destroy();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('无眼睛按钮：维持 6px 基础偏移', () => {
    dropdown.showTriggerFor(input);
    expect(triggerRightGap()).toBe(6);
  });

  it('眼睛整枚压在 input 内：让出整枚按钮的 28px', () => {
    dropdown.showTriggerFor(input, { eyeToggleReserve: 28 });
    expect(triggerRightGap()).toBe(28);
  });

  it('眼睛只压进 input 一截：按实际宽度让位，钥匙右缘贴住眼睛左缘', () => {
    dropdown.showTriggerFor(input, { eyeToggleReserve: 16 });
    expect(triggerRightGap()).toBe(16);
  });

  it('眼睛压进的宽度小于基础偏移：维持基础偏移，不贴到字段边框上', () => {
    dropdown.showTriggerFor(input, { eyeToggleReserve: 3 });
    expect(triggerRightGap()).toBe(6);
  });

  it('切到无眼睛的字段：偏移回落到基础值，不沿用上一字段的避让', () => {
    dropdown.showTriggerFor(input, { eyeToggleReserve: 28 });
    const other = document.createElement('input');
    document.body.appendChild(other);
    dropdown.showTriggerFor(other);
    expect(triggerRightGap()).toBe(6);
  });
});
