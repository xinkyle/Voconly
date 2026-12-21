import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { requestMicrophonePermission, checkMicrophonePermission } from '../services/audio';
import { openMicrophoneSettings } from '../services/permissions';
import { createLogger } from '../services/log';

const log = createLogger('PermissionModal');

interface PermissionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGranted: () => void;
  /** 是否初始就显示"打开系统设置"按钮（权限已被拒绝的情况） */
  initialDenied?: boolean;
}

export default function PermissionModal({ isOpen, onClose, onGranted, initialDenied = false }: PermissionModalProps) {
  const { t } = useTranslation();
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDenied, setIsDenied] = useState(initialDenied);

  // 打开弹窗时同步初始状态并清空旧错误提示
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setIsDenied(initialDenied);

    if (!initialDenied) {
      checkMicrophonePermission().then(state => {
        log.info(`Permission state: ${state}`);
        setIsDenied(state === 'denied');
      });
    }
  }, [isOpen, initialDenied]);

  // 支持按 Escape 关闭
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleRequestPermission = async () => {
    setRequesting(true);
    setError(null);

    try {
      const granted = await requestMicrophonePermission();
      if (granted) {
        log.info('Microphone permission granted');
        onGranted();
        onClose();
      } else {
        // Permission still denied - 切换到引导去系统设置的状态
        setIsDenied(true);
      }
    } catch (err) {
      log.error(`Permission request failed: ${err}`);
      setError(t('permission.error'));
    } finally {
      setRequesting(false);
    }
  };

  const handleOpenSystemSettings = async () => {
    setError(null);
    try {
      log.info('Attempting to open system settings for microphone permission');
      await openMicrophoneSettings();
      log.info('Successfully opened system settings');
      onClose();
    } catch (err) {
      log.error(`Failed to open system settings: ${err}`);
      setError(t('permission.openSettingsFailed'));
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      onClick={onClose}
    >
      {/* 保留顶部窗口拖动区，弹窗打开时仍可拖动窗口 */}
      <div
        className="fixed top-0 left-0 right-0 h-9"
        data-tauri-drag-region
        onClick={(e) => e.stopPropagation()}
      />
      <div
        className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Icon */}
        <div className="flex justify-center mb-4">
          <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center">
            <svg className="w-8 h-8 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
            </svg>
          </div>
        </div>

        {/* Title */}
        <h3 className="text-lg font-semibold text-gray-900 text-center mb-2">
          {t('permission.title')}
        </h3>

        {/* Description */}
        <p className="text-sm text-gray-500 text-center mb-5 leading-relaxed">
          {isDenied ? t('permission.deniedHint') : t('permission.description')}
        </p>

        {/* Error message */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
            <p className="text-xs text-red-600 text-center leading-relaxed">{error}</p>
          </div>
        )}

        {/* Buttons */}
        {isDenied ? (
          // Permission denied - show button to open system settings
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="flex-1 px-4 py-2.5 text-sm whitespace-nowrap bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200 transition-colors"
            >
              {t('permission.skip')}
            </button>
            <button
              onClick={handleOpenSystemSettings}
              className="flex-1 px-4 py-2.5 text-sm whitespace-nowrap bg-gray-900 text-white rounded-lg font-medium hover:bg-gray-800 transition-colors"
            >
              {t('permission.openSettings')}
            </button>
          </div>
        ) : (
          // Permission not yet denied - show request button
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="flex-1 px-4 py-2.5 text-sm whitespace-nowrap bg-gray-100 text-gray-700 rounded-lg font-medium hover:bg-gray-200 transition-colors"
            >
              {t('permission.skip')}
            </button>
            <button
              onClick={handleRequestPermission}
              disabled={requesting}
              className="flex-1 px-4 py-2.5 text-sm whitespace-nowrap bg-gray-900 text-white rounded-lg font-medium hover:bg-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {requesting ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  {t('permission.requesting')}
                </>
              ) : (
                t('permission.grant')
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}