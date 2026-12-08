const origin = 'https://tafsir.app';
const sources = [
  { id: 'mufradat-ragheb', title: 'Vocabulary of the Words of the Quran', author: 'Al-Raghib Al-Isfahani' },
  { id: 'maqayees', title: 'Language Standards', author: 'Ibn Faris' },
  { id: 'ishtiqaqi', title: 'Etymological Dictionary', author: 'Muhammad Hassan Jabal' }
];

const recentEntries = new Map();
const cacheLifetime = 60 * 60 * 1000;
const maxCachedEntries = 128;

function splitParagraph(paragraph) {
  const parts = [];
  let start = 0;
  while (paragraph.length - start > 3500) {
    const end = paragraph.lastIndexOf(' ', start + 3500);
    if (end <= start) return [paragraph];
    parts.push(paragraph.slice(start, end));
    start = end + 1;
  }
  return [...parts, paragraph.slice(start)];
}

async function translateParagraphs(arabic, translate) {
  const paragraphs = arabic.map(splitParagraph);
  const translations = [];
  let batch = [], size = 0;
  for (const part of paragraphs.flat()) {
    if (size + part.length > 20000 || batch.length >= 100) {
      translations.push(...await translate(batch));
      batch = [];
      size = 0;
    }
    batch.push(part);
    size += part.length;
  }
  if (batch.length) translations.push(...await translate(batch));
  let offset = 0;
  return paragraphs.map(parts => {
    const text = translations.slice(offset, offset + parts.length).join(' ');
    offset += parts.length;
    return text;
  });
}

async function getEntry(source, root, translate) {
  const url = origin + '/' + source.id + '/' + encodeURIComponent(root);
  const result = { ...source, url };
  let arabic;
  try {
    const endpoint = new URL('/get_word.php', origin);
    endpoint.search = new URLSearchParams({ src: source.id, w: root });
    const reply = await fetch(endpoint, { signal: AbortSignal.timeout(6500), redirect: 'error' });
    if (reply.status === 404) return { ...result, status: 'missing' };
    if (!reply.ok) throw new Error('Dictionary request failed');
    const data = (await reply.json())?.data;
    if (!data) return { ...result, status: 'missing' };
    if (typeof data !== 'string') throw new Error('Unexpected dictionary response');
    arabic = data.split(/\r?\n/).map(paragraph => paragraph.trim()).filter(Boolean);
    if (!arabic.length) return { ...result, status: 'missing' };
  } catch {
    return { ...result, status: 'unavailable' };
  }

  try {
    return { ...result, status: 'translated', paragraphs: await translateParagraphs(arabic, translate) };
  } catch {
    return { ...result, status: 'original', paragraphs: arabic };
  }
}

export async function dictionaryEntries(root, translate) {
  const letters = root?.replace(/[\s\p{Mark}]/gu, '');
  if (!letters || !/^\p{Script=Arabic}{2,6}$/u.test(letters)) return [];
  const cached = recentEntries.get(letters);
  if (cached?.expires > Date.now()) return cached.entries;
  recentEntries.delete(letters);
  if (recentEntries.size >= maxCachedEntries) recentEntries.delete(recentEntries.keys().next().value);
  const entries = Promise.all(sources.map(source => getEntry(source, letters, translate)));
  const record = { expires: Date.now() + cacheLifetime, entries };
  recentEntries.set(letters, record);
  if ((await entries).some(entry => ['unavailable', 'original'].includes(entry.status))) {
    record.expires = Date.now() + 60000;
  }
  return entries;
}
