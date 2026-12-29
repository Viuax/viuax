// Draws a year of GitHub contributions as paper lanterns on a lake.
// One lantern per active day: columns are weeks, rows are weekdays (Sunday is furthest away).
// No dependencies. Run by .github/workflows/lanterns.yml, or locally:
//   GITHUB_TOKEN=... node scripts/lanterns.mjs <login> <output.svg>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const PAPER = ["", "#c4622c", "#e98b3a", "#f9b659", "#ffe0a0"]; // busier days burn brighter
const ROW_Y = [214, 231, 251, 274, 301, 333, 370]; // lake rows, far to near

export async function fetchDays(login, token) {
  const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{
    weeks{contributionDays{date weekday contributionCount contributionLevel}}}}}}`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { authorization: `bearer ${token}`, "content-type": "application/json", "user-agent": login },
    body: JSON.stringify({ query, variables: { login } }),
  });
  const json = await res.json();
  const weeks = json.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!weeks) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(json.errors ?? json.message ?? json)}`);
  return weeks.flatMap((w, week) =>
    w.contributionDays.map((d) => ({ week, weekday: d.weekday, date: d.date, level: LEVEL[d.contributionLevel] ?? 0 })));
}

// The same date always drifts to the same spot, so the lake doesn't reshuffle between runs.
function drift(date) {
  let h = 2166136261;
  for (const c of date) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 13;
  return [((h >>> 0) % 1000) / 1000 - 0.5, ((h >>> 10) % 1000) / 1000 - 0.5];
}
const n = (v) => String(Math.round(v * 10) / 10);

export function render(days, template) {
  const last = Math.max(...days.map((d) => d.week));
  const place = (week, row) => {
    const t = row / 6, pitch = 17.6 + 4.3 * t; // weeks spread out as they come closer
    return [600 + (week - last / 2) * pitch * (52 / Math.max(last, 1)), ROW_Y[row], 0.5 + 0.5 * t];
  };
  let still = "", halos = "", months = "", lit = 0;
  const groups = ["", "", "", ""];
  for (const d of [...days].sort((a, b) => a.weekday - b.weekday || a.week - b.week)) {
    const [jx, jy] = drift(d.date);
    let [x, y, k] = place(d.week, d.weekday);
    if (!d.level) { still += `M${n(x + jx * 9 - 3 * k)} ${n(y + jy * 13 * k)}q${n(3 * k)} -1 ${n(6 * k)} 0`; continue; }
    lit++;
    x += jx * 7 * k; y += jy * 7 * k;
    const s = (k * (0.78 + 0.09 * d.level)).toFixed(2);
    if (d.level > 1) halos += `<circle cx="${n(x)}" cy="${n(y - 9 * k)}" r="${n((14 + 9 * d.level) * k)}"/>`;
    groups[(d.week + d.weekday * 2) % 4] +=
      `<g transform="translate(${n(x)} ${n(y)})scale(${s})" color="${PAPER[d.level]}"><use href="#R"/><use href="#L"/></g>`;
  }
  // month names sit under the near row, on the week each month begins
  let seen = "", lastX = -99;
  for (const d of [...days].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const m = d.date.slice(0, 7);
    if (m === seen) continue;
    seen = m;
    const [x] = place(d.week, 6);
    if (Number(d.date.slice(8)) > 7 || x < 40 || x > 1170 || x - lastX < 50) continue;
    months += `<use href="#m${Number(m.slice(5))}" x="${n(x)}" y="411"/>`; lastX = x;
  }
  const art =
    `<path stroke="#6f95c2" stroke-opacity=".38" stroke-width="1.1" stroke-linecap="round" d="${still}"/>` +
    `<g fill="url(#h)">${halos}</g>` +
    groups.map((g, i) => `<g class="g g${i}">${g}</g>`).join("") +
    `<g fill="#b9cde4">${months}</g>`;
  return template.replace("<!--LANTERNS-->", art).replace("<!--TITLE-->", `${lit} lanterns on a lake, one for each day with a GitHub contribution in the past year.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [login, out = "dist/lanterns.svg", from] = process.argv.slice(2);
  const days = from ? JSON.parse(readFileSync(from, "utf8")) : await fetchDays(login, process.env.GITHUB_TOKEN);
  mkdirSync(dirname(out), { recursive: true });
  const svg = render(days, readFileSync(join(HERE, "lake.svg"), "utf8"));
  writeFileSync(out, svg);
  console.log(`${out}: ${days.filter((d) => d.level).length} lanterns, ${(svg.length / 1024).toFixed(0)} KB`);
}
