import { useEffect, useCallback, useState, useRef, useMemo } from 'react';
import type { Scene } from '../types';
import { createLogger } from '../services/log';
import { mapRawCodeToKeyName, formatShortcut } from '../utils/keyboard';

// 创建日志记录器
const log = createLogger('Shortcut');

// 双击检测时间窗口 (ms)
const DOUBLE_TAP_WINDOW_MS = 300;

// 修饰键单键快捷键在 hold 模式下的组合键宽限期 (ms)：
// 这段时间内若有其它键按下，立即判定为组合键，本次触发作废。
const MODIFIER_COMBO_GRACE_MS = 150;

// 误按键长按判定时长：兼容键持续按住超过该时长才激活触发，
// 短按（低于该时长）完全放行给按键本身的功能（如 Tab 切换焦点）。
// 取值权衡：需高于正常单次/误按按键时长（多数 50~150ms），
// 又要早于 Windows 键盘 auto-repeat 起始（默认延迟约 500ms），
// 以便达标后临时拦截能在连发开始前生效。
// 当前 150ms 偏灵敏；若短按 Tab 偶有误触发，调大到 200 / 250ms 即可。
const COMPATIBLE_HOLD_MS = 150;

// 所有修饰键（无论是否配置为快捷键），用于判断单键快捷键是否被修饰键伴随。
// 例如 Shift + · 输出 ~，属于组合输入，不应触发 · 的单键快捷键。
const ALL_MODIFIER_KEYS = new Set([
  'LeftCtrl', 'RightCtrl',
  'LeftShift', 'RightShift',
  'LeftAlt', 'RightAlt',
  'LeftWindows', 'RightWindows',
  'LeftOption', 'RightOption',
  'LeftCmd', 'RightCmd',
]);

interface UseShortcutOptions {
  onShortcutTriggered?: (sceneId: string, skipLlm: boolean) => void;
  /** 当前是否正在录音（用于双击检测逻辑） */
  isRecording?: boolean;
  /**
   * 录音交互方式：
   * - 'tap'（默认）：按一下快捷键开始录音，说完后再按一下结束录音
   * - 'hold'：按住快捷键说话，松开停止录音并显示识别文字
   */
  interactionMode?: 'tap' | 'hold';
  /**
   * 误按键兼容绑定（仅 hold 模式生效）：{ sceneId, compatibleKey, shortcut }
   * 兼容键会从场景配置解析进来；短按保持本职，长按超过阈值才触发对应场景录音。
   */
  compatibleBindings?: Array<{ sceneId: string; compatibleKey: string; shortcut: string }>;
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
  /** 【hold 模式】清理按住录音的残留状态（录音被外部取消/异常终止时调用，避免下次按键被误判为重复按下） */
  clearHoldState: () => void;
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
  const { onShortcutTriggered, isRecording: externalIsRecording } = options;
  const [registeredShortcuts, setRegisteredShortcuts] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 使用 ref 存储同步访问的状态
  const registeredShortcutsRef = useRef<string[]>([]);
  const shortcutToSceneRef = useRef<Map<string, string>>(new Map());
  const sceneToShortcutRef = useRef<Map<string, string>>(new Map());

  // 按键状态机
  const pressedKeysRef = useRef<Set<string>>(new Set());

  // 独立的修饰键状态：即使修饰键本身没有配置成快捷键也要记录，
  // 用于区分单键快捷键与 Shift + · 这类组合输入
  const pressedModifiersRef = useRef<Set<string>>(new Set());

  // 【修复2】所有当前按下的键（含不在快捷键配置里的键），仅用于判断
  // 「修饰键单键快捷键是否被当作组合键的底座」（如 RightCtrl + Enter）。
  // 注意：keyhook 会把所有按键事件都发到前端，包括被 Rust 层放行的组合键后续按键。
  const allPressedKeysRef = useRef<Set<string>>(new Set());

  // 【修复2】修饰键单键快捷键候选：按下的瞬间无法判断用户是否会继续按其它键，
  // 先记录，等松开时若期间没有其它键伴随才真正触发。
  const modifierCandidateRef = useRef<Map<string, {
    sceneId: string;
    shortcut: string;
    /** 按住期间是否有其它键按下（有 = 组合键使用，本次触发作废） */
    contaminated: boolean;
    /** hold 模式的宽限定时器：期间无其它键才真正开始录音 */
    timerId: number | null;
    /** hold 模式是否已开始录音（松开时需要结束） */
    holdStarted: boolean;
  }>>(new Map());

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

