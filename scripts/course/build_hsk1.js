'use strict';
/*
 * Собирает public/course/hsk1.json из scripts/course/hsk1.txt — выписки из учебника
 * «新HSK教程 1 / New HSK Course 1» (15 уроков: слова, тексты, грамматика, упражнения).
 * Запуск: node scripts/course/build_hsk1.js
 *
 * Формат строк hsk1.txt (разделитель «|»):
 *   L|номер|заголовок|англ.|рус.          — новый урок
 *   W|иероглифы|пиньинь|часть речи|англ.|рус. — слово урока;  P — имя собственное
 *   T|номер|место действия                — новый текст урока
 *   D|говорящий|фраза|англ.|рус.          — реплика текста
 *   G|пояснение                           — грамматика («Сяоюй объясняет»)
 *   F|фраза с ___|ответ|варианты через запятую — «выберите слово» из упражнений
 *   X|скороговорка|пиньинь|перевод        — бонус урока
 */
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, 'hsk1.txt');
const OUT = path.join(__dirname, '..', '..', 'public', 'course', 'hsk1.json');

// Картинки-эмодзи для слов, которые можно нарисовать (упражнение «выберите картинку»).
const EMOJI = {
  老师: '🧑‍🏫', 学生: '🧑‍🎓', 同学: '🧑‍🤝‍🧑', 你好: '👋', 再见: '👋', 谢谢: '🙏', 对不起: '🙇', 名字: '🪪', 高兴: '😊',
  中国: '🇨🇳', 法国: '🇫🇷', 泰国: '🇹🇭', 女朋友: '💑', 姐姐: '👩', 忙: '😵‍💫', 工作: '💼', 想: '💭',
  一: '1️⃣', 二: '2️⃣', 三: '3️⃣', 四: '4️⃣', 五: '5️⃣', 六: '6️⃣', 七: '7️⃣', 八: '8️⃣', 九: '9️⃣', 十: '🔟', 零: '0️⃣', 百: '💯',
  哥哥: '👦', 爸爸: '👨', 妈妈: '👩', 妹妹: '👧', 儿子: '👦', 女儿: '👧', 孩子: '🧒', 家: '🏠',
  今天: '📅', 星期: '🗓️', 月: '🌙', 日: '☀️', 休息: '🛋️', 做饭: '🍳', 面条儿: '🍜', 饺子: '🥟', 菜: '🥬', 电脑: '💻', 喜欢: '❤️',
  手机: '📱', 电话: '☎️', 超市: '🛒', 买: '🛍️', 牛奶: '🥛', 吃: '🍽️', 晚饭: '🍲', 包子: '🥟', 米饭: '🍚', 出租车: '🚕',
  现在: '⏱️', 点: '🕐', 早上: '🌅', 下午: '🌇', 课: '📚', 电影院: '🎦', 电影: '🎬', 晚上: '🌙', 医院: '🏥', 店: '🏪',
  房间: '🚪', 猫: '🐱', 桌子: '🪑', 学校: '🏫', 书店: '📚', 午饭: '🍱', 病人: '🤒', 医生: '🧑‍⚕️', 漂亮: '✨',
  椅子: '🪑', 书: '📖', 朋友: '🤝', 唱: '🎤', 歌: '🎵', 电视: '📺', 狗: '🐶', 玩: '🧸', 读书: '📖',
  杯子: '☕', 钱: '💰', 水果: '🍉', 苹果: '🍎', 便宜: '🏷️', 商店: '🏬', 衣服: '👕', 贵: '💎', 穿: '👗',
  饭店: '🍽️', 开车: '🚗', 车: '🚗', 大学: '🎓', 大学生: '🎓', 弟弟: '👦', 起床: '⏰', 睡觉: '😴', 问: '❓', 说: '💬', 小朋友: '🧒',
  天气: '🌤️', 下雨: '🌧️', 雨: '🌧️', 冷: '🥶', 雪: '❄️', 公司: '🏢', 生病: '🤒', 看病: '🩺', 药: '💊', 喝: '🥤', 热: '🔥', 水: '💧',
  服务员: '🧑‍🍳', 面包: '🍞', 鸡蛋: '🥚', 茶: '🍵', 打电话: '📞', 早饭: '🥐',
  火车: '🚆', 写: '✍️', 听: '👂', 字: '🈶', 中学: '🏫', 小学: '🏫', 飞机: '✈️', 机场: '🛫', 北京: '🏯', 西安: '🏯', 小时: '⏳', 看: '👀',
};

function parse(text) {
  const lessons = [];
  let L = null, T = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [k, ...f] = line.split('|');
    if (k === 'L') {
      L = { n: Number(f[0]), title: f[1], en: f[2], ru: f[3], words: [], texts: [], grammar: [], fill: [], bonus: null };
      lessons.push(L);
      T = null;
    } else if (k === 'W' || k === 'P') {
      const [hz, py, pos, en, ru] = f;
      L.words.push({ hz, py, pos: pos || '', en, ru, ...(k === 'P' ? { proper: true } : {}), ...(EMOJI[hz] ? { img: EMOJI[hz] } : {}) });
    } else if (k === 'T') {
      T = { n: Number(f[0]), scene: f[1], lines: [] };
      L.texts.push(T);
    } else if (k === 'D') {
      T.lines.push({ who: f[0], zh: f[1], en: f[2], ru: f[3] });
    } else if (k === 'G') L.grammar.push(f[0]);
    else if (k === 'F') L.fill.push({ q: f[0], a: f[1], opts: f[2].split(',') });
    else if (k === 'X') L.bonus = { zh: f[0], py: f[1], ru: f[2] };
    else throw new Error('Неизвестная строка: ' + line);
  }
  return lessons;
}

/** Слово относится к тексту, где оно впервые встречается (как в учебнике: словарик после каждого текста). */
function assignWords(L) {
  let last = 0;
  for (const w of L.words) {
    let t = L.texts.findIndex((tx) => tx.lines.some((ln) => ln.zh.includes(w.hz) || ln.who.includes(w.hz)));
    if (t < 0) t = last; // слова, которых нет в текстах (边, 号 …), — к тексту предыдущего слова
    w.text = t + 1;
    last = t;
  }
}

const lessons = parse(fs.readFileSync(SRC, 'utf8'));
lessons.forEach(assignWords);
const course = {
  id: 'hsk1',
  title: 'HSK 1 с нуля',
  source: '新HSK教程 1 · New HSK Course 1 (учебник и рабочая тетрадь)',
  sections: [
    { title: 'Знакомство', lessons: [1, 2, 3] },
    { title: 'Семья и время', lessons: [4, 5, 6] },
    { title: 'Распорядок дня', lessons: [7, 8, 9] },
    { title: 'Покупки и погода', lessons: [10, 11, 12] },
    { title: 'В кафе и в пути', lessons: [13, 14, 15] },
  ],
  lessons,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(course));
const words = lessons.reduce((s, l) => s + l.words.length, 0);
console.log(`Уроков: ${lessons.length}, слов: ${words}, реплик: ${lessons.reduce((s, l) => s + l.texts.reduce((a, t) => a + t.lines.length, 0), 0)}`);
