'use strict';
/*
 * ИИ-функции на Claude API: карточки из конспекта и чат-репетитор по набору.
 * Работают, только если задан ANTHROPIC_API_KEY (переменная окружения Vercel или сервера).
 */
const Anthropic = require('@anthropic-ai/sdk').default;

const MODEL = 'claude-opus-5-5';
// Если модель откажется отвечать по соображениям безопасности, запрос сам перейдёт на рекомендуемую резервную модель.
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };

let client = null;
const enabled = () => !!process.env.ANTHROPIC_API_KEY;
function getClient() {
  if (!client) client = new Anthropic({ maxRetries: 2, timeout: 120 * 1000 });
  return client;
}

class AiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Текст ответа или понятная ошибка при отказе / обрыве. */
function textOf(msg) {
  if (msg.stop_reason === 'refusal') throw new AiError(422, 'ИИ отказался обрабатывать этот запрос. Попробуйте переформулировать.');
  return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
}

function wrapError(e) {
  if (e instanceof AiError) return e;
  if (e instanceof Anthropic.RateLimitError) return new AiError(429, 'ИИ сейчас перегружен, попробуйте через минуту.');
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new AiError(503, 'Ключ ANTHROPIC_API_KEY не подходит. Проверьте его в настройках сервера.');
  }
  if (e instanceof Anthropic.BadRequestError) return new AiError(400, 'ИИ не смог обработать запрос: ' + e.message);
  if (e instanceof Anthropic.APIConnectionError) return new AiError(502, 'Не удалось связаться с ИИ. Попробуйте ещё раз.');
  if (e instanceof Anthropic.APIError) return new AiError(502, `Ошибка ИИ (${e.status ?? 'сеть'}). Попробуйте ещё раз.`);
  return e;
}

const CARDS_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Короткое название набора' },
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { term: { type: 'string' }, definition: { type: 'string' } },
        required: ['term', 'definition'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'cards'],
  additionalProperties: false,
};

const GENERATE_SYSTEM = `Ты составляешь учебные карточки (термин — определение) из конспекта пользователя.
Правила:
- Бери только то, что есть в конспекте; ничего не выдумывай.
- Термин короткий (слово, понятие, дата, формула, вопрос). Определение — одно-два предложения, понятные без конспекта.
- Одна карточка — один факт. Без повторов.
- Язык карточек — язык конспекта, если пользователь не попросил другое.
- Для иностранных слов: термин — слово на изучаемом языке, определение — перевод.
- Можно выделять ключевое слово в определении разметкой **жирный**; другой разметки не используй.`;

/** Карточки из текста конспекта. */
async function generateCards({ text, count, hint }) {
  if (!enabled()) throw new AiError(503, 'ИИ не настроен: добавьте ANTHROPIC_API_KEY в переменные окружения.');
  const n = count ? `Сделай ровно ${count} карточек (или меньше, если в тексте столько фактов нет).` : 'Сделай столько карточек, сколько в тексте важных фактов, но не больше 60.';
  try {
    const msg = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      ...FALLBACK,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: CARDS_SCHEMA } },
      system: GENERATE_SYSTEM,
      messages: [{
        role: 'user',
        content: `${n}${hint ? `\nПожелание пользователя: ${hint}` : ''}\n\n<конспект>\n${text}\n</конспект>`,
      }],
    });
    const raw = textOf(msg);
    let data;
    try { data = JSON.parse(raw); } catch { throw new AiError(502, 'ИИ вернул неполный ответ. Попробуйте текст покороче.'); }
    const cards = (Array.isArray(data.cards) ? data.cards : [])
      .map((c) => ({ term: String(c.term || '').trim().slice(0, 5000), definition: String(c.definition || '').trim().slice(0, 10000) }))
      .filter((c) => c.term && c.definition)
      .slice(0, 100);
    return { title: String(data.title || '').slice(0, 300), cards };
  } catch (e) {
    throw wrapError(e);
  }
}

/** Ответ репетитора. set: { title, cards }, history: [{role, content}] (последнее — сообщение ученика). */
async function tutorReply({ set, history }) {
  if (!enabled()) throw new AiError(503, 'ИИ не настроен: добавьте ANTHROPIC_API_KEY в переменные окружения.');
  const list = set.cards.map((c, i) => `${i + 1}. ${c.term} — ${c.definition}`).join('\n');
  const system = `Ты дружелюбный репетитор в приложении для учебных карточек. Ученик учит набор «${set.title}».
Помогай выучить именно эти термины: задавай вопросы по одному, проверяй ответы, объясняй ошибки, приводи примеры и мнемоники.
Когда проверяешь ученика, не показывай ответ, пока он не попробует. Отвечай кратко (обычно 1–5 предложений), на языке ученика.
Пиши обычным текстом; для выделения можно использовать **жирный**. Если вопрос не связан с учёбой, мягко верни разговор к набору.

<карточки>
${list}
</карточки>`;
  try {
    const msg = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      ...FALLBACK,
      output_config: { effort: 'low' },
      system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
      messages: history,
    });
    return textOf(msg);
  } catch (e) {
    throw wrapError(e);
  }
}

module.exports = { enabled, generateCards, tutorReply, AiError, MODEL };
