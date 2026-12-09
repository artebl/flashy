/*
 * Версия оболочки для сервис-воркера. Приложение открывается из кэша, поэтому новую версию люди увидят,
 * только если в public/sw.js сменился номер. Запускать после правок в public/: node scripts/shell.js
 * С ключом --check ничего не меняет, а только говорит, не забыли ли обновить (так проверяет тест).
 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const PUB = path.join(__dirname, '..', 'public'), SW = path.join(PUB, 'sw.js');

function sum() {
  const h = crypto.createHash('sha256');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((f) => {
    const full = path.join(dir, f.name);
    if (f.isDirectory()) { if (!/^(audio|en-audio|sfx|img|uploads)$/.test(f.name)) walk(full); return; }
    if (full === SW || !/\.(js|css|html|json|webmanifest|svg|woff2)$/.test(f.name)) return;
    h.update(path.relative(PUB, full)).update(fs.readFileSync(full));
  });
  walk(PUB);
  // Правка самого воркера тоже новая версия: считаем и его, но без строки с номером и суммой.
  h.update(fs.readFileSync(SW, 'utf8').replace(/flashy-shell-v\d+/g, '').replace(/сумма файлов: \w*/, ''));
  return h.digest('hex').slice(0, 12);
}
const src = fs.readFileSync(SW, 'utf8'), now = sum(), was = (src.match(/сумма файлов: (\w+)/) || [])[1];
module.exports = { now, was };
if (require.main === module && !process.argv.includes('--check')) {
  if (now === was) console.log('Файлы не менялись, версия прежняя.');
  else {
    const out = src.replace(/flashy-shell-v(\d+)'/, (m, n) => `flashy-shell-v${Number(n) + 1}'`).replace(/сумма файлов: \w*/, `сумма файлов: ${now}`);
    fs.writeFileSync(SW, out);
    console.log(out.match(/flashy-shell-v\d+/)[0], now);
  }
} else if (require.main === module) { console.log(now === was ? 'ok' : 'Обновите версию: node scripts/shell.js'); process.exit(now === was ? 0 : 1); }
