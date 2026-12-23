
'use strict';

const stopWords = new Set(
  'about after again also another around back because been before being between both can could did does doing down each even first from get going good had has have having her here him his how into its just know less like made make many might more most much must need new note now off one only other our out over own same see she should some still such take than that the their them then there these they thing this those through time too under until use used very want was way well were what when where which while who why will with work would year you your'.split(' ')
);

function tokens(text) {
  return (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(word => !stopWords.has(word));
}

function countTerms(note) {
  const counts = new Map();
  function add(words, weight) {
    for (const word of words) counts.set(word, (counts.get(word) || 0) + weight);
  }
  add(tokens((note.body || '').slice(0, 5000)), 1);
  add(tokens(note.title || ''), 3);
  for (const keyword of note.kw || []) {
    const words = tokens(keyword);
    add(words, 2);
    if (words.length) add(['keyword:' + words.join(' ')], 4);
  }
  return counts;
}

function direction(term) {
  let bits = 2166136261;
  for (const char of term) bits = Math.imul(bits ^ char.codePointAt(0), 16777619);
  return [0x85ebca6b, 0x27d4eb2d, 0x165667b1].map(seed => {
    const mixed = Math.imul(bits ^ (bits >>> 16), seed) >>> 0;
    return mixed / 2147483648 - 1;
  });
}

function makeGraph(notes, cats) {
  const index = new Map(cats.map((name, i) => [name, i]));
  const category = notes.map(n => index.get(n.cat === 'Technology' ? 'Software' : n.cat) ?? index.get('Uncategorised'));
  const counts = notes.map(countTerms), frequency = new Map(), terms = new Map();
  for (const row of counts) {
    for (const word of row.keys()) frequency.set(word, (frequency.get(word) || 0) + 1);
  }
  const commonLimit = Math.max(16, notes.length * .22);
  for (const [word, count] of frequency) {
    if (count > commonLimit && !word.startsWith('keyword:')) continue;
    terms.set(word, { weight: 1 + Math.log((notes.length + 1) / (count + 1)), direction: direction(word), postings: [] });
  }
  const vectors = counts.map((row, i) => {
    const vector = [], position = [0, 0, 0];
    let total = 0;
    for (const [word, count] of row) {
      const term = terms.get(word);
      if (!term) continue;
      const value = (1 + Math.log(count)) * term.weight;
      vector.push([term, value]);
      total += value * value;
    }
    const norm = Math.sqrt(total) || 1;
    for (const item of vector) {
      const [term, value] = item;
      item[1] = value / norm;
      term.postings.push([i, item[1]]);
      for (let axis = 0; axis < position.length; axis++) position[axis] += term.direction[axis] * item[1];
    }
    return { vector, position: vector.length ? position : direction(notes[i].key) };
  });

  const scores = new Float32Array(notes.length);
  const related = vectors.map(({ vector }, i) => {
    scores.fill(0);
    for (const [term, value] of vector) {
      for (const [index, strength] of term.postings) scores[index] += value * strength;
    }
    const nearest = [];
    for (let j = 0; j < scores.length; j++) {
      if (j === i || scores[j] < .03 || nearest.length === 5 && scores[j] <= scores[nearest[4]]) continue;
      const at = nearest.findIndex(index => scores[index] < scores[j]);
      nearest.splice(at < 0 ? nearest.length : at, 0, j);
      if (nearest.length > 5) nearest.pop();
    }
    return nearest;
  });

  return notes.map((n, i) => {
    const r = related[i];
    // A short note may share no meaningful terms. Keep those links visibly distinct.
    const categoryOnly = !r.length;
    if (categoryOnly) {
      for (let step = 1; step < notes.length && r.length < 5; step++) {
        for (const j of [i - step, i + step]) {
          if (j >= 0 && j < notes.length && category[j] === category[i] && r.length < 5) r.push(j);
        }
      }
    }
    const m = vectors[i].position.map((value, axis) => {
      if (categoryOnly) return value;
      const nearby = r.reduce((sum, j) => sum + vectors[j].position[axis], 0) / r.length;
      return .75 * value + .25 * nearby;
    });
    return {
      i: n.key, t: n.title || '', b: n.body || '', c: category[i], categoryOnly,
      k: n.kw || [], f: n.fav === true, d: n.mod ? new Date(n.mod).toLocaleDateString() : '', m, r
    };
  });
}

self.addEventListener('message', ({ data }) => {
  const { notes, cats } = data;
  self.postMessage({ cats, notes: makeGraph(notes, cats) });
});
