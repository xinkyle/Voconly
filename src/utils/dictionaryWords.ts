import type { DictionaryEntry } from '../types';

export function formatDictionaryWord({ word, aliases }: DictionaryEntry): string {
  return aliases?.length ? `${word} (${aliases.join(', ')})` : word;
}

export interface DictionaryWord {
  text: string;
  start: number;
  entry: DictionaryEntry;
}

export function parseDictionaryWords(text: string, entries: DictionaryEntry[] = []): DictionaryWord[] {
  // 已有词条的别名中也有逗号，保留完整的显示行和原始词条。
  const aliases = new Map(entries.filter(e => e.aliases?.length).map(e => [formatDictionaryWord(e), e]));
  const words: DictionaryWord[] = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    const original = aliases.get(line.trim());
    for (const part of original ? [line] : line.split(',')) {
      const word = part.trim();
      if (word) {
        words.push({ text: word, start: offset + part.indexOf(word), entry: original ?? { word } });
      }
      offset += part.length + 1; // 逗号或换行各占一个字符
    }
  }
  return words;
}

export function searchDictionary(words: DictionaryWord[], query: string): DictionaryWord[] {
  const term = query.trim().toLowerCase();
  return term ? words.filter(word => word.text.toLowerCase().includes(term)) : [];
}
