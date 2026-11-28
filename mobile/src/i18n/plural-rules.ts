/**
 * Intl.PluralRules for i18next's `_one` / `_few` / `_many` / `_ordinal_*` keys. Hermes doesn't ship it, and
 * without it i18next falls back to "1 → one, everything else → other": "2th place", and the wrong Russian
 * and Hindi plural forms. Forced (not only when missing) so iOS and Android pick plural forms the same way.
 * Imported first in ./index so it's in place before i18next starts. Add a locale-data file per new language.
 */
import '@formatjs/intl-pluralrules/polyfill-force.js';
import '@formatjs/intl-pluralrules/locale-data/de.js';
import '@formatjs/intl-pluralrules/locale-data/en.js';
import '@formatjs/intl-pluralrules/locale-data/es.js';
import '@formatjs/intl-pluralrules/locale-data/fr.js';
import '@formatjs/intl-pluralrules/locale-data/hi.js';
import '@formatjs/intl-pluralrules/locale-data/id.js';
import '@formatjs/intl-pluralrules/locale-data/it.js';
import '@formatjs/intl-pluralrules/locale-data/ja.js';
import '@formatjs/intl-pluralrules/locale-data/ko.js';
import '@formatjs/intl-pluralrules/locale-data/pt.js';
import '@formatjs/intl-pluralrules/locale-data/ru.js';
import '@formatjs/intl-pluralrules/locale-data/tr.js';
import '@formatjs/intl-pluralrules/locale-data/zh.js';
