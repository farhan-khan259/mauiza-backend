import { readFile } from 'node:fs/promises';

let treebank;

export function indexDoers(source, words) {
  const doers = new Map();
  for (const graph of source.split(/^go\s*$/m)) {
    const nodes = new Map();
    const phrases = new Map();
    for (const [, ids, kind, value] of graph.matchAll(/^(n\d+(?:,\s*n\d+)*)\s*=\s*(\w+)\(([^\r\n]*)\)\s*$/gm)) {
      const idsList = ids.split(/,\s*/);
      if (kind === 'word' || kind === 'reference') {
        const segments = words.get(value)?.segments;
        if (segments?.length !== idsList.length) continue;
        idsList.forEach((node, index) => nodes.set(node, {
          address: value, segment: segments[index], reference: kind === 'reference'
        }));
      } else {
        const range = /^n(\d+)\s*-\s*n(\d+)$/.exec(value);
        if (range) phrases.set(ids, [Number(range[1]), Number(range[2])]);
        else nodes.set(ids, { implicit: true, text: value === '*' ? '' : value });
      }
    }
    for (const [, relation, dependent, head] of graph.matchAll(/^(subj|subjx|pass)\((n\d+)\s*-\s*(n\d+)\)\s*$/gm)) {
      const target = nodes.get(head);
      if (!target || target.reference || target.segment?.pos !== 'V') continue;
      const passive = target.segment.features.includes('PASS');
      if ((relation === 'pass') !== passive) continue;
      const subject = nodes.get(dependent);
      if (subject?.implicit) {
        doers.set(target.address, { implicit: true, text: subject.text });
      } else if (subject?.segment) {
        doers.set(target.address, { implicit: false, text: subject.segment.form });
      } else if (phrases.has(dependent)) {
        const [first, last] = phrases.get(dependent);
        const text = [];
        let address;
        for (let index = first; index <= last; index++) {
          const node = nodes.get('n' + index);
          if (!node?.segment) continue;
          if (node.address !== address && text.length) text.push(' ');
          text.push(node.segment.form);
          address = node.address;
        }
        if (text.length) doers.set(target.address, { implicit: false, text: text.join('') });
      }
    }
  }
  return doers;
}

export async function verbDoer(address, words) {
  treebank ??= readFile(new URL('./quranic-corpus-syntax.txt', import.meta.url), 'utf8')
    .then(source => indexDoers(source, words))
    .catch(error => { treebank = undefined; throw error; });
  return (await treebank).get(address) || null;
}
