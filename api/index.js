'use strict';
// Точка входа для Vercel: все запросы (кроме статических файлов из public/) идут сюда.
const { handler } = require('../server');
module.exports = handler;
