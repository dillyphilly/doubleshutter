// One of the player's stats over time, drawn in the place of the grid of numbers. A single series, so
// the title names it and there is no legend; the value above the graph is the day under the pointer.

import { fmtPoints, fmtRate, plural } from "./leaderboard.js?v=2";

const SVGNS = "http://www.w3.org/2000/svg";
const whole = (n) => String(Math.round(n));

// `value` is null on days with nothing to show yet. `line` is how days join up: counts hold until they
// change ("step"), an average drifts ("slope") and boxes shut in a day stand alone ("bar").
const count = (title, color, key, note, unit, units) => ({
  title, color, note, line: "step", value: (d) => d[key],
  read: (d) => (units && d[key] !== 1 ? `${d[key]} ${units}` : plural(d[key], unit)),
});
const STATS = {
  distance: {
    title: "From optimal", color: "red", line: "slope", note: "Your average so far, in points lost per move. Lower is better.",
    value: (d) => (d.moves ? (d.distance / d.moves) * 100 : null), axis: (v) => v.toFixed(2),
    read: (d) => (d.moves ? fmtPoints(d.distance / d.moves, 2) : "–"),
  },
  rate: {
    title: "Shut rate", color: "box", line: "slope", note: "The share of all your games so far that shut the box.",
    value: (d) => (d.games ? (d.wins / d.games) * 100 : null), axis: (v) => `${+v.toFixed(1)}%`,
    read: (d) => (d.wins ? fmtRate(d.wins, d.games) : `0 in ${d.games}`),
  },
  wins: count("Boxes shut", "box", "wins", "Your total so far.", "box", "boxes"),
  perfectRate: {
    title: "Perfect rate", color: "gold", line: "slope", note: "The share of all your games so far that were perfect.",
    value: (d) => (d.games ? (d.perfectGames / d.games) * 100 : null), axis: (v) => `${+v.toFixed(1)}%`,
    read: (d) => (d.perfectGames ? fmtRate(d.perfectGames, d.games) : `0 in ${d.games}`),
  },
  perfectWins: count("Perfect wins", "both", "perfectWins", "Your total so far.", "win"),
  played: count("Play streak", "", "playedStreak", "The streak as it stood each day.", "day"),
  shut: count("Shut streak", "box", "shutStreak", "The streak as it stood each day.", "day"),
  day: { ...count("Most in a day", "box", "dayWins", "Boxes shut on each day. The tallest is your record.", "box", "boxes"), line: "bar" },
};

const fmtDay = (day) => new Date(`${day}T12:00:00`)
  .toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

