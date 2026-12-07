"""Свои звуковые эффекты курса: синтез с нуля (numpy), без сэмплов.
Запуск: python3 scripts/course/gen_sfx.py  → public/course/sfx/*.mp3
Тембр: «маримба» (основной тон + неровный 4-й обертон) и «колокольчик» для искр,
лёгкая реверберация из затухающего шума, мягкая компрессия и нормализация."""
import numpy as np, subprocess, os, tempfile, wave
SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'course', 'sfx')
rng = np.random.default_rng(7)

def t_(d): return np.arange(int(SR * d)) / SR
def env(n, a=0.004, d=0.25):
    t = np.arange(n) / SR
    e = np.minimum(t / a, 1.0) * np.exp(-t / d)
    return e
def marimba(f, d=0.6, dec=0.22, bright=0.35):
    t = t_(d); n = len(t)
    s = np.sin(2*np.pi*f*t) * env(n, 0.003, dec)
    s += bright * np.sin(2*np.pi*f*3.93*t) * env(n, 0.002, dec*0.22)
    s += 0.12 * np.sin(2*np.pi*f*9.2*t) * env(n, 0.001, dec*0.08)
    return s
def bell(f, d=1.0, dec=0.5):
    t = t_(d); n = len(t); s = np.zeros(n)
    for r, a, k in [(1, 1, 1), (2.76, .45, .6), (5.4, .25, .35), (8.93, .12, .2)]:
        s += a * np.sin(2*np.pi*f*r*t + rng.random()*6) * env(n, 0.002, dec*k)
    return s
def thump(f0=180, f1=90, d=0.35):
    t = t_(d); n = len(t)
    f = f1 + (f0 - f1) * np.exp(-t / 0.06)
    ph = 2*np.pi*np.cumsum(f) / SR
    s = (np.sin(ph) + 0.3*np.sin(2*ph)) * env(n, 0.004, 0.11)
    return s
def whoosh(d=0.5, up=True):
    n = int(SR*d); noise = rng.standard_normal(n)
    # полосовой фильтр с плывущей частотой: простая резонансная секция 2-го порядка
    out = np.zeros(n); y1 = y2 = 0.0
    for i in range(n):
        x = i / n
        fc = 400 + (3200 if up else -0) * (x if up else 1-x) + (0 if up else 400)
        r = 0.985; th = 2*np.pi*fc/SR
        y = noise[i]*(1-r) + 2*r*np.cos(th)*y1 - r*r*y2
        y2, y1 = y1, y; out[i] = y
    e = np.sin(np.pi*np.linspace(0, 1, n))**2
    return out * e * 6
def mix(parts, d):
    out = np.zeros(int(SR*d))
    for at, s, g in parts:
        i = int(SR*at); j = min(len(out), i+len(s)); out[i:j] += g * s[:j-i]
    return out
def reverb(x, wet=0.18, dec=0.9):
    n = int(SR*dec); ir = rng.standard_normal(n) * np.exp(-np.arange(n)/SR/ (dec/5))
    ir[:int(SR*0.012)] = 0
    L = len(x)+n; y = np.fft.irfft(np.fft.rfft(x, L) * np.fft.rfft(ir, L), L)
    y = y / (np.max(np.abs(y)) + 1e-9) * np.max(np.abs(x))
    out = np.zeros(len(x)+n); out[:len(x)] += x; out += wet*y
    return out
def finish(x, peak=0.89, tail=0.02):
    x = np.tanh(x / (np.max(np.abs(x)) + 1e-9) * 1.4)
    x = x / np.max(np.abs(x)) * peak
    # обрезать тишину в хвосте
    a = np.abs(x); last = np.nonzero(a > 0.002)[0][-1] + int(SR*tail)
    x = x[:last]; f = int(SR*0.02); x[-f:] *= np.linspace(1, 0, f)
    return x
