/**
 * Keyboard utility functions for shortcut handling
 */
import i18n from '../i18n';

/**
 * Windows 键码映射表
 * 与 Rust keyhook 插件返回的 raw_code 对应
 */
const WINDOWS_KEY_MAP: Record<number, string> = {
  // 修饰键（左右区分）- 使用虚拟键码
  0xA0: 'LeftShift',      // 160
  0xA1: 'RightShift',     // 161
  0xA2: 'LeftCtrl',       // 162
  0xA3: 'RightCtrl',      // 163
  0xA4: 'LeftAlt',        // 164
  0xA5: 'RightAlt',       // 165
  0x5B: 'LeftWindows',    // 91
  0x5C: 'RightWindows',   // 92

  // 数字键 0-9 (主键盘上方)
  0x30: 'Digit0',         // 48
  0x31: 'Digit1',         // 49
  0x32: 'Digit2',         // 50
  0x33: 'Digit3',         // 51
  0x34: 'Digit4',         // 52
  0x35: 'Digit5',         // 53
  0x36: 'Digit6',         // 54
  0x37: 'Digit7',         // 55
  0x38: 'Digit8',         // 56
  0x39: 'Digit9',         // 57

  // 字母键 A-Z
  0x41: 'KeyA',           // 65
  0x42: 'KeyB',           // 66
  0x43: 'KeyC',           // 67
  0x44: 'KeyD',           // 68
  0x45: 'KeyE',           // 69
  0x46: 'KeyF',           // 70
  0x47: 'KeyG',           // 71
  0x48: 'KeyH',           // 72
  0x49: 'KeyI',           // 73
  0x4A: 'KeyJ',           // 74
  0x4B: 'KeyK',           // 75
  0x4C: 'KeyL',           // 76
  0x4D: 'KeyM',           // 77
  0x4E: 'KeyN',           // 78
  0x4F: 'KeyO',           // 79
  0x50: 'KeyP',           // 80
  0x51: 'KeyQ',           // 81
  0x52: 'KeyR',           // 82
  0x53: 'KeyS',           // 83
  0x54: 'KeyT',           // 84
  0x55: 'KeyU',           // 85
  0x56: 'KeyV',           // 86
  0x57: 'KeyW',           // 87
  0x58: 'KeyX',           // 88
  0x59: 'KeyY',           // 89
  0x5A: 'KeyZ',           // 90

  // 标点符号键
  0xBA: 'Semicolon',      // 186 ; :
  0xBB: 'Equal',          // 187 = +
  0xBC: 'Comma',          // 188 , <
  0xBD: 'Minus',          // 189 - _
  0xBE: 'Period',         // 190 . >
  0xBF: 'Slash',          // 191 / ?
  0xC0: 'Backquote',      // 192 ` ~
  0xDB: 'BracketLeft',    // 219 [ {
  0xDC: 'Backslash',      // 220 \ |
  0xDD: 'BracketRight',   // 221 ] }
  0xDE: 'Quote',          // 222 ' "

  // 功能键 F1-F24
  0x70: 'F1',             // 112
  0x71: 'F2',             // 113
  0x72: 'F3',             // 114
  0x73: 'F4',             // 115
  0x74: 'F5',             // 116
  0x75: 'F6',             // 117
  0x76: 'F7',             // 118
  0x77: 'F8',             // 119
  0x78: 'F9',             // 120
  0x79: 'F10',            // 121
  0x7A: 'F11',            // 122
  0x7B: 'F12',            // 123
  0x7C: 'F13',            // 124
  0x7D: 'F14',            // 125
  0x7E: 'F15',            // 126
  0x7F: 'F16',            // 127
  0x80: 'F17',            // 128
  0x81: 'F18',            // 129
  0x82: 'F19',            // 130
  0x83: 'F20',            // 131
  0x84: 'F21',            // 132
  0x85: 'F22',            // 133
  0x86: 'F23',            // 134
  0x87: 'F24',            // 135

  // 特殊键
  0x08: 'Backspace',      // 8
  0x09: 'Tab',            // 9
  0x0D: 'Enter',          // 13
  0x1B: 'Escape',         // 27
  0x20: 'Space',          // 32

  // 方向键
  0x25: 'ArrowLeft',      // 37
  0x26: 'ArrowUp',        // 38
  0x27: 'ArrowRight',     // 39
  0x28: 'ArrowDown',      // 40

  // 导航键
  0x21: 'PageUp',         // 33
  0x22: 'PageDown',       // 34
  0x23: 'End',            // 35
  0x24: 'Home',           // 36
};

