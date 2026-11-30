const svgNamespace = 'http://www.w3.org/2000/svg';
const map = document.getElementById('masterplan');
const mapPanel = document.getElementById('mapPanel');
const tooltip = document.getElementById('mapTooltip');
const selectedCard = document.getElementById('selectedCard');
const touchPan = document.getElementById('touchPan');
const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const moneyFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
let presentationAngle = window.innerWidth <= 767 ? 0 : -48;
const state = { plots: [], selected: null, hovered: null, initialView: null, view: null, pointer: null, drag: null, suppressClick: false, data: null, scene: null };

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function money(amount) {
  return `${moneyFormat.format(amount)} ₽`;
}

function plotPrice(plot) {
  return plot.landPrice;
}

function plotArea(plot) {
  return numberFormat.format(plot.areaM2 / 100);
}

function plotStatuses(plot) {
  return [
    plot.promo === true ? 'Акция' : '',
    plot.availability === 'reserved' ? 'Зарезервирован' : '',
  ].filter(Boolean);
}

function showPlotStatus(id, plot) {
  const status = document.getElementById(id);
  status.textContent = plotStatuses(plot).join(' · ');
  status.hidden = status.textContent.length === 0;
}

function showTooltip(plot, point) {
  document.getElementById('tooltipNumber').textContent = plot.id;
  document.getElementById('tooltipArea').textContent = plotArea(plot);
  document.getElementById('tooltipSquare').textContent = `${numberFormat.format(plot.areaM2)} м²`;
  document.getElementById('tooltipPrice').textContent = money(plotPrice(plot));
  showPlotStatus('tooltipStatus', plot);
  tooltip.hidden = false;
  const bounds = mapPanel.getBoundingClientRect();
  const desiredX = point.x - bounds.left + 19;
  const desiredY = point.y - bounds.top - 12;
  const width = tooltip.offsetWidth || 238;
  const height = tooltip.offsetHeight || 220;
  let x = Math.min(desiredX, bounds.width - width - 12);
  if (desiredX + width > bounds.width - 12) x = point.x - bounds.left - width - 19;
  const y = Math.max(68, Math.min(desiredY, bounds.height - height - 68));
  tooltip.style.left = `${Math.max(12, x)}px`;
  tooltip.style.top = `${y}px`;
}

function updateHighlight() {
  for (const plot of state.plots) {
    const selected = plot.id === state.selected?.id;
    plot.element.classList.toggle('is-selected', selected);
    plot.element.classList.toggle('is-hovered', plot.id === state.hovered?.id);
    plot.element.setAttribute('aria-pressed', String(selected));
    plot.labelElement.classList.toggle('is-selected', selected);
  }
}

function selectPlot(plot, showMobile = true) {
  state.selected = plot;
  selectedCard.classList.remove('is-empty');
  selectedCard.classList.toggle('is-open', showMobile);
  document.getElementById('selectedNumber').textContent = plot.id;
  document.getElementById('selectedArea').textContent = plotArea(plot);
  document.getElementById('selectedSquare').textContent = `${numberFormat.format(plot.areaM2)} м²`;
  document.getElementById('selectedPrice').textContent = money(plotPrice(plot));
  document.getElementById('selectedRate').textContent = `Цена земли · ${money(plot.landRateRubPerSot ?? state.data.landRateRubPerSot)}/сотка`;
  const purchase = document.getElementById('buyPlot');
  purchase.hidden = plot.availability === 'reserved';
  purchase.href = '/?' + new URLSearchParams({ request: 'lot_purchase', lot: plot.id }) + '#masterplan';
  showPlotStatus('selectedStatus', plot);
  updateHighlight();
}

function clearSelection() {
  state.selected = null;
  state.hovered = null;
  selectedCard.classList.remove('is-open');
  selectedCard.classList.add('is-empty');
  tooltip.hidden = true;
  updateHighlight();
}

function setView(view) {
  state.view = view;
  map.setAttribute('viewBox', view.join(' '));
}

function constrainView(view) {
  const [left, top, extentWidth, extentHeight] = state.initialView;
  const [x, y, width, height] = view;
  const rect = map.getBoundingClientRect();
  if (!rect.width || !rect.height) return view;
  const aspect = rect.width / rect.height;
  const visibleWidth = Math.max(width, height * aspect);
  const visibleHeight = Math.max(height, width / aspect);
  const center = (position, origin, extent, visible) => {
    const fit = Math.min(visible, extent);
    const inset = fit * 0.35;
    return Math.max(origin + inset, Math.min(origin + extent - inset, position));
  };
  return [
    center(x + width / 2, left, extentWidth, visibleWidth) - width / 2,
    center(y + height / 2, top, extentHeight, visibleHeight) - height / 2,
    width,
    height,
  ];
}

