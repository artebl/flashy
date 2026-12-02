'use strict';
const test = require('node:test');
const assert = require('node:assert');
const knowt = require('../src/knowt');

/** Собирает фейковую страницу Knowt с RSC-чанками. */
function fakeKnowtPage(setObject) {
  // Чанк 1: часть строки-JSON, чанк 2: продолжение — проверяем склейку чанков.
  const payload = `2:["$","div",null,{}]\n3:[["$","$L5",null,{"serverFlashcardSet":${JSON.stringify(setObject)}}]]\n`;
  const mid = Math.floor(payload.length / 3);
  const a = payload.slice(0, mid).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
  const b = payload.slice(mid).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
  return `<html><head><title>Test | Knowt</title></head><body><script>self.__next_f.push([1,"${a}"])</script><script>self.__next_f.push([1,"${b}"])</script></body></html>`;
}

test('extractSetId: uuid из ссылки, query и чистый uuid', () => {
  assert.equal(knowt.extractSetId('https://knowt.com/flashcards/3169ac23-79fc-46a1-ad85-657eea519f9a'), '3169ac23-79fc-46a1-ad85-657eea519f9a');
  assert.equal(knowt.extractSetId('https://knowt.com/flashcards/3169ac23-79fc-46a1-ad85-657eea519f9a?mode=learn'), '3169ac23-79fc-46a1-ad85-657eea519f9a');
  assert.equal(knowt.extractSetId('3169ac23-79fc-46a1-ad85-657eea519f9a'), '3169ac23-79fc-46a1-ad85-657eea519f9a');
  assert.equal(knowt.extractSetId('https://knowt.com/notes/abc'), null);
  assert.equal(knowt.isKnowtUrl('https://knowt.com/flashcards/x'), true);
  assert.equal(knowt.isKnowtUrl('https://evil.com/flashcards/x'), false);
});

test('parseKnowtHtml: serverFlashcardSet в RSC-чанках, HTML в терминах', () => {
  const html = fakeKnowtPage({
    title: 'Мой набор | Knowt',
    description: 'Про тест',
    termLanguage: 'en',
    definitionLanguage: 'ru',
    flashcards: [
      { flashcardId: 'a1', term: '<p>cat</p>', definition: 'кошка' },
      { flashcardId: 'a2', term: 'dog &amp; wolf', definition: 'собака<br>волк' },
    ],
  });
  const r = knowt.parseKnowtHtml(html);
  assert.equal(r.title, 'Мой набор');
  assert.equal(r.description, 'Про тест');
  assert.equal(r.termLang, 'en');
  assert.equal(r.defLang, 'ru');
  assert.equal(r.cards.length, 2);
  assert.deepEqual(r.cards.map((c) => c.term), ['cat', 'dog & wolf']);
  assert.equal(r.cards[1].definition, 'собака\nволк');
});

test('parseKnowtHtml: запасной путь по flashcardId без serverFlashcardSet', () => {
  const payload = `9:[["$","div",null,{"x":1}],{"flashcardId":"b1","term":"sun","definition":"солнце"}]\n`;
  const esc = payload.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
  const html = `<html><body><script>self.__next_f.push([1,"${esc}"])</script></body></html>`;
  const r = knowt.parseKnowtHtml(html);
  assert.equal(r.cards.length, 1);
  assert.deepEqual(r.cards[0], { term: 'sun', definition: 'солнце', image: '', rank: 0 });
});

test('parseKnowtHtml: пустая страница без карточек', () => {
  const r = knowt.parseKnowtHtml('<html><head><title>Заголовок</title></head><body>ничего</body></html>');
  assert.equal(r.cards.length, 0);
  assert.equal(r.title, 'Заголовок');
});