/**
 * macOS 键码映射表
 */
const MACOS_KEY_MAP: Record<number, string> = {
  // 修饰键（左右区分）
  56: 'LeftShift',
  60: 'RightShift',
  59: 'LeftCtrl',
  62: 'RightCtrl',
  58: 'LeftOption',
  61: 'RightOption',
  55: 'LeftCmd',
  54: 'RightCmd',
  63: 'Fn',
  // 功能键 F1-F12
  122: 'F1',
  120: 'F2',
  99: 'F3',
  118: 'F4',
  96: 'F5',
  97: 'F6',
  98: 'F7',
  100: 'F8',
  101: 'F9',
  109: 'F10',
  103: 'F11',
  111: 'F12',
  // 特殊键
  36: 'Enter',
  48: 'Tab',
  49: 'Space',
  51: 'Backspace',
  53: 'Escape',
  // 方向键
  123: 'ArrowLeft',
  124: 'ArrowRight',
  125: 'ArrowDown',
  126: 'ArrowUp',
  // 导航键
  115: 'Home',
  119: 'End',
  116: 'PageUp',
  121: 'PageDown',
  // 标点符号键（macOS 键码）
  47: 'Period',        // . >
  43: 'Comma',         // , <
  44: 'Slash',         // / ?
  41: 'Semicolon',     // ; :
  42: 'Backslash',     // \ |
  33: 'BracketLeft',   // [ {
  30: 'BracketRight',  // ] }
  39: 'Quote',         // ' "
  50: 'Backquote',     // ` ~
  27: 'Minus',         // - _
  24: 'Equal',         // = +
};

/**
 * 将 keyhook 的 keycode 转换为快捷键标识符
 * @param keycode keyhook 返回的标准化键名（如 LeftCtrl、KeyA、Digit1）
 * @param rawCode 原始键码
 * @param isMac 是否为 macOS
 */
export function mapKeycodeToShortcut(keycode: string, rawCode: number, isMac: boolean): string | null {
  // 修饰键直接返回
  if (['LeftCtrl', 'RightCtrl', 'LeftShift', 'RightShift', 'LeftAlt', 'RightAlt',
       'LeftWindows', 'RightWindows', 'LeftOption', 'RightOption', 'LeftCmd', 'RightCmd', 'Fn'].includes(keycode)) {
    return keycode;
  }

  // 功能键 F1-F24
  if (/^F\d+$/.test(keycode)) {
    return keycode;
  }

  // 特殊键
  if (['Backspace', 'Tab', 'Enter', 'Escape', 'Space',
       'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown',
       'PageUp', 'PageDown', 'Home', 'End'].includes(keycode)) {
    return keycode;
  }

  // 字母键 KeyA -> A
  if (keycode.startsWith('Key') && keycode.length === 4) {
    return keycode.slice(3); // KeyA -> A
  }

  // 数字键 Digit0 -> 0
  if (keycode.startsWith('Digit') && keycode.length === 6) {
    return keycode.slice(5); // Digit0 -> 0
  }

  // 标点符号键 - 直接返回标准名称（与数字键、字母键格式一致）
  const punctuationNames = ['Comma', 'Period', 'Slash', 'Semicolon', 'Quote', 'BracketLeft', 'BracketRight', 'Backslash', 'Minus', 'Equal', 'Backquote'];
  if (punctuationNames.includes(keycode)) {
    return keycode;
  }

  // macOS 字母键（使用 rawCode）-> 返回 KeyA 格式
  if (isMac && rawCode >= 0 && rawCode <= 51) {
    const letterMap: Record<number, string> = {
      0: 'KeyA', 1: 'KeyS', 2: 'KeyD', 3: 'KeyF', 4: 'KeyH', 5: 'KeyG', 6: 'KeyZ', 7: 'KeyX',
      8: 'KeyC', 9: 'KeyV', 11: 'KeyB', 12: 'KeyQ', 13: 'KeyW', 14: 'KeyE', 15: 'KeyR',
      16: 'KeyY', 17: 'KeyT', 31: 'KeyO', 32: 'KeyU', 34: 'KeyI', 35: 'KeyP', 37: 'KeyL',
      38: 'KeyJ', 40: 'KeyK', 45: 'KeyN', 46: 'KeyM',
    };
    if (letterMap[rawCode]) return letterMap[rawCode];
  }

  // macOS 数字键（使用 rawCode）-> 返回 Digit0 格式
  if (isMac && rawCode >= 18 && rawCode <= 29) {
    const digitMap: Record<number, string> = {
      18: 'Digit1', 19: 'Digit2', 20: 'Digit3', 21: 'Digit4', 23: 'Digit5', 22: 'Digit6',
      26: 'Digit7', 28: 'Digit8', 25: 'Digit9', 29: 'Digit0',
    };
    if (digitMap[rawCode]) return digitMap[rawCode];
  }

  // macOS 标点符号键（keyhook 返回 "Other"）-> 使用 rawCode 查找
  if (isMac && keycode === 'Other') {
    const keyName = MACOS_KEY_MAP[rawCode];
    if (keyName) {
      // 返回标准名称格式（如 Comma、Period）
      return keyName;
    }
  }

  return null;
}

