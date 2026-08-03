const VB_W = 800;
const VB_H = 440;
const MARGIN = { top: 56, right: 30, bottom: 56, left: 56 }; // leave room for y-aaxis label & percentage tick labels
const INNER_W = VB_W - MARGIN.left - MARGIN.right;
const INNER_H = VB_H - MARGIN.top - MARGIN.bottom;
const THRESHOLD = 6.5;
const RATE_DOMAIN_MAX = 0.35; // fixed scale so risk bars are comparable across scenes

const colorBaseline = getVar('--baseline');
const colorRisk = getVar('--risk');

function getVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// ---- state --------------------------------------------------
const state = {
  scene: 'overview',
  data: null
};

// ---- scene copy -----------------------
const SCENE_COPY = {
  overview: {
    title: 'Who gets diagnosed?',
    dek: 'Each dot is one patient, placed by glycated hemoglobin (glyhb). Values at or above 6.5 mark a diabetes diagnosis.'
  },
  age: {
    title: 'Risk climbs steadily with age',
    dek: 'Diabetic rate by age group. Younger patients are rarely diagnosed; risk rises sharply after 45.'
  },
  frame: {
    title: 'A larger frame carries more risk',
    dek: 'Diabetic rate by body frame size, self-reported at intake.'
  },
  gender: {
    title: 'Gender barely moves the needle',
    dek: 'Diabetic rate by gender — the flattest of the three demographic lenses.'
  }
};

const DIM_CONFIG = {
  age: {
    accessor: d => ageBucket(d.age),
    categories: ['19-30', '31-45', '46-60', '61-92'],
    axisLabel: 'Age group',
    format: k => k
  },
  frame: {
    accessor: d => d.frame,
    categories: ['small', 'medium', 'large'],
    axisLabel: 'Body frame',
    format: k => cap(k)
  },
  gender: {
    accessor: d => d.gender,
    categories: ['female', 'male'],
    axisLabel: 'Gender',
    format: k => cap(k)
  }
};

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function ageBucket(age) {
  if (age <= 30) return '19-30';
  if (age <= 45) return '31-45';
  if (age <= 60) return '46-60';
  return '61-92';
}

// ---- jitter -------------------------------------------------------------
// so dots don't reshuffle on redraw
function hashJitter(id) {
  let h = 0;
  const s = String(id);
  for (let i = 0; i < s.length; i++) { h = (h << 5) - h + s.charCodeAt(i); h |= 0; }
  return ((h % 1000) / 1000);
}

// ---- boot -------------------------------------------------------------
const svg = d3.select('#chart').attr('viewBox', `0 0 ${VB_W} ${VB_H}`);
const tooltip = d3.select('#tooltip');

// data must be in data/diabetes.csv
// if this does not exist, data will not load & tabs will be disabled
d3.csv('data/diabetes.csv', d3.autoType).then(raw => {
  const data = raw
    .filter(d => d.glyhb != null && d.age != null && d.gender && d.frame)
    .map(d => ({ ...d, diabetic: d.glyhb >= THRESHOLD }));

  state.data = data;
  render();

  // enable drill-down tabs once the overview data is in hand
  d3.selectAll('.tab[data-scene]').property('disabled', false);
});

d3.selectAll('.tab').on('click', function () {
  const scene = d3.select(this).attr('data-scene');
  if (d3.select(this).property('disabled')) return;
  setScene(scene);
});

function setScene(scene) {
  state.scene = scene;
  d3.selectAll('.tab').attr('aria-current', function () {
    return d3.select(this).attr('data-scene') === scene ? 'true' : 'false';
  });
  render();
}

// ---- render dispatcher --------------------------------------------------
function render() {
  svg.selectAll('*').remove();
  const copy = SCENE_COPY[state.scene];
  d3.select('#scene-title').text(copy.title);
  d3.select('#scene-dek').text(copy.dek);

  if (state.scene === 'overview') renderOverview(state.data);
  else renderDrilldown(state.scene, state.data);
}

