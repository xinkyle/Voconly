import { useEffect, useCallback, useState, useRef } from 'react';
import type { Scene } from '../types';
import { createLogger } from '../services/log';
import { mapRawCodeToKeyName, formatShortcut } from '../utils/keyboard';

// 创建日志记录器
const log = createLogger('Shortcut');

// 双击检测时间窗口 (ms)
const DOUBLE_TAP_WINDOW_MS = 300;

// 长按检测阈值 (ms)
const LONG_PRESS_THRESHOLD_MS = 300;

interface UseShortcutOptions {
  onShortcutTriggered?: (sceneId: string, skipLlm: boolean) => void;
  /** 当前是否正在录音（用于双击检测逻辑） */
  isRecording?: boolean;
  /** 长按松开时停止录音的回调 */
  onStopRecording?: () => void;
}

// Registration result for fallback handling
interface RegistrationResult {
  success: boolean;
  error?: string;
  errorType?: 'unsupported' | 'occupied' | 'unknown';
}

interface UseShortcutReturn {
  registerShortcut: (shortcut: string, sceneId: string) => Promise<void>;
  registerShortcutWithResult: (shortcut: string, sceneId: string) => Promise<RegistrationResult>;
  unregisterShortcut: (shortcut: string) => Promise<void>;
  unregisterAllShortcuts: () => Promise<void>;
  registeredShortcuts: string[];
  isLoading: boolean;
  error: string | null;
  checkConflict: (shortcut: string) => string | null;
  setPaused: (paused: boolean) => void;
  clearKeyPressedState: () => void;
}

// keyhook 事件 payload 类型
interface KeyEventPayload {
  keycode: string;
  rawCode: number;
  eventType: string;
}

// 解析快捷键字符串为键名数组
// 例如: "F1" -> ["F1"], "Ctrl+Shift+A" -> ["Ctrl", "Shift", "A"]
function parseShortcutKeys(shortcut: string): string[] {
  if (!shortcut || shortcut.trim() === '') {
    return [];
  }

  // 处理 "+" 分隔的组合键
  const keys = shortcut.split('+').map(k => k.trim()).filter(k => k);

  // 规范化键名
  return keys.map(key => normalizeKeyName(key));
}

// 规范化键名（统一格式）
// 将用户输入的快捷键转换为 keyhook 返回的标准格式
// macOS 使用 Option/Cmd，Windows 使用 Alt/Windows，保持平台一致性
function normalizeKeyName(key: string): string {
  // 处理修饰键的不同写法 -> keyhook 标准格式
  const modifierMap: Record<string, string> = {
    'ctrl': 'Ctrl',
    'leftctrl': 'LeftCtrl',
    'rightctrl': 'RightCtrl',
    // Windows 平台
    'alt': 'Alt',
    'leftalt': 'LeftAlt',
    'rightalt': 'RightAlt',
    'win': 'Windows',
    'leftwin': 'LeftWindows',
    'rightwin': 'RightWindows',
    // macOS 平台
    'option': 'Option',
    'leftoption': 'LeftOption',
    'rightoption': 'RightOption',
    'cmd': 'Cmd',
    'leftcmd': 'LeftCmd',
    'rightcmd': 'RightCmd',
    'shift': 'Shift',
    'leftshift': 'LeftShift',
    'rightshift': 'RightShift',
    // 菜单键（右键菜单键）
    'apps': 'Apps',
    'contextmenu': 'Apps',
    'menu': 'Apps',
  };

  const lowerKey = key.toLowerCase();
  if (modifierMap[lowerKey]) {
    return modifierMap[lowerKey];
  }

  // 功能键保持原样 (F1-F24)
  if (/^F\d+$/i.test(key)) {
    return key.toUpperCase();
  }

  // 单个字母 -> KeyA 格式（与 keyhook 返回的格式匹配）
  if (/^[a-zA-Z]$/.test(key)) {
    return 'Key' + key.toUpperCase();
  }

  // 单个数字 -> Digit0 格式
  if (/^\d$/.test(key)) {
    return 'Digit' + key;
  }

  // 标点符号 -> keyhook 标准格式
  const symbolMap: Record<string, string> = {
    ';': 'Semicolon',
    '=': 'Equal',
    ',': 'Comma',
    '-': 'Minus',
    '.': 'Period',
    '/': 'Slash',
    '`': 'Backquote',
    '[': 'BracketLeft',
    '\\': 'Backslash',
    ']': 'BracketRight',
    "'": 'Quote',
  };
  if (symbolMap[key]) {
    return symbolMap[key];
  }

  // 特殊键保持原样
  return key;
}