/**
 * 将原始键码映射到标准化按键名称
 * @param rawCode 原始键码
 * @param isMac 是否为 macOS
 * @deprecated 使用 mapKeycodeToShortcut 代替
 */
export function mapRawCodeToKeyName(rawCode: number, isMac: boolean): string | null {
  if (isMac) {
    // macOS: 字母键码范围 -> 返回 KeyA 格式
    if (rawCode >= 0 && rawCode <= 51) {
      const letterMap: Record<number, string> = {
        0: 'KeyA', 1: 'KeyS', 2: 'KeyD', 3: 'KeyF', 4: 'KeyH', 5: 'KeyG', 6: 'KeyZ', 7: 'KeyX',
        8: 'KeyC', 9: 'KeyV', 11: 'KeyB', 12: 'KeyQ', 13: 'KeyW', 14: 'KeyE', 15: 'KeyR',
        16: 'KeyY', 17: 'KeyT', 31: 'KeyO', 32: 'KeyU', 34: 'KeyI', 35: 'KeyP', 37: 'KeyL',
        38: 'KeyJ', 40: 'KeyK', 45: 'KeyN', 46: 'KeyM',
      };
      if (letterMap[rawCode]) return letterMap[rawCode];
    }
    // macOS: 数字键码范围 -> 返回 Digit0 格式
    if (rawCode >= 18 && rawCode <= 29) {
      const digitMap: Record<number, string> = {
        18: 'Digit1', 19: 'Digit2', 20: 'Digit3', 21: 'Digit4', 23: 'Digit5', 22: 'Digit6',
        26: 'Digit7', 28: 'Digit8', 25: 'Digit9', 29: 'Digit0',
      };
      if (digitMap[rawCode]) return digitMap[rawCode];
    }
    return MACOS_KEY_MAP[rawCode] || null;
  } else {
    // Windows: 使用键码映射表
    return WINDOWS_KEY_MAP[rawCode] || null;
  }
}

/**
 * 将 keyhook 的 keycode 转换为显示名称
 */