// ---- SCENE: overview  ----------------------------
function renderOverview(data) {
  const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);

  const x = d3.scaleLinear()
    .domain([d3.min(data, d => d.glyhb) - 0.3, d3.max(data, d => d.glyhb) + 0.3])
    .range([0, INNER_W]);

  // x-axis
  g.append('g')
    .attr('class', 'axis')
    .attr('transform', `translate(0,${INNER_H})`)
    .call(d3.axisBottom(x).ticks(8));

  g.append('text')
    .attr('class', 'axis-label')
    .attr('x', INNER_W / 2)
    .attr('y', INNER_H + 40)
    .attr('text-anchor', 'middle')
    .text('Glycated hemoglobin (glyhb)');

  // threshold line
  g.append('line')
    .attr('class', 'threshold-line')
    .attr('x1', x(THRESHOLD)).attr('x2', x(THRESHOLD))
    .attr('y1', -10).attr('y2', INNER_H);

  g.append('text')
    .attr('class', 'threshold-label')
    .attr('x', x(THRESHOLD) + 6)
    .attr('y', -14)
    .text('diabetic threshold, glyhb \u2265 6.5');

  // jittered strip
  const yMid = INNER_H / 2;
  const jitterRange = INNER_H / 2 - 12;

  const dots = g.selectAll('circle.dot')
    .data(data, d => d.id)
    .join('circle')
    .attr('class', d => 'dot ' + (d.diabetic ? 'above' : 'below'))
    .attr('cx', d => x(d.glyhb))
    .attr('cy', d => yMid + hashJitter(d.id) * jitterRange)
    .attr('r', 0)
    .on('mousemove', (event, d) => showTooltip(event,
      `<strong>Patient ${d.id}</strong><br>` +
      `glyhb: ${d.glyhb.toFixed(2)} (${d.diabetic ? 'diabetic' : 'below threshold'})<br>` +
      `age ${d.age}, ${d.gender}, ${d.frame} frame`))
    .on('mouseleave', hideTooltip);

  dots.transition().duration(500).attr('r', 3.6);

  // annotation: overall rate
  const diabeticCount = data.filter(d => d.diabetic).length;
  const rate = (diabeticCount / data.length * 100).toFixed(1);

  const noteY = 24;
  const anchorX = x(THRESHOLD) + 40;
  const anchorY = yMid - jitterRange * 0.55;
  const dx = anchorX < INNER_W / 2 ? 90 : -190;

  addAnnotation(g, {
    x: anchorX, y: anchorY,
    dx, dy: noteY - anchorY,
    title: `${rate}% cross the threshold`,
    label: `${diabeticCount} of ${data.length} patients are diagnosed diabetic (glyhb \u2265 6.5).`
  });
}

// ---- SCENE: drilldown bar charts ------------------
function renderDrilldown(dim, data) {
  const cfg = DIM_CONFIG[dim];
  const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);

  const rolled = d3.rollup(
    data,
    v => ({ n: v.length, diabetic: v.filter(d => d.diabetic).length }),
    cfg.accessor
  );

  const groups = cfg.categories.map(key => {
    const rec = rolled.get(key) || { n: 0, diabetic: 0 };
    return { key, n: rec.n, diabetic: rec.diabetic, rate: rec.n ? rec.diabetic / rec.n : 0 };
  });

  const x = d3.scaleBand().domain(cfg.categories).range([0, INNER_W]).padding(0.38);
  const y = d3.scaleLinear().domain([0, RATE_DOMAIN_MAX]).range([INNER_H, 0]);
  const color = d3.scaleLinear().domain([0, RATE_DOMAIN_MAX]).range([colorBaseline, colorRisk]);

  g.append('g')
    .attr('class', 'axis')
    .attr('transform', `translate(0,${INNER_H})`)
    .call(d3.axisBottom(x).tickFormat(cfg.format));

  g.append('g')
    .attr('class', 'axis')
    .call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('.0%')));

  g.append('text')
    .attr('class', 'axis-label')
    .attr('transform', 'rotate(-90)')
    .attr('x', -INNER_H / 2).attr('y', -45)
    .attr('text-anchor', 'middle')
    .text('Diabetic rate');

  const bars = g.selectAll('rect.bar')
    .data(groups, d => d.key)
    .join('rect')
    .attr('class', 'bar')
    .attr('x', d => x(d.key))
    .attr('width', x.bandwidth())
    .attr('y', INNER_H)
    .attr('height', 0)
    .attr('fill', d => color(d.rate))
    .on('mousemove', (event, d) => showTooltip(event,
      `<strong>${cfg.format(d.key)}</strong><br>` +
      `${(d.rate * 100).toFixed(1)}% diabetic<br>` +
      `${d.diabetic} of ${d.n} patients`))
    .on('mouseleave', hideTooltip);

  bars.transition().duration(500)
    .attr('y', d => y(d.rate))
    .attr('height', d => INNER_H - y(d.rate));

  g.selectAll('text.bar-label')
    .data(groups, d => d.key)
    .join('text')
    .attr('class', 'bar-label')
    .attr('x', d => x(d.key) + x.bandwidth() / 2)
    .attr('y', d => y(d.rate) - 10)
    .attr('opacity', 0)
    .text(d => (d.rate * 100).toFixed(1) + '%')
    .transition().delay(400).duration(300).attr('opacity', 1);

  g.selectAll('text.bar-sublabel')
    .data(groups, d => d.key)
    .join('text')
    .attr('class', 'bar-sublabel')
    .attr('x', d => x(d.key) + x.bandwidth() / 2)
    .attr('y', INNER_H + 34)
    .text(d => `n=${d.n}`);

  addDimAnnotation(g, dim, groups, x, y);
}

