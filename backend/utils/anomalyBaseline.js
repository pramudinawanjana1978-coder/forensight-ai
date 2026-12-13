const version = "isolation-forest-synthetic-1";
const features = ["failedLoginRate", "accessDenialRate", "errorRate", "loginRunRate", "eventsPerSecond", "peakEventsPerMinute"];
const sampleSize = 64;
const treeCount = 96;
const maxDepth = Math.ceil(Math.log2(sampleSize));

function randomGenerator(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function syntheticNormal(random) {
  return [random() * 0.09, random() * 0.025, random() * 0.12,
    random() * 0.12, random() * 1.2, 1 + random() * 35];
}

function expectedDepth(size) {
  if (size <= 1) return 0;
  let harmonic = 0;
  for (let i = 1; i < size; i++) harmonic += 1 / i;
  return 2 * harmonic - 2 * (size - 1) / size;
}

function tree(rows, depth, random) {
  if (rows.length <= 1 || depth >= maxDepth) return { size: rows.length };
  const bounds = rows[0].map((_, index) => {
    const values = rows.map(row => row[index]);
    return { index, min: Math.min(...values), max: Math.max(...values) };
  }).filter(({ min, max }) => min < max);
  if (!bounds.length) return { size: rows.length };
  const { index, min, max } = bounds[Math.floor(random() * bounds.length)];
  const split = min + (max - min) * (0.001 + random() * 0.998);
  return {
    index, split,
    left: tree(rows.filter(row => row[index] < split), depth + 1, random),
    right: tree(rows.filter(row => row[index] >= split), depth + 1, random),
  };
}

function pathLength(node, point) {
  if (node.size !== undefined) return expectedDepth(node.size);
  return 1 + pathLength(point[node.index] < node.split ? node.left : node.right, point);
}

function train(dimensions, seed) {
  const random = randomGenerator(seed);
  return Array.from({ length: treeCount }, () => tree(
    Array.from({ length: sampleSize }, () => syntheticNormal(random).slice(0, dimensions)), 0, random));
}

const forests = new Map([[4, train(4, 31415)], [6, train(6, 31415)]]);
const baselines = [0.045, 0.0125, 0.06, 0.06, 0.6, 18.5];

function score(point) {
  const forest = forests.get(point.length);
  const depth = forest.reduce((sum, node) => sum + pathLength(node, point), 0) / forest.length;
  return 2 ** (-depth / expectedDepth(sampleSize));
}

const calibrationRandom = randomGenerator(62831);
const thresholds = new Map([4, 6].map(dimensions => {
  const scores = Array.from({ length: 512 }, () => score(syntheticNormal(calibrationRandom).slice(0, dimensions)));
  scores.sort((a, b) => a - b);
  return [dimensions, scores[Math.floor(scores.length * 0.95)]];
}));

function detectAnomalies(content, statistics) {
  const total = statistics.totalEvents;
  if (total < 20) return { status: "insufficient_data", version, minimumEvents: 20 };
  let burst = 0;
  let consecutive = 0;
  const timestamps = [];
  const minutes = new Map();
  for (const line of content.split(/\r?\n/)) {
    if (!line.trim()) continue;
    consecutive = /\b(login failed|failed login|authentication failed|invalid password)\b/i.test(line)
      ? consecutive + 1 : 0;
    burst = Math.max(burst, consecutive);
    const stamp = line.match(/^\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))/);
    const time = stamp ? Date.parse(stamp[1]) : NaN;
    if (Number.isFinite(time)) {
      timestamps.push(time);
      const minute = Math.floor(time / 60000);
      minutes.set(minute, (minutes.get(minute) || 0) + 1);
    }
  }
  const point = [statistics.failedLogins / total, statistics.unauthorizedAccess / total,
    statistics.errorEvents / total, burst / total];
  if (timestamps.length >= total * 0.8) {
    const range = timestamps.reduce(([min, max], time) => [Math.min(min, time), Math.max(max, time)], [Infinity, -Infinity]);
    const elapsed = Math.max(1, (range[1] - range[0]) / 1000);
    let peak = 0;
    for (const count of minutes.values()) peak = Math.max(peak, count);
    point.push(timestamps.length / elapsed, peak);
  }
  const value = score(point);
  const threshold = thresholds.get(point.length);
  const contributions = point.map((feature, index) => {
    const replacement = point.slice();
    replacement[index] = baselines[index];
    return { feature: features[index], value: feature, scoreDecrease: value - score(replacement) };
  }).sort((a, b) => b.scoreDecrease - a.scoreDecrease);
  return { status: "scored", version, score: value, threshold, flagged: value >= threshold, contributions };
}

function evaluateSynthetic() {
  const random = randomGenerator(91827);
  const metrics = {};
  for (const dimensions of [4, 6]) {
    let tp = 0, fp = 0, fn = 0, tn = 0;
    for (let i = 0; i < 240; i++) {
      const expected = i >= 120;
      const point = syntheticNormal(random).slice(0, dimensions);
      if (expected) {
        const feature = i % dimensions;
        point[feature] = [0.8, 0.7, 0.9, 0.8, 8, 200][feature];
      }
      const flagged = score(point) >= thresholds.get(dimensions);
      if (expected && flagged) tp++;
      if (expected && !flagged) fn++;
      if (!expected && flagged) fp++;
      if (!expected && !flagged) tn++;
    }
    const precision = tp / (tp + fp || 1);
    const recall = tp / (tp + fn);
    metrics[dimensions] = { threshold: thresholds.get(dimensions), tp, fp, fn, tn, precision, recall,
      f1: 2 * precision * recall / (precision + recall || 1), falsePositiveRate: fp / (fp + tn) };
  }
  return metrics;
}

if (require.main === module) console.log(JSON.stringify(evaluateSynthetic(), null, 2));
module.exports = detectAnomalies;