function svg(tag, attrs, text) {
  const node = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

// A round number at or above `max`, to top the scale. Counts keep to whole numbers.
function ceiling(max, counts) {
  if (max <= 0) return 1;
  const unit = 10 ** Math.floor(Math.log10(max));
  const top = [1, 2, 4, 5, 10].map((m) => m * unit).find((t) => t >= max);
  return counts ? Math.max(1, Math.ceil(top)) : top;
}

let watching = null; // redraws the graph on show when its size changes

/** Draws stat `key` over `days` (see `timeline`) into the graph section `box`. */
export function drawGraph(box, key, days) {
  const stat = STATS[key];
  box.className = stat.color;
  box.querySelector("h3").textContent = stat.title;
  const [value, when] = box.querySelector(".graph-readout").children;
  const note = box.querySelector(".graph-note");
  const plot = box.querySelector(".graph-plot");
  const points = days.filter((d) => stat.value(d) !== null);
  plot.removeAttribute("tabindex");

  watching?.disconnect();
  if (!points.length) {
    value.textContent = "–";
    when.textContent = "Finish a game to start the graph.";
    note.textContent = "";
    plot.replaceChildren();
    return;
  }
  note.textContent = stat.note;

  const counts = stat.line !== "slope";
  const top = ceiling(Math.max(...points.map(stat.value)), counts);
  const axis = stat.axis ?? whole;
  // The day being read: the latest, or the record itself where the title asks for it.
  let at = stat.line === "bar" ? points.map(stat.value).lastIndexOf(Math.max(...points.map(stat.value)))
    : points.length - 1;
  let place = null;

  function read(i) {
    at = Math.min(points.length - 1, Math.max(0, i));
    value.textContent = stat.read(points[at]);
    when.textContent = fmtDay(points[at].day);
    place?.(at);
  }

  function draw() {
    const width = plot.clientWidth, height = plot.clientHeight;
    if (!width || !height) return;
    const left = 34, right = width - 6, roof = 6, floor = height - 18;
    const step = (right - left) / points.length;
    const x = (i) => (stat.line === "bar" ? left + step * (i + 0.5)
      : points.length === 1 ? (left + right) / 2 : left + ((right - left) * i) / (points.length - 1));
    const y = (v) => floor - ((floor - roof) * v) / top;
    const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" });

    const defs = svg("defs", {});
    const both = svg("linearGradient", { id: "graph-both", x1: 0, x2: width, y1: 0, y2: 0, gradientUnits: "userSpaceOnUse" });
    both.append(svg("stop", { offset: "0.3", "stop-color": "#f2c14e" }), svg("stop", { offset: "0.7", "stop-color": "#b79cff" }));
    defs.append(both);
    root.append(defs);

    for (const v of counts && top < 2 ? [0, top] : [0, top / 2, top]) {
      root.append(svg("line", { class: "rule", x1: left, x2: right, y1: y(v), y2: y(v) }),
        svg("text", { x: left - 6, y: y(v) + 4, "text-anchor": "end" }, axis(v)));
    }
    const short = { month: "short", day: "numeric" };
    const label = (day) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, short);
    root.append(svg("text", { x: left, y: height - 2 }, label(points[0].day)));
    if (points.length > 1) root.append(svg("text", { x: right, y: height - 2, "text-anchor": "end" }, label(points.at(-1).day)));

    if (stat.line === "bar") {
      const thick = Math.max(1, Math.min(24, step - 2));
      points.forEach((d, i) => {
        const v = stat.value(d);
        if (!v) return;
        const r = Math.min(4, thick / 2, floor - y(v));
        const l = x(i) - thick / 2;
        root.append(svg("path", { class: "bar",
          d: `M${l} ${floor}V${y(v) + r}q0 ${-r} ${r} ${-r}h${thick - 2 * r}q${r} 0 ${r} ${r}V${floor}z` }));
      });
    } else if (points.length > 1) {
      const path = points.map((d, i) => (i === 0 ? `M${x(0)} ${y(stat.value(d))}`
        : stat.line === "step" ? `H${x(i)}V${y(stat.value(d))}` : `L${x(i)} ${y(stat.value(d))}`)).join("");
      root.append(svg("path", { class: "wash", d: `${path}V${floor}H${x(0)}z` }), svg("path", { class: "series", d: path }));
    }

    const cursor = svg("line", { class: "cursor", y1: roof, y2: floor });
    const dot = svg("circle", { class: "dot", r: 4.5 });
    root.append(cursor, dot);
    place = (i) => {
      cursor.setAttribute("x1", x(i));
      cursor.setAttribute("x2", x(i));
      dot.setAttribute("cx", x(i));
      dot.setAttribute("cy", y(stat.value(points[i])));
    };
    plot.replaceChildren(root);
    place(at);
    const seek = (e) => {
      const from = e.clientX - plot.getBoundingClientRect().left;
      read(stat.line === "bar" ? Math.floor((from - left) / step)
        : Math.round(((from - left) / (right - left)) * (points.length - 1)));
    };
    plot.onpointerdown = plot.onpointermove = seek;
  }

  // The keyboard reads the days one at a time.
  plot.setAttribute("tabindex", "0");
  plot.setAttribute("role", "group");
  plot.setAttribute("aria-label", `${stat.title} over time. Use the arrow keys to read each day.`);
  plot.onkeydown = (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    read(at + by);
  };

  read(at);
  draw();
  watching = new ResizeObserver(draw);
  watching.observe(plot);
}