  // 【误按键兼容】同步绑定映射到 ref。规范化键名与 keyhook 保持一致。
  useEffect(() => {
    const map = new Map<string, { sceneId: string; shortcut: string }>();
    for (const binding of options.compatibleBindings ?? []) {
      if (!binding?.compatibleKey?.trim() || !binding?.shortcut?.trim()) continue;
      const key = normalizeKeyName(binding.compatibleKey.trim());
      if (!map.has(key)) {
        map.set(key, { sceneId: binding.sceneId, shortcut: binding.shortcut });
      }
    }
    compatibleKeyMapRef.current = map;
    log.info(`[兼容键] 绑定更新: ${Array.from(map.keys()).join(', ') || '(空)'}`);
  }, [options.compatibleBindings]);

  // 录音交互方式：'tap' 按一下开始/再按一下结束（默认）；'hold' 按住说话松开结束
  const interactionModeRef = useRef<'tap' | 'hold'>(options.interactionMode ?? 'tap');
  interactionModeRef.current = options.interactionMode ?? 'tap';

  // 【hold 模式】当前按住待结束的快捷键场景（sceneId -> 完整快捷键字符串）
  // 记录完整快捷键字符串以便松开时精确识别属于哪个场景
  const holdPressedSceneRef = useRef<Map<string, string>>(new Map());

  // 【误按键兼容】键名 -> 场景映射，由 compatibleBindings 同步而来
  // 兼容键仅在 hold 模式参与判定，绝不进入 relevantKeys / 拦截规则，短按完全放行
  const compatibleKeyMapRef = useRef<Map<string, { sceneId: string; shortcut: string }>>(new Map());

  // 【误按键兼容】每个兼容键的长按候选状态
  const compatibleCandidatesRef = useRef<Map<string, {
    sceneId: string;
    shortcut: string;
    timerId: number | null;
    contaminated: boolean;
    holdStarted: boolean;
  }>>(new Map());

  // 【误按键兼容】长按达标后临时加入拦截的键（阻止 Windows auto-repeat 的 Tab 连发切焦点/缩进）。
  // keyhook 是「先 emit 事件给前端、再按规则拦截」，且只拦 down 不拦 up，
  // 因此前端长按状态机照常收到 down/up，只是后续重复 down 不再传给系统。
  // 松开 / 组合键打断 / 失焦 / 暂停时移除，恢复这些键的本职功能。
  const transientBlockKeysRef = useRef<Set<string>>(new Set());
  // updateBlockRule 定义在下方，早期清理函数通过此 ref 调用以避免 TDZ / 依赖数组问题
  const refreshBlockRuleRef = useRef<() => void>(() => {});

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

  // 清空所有修饰键候选（含 hold 模式的宽限定时器）
  const clearModifierCandidates = useCallback(() => {
    for (const candidate of modifierCandidateRef.current.values()) {
      if (candidate.timerId !== null) {
        clearTimeout(candidate.timerId);
      }
    }
    modifierCandidateRef.current.clear();
  }, []);

  // 【误按键兼容】长按达标后把兼容键临时加入拦截规则，掐掉 Windows auto-repeat
  // 的持续输出（如 Tab 连发切焦点）。仅在确实新增时刷新规则，避免无谓 IPC。
  const addTransientBlock = useCallback((keyName: string) => {
    if (transientBlockKeysRef.current.has(keyName)) return;
    transientBlockKeysRef.current.add(keyName);
    refreshBlockRuleRef.current();
    log.info(`[兼容键] 临时拦截 ${keyName} 的自动重复输出`);
  }, []);

  // 移除临时拦截并恢复该键本职（松开 / 组合键打断 / 失焦 / 暂停时调用）
  const removeTransientBlock = useCallback((keyName: string) => {
    if (!transientBlockKeysRef.current.delete(keyName)) return;
    refreshBlockRuleRef.current();
    log.info(`[兼容键] 解除对 ${keyName} 的临时拦截`);
  }, []);