export function getKeycodeDisplayName(keycode: string, isMac: boolean): string {
  const left = i18n.t('keyboard.left');
  const right = i18n.t('keyboard.right');

  // macOS 修饰键映射
  if (isMac) {
    switch (keycode) {
      case 'LeftOption': return `${left} Option`;
      case 'RightOption': return `${right} Option`;
      case 'LeftCmd': return `${left} Cmd`;
      case 'RightCmd': return `${right} Cmd`;
      case 'LeftCtrl': return `${left} Ctrl`;
      case 'RightCtrl': return `${right} Ctrl`;
      case 'LeftShift': return `${left} Shift`;
      case 'RightShift': return `${right} Shift`;
      case 'Fn': return 'Fn';
    }
  }

  // Windows 修饰键映射
  switch (keycode) {
    case 'LeftAlt': return `${left} Alt`;
    case 'RightAlt': return `${right} Alt`;
    case 'LeftWindows': return `${left} Win`;
    case 'RightWindows': return `${right} Win`;
    case 'LeftCtrl': return `${left} Ctrl`;
    case 'RightCtrl': return `${right} Ctrl`;
    case 'LeftShift': return `${left} Shift`;
    case 'RightShift': return `${right} Shift`;
  }

  // 功能键
  if (/^F\d+$/.test(keycode)) {
    return keycode;
  }

  // 方向键
  switch (keycode) {
    case 'ArrowUp': return '↑';
    case 'ArrowDown': return '↓';
    case 'ArrowLeft': return '←';
    case 'ArrowRight': return '→';
  }

  // 字母键 KeyA -> A
  if (keycode.startsWith('Key') && keycode.length === 4) {
    return keycode.slice(3);
  }

  // 数字键 Digit0 -> 0
  if (keycode.startsWith('Digit') && keycode.length === 6) {
    return keycode.slice(5);
  }

  return keycode;
}

/**
 * Extract shortcut string from keyboard event
 * Returns the shortcut identifier or empty string if not a valid shortcut key
 */
export function extractShortcutFromEvent(e: KeyboardEvent): string {
  // Handle modifier keys (use code for left/right distinction)
  // 注意：修饰键检查放在最前面，优先处理
  if (e.code === 'AltRight') return 'RightAlt';
  if (e.code === 'AltLeft') return 'LeftAlt';
  if (e.code === 'ControlRight') return 'RightCtrl';
  if (e.code === 'ControlLeft') return 'LeftCtrl';
  if (e.code === 'ShiftRight') return 'RightShift';
  if (e.code === 'ShiftLeft') return 'LeftShift';
  if (e.code === 'MetaRight') return 'RightWindows';
  if (e.code === 'MetaLeft') return 'LeftWindows';

  // 备用检查：使用 e.key + e.location 区分左右修饰键
  // 某些键盘或系统上 e.code 可能返回 'Shift' 而非 'ShiftRight'/'ShiftLeft'
  if (e.key === 'Shift') {
    if (e.location === 2) return 'RightShift';
    if (e.location === 1) return 'LeftShift';
  }
  if (e.key === 'Alt') {
    if (e.location === 2) return 'RightAlt';
    if (e.location === 1) return 'LeftAlt';
  }
  if (e.key === 'Control') {
    if (e.location === 2) return 'RightCtrl';
    if (e.location === 1) return 'LeftCtrl';
  }
  if (e.key === 'Meta') {
    if (e.location === 2) return 'RightWindows';
    if (e.location === 1) return 'LeftWindows';
  }

  // Handle function keys (F1-F24)
  if (e.key.startsWith('F') && !isNaN(Number(e.key.slice(1)))) {
    return e.key;
  }

  // 【重要修复】数字键：使用 e.code（物理键码），不受 Shift 影响
  // Shift + 1 时，e.key = '!'，但 e.code = 'Digit1'
  // 这样设置和使用时的格式一致：LeftShift+Digit1
  if (e.code.startsWith('Digit')) {
    return e.code; // 返回 'Digit1', 'Digit2' 等
  }

  // 【重要修复】字母键：使用 e.code（物理键码），不受 Option/Shift 影响
  // Option + A 时，e.key 可能是特殊字符，但 e.code = 'KeyA'
  // 这样设置和使用时的格式一致：LeftOption+KeyA
  if (e.code.startsWith('Key')) {
    return e.code; // 返回 'KeyA', 'KeyB' 等
  }

  // Handle special keys
  if (['Escape', 'Space', 'Enter', 'Tab', 'Backspace', 'Delete'].includes(e.key)) {
    return e.key;
  }

  // 【重要修复】标点符号键：使用 e.code（物理键码），不受 Option/Shift 影响
  // Option + , 时，e.key 可能是特殊字符，但 e.code = 'Comma'
  // 这样设置和使用时的格式一致：LeftOption+Comma
  if (['Comma', 'Period', 'Slash', 'Semicolon', 'Quote', 'BracketLeft', 'BracketRight', 'Backslash', 'Minus', 'Equal', 'Backquote'].includes(e.code)) {
    return e.code;
  }

  // Handle arrow keys
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
    return e.key;
  }

  // Handle navigation keys
  if (['Insert', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
    return e.key;
  }

  return '';
}