function zoom(factor, event) {
  if (!state.view) return false;
  const [x, y, width, height] = state.view;
  const nextWidth = Math.max(state.initialView[2] * 0.3, Math.min(state.initialView[2] * 1.15, width * factor));
  if (Math.abs(nextWidth - width) < .001) return false;
  const ratio = nextWidth / width;
  let anchorX = width / 2, anchorY = height / 2;
  if (event) {
    const rect = map.getBoundingClientRect();
    const scale = Math.min(rect.width / width, rect.height / height);
    if (scale) {
      anchorX += (event.clientX - rect.left - rect.width / 2) / scale;
      anchorY += (event.clientY - rect.top - rect.height / 2) / scale;
    }
  }
  setView(constrainView([x + anchorX * (1 - ratio), y + anchorY * (1 - ratio), nextWidth, height * ratio]));
  tooltip.hidden = true;
  return true;
}

function focusPoint(plot) {
  const rect = plot.element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function layoutPlan() {
  const [x, y, width, height] = state.data.viewBox;
  const cx = x + width / 2;
  const cy = y + height / 2;
  state.scene.setAttribute('transform', `rotate(${presentationAngle} ${cx} ${cy})`);
  document.getElementById('compassRose').setAttribute('transform', `rotate(${presentationAngle} 24 24)`);
  for (const plot of state.plots) {
    const [labelX, labelY] = plot.centroid;
    plot.labelElement.setAttribute('transform', `rotate(${-presentationAngle} ${labelX} ${labelY})`);
  }
  const rotatedBoundary = state.data.boundary.points.map(([px, py]) => {
    const radians = presentationAngle * Math.PI / 180;
    return [cx + (px - cx) * Math.cos(radians) - (py - cy) * Math.sin(radians), cy + (px - cx) * Math.sin(radians) + (py - cy) * Math.cos(radians)];
  });
  const left = Math.min(...rotatedBoundary.map(point => point[0]));
  const right = Math.max(...rotatedBoundary.map(point => point[0]));
  const top = Math.min(...rotatedBoundary.map(point => point[1]));
  const bottom = Math.max(...rotatedBoundary.map(point => point[1]));
  const padding = window.innerWidth <= 767 ? 60 : 85;
  state.initialView = [left - padding, top - padding, right - left + padding * 2, bottom - top + padding * 2];
  setView([...state.initialView]);
}

function addPlot(plot, group, labels) {
  const statuses = plotStatuses(plot);
  const classes = ['plot', plot.promo === true ? 'is-promo' : '', plot.availability === 'reserved' ? 'is-reserved' : ''].filter(Boolean);
  const path = svgElement('path', {
    d: plot.path,
    class: classes.join(' '),
    tabindex: '0',
    role: 'button',
    'aria-label': [`Участок ${plot.id}, ${plotArea(plot)} сот., расчётная цена ${money(plotPrice(plot))}`, ...statuses].join(', '),
    'aria-pressed': 'false',
    'data-plot': plot.id,
  });
  const [labelX, labelY] = plot.centroid;
  const label = svgElement('text', {
    x: labelX,
    y: labelY,
    class: 'plot-label',
    transform: `rotate(${-presentationAngle} ${labelX} ${labelY})`,
    'aria-hidden': 'true',
  });
  label.textContent = plot.id;
  plot.element = path;
  plot.labelElement = label;
  group.append(path);
  labels.append(label);
  path.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch' || state.drag?.moving) return;
    state.hovered = plot;
    state.pointer = { x: event.clientX, y: event.clientY };
    updateHighlight();
    showTooltip(plot, state.pointer);
  });
  path.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || state.drag?.moving) return;
    state.pointer = { x: event.clientX, y: event.clientY };
    showTooltip(plot, state.pointer);
  });
  path.addEventListener('pointerleave', () => {
    state.hovered = null;
    tooltip.hidden = true;
    updateHighlight();
  });
  path.addEventListener('click', event => {
    event.stopPropagation();
    selectPlot(plot);
    if (event.pointerType !== 'touch' && window.innerWidth > 767) showTooltip(plot, focusPoint(plot));
  });
  path.addEventListener('focus', () => {
    state.hovered = plot;
    updateHighlight();
    showTooltip(plot, focusPoint(plot));
  });
  path.addEventListener('blur', () => {
    state.hovered = null;
    tooltip.hidden = true;
    updateHighlight();
  });
  path.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectPlot(plot);
    }
  });
}