  // 【误按键兼容】清空全部长按候选与定时器
  const clearCompatibleCandidates = useCallback(() => {
    for (const candidate of compatibleCandidatesRef.current.values()) {
      if (candidate.timerId !== null) {
        clearTimeout(candidate.timerId);
      }
    }
    compatibleCandidatesRef.current.clear();
    // 失焦 / 暂停 / 卸载时一并解除临时拦截，避免兼容键被永久吞掉
    if (transientBlockKeysRef.current.size > 0) {
      transientBlockKeysRef.current.clear();
      refreshBlockRuleRef.current();
    }
  }, []);

  // 清空按键状态（焦点丢失时调用）
  const clearKeyPressedState = useCallback(() => {
    pressedKeysRef.current.clear();
    pressedModifiersRef.current.clear();
    // 【修复2】全量按键与修饰键候选一并清空，避免失焦后残留导致误判
    allPressedKeysRef.current.clear();
    clearModifierCandidates();
    // 【hold 模式】清空按住记录：焦点丢失后用户已无法完成"按住-松开"序列，
    // 保留记录会导致松开事件永远等不到，录音卡住
    holdPressedSceneRef.current.clear();
    // 【误按键兼容】长按候选一并清理，避免失焦后残留定时器误触发
    clearCompatibleCandidates();
    log.debug('按键状态已清空（焦点丢失或窗口隐藏）');
  }, [clearModifierCandidates, clearCompatibleCandidates]);

  // 单键快捷键不应在带有其它修饰键时触发：
  // 例如 Shift + · 用于输入 ~，不能当成单独按下 ·
  const hasExtraModifierPressed = useCallback((shortcut: string): boolean => {
    const keys = parseShortcutKeys(shortcut);
    if (keys.length !== 1) return false;
    const extras = Array.from(pressedModifiersRef.current).filter(m => m !== keys[0]);
    if (extras.length > 0) {
      log.debug(`[修饰键检查] 单键快捷键 ${shortcut} 伴随 ${extras.join('+')}，忽略`);
    }
    return extras.length > 0;
  }, []);

  // 【修复2】记录任意按键按下（含非快捷键配置中的键），并污染所有正在等待的
  // 修饰键单键快捷键候选——说明用户是在把它当组合键的底座用。
  const noteKeyDown = useCallback((keyName: string) => {
    const wasDown = allPressedKeysRef.current.has(keyName);
    allPressedKeysRef.current.add(keyName);
    if (wasDown) return;

    for (const [candidateKey, candidate] of modifierCandidateRef.current) {
      if (candidateKey !== keyName && !candidate.contaminated) {
        candidate.contaminated = true;
        // 组合键参与 → 立刻取消 hold 模式的宽限定时器和一切待定触发，
        // 本次触发彻底作废（即使已经等过了宽限期也一样作废）
        if (candidate.timerId !== null) {
          clearTimeout(candidate.timerId);
          candidate.timerId = null;
        }
        // hold 模式若已经开始录音，立刻撤销，避免组合键留下一段误录
        if (candidate.holdStarted && holdPressedSceneRef.current.has(candidate.sceneId)) {
          log.info(`[Shortcut] [hold][修饰键快捷键] ${candidate.shortcut} 被组合键打断，立即停止误起的录音`);
          holdPressedSceneRef.current.delete(candidate.sceneId);
          triggerShortcut(candidate.sceneId, false);
        }
        log.debug(`[修饰键快捷键] ${candidate.shortcut} 按住期间按下 ${keyName}，判定为组合键，本次触发作废`);
      }
    }
    // 任何新键按下都要给组合键让路（原来只对修饰键/相关键生效，
    // RightCtrl+Enter 里的 Enter 不在相关键集合里，会漏掉）
    if (pendingSingleKeyRef.current) {
      cancelPendingSingleKey();
    }

    // 【误按键兼容】任意其它键按下即污染兼容键长按候选：Alt+Tab / Ctrl+Tab 等
    // 系统组合键必须保持本职，不能因为先按了兼容键就起录
    for (const [key, candidate] of compatibleCandidatesRef.current) {
      if (key !== keyName && !candidate.contaminated) {
        candidate.contaminated = true;
        if (candidate.timerId !== null) {
          clearTimeout(candidate.timerId);
          candidate.timerId = null;
        }
        if (candidate.holdStarted && holdPressedSceneRef.current.has(candidate.sceneId)) {
          holdPressedSceneRef.current.delete(candidate.sceneId);
          // 组合键打断：撤销误起录音的同时解除临时拦截，保证 Alt+Tab 等系统操作本职不受影响
          removeTransientBlock(key);
          log.info(`[兼容键] ${key} 被组合键打断，撤销误起的录音`);
          triggerShortcut(candidate.sceneId, false);
        }
        log.debug(`[兼容键] ${key} 按住期间按下 ${keyName}，判定为组合键，长按作废`);
      }
    }
  }, [cancelPendingSingleKey, triggerShortcut, removeTransientBlock]);

