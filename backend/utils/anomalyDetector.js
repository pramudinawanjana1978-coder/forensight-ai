const version = "robust-tail-synthetic-2";
const labels = ["Failed login rate", "Access denial rate", "System error rate",
  "Peak failed logins per 20 events", "Peak denials per 20 events", "Event rate",
  "Peak events per 10 seconds", "Peak failed logins per minute"];

function features(content) {
  const lines = content.split(/\r?\n/).filter(line => line.trim());
  if (lines.length < 20) return null;
  let fails = 0, denials = 0, errors = 0, peakFails = 0, peakDenials = 0;
  const events = [];
  const window = [];
  let windowFails = 0, windowDenials = 0;
  for (const line of lines) {
    const failed = Number(/\b(login failed|failed login|authentication failed|invalid password|failed password)\b/i.test(line));
    const denied = Number(/\b(unauthorized access|access denied|permission denied)\b/i.test(line));
    fails += failed;
    denials += denied;
    errors += Number(/\b(error|exception|critical)\b/i.test(line));
    window.push({ failed, denied });
    windowFails += failed;
    windowDenials += denied;
    if (window.length > 20) {
      const previous = window.shift();
      windowFails -= previous.failed;
      windowDenials -= previous.denied;
    }
    peakFails = Math.max(peakFails, windowFails);
    peakDenials = Math.max(peakDenials, windowDenials);
    const stamp = line.match(/^\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))/);
    const time = stamp ? Date.parse(stamp[1]) : NaN;
    if (Number.isFinite(time)) events.push({ time, failed });
  }
  const rates = [fails / lines.length, denials / lines.length, errors / lines.length, peakFails, peakDenials];
  if (events.length < 0.8 * lines.length) return rates;
  events.sort((a, b) => a.time - b.time);
  let left = 0, failLeft = 0, shortPeak = 0, failPeak = 0, currentFails = 0;
  for (const [right, event] of events.entries()) {
    currentFails += event.failed;
    while (event.time - events[left].time >= 10000) left++;
    while (event.time - events[failLeft].time >= 60000) currentFails -= events[failLeft++].failed;
    shortPeak = Math.max(shortPeak, right - left + 1);
    failPeak = Math.max(failPeak, currentFails);
  }
  return [...rates, (events.length - 1) / Math.max(1, (events.at(-1).time - events[0].time) / 1000), shortPeak, failPeak];
}

function randomFrom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function syntheticLog(random, scenario, timed) {
  const count = 45 + Math.floor(random() * 155);
  const failureRate = 0.01 + random() * 0.10;
  const denialRate = random() * 0.045;
  const errorRate = 0.015 + random() * 0.11;
  const cadence = 2 + random() * 10;
  const start = 8 + Math.floor(random() * (count - 30));
  const span = 5 + Math.floor(random() * 17);
  const intensity = 0.25 + random() * 0.6;
  const normalBurst = random() < 0.22;
  let now = Date.UTC(2024, 0, 1);
  return Array.from({ length: count }, (_, i) => {
    const burst = i >= start && i < start + span;
    now += Math.max(250, cadence * (0.35 + random()) * 1000 * (scenario === "traffic" && burst ? 0.12 : 1));
    const draw = random();
    let message = draw < failureRate ? "login failed" : draw < failureRate + denialRate ? "access denied"
      : draw < failureRate + denialRate + errorRate ? "system error" : "request completed";
    if (burst && random() < intensity) {
      if (scenario === "login" || (normalBurst && i < start + 3)) message = "login failed";
      if (scenario === "denial") message = "access denied";
      if (scenario === "error") message = "system error";
    }
    return (timed ? new Date(now).toISOString() + " " : "") + message;
  }).join("\n");
}

function quantile(values, p) {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * p)];
}

function train(timed) {
  const random = randomFrom(timed ? 81201 : 81202);
  const training = Array.from({ length: 600 }, () => features(syntheticLog(random, "normal", timed)));
  const floors = [0.025, 0.015, 0.025, 1, 1, 0.04, 1, 1];
  return training[0].map((_, index) => {
    const column = training.map(row => row[index]);
    const median = quantile(column, 0.5);
    const scale = Math.max(floors[index], quantile(column, 0.75) - quantile(column, 0.25));
    return { median, scale };
  });
}

function value(point, model) {
  const tail = point.map((observed, index) => Math.max(0, (observed - model[index].median) / model[index].scale));
  return Math.max(...tail);
}

function examples(seed, timed, negatives, perScenario) {
  const random = randomFrom(seed);
  const scenarios = timed ? ["login", "denial", "error", "traffic"] : ["login", "denial", "error"];
  return [...Array(negatives).fill("normal"), ...scenarios.flatMap(scenario => Array(perScenario).fill(scenario))]
    .map(scenario => ({ log: syntheticLog(random, scenario, timed), expected: scenario !== "normal" }));
}

function metrics(rows, threshold) {
  const matrix = { tp: 0, fp: 0, fn: 0, tn: 0 };
  for (const row of rows) {
    const flag = row.score >= (threshold ?? row.threshold);
    matrix[row.expected ? (flag ? "tp" : "fn") : (flag ? "fp" : "tn")]++;
  }
  const { tp, fp, fn, tn } = matrix;
  return { ...matrix, precision: tp / (tp + fp || 1), recall: tp / (tp + fn || 1),
    f1: 2 * tp / (2 * tp + fp + fn || 1), falsePositiveRate: fp / (fp + tn || 1) };
}

function calibrate(model, timed) {
  const validation = examples(timed ? 62151 : 62152, timed, 300, 25)
    .map(row => ({ expected: row.expected, score: value(features(row.log), model) }));
  const candidates = [...new Set(validation.map(row => row.score)), Infinity];
  return candidates.map(threshold => ({ threshold, ...metrics(validation, threshold) }))
    .filter(result => result.falsePositiveRate <= 0.05)
    .sort((a, b) => b.f1 - a.f1 || b.threshold - a.threshold)[0].threshold;
}

const models = new Map([false, true].map(timed => {
  const model = train(timed);
  return [timed, { model, threshold: calibrate(model, timed) }];
}));

function normalized(raw) {
  return raw / (1 + raw);
}

function detect(content) {
  const point = features(content);
  if (!point) return { status: "insufficient_data", version, minimumEvents: 20 };
  const { model, threshold } = models.get(point.length === 8);
  const raw = value(point, model);
  const score = normalized(raw);
  const contributions = point.map((observed, index) => {
    const replacement = point.slice();
    replacement[index] = model[index].median;
    return { feature: labels[index], value: observed, scoreDecrease: score - normalized(value(replacement, model)) };
  }).sort((a, b) => b.scoreDecrease - a.scoreDecrease);
  return { status: "scored", version, score, threshold: normalized(threshold), flagged: raw >= threshold, contributions };
}

function evaluate() {
  const baseline = require("./anomalyBaseline");
  const analyze = require("./evidenceAnalyzer");
  return Object.fromEntries([false, true].map(timed => {
    const holdout = examples(timed ? 97657 : 97658, timed, 400, 35);
    const evaluateModel = scorer => metrics(holdout.map(({ log, expected }) => ({
      expected, ...scorer(log, analyze(log).statistics),
    })));
    return [timed ? "timestamped" : "untimed", { baseline: evaluateModel(baseline), improved: evaluateModel(detect),
      threshold: normalized(models.get(timed).threshold) }];
  }));
}

if (require.main === module) console.log(JSON.stringify(evaluate(), null, 2));
module.exports = detect;