async function initializePlan() {
  try {
    const response = await fetch('/masterplan/plots.json');
    if (!response.ok) throw new Error('Plan data unavailable');
    const data = await response.json();
    state.data = data;
    state.plots = data.plots.filter(plot => plot.forSale !== false);
    if (!state.plots.length) throw new Error('No residential lots');
    const [x, y, width, height] = data.viewBox;
    const cx = x + width / 2;
    const cy = y + height / 2;
    document.getElementById('compassRose').setAttribute('transform', `rotate(${presentationAngle} 24 24)`);
    const scene = svgElement('g', { transform: `rotate(${presentationAngle} ${cx} ${cy})` });
    state.scene = scene;
    scene.append(svgElement('image', { href: '/genplan/assets/masterplan.svg', x, y, width, height, class: 'plan-background' }));
    const polygons = svgElement('g', { id: 'plots' });
    const labels = svgElement('g', { id: 'plotLabels' });
    for (const plot of state.plots) addPlot(plot, polygons, labels);
    const community = svgElement('g', {'aria-label':'Детская площадка, общая территория'});
    for (const plot of data.plots.filter(plot => plot.forSale === false)) {
      community.append(svgElement('path',{d:plot.path,fill:'#bddc9a','fill-opacity':'.8',stroke:'#f0f7d7','stroke-width':2}));
      const label=svgElement('text',{x:plot.centroid[0],y:plot.centroid[1],'text-anchor':'middle','font-size':15,fill:'#243d30'});label.textContent=plot.id;community.append(label);
    }
    scene.append(polygons, labels, community);
    map.append(scene);
    layoutPlan();
    document.getElementById('plotCount').textContent = state.plots.length;
    const areas = state.plots.map(plot => plot.areaM2 / 100);
    document.getElementById('areaRange').textContent = `${Math.floor(Math.min(...areas))}–${Math.ceil(Math.max(...areas))}`;
    selectPlot(state.plots.find(plot => plot.availability !== 'reserved' && plot.availability !== 'sold') || state.plots[0], false);
    document.getElementById('mapLoading').remove();
    mapPanel.classList.add('ready');
  } catch (error) {
    document.getElementById('mapLoading').textContent = 'Схема временно недоступна';
    console.error(error);
  }
}

document.getElementById('zoomIn').addEventListener('click', () => zoom(0.8));
document.getElementById('zoomOut').addEventListener('click', () => zoom(1.25));
document.getElementById('overview').addEventListener('click', () => {
  if (!state.initialView) return;
  setView([...state.initialView]);
  tooltip.hidden = true;
});
document.getElementById('clearSelection').addEventListener('click', clearSelection);
function setTouchPan(active) {
  mapPanel.classList.toggle('is-touch-pan', active);
  touchPan.setAttribute('aria-pressed', String(active));
  touchPan.textContent = active ? 'Выключить перемещение' : 'Перемещать карту';
}
touchPan.addEventListener('click', () => setTouchPan(touchPan.getAttribute('aria-pressed') !== 'true'));
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (touchPan.getAttribute('aria-pressed') === 'true') setTouchPan(false);
  else clearSelection();
});
map.addEventListener('wheel', event => {
  if (!event.deltaY || !state.view || state.drag) return;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? map.clientHeight : 1;
  const delta = Math.max(-150, Math.min(150, event.deltaY * unit));
  if (zoom(Math.exp(delta * 0.0018), event)) event.preventDefault();
}, { passive: false });
map.addEventListener('keydown', event => {
  if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(0.8); }
  else if (event.key === '-') { event.preventDefault(); zoom(1.25); }
});
map.addEventListener('click', event => {
  if (!state.suppressClick || event.detail === 0) return;
  state.suppressClick = false;
  event.preventDefault();
  event.stopPropagation();
}, { capture: true });
map.addEventListener('click', event => {
  if (!event.target.closest('.plot')) clearSelection();
});
map.addEventListener('pointerdown', event => {
  if (!state.view || !event.isPrimary || event.button !== 0 || state.drag) return;
  const rect = map.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  state.suppressClick = false;
  const view = [...state.view];
  state.drag = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    view,
    scale: Math.max(view[2] / rect.width, view[3] / rect.height),
    horizontal: event.pointerType === 'touch' && !mapPanel.classList.contains('is-touch-pan'),
    moving: false,
  };
  // Capture on the pressed element so a tap or click still reaches the plot.
  event.target.setPointerCapture(event.pointerId);
});
map.addEventListener('pointermove', event => {
  const drag = state.drag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moving) {
    if (drag.horizontal ? Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy) : Math.hypot(dx, dy) < 6) return;
    drag.moving = true;
    map.classList.add('is-dragging');
    tooltip.hidden = true;
  }
  const [x, y, width, height] = drag.view;
  setView(constrainView([x - dx * drag.scale, y - (drag.horizontal ? 0 : dy * drag.scale), width, height]));
});

function endDrag(event) {
  if (event.pointerId !== state.drag?.pointerId) return;
  state.suppressClick = state.drag.moving;
  state.drag = null;
  map.classList.remove('is-dragging');
}

map.addEventListener('pointerup', endDrag);
map.addEventListener('pointercancel', endDrag);
map.addEventListener('lostpointercapture', endDrag);
window.addEventListener('resize', () => {
  tooltip.hidden = true;
  const angle = window.innerWidth <= 767 ? 0 : -48;
  if (angle !== presentationAngle && state.scene) {
    presentationAngle = angle;
    layoutPlan();
  } else if (state.view) {
    setView(constrainView(state.view));
  }
});
initializePlan();