  const noteKeyUp = useCallback((keyName: string) => {
    allPressedKeysRef.current.delete(keyName);
  }, []);

  // 【误按键兼容】兼容键按下：登记长按候选。仅在 hold 模式生效。
  // 返回 true 表示该键是兼容键且已消费，主快捷键匹配路径应立即让路。
  const handleCompatibleKeyDown = useCallback((keyName: string): boolean => {
    // 【诊断】仅对 Tab/已配置兼容键打印，避免刷屏
    const diagTarget = compatibleKeyMapRef.current.get(keyName);
    if (diagTarget || keyName === 'Tab') {
      log.debug(`[兼容键] keydown=${keyName}, mode=${interactionModeRef.current}, paused=${isPausedRef.current}, inMap=${!!diagTarget}, pressed=${allPressedKeysRef.current.size}, holdScenes=${holdPressedSceneRef.current.size}`);
    }
    if (interactionModeRef.current !== 'hold') return false;
    if (isPausedRef.current) return false;

    const target = compatibleKeyMapRef.current.get(keyName);
    if (!target) return false;

    // 已有候选（键盘自动重复 down）忽略，避免重置计时器
    if (compatibleCandidatesRef.current.has(keyName)) return true;

    // 已有其它键按下（组合键用途），或已有 hold 录音进行中，均不启动兼容长按，避免重复触发
    const contaminated = allPressedKeysRef.current.size > 1 || holdPressedSceneRef.current.size > 0;
    let timerId: number | null = null;

    if (!contaminated) {
      timerId = window.setTimeout(() => {
        const candidate = compatibleCandidatesRef.current.get(keyName);
        // 计时器可能已被组合键污染 / 松开清除 / 覆盖，全部作废
        if (!candidate || candidate.contaminated || candidate.timerId !== timerId) return;
        candidate.timerId = null;
        candidate.holdStarted = true;
        log.info(`[兼容键] 长按达标，开始录音: ${keyName} -> ${candidate.shortcut}`);
        holdPressedSceneRef.current.set(candidate.sceneId, candidate.shortcut);
        triggerShortcut(candidate.sceneId, false);
        // 达标后立即临时拦截该键，掐掉 Windows 长按 auto-repeat 的持续输出
        // （第一次 key-down 的本职输出已发出、无法撤回，但后续连发全部拦掉）
        addTransientBlock(keyName);
      }, COMPATIBLE_HOLD_MS);
    }

    compatibleCandidatesRef.current.set(keyName, {
      sceneId: target.sceneId,
      shortcut: target.shortcut,
      timerId,
      contaminated,
      holdStarted: false,
    });
    log.debug(`[兼容键] ${keyName} 按下，等待长按判定${contaminated ? '（已有其它键，视作组合键）' : ''}`);
    return true;
  }, [triggerShortcut, addTransientBlock]);

  // 【误按键兼容】兼容键松开：短按保持本职，长按时结束录音。
  const handleCompatibleKeyUp = useCallback((keyName: string): boolean => {
    const candidate = compatibleCandidatesRef.current.get(keyName);
    if (!candidate) return false;

    compatibleCandidatesRef.current.delete(keyName);
    if (candidate.timerId !== null) clearTimeout(candidate.timerId);

    if (candidate.holdStarted) {
      if (holdPressedSceneRef.current.has(candidate.sceneId)) {
        holdPressedSceneRef.current.delete(candidate.sceneId);
        // 松开即解除临时拦截，恢复该键本职；keyup 本就不被 keyhook 吞，前端能正常收到
        removeTransientBlock(keyName);
        log.info(`[兼容键] 松开，结束录音: ${keyName} -> ${candidate.shortcut}`);
        triggerShortcut(candidate.sceneId, false);
      }
    } else if (candidate.contaminated) {
      log.debug(`[兼容键] ${keyName} 被当作组合键使用，本次长按不触发`);
    } else {
      log.debug(`[兼容键] ${keyName} 短按，保持本职功能，不触发`);
    }
    return true;
  }, [triggerShortcut, removeTransientBlock]);

