'use strict';
const test = require('node:test');
const assert = require('node:assert');
const q = require('../src/quizlet');

test('extractSetId', () => {
  assert.equal(q.extractSetId('https://quizlet.com/123456789/biology-flash-cards/'), '123456789');
  assert.equal(q.extractSetId('https://quizlet.com/ru/987654321/nazvanie-flash-cards/'), '987654321');
  assert.equal(q.extractSetId('quizlet.com/pt-br/55555/x'), '55555');
  assert.equal(q.extractSetId('https://quizlet.com/123456789'), '123456789');
  assert.equal(q.extractSetId('https://quizlet.com/_abc123'), null);
});

const item = (id, rank, word, def, img) => ({
  id, rank,
  cardSides: [
    { label: 'word', media: [{ type: 1, plainText: word, languageCode: 'en' }] },
    { label: 'definition', media: [{ type: 1, plainText: def, languageCode: 'ru' }, ...(img ? [{ type: 2, url: img }] : [])] },
  ],
});

test('parseStudiableResponse', () => {
  const r = q.parseStudiableResponse({ responses: [{ models: { studiableItem: [item(1, 0, 'cat', 'кошка', 'https://o.quizlet.com/a.jpg'), item(2, 1, 'dog', 'собака')] }, paging: { token: 'T' } }] });
  assert.equal(r.cards.length, 2);
  assert.deepEqual([r.cards[0].term, r.cards[0].definition, r.cards[0].image], ['cat', 'кошка', 'https://o.quizlet.com/a.jpg']);
  assert.equal(r.token, 'T');
});

test('parseHtml: __NEXT_DATA__ с вложенным JSON-строкой', () => {
  const inner = JSON.stringify({ setPage: { set: { title: 'Animals', numTerms: 2, wordLang: 'en', defLang: 'ru' }, studiableItems: [item(2, 1, 'dog', 'собака'), item(1, 0, 'cat', 'кошка')] } });
  const next = { props: { pageProps: { dehydratedReduxStateKey: inner } } };
  const html = `<html><head><title>Animals Flashcards | Quizlet</title></head><body>
    <script id="__NEXT_DATA__" type="application/json">${JSON.stringify(next)}</script></body></html>`;
  const r = q.parseHtml(html);
  assert.equal(r.title, 'Animals');
  assert.equal(r.cards.length, 2);
  assert.equal(r.cards[0].term, 'cat'); // отсортировано по rank
  assert.equal(r.termLang, 'en');
});

test('parseHtml: старый формат word/definition', () => {
  const data = { termIdToTermsMap: { 11: { id: 11, word: 'один', definition: 'one', rank: 0 }, 12: { id: 12, word: 'два', definition: 'two', rank: 1 } }, set: { title: 'Числа', numTerms: 2 } };
  const html = `<script>window.Quizlet["setPageData"] = ${JSON.stringify(data)}; QLoad("Quizlet.setPageData");</script>`;
  const r = q.parseHtml(html);
  assert.equal(r.cards.length, 2);
  assert.equal(r.cards[1].definition, 'two');
  assert.equal(r.title, 'Числа');
});

test('parseHtml: разметка TermText', () => {
  const html = `<meta property="og:title" content="Глаголы | Quizlet">
    <span class="TermText notranslate lang-en">to go</span><span class="TermText notranslate lang-ru">идти&nbsp;<br>ходить</span>
    <span class="TermText">to see</span><span class="TermText">видеть &amp; смотреть</span>`;
  const r = q.parseHtml(html);
  assert.equal(r.title, 'Глаголы');
  assert.equal(r.cards.length, 2);
  assert.equal(r.cards[0].definition, 'идти\nходить');
  assert.equal(r.cards[1].definition, 'видеть & смотреть');
});

test('importFromUrl: не-quizlet ссылка', async () => {
  await assert.rejects(() => q.importFromUrl('https://example.com/1234'), (e) => e.code === 'BAD_URL');
});