/**
 * Format shortcut for display
 * Converts internal shortcut names to user-friendly display text
 * Supports both single keys and combined shortcuts (e.g., "RightAlt+KeyP" -> "右 Alt+P")
 */
export function formatShortcut(shortcut: string): string {
  // 处理组合键（包含 + 分隔符）
  if (shortcut.includes('+')) {
    const keys = shortcut.split('+');
    return keys.map(key => formatKeyDisplay(key)).join('+');
  }

  return formatKeyDisplay(shortcut);
}

/**
 * 格式化单个键用于显示（简单版本，用于 formatShortcut）
 */
function formatKeyDisplay(key: string): string {
  const left = i18n.t('keyboard.left');
  const right = i18n.t('keyboard.right');

  if (key === 'AltRight' || key === 'RightAlt') return `${right} Alt`;
  if (key === 'AltLeft' || key === 'LeftAlt') return `${left} Alt`;
  if (key === 'ControlRight' || key === 'RightCtrl') return `${right} Ctrl`;
  if (key === 'ControlLeft' || key === 'LeftCtrl') return `${left} Ctrl`;
  if (key === 'ShiftRight' || key === 'RightShift') return `${right} Shift`;
  if (key === 'ShiftLeft' || key === 'LeftShift') return `${left} Shift`;
  if (key === 'MetaRight' || key === 'RightWindows') return `${right} Win`;
  if (key === 'MetaLeft' || key === 'LeftWindows') return `${left} Win`;
  if (key === 'RightOption' || key === 'LeftOption') {
    return key === 'RightOption' ? `${right} Option` : `${left} Option`;
  }
  if (key === 'RightCmd' || key === 'LeftCmd') {
    return key === 'RightCmd' ? `${right} Cmd` : `${left} Cmd`;
  }
  if (/^F\d+$/.test(key)) return key;

  // 字母键 KeyA -> A
  if (key.startsWith('Key') && key.length === 4) {
    return key.slice(3);
  }

  // 数字键 Digit0 -> 0
  if (key.startsWith('Digit') && key.length === 6) {
    return key.slice(5);
  }

  // 方向键
  if (key === 'ArrowUp') return '↑';
  if (key === 'ArrowDown') return '↓';
  if (key === 'ArrowLeft') return '←';
  if (key === 'ArrowRight') return '→';

  // 空格键
  if (key === 'Space') return '␣';

  // 标点符号键（与主页保持一致的映射）
  const punctuationMap: Record<string, string> = {
    Comma: ',',
    Period: '.',
    Slash: '/',
    Semicolon: ';',
    Quote: "'",
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
  };
  if (punctuationMap[key]) return punctuationMap[key];

  return key;
}

/**
 * Parse shortcut for split display (prefix + main)
 * Used for keycap styling: prefix (smaller) + main (normal)
 * @param shortcut - The shortcut string (e.g., "RightAlt", "LeftCtrl", "Ctrl+Shift+A")
 * @param t - Optional translation function (i18next t function)
 * @returns { prefix: string, main: string } - prefix is "左"/"右" or translated text for modifier keys, main is the key name
 */