// 将 DOM 键盘事件转换为 keyhook 格式的键名（平台相关）
function convertDomEventToKeyName(e: KeyboardEvent, isMac: boolean): string | null {
  // 处理修饰键（根据平台映射）
  if (e.code === 'ControlLeft') return 'LeftCtrl';
  if (e.code === 'ControlRight') return 'RightCtrl';

  // Alt 键：macOS 上对应 Option
  if (e.code === 'AltLeft') {
    return isMac ? 'LeftOption' : 'LeftAlt';
  }
  if (e.code === 'AltRight') {
    return isMac ? 'RightOption' : 'RightAlt';
  }

  if (e.code === 'ShiftLeft') return 'LeftShift';
  if (e.code === 'ShiftRight') return 'RightShift';

  // Meta 键：macOS 上对应 Cmd
  if (e.code === 'MetaLeft') {
    return isMac ? 'LeftCmd' : 'LeftWindows';
  }
  if (e.code === 'MetaRight') {
    return isMac ? 'RightCmd' : 'RightWindows';
  }

  // 菜单键（右键菜单键 / Apps）
  if (e.code === 'ContextMenu' || e.key === 'ContextMenu') {
    return 'Apps';
  }

  // 功能键
  if (/^F\d+$/.test(e.code)) {
    return e.code;
  }

  // 字母键 - e.code 已经是 KeyA 格式
  if (/^Key[A-Z]$/.test(e.code)) {
    return e.code;
  }

  // 数字键 - e.code 已经是 Digit0 格式
  if (/^Digit\d$/.test(e.code)) {
    return e.code;
  }

  // 其他键，直接使用 e.code
  // 但过滤掉一些不需要的键
  const ignoredKeys = ['CapsLock', 'NumLock', 'ScrollLock', 'Escape'];
  if (ignoredKeys.includes(e.code)) {
    return null;
  }

  return e.code;
}

/**
 * Hook for managing global shortcuts using keyhook plugin
 *
 * 工作原理：
 * 1. 使用 keyhook 插件监听全局键盘事件
 * 2. 前端维护 pressedKeys 状态，检测快捷键组合
 * 3. 支持双击检测：300ms 内按两次跳过 LLM
 */
