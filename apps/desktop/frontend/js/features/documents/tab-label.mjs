const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function split(text) {
  return Array.from(graphemes.segment(text), ({ segment }) => segment);
}

export function compactTabTitle(title, width, measure) {
  if (measure(title) <= width) return title;
  const extension = title.match(/\.[\p{L}\p{N}]{1,9}$/u)?.[0] || "";
  const characters = split(title);
  const extensionLength = split(extension).length;
  let tailLength = Math.min(characters.length - 1, extensionLength + 5);
  const tail = () => characters.slice(characters.length - tailLength).join("");
  while (tailLength > extensionLength && measure(characters[0] + "…" + tail()) > width)
    tailLength -= 1;
  let low = 0;
  let high = characters.length - tailLength - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(characters.slice(0, middle).join("") + "…" + tail()) <= width) low = middle;
    else high = middle - 1;
  }
  return characters.slice(0, low).join("") + "…" + tail();
}

/** Add the shortest distinguishable parent suffix only to equal file names. */
export function tabLocations(models) {
  const groups = new Map();
  const locations = new Map();
  for (const model of models) {
    if (!model.path) continue;
    const name = model.title.normalize("NFC").toLocaleLowerCase();
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(model);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const parents = group.map(({ path }) => path.split(/[\\/]+/).slice(0, -1));
    const suffix = (parts, count) => parts.slice(-count).join("/");
    for (const [index, parts] of parents.entries()) {
      if (!parts.length) continue;
      let count = 1;
      while (
        count < parts.length &&
        parents.some((other, i) => i !== index && suffix(other, count) === suffix(parts, count))
      )
        count += 1;
      locations.set(group[index].id, suffix(parts, count));
    }
  }
  return locations;
}
