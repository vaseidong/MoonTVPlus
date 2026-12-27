'use client';

import { Minus, Plus, RotateCcw, X } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import ProxyImage from '@/components/ProxyImage';
import { useModalBackHandler } from '@/hooks/useModalBackHandler';

interface ImageViewerProps {
  isOpen: boolean;
  onClose: () => void;
  imageUrl: string;
  alt?: string;
  disableContextMenu?: boolean;
}

interface ViewState {
  scale: number;
  x: number;
  y: number;
}

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
const INITIAL_VIEW: ViewState = { scale: 1, x: 0, y: 0 };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function touchDistance(a: Touch, b: Touch) {
  return Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
}

function touchMidpoint(a: Touch, b: Touch) {
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
  };
}

const ImageViewer: React.FC<ImageViewerProps> = ({
  isOpen,
  onClose,
  imageUrl,
  alt = '图片',
  disableContextMenu = false,
}) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [view, setView] = useState<ViewState>(INITIAL_VIEW);
  const [isInteracting, setIsInteracting] = useState(false);

  useModalBackHandler(isOpen, onClose);

  const stageRef = useRef<HTMLDivElement>(null);
  const imgWrapRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ViewState>(INITIAL_VIEW);
  const suppressClickUntilRef = useRef(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(
    null
  );
  const pinchRef = useRef<{
    distance: number;
    midX: number;
    midY: number;
    view: ViewState;
  } | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    view: ViewState;
    moved: boolean;
    pointerId?: number;
  } | null>(null);
  const mouseDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      mouseDragCleanupRef.current?.();
    };
  }, []);

  const commitView = useCallback((next: ViewState) => {
    viewRef.current = next;
    setView(next);
  }, []);

  const clampOffset = useCallback((x: number, y: number, scale: number) => {
    if (scale <= MIN_SCALE) return { x: 0, y: 0 };
    const wrap = imgWrapRef.current;
    const stage = stageRef.current;
    const baseW = wrap?.offsetWidth || 0;
    const baseH = wrap?.offsetHeight || 0;
    const stageW = stage?.clientWidth || window.innerWidth;
    const stageH = stage?.clientHeight || window.innerHeight;
    const maxX = Math.max(0, (baseW * scale - stageW) / 2);
    const maxY = Math.max(0, (baseH * scale - stageH) / 2);
    return {
      x: clamp(x, -maxX, maxX),
      y: clamp(y, -maxY, maxY),
    };
  }, []);

  const zoomAt = useCallback(
    (
      nextScaleRaw: number,
      focalX?: number,
      focalY?: number,
      allowOverzoom = false
    ) => {
      const prev = viewRef.current;
      const minBound = allowOverzoom ? 0.85 : MIN_SCALE;
      const maxBound = allowOverzoom ? MAX_SCALE * 1.15 : MAX_SCALE;
      const nextScale = clamp(nextScaleRaw, minBound, maxBound);

      if (!allowOverzoom && nextScale <= MIN_SCALE + 0.01) {
        commitView(INITIAL_VIEW);
        return;
      }

      const stage = stageRef.current;
      const rect = stage?.getBoundingClientRect();
      const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
      const fx = (focalX ?? centerX) - centerX;
      const fy = (focalY ?? centerY) - centerY;
      const ratio = nextScale / prev.scale;
      const rawX = fx - (fx - prev.x) * ratio;
      const rawY = fy - (fy - prev.y) * ratio;
      const clamped = clampOffset(rawX, rawY, Math.max(MIN_SCALE, nextScale));
      commitView({ scale: nextScale, x: clamped.x, y: clamped.y });
    },
    [clampOffset, commitView]
  );

  const resetView = useCallback(() => {
    setIsInteracting(false);
    commitView(INITIAL_VIEW);
  }, [commitView]);

  const toggleDoubleZoom = useCallback(
    (clientX: number, clientY: number) => {
      setIsInteracting(false);
      if (viewRef.current.scale > 1.05) {
        commitView(INITIAL_VIEW);
      } else {
        zoomAt(DOUBLE_TAP_SCALE, clientX, clientY);
      }
    },
    [commitView, zoomAt]
  );

  // 确保组件在客户端挂载后才渲染 Portal
  useEffect(() => {
    setMounted(true);
  }, []);

  // 打开或切换图片时重置缩放
  useEffect(() => {
    if (isOpen) {
      resetView();
      lastTapRef.current = null;
      pinchRef.current = null;
      dragRef.current = null;
    }
  }, [isOpen, imageUrl, resetView]);

  // 控制动画状态
  useEffect(() => {
    let animationId: number;
    let timer: NodeJS.Timeout;

    if (isOpen) {
      setIsVisible(true);
      animationId = requestAnimationFrame(() => {
        animationId = requestAnimationFrame(() => {
          setIsAnimating(true);
        });
      });
    } else {
      setIsAnimating(false);
      timer = setTimeout(() => {
        setIsVisible(false);
      }, 200);
    }

    return () => {
      if (animationId) {
        cancelAnimationFrame(animationId);
      }
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [isOpen]);

  // 阻止背景滚动
  useEffect(() => {
    if (isVisible) {
      const body = document.body;
      if (body.style.position === 'fixed') return;

      const scrollY = window.scrollY;
      const scrollX = window.scrollX;
      const html = document.documentElement;

      const scrollBarWidth = window.innerWidth - html.clientWidth;

      const originalBodyStyle = {
        position: body.style.position,
        top: body.style.top,
        left: body.style.left,
        right: body.style.right,
        width: body.style.width,
        paddingRight: body.style.paddingRight,
        overflow: body.style.overflow,
      };

      body.style.position = 'fixed';
      body.style.top = `-${scrollY}px`;
      body.style.left = `-${scrollX}px`;
      body.style.right = '0';
      body.style.width = '100%';
      body.style.overflow = 'hidden';
      body.style.paddingRight = `${scrollBarWidth}px`;

      return () => {
        body.style.position = originalBodyStyle.position;
        body.style.top = originalBodyStyle.top;
        body.style.left = originalBodyStyle.left;
        body.style.right = originalBodyStyle.right;
        body.style.width = originalBodyStyle.width;
        body.style.paddingRight = originalBodyStyle.paddingRight;
        body.style.overflow = originalBodyStyle.overflow;

        window.scrollTo(scrollX, scrollY);
        requestAnimationFrame(() => {
          window.scrollTo(scrollX, scrollY);
        });
      };
    }
  }, [isVisible]);

  // 窗口尺寸或横竖屏变化时重新校正平移边界
  useEffect(() => {
    if (!isVisible) return;
    const onResize = () => {
      const current = viewRef.current;
      if (current.scale <= MIN_SCALE) return;
      const clamped = clampOffset(current.x, current.y, current.scale);
      if (clamped.x !== current.x || clamped.y !== current.y) {
        commitView({ ...current, ...clamped });
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isVisible, clampOffset, commitView]);

  // ESC 与缩放快捷键
  useEffect(() => {
    if (!isVisible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        e.stopPropagation();
        setIsInteracting(false);
        zoomAt(viewRef.current.scale * 1.35);
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        e.stopPropagation();
        setIsInteracting(false);
        zoomAt(viewRef.current.scale / 1.35);
      } else if (e.key === '0') {
        e.preventDefault();
        e.stopPropagation();
        resetView();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isVisible, onClose, resetView, zoomAt]);

  // 触控双指缩放、放大后单指拖移、双击缩放与滚轮缩放（非 passive 防止系统手势抢占）
  useEffect(() => {
    if (!isVisible) return;
    const stage = stageRef.current;
    if (!stage) return;

    const isControlTarget = (target: EventTarget | null) =>
      target instanceof Element &&
      Boolean(target.closest('[data-viewer-control]'));

    const onTouchStart = (e: TouchEvent) => {
      if (isControlTarget(e.target)) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        const [a, b] = [e.touches[0], e.touches[1]];
        const mid = touchMidpoint(a, b);
        pinchRef.current = {
          distance: Math.max(10, touchDistance(a, b)),
          midX: mid.x,
          midY: mid.y,
          view: { ...viewRef.current },
        };
        dragRef.current = null;
        lastTapRef.current = null;
        suppressClickUntilRef.current = Date.now() + 450;
        setIsInteracting(true);
        return;
      }

      if (e.touches.length === 1) {
        const touch = e.touches[0];
        pinchRef.current = null;
        dragRef.current = {
          startX: touch.clientX,
          startY: touch.clientY,
          view: { ...viewRef.current },
          moved: false,
        };
        if (viewRef.current.scale > MIN_SCALE) {
          setIsInteracting(true);
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (isControlTarget(e.target)) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        const [a, b] = [e.touches[0], e.touches[1]];
        const mid = touchMidpoint(a, b);
        const dist = Math.max(10, touchDistance(a, b));

        if (!pinchRef.current) {
          pinchRef.current = {
            distance: dist,
            midX: mid.x,
            midY: mid.y,
            view: { ...viewRef.current },
          };
          setIsInteracting(true);
        }

        const start = pinchRef.current;
        const nextScale = clamp(
          start.view.scale * (dist / start.distance),
          0.85,
          MAX_SCALE * 1.15
        );
        const rect = stage.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const startFx = start.midX - centerX;
        const startFy = start.midY - centerY;
        const currFx = mid.x - centerX;
        const currFy = mid.y - centerY;
        const ratio = nextScale / start.view.scale;
        const rawX = currFx - (startFx - start.view.x) * ratio;
        const rawY = currFy - (startFy - start.view.y) * ratio;
        const clamped = clampOffset(
          rawX,
          rawY,
          Math.max(MIN_SCALE, nextScale)
        );
        commitView({ scale: nextScale, x: clamped.x, y: clamped.y });
        suppressClickUntilRef.current = Date.now() + 450;
        return;
      }

      if (e.touches.length === 1 && dragRef.current) {
        const touch = e.touches[0];
        const dx = touch.clientX - dragRef.current.startX;
        const dy = touch.clientY - dragRef.current.startY;
        if (!dragRef.current.moved && Math.hypot(dx, dy) > 6) {
          dragRef.current.moved = true;
        }
        if (viewRef.current.scale > MIN_SCALE) {
          e.preventDefault();
          const clamped = clampOffset(
            dragRef.current.view.x + dx,
            dragRef.current.view.y + dy,
            viewRef.current.scale
          );
          commitView({
            scale: viewRef.current.scale,
            x: clamped.x,
            y: clamped.y,
          });
          if (dragRef.current.moved) {
            suppressClickUntilRef.current = Date.now() + 350;
          }
        } else if (dragRef.current.moved) {
          e.preventDefault();
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (isControlTarget(e.target)) return;

      // 从双指退回单指时重新定锚，避免松开一指瞬间画面跳动
      if (e.touches.length === 1 && pinchRef.current) {
        const remaining = e.touches[0];
        pinchRef.current = null;
        const settledScale = clamp(viewRef.current.scale, MIN_SCALE, MAX_SCALE);
        const clamped = clampOffset(
          viewRef.current.x,
          viewRef.current.y,
          settledScale
        );
        const settled =
          settledScale <= MIN_SCALE + 0.01
            ? INITIAL_VIEW
            : { scale: settledScale, x: clamped.x, y: clamped.y };
        commitView(settled);
        dragRef.current = {
          startX: remaining.clientX,
          startY: remaining.clientY,
          view: settled,
          moved: true,
        };
        suppressClickUntilRef.current = Date.now() + 450;
        return;
      }

      if (e.touches.length === 0) {
        const wasPinching = Boolean(pinchRef.current);
        const drag = dragRef.current;
        pinchRef.current = null;
        dragRef.current = null;
        setIsInteracting(false);

        const curr = viewRef.current;
        if (curr.scale < MIN_SCALE + 0.02) {
          commitView(INITIAL_VIEW);
        } else if (curr.scale > MAX_SCALE) {
          const clamped = clampOffset(curr.x, curr.y, MAX_SCALE);
          commitView({ scale: MAX_SCALE, x: clamped.x, y: clamped.y });
        }

        if (wasPinching || drag?.moved) {
          suppressClickUntilRef.current = Date.now() + 350;
          lastTapRef.current = null;
          return;
        }

        // 双击图片区域切换缩放（点黑边不拦截，保留单击黑边立即关闭）
        const target = e.target;
        const tappedImage =
          target instanceof Node && Boolean(imgWrapRef.current?.contains(target));
        if (tappedImage && e.changedTouches.length === 1) {
          const touch = e.changedTouches[0];
          const now = Date.now();
          const prevTap = lastTapRef.current;
          if (
            prevTap &&
            now - prevTap.time < 280 &&
            Math.hypot(touch.clientX - prevTap.x, touch.clientY - prevTap.y) <
              36
          ) {
            lastTapRef.current = null;
            suppressClickUntilRef.current = now + 350;
            toggleDoubleZoom(touch.clientX, touch.clientY);
          } else {
            lastTapRef.current = {
              time: now,
              x: touch.clientX,
              y: touch.clientY,
            };
          }
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsInteracting(false);
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022));
      zoomAt(viewRef.current.scale * factor, e.clientX, e.clientY);
    };

    stage.addEventListener('touchstart', onTouchStart, { passive: false });
    stage.addEventListener('touchmove', onTouchMove, { passive: false });
    stage.addEventListener('touchend', onTouchEnd, { passive: false });
    stage.addEventListener('touchcancel', onTouchEnd, { passive: false });
    stage.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      stage.removeEventListener('touchstart', onTouchStart);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.removeEventListener('touchend', onTouchEnd);
      stage.removeEventListener('touchcancel', onTouchEnd);
      stage.removeEventListener('wheel', onWheel);
    };
  }, [isVisible, clampOffset, commitView, toggleDoubleZoom, zoomAt]);

  if (!isVisible || !mounted) return null;

  const isZoomed = view.scale > 1.01;
  const scalePercent = Math.round(view.scale * 100);

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() < suppressClickUntilRef.current) return;
    if (
      e.target instanceof Element &&
      e.target.closest('[data-viewer-control]')
    ) {
      return;
    }
    if (
      e.target instanceof Node &&
      imgWrapRef.current?.contains(e.target)
    ) {
      return;
    }
    onClose();
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || viewRef.current.scale <= MIN_SCALE) return;
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      view: { ...viewRef.current },
      moved: false,
    };
    setIsInteracting(true);

    const onMouseMove = (moveEvent: MouseEvent) => {
      if (!dragRef.current) return;
      const dx = moveEvent.clientX - dragRef.current.startX;
      const dy = moveEvent.clientY - dragRef.current.startY;
      if (!dragRef.current.moved && Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true;
      }
      const clamped = clampOffset(
        dragRef.current.view.x + dx,
        dragRef.current.view.y + dy,
        viewRef.current.scale
      );
      commitView({
        scale: viewRef.current.scale,
        x: clamped.x,
        y: clamped.y,
      });
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (mouseDragCleanupRef.current === cleanup) {
        mouseDragCleanupRef.current = null;
      }
    };

    const onMouseUp = () => {
      if (dragRef.current?.moved) {
        suppressClickUntilRef.current = Date.now() + 250;
      }
      dragRef.current = null;
      setIsInteracting(false);
      cleanup();
    };

    mouseDragCleanupRef.current?.();
    mouseDragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const content = (
    <div
      ref={stageRef}
      className="fixed inset-0 z-[10000] flex items-center justify-center p-0 sm:p-4 overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      style={{ touchAction: 'none' }}
      onClick={handleStageClick}
      onContextMenu={
        disableContextMenu ? (e) => e.preventDefault() : undefined
      }
    >
      {/* 背景遮罩 */}
      <div
        className={`absolute inset-0 bg-black/85 transition-opacity duration-200 ease-out pointer-events-none ${
          isAnimating ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          backdropFilter: 'blur(4px)',
          willChange: 'opacity',
        }}
      />

      {/* 关闭按钮 */}
      <button
        type="button"
        data-viewer-control
        onClick={onClose}
        className="absolute right-4 z-20 p-2 rounded-full bg-black/55 hover:bg-black/75 transition-colors duration-150"
        style={{ top: 'calc(1rem + env(safe-area-inset-top))' }}
        aria-label="关闭"
      >
        <X size={24} className="text-white" />
      </button>

      {/* 图片容器 */}
      <div
        ref={imgWrapRef}
        className="relative z-10 max-w-[100vw] max-h-[100vh] sm:max-w-[90vw] sm:max-h-[90vh]"
        style={{
          willChange: 'transform, opacity',
          backfaceVisibility: 'hidden',
          transformOrigin: 'center center',
          transform: isAnimating
            ? `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`
            : 'translate3d(0, 0, 0) scale(0.95)',
          opacity: isAnimating ? 1 : 0,
          transition: isInteracting
            ? 'none'
            : 'transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.2s ease-out',
          cursor: isZoomed ? (isInteracting ? 'grabbing' : 'grab') : 'zoom-in',
        }}
        onMouseDown={handleMouseDown}
        onDoubleClick={(e) => {
          e.stopPropagation();
          toggleDoubleZoom(e.clientX, e.clientY);
        }}
      >
        <ProxyImage
          originalSrc={imageUrl}
          alt={alt}
          referrerPolicy="no-referrer"
          draggable={false}
          className="block object-contain max-w-[100vw] max-h-[100vh] sm:max-w-[90vw] sm:max-h-[90vh] w-auto h-auto select-none"
          style={{
            maxWidth: '100vw',
            maxHeight: '100vh',
            WebkitTouchCallout: disableContextMenu ? 'none' : undefined,
          }}
          loading="eager"
        />
      </div>

      {/* 底部缩放控制条：放大时所有端显示，未放大时仅桌面端显示，避免手机端遮挡画面 */}
      <div
        data-viewer-control
        className={`absolute left-1/2 -translate-x-1/2 z-20 items-center gap-1 rounded-full bg-black/65 border border-white/15 px-2 py-1 text-xs text-white backdrop-blur-md transition-opacity duration-150 ${
          isZoomed ? 'flex' : 'hidden sm:flex'
        }`}
        style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          data-viewer-control
          aria-label="缩小"
          disabled={view.scale <= MIN_SCALE + 0.01}
          onClick={() => {
            setIsInteracting(false);
            zoomAt(viewRef.current.scale / 1.35);
          }}
          className="p-1.5 rounded-full hover:bg-white/15 disabled:opacity-40 transition-colors"
        >
          <Minus size={15} />
        </button>
        <button
          type="button"
          data-viewer-control
          aria-label="还原缩放"
          disabled={!isZoomed}
          onClick={resetView}
          className="min-w-[54px] px-2 py-1 rounded-full hover:bg-white/15 disabled:opacity-80 tabular-nums font-medium transition-colors inline-flex items-center justify-center gap-1"
        >
          {scalePercent}%
          {isZoomed && <RotateCcw size={12} aria-hidden="true" />}
        </button>
        <button
          type="button"
          data-viewer-control
          aria-label="放大"
          disabled={view.scale >= MAX_SCALE - 0.01}
          onClick={() => {
            setIsInteracting(false);
            zoomAt(viewRef.current.scale * 1.35);
          }}
          className="p-1.5 rounded-full hover:bg-white/15 disabled:opacity-40 transition-colors"
        >
          <Plus size={15} />
        </button>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};

export default ImageViewer;