def save(name, x):
    os.makedirs(OUT, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tf:
        w = wave.open(tf.name, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype('<i2').tobytes()); w.close()
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', tf.name, '-ac', '1', '-b:a', '96k', os.path.join(OUT, name + '.mp3')], check=True)
    os.unlink(tf.name)

N = lambda m: 440 * 2 ** ((m - 69) / 12)  # MIDI → Гц
# Верно: две ноты вверх (ми → ля) и искра колокольчика
save('ok', finish(reverb(mix([(0, marimba(N(76), .5, .2), .9), (0.075, marimba(N(81), .6, .26), 1.0), (0.09, bell(N(93), .6, .25), .16)], 0.8), .16, .7)))
# Ошибка: мягкий глухой «бум» вниз, без резкости
save('bad', finish(reverb(mix([(0, thump(210, 120, .3), 1.0), (0.11, thump(150, 80, .32), .8)], 0.5), .1, .4), peak=.75))
# Серия ×5: быстрое арпеджио до-ми-соль-до и звон
save('combo', finish(reverb(mix([(0.00, marimba(N(72), .4, .16), .8), (0.06, marimba(N(76), .4, .16), .85), (0.12, marimba(N(79), .4, .16), .9), (0.18, marimba(N(84), .7, .3), 1.0),
                               (0.2, bell(N(96), .9, .4), .22), (0.26, bell(N(91), .9, .4), .14)], 1.2), .22, 1.0)))
# Праздник: взлёт (вжух) + аккорд-колокольчики
save('celebrate', finish(reverb(mix([(0, whoosh(.45), .5), (0.32, marimba(N(72), .9, .35), .7), (0.32, marimba(N(79), .9, .35), .6), (0.32, marimba(N(84), 1.0, .4), .8),
                                   (0.36, bell(N(96), 1.2, .5), .25), (0.48, bell(N(100), 1.2, .5), .18), (0.6, bell(N(103), 1.2, .5), .14)], 1.8), .25, 1.2)))
# Урок пройден: фанфара из пяти нот и финальный аккорд
seq = [(0, 72), (.11, 76), (.22, 79), (.33, 84)]
parts = [(a, marimba(N(m), .5, .2), .85) for a, m in seq]
parts += [(.5, marimba(N(m), 1.2, .5), g) for m, g in [(76, .55), (79, .55), (84, .7), (88, .8)]]
parts += [(.52, bell(N(100), 1.4, .6), .2), (.66, bell(N(96), 1.2, .5), .14)]
save('win', finish(reverb(mix(parts, 2.2), .25, 1.3)))
# Огонёк серии дней: тёплый «пуф» и колокольчик
save('streak', finish(reverb(mix([(0, whoosh(.35), .45), (0.22, marimba(N(79), .7, .3), .7), (0.3, marimba(N(86), .8, .35), .8), (0.32, bell(N(98), 1.0, .45), .18)], 1.4), .22, 1.0)))
# Тап по варианту: короткий деревянный щелчок
save('tap', finish(mix([(0, marimba(N(84), .12, .03, .6), 1.0)], 0.15), peak=.5, tail=.005))
print('ok', sorted(os.listdir(OUT)))

# гром: резкий треск (белый шум с быстрым спадом) + низкий раскатистый гул
def lowpass(x, fc):
    a = np.exp(-2*np.pi*fc/SR); y = np.zeros_like(x); acc = 0.0
    for i in range(len(x)):
        acc = (1-a)*x[i] + a*acc; y[i] = acc
    return y
def thunder(d=1.4):
    n = int(SR*d); t = np.arange(n)/SR
    crack = rng.standard_normal(n) * np.exp(-t/0.035)
    crack = crack - lowpass(crack, 900) * 0.7
    rumble = lowpass(lowpass(rng.standard_normal(n), 140), 140) * 9
    rumble *= np.minimum(t/0.05, 1) * np.exp(-t/0.45) * (1 + 0.5*np.sin(2*np.pi*7*t))
    return crack*0.9 + rumble
save('thunder', finish(reverb(thunder(), .25, 1.0), peak=.85))

# удар о землю: суб-бас с падающей частотой, щелчок атаки и короткий шумовой «бах»
def impact(d=0.9):
    n = int(SR*d); t = np.arange(n)/SR
    f = 38 + 70*np.exp(-t/0.09)
    sub = np.sin(2*np.pi*np.cumsum(f)/SR) * np.minimum(t/0.003, 1) * np.exp(-t/0.28)
    click = rng.standard_normal(n) * np.exp(-t/0.006)
    body = lowpass(rng.standard_normal(n), 500) * 4 * np.exp(-t/0.08)
    return sub*1.2 + click*0.35 + body
save('impact', finish(reverb(impact(), .12, .6), peak=.9))