// ---- render annoatation dynamically ------------------------------------------
function addDimAnnotation(g, dim, groups, x, y) {
  // anchor every note near a fixed safe zone at the top of the inner chart,
  // flipping left/right so the 190px-wide note never runs off either edge
  const noteY = 24;

  if (dim === 'gender') {
    const [a, b] = groups;
    const spread = Math.abs(a.rate - b.rate) * 100;
    const anchorKey = a.rate >= b.rate ? a.key : b.key;
    const anchorRate = Math.max(a.rate, b.rate);
    const anchorX = x(anchorKey) + x.bandwidth() / 2;
    const dx = anchorX < INNER_W / 2 ? 90 : -190;

    addAnnotation(g, {
      x: anchorX, y: y(anchorRate),
      dx, dy: noteY - y(anchorRate),
      title: `Only ${spread.toFixed(1)} points apart`,
      label: `${cap(a.key)} (${(a.rate * 100).toFixed(1)}%) and ${cap(b.key)} (${(b.rate * 100).toFixed(1)}%) face nearly the same risk.`
    });
    return;
  }

  // age & frame: highlight the highest-risk category vs the lowest
  const sorted = [...groups].sort((p, q) => q.rate - p.rate);
  const top = sorted[0];
  const bottom = groups[0];
  const multiple = (top.rate / Math.max(bottom.rate, 0.001)).toFixed(1);

  const topLabel = DIM_CONFIG[dim].format(top.key);
  const bottomLabel = DIM_CONFIG[dim].format(bottom.key);
  const anchorX = x(top.key) + x.bandwidth() / 2;
  const dx = anchorX < INNER_W / 2 ? 90 : -190;

  addAnnotation(g, {
    x: anchorX, y: y(top.rate),
    dx, dy: noteY - y(top.rate),
    title: `${multiple}\u00D7 higher risk`,
    label: `${topLabel} patients are diagnosed diabetic at ${(top.rate * 100).toFixed(1)}%, versus ${(bottom.rate * 100).toFixed(1)}% for ${bottomLabel}.`
  });
}

// ---- shared annotation template ------------------------------------------
// keeps title/label styleing consistent
function addAnnotation(g, { x, y, dx, dy, title, label }) {
  const ann = [{
    note: { title, label, wrap: 190, padding: 8 },
    x, y, dx, dy
  }];
  const makeAnnotations = d3.annotation()
    .type(d3.annotationCalloutElbow)
    .annotations(ann);

  g.append('g').attr('class', 'annotation-group').call(makeAnnotations);
}

// ---- tooltip helpers -------------------------------------------------
function showTooltip(event, html) {
  tooltip.html(html)
    .style('left', event.clientX + 'px')
    .style('top', (event.clientY - 12) + 'px')
    .classed('visible', true);
}
function hideTooltip() {
  tooltip.classed('visible', false);
}