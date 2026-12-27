import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDictionaryWords, searchDictionary } from './dictionaryWords.ts';

test('selects the right occurrence in the original text, including spaces and emoji', () => {
  const text = '🚀 Word,  Word  ,\n\n  word count \nWord';
  const words = parseDictionaryWords(text);
  const matches = searchDictionary(words, ' WoRd ');
  assert.deepEqual(matches.map(m => m.text), ['🚀 Word', 'Word', 'word count', 'Word']);
  assert.equal(matches[1].start, text.indexOf('Word  ,'));
  assert.equal(matches[3].start, text.lastIndexOf('Word'));
  for (const match of matches) {
    assert.equal(text.slice(match.start, match.start + match.text.length), match.text);
  }
});

test('search is literal, ignores empty queries and finds multiword entries', () => {
  const words = parseDictionaryWords(' , C++, 中文词汇\n East Bay \n');
  assert.equal(words.length, 3);
  assert.deepEqual(searchDictionary(words, '  '), []);
  assert.deepEqual(searchDictionary(words, '.*'), []);
  assert.equal(searchDictionary(words, 'C++')[0].text, 'C++');
  assert.equal(searchDictionary(words, '词汇')[0].text, '中文词汇');
  assert.equal(searchDictionary(words, 'east bay')[0].text, 'East Bay');
});

test('adding a line keeps the original entry and its comma-separated aliases together', () => {
  const entry = { word: 'East Bay', aliases: ['东湾', 'EastBay'] };
  const words = parseDictionaryWords('East Bay (东湾, EastBay)\nNew word', [entry]);
  assert.deepEqual(words.map(w => w.entry), [entry, { word: 'New word' }]);
  assert.equal(searchDictionary(words, '东湾')[0].text, 'East Bay (东湾, EastBay)');
});