export function parseShortcutForDisplay(
  shortcut: string,
  t?: (key: string) => string
): { prefix: string; main: string } {
  // 获取翻译后的"左"/"右"
  const leftText = t ? t('keyboard.left') : i18n.t('keyboard.left');
  const rightText = t ? t('keyboard.right') : i18n.t('keyboard.right');

  // 检查是否为组合键（包含 + 分隔符）
  if (shortcut.includes('+')) {
    const keys = shortcut.split('+');
    // 格式化每个键
    const formattedKeys = keys.map((key, index) => {
      // 最后一个键可能是主键，其他是修饰键
      const isModifier = index < keys.length - 1;

      // 修饰键显示（保留左右信息）
      if (isModifier) {
        if (key === 'LeftCtrl') return leftText + ' Ctrl';
        if (key === 'RightCtrl') return rightText + ' Ctrl';
        if (key === 'Ctrl') return 'Ctrl';
        if (key === 'LeftShift') return leftText + ' Shift';
        if (key === 'RightShift') return rightText + ' Shift';
        if (key === 'Shift') return 'Shift';
        if (key === 'LeftAlt') return leftText + ' Alt';
        if (key === 'RightAlt') return rightText + ' Alt';
        if (key === 'Alt') return 'Alt';
        if (key === 'LeftWindows') return leftText + ' Win';
        if (key === 'RightWindows') return rightText + ' Win';
        if (key === 'Win') return 'Win';
        if (key === 'LeftOption') return leftText + ' Option';
        if (key === 'RightOption') return rightText + ' Option';
        if (key === 'Option') return 'Option';
        if (key === 'LeftCmd') return leftText + ' Cmd';
        if (key === 'RightCmd') return rightText + ' Cmd';
        if (key === 'Cmd') return 'Cmd';
        return key;
      }

      // 主键保留完整显示
      return formatSingleKey(key, leftText, rightText);
    });

    return { prefix: '', main: formattedKeys.join(' + ') };
  }

  // 单键处理
  // 左修饰键
  if (shortcut === 'AltLeft' || shortcut === 'LeftAlt') return { prefix: leftText, main: 'Alt' };
  if (shortcut === 'ControlLeft' || shortcut === 'LeftCtrl') return { prefix: leftText, main: 'Ctrl' };
  if (shortcut === 'ShiftLeft' || shortcut === 'LeftShift') return { prefix: leftText, main: 'Shift' };
  if (shortcut === 'MetaLeft' || shortcut === 'LeftWindows') return { prefix: leftText, main: 'Win' };
  if (shortcut === 'LeftOption') return { prefix: leftText, main: 'Option' };
  if (shortcut === 'LeftCmd') return { prefix: leftText, main: 'Cmd' };

  // 右修饰键
  if (shortcut === 'AltRight' || shortcut === 'RightAlt') return { prefix: rightText, main: 'Alt' };
  if (shortcut === 'ControlRight' || shortcut === 'RightCtrl') return { prefix: rightText, main: 'Ctrl' };
  if (shortcut === 'ShiftRight' || shortcut === 'RightShift') return { prefix: rightText, main: 'Shift' };
  if (shortcut === 'MetaRight' || shortcut === 'RightWindows') return { prefix: rightText, main: 'Win' };
  if (shortcut === 'RightOption') return { prefix: rightText, main: 'Option' };
  if (shortcut === 'RightCmd') return { prefix: rightText, main: 'Cmd' };

  // 其他键没有前缀
  return { prefix: '', main: formatShortcut(shortcut) };
}

/**
 * 格式化单个键用于显示
 */
function formatSingleKey(key: string, leftText: string, rightText: string): string {
  // 左修饰键
  if (key === 'AltLeft' || key === 'LeftAlt') return `${leftText} Alt`;
  if (key === 'ControlLeft' || key === 'LeftCtrl') return `${leftText} Ctrl`;
  if (key === 'ShiftLeft' || key === 'LeftShift') return `${leftText} Shift`;
  if (key === 'MetaLeft' || key === 'LeftWindows') return `${leftText} Win`;
  if (key === 'LeftOption') return `${leftText} Option`;
  if (key === 'LeftCmd') return `${leftText} Cmd`;

  // 右修饰键
  if (key === 'AltRight' || key === 'RightAlt') return `${rightText} Alt`;
  if (key === 'ControlRight' || key === 'RightCtrl') return `${rightText} Ctrl`;
  if (key === 'ShiftRight' || key === 'RightShift') return `${rightText} Shift`;
  if (key === 'MetaRight' || key === 'RightWindows') return `${rightText} Win`;
  if (key === 'RightOption') return `${rightText} Option`;
  if (key === 'RightCmd') return `${rightText} Cmd`;

  // 其他键
  return formatShortcut(key);
}