export function useShortcut(options: UseShortcutOptions = {}): UseShortcutReturn {
  const blockRuleQueueRef = useRef<Promise<void>>(Promise.resolve());
  const { onShortcutTriggered, isRecording: externalIsRecording, onStopRecording } = options;
  const [registeredShortcuts, setRegisteredShortcuts] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 使用 ref 存储同步访问的状态
  const registeredShortcutsRef = useRef<string[]>([]);
  const shortcutToSceneRef = useRef<Map<string, string>>(new Map());
  const sceneToShortcutRef = useRef<Map<string, string>>(new Map());

  // 按键状态机
  const pressedKeysRef = useRef<Set<string>>(new Set());

  // 【修复】相关键集合：只记录出现在用户配置的快捷键中的键
  // 这样可以避免记录无关的按键（如 Win+D 中的 Win 和 D），防止系统快捷键干扰
  const relevantKeysRef = useRef<Set<string>>(new Set());

  // 暂停状态（编辑快捷键时暂停全局快捷键监听）
  const isPausedRef = useRef<boolean>(false);

  // 暂停恢复定时器
  const pauseResumeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 双击检测状态
  const pendingTriggerRef = useRef<Map<string, { timestamp: number; timerId: number | null }>>(new Map());

  // 最近触发的场景（防止双击后定时器再次触发）
  const recentlyTriggeredRef = useRef<Map<string, number>>(new Map());

  // 【组合键优先】待定的单键触发队列
  // 当单键快捷键可能是组合键前缀时，等待 100ms 确认
  const pendingSingleKeyRef = useRef<{
    sceneId: string;
    shortcut: string;
    timerId: number;
  } | null>(null);

  // 平台检测
  const isMacRef = useRef<boolean>(false);

  // keyhook 监听器取消函数
  const unlistenKeyhookRef = useRef<(() => void) | null>(null);

  // 外部录音状态的 ref（用于实时访问）
  const externalIsRecordingRef = useRef(externalIsRecording);
  externalIsRecordingRef.current = externalIsRecording;

  // 回调 ref
  const onShortcutTriggeredRef = useRef(onShortcutTriggered);
  onShortcutTriggeredRef.current = onShortcutTriggered;

  // 停止录音回调 ref
  const onStopRecordingRef = useRef(onStopRecording);
  onStopRecordingRef.current = onStopRecording;

  // 【长按录音】长按检测相关状态
  // 长按定时器
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 是否处于长按模式
  const isLongPressRef = useRef<boolean>(false);
  // 当前按下并匹配的快捷键场景ID（用于松开时判断）
  const pressedShortcutSceneRef = useRef<string | null>(null);

  // 检查快捷键冲突
  const checkConflict = useCallback((shortcut: string): string | null => {
    if (registeredShortcutsRef.current.includes(shortcut)) {
      const conflictingScene = shortcutToSceneRef.current.get(shortcut);
      const displayShortcut = formatShortcut(shortcut);
      return conflictingScene
        ? `快捷键 "${displayShortcut}" 已绑定到场景 "${conflictingScene}"`
        : `快捷键 "${displayShortcut}" 已被使用`;
    }
    return null;
  }, []);

  // 【修复】更新相关键集合
  // 从所有已注册的快捷键中提取出所有相关键
  const updateRelevantKeys = useCallback(() => {
    const relevantKeys = new Set<string>();
    for (const shortcut of shortcutToSceneRef.current.keys()) {
      const keys = parseShortcutKeys(shortcut);
      keys.forEach(key => relevantKeys.add(key));
    }
    relevantKeysRef.current = relevantKeys;
    log.debug(`[updateRelevantKeys] 更新相关键集合: ${Array.from(relevantKeys).join(', ') || '(空)'}`);
  }, []);

  // 触发快捷键回调
  const triggerShortcut = useCallback((sceneId: string, skipLlm: boolean) => {
    log.debug(`触发快捷键回调: sceneId=${sceneId}, skipLlm=${skipLlm}`);
    if (onShortcutTriggeredRef.current) {
      onShortcutTriggeredRef.current(sceneId, skipLlm);
    }
  }, []);

  // 【组合键优先】检查一个快捷键是否是其他组合键的前缀
  // 例如: "RightAlt" 是 "RightAlt+." 和 "RightAlt+/" 的前缀
  const isPrefixOfOtherShortcut = useCallback((shortcut: string): boolean => {
    const keys = parseShortcutKeys(shortcut);
    // 只有单键才需要检查
    if (keys.length !== 1) return false;

    const singleKey = keys[0];
    // 遍历所有已注册的快捷键
    for (const [registeredShortcut] of shortcutToSceneRef.current.entries()) {
      if (registeredShortcut === shortcut) continue; // 跳过自己
      const registeredKeys = parseShortcutKeys(registeredShortcut);
      // 如果其他快捷键的第一个键是这个单键，说明它是前缀
      if (registeredKeys.length > 1 && registeredKeys[0] === singleKey) {
        log.debug(`[组合键优先] ${shortcut} 是 ${registeredShortcut} 的前缀`);
        return true;
      }
    }
    return false;
  }, []);

  // 【组合键优先】取消待定的单键触发
  const cancelPendingSingleKey = useCallback(() => {
    if (pendingSingleKeyRef.current) {
      clearTimeout(pendingSingleKeyRef.current.timerId);
      log.debug(`[组合键优先] 取消待定的单键: ${pendingSingleKeyRef.current.shortcut}`);
      pendingSingleKeyRef.current = null;
    }
  }, []);

  // 清空按键状态（焦点丢失时调用）
  const clearKeyPressedState = useCallback(() => {
    pressedKeysRef.current.clear();
    log.debug('按键状态已清空（焦点丢失或窗口隐藏）');
  }, []);

  // 处理快捷键匹配
  const handleShortcutMatch = useCallback((sceneId: string, shortcut: string) => {
    const now = Date.now();
    const pressedKeys = pressedKeysRef.current;
    const expectedKeys = parseShortcutKeys(shortcut);

    // 检查最近是否触发过（防止按键按住时重复触发）
    const recentlyTriggered = recentlyTriggeredRef.current.get(sceneId);
    if (recentlyTriggered && now - recentlyTriggered < 500) {
      log.debug(`快捷键最近触发过，忽略: sceneId=${sceneId}`);
      return;
    }

    // 【修复】检查是否精确匹配快捷键（没有额外的键被按下）
    // 如果当前还按下了其他键，说明这是组合键的一部分，不应触发双击检测
    const extraKeys = Array.from(pressedKeys).filter(key => !expectedKeys.includes(key));
    if (extraKeys.length > 0) {
      log.debug(`组合键不精确匹配，有额外键按下: ${extraKeys.join('+')}，忽略此触发`);
      return;
    }

    // 检查是否正在录音（使用外部状态）
    const isCurrentlyRecording = externalIsRecordingRef.current;
    log.info(`[Shortcut] 🎹 handleShortcutMatch: sceneId=${sceneId}, isCurrentlyRecording=${isCurrentlyRecording}`);
    console.log(`[Shortcut] handleShortcutMatch at ${now}: isRecording=${isCurrentlyRecording}`);

    if (!isCurrentlyRecording) {
      // 【长按录音】不在录音时按下快捷键：
      // 1. 记录按下的场景ID
      // 2. 启动长按定时器
      // 3. 如果 300ms 内松开，由 handleKeyEvent 的 up 事件处理短按逻辑
      // 4. 如果 300ms 后未松开，进入长按模式并开始录音

      // 记录按下的场景ID
      pressedShortcutSceneRef.current = sceneId;

      // 启动长按定时器
      longPressTimerRef.current = setTimeout(() => {
        // 定时器触发：进入长按模式
        log.info(`[长按录音] 长按定时器触发，开始录音: sceneId=${sceneId}`);
        isLongPressRef.current = true;
        recentlyTriggeredRef.current.set(sceneId, Date.now());
        triggerShortcut(sceneId, false);
      }, LONG_PRESS_THRESHOLD_MS);

      log.debug(`[长按录音] 启动长按定时器: sceneId=${sceneId}, threshold=${LONG_PRESS_THRESHOLD_MS}ms`);
      return;
    }

    // 【长按录音】正在录音时按下快捷键：取消长按定时器
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
      log.debug(`[长按录音] 正在录音时按下，取消长按定时器`);
    }

    // 正在录音：检查是否是双击
    const pending = pendingTriggerRef.current.get(sceneId);

    if (pending) {
      // 已有待处理的触发
      const elapsed = now - pending.timestamp;

      if (elapsed < DOUBLE_TAP_WINDOW_MS) {
        // 双击检测：取消待处理的单击，立即触发跳过 LLM
        if (pending.timerId !== null) {
          clearTimeout(pending.timerId);
          pending.timerId = null;
        }
        pendingTriggerRef.current.delete(sceneId);
        // 记录触发时间，防止按键按住时重复触发
        recentlyTriggeredRef.current.set(sceneId, now);
        log.debug(`检测到双击，跳过 LLM: sceneId=${sceneId}`);
        triggerShortcut(sceneId, true);
        return;
      }
    }

    // 记录这次触发，延迟 300ms 后执行（如果没有双击）
    const timerId = window.setTimeout(() => {
      const entry = pendingTriggerRef.current.get(sceneId);
      // 检查是否已被双击处理过
      if (entry?.timerId === timerId) {
        pendingTriggerRef.current.delete(sceneId);
        // 检查最近是否触发过（防止在定时器等待期间已经处理过）
        const triggered = recentlyTriggeredRef.current.get(sceneId);
        if (!triggered || Date.now() - triggered >= DOUBLE_TAP_WINDOW_MS) {
          log.debug(`单击确认，停止录音: sceneId=${sceneId}`);
          recentlyTriggeredRef.current.set(sceneId, Date.now());
          triggerShortcut(sceneId, false);
        }
      }
    }, DOUBLE_TAP_WINDOW_MS);

    pendingTriggerRef.current.set(sceneId, { timestamp: now, timerId });
  }, [triggerShortcut]);

  // 检查是否匹配已注册的快捷键，并返回是否匹配
  const checkShortcutMatchAndBlock = useCallback((): boolean => {
    const pressedKeys = pressedKeysRef.current;
    const pressedCount = pressedKeys.size;

    // 遍历所有已注册的快捷键
    for (const [shortcut, sceneId] of shortcutToSceneRef.current.entries()) {
      const keys = parseShortcutKeys(shortcut);

      // 检查是否所有键都被按下
      const isAllPressed = keys.every(key => pressedKeys.has(key));

      if (!isAllPressed) {
        continue; // 不匹配，跳过
      }

      // 【关键修复】精确匹配：当前按下的键数量必须等于快捷键的键数量
      // 这样可以区分 RightAlt 和 RightAlt+. 等组合键
      if (pressedCount !== keys.length) {
        log.debug(`快捷键 ${shortcut} 不精确匹配: 按下 ${pressedCount} 个键 (${Array.from(pressedKeys).join('+')})，快捷键需要 ${keys.length} 个`);
        continue;
      }

      // 精确匹配成功
      log.debug(`快捷键精确匹配: ${shortcut} -> sceneId=${sceneId}`);

      // 【组合键优先】检查是否是单键且是组合键的前缀
      if (keys.length === 1 && isPrefixOfOtherShortcut(shortcut)) {
        // 取消之前的待定触发
        cancelPendingSingleKey();

        // 放入待定队列，等待 100ms
        log.debug(`[组合键优先] 单键 ${shortcut} 可能是组合键前缀，等待 100ms 确认`);
        const timerId = window.setTimeout(() => {
          if (pendingSingleKeyRef.current?.shortcut === shortcut) {
            log.debug(`[组合键优先] 100ms 超时，确认触发单键: ${shortcut}`);
            pendingSingleKeyRef.current = null;
            handleShortcutMatch(sceneId, shortcut);
          }
        }, 100);

        pendingSingleKeyRef.current = { sceneId, shortcut, timerId };
        return false; // 待定中，不阻塞
      }

      // 不是组合键前缀，或组合键已完整按下，立即触发
      handleShortcutMatch(sceneId, shortcut);
      return true;
    }
    return false;
  }, [handleShortcutMatch, isPrefixOfOtherShortcut, cancelPendingSingleKey]);

  // 检查是否匹配已注册的快捷键
  const checkShortcutMatch = useCallback(() => {
    const pressedKeys = pressedKeysRef.current;
    const pressedCount = pressedKeys.size;

    // 遍历所有已注册的快捷键
    for (const [shortcut, sceneId] of shortcutToSceneRef.current.entries()) {
      const keys = parseShortcutKeys(shortcut);

      // 检查是否所有键都被按下
      const isAllPressed = keys.every(key => pressedKeys.has(key));

      if (!isAllPressed) {
        continue; // 不匹配，跳过
      }

      // 【关键修复】精确匹配：当前按下的键数量必须等于快捷键的键数量
      // 这样可以区分 RightAlt 和 RightAlt+. 等组合键
      if (pressedCount !== keys.length) {
        log.debug(`快捷键 ${shortcut} 不精确匹配: 按下 ${pressedCount} 个键 (${Array.from(pressedKeys).join('+')})，快捷键需要 ${keys.length} 个`);
        continue;
      }

      // 精确匹配成功
      log.debug(`快捷键精确匹配: ${shortcut} -> sceneId=${sceneId}`);

      // 【组合键优先】检查是否是单键且是组合键的前缀
      if (keys.length === 1 && isPrefixOfOtherShortcut(shortcut)) {
        // 取消之前的待定触发
        cancelPendingSingleKey();

        // 放入待定队列，等待 100ms
        log.debug(`[组合键优先] 单键 ${shortcut} 可能是组合键前缀，等待 100ms 确认`);
        const timerId = window.setTimeout(() => {
          if (pendingSingleKeyRef.current?.shortcut === shortcut) {
            log.debug(`[组合键优先] 100ms 超时，确认触发单键: ${shortcut}`);
            pendingSingleKeyRef.current = null;
            handleShortcutMatch(sceneId, shortcut);
          }
        }, 100);

        pendingSingleKeyRef.current = { sceneId, shortcut, timerId };
        return;
      }

      // 不是组合键前缀，或组合键已完整按下，立即触发
      handleShortcutMatch(sceneId, shortcut);
      return;
    }
  }, [handleShortcutMatch, isPrefixOfOtherShortcut, cancelPendingSingleKey]);

  // 处理键盘事件
  const handleKeyEvent = useCallback((payload: KeyEventPayload) => {
    // 添加详细日志追踪事件接收
    log.debug(`[handleKeyEvent] 📥 收到键盘事件: keycode=${payload.keycode}, rawCode=${payload.rawCode}, eventType=${payload.eventType}`);

    // 如果暂停，完全跳过处理（编辑快捷键时）
    if (isPausedRef.current) {
      log.debug(`[handleKeyEvent] ⏸️ 快捷键监听已暂停，跳过处理`);
      return;
    }

    const { keycode, rawCode, eventType } = payload;

    // 使用 keyhook 返回的标准化键名
    // 优先使用 keycode，fallback 到 rawCode 映射
    const keyName = keycode !== 'Other' ? keycode : mapRawCodeToKeyName(rawCode, isMacRef.current);
    if (!keyName) {
      log.warn(`[handleKeyEvent] ❓ 未知按键: rawCode=${rawCode}`);
      return; // 忽略未知按键
    }

    log.debug(`键盘事件: ${keyName} (${eventType})`);

    if (eventType === 'down') {
      // 【修复】只记录相关键：出现在用户配置的快捷键中的键
      // 这样可以避免记录无关的按键（如 Win+D 中的 Win 和 D），防止系统快捷键干扰
      if (!relevantKeysRef.current.has(keyName)) {
        log.debug(`[handleKeyEvent] ⏭️ 忽略无关键: ${keyName}`);
        return; // 不是相关键，忽略
      }

      // 按键按下
      const wasPressed = pressedKeysRef.current.has(keyName);
      pressedKeysRef.current.add(keyName);

      // 【组合键优先】新键按下时，取消待定的单键触发
      // 这样 ALT+. 中的 ALT 待定会被取消，让 ALT+. 能正常匹配
      if (!wasPressed && pendingSingleKeyRef.current) {
        log.debug(`[组合键优先] 新键 ${keyName} 按下，取消待定单键: ${pendingSingleKeyRef.current.shortcut}`);
        cancelPendingSingleKey();
      }

      // 只有新按下的键才检查快捷键匹配
      if (!wasPressed) {
        log.debug(`[handleKeyEvent] 🔍 检查快捷键匹配, 当前按下: ${Array.from(pressedKeysRef.current).join('+')}`);
        checkShortcutMatch();
      }
    } else if (eventType === 'up') {
      // 按键释放
      pressedKeysRef.current.delete(keyName);

      // 【长按录音】处理松开事件
      // 检查是否有匹配的快捷键被按下
      const pressedSceneId = pressedShortcutSceneRef.current;
      if (pressedSceneId) {
        // 清除长按定时器
        if (longPressTimerRef.current) {
          clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }

        // 检查是否处于长按模式
        if (isLongPressRef.current) {
          // 长按模式：松开时停止录音
          log.info(`[长按录音] 松开快捷键，停止录音: sceneId=${pressedSceneId}`);
          isLongPressRef.current = false;
          pressedShortcutSceneRef.current = null;

          // 调用停止录音回调
          if (onStopRecordingRef.current) {
            onStopRecordingRef.current();
          }
        } else {
          // 短按模式：立即触发快捷键（开始录音）
          // 注意：只有在不录音时才触发，避免在录音中误触发
          log.info(`[长按录音] 短按释放，立即触发快捷键: sceneId=${pressedSceneId}`);
          pressedShortcutSceneRef.current = null;

          // 检查最近是否触发过（防止重复触发）
          // 同时检查是否已经在录音（防止长按定时器已经触发了录音）
          const recentlyTriggered = recentlyTriggeredRef.current.get(pressedSceneId);
          const now = Date.now();
          if (!recentlyTriggered || now - recentlyTriggered >= 500) {
            recentlyTriggeredRef.current.set(pressedSceneId, now);
            triggerShortcut(pressedSceneId, false);
          }
        }
      }
    }
  }, [checkShortcutMatch, cancelPendingSingleKey]);

  // 初始化 keyhook 监听
  const initializeKeyhook = useCallback(async () => {
    if (unlistenKeyhookRef.current) {
      log.info('[initializeKeyhook] Already initialized');
      return; // 已初始化
    }

    try {
      log.info('[initializeKeyhook] Starting...');

      // macOS 上需要先检查辅助功能权限
      if (/Mac|iPhone|iPad|iPod/.test(navigator.userAgent)) {
        const { checkAccessibilityPermission } = await import('../services/permissions');
        const accessibilityGranted = await checkAccessibilityPermission();
        if (!accessibilityGranted) {
          log.info('[initializeKeyhook] Accessibility permission not granted, skipping keyhook initialization');
          return; // 辅助功能未授权，不启动 keyhook
        }
      }

      // 动态导入 keyhook 模块
      const { commands, events } = await import('@tauri-keyhook');
      log.info('[initializeKeyhook] Module imported');

      // 检查是否正在监听
      const isListening = await commands.isListening();
      log.info(`[initializeKeyhook] isListening: ${isListening}`);

      if (!isListening) {
        log.info('[initializeKeyhook] Calling startListen...');
        await commands.startListen();
        log.info('[initializeKeyhook] startListen called');
      }

      // 监听键盘事件
      const unlisten = await events.keyEventPayload.listen((event) => {
        log.debug(`[keyhook listener] 🎉 事件监听器回调被触发`);
        handleKeyEvent(event.payload);
      });

      unlistenKeyhookRef.current = unlisten;
      log.info('[initializeKeyhook] Completed successfully');
    } catch (err) {
      log.error(`[initializeKeyhook] Failed: ${err}`);
      console.error('[initializeKeyhook] Error:', err);
    }
  }, [handleKeyEvent]);

  // 注册快捷键
  const registerShortcut = useCallback(async (shortcut: string, sceneId: string) => {
    // 空快捷键表示该场景未绑定快捷键，不参与监听与拦截
    if (!shortcut || !shortcut.trim()) {
      log.debug(`[registerShortcut] 场景 ${sceneId} 未设置快捷键，跳过注册`);
      return;
    }

    setIsLoading(true);
    setError(null);

    // 检查冲突
    const conflict = checkConflict(shortcut);
    if (conflict) {
      setError(conflict);
      setIsLoading(false);
      throw new Error(conflict);
    }

    // 更新状态
    registeredShortcutsRef.current.push(shortcut);
    shortcutToSceneRef.current.set(shortcut, sceneId);
    sceneToShortcutRef.current.set(sceneId, shortcut);
    setRegisteredShortcuts(prev => [...prev, shortcut]);

    // 【修复】更新相关键集合
    updateRelevantKeys();

    // 更新拦截规则：拦截所有已注册快捷键中的按键
    await updateBlockRule();

    log.debug(`快捷键已注册: ${shortcut} -> ${sceneId}`);
    setIsLoading(false);
  }, [checkConflict, updateRelevantKeys]);

  // 更新拦截规则：传递完整快捷键配置给 Rust 端
  const updateBlockRule = useCallback(async () => {
    // 串行更新，并在真正执行时读取最新暂停状态，避免异步恢复覆盖录入状态。
    const update = blockRuleQueueRef.current.then(async () => {
      try {
        const { commands } = await import('@tauri-keyhook');
        if (isPausedRef.current) {
          await commands.clearBlockRule();
        } else {
          await commands.setShortcutBlock([...registeredShortcutsRef.current]);
        }
      } catch (err) {
        log.error(`[updateBlockRule] 设置拦截规则失败: ${err}`);
      }
    });
    blockRuleQueueRef.current = update;
    await update;
  }, []);

  // 注册快捷键（带结果返回）
  const registerShortcutWithResult = useCallback(async (
    shortcut: string,
    sceneId: string
  ): Promise<RegistrationResult> => {
    // 空快捷键表示该场景未绑定快捷键，不参与监听与拦截
    if (!shortcut || !shortcut.trim()) {
      log.debug(`[registerShortcutWithResult] 场景 ${sceneId} 未设置快捷键，跳过注册`);
      return { success: true };
    }

    setIsLoading(true);
    setError(null);

    // 检查冲突
    const conflict = checkConflict(shortcut);
    if (conflict) {
      setError(conflict);
      setIsLoading(false);
      return { success: false, error: conflict, errorType: 'occupied' };
    }

    // 更新状态
    registeredShortcutsRef.current.push(shortcut);
    shortcutToSceneRef.current.set(shortcut, sceneId);
    sceneToShortcutRef.current.set(sceneId, shortcut);
    setRegisteredShortcuts(prev => [...prev, shortcut]);

    // 【修复】更新相关键集合
    updateRelevantKeys();

    // 更新拦截规则
    await updateBlockRule();

    log.debug(`快捷键已注册: ${shortcut} -> ${sceneId}`);
    setIsLoading(false);
    return { success: true };
  }, [checkConflict, updateBlockRule, updateRelevantKeys]);

  // 注销快捷键
  const unregisterShortcut = useCallback(async (shortcut: string) => {
    setIsLoading(true);
    setError(null);

    const sceneId = shortcutToSceneRef.current.get(shortcut);

    // 更新状态
    registeredShortcutsRef.current = registeredShortcutsRef.current.filter(s => s !== shortcut);
    shortcutToSceneRef.current.delete(shortcut);
    if (sceneId) {
      sceneToShortcutRef.current.delete(sceneId);
    }
    setRegisteredShortcuts(prev => prev.filter(s => s !== shortcut));

    // 【修复】更新相关键集合
    updateRelevantKeys();

    // 更新拦截规则
    await updateBlockRule();

    log.debug(`快捷键已注销: ${shortcut}`);
    setIsLoading(false);
  }, [updateBlockRule, updateRelevantKeys]);

  // 注销所有快捷键
  const unregisterAllShortcuts = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    registeredShortcutsRef.current = [];
    shortcutToSceneRef.current.clear();
    sceneToShortcutRef.current.clear();
    setRegisteredShortcuts([]);

    // 【修复】清空相关键集合
    relevantKeysRef.current.clear();

    // 清除拦截规则：与注册共用同一串行队列，避免"先清后注册"被旧请求反过来覆盖
    const update = blockRuleQueueRef.current.then(async () => {
      try {
        const { commands } = await import('@tauri-keyhook');
        await commands.clearBlockRule();
        log.info(`[unregisterAllShortcuts] 已清除拦截规则`);
      } catch (err) {
        log.error(`[unregisterAllShortcuts] 清除拦截规则失败: ${err}`);
      }
    });
    blockRuleQueueRef.current = update;
    await update;

    log.debug('所有快捷键已注销');
    setIsLoading(false);
  }, []);

  // 暂停/恢复快捷键监听（编辑快捷键时使用）
  const setPaused = useCallback((paused: boolean) => {
    // 清除之前的恢复定时器
    if (pauseResumeTimerRef.current) {
      clearTimeout(pauseResumeTimerRef.current);
      pauseResumeTimerRef.current = null;
    }

    if (paused) {
      // 暂停：立即暂停，清空按键状态
      isPausedRef.current = true;
      pressedKeysRef.current.clear();
      cancelPendingSingleKey();
      pendingTriggerRef.current.forEach(entry => {
        if (entry.timerId !== null) clearTimeout(entry.timerId);
      });
      pendingTriggerRef.current.clear();
      // 【长按录音】清理长按相关状态
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      isLongPressRef.current = false;
      pressedShortcutSceneRef.current = null;
      void updateBlockRule();
      log.debug('快捷键监听已暂停');
    } else {
      // 恢复：延迟 300ms 后恢复，确保用户的按键操作完全结束
      pauseResumeTimerRef.current = setTimeout(() => {
        isPausedRef.current = false;
        pressedKeysRef.current.clear();
        void updateBlockRule();
        log.debug('快捷键监听已恢复');
      }, 300);
    }
  }, [updateBlockRule, cancelPendingSingleKey]);

  // 初始化：设置事件监听和 keyhook
  useEffect(() => {
    const init = async () => {
      // 检测平台：使用 navigator.userAgent 检测 macOS
      isMacRef.current = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);

      // 初始化 keyhook
      await initializeKeyhook();
    };

    init();

    // 监听窗口焦点丢失事件 - 清空按键状态防止残留
    const handleBlur = () => {
      log.debug('窗口失去焦点，清空按键状态');
      clearKeyPressedState();
    };

    // 监听页面可见性变化 - 当页面隐藏时清空按键状态
    const handleVisibilityChange = () => {
      if (document.hidden) {
        log.debug('页面隐藏，清空按键状态');
        clearKeyPressedState();
      }
    };

    // 当窗口有焦点时，使用 DOM 键盘事件作为补充
    // 因为 rdev 的全局钩子在 WebView2 有焦点时可能不工作
    const handleKeyDown = (e: KeyboardEvent) => {
      // 如果暂停，跳过
      if (isPausedRef.current) {
        return;
      }

      // 将 DOM 键盘事件转换为 keyhook 格式（平台相关）
      const keyName = convertDomEventToKeyName(e, isMacRef.current);
      if (!keyName) {
        return;
      }

      log.debug(`[DOM Keydown] 📥 收到键盘事件: ${keyName}`);

      // 检查是否是修饰键（包含 macOS 的 Option 和 Cmd）
      const isModifierKey = ['LeftAlt', 'RightAlt', 'LeftCtrl', 'RightCtrl', 'LeftShift', 'RightShift', 'LeftWindows', 'RightWindows', 'LeftOption', 'RightOption', 'LeftCmd', 'RightCmd'].includes(keyName);

      // 【改进】对于修饰键，只有配置了单独快捷键时才阻止默认行为
      // 与 keyhook 层保持一致：组合键前缀不阻塞，让系统正常处理
      if (isModifierKey) {
        // 检查是否配置了单独的这个修饰键作为快捷键
        const hasStandaloneShortcut = registeredShortcutsRef.current.some(s => {
          const keys = parseShortcutKeys(s);
          return keys.length === 1 && keys[0] === keyName;
        });

        if (hasStandaloneShortcut) {
          e.preventDefault();
          log.debug(`[DOM Keydown] 🚫 修饰键已配置为单独快捷键，阻止系统行为: ${keyName}`);
        } else {
          log.debug(`[DOM Keydown] ✅ 修饰键未单独配置，放行系统行为: ${keyName}`);
        }
      }

      // 更新按键状态
      const wasPressed = pressedKeysRef.current.has(keyName);
      pressedKeysRef.current.add(keyName);

      // 只有新按下的键才检查快捷键匹配
      if (!wasPressed) {
        log.debug(`[DOM Keydown] 🔍 检查快捷键匹配, 当前按下: ${Array.from(pressedKeysRef.current).join('+')}`);
        const matched = checkShortcutMatchAndBlock();
        if (matched) {
          // 匹配到快捷键，阻止默认行为（防止输入字符）
          // 注意：修饰键已经在上面根据配置决定是否阻止，这里主要是针对非修饰键
          if (!isModifierKey) {
            e.preventDefault();
            e.stopPropagation();
            log.debug(`[DOM Keydown] 🚫 已阻止按键默认行为: ${keyName}`);
          }
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      // 如果暂停，跳过
      if (isPausedRef.current) {
        return;
      }

      const keyName = convertDomEventToKeyName(e, isMacRef.current);
      if (!keyName) {
        return;
      }

      // 更新按键状态
      pressedKeysRef.current.delete(keyName);
    };

    // 添加事件监听
    window.addEventListener('blur', handleBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // DOM 键盘事件监听仅用于 Windows WebView2 的补充方案
    // Mac 上 CGEventTap 正常工作，不需要 DOM 事件补充，否则会导致重复触发
    if (!isMacRef.current) {
      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('keyup', handleKeyUp);
      log.debug('[useShortcut] Windows 平台：启用 DOM 键盘事件补充监听');
    } else {
      log.debug('[useShortcut] Mac 平台：仅使用 keyhook 监听，跳过 DOM 事件');
    }

    return () => {
      // 清理 keyhook 监听
      if (unlistenKeyhookRef.current) {
        unlistenKeyhookRef.current();
        unlistenKeyhookRef.current = null;
      }
      // 清理暂停恢复定时器
      if (pauseResumeTimerRef.current) {
        clearTimeout(pauseResumeTimerRef.current);
        pauseResumeTimerRef.current = null;
      }
      // 清理待处理的定时器
      for (const [, pending] of pendingTriggerRef.current) {
        if (pending.timerId !== null) {
          clearTimeout(pending.timerId);
        }
      }
      pendingTriggerRef.current.clear();
      recentlyTriggeredRef.current.clear();
      // 【长按录音】清理长按相关状态
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      isLongPressRef.current = false;
      pressedShortcutSceneRef.current = null;
      // 清理焦点监听
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      // 仅在 Windows 上清理 DOM 键盘事件监听
      if (!isMacRef.current) {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
      }
    };
  }, [initializeKeyhook, clearKeyPressedState, checkShortcutMatch]);

  return {
    registerShortcut,
    registerShortcutWithResult,
    unregisterShortcut,
    unregisterAllShortcuts,
    registeredShortcuts,
    isLoading,
    error,
    checkConflict,
    setPaused,
    clearKeyPressedState,
  };
}

/**
 * Register shortcuts for a list of scenes
 *
 * @param scenes Array of scenes to register shortcuts for
 * @param onShortcutTriggered Callback when any shortcut is triggered (sceneId, skipLlm)
 * @param isRecording Current recording state (used for double-tap detection)
 * @param onStopRecording Callback when long-press ends and recording should stop
 */
export function useSceneShortcuts(
  scenes: Scene[],
  onShortcutTriggered?: (sceneId: string, skipLlm: boolean) => void,
  isRecording?: boolean,
  onStopRecording?: () => void
) {
  const {
    registerShortcut,
    registerShortcutWithResult,
    unregisterAllShortcuts,
    registeredShortcuts,
    isLoading,
    error,
    checkConflict,
    setPaused,
    clearKeyPressedState,
  } = useShortcut({ onShortcutTriggered, isRecording, onStopRecording });

  // Register shortcuts for all enabled scenes
  const registerAllScenes = useCallback(async () => {
    await unregisterAllShortcuts();

    const enabledScenes = scenes.filter((scene) => scene.enabled && scene.shortcut?.trim());
    for (const scene of enabledScenes) {
      try {
        await registerShortcut(scene.shortcut, scene.id);
      } catch (err) {
        log.error(`Failed to register shortcut for scene ${scene.id}: ${err}`);
      }
    }
  }, [scenes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Check for shortcut conflicts with existing scenes
  const checkShortcutConflict = useCallback((shortcut: string, excludeSceneId?: string): string | null => {
    // 空快捷键（未绑定）不参与冲突判断
    if (!shortcut || !shortcut.trim()) return null;

    // Check if shortcut is already registered in our list
    const existingScene = scenes.find(
      (s) => s.shortcut === shortcut && s.id !== excludeSceneId && s.enabled
    );
    if (existingScene) {
      return `快捷键 "${shortcut}" 已绑定到场景 "${existingScene.name}"`;
    }
    return checkConflict(shortcut);
  }, [scenes, checkConflict]);

  // Track if we've already registered to prevent re-registration
  const scenesKey = scenes.map(s => `${s.id}:${s.shortcut}:${s.enabled}`).join(',');

  // Unregister all and register again when scenes change
  useEffect(() => {
    if (scenes.length > 0) {
      // Use IIFE to handle async operation
      (async () => {
        await unregisterAllShortcuts();
        const enabledScenes = scenes.filter((scene) => scene.enabled && scene.shortcut?.trim());
        for (const scene of enabledScenes) {
          try {
            await registerShortcut(scene.shortcut, scene.id);
          } catch (err) {
            console.error(`Failed to register shortcut for scene ${scene.id}:`, err);
          }
        }
      })();
    }

    return () => {
      unregisterAllShortcuts();
    };
    // Only re-run when scenes content actually changes, not when functions change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenesKey]);

  return {
    registerAllScenes,
    registerShortcutWithResult,
    unregisterAllShortcuts,
    registeredShortcuts,
    isLoading,
    error,
    checkConflict: checkShortcutConflict,
    setPaused,
    clearKeyPressedState,
  };
}
