'use strict';

/*
 * Генератор паролів.
 *
 * Джерело випадковості — window.crypto.getRandomValues (CSPRNG браузера).
 * Math.random() не використовується ніде.
 *
 * Індекс символу обирається рівномірно методом відкидання (rejection sampling)
 * по 32-бітних значеннях, тому modulo bias відсутній.
 */

var CHARSETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()_+-=[]{};:,.<>?'
};

// Символи, які легко сплутати при читанні/переписуванні вручну.
var AMBIGUOUS = 'Il1O0o';

var LIMITS = {
  length: { min: 8, max: 128, def: 16 },
  count: { min: 1, max: 10, def: 1 }
};

/** Рівномірно випадкове ціле в діапазоні [0, n). */
function secureRandomInt(n) {
  if (!Number.isInteger(n) || n <= 0 || n > 0x100000000) {
    throw new RangeError('Некоректний діапазон: ' + n);
  }
  // Найбільше кратне n, що вміщується у 2^32: значення понад нього відкидаємо.
  var limit = Math.floor(0x100000000 / n) * n;
  var buf = new Uint32Array(1);
  var x;
  do {
    window.crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return x % n;
}

function removeChars(str, toRemove) {
  return str.split('').filter(function (c) { return toRemove.indexOf(c) === -1; }).join('');
}

/** Повертає масив наборів символів відповідно до налаштувань. */
function buildCharsets(opts) {
  var sets = [CHARSETS.lower];
  if (opts.uppercase) sets.push(CHARSETS.upper);
  if (opts.numbers) sets.push(CHARSETS.digits);
  if (opts.symbols) sets.push(CHARSETS.symbols);
  if (opts.excludeAmbiguous) {
    sets = sets.map(function (s) { return removeChars(s, AMBIGUOUS); });
  }
  return sets;
}

/**
 * Генерує пароль, у якому гарантовано є хоча б один символ з кожного
 * обраного набору. Якщо згенерований пароль цю умову не виконує, він
 * відкидається повністю і генерується новий — так розподіл лишається
 * рівномірним серед усіх допустимих паролів (на відміну від підходу
 * «вставити по одному символу з кожного набору на випадкові позиції»).
 */
function generatePassword(length, opts) {
  var sets = buildCharsets(opts);
  var alphabet = sets.join('');
  var n = alphabet.length;

  for (;;) {
    var out = new Array(length);
    for (var i = 0; i < length; i++) {
      out[i] = alphabet.charAt(secureRandomInt(n));
    }
    var ok = sets.every(function (set) {
      return out.some(function (c) { return set.indexOf(c) !== -1; });
    });
    if (ok) return out.join('');
  }
}

/**
 * Ентропія пароля в бітах з урахуванням вимоги «хоча б один символ з кожного
 * набору» (формула включень-виключень).
 */
function passwordEntropyBits(length, opts) {
  var sets = buildCharsets(opts);
  var n = sets.join('').length;
  var k = sets.length;
  var p = 0; // частка допустимих паролів серед усіх n^length
  for (var mask = 0; mask < (1 << k); mask++) {
    var removed = 0;
    var bits = 0;
    for (var j = 0; j < k; j++) {
      if (mask & (1 << j)) { removed += sets[j].length; bits++; }
    }
    var term = Math.pow((n - removed) / n, length);
    p += (bits % 2 === 0) ? term : -term;
  }
  return length * Math.log2(n) + Math.log2(p);
}

function strengthLabel(bits) {
  if (bits < 50) return { text: 'слабкий', cls: 'weak' };
  if (bits < 70) return { text: 'середній', cls: 'medium' };
  if (bits < 100) return { text: 'надійний', cls: 'strong' };
  return { text: 'дуже надійний', cls: 'very-strong' };
}

function clampInt(value, limits) {
  var v = parseInt(value, 10);
  if (!Number.isFinite(v)) v = limits.def;
  return Math.min(limits.max, Math.max(limits.min, v));
}

function readOptions() {
  var lengthEl = document.getElementById('length');
  var countEl = document.getElementById('count');
  var length = clampInt(lengthEl.value, LIMITS.length);
  var count = clampInt(countEl.value, LIMITS.count);
  lengthEl.value = length;
  countEl.value = count;
  return {
    length: length,
    count: count,
    uppercase: document.getElementById('uppercase').checked,
    numbers: document.getElementById('numbers').checked,
    symbols: document.getElementById('symbols').checked,
    excludeAmbiguous: document.getElementById('exclude-ambiguous').checked
  };
}

function updateEntropy() {
  var opts = readOptions();
  var bits = passwordEntropyBits(opts.length, opts);
  var s = strengthLabel(bits);
  var el = document.getElementById('entropy');
  el.textContent = 'Стійкість: ≈' + Math.floor(bits) + ' біт ентропії — ' + s.text;
  el.className = 'entropy ' + s.cls;
}

function showStatus(button, text) {
  var old = button.getAttribute('data-label') || button.textContent;
  button.setAttribute('data-label', old);
  button.textContent = text;
  clearTimeout(button._t);
  button._t = setTimeout(function () { button.textContent = old; }, 1500);
}

function copyText(input, button) {
  var text = input.value;
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(
      function () { showStatus(button, '✓'); },
      function () { legacyCopy(input, button); }
    );
  } else {
    legacyCopy(input, button);
  }
}