  // 处理快捷键匹配
  const handleShortcutMatch = useCallback((sceneId: string, shortcut: string) => {
    // 单键快捷键带修饰键时不触发（如 Shift + · 输入 ~）
    if (hasExtraModifierPressed(shortcut)) {
      return;
    }

    const now = Date.now();
    const pressedKeys = pressedKeysRef.current;
    const expectedKeys = parseShortcutKeys(shortcut);

    // 【hold 模式】按住说话：按下立即触发开始录音，松开（由 handleKeyRelease 处理）触发结束
    if (interactionModeRef.current === 'hold') {
      // 已在录音/已触发过，忽略重复按下
      if (holdPressedSceneRef.current.has(sceneId)) {
        log.debug(`[hold] 已按下触发过，忽略重复: sceneId=${sceneId}`);
        return;
      }
      log.info(`[Shortcut] 🎤 [hold] 按下快捷键，立即开始录音: sceneId=${sceneId}, shortcut=${shortcut}`);
      holdPressedSceneRef.current.set(sceneId, shortcut);
      triggerShortcut(sceneId, false);
      return;
    }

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
      // 不在录音：立即触发开始录音（skipLlm=false）
      log.info(`[Shortcut] 空闲时按下快捷键，立即开始录音: sceneId=${sceneId}`);
      recentlyTriggeredRef.current.set(sceneId, now);
      triggerShortcut(sceneId, false);
      return;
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
  }, [triggerShortcut, hasExtraModifierPressed]);

  // 【hold 模式】处理按键松开：检查是否有按下时已触发录音的快捷键，若有则触发结束
  const handleKeyRelease = useCallback(() => {
    if (interactionModeRef.current !== 'hold') return;
    if (holdPressedSceneRef.current.size === 0) return;

    // 遍历所有已按下触发过的快捷键，检查当前按下的键是否仍覆盖该快捷键的任意键
    for (const [sceneId, shortcut] of holdPressedSceneRef.current.entries()) {
      const keys = parseShortcutKeys(shortcut);
      const stillPressed = keys.some(k => pressedKeysRef.current.has(k));

      // 当前按下的键仍包含该快捷键的任意键，说明用户还没完全松开，不触发结束
      if (stillPressed) {
        continue;
      }

      // 完全松开：从记录中移除并触发结束录音
      log.info(`[Shortcut] 🎤 [hold] 松开快捷键，触发结束录音: sceneId=${sceneId}, shortcut=${shortcut}`);
      holdPressedSceneRef.current.delete(sceneId);
      triggerShortcut(sceneId, false);
      return;
    }
  }, [triggerShortcut]);

  // 【修复2】修饰键单键快捷键按下时登记候选，不再立即触发：
  // - tap 模式：松开时确认「按住期间没有其它键」才触发
  // - hold 模式：先等一个组合键宽限期，期间无其它键才真正开始录音
  const registerModifierCandidate = useCallback((keyName: string, sceneId: string, shortcut: string) => {
    // 两条事件路径（keyhook / DOM）可能都走到这里，避免留下孤儿定时器
    const existing = modifierCandidateRef.current.get(keyName);
    if (existing && existing.timerId !== null) {
      clearTimeout(existing.timerId);
    }
    const contaminated = allPressedKeysRef.current.size > 1;
    let timerId: number | null = null;

    if (!contaminated && interactionModeRef.current === 'hold') {
      timerId = window.setTimeout(() => {
        const candidate = modifierCandidateRef.current.get(keyName);
        // 已被其它键污染 / 已取消 / 已松开 → 本次触发作废
        if (!candidate || candidate.contaminated || candidate.timerId !== timerId) return;
        candidate.timerId = null;
        candidate.holdStarted = true;
        log.info(`[Shortcut] [hold][修饰键快捷键] 宽限期内无其它键，开始录音: ${shortcut}`);
        handleShortcutMatch(sceneId, shortcut);
      }, MODIFIER_COMBO_GRACE_MS);
    }

    modifierCandidateRef.current.set(keyName, {
      sceneId, shortcut, contaminated, timerId, holdStarted: false,
    });
    log.debug(`[修饰键快捷键] ${shortcut} 按下，等待组合键判定${contaminated ? '（已有其它键按下）' : ''}`);
  }, [handleShortcutMatch]);

  // 【修复2】修饰键单键快捷键松开时的最终确认
  const resolveModifierRelease = useCallback((keyName: string) => {
    const candidate = modifierCandidateRef.current.get(keyName);
    if (!candidate) return;
    modifierCandidateRef.current.delete(keyName);
    if (candidate.timerId !== null) clearTimeout(candidate.timerId);

    // 最终保险：松开瞬间若还有其它键按着，也一律判为组合键
    const isCombo = candidate.contaminated || allPressedKeysRef.current.size > 0;

    if (candidate.holdStarted) {
      // hold 模式已经开始录音：无论原因都要收尾，避免误录残留
      if (holdPressedSceneRef.current.has(candidate.sceneId)) {
        holdPressedSceneRef.current.delete(candidate.sceneId);
        triggerShortcut(candidate.sceneId, false);
      }
      return;
    }

    if (isCombo) {
      log.debug(`[修饰键快捷键] ${candidate.shortcut} 被当作组合键底座使用，本次触发作废`);
      return;
    }

    if (interactionModeRef.current === 'tap') {
      log.info(`[Shortcut] [修饰键快捷键] ${candidate.shortcut} 单独按下并松开，触发`);
      handleShortcutMatch(candidate.sceneId, candidate.shortcut);
    } else {
      // hold 模式但在宽限期内就松开了：还没开始录音， nothing to stop
      log.debug(`[修饰键快捷键] ${candidate.shortcut} 短按未达到 hold 模式起录条件，忽略`);
    }
  }, [handleShortcutMatch, triggerShortcut]);

  // 【hold 模式】清理按住录音的残留状态
  // 录音被外部取消（ESC / 异常）后调用，避免下次按键被误判为"重复按下"
  const clearHoldState = useCallback(() => {
    if (holdPressedSceneRef.current.size > 0) {
      log.debug(`[hold] 清理残留的按住状态: ${Array.from(holdPressedSceneRef.current.keys()).join(', ')}`);
      holdPressedSceneRef.current.clear();
    }
    // 【误按键兼容】连同长按候选一并清理，避免取消录音后松开兼容键再次触发
    clearCompatibleCandidates();
  }, [clearCompatibleCandidates]);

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

      // 单键快捷键：有其它修饰键按下时不匹配（Shift + · 是输入 ~，不是快捷键）
      if (hasExtraModifierPressed(shortcut)) {
        continue;
      }

      // 精确匹配成功
      log.debug(`快捷键精确匹配: ${shortcut} -> sceneId=${sceneId}`);

      // 【修复2】修饰键单键快捷键（如 RightCtrl）：按下瞬间无法预知用户是否会
      // 继续按 Enter / - / = 组成系统组合键，先登记候选，松开时再决定是否触发。
      if (keys.length === 1 && ALL_MODIFIER_KEYS.has(keys[0])) {
        registerModifierCandidate(keys[0], sceneId, shortcut);
        // 两种模式都不在按下时触发、也不拦截按键，放行 RightCtrl+Enter 等组合键
        return false;
      }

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
  }, [handleShortcutMatch, isPrefixOfOtherShortcut, cancelPendingSingleKey, hasExtraModifierPressed, registerModifierCandidate]);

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

      // 单键快捷键：有其它修饰键按下时不匹配（Shift + · 是输入 ~，不是快捷键）
      if (hasExtraModifierPressed(shortcut)) {
        continue;
      }

      // 精确匹配成功
      log.debug(`快捷键精确匹配: ${shortcut} -> sceneId=${sceneId}`);

      // 【修复2】修饰键单键快捷键：先登记候选，松开时再确认（见 resolveModifierRelease）
      if (keys.length === 1 && ALL_MODIFIER_KEYS.has(keys[0])) {
        registerModifierCandidate(keys[0], sceneId, shortcut);
        return;
      }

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
  }, [handleShortcutMatch, isPrefixOfOtherShortcut, cancelPendingSingleKey, hasExtraModifierPressed, registerModifierCandidate]);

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

    // 【诊断】Tab 事件入口：区分"事件没到达"与"到达后被过滤"
    if (keyName === 'Tab') {
      log.debug(`[兼容键] 事件入口 Tab ${eventType}, paused=${isPausedRef.current}`);
    }
    log.debug(`键盘事件: ${keyName} (${eventType})`);

    // 【修复2】先记录全量按键，再按事件类型处理。Enter / - / = 这类键不在
    // 快捷键配置里，但它们是 RightCtrl + Enter 组合的一部分，必须被感知到。
    if (eventType === 'down') {
      noteKeyDown(keyName);
    } else {
      noteKeyUp(keyName);
    }

    // 【误按键兼容】兼容键优先判定：短按放行本职、长按触发录音。
    // 兼容键不进入下方相关键/拦截逻辑，保证 Tab 等键的本职行为不受影响。
    if (eventType === 'down') {
      if (handleCompatibleKeyDown(keyName)) return;
    } else {
      if (handleCompatibleKeyUp(keyName)) return;
    }

    // 独立记录所有修饰键状态（即使它本身不是已配置的快捷键）
    // 这样 pressedKeys 仍能只保留相关键，但单键快捷键可以识别 Shift + · 这类组合输入
    if (ALL_MODIFIER_KEYS.has(keyName)) {
      if (eventType === 'down') {
        pressedModifiersRef.current.add(keyName);
      } else if (eventType === 'up') {
        pressedModifiersRef.current.delete(keyName);
      }
    }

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

      // 只有新按下的键才检查快捷键匹配
      if (!wasPressed) {
        log.debug(`[handleKeyEvent] 🔍 检查快捷键匹配, 当前按下: ${Array.from(pressedKeysRef.current).join('+')}`);
        checkShortcutMatch();
      }
    } else if (eventType === 'up') {
      // 按键释放
      pressedKeysRef.current.delete(keyName);

      // 【修复2】修饰键单键快捷键：松开时确认是否为单独按下
      resolveModifierRelease(keyName);

      // 【hold 模式】松开按键：若之前按下时已触发开始录音，现在触发结束
      if (interactionModeRef.current === 'hold' && relevantKeysRef.current.has(keyName)) {
        handleKeyRelease();
      }
    }
  }, [checkShortcutMatch, noteKeyDown, noteKeyUp, resolveModifierRelease, handleKeyRelease, handleCompatibleKeyDown, handleCompatibleKeyUp]);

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
          // 已注册快捷键 + 兼容键长按期间临时拦截的键（掐掉 auto-repeat 输出）
          await commands.setShortcutBlock([
            ...registeredShortcutsRef.current,
            ...transientBlockKeysRef.current,
          ]);
        }
      } catch (err) {
        log.error(`[updateBlockRule] 设置拦截规则失败: ${err}`);
      }
    });
    blockRuleQueueRef.current = update;
    await update;
  }, []);

  // 供早期定义的清理/兼容键函数调用，避免在依赖数组里引用尚未初始化的 updateBlockRule
  refreshBlockRuleRef.current = () => { void updateBlockRule(); };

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
      pressedModifiersRef.current.clear();
      allPressedKeysRef.current.clear();
      clearModifierCandidates();
      // 【hold 模式】清空按住记录，避免编辑快捷键时残留状态
      holdPressedSceneRef.current.clear();
      cancelPendingSingleKey();
      // 【误按键兼容】暂停录入时清理长按候选，避免录入 Tab 误起录音
      clearCompatibleCandidates();
      pendingTriggerRef.current.forEach(entry => {
        if (entry.timerId !== null) clearTimeout(entry.timerId);
      });
      pendingTriggerRef.current.clear();
      void updateBlockRule();
      log.debug('快捷键监听已暂停');
    } else {
      // 恢复：延迟 300ms 后恢复，确保用户的按键操作完全结束
      pauseResumeTimerRef.current = setTimeout(() => {
        isPausedRef.current = false;
        pressedKeysRef.current.clear();
        pressedModifiersRef.current.clear();
        allPressedKeysRef.current.clear();
        clearModifierCandidates();
        holdPressedSceneRef.current.clear();
        clearCompatibleCandidates();
        void updateBlockRule();
        log.debug('快捷键监听已恢复');
      }, 300);
    }
  }, [updateBlockRule, cancelPendingSingleKey, clearModifierCandidates, clearCompatibleCandidates]);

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

    // 【诊断】DOM 路径 Tab 事件入口
    if (keyName === 'Tab') {
      log.debug(`[兼容键] DOM路径 Tab down, paused=${isPausedRef.current}`);
    }
    log.debug(`[DOM Keydown] 📥 收到键盘事件: ${keyName}`);

      // 【修复2】全量按键记录 + 污染修饰键候选（Enter / - / = 等不在相关键集合里）
      noteKeyDown(keyName);

      // 【误按键兼容】兼容键优先判定，与 keyhook 路径完全一致：
      // 短按放行本职（绝不 preventDefault），长按才触发录音
      if (handleCompatibleKeyDown(keyName)) return;

      // 与 keyhook 路径一致：独立记录修饰键状态
      if (ALL_MODIFIER_KEYS.has(keyName)) {
        pressedModifiersRef.current.add(keyName);
      }

      // 检查是否是修饰键（包含 macOS 的 Option 和 Cmd）
      const isModifierKey = ALL_MODIFIER_KEYS.has(keyName);

      // 【修复2】修饰键一律不阻止默认行为：它是 Ctrl+Enter / Ctrl+- 等组合键的底座，
      // 即使本身被设为单键快捷键也要放行，触发时机改到松开时判定。
      if (isModifierKey) {
        log.debug(`[DOM Keydown] ✅ 修饰键放行系统行为: ${keyName}`);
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
      noteKeyUp(keyName);

      // 【误按键兼容】兼容键松开：短按保持本职，长按结束录音
      if (handleCompatibleKeyUp(keyName)) return;

      if (ALL_MODIFIER_KEYS.has(keyName)) {
        pressedModifiersRef.current.delete(keyName);
      }

      // 【修复2】修饰键单键快捷键：松开时确认是否为单独按下
      resolveModifierRelease(keyName);

      // 【hold 模式】松开按键：若之前按下时已触发开始录音，现在触发结束
      if (interactionModeRef.current === 'hold' && relevantKeysRef.current.has(keyName)) {
        handleKeyRelease();
      }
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
      clearModifierCandidates();
      clearCompatibleCandidates();
      allPressedKeysRef.current.clear();
      // 清理焦点监听
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      // 仅在 Windows 上清理 DOM 键盘事件监听
      if (!isMacRef.current) {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
      }
    };
  }, [initializeKeyhook, clearKeyPressedState, checkShortcutMatch, noteKeyDown, noteKeyUp, resolveModifierRelease, clearModifierCandidates, clearCompatibleCandidates, handleCompatibleKeyDown, handleCompatibleKeyUp]);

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
    clearHoldState,
  };
}

