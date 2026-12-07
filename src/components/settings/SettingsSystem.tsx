import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { open } from '@tauri-apps/plugin-dialog';
import { enableAutostart, disableAutostart } from '../../services/autostart';
import { getMicrophones, requestMicrophonePermission } from '../../services/audio';
import { invoke } from '../../utils/tauri';
import { createLogger } from '../../services/log';
import type { AppConfig, MicrophoneDevice, PreviewHeight } from '../../types';
import Select from '../ui/Select';
import ConfirmModal from '../ui/ConfirmModal';
import { useToast } from '../ui/Toast';

type OutputScript = 'zh-CN' | 'zh-TW';

// 创建日志记录器
const log = createLogger('SettingsSystem');

interface SettingsSystemProps {
  config: AppConfig;
  onSave: (config: AppConfig) => void;
}

export default function SettingsSystem({ config, onSave }: SettingsSystemProps) {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const [autostartEnabled, setAutostartEnabled] = useState<boolean>(config.autoStart ?? true);
  const [minimizeToTray, setMinimizeToTray] = useState<boolean>(config.minimizeToTrayOnStartup ?? true);
  const [checkUpdates, setCheckUpdates] = useState<boolean>(config.checkUpdates ?? false);
  const [previewHeight, setPreviewHeight] = useState<PreviewHeight>(config.previewHeight ?? 'low');
  const [asrIdleTimeout, setAsrIdleTimeout] = useState<number>(config.asrIdleTimeoutSeconds ?? 300);
  const [outputScript, setOutputScript] = useState<OutputScript>((config.outputScript as OutputScript) ?? 'zh-CN');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Microphone state
  const [microphones, setMicrophones] = useState<MicrophoneDevice[]>([]);
  const [selectedMic, setSelectedMic] = useState<string>(config.defaultMicrophone || '');
  const [micLoading, setMicLoading] = useState(true);

  // Log directory state
  const [logDir, setLogDir] = useState<string>('');
  const [modelsDir, setModelsDir] = useState<string>('');

  // User data directory state
  const [userDataDir, setUserDataDir] = useState<string>('');
  const [changingDir, setChangingDir] = useState(false);
  // 用户选中的父目录（确认弹窗打开时非空）
  const [pendingParentDir, setPendingParentDir] = useState<string | null>(null);
  const [pendingModelsParentDir, setPendingModelsParentDir] = useState<string | null>(null);

  // Sync state when config changes
  useEffect(() => {
    setAutostartEnabled(config.autoStart ?? true);
    setMinimizeToTray(config.minimizeToTrayOnStartup ?? true);
    setCheckUpdates(config.checkUpdates ?? false);
    setPreviewHeight(config.previewHeight ?? 'low');
    setSelectedMic(config.defaultMicrophone || '');
    setAsrIdleTimeout(config.asrIdleTimeoutSeconds ?? 300);
    setOutputScript(config.outputScript ?? 'zh-CN');
    setLoading(false);
  }, [config.autoStart, config.minimizeToTrayOnStartup, config.checkUpdates, config.previewHeight, config.defaultMicrophone, config.asrIdleTimeoutSeconds, config.outputScript]);

  // Load microphones and log dir on mount
  useEffect(() => {
    loadMicrophones();
    loadLogDir();
    loadModelsDir();
    loadUserDataDir();
  }, []);

  const loadMicrophones = async () => {
    setMicLoading(true);
    try {
      const granted = await requestMicrophonePermission();
      if (granted) {
        const devices = await getMicrophones();
        setMicrophones(devices);
      }
    } catch (err) {
      log.error(`Failed to load microphones: ${err}`);
    } finally {
      setMicLoading(false);
    }
  };

  const loadLogDir = async () => {
    try {
      const dir = await invoke<string>('get_log_dir_path');
      setLogDir(dir);
    } catch (err) {
      log.error(`Failed to get log directory: ${err}`);
    }
  };

  const loadModelsDir = async () => {
    try {
      const dir = await invoke<string>('get_models_dir_path');
      setModelsDir(dir);
    } catch (err) {
      log.error(`Failed to get models directory: ${err}`);
    }
  };

  const handleOpenLogDir = async () => {
    try {
      await invoke('open_log_dir');
    } catch (err) {
      log.error(`Failed to open log directory: ${err}`);
      setError(t('settings.system.openLogDirError'));
    }
  };

  const handleOpenModelsDir = async () => {
    try {
      await invoke('open_models_dir');
    } catch (err) {
      log.error(`Failed to open models directory: ${err}`);
      setError(t('settings.system.openLogDirError'));
    }
  };

  const loadUserDataDir = async () => {
    try {
      const dir = await invoke<string>('get_user_data_dir_path');
      setUserDataDir(dir);
    } catch (err) {
      log.error(`Failed to get user data directory: ${err}`);
    }
  };

  // 打开用户数据目录
  const handleOpenUserDataDir = async () => {
    try {
      await invoke('open_user_data_dir');
    } catch (err) {
      log.error(`Failed to open user data directory: ${err}`);
      setError(t('settings.system.openLogDirError'));
    }
  };

  // 预览实际目录：用户选的父目录 + 子目录（后端逻辑保持一致）
  const buildSubdirPreview = (parent: string, leaf: string) => {
    const sep = parent.includes('\\') ? '\\' : '/';
    const base = parent.split(/[\\/]/).filter(Boolean).pop()?.toLowerCase();
    if (base === leaf || (leaf === 'user-data' && base === 'user data')) return parent;
    return `${parent.replace(/[\\/]+$/, '')}${sep}${leaf}`;
  };
  const buildDataDirPreview = (parent: string) => buildSubdirPreview(parent, 'user-data');

  // 第一步：选目录，只打开确认弹窗，不做任何更改
  const handleChangeUserDataDir = async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t('settings.system.changeUserDataDirTitle'),
        defaultPath: userDataDir || undefined,
      });
      if (!selected || typeof selected !== 'string') return;
      setPendingParentDir(selected);
    } catch (err) {
      log.error(`Failed to pick user data directory: ${err}`);
      showToast({
        type: 'error',
        title: t('settings.system.changeUserDataDirFailed'),
        description: String(err),
      });
    }
  };

  // 第二步：用户确认后执行；restartNow=false 表示下次启动生效
  const applyUserDataDirChange = async (restartNow: boolean) => {
    const parent = pendingParentDir;
    if (!parent) return;
    setPendingParentDir(null);
    setChangingDir(true);
    try {
      await invoke('set_user_data_dir', { path: parent, restartNow });
      if (!restartNow) {
        showToast({
          type: 'success',
          title: t('settings.system.changeUserDataDirDeferred'),
          description: t('settings.system.changeUserDataDirDeferredDesc', {
            path: buildDataDirPreview(parent),
          }),
        });
      }
      // restartNow=true 时后端会重启应用，不会走到这里
    } catch (err) {
      log.error(`Failed to change user data directory: ${err}`);
      showToast({
        type: 'error',
        title: t('settings.system.changeUserDataDirFailed'),
        description: String(err),
      });
    } finally {
      setChangingDir(false);
    }
  };

  // 模型目录：第一步选父目录
  const handleChangeModelsDir = async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t('settings.system.changeModelsDirTitle'),
        defaultPath: modelsDir || undefined,
      });
      if (!selected || typeof selected !== 'string') return;
      setPendingModelsParentDir(selected);
    } catch (err) {
      log.error(`Failed to pick models directory: ${err}`);
      showToast({
        type: 'error',
        title: t('settings.system.changeModelsDirFailed'),
        description: String(err),
      });
    }
  };

  // 模型目录：第二步确认后执行
  const applyModelsDirChange = async (restartNow: boolean) => {
    const parent = pendingModelsParentDir;
    if (!parent) return;
    setPendingModelsParentDir(null);
    setChangingDir(true);
    try {
      await invoke('set_models_dir', { path: parent, restartNow });
      if (!restartNow) {
        showToast({
          type: 'success',
          title: t('settings.system.changeModelsDirDeferred'),
          description: t('settings.system.changeModelsDirDeferredDesc', {
            path: buildSubdirPreview(parent, 'models'),
          }),
        });
      }
    } catch (err) {
      log.error(`Failed to change models directory: ${err}`);
      showToast({
        type: 'error',
        title: t('settings.system.changeModelsDirFailed'),
        description: String(err),
      });
    } finally {
      setChangingDir(false);
    }
  };

  const handleAutostartToggle = async (enabled: boolean) => {
    setSaving(true);
    setError(null);

    try {
      if (enabled) {
        await enableAutostart();
      } else {
        await disableAutostart();
      }

      setAutostartEnabled(enabled);

      // Save to config
      const newConfig = { ...config, autoStart: enabled };
      onSave(newConfig);
    } catch (err) {
      log.error(`Failed to toggle autostart: ${err}`);
      setError(t('settings.system.setAutostartError'));
      // Revert the state on error
      setAutostartEnabled(!enabled);
    } finally {
      setSaving(false);
    }
  };

  const handleMinimizeToTrayToggle = (enabled: boolean) => {
    setMinimizeToTray(enabled);
    const newConfig = { ...config, minimizeToTrayOnStartup: enabled };
    onSave(newConfig);
  };

  const handleCheckUpdatesToggle = (enabled: boolean) => {
    setCheckUpdates(enabled);
    const newConfig = { ...config, checkUpdates: enabled };
    onSave(newConfig);
  };

  const handlePreviewHeightChange = (height: PreviewHeight) => {
    console.log(`[设置] 预览高度变更为: ${height}`);
    setPreviewHeight(height);
    // 同时保存到 localStorage，让 FloatPanelApp 实时读取
    try {
      localStorage.setItem('voconly-preview-height', height);
      console.log(`[设置] 已保存到 localStorage: voconly-preview-height = ${height}`);
      // 验证是否保存成功
      const saved = localStorage.getItem('voconly-preview-height');
      console.log(`[设置] 验证 localStorage 读取: ${saved}`);
    } catch (e) {
      console.error(`[设置] 保存到 localStorage 失败: ${e}`);
    }
    const newConfig = { ...config, previewHeight: height };
    onSave(newConfig);
  };

  const handleMicrophoneChange = (deviceId: string) => {
    setSelectedMic(deviceId);
    const newConfig = { ...config, defaultMicrophone: deviceId };
    onSave(newConfig);
  };

  const handleAsrIdleTimeoutChange = (minutes: number) => {
    // 分钟转换为秒
    const seconds = minutes === 0 ? 0 : minutes * 60;
    setAsrIdleTimeout(seconds);
    const newConfig = { ...config, asrIdleTimeoutSeconds: seconds };
    onSave(newConfig);
  };

  const handleOutputScriptChange = (script: OutputScript) => {
    setOutputScript(script);
    const newConfig = { ...config, outputScript: script };
    onSave(newConfig);
  };

  // Render loading state
  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-gray-500">{t('settings.system.loadingSystem')}</p>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        <h2 className="text-xl font-semibold text-gray-900">{t('settings.system.title')}</h2>
        <p className="text-sm text-gray-500 mt-1">{t('settings.system.subtitle')}</p>
      </div>

      {/* Error message */}
      {error && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm">
          {error}
        </div>
      )}

      {/* Settings list */}
      <div className="space-y-2">
        {/* Auto-start setting */}
        <div className={`flex items-center justify-between p-3 rounded-xl border border-gray-100 transition-all duration-200 ${
          autostartEnabled ? 'bg-gray-100' : 'bg-white hover:bg-gray-50'
        }`}>
          <div className="flex items-center">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className={`w-4 h-4 ${autostartEnabled ? 'text-gray-900' : 'text-gray-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.autostart')}</p>
              <p className="text-xs text-gray-500">{t('settings.system.autostartDesc')}</p>
            </div>
          </div>
          <button
            onClick={() => handleAutostartToggle(!autostartEnabled)}
            disabled={saving}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-gray-700 focus:ring-offset-2 ${
              autostartEnabled ? 'bg-gray-700' : 'bg-gray-200'
            } ${saving ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                autostartEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Minimize to tray on startup setting */}
        <div className={`flex items-center justify-between p-3 rounded-xl border border-gray-100 transition-all duration-200 ${
          minimizeToTray ? 'bg-gray-100' : 'bg-white hover:bg-gray-50'
        }`}>
          <div className="flex items-center">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className={`w-4 h-4 ${minimizeToTray ? 'text-gray-900' : 'text-gray-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12H4" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.minimizeToTray')}</p>
              <p className="text-xs text-gray-500">{t('settings.system.minimizeToTrayDesc')}</p>
            </div>
          </div>
          <button
            onClick={() => handleMinimizeToTrayToggle(!minimizeToTray)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-gray-700 focus:ring-offset-2 ${
              minimizeToTray ? 'bg-gray-700' : 'bg-gray-200'
            } cursor-pointer`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                minimizeToTray ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Language setting */}
        <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
          <div className="flex items-center">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.language')}</p>
              <p className="text-xs text-gray-500">{t('settings.system.languageDesc')}</p>
            </div>
          </div>
          <Select
            value={i18n.language}
            onChange={(value) => i18n.changeLanguage(value)}
            size="small"
            options={[
              { id: 'zh', name: t('settings.system.languageZh') },
              { id: 'en', name: t('settings.system.languageEn') },
            ]}
          />
        </div>

        {/* Output Script setting - only show when UI language is Chinese */}
        {i18n.language === 'zh' && (
          <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
            <div className="flex items-center">
              <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
                <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              <div>
                <p className="font-semibold text-sm text-gray-900">{t('settings.system.outputScript')}</p>
                <p className="text-xs text-gray-500">{t('settings.system.outputScriptDesc')}</p>
              </div>
            </div>
            <Select
              value={outputScript}
              onChange={(value) => handleOutputScriptChange(value as OutputScript)}
              size="small"
              options={[
                { id: 'zh-CN', name: t('settings.system.outputScriptZhCN') },
                { id: 'zh-TW', name: t('settings.system.outputScriptZhTW') },
              ]}
            />
          </div>
        )}

        {/* Check updates setting */}
        <div className={`flex items-center justify-between p-3 rounded-xl border border-gray-100 transition-all duration-200 ${
          checkUpdates ? 'bg-gray-100' : 'bg-white hover:bg-gray-50'
        }`}>
          <div className="flex items-center">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className={`w-4 h-4 ${checkUpdates ? 'text-gray-900' : 'text-gray-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.checkUpdates')}</p>
              <p className="text-xs text-gray-500">{t('settings.system.checkUpdatesDesc')}</p>
            </div>
          </div>
          <button
            onClick={() => handleCheckUpdatesToggle(!checkUpdates)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-gray-700 focus:ring-offset-2 ${
              checkUpdates ? 'bg-gray-700' : 'bg-gray-200'
            } cursor-pointer`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                checkUpdates ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* ASR Idle Timeout setting */}
        <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
          <div className="flex items-center">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.asrIdleTimeout')}</p>
              <p className="text-xs text-gray-500">{t('settings.system.asrIdleTimeoutDesc')}</p>
            </div>
          </div>
          <Select
            value={String(asrIdleTimeout === 0 ? 0 : Math.floor(asrIdleTimeout / 60))}
            onChange={(value) => handleAsrIdleTimeoutChange(parseInt(value))}
            size="small"
            options={[
              { id: '0', name: t('settings.system.asrIdleTimeoutDisabled') },
              { id: '1', name: t('settings.system.asrIdleTimeout1min') },
              { id: '3', name: t('settings.system.asrIdleTimeout3min') },
              { id: '5', name: t('settings.system.asrIdleTimeout5min') },
              { id: '10', name: t('settings.system.asrIdleTimeout10min') },
              { id: '15', name: t('settings.system.asrIdleTimeout15min') },
              { id: '30', name: t('settings.system.asrIdleTimeout30min') },
            ]}
          />
        </div>

        {/* Preview height setting */}
        <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
          <div className="flex items-center">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h7" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.previewHeight')}</p>
              <p className="text-xs text-gray-500">{t('settings.system.previewHeightDesc')}</p>
            </div>
          </div>
          <Select
            value={previewHeight}
            onChange={(value) => handlePreviewHeightChange(value as PreviewHeight)}
            size="small"
            options={[
              { id: 'high', name: t('settings.system.previewHeightHigh') },
              { id: 'medium', name: t('settings.system.previewHeightMedium') },
              { id: 'low', name: t('settings.system.previewHeightLow') },
            ]}
          />
        </div>

        {/* Microphone setting */}
        <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
          <div className="flex items-center">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.defaultMic')}</p>
              <p className="text-xs text-gray-500">{t('settings.system.defaultMicDesc')}</p>
            </div>
          </div>
          <Select
            value={selectedMic}
            onChange={(value) => handleMicrophoneChange(value)}
            disabled={micLoading}
            size="small"
            options={[
              { id: '', name: t('settings.system.autoMic') },
              ...microphones.map((mic) => ({
                id: mic.deviceId,
                name: mic.label,
              })),
            ]}
          />
        </div>


        {/* Open log directory */}
        <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
          <div className="flex items-center min-w-0 flex-1">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3 flex-shrink-0">
              <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.logDirectory')}</p>
              <p className="text-xs text-gray-500 truncate" title={logDir}>{logDir || t('common.loading')}</p>
            </div>
          </div>
          <button
            onClick={handleOpenLogDir}
            className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 border-0 rounded-lg text-xs font-medium text-gray-900 focus:ring-2 focus:ring-gray-900 cursor-pointer transition-colors flex-shrink-0 ml-3"
          >
            {t('settings.system.openDirectory')}
          </button>
        </div>

        {/* User data directory */}
        <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
          <div className="flex items-center min-w-0 flex-1">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3 flex-shrink-0">
              <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.userDataDirectory')}</p>
              <p className="text-xs text-gray-500 truncate" title={userDataDir}>{userDataDir || t('common.loading')}</p>
              <p className="text-xs text-gray-400 mt-0.5">{t('settings.system.userDataDirectoryDesc')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0 ml-3">
            <button
              onClick={handleChangeUserDataDir}
              disabled={changingDir}
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 border-0 rounded-lg text-xs font-medium text-gray-900 focus:ring-2 focus:ring-gray-900 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {changingDir ? t('settings.system.changingDirectory') : t('settings.system.changeDirectory')}
            </button>
            <button
              onClick={handleOpenUserDataDir}
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 border-0 rounded-lg text-xs font-medium text-gray-900 focus:ring-2 focus:ring-gray-900 cursor-pointer transition-colors"
            >
              {t('settings.system.openDirectory')}
            </button>
          </div>
        </div>

        {/* Open models directory */}
        <div className="flex items-center justify-between p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
          <div className="flex items-center min-w-0 flex-1">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3 flex-shrink-0">
              <svg className="w-4 h-4 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm text-gray-900">{t('settings.system.modelsDirectory')}</p>
              <p className="text-xs text-gray-500 truncate" title={modelsDir}>{modelsDir || t('common.loading')}</p>
              <p className="text-xs text-amber-600 mt-0.5">{t('settings.system.modelsDirectoryDesc')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0 ml-3">
            <button
              onClick={handleChangeModelsDir}
              disabled={changingDir}
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 border-0 rounded-lg text-xs font-medium text-gray-900 focus:ring-2 focus:ring-gray-900 cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {changingDir ? t('settings.system.changingDirectory') : t('settings.system.changeDirectory')}
            </button>
            <button
              onClick={handleOpenModelsDir}
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 border-0 rounded-lg text-xs font-medium text-gray-900 focus:ring-2 focus:ring-gray-900 cursor-pointer transition-colors"
            >
              {t('settings.system.openDirectory')}
            </button>
          </div>
        </div>
      </div>

      {/* Info card */}
      <div className="mt-6 p-4 bg-gray-100 border border-gray-200 rounded-xl">
        <div className="flex items-start">
          <div className="flex-shrink-0">
            <svg className="w-5 h-5 text-gray-500 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="ml-3">
            <p className="text-sm text-gray-700">
              {t('settings.system.autostartTip')}
            </p>
          </div>
        </div>
      </div>

      {/* 更改用户数据目录确认弹窗：取消 = 什么都不改 */}
      <ConfirmModal
        isOpen={pendingParentDir !== null}
        title={t('settings.system.changeUserDataDirConfirmTitle')}
        message={t('settings.system.changeUserDataDirConfirmDesc', {
          path: pendingParentDir ? buildDataDirPreview(pendingParentDir) : '',
        })}
        confirmText={t('settings.system.changeUserDataDirRestartNow')}
        thirdText={t('settings.system.changeUserDataDirRestartLater')}
        cancelText={t('common.cancel')}
        onConfirm={() => applyUserDataDirChange(true)}
        onThird={() => applyUserDataDirChange(false)}
        onCancel={() => setPendingParentDir(null)}
      />

      {/* 更改模型目录确认弹窗 */}
      <ConfirmModal
        isOpen={pendingModelsParentDir !== null}
        title={t('settings.system.changeModelsDirConfirmTitle')}
        message={t('settings.system.changeModelsDirConfirmDesc', {
          path: pendingModelsParentDir ? buildSubdirPreview(pendingModelsParentDir, 'models') : '',
        })}
        confirmText={t('settings.system.changeUserDataDirRestartNow')}
        thirdText={t('settings.system.changeUserDataDirRestartLater')}
        cancelText={t('common.cancel')}
        onConfirm={() => applyModelsDirChange(true)}
        onThird={() => applyModelsDirChange(false)}
        onCancel={() => setPendingModelsParentDir(null)}
      />
    </div>
  );
}