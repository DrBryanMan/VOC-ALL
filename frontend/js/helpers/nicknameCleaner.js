/**
 * Nickname Extractor & Text Cleaner Helper
 * Extracts clean unique nicknames from credits, telegram posts, character lists with emojis,
 * markdown links, punctuation, and role headers.
 */

/**
 * Cleans individual nickname token: removes links, leading @, quotes, surrounding punctuation.
 * @param {string} str
 * @returns {string}
 */
export function cleanNickname(str) {
  if (!str) return '';
  // Remove markdown link syntax if passed raw: [Name](url) -> Name
  str = str.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  // Remove parenthesized or bracketed URLs: (https://...) or (t.me/...)
  str = str.replace(/\(\s*(?:https?:\/\/|t\.me\/)[^)]*\)/gi, '');
  str = str.replace(/\[\s*(?:https?:\/\/|t\.me\/)[^\]]*\]/gi, '');
  // Remove raw URLs without eating closing parens, brackets, commas, or semicolons
  str = str.replace(/https?:\/\/[^\s,\)\];"'»”>\]]+/gi, '');
  str = str.replace(/t\.me\/[^\s,\)\];"'»”>\]]+/gi, '');
  // Remove empty parentheses or brackets
  str = str.replace(/\(\s*\)|\[\s*\]/g, '');
  // Remove emojis and pictographs
  str = str.replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\uFE0F\u200D]+/gu, '');
  // Remove leading @ if present: @username -> username
  str = str.replace(/^@+/, '');
  // Remove leading/trailing punctuation, quotes, brackets, commas, semicolons, dashes, Ukrainian quotes «» „“”
  str = str.replace(/^[\s,;:\-–—"'`\(\)\[\]{}<>*#~|/\\!«»„“”]+/, '');
  str = str.replace(/[\s,;:\-–—"'`\(\)\[\]{}<>*#~|/\\!«»„“”]+$/, '');
  // Normalize internal whitespace
  str = str.replace(/\s+/g, ' ');
  return str.trim();
}

/**
 * Splits text by commas, semicolons, newlines, slashes, or pipes,
 * ignoring delimiters that are inside parentheses or brackets.
 * @param {string} text
 * @returns {string[]}
 */
function splitOutsideParens(text) {
  const result = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '(' || char === '[') {
      depth++;
      current += char;
    } else if (char === ')' || char === ']') {
      if (depth > 0) depth--;
      current += char;
    } else if ((char === ',' || char === ';' || char === '\n' || char === '|' || char === '/') && depth === 0) {
      if (current.trim()) result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) result.push(current);
  return result;
}

/**
 * Extracts an array of unique participant objects with clean nicknames and optional extra_info.
 * Preserves all cleaning capabilities: removes telegram markdown links, character prefixes, leading/trailing punctuation.
 *
 * @param {string} rawText
 * @returns {Array<{ name: string, extra_info: string | null, rawName: string }>}
 */
export function extractParticipantsWithNotes(rawText) {
  if (!rawText || !rawText.trim()) return [];

  const lines = rawText.split(/\r?\n/);
  const items = [];

  for (let line of lines) {
    line = line.trim();
    if (!line) continue;

    // 1. Strip leading list bullets or numbers: e.g. "1. ", "1) ", "• ", "- ", "* ", "+ "
    line = line.replace(/^\s*(?:\d+[\.\)]|[•*+►▪▫–—\-])\s+/, '');

    // 2. Check if line is purely a role/credits header
    if (/^(ролі\s+озвучували|ролі\s+дублювали|актори\s+озвучення|озвучували|озвучка|озвучення|дабери|голоси|переклад|перекладали|саби|субтитри|таймінг|звук|ролі):?\s*$/i.test(line)) {
      continue;
    }

    // 3. If line starts with a header prefix followed by content: "Озвучення: Вася, Петя"
    const headerPrefixMatch = line.match(/^(?:ролі\s+озвучували|ролі\s+дублювали|актори\s+озвучення|озвучували|озвучка|озвучення|дабери|голоси|переклад|перекладали|саби|субтитри|таймінг|звук|робота\s+над\s+релізом)\s*[:\-—–]\s*(.+)$/i);
    if (headerPrefixMatch) {
      line = headerPrefixMatch[1].trim();
    }

    // 4. Separate adjacent markdown links [Name1](url1) [Name2](url2) with a comma, then replace [Name](url) with Name
    let parsedLine = line.replace(/(\[[^\]]+\]\([^)]*\))\s+(?=\[)/g, '$1, ');
    parsedLine = parsedLine.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

    // 5. Strip parenthesized or bracketed URLs and Telegram handles: e.g. (https://t.me/lea_dubbing), (t.me/...), (@username)
    parsedLine = parsedLine.replace(/\(\s*(?:https?:\/\/|t\.me\/)[^)]*\)/gi, ' ');
    parsedLine = parsedLine.replace(/\[\s*(?:https?:\/\/|t\.me\/)[^\]]*\]/gi, ' ');
    parsedLine = parsedLine.replace(/\(\s*@[a-zA-Z0-9_]+\s*\)/g, ' ');

    // 6. Strip standalone URLs without eating closing parentheses, brackets, or commas
    parsedLine = parsedLine.replace(/https?:\/\/[^\s,\)\];"'»”>\]]+/gi, ' ');
    parsedLine = parsedLine.replace(/t\.me\/[^\s,\)\];"'»”>\]]+/gi, ' ');

    // 7. Remove any empty parentheses or brackets left after URL removal
    parsedLine = parsedLine.replace(/\(\s*\)|\[\s*\]/g, ' ');

    // 8. Replace word-level conjunctions that separate names: " та ", " і ", " й ", " & ", " and "
    parsedLine = parsedLine.replace(/\s+(?:та|і|й|and|&)\s+/gi, ', ');

    // 9. Split line by commas/semicolons outside parentheses
    const parts = splitOutsideParens(parsedLine);

    for (let part of parts) {
      let trimmedPart = part.trim();
      if (!trimmedPart) continue;

      // Check character-actor dash inside token: "Штарк — matvii_orchestra"
      const dashMatch = trimmedPart.match(/^.+?[\s\t]*[-—–:]\s+(.+)$/);
      if (dashMatch) {
        trimmedPart = dashMatch[1].trim();
      }

      // Extract parentheses content: e.g. "Davoust (1-6)" or "LinLin (1-12 серія)"
      let extraInfo = null;
      let nameCandidate = trimmedPart;

      const parenMatch = trimmedPart.match(/^(.*?)\s*[\(\[]([^\)\]]+)[\)\]]\s*$/);
      if (parenMatch) {
        nameCandidate = parenMatch[1];
        const candidateNote = parenMatch[2].replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '').trim();
        if (candidateNote && !/^(?:https?:\/\/|t\.me\/|@)/i.test(candidateNote)) {
          extraInfo = candidateNote;
        }
      }

      const cleanedName = cleanNickname(nameCandidate);
      if (cleanedName) {
        items.push({
          name: cleanedName,
          extra_info: extraInfo || null,
          rawName: cleanedName,
        });
      }
    }
  }

  // Deduplicate case-insensitively, preserving first seen casing and merging extra_info if present
  const seen = new Map();
  const uniqueItems = [];

  for (const item of items) {
    const lower = item.name.toLowerCase();
    if (!seen.has(lower)) {
      seen.set(lower, item);
      uniqueItems.push(item);
    } else {
      const existing = seen.get(lower);
      if (!existing.extra_info && item.extra_info) {
        existing.extra_info = item.extra_info;
      }
    }
  }

  return uniqueItems;
}

/**
 * Extracts an array of unique nicknames from raw text.
 * Case-insensitive deduplication, preserving original casing of first appearance.
 * @param {string} rawText
 * @returns {string[]}
 */
export function extractNicknamesArray(rawText) {
  return extractParticipantsWithNotes(rawText).map(item => item.name);
}

/**
 * Extracts clean nicknames and returns them as a single comma-separated string.
 * @param {string} rawText
 * @returns {string}
 */
export function extractNicknames(rawText) {
  return extractNicknamesArray(rawText).join(', ');
}
