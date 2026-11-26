'use strict';
// Разбор лога игры после вылета: человеческие подсказки вместо стены текста.
const RULES = [
  [/OutOfMemoryError|GC overhead limit/i, 'oom', 'Игре не хватило памяти. Увеличьте оперативную память в «Оптимизации» или в настройках сборки (для модов обычно 4–6 ГБ).'],
  [/Could not reserve enough space|Invalid maximum heap size|Initial heap size set to a larger value/i, 'heap', 'Выделено больше памяти, чем доступно системе. Уменьшите значение в «Оптимизации».'],
  [/UnsupportedClassVersionError|class file version (\d+)|has been compiled by a more recent version of the Java Runtime/i, 'java', 'Версия Java не подходит этой версии Minecraft или моду. Оставьте путь к Java пустым: лаунчер сам скачает нужную.'],
  [/Missing or unsupported mandatory dependencies|requires .* (of|version)|Incompatible mod set|Mod .* requires|depends on/i, 'deps', 'Какому-то моду не хватает другого мода или версия не подходит. Установите зависимость (часто Fabric API) или отключите проблемный мод во вкладке «Моды».'],
  [/NoSuchMethodError|NoClassDefFoundError|AbstractMethodError|IncompatibleClassChangeError/i, 'mismatch', 'Моды несовместимы между собой или с версией игры. Проверьте, что все моды собраны под вашу версию Minecraft и загрузчик; обновите их или отключите по одному.'],
  [/Mixin apply failed|MixinApplyError|InvalidMixinException/i, 'mixin', 'Конфликт модов (Mixin). Отключайте недавно добавленные моды по одному, пока игра не запустится.'],
  [/GLFW error|OpenGL|Pixel format not accelerated|WGL|failed to create (the )?window|Unable to load a DLL/i, 'gpu', 'Проблема с видеодрайвером или OpenGL. Обновите драйвер видеокарты; на ноутбуке запустите Java на дискретной видеокарте.'],
  [/Failed to download|UnknownHostException|Connection (timed out|reset)|SSLHandshakeException/i, 'net', 'Игра не смогла скачать файлы: проверьте интернет, антивирус и VPN, затем запустите снова.'],
  [/Exception in thread "main" java\.lang\.NoSuchFieldError.*optifine|optifine.*(incompatible|crash)/i, 'optifine', 'OptiFine не подходит этой версии игры или Forge. Скачайте OptiFine ровно под вашу версию Minecraft.'],
  [/Unable to access jarfile|Error: Could not find or load main class|ClassNotFoundException: net\.minecraft\.client\.main\.Main/i, 'files', 'Файлы версии повреждены. Удалите версию в «Версиях» (или смените её и верните) и запустите заново: лаунчер докачает всё.'],
];

// lines: массив строк лога; code: код выхода. Возвращает [{ id, text }] без повторов.
function analyze(lines, code) {
  const text = Array.isArray(lines) ? lines.join('\n') : String(lines || '');
  const out = [];
  for (const [re, id, hint] of RULES) if (re.test(text) && !out.some((h) => h.id === id)) out.push({ id, text: hint });
  if (!out.length && code !== 0 && code !== null && code !== undefined) {
    out.push({ id: 'unknown', text: `Игра завершилась с ошибкой (код ${code}). Откройте «Лог игры» во вкладке «Оптимизация», последние строки обычно указывают причину.` });
  }
  return out;
}

module.exports = { analyze };
