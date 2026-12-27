import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { saveUserDictionary } from '../../services/dictionary';
import { formatDictionaryWord, parseDictionaryWords, searchDictionary, type DictionaryWord } from '../../utils/dictionaryWords';
import { createLogger } from '../../services/log';
import { useToast } from '../ui/Toast';
import type { AppConfig, UserDictionary } from '../../types';

// 创建日志记录器
const log = createLogger('SettingsDictionary');

// 默认阈值
const DEFAULT_THRESHOLD = 0.13;

// 防抖延迟（毫秒）
const DEBOUNCE_DELAY = 1000;

interface SettingsDictionaryProps {
  config: AppConfig;
  onSave: (config: AppConfig) => void | Promise<void>;
}

export default function SettingsDictionary({ config, onSave }: SettingsDictionaryProps) {
  const { t } = useTranslation();
  const { showToast } = useToast();

  // 从 config.userDictionary 读取初始值
  const dictionary = config.userDictionary;
  const [enabled, setEnabled] = useState(dictionary?.enabled ?? false);
  const [wordsText, setWordsText] = useState(() =>
    dictionary?.entries?.map(formatDictionaryWord).join('\n') ?? ''
  );
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const words = useMemo(
    () => parseDictionaryWords(wordsText, dictionary?.entries),
    [wordsText, dictionary?.entries],
  );
  const matches = searchDictionary(words, query);
  const term = query.trim();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!searchRef.current || event.isComposing || event.keyCode === 229) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        searchRef.current.focus();
        searchRef.current.select();
      } else if (event.key === 'Escape') {
        setQuery('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const selectWord = ({ start, text }: DictionaryWord) => {
    const field = textareaRef.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(start, start + text.length);

    // WebView 选中后不一定滚动。用同宽的副本测量自动换行后的实际位置。
    const measure = field.cloneNode() as HTMLTextAreaElement;
    Object.assign(measure.style, {
      position: 'absolute', visibility: 'hidden', height: '0', width: `${field.offsetWidth}px`,
    });
    measure.value = field.value.slice(0, start + text.length);
    field.after(measure);
    field.scrollTop = measure.scrollHeight - field.clientHeight / 2;
    measure.remove();
    field.scrollIntoView({ block: 'nearest' });
  };

  // 保存词典配置
  const saveDictionary = useCallback(async (newEnabled: boolean, newWordsText: string) => {
    try {
      // 立即添加或切换开关时，取消尚未执行的旧文本保存。
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      const entries = parseDictionaryWords(newWordsText, dictionary?.entries).map(w => w.entry);

      // 静默去重（忽略大小写）
      const seen = new Set<string>();
      const deduped: UserDictionary['entries'] = [];
      for (const entry of entries) {
        const lower = entry.word.toLowerCase();
        if (!seen.has(lower)) {
          seen.add(lower);
          deduped.push(entry);
        }
      }

      const removedCount = entries.length - deduped.length;
      const dedupedText = deduped.map(formatDictionaryWord).join('\n');

      // 更新显示文本为去重后的版本，避免重复触发
      if (removedCount > 0) {
        setWordsText(dedupedText);
        showToast({
          type: 'info',
          title: t('dictionary.dedupToast', { count: removedCount }),
        });
      }

      const newDictionary: UserDictionary = {
        enabled: newEnabled,
        entries: deduped,
        threshold: dictionary?.threshold ?? DEFAULT_THRESHOLD,
        rawText: dedupedText,
      };

      // 同时保存到后端（独立存储）和 config
      await saveUserDictionary(newDictionary);

      // 更新 config
      const newConfig = { ...config, userDictionary: newDictionary };
      await onSave(newConfig);
      setError(null);
    } catch (err) {
      log.error(`Failed to save dictionary: ${err}`);
      setError(t('dictionary.saveError'));
    }
  }, [config, dictionary, onSave, t, showToast]);

  const addWord = () => {
    const current = wordsText.trimEnd();
    const next = current ? `${current}\n${term}` : term;
    setWordsText(next);
    setQuery('');
    void saveDictionary(enabled, next);
  };

  // 编辑后更新本地状态并保存（带防抖）
  const handleWordsChange = (value: string) => {
    // 立即更新本地状态，让用户看到输入
    setWordsText(value);

    if (!enabled) {
      return;
    }

    // 清除之前的定时器
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // 设置新的防抖定时器
    debounceTimerRef.current = setTimeout(() => {
      saveDictionary(enabled, value);
    }, DEBOUNCE_DELAY);
  };

  // 组件卸载时清理定时器
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // 切换启用状态
  const handleToggleEnabled = async () => {
    const newEnabled = !enabled;
    setEnabled(newEnabled);
    setQuery('');
    await saveDictionary(newEnabled, wordsText);
    showToast({
      type: 'success',
      title: newEnabled ? t('dictionary.enabledToast') : t('dictionary.disabledToast'),
    });
  };

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-2">
          <h2 className="text-xl font-semibold text-gray-900">{t('dictionary.title')}</h2>
          {enabled && (
            <span className="px-2 py-0.5 text-xs font-medium text-white bg-gray-700 rounded-full">
              {t('dictionary.active')}
            </span>
          )}
        </div>
        <p className="text-sm text-gray-600">{t('dictionary.subtitle')}</p>
      </div>

      {/* Error message */}
      {error && (
        <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm">
          {error}
        </div>
      )}

      {/* Settings list */}
      <div className="space-y-2">
        {/* Enable toggle */}
        <div className={`flex items-center justify-between p-3 rounded-xl border border-gray-100 transition-all duration-200 ${
          enabled ? 'bg-gray-100' : 'bg-white hover:bg-gray-50'
        }`}>
          <div className="flex items-center">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className={`w-4 h-4 ${enabled ? 'text-gray-900' : 'text-gray-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('dictionary.enable')}</p>
              <p className="text-xs text-gray-500">{t('dictionary.enableDesc')}</p>
            </div>
          </div>
          <button
            onClick={handleToggleEnabled}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-gray-700 focus:ring-offset-2 ${
              enabled ? 'bg-gray-700' : 'bg-gray-200'
            } cursor-pointer`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Words textarea */}
        <div className="p-3 rounded-xl border border-gray-100 bg-white hover:bg-gray-50 transition-all duration-200">
          <div className="flex flex-wrap items-center gap-y-2 mb-3">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center mr-3">
              <svg className={`w-4 h-4 ${enabled ? 'text-gray-900' : 'text-gray-400'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" />
              </svg>
            </div>
            <div>
              <p className="font-semibold text-sm text-gray-900">{t('dictionary.wordList')}</p>
              <p className="text-xs text-gray-500">{t('dictionary.wordListDesc')}</p>
            </div>
            {enabled && (
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                  if (e.key === 'Enter' && matches.length) {
                    e.preventDefault();
                    selectWord(matches[0]);
                  }
                }}
                aria-label={t('dictionary.search')}
                placeholder={t('dictionary.search')}
                className="ml-auto w-36 px-3 py-1.5 text-sm bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-gray-700"
              />
            )}
          </div>
          {enabled && term && (
            <div className="mb-3 text-sm">
              <p role="status" className="text-xs text-gray-500">
                {t('dictionary.matchCount', { count: matches.length })}
              </p>
              <div className="mt-1 max-h-28 overflow-y-auto">
                {matches.map(match => (
                  <button
                    key={match.start}
                    type="button"
                    onClick={() => selectWord(match)}
                    className="block w-full px-2 py-1 text-left break-all rounded-md text-gray-900 hover:bg-gray-100 focus-visible:bg-gray-100"
                  >
                    {match.text}
                  </button>
                ))}
                {matches.length === 0 && !term.includes(',') && (
                  <button
                    type="button"
                    onClick={addWord}
                    className="px-2 py-1 text-left text-gray-900 font-medium rounded-md hover:bg-gray-100"
                  >
                    {t('dictionary.addWord')}
                  </button>
                )}
              </div>
            </div>
          )}
          <textarea
            ref={textareaRef}
            aria-label={t('dictionary.wordList')}
            value={wordsText}
            onChange={(e) => handleWordsChange(e.target.value)}
            disabled={!enabled}
            rows={8}
            placeholder={enabled ? t('dictionary.placeholder') : t('dictionary.enableFirst')}
            className={`w-full px-3 py-2.5 text-sm leading-relaxed border border-gray-200 rounded-lg resize-none transition-colors ${
              enabled
                ? 'bg-gray-50 focus:ring-2 focus:ring-gray-900 focus:border-transparent text-gray-900'
                : 'bg-gray-100 text-gray-400 cursor-not-allowed'
            }`}
          />
          {enabled && (
            <p className="mt-2 text-xs text-gray-500">
              {t('dictionary.totalWords', { count: words.length })}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