/**
 * Register shortcuts for a list of scenes
 *
 * @param scenes Array of scenes to register shortcuts for
 * @param onShortcutTriggered Callback when any shortcut is triggered (sceneId, skipLlm)
 * @param isRecording Current recording state (used for double-tap detection)
 * @param interactionMode 录音交互方式：'tap'（默认，按一下开始/再按一下结束）或 'hold'（按住说话，松开结束）
 */
export function useSceneShortcuts(
  scenes: Scene[],
  onShortcutTriggered?: (sceneId: string, skipLlm: boolean) => void,
  isRecording?: boolean,
  interactionMode?: 'tap' | 'hold'
) {
  // 【误按键兼容】从场景配置派生兼容键绑定。仅启用、有主快捷键的场景参与；
  // 空字符串表示未设置兼容键。依赖字符串签名而非数组引用，保证映射不会因父组件重渲染反复重建。
  const scenesSignature = scenes.map(s => `${s.id}:${s.shortcut}:${s.enabled}:${s.compatibleKey ?? ''}`).join(',');
  const compatibleBindings = useMemo(() => {
    const bindings: Array<{ sceneId: string; compatibleKey: string; shortcut: string }> = [];
    for (const scene of scenes) {
      if (!scene.enabled || !scene.shortcut?.trim() || !scene.compatibleKey?.trim()) continue;
      bindings.push({
        sceneId: scene.id,
        compatibleKey: scene.compatibleKey.trim(),
        shortcut: scene.shortcut.trim(),
      });
    }
    return bindings;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenesSignature]);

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
    clearHoldState,
  } = useShortcut({ onShortcutTriggered, isRecording, interactionMode, compatibleBindings });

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
    clearHoldState,
  };
}
