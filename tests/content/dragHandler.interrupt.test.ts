/** @vitest-environment jsdom */

/**
 * 拖拽中断回收测试（DragHandler）
 *
 * 回归背景：拖拽起跳（越过阈值）后，`startDrag` 会覆盖 `document.body` 的
 * overflow/userSelect/cursor 并把页内所有 iframe 的 pointer-events 置 none，
 * 仅在 `mouseup`/`touchend` 里解绑全局监听并还原。若拖拽过程中窗口失焦、
 * 切到后台、或触摸被取消（`blur` / `visibilitychange` / `touchcancel`），
 * 这些收尾不会执行——页面残留不可滚动、iframe 永久忽略鼠标、`mousemove` 泄漏。
 * 修复后：这三类中断统一收口到「结束拖拽」的同一清理路径。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DragHandler } from '@/entrypoints/content/floatingButtons/DragHandler';
import type { AnimationController } from '@/entrypoints/content/floatingButtons/AnimationController';

describe('DragHandler 拖拽中断回收', () => {
  let container: HTMLElement;
  let buttonGroup: HTMLElement;
  let dragButton: HTMLElement;
  let snapLeft: HTMLElement;
  let snapRight: HTMLElement;
  let iframe: HTMLIFrameElement;
  let handler: DragHandler;

  const stubAnimation = (): AnimationController =>
    ({
      setDragging: vi.fn(),
      updateDragPosition: vi.fn(),
      resetDragPosition: vi.fn(),
      expand: vi.fn(async () => undefined),
      snapToEdge: vi.fn(async () => undefined),
    }) as unknown as AnimationController;

  /** 从按钮上起拖并越过 10px 阈值，停在 (x, y)（不松手） */
  const dragInto = (x: number, y: number): void => {
    dragButton.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100, clientY: 100 }));
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
  };

  const flush = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };

  const originalVisibility = Object.getOwnPropertyDescriptor(document, 'visibilityState');

  beforeEach(() => {
    document.body.innerHTML = '';
    document.body.style.cssText = '';
    container = document.createElement('div');
    container.setAttribute('data-position', 'right');
    buttonGroup = document.createElement('div');
    dragButton = document.createElement('div');
    snapLeft = document.createElement('div');
    snapRight = document.createElement('div');
    container.append(buttonGroup, dragButton, snapLeft, snapRight);
    document.body.appendChild(container);

    iframe = document.createElement('iframe');
    document.body.appendChild(iframe);

    // 站点自己的内联样式：中断必须还原成这两值，而非清空成 ''
    document.body.style.overflow = 'auto';
    document.body.style.userSelect = 'text';
    iframe.style.pointerEvents = 'auto';

    handler = new DragHandler({
      container,
      buttonGroup,
      dragButton,
      animationController: stubAnimation(),
      snapPreviewLeft: snapLeft,
      snapPreviewRight: snapRight,
    });
  });

  afterEach(() => {
    handler.destroy();
    if (originalVisibility) Object.defineProperty(document, 'visibilityState', originalVisibility);
    document.body.innerHTML = '';
    document.body.style.cssText = '';
  });

  it('拖拽中窗口失焦（blur）：结束拖拽并还原 body 与 iframe，不残留锁滚动', async () => {
    dragInto(300, 300);
    expect(handler.isDragging()).toBe(true);

    window.dispatchEvent(new Event('blur'));
    await flush();

    expect({
      dragging: handler.isDragging(),
      overflow: document.body.style.overflow,
      userSelect: document.body.style.userSelect,
      iframe: iframe.style.pointerEvents,
    }).toEqual({ dragging: false, overflow: 'auto', userSelect: 'text', iframe: 'auto' });
  });

  it('拖拽中切到后台（visibilitychange → hidden）：同样收口', async () => {
    dragInto(300, 300);
    expect(handler.isDragging()).toBe(true);

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();

    expect({
      dragging: handler.isDragging(),
      overflow: document.body.style.overflow,
      iframe: iframe.style.pointerEvents,
    }).toEqual({ dragging: false, overflow: 'auto', iframe: 'auto' });
  });

  it('拖拽中触摸取消（touchcancel）：同样收口', async () => {
    dragInto(300, 300);
    expect(handler.isDragging()).toBe(true);

    document.dispatchEvent(new Event('touchcancel'));
    await flush();

    expect({
      dragging: handler.isDragging(),
      overflow: document.body.style.overflow,
      iframe: iframe.style.pointerEvents,
    }).toEqual({ dragging: false, overflow: 'auto', iframe: 'auto' });
  });

  it('中断后残留的 mousemove 不得重新锁住页面（监听确已解绑）', async () => {
    dragInto(300, 300);
    window.dispatchEvent(new Event('blur'));
    await flush();

    // 失焦后继续移动鼠标：若 mousemove 仍在监听，会重新置 isDragging / 覆盖 body
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 60, clientY: 60 }));

    expect({
      dragging: handler.isDragging(),
      overflow: document.body.style.overflow,
      iframe: iframe.style.pointerEvents,
    }).toEqual({ dragging: false, overflow: 'auto', iframe: 'auto' });
  });

  it('可见但未失焦（visibilityState 非 hidden）时不得误收口', async () => {
    dragInto(300, 300);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();

    expect(handler.isDragging()).toBe(true);
    // 清理，避免影响 afterEach
    window.dispatchEvent(new Event('blur'));
    await flush();
  });
});
