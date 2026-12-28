/** The files that importCity.mjs writes besides the squares, which are called like "3_-12.json" */
const OWN = ['districts.json', 'streets.json', 'land.json', 'places.json'];
const SQUARE = /^-?\d+_-?\d+\.json$/;

/** Which files of the map folder importCity.mjs may replace, and which layers belong to other tools */
export function splitFiles(names) {
  const isOwn = (name) => OWN.includes(name) || SQUARE.test(name);
  return { own: names.filter(isOwn), layers: names.filter((name) => !isOwn(name)) };
}