function legacyCopy(input, button) {
  input.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  showStatus(button, ok ? '✓' : '✗');
}

function generate() {
  var opts = readOptions();
  var container = document.getElementById('passwords');
  container.textContent = '';

  for (var i = 0; i < opts.count; i++) {
    var password = generatePassword(opts.length, opts);

    var item = document.createElement('div');
    item.className = 'password-item';

    var input = document.createElement('input');
    input.type = 'text';
    input.value = password;
    input.readOnly = true;
    // Не віддаємо пароль у хмарну перевірку правопису / автозаповнення.
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('aria-label', 'Згенерований пароль ' + (i + 1));

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-button';
    btn.textContent = '📋';
    btn.title = 'Копіювати';
    btn.setAttribute('aria-label', 'Копіювати пароль ' + (i + 1));
    btn.addEventListener('click', (function (inp, b) {
      return function () { copyText(inp, b); };
    })(input, btn));

    item.appendChild(input);
    item.appendChild(btn);
    container.appendChild(item);
  }
  updateEntropy();
}

/** Формат дати для Google Calendar: YYYYMMDDTHHMMSSZ. */
function toGCalDate(d) {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function generateGoogleCalendarLink() {
  var start = new Date();
  var end = new Date(start.getTime() + 60 * 60 * 1000);

  var params = new URLSearchParams({
    action: 'TEMPLATE',
    text: 'Час змінити пароль',
    details: 'Нагадування про планову зміну пароля. Генератор паролів Держспецзв’язку: https://pass.cip.gov.ua',
    location: 'Онлайн',
    recur: 'RRULE:FREQ=DAILY;INTERVAL=30;COUNT=12'
  });
  // Скісну риску між датами лишаємо незакодованою — так її очікує Google Calendar.
  return 'https://calendar.google.com/calendar/render?' + params.toString() +
    '&dates=' + toGCalDate(start) + '/' + toGCalDate(end);
}

function showGoogleCalendarLink() {
  var div = document.getElementById('calendar-link');
  div.textContent = '';
  var a = document.createElement('a');
  a.href = generateGoogleCalendarLink();
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = 'Додати подію у календар';
  div.appendChild(a);
}

document.addEventListener('DOMContentLoaded', function () {
  document.getElementById('length').value = LIMITS.length.def;
  document.getElementById('generate-btn').addEventListener('click', generate);
  document.getElementById('calendar-btn').addEventListener('click', showGoogleCalendarLink);
  ['uppercase', 'numbers', 'symbols', 'exclude-ambiguous', 'length'].forEach(function (id) {
    document.getElementById(id).addEventListener('change', updateEntropy);
  });
  document.getElementById('length').addEventListener('input', function () {
    var v = parseInt(this.value, 10);
    if (v >= LIMITS.length.min && v <= LIMITS.length.max) updateEntropy();
  });
  generate();
});
