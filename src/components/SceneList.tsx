import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { Scene } from '../types';
import SceneForm from './SceneForm';
import ShortcutErrorModal from './ShortcutErrorModal';
import ConfirmModal from './ui/ConfirmModal';
import { extractShortcutFromEvent, parseShortcutForDisplay } from '../utils/keyboard';
import { getSceneNameFromPromptType } from '../utils/i18n';
import { getLlmPromptPresets } from '../services/llm';
import { createLogger } from '../services/log';

// 创建日志记录器
const log = createLogger('SceneList');

interface SceneListProps {
  scenes?: Scene[];
  onEdit?: (scene: Scene) => void;
  onAdd?: () => void;
  onSave?: (scenes: Scene[]) => void;
  checkConflict?: (shortcut: string, excludeSceneId?: string) => string | null;
  tryRegisterShortcut?: (shortcut: string, sceneId: string) => Promise<{ success: boolean; errorType?: string; error?: string }>;
  setPaused?: (paused: boolean) => void;
  /** 是否正在录音（用于禁止切换快捷键） */
  isRecording?: boolean;
}


export default function SceneList({
  scenes = [],
  onEdit,
  onAdd,
  onSave,
  checkConflict,
  tryRegisterShortcut,
  setPaused,
  isRecording,
}: SceneListProps) {
  const { t } = useTranslation();
  const [localScenes, setLocalScenes] = useState<Scene[]>(scenes);
  const [showForm, setShowForm] = useState(false);
  const [editingScene, setEditingScene] = useState<Scene | null>(null);

  // For inline editing
  const [listeningShortcut, setListeningShortcut] = useState<string | null>(null); // scene id
  // 【误按键兼容】正在录入兼容键的场景 id（与主快捷键录入互斥）
  const [listeningCompatibleFor, setListeningCompatibleFor] = useState<string | null>(null);
  const [customPresets, setCustomPresets] = useState<Record<string, string>>({});

  // 组合键录制状态
  const [pressedModifiers, setPressedModifiers] = useState<string[]>([]);
  const pressedModifiersRef = useRef<string[]>([]);

  // For shortcut error modal
  const [shortcutError, setShortcutError] = useState<{
    shortcut: string;
    errorType: 'unsupported' | 'occupied' | 'unknown';
    errorMessage: string;
  } | null>(null);

  // For delete confirm modal
  const [deleteConfirm, setDeleteConfirm] = useState<{
    sceneId: string;
    sceneName: string;
  } | null>(null);

  // Move scene handlers (替代拖拽)
  const handleMoveUp = (index: number) => {
    if (index === 0) return; // 已经是第一个

    const newScenes = [...localScenes];
    const temp = newScenes[index - 1];
    newScenes[index - 1] = newScenes[index];
    newScenes[index] = temp;

    setLocalScenes(newScenes);
    if (onSave) {
      onSave(newScenes);
    }
  };

  // Ref for the listening timeout
  const listeningTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Ref for setPaused (to avoid stale closure)
  const setPausedRef = useRef(setPaused);

  // 平台检测（用于修饰键映射）
  const isMacRef = useRef<boolean>(false);

  // 初始化平台检测
  useEffect(() => {
    isMacRef.current = /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
  }, []);

  // Update setPaused ref
  useEffect(() => {
    setPausedRef.current = setPaused;
  }, [setPaused]);

  // Load custom presets
  useEffect(() => {
    const loadPresets = async () => {
      try {
        const presets = await getLlmPromptPresets();
        if (presets?.customPresets) {
          setCustomPresets(presets.customPresets);
        }
      } catch (err) {
        log.error(`Failed to load custom presets: ${err}`);
      }
    };
    loadPresets();
  }, []);

  // Update local scenes when prop changes
  useEffect(() => {
    setLocalScenes(scenes);
  }, [scenes]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (listeningTimeoutRef.current) {
        clearTimeout(listeningTimeoutRef.current);
      }
    };
  }, []);

  
  const handleAdd = () => {
    setEditingScene(null);
    setShowForm(true);
    if (onAdd) {
      onAdd();
    }
  };

  const handleEditName = (scene: Scene) => {
    setEditingScene(scene);
    setShowForm(true);
    if (onEdit) {
      onEdit(scene);
    }
  };

  const handleSave = (scene: Scene) => {
    // Calculate new scenes first
    const existing = localScenes.find((s) => s.id === scene.id);
    let newScenes: Scene[];
    if (existing) {
      newScenes = localScenes.map((s) => (s.id === scene.id ? scene : s));
    } else {
      newScenes = [...localScenes, scene];
    }

    // Update local state
    setLocalScenes(newScenes);

    setShowForm(false);
    setEditingScene(null);

    if (onSave) {
      onSave(newScenes);
    }
  };

  const handleCancel = () => {
    setShowForm(false);
    setEditingScene(null);
  };

  const handleDelete = (sceneId: string) => {
    const scene = localScenes.find(s => s.id === sceneId);
    if (!scene) return;

    const sceneName = getSceneNameFromPromptType(scene.promptType, scene.customPrompt, t, customPresets) || t('sceneList.defaultSceneName');

    setDeleteConfirm({ sceneId, sceneName });
  };

  const confirmDelete = () => {
    if (!deleteConfirm) return;

    const newScenes = localScenes.filter((s) => s.id !== deleteConfirm.sceneId);
    setLocalScenes(newScenes);

    if (onSave) {
      onSave(newScenes);
    }

    setDeleteConfirm(null);
  };

  // Handle shortcut key capture
  const handleShortcutClick = useCallback((scene: Scene) => {
    // 如果正在录音，禁止切换快捷键
    if (isRecording) {
      log.warn('Cannot change shortcut while recording');
      return;
    }

    log.debug(`[handleShortcutClick] 开始录制快捷键，sceneId=${scene.id}`);

    // 取消兼容键录入，保持两种录入互斥
    setListeningCompatibleFor(null);

    // 立即暂停全局快捷键监听（同步操作，避免 keyhook 在 useEffect 执行前捕获按键）
    // 注意：必须在设置 listeningShortcut 之前暂停
    if (setPaused) {
      log.debug(`[handleShortcutClick] 调用 setPaused(true)`);
      setPaused(true);
    }
    setPausedRef.current?.(true);

    // Cancel any existing listening
    if (listeningTimeoutRef.current) {
      clearTimeout(listeningTimeoutRef.current);
    }

    // 重置修饰键状态
    setPressedModifiers([]);
    pressedModifiersRef.current = [];

    // Start listening for this scene
    setListeningShortcut(scene.id);

    // Auto-cancel after 10 seconds（给用户更多时间来录制组合键）
    listeningTimeoutRef.current = setTimeout(() => {
      log.debug(`[handleShortcutClick] 录制超时，自动取消`);
      setListeningShortcut(null);
      setPressedModifiers([]);
      pressedModifiersRef.current = [];
      if (setPaused) {
        setPaused(false);
      }
      setPausedRef.current?.(false);
    }, 10000);
  }, [isRecording, setPaused]);

  // 【误按键兼容】校验兼容键是否与已有主快捷键/其它兼容键冲突
  // 兼容键只接受单键（不含组合），需与主快捷键的最后一个键及所有兼容键都不同
  const checkCompatibleConflict = useCallback((key: string, excludeSceneId?: string): string | null => {
    for (const scene of localScenes) {
      if (scene.compatibleKey === key && scene.id !== excludeSceneId) {
        return t('sceneList.compatibleConflictKey', { key });
      }
      if (scene.shortcut?.trim()) {
        const parts = scene.shortcut.split('+').map(s => s.trim()).filter(Boolean);
        const mainKey = parts[parts.length - 1];
        if (mainKey === key) {
          return t('sceneList.compatibleConflictShortcut', { key });
        }
      }
    }
    return null;
  }, [localScenes, t]);

  // 【误按键兼容】开始录入兼容键（与主快捷键录入互斥）
  const handleCompatibleClick = useCallback((scene: Scene) => {
    if (isRecording) {
      log.warn('Cannot change compatible key while recording');
      return;
    }
    // 先取消主快捷键录入
    setListeningShortcut(null);
    if (setPaused) setPaused(true);
    setPausedRef.current?.(true);

    if (listeningTimeoutRef.current) clearTimeout(listeningTimeoutRef.current);
    setListeningCompatibleFor(scene.id);
    listeningTimeoutRef.current = setTimeout(() => {
      setListeningCompatibleFor(null);
      setPausedRef.current?.(false);
    }, 10000);
  }, [isRecording, setPaused]);

  // 【误按键兼容】清除兼容键
  const handleClearCompatible = useCallback((sceneId: string) => {
    if (isRecording) return;
    const newScenes = localScenes.map(s => s.id === sceneId ? { ...s, compatibleKey: undefined } : s);
    setLocalScenes(newScenes);
    if (onSave) onSave(newScenes);
    log.info(`[SceneList] 已清除场景 ${sceneId} 的兼容键`);
  }, [isRecording, localScenes, onSave]);

  // 取消场景快捷键：保留场景但解除按键绑定
  const handleClearShortcut = useCallback((sceneId: string) => {
    if (isRecording) {
      log.warn('Cannot clear shortcut while recording');
      return;
    }

    const scene = localScenes.find(s => s.id === sceneId);
    if (!scene || !scene.shortcut) return;

    const newScenes = localScenes.map(s =>
      s.id === sceneId ? { ...s, shortcut: '' } : s
    );
    setLocalScenes(newScenes);

    // 若正好在录制该场景的快捷键，先取消录制并恢复全局监听
    if (listeningShortcut === sceneId) {
      if (listeningTimeoutRef.current) {
        clearTimeout(listeningTimeoutRef.current);
        listeningTimeoutRef.current = null;
      }
      setListeningShortcut(null);
      setPressedModifiers([]);
      pressedModifiersRef.current = [];
      setPausedRef.current?.(false);
    }

    // 保存后会由 useSceneShortcuts 重新注册（空快捷键会被跳过）
    if (onSave) {
      onSave(newScenes);
    }
    log.info(`[SceneList] 已取消场景 ${sceneId} 的快捷键: ${scene.shortcut}`);
  }, [isRecording, localScenes, listeningShortcut, onSave]);

  // 修饰键列表（DOM 事件中 e.key 的可能值）
  const MODIFIER_KEYS = ['Control', 'Shift', 'Alt', 'Meta'];

  // 判断是否为修饰键
  const isModifierKey = (key: string): boolean => {
    return MODIFIER_KEYS.some(mod => key === mod || key.startsWith(mod));
  };

  // 规范化修饰键名称（平台相关）
  const normalizeModifierName = (e: KeyboardEvent): string => {
    // 根据 e.code 和 e.location 区分左右修饰键
    if (e.key === 'Control') {
      return e.location === 2 ? 'RightCtrl' : 'LeftCtrl';
    }
    if (e.key === 'Shift') {
      return e.location === 2 ? 'RightShift' : 'LeftShift';
    }
    if (e.key === 'Alt') {
      // macOS 上 Alt 对应 Option 键
      if (isMacRef.current) {
        return e.location === 2 ? 'RightOption' : 'LeftOption';
      }
      return e.location === 2 ? 'RightAlt' : 'LeftAlt';
    }
    if (e.key === 'Meta') {
      // macOS 上 Meta 对应 Cmd 键
      if (isMacRef.current) {
        return e.location === 2 ? 'RightCmd' : 'LeftCmd';
      }
      return e.location === 2 ? 'RightWindows' : 'LeftWindows';
    }
    return e.key;
  };

  // Keydown handler for shortcut capture
  const handleKeyDown = useCallback(async (e: KeyboardEvent) => {
    // 【误按键兼容】兼容键录入分支：只接受单键，不支持组合键
    if (listeningCompatibleFor) {
      e.preventDefault();
      e.stopPropagation();
      log.debug(`[SceneList handleKeyDown] 兼容键录入: key=${e.key}, code=${e.code}`);

      if (e.key === 'Escape') {
        setListeningCompatibleFor(null);
        if (listeningTimeoutRef.current) clearTimeout(listeningTimeoutRef.current);
        if (setPaused) setPaused(false);
        setPausedRef.current?.(false);
        return;
      }

      // 修饰键按下时提示：兼容键仅支持单键，组合键无意义
      if (isModifierKey(e.key)) {
        setShortcutError({
          shortcut: e.key,
          errorType: 'unsupported',
          errorMessage: t('sceneList.compatibleComboUnsupported'),
        });
        setListeningCompatibleFor(null);
        if (listeningTimeoutRef.current) clearTimeout(listeningTimeoutRef.current);
        if (setPaused) setPaused(false);
        setPausedRef.current?.(false);
        return;
      }

      const mainKey = extractShortcutFromEvent(e);
      if (!mainKey) return;

      const conflict = checkCompatibleConflict(mainKey, listeningCompatibleFor);
      if (conflict) {
        setShortcutError({
          shortcut: mainKey,
          errorType: 'occupied',
          errorMessage: conflict,
        });
        setListeningCompatibleFor(null);
        if (listeningTimeoutRef.current) clearTimeout(listeningTimeoutRef.current);
        if (setPaused) setPaused(false);
        setPausedRef.current?.(false);
        return;
      }

      const newScenes = localScenes.map(s => s.id === listeningCompatibleFor ? { ...s, compatibleKey: mainKey } : s);
      setLocalScenes(newScenes);
      if (onSave) onSave(newScenes);
      setListeningCompatibleFor(null);
      if (listeningTimeoutRef.current) clearTimeout(listeningTimeoutRef.current);
      if (setPaused) setPaused(false);
      setPausedRef.current?.(false);
      log.info(`[SceneList] 已为场景 ${listeningCompatibleFor} 设置兼容键: ${mainKey}`);
      return;
    }

    if (!listeningShortcut) return;

    log.debug(`[SceneList handleKeyDown] 按键事件: key=${e.key}, code=${e.code}, location=${e.location}`);

    e.preventDefault();
    e.stopPropagation();

    // Escape 取消录制
    if (e.key === 'Escape') {
      log.debug(`[SceneList handleKeyDown] Escape 按下，取消录制`);
      setListeningShortcut(null);
      setPressedModifiers([]);
      pressedModifiersRef.current = [];
      if (listeningTimeoutRef.current) {
        clearTimeout(listeningTimeoutRef.current);
      }
      // 恢复全局快捷键监听
      if (setPaused) {
        setPaused(false);
      }
      setPausedRef.current?.(false);
      return;
    }

    // 检测修饰键按下 - 只记录，不触发完成
    log.debug(`[SceneList handleKeyDown] 检查是否为修饰键: isModifierKey(${e.key}) = ${isModifierKey(e.key)}`);
    if (isModifierKey(e.key)) {
      const modKey = normalizeModifierName(e);
      if (!pressedModifiersRef.current.includes(modKey)) {
        pressedModifiersRef.current = [...pressedModifiersRef.current, modKey];
        setPressedModifiers([...pressedModifiersRef.current]);
        log.debug(`修饰键按下: ${modKey}, 当前修饰键列表: ${pressedModifiersRef.current.join('+')}`);
      }
      log.debug(`[SceneList handleKeyDown] 修饰键，继续监听`);
      return; // 继续监听，等待非修饰键
    }

    // 非修饰键按下 - 生成快捷键
    const mainKey = extractShortcutFromEvent(e);
    log.debug(`[SceneList handleKeyDown] 非修饰键: mainKey=${mainKey}, 当前修饰键列表: ${pressedModifiersRef.current.join('+')}`);
    if (!mainKey) {
      log.debug(`无法识别的按键: ${e.key}`);
      return;
    }

    // 组合快捷键：修饰键 + 主键
    let newShortcut = mainKey;
    if (pressedModifiersRef.current.length > 0) {
      newShortcut = [...pressedModifiersRef.current, mainKey].join('+');
      log.info(`组合键录制完成: ${newShortcut}`);
    } else {
      log.info(`单键录制完成: ${newShortcut}`);
    }

    // Find the scene being edited
    const scene = localScenes.find(s => s.id === listeningShortcut);
    if (!scene) return;

    // Check conflict
    if (checkConflict) {
      const conflict = checkConflict(newShortcut, scene.id);
      if (conflict) {
        setListeningShortcut(null);
        setPressedModifiers([]);
        pressedModifiersRef.current = [];
        if (listeningTimeoutRef.current) {
          clearTimeout(listeningTimeoutRef.current);
        }
        // 恢复全局快捷键监听
        if (setPaused) {
          setPaused(false);
        }
        setPausedRef.current?.(false);
        // 使用产品风格的错误提示框
        setShortcutError({
          shortcut: newShortcut,
          errorType: 'occupied',
          errorMessage: conflict,
        });
        return;
      }
    }

    // Try register before saving
    if (tryRegisterShortcut) {
      const result = await tryRegisterShortcut(newShortcut, scene.id);
      if (!result.success) {
        setShortcutError({
          shortcut: newShortcut,
          errorType: (result.errorType as 'unsupported' | 'occupied' | 'unknown') || 'unknown',
          errorMessage: result.error || '',
        });
        setListeningShortcut(null);
        setPressedModifiers([]);
        pressedModifiersRef.current = [];
        if (listeningTimeoutRef.current) {
          clearTimeout(listeningTimeoutRef.current);
        }
        // 恢复全局快捷键监听
        if (setPaused) {
          setPaused(false);
        }
        setPausedRef.current?.(false);
        return;
      }
    }

    // Update the scene with new shortcut
    const updatedScene = { ...scene, shortcut: newShortcut };

    // Calculate new scenes first
    const newScenes = localScenes.map((s) => (s.id === updatedScene.id ? updatedScene : s));

    setLocalScenes(newScenes);

    if (onSave) {
      onSave(newScenes);
    }

    setListeningShortcut(null);
    setPressedModifiers([]);
    pressedModifiersRef.current = [];
    if (listeningTimeoutRef.current) {
      clearTimeout(listeningTimeoutRef.current);
    }
    // 恢复全局快捷键监听
    if (setPaused) {
      setPaused(false);
    }
    setPausedRef.current?.(false);
  }, [listeningShortcut, listeningCompatibleFor, localScenes, checkConflict, checkCompatibleConflict, onSave, tryRegisterShortcut, setPaused, t]);

  // Keyup handler - 清除修饰键状态，并在所有修饰键松开时保存快捷键
  const handleKeyUp = useCallback(async (e: KeyboardEvent) => {
    // 兼容键在 keydown 即完成录入，keyup 不参与
    if (listeningCompatibleFor) return;
    if (!listeningShortcut) return;

    // 修饰键释放时，从列表中移除
    if (isModifierKey(e.key)) {
      const modKey = normalizeModifierName(e);

      // 保存松开前的修饰键列表（用于生成快捷键）
      const modifiersBeforeRelease = [...pressedModifiersRef.current];

      // 从列表中移除当前松开的键
      pressedModifiersRef.current = pressedModifiersRef.current.filter(k => k !== modKey);
      setPressedModifiers([...pressedModifiersRef.current]);

      // 如果所有修饰键都松开了，且之前有修饰键被按下，就设置快捷键
      // 例如：只按了右 Alt 松开 → 设置 "RightAlt"
      //       按了 Ctrl+Shift 松开 → 设置组合
      if (modifiersBeforeRelease.length > 0 && pressedModifiersRef.current.length === 0) {
        // 取消超时
        if (listeningTimeoutRef.current) {
          clearTimeout(listeningTimeoutRef.current);
        }

        // 生成快捷键：使用松开前的修饰键列表
        const shortcutToSet = modifiersBeforeRelease.length === 1
          ? modifiersBeforeRelease[0]
          : modifiersBeforeRelease.join('+');

        log.info(`[SceneList handleKeyUp] 修饰键松开，设置快捷键: ${shortcutToSet}`);

        // Find the scene being edited
        const scene = localScenes.find(s => s.id === listeningShortcut);
        if (scene && scene.shortcut !== shortcutToSet) {
          // Check conflict
          if (checkConflict) {
            const conflict = checkConflict(shortcutToSet, scene.id);
            if (conflict) {
              setListeningShortcut(null);
              setPressedModifiers([]);
              pressedModifiersRef.current = [];
              // 恢复全局快捷键监听
              if (setPaused) {
                setPaused(false);
              }
              setPausedRef.current?.(false);
              // 使用产品风格的错误提示框
              setShortcutError({
                shortcut: shortcutToSet,
                errorType: 'occupied',
                errorMessage: conflict,
              });
              return;
            }
          }

          // Try register before saving
          if (tryRegisterShortcut) {
            const result = await tryRegisterShortcut(shortcutToSet, scene.id);
            if (!result.success) {
              setShortcutError({
                shortcut: shortcutToSet,
                errorType: (result.errorType as 'unsupported' | 'occupied' | 'unknown') || 'unknown',
                errorMessage: result.error || '',
              });
              setListeningShortcut(null);
              setPressedModifiers([]);
              pressedModifiersRef.current = [];
              // 恢复全局快捷键监听
              if (setPaused) {
                setPaused(false);
              }
              setPausedRef.current?.(false);
              return;
            }
          }

          // Update the scene with new shortcut
          const updatedScene = { ...scene, shortcut: shortcutToSet };

          // Calculate new scenes first
          const newScenes = localScenes.map((s) => (s.id === updatedScene.id ? updatedScene : s));

          setLocalScenes(newScenes);

          if (onSave) {
            onSave(newScenes);
          }
        }

        setListeningShortcut(null);
        setPressedModifiers([]);
        pressedModifiersRef.current = [];
        // 恢复全局快捷键监听
        if (setPaused) {
          setPaused(false);
        }
        setPausedRef.current?.(false);
      }
    }
  }, [listeningShortcut, localScenes, checkConflict, onSave, tryRegisterShortcut, setPaused]);

  // Attach global keydown/keyup listener when in listening mode
  // 【误按键兼容】主快捷键录入(listeningShortcut)与兼容键录入(listeningCompatibleFor)
  // 共用同一套 keydown/keyup 捕获（handleKeyDown 内部分流），所以这里任一处于录入态
  // 都必须挂上监听器，否则兼容键等待时按键事件根本进不来。
  useEffect(() => {
    if (listeningShortcut || listeningCompatibleFor) {
      // 录入菜单键（Apps/ContextMenu）时，浏览器会紧接着弹出右键菜单，需要一并拦掉
      const preventContextMenu = (e: MouseEvent) => {
        e.preventDefault();
      };
      window.addEventListener('keydown', handleKeyDown, true);
      window.addEventListener('keyup', handleKeyUp, true);
      window.addEventListener('contextmenu', preventContextMenu, true);
      return () => {
        window.removeEventListener('keydown', handleKeyDown, true);
        window.removeEventListener('keyup', handleKeyUp, true);
        window.removeEventListener('contextmenu', preventContextMenu, true);
      };
    }
  }, [listeningShortcut, listeningCompatibleFor, handleKeyDown, handleKeyUp]);

  // Render scene list
  const renderSceneList = () => (
    <div className="scene-list">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-base font-semibold text-gray-900">{t('sceneList.title')}</h2>
        <button
          onClick={handleAdd}
          className="px-4 py-2 text-sm font-medium text-white bg-gray-700 hover:bg-gray-800 rounded-lg transition-all duration-200 active:scale-95"
        >
          {t('sceneList.addScene')}
        </button>
      </div>

      {localScenes.length === 0 ? (
        <div className="text-center py-12 text-gray-400 bg-gray-50 rounded-xl border border-gray-100">
          <div className="text-4xl mb-3">🎤</div>
          <p>{t('sceneList.noScenes')}</p>
          <p className="text-sm mt-1">{t('sceneList.noScenesHint')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {localScenes.map((scene, index) => {
            const isListening = listeningShortcut === scene.id;
            // 录音时禁止切换快捷键
            const isShortcutDisabled = isRecording && !isListening;
            const { prefix, main } = parseShortcutForDisplay(scene.shortcut, t);

            // 格式化当前按下的修饰键用于显示
            const formatPressedModifiers = () => {
              if (pressedModifiers.length === 0) return '';
              return pressedModifiers.map(mod => {
                // 简化显示：LeftCtrl -> Ctrl, RightShift -> Shift
                if (mod.startsWith('Left') || mod.startsWith('Right')) {
                  const base = mod.slice(4); // 去掉 Left/Right 前缀
                  if (base === 'Windows') return 'Win';
                  if (base === 'Alt') return 'Alt';
                  return base;
                }
                return mod;
              }).join(' + ') + ' + ';
            };

            return (
              <div
                key={scene.id}
                className={`relative flex items-center justify-between p-3 rounded-xl border transition-all duration-200 bg-white border-gray-100 ${isListening ? 'ring-2 ring-amber-400 ring-offset-2' : ''}`}
              >
                {/* Scene Info */}
                <div className="flex-1 flex items-center gap-4">
                  {/* Shortcut - Click to capture or show listening state */}
                  <button
                    onClick={() => !isListening && !isShortcutDisabled && handleShortcutClick(scene)}
                    className={`flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-mono transition-all duration-200 min-w-[72px] justify-center ${
                      isListening
                        ? 'bg-amber-100 text-amber-700 animate-pulse'
                        : isShortcutDisabled
                        ? 'bg-gray-50 text-gray-400 cursor-not-allowed'
                        : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                    }`}
                    title={isListening ? t('home.pressAnyKey') : isShortcutDisabled ? t('sceneList.cannotChangeWhileRecording') : t('sceneList.clickToChangeShortcut')}
                  >
                    {isListening ? (
                      <>
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 18v-5.25m0 0a6.01 6.01 0 001.5-.189m-1.5.189a6.01 6.01 0 01-1.5-.189m3.75 7.478a12.06 12.06 0 01-4.5 0m3.75 2.383a14.406 14.406 0 01-3 0M14.25 18v-.192c0-.983.658-1.823 1.508-2.316a7.5 7.5 0 10-7.517 0c.85.493 1.509 1.333 1.509 2.316V18" />
                        </svg>
                        <span className="text-xs">
                          {pressedModifiers.length > 0 ? formatPressedModifiers() : t('sceneList.pressKey')}
                        </span>
                      </>
                    ) : !scene.shortcut ? (
                      // 未绑定快捷键：保留场景，但不参与监听
                      <span className="text-[11px] font-normal text-gray-400">
                        {t('sceneList.noShortcut')}
                      </span>
                    ) : prefix ? (
                      // 有前缀（左/右修饰键）：前缀小字，主键名大字
                      <div className="flex flex-col items-center leading-tight">
                        <span className="text-[10px] font-medium opacity-70">{prefix}</span>
                        <span className="text-sm font-bold">{main}</span>
                      </div>
                    ) : (
                      // 普通键：直接显示
                      main
                    )}
                  </button>

                  {/* 【误按键兼容】兼容键录入键帽 */}
                  {scene.shortcut && (
                    <div className="relative shrink-0">
                      <button
                        onClick={() => !isRecording && handleCompatibleClick(scene)}
                        disabled={isRecording}
                        className={`h-[38px] px-2.5 rounded-lg text-xs font-mono transition-all duration-200 flex items-center justify-center gap-1 min-w-[64px] ${
                          listeningCompatibleFor === scene.id
                            ? 'bg-emerald-100 text-emerald-700 animate-pulse ring-2 ring-emerald-300'
                            : isRecording
                            ? 'bg-gray-50 text-gray-400 cursor-not-allowed'
                            : scene.compatibleKey
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-gray-50 text-gray-400 border border-dashed border-gray-300 hover:bg-gray-100 hover:text-gray-600'
                        }`}
                        title={isRecording ? t('sceneList.cannotChangeWhileRecording') : t('sceneList.compatibleKeyTitle')}
                      >
                        {listeningCompatibleFor === scene.id ? (
                          <span className="whitespace-nowrap text-[11px]">{t('sceneList.pressKey')}</span>
                        ) : scene.compatibleKey ? (
                          (() => {
                            const { main } = parseShortcutForDisplay(scene.compatibleKey, t);
                            return <span>{main}</span>;
                          })()
                        ) : (
                          <span className="whitespace-nowrap text-[11px]">+{t('sceneList.compatibleKeyShort')}</span>
                        )}
                      </button>
                      {scene.compatibleKey && !isRecording && (
                        <button
                          onClick={() => handleClearCompatible(scene.id)}
                          className="absolute -top-1.5 -right-1.5 w-4 h-4 flex items-center justify-center rounded-full bg-gray-100 text-gray-400 hover:bg-red-500 hover:text-white transition-colors text-[11px] leading-none shadow-sm"
                          title={t('sceneList.clearCompatibleKey')}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  )}

                  {/* Scene Name + Description */}
                  <div className="flex-1">
                    <div className="font-medium text-sm text-gray-900">
                      {getSceneNameFromPromptType(scene.promptType, scene.customPrompt, t, customPresets) || t('sceneList.selectPrompt')}
                    </div>
                    {/* 提示词描述 */}
                    {scene.promptType && ['lightPolish', 'translate', 'optimizePrompt', 'professionalPolish', 'meetingSecretary'].includes(scene.promptType) && (
                      <p className="text-xs text-gray-500 mt-0.5">
                        {t(`llmConfig.promptTypeDescs.${scene.promptType}`)}
                      </p>
                    )}
                  </div>

                  {/* Move Up Button */}
                  {index > 0 && (
                    <button
                      onClick={() => handleMoveUp(index)}
                      className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-all duration-200"
                      title={t('sceneList.moveUp')}
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                      </svg>
                    </button>
                  )}

                  {/* Edit Button */}
                  <button
                    onClick={() => handleEditName(scene)}
                    className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-all duration-200"
                    title={t('sceneList.clickToEdit')}
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
                    </svg>
                  </button>
                </div>

                {/* Right side: Clear shortcut / Delete */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => handleClearShortcut(scene.id)}
                    disabled={!scene.shortcut || isRecording}
                    className="p-1.5 text-gray-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-gray-400"
                    title={isRecording ? t('sceneList.cannotChangeWhileRecording') : t('sceneList.clearShortcut')}
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 20.25c4.97 0 9-4.03 9-9s-4.03-9-9-9-9 4.03-9 9 4.03 9 9 9zM9.75 9.75l4.5 4.5m0-4.5l-4.5 4.5" />
                    </svg>
                  </button>
                  <button
                    onClick={() => handleDelete(scene.id)}
                    className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all duration-200"
                    title={t('sceneList.deleteScene')}
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Hint text */}
      <div className="mt-6 p-4 bg-gray-100 border border-gray-200 rounded-xl">
        <div className="flex items-center">
          <div className="flex-shrink-0">
            <svg className="w-5 h-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="ml-3">
            <p className="text-sm text-gray-700">
              {t('sceneList.hint')}
            </p>
            <p className="text-sm text-gray-500 mt-1.5">
              {t('sceneList.compatibleHint')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {renderSceneList()}

      {/* Add/Edit Scene Modal */}
      {showForm && (
        <SceneForm
          scene={editingScene}
          onSave={handleSave}
          onCancel={handleCancel}
          checkConflict={checkConflict}
          setPaused={setPaused}
        />
      )}

      {/* Shortcut Error Modal */}
      {shortcutError && (
        <ShortcutErrorModal
          isOpen={!!shortcutError}
          shortcut={shortcutError.shortcut}
          errorType={shortcutError.errorType}
          errorMessage={shortcutError.errorMessage}
          onClose={() => setShortcutError(null)}
        />
      )}

      {/* Delete Confirm Modal */}
      <ConfirmModal
        isOpen={!!deleteConfirm}
        title={t('sceneList.deleteConfirmTitle')}
        message={t('sceneList.deleteConfirmMessage', { name: deleteConfirm?.sceneName || '' })}
        confirmText={t('sceneList.delete')}
        cancelText={t('common.cancel')}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteConfirm(null)}
      />
    </>
  );
}
