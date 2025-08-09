'use strict';

const $ = (s)=>document.querySelector(s);
const fmt = (n, d=4)=>Number.isFinite(n)? n.toLocaleString(undefined,{maximumFractionDigits:d}) : '—';
const pfmt = (p)=>Number.isFinite(p)? (p*100).toFixed(2)+'%' : '—';

const form = $('#calcForm');
const resultsCard = $('#resultsCard');
const chartCard = $('#chartCard');
const canvas = $('#payoff');
const ctx = canvas.getContext('2d');
const historyBtn = $('#historyBtn');
const historyDialog = $('#historyDialog');
const historyList = $('#historyList');
const clearHistoryBtn = $('#clearHistory');
const resetBtn = $('#resetBtn');
const installBtn = $('#installBtn');
const exportBtn = $('#exportBtn');
const showTheo = $('#showTheo');

let deferredPrompt = null;

// math utils
const SQRT1_2PI = 1/Math.sqrt(2*Math.PI);
function normPDF(x){ return SQRT1_2PI * Math.exp(-0.5*x*x); }
// Abramowitz-Stegun CDF approximation
function normCDF(x){
  const a1=0.254829592, a2=-0.284496736, a3=1.421413741, a4=-1.453152027, a5=1.061405429, p=0.3275911;
  const sign = x<0 ? -1 : 1;
  const t = 1/(1+p*Math.abs(x));
  const y = 1 - (((((a5*t + a4)*t) + a3)*t + a2)*t + a1)*t*Math.exp(-x*x);
  return 0.5*(1+sign*y);
}

function readInputs(){
  const S = parseFloat($('#spot').value);
  const days = parseFloat($('#days').value);
  const iv = parseFloat($('#iv').value)/100;
  const K1 = parseFloat($('#k1').value);
  const ask1 = parseFloat($('#ask1').value);
  const K2 = parseFloat($('#k2').value);
  const bid2 = parseFloat($('#bid2').value);
  const rf = (parseFloat($('#rf').value)||0)/100;
  const q = (parseFloat($('#q').value)||0)/100;
  const mult = parseFloat($('#mult').value)||1;
  return { S, days, iv, K1, ask1, K2, bid2, rf, q, mult };
}

function validate(p){
  const pos = v=>Number.isFinite(v) && v>=0;
  const req = v=>Number.isFinite(v) && v>0;
  if(!req(p.S) || !req(p.days) || !req(p.iv) || !req(p.K1) || !req(p.K2) || !req(p.ask1) || !req(p.bid2) || !req(p.mult))
    return {ok:false, msg:'Spot, days, IV, strikes, premiums and multiplier must be positive'};
  if(p.K2 <= p.K1) return {ok:false, msg:'Ceiling strike must be higher than floor strike'};
  if(!pos(p.rf) || !pos(p.q)) return {ok:false, msg:'Rates must be non-negative'};
  return {ok:true};
}

function computeCore({K1, ask1, K2, bid2, mult}){
  const width = K2 - K1;
  const netDebit = (ask1 - bid2);
  const maxLoss = netDebit;
  const maxGain = width - netDebit;
  const breakeven = K1 + netDebit;
  const rr = maxGain / maxLoss;
  const lev = width / netDebit;
  return { width, netDebit, maxLoss, maxGain, breakeven, rr, lev,
           widthM: width*mult, netDebitM: netDebit*mult, maxLossM: maxLoss*mult, maxGainM: maxGain*mult };
}

// Black-Scholes call price and greeks under continuous dividend yield q
function callBS(S,K,r,q,sigma, T){
  const v = sigma*Math.sqrt(T);
  const d1 = (Math.log(S/K) + (r - q + 0.5*sigma*sigma)*T) / v;
  const d2 = d1 - v;
  const Nd1 = normCDF(d1);
  const Nd2 = normCDF(d2);
  const pdfd1 = normPDF(d1);
  const disc_r = Math.exp(-r*T);
  const disc_q = Math.exp(-q*T);
  const price = disc_q*S*Nd1 - disc_r*K*Nd2;
  const delta = disc_q*Nd1;
  const gamma = disc_q*pdfd1/(S*v);
  const vega = disc_q*S*pdfd1*Math.sqrt(T); // per 1.0 change in vol
  const theta = -disc_q*S*pdfd1*sigma/(2*Math.sqrt(T)) - r*disc_r*K*normCDF(d2) + q*disc_q*S*Nd1; // per year
  const rho = disc_r*K*T*normCDF(d2);
  return { price, delta, gamma, vega, theta, rho, d1, d2 };
}

function renderResults(core, theo, mult){
  $('#netDebit').textContent = fmt(core.netDebitM);
  $('#maxLoss').textContent = fmt(core.maxLossM);
  $('#maxGain').textContent = fmt(core.maxGainM);
  $('#breakeven').textContent = fmt(core.breakeven);
  $('#rr').textContent = Number.isFinite(core.rr)? core.rr.toFixed(2) : '∞';
  $('#lev').textContent = Number.isFinite(core.lev)? core.lev.toFixed(2) : '∞';
  // theo
  $('#c1').textContent = fmt(theo.c1*mult);
  $('#c2').textContent = fmt(theo.c2*mult);
  $('#cSp').textContent = fmt((theo.c1 - theo.c2)*mult);
  const market = (core.netDebit)*mult;
  $('#cDiff').textContent = fmt(market - (theo.c1 - theo.c2)*mult);
  // greeks table, vega per 1% and theta per day
  const to1pct = (v)=>v/100;
  const toPerDay = (th)=>th/365;
  const g1 = theo.g1, g2 = theo.g2;
  setG('1', g1, mult);
  setG('2', multScale(g2, -1), mult); // short call negative greeks
  const spread = {
    delta: (g1.delta - g2.delta),
    gamma: (g1.gamma - g2.gamma),
    vega:  (g1.vega - g2.vega),
    theta: (g1.theta - g2.theta),
    rho:   (g1.rho - g2.rho),
  };
  setRow('S', spread, mult);
  function multScale(g, s=1){
    return {
      delta: g.delta*s,
      gamma: g.gamma*s,
      vega: g.vega*s,
      theta: g.theta*s,
      rho: g.rho*s
    };
  }
  function setG(suffix, g, mult){
    $('#d'+suffix).textContent = fmt(g.delta*mult, 6);
    $('#g'+suffix).textContent = fmt(g.gamma*mult, 6);
    $('#v'+suffix).textContent = fmt(g.vega*mult/100, 6); // per 1%
    $('#t'+suffix).textContent = fmt(g.theta*mult/365, 6); // per day
    $('#r'+suffix).textContent = fmt(g.rho*mult, 6);
  }
  function setRow(sfx, g, mult){
    $('#d'+sfx).textContent = fmt(g.delta*mult, 6);
    $('#g'+sfx).textContent = fmt(g.gamma*mult, 6);
    $('#v'+sfx).textContent = fmt(g.vega*mult/100, 6);
    $('#t'+sfx).textContent = fmt(g.theta*mult/365, 6);
    $('#r'+sfx).textContent = fmt(g.rho*mult, 6);
  }
}

function computeTheo(params){
  const T = params.days/365;
  const c1 = callBS(params.S, params.K1, params.rf, params.q, params.iv, T);
  const c2 = callBS(params.S, params.K2, params.rf, params.q, params.iv, T);
  return { c1: c1.price, c2: c2.price, g1: c1, g2: c2 };
}

function computeProbs(params, core){
  // lognormal under risk-neutral with vol iv and r,q
  const T = params.days/365;
  // P(S_T > X) under real world differs, but use risk-neutral as proxy
  function probAbove(X){
    const v = params.iv*Math.sqrt(T);
    const m = Math.log(params.S) + (params.rf - params.q - 0.5*params.iv*params.iv)*T;
    const z = (Math.log(X) - m)/v;
    return 1 - normCDF(z);
  }
  const p1 = probAbove(params.K1);
  const p2 = probAbove(params.K2);
  const pBE = probAbove(core.breakeven);
  return { p1, p2, pBE };
}

function payoffAtExpiry(S, K1, K2, netDebit){
  const long = Math.max(0, S - K1);
  const short = Math.max(0, S - K2);
  return long - short - netDebit;
}

function drawChart(params, core, theo){
  chartCard.hidden = false;
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const cssW = canvas.clientWidth || 1400;
  const cssH = 820 * cssW / 1400;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,cssW,cssH);

  const pad = 60;
  const plot = { x: pad, y: pad, w: cssW - pad*2, h: cssH - pad*2 };

  const xMin = Math.max(0, params.K1 * 0.5);
  const xMax = params.K2 * 1.5;

  // Y range includes payoff and theoretical curve
  let yMin = -core.netDebit, yMax = core.maxGain;
  if(showTheo.checked){
    // sample theoretical values to extend y range
    for(let i=0;i<=20;i++){
      const S = xMin + i*(xMax-xMin)/20;
      const v = theoValueAtS(S, params);
      yMin = Math.min(yMin, v - core.netDebit); // relative to paid
      yMax = Math.max(yMax, v - core.netDebit);
    }
  }
  const yPad = 0.15 * Math.max(1, Math.abs(yMax - yMin));
  const Ymin = yMin - yPad;
  const Ymax = yMax + yPad;

  const x2px = x=> plot.x + (x - xMin) / (xMax - xMin) * plot.w;
  const y2px = y=> plot.y + plot.h - (y - Ymin) / (Ymax - Ymin) * plot.h;

  // grid
  ctx.strokeStyle = css('--grid');
  ctx.lineWidth = 1;
  ctx.setLineDash([]);

  const vTicks = 6, hTicks = 6;
  ctx.font = '12px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
  ctx.fillStyle = css('--muted');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  for(let i=0;i<=vTicks;i++){
    const xVal = xMin + i*(xMax - xMin)/vTicks;
    const x = x2px(xVal);
    ctx.beginPath(); ctx.moveTo(x, plot.y); ctx.lineTo(x, plot.y + plot.h); ctx.stroke();
    ctx.fillText(tk(xVal), x, plot.y + plot.h + 6);
  }

  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  for(let i=0;i<=hTicks;i++){
    const yVal = Ymin + i*(Ymax - Ymin)/hTicks;
    const y = y2px(yVal);
    ctx.beginPath(); ctx.moveTo(plot.x, y); ctx.lineTo(plot.x + plot.w, y); ctx.stroke();
    ctx.fillText(tk(yVal), plot.x - 6, y);
  }

  // axes labels
  ctx.save();
  ctx.fillStyle = css('--muted');
  ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  ctx.fillText('Underlying price at expiry', plot.x + plot.w/2, cssH - 6);
  ctx.restore();

  ctx.save();
  ctx.translate(12, plot.y + plot.h/2);
  ctx.rotate(-Math.PI/2);
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillStyle = css('--muted');
  ctx.fillText('Profit / Loss', 0, 0);
  ctx.restore();

  // payoff curve at expiry
  const steps = Math.max(240, Math.floor(plot.w));
  ctx.beginPath();
  for(let i=0;i<=steps;i++){
    const S = xMin + i*(xMax - xMin)/steps;
    const y = payoffAtExpiry(S, params.K1, params.K2, core.netDebit);
    const x = x2px(S), yp = y2px(y);
    if(i===0) ctx.moveTo(x, yp); else ctx.lineTo(x, yp);
  }
  ctx.strokeStyle = css('--accent'); ctx.lineWidth = 2; ctx.stroke();

  // optional theoretical value today relative to net debit paid
  if(showTheo.checked){
    ctx.beginPath();
    for(let i=0;i<=steps;i++){
      const S = xMin + i*(xMax - xMin)/steps;
      const v = theoValueAtS(S, params) - core.netDebit; // P&L vs paid
      const x = x2px(S), yp = y2px(v);
      if(i===0) ctx.moveTo(x, yp); else ctx.lineTo(x, yp);
    }
    ctx.strokeStyle = css('--theo'); ctx.lineWidth = 2; ctx.setLineDash([4,4]); ctx.stroke();
    ctx.setLineDash([]);
  }

  // zero P/L
  const y0 = y2px(0);
  ctx.beginPath(); ctx.moveTo(plot.x, y0); ctx.lineTo(plot.x + plot.w, y0);
  ctx.setLineDash([4,4]); ctx.strokeStyle = css('--grid'); ctx.stroke(); ctx.setLineDash([]);

  // strikes and breakeven
  drawV(params.K1); drawV(params.K2, 14);
  const bx = x2px(core.breakeven);
  ctx.beginPath(); ctx.moveTo(bx, plot.y); ctx.lineTo(bx, plot.y + plot.h);
  ctx.strokeStyle = css('--ok'); ctx.setLineDash([2,6]); ctx.stroke(); ctx.setLineDash([]);
  labelAt(bx, plot.y + 12, 'Breakeven ' + tk(core.breakeven), css('--ok'));

  function drawV(xVal, dy=0){
    const x = x2px(xVal);
    ctx.beginPath(); ctx.moveTo(x, plot.y); ctx.lineTo(x, plot.y + plot.h);
    ctx.setLineDash([6,6]); ctx.strokeStyle = css('--muted'); ctx.stroke(); ctx.setLineDash([]);
    labelAt(x, plot.y + 12 + dy, tk(xVal), css('--muted'));
  }

  function labelAt(x, y, text, color){
    const pad = 6;
    ctx.font = '12px system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif';
    const w = ctx.measureText(text).width + pad*2;
    const h = 18;
    const rx = Math.min(Math.max(x - w/2, plot.x + 2), plot.x + plot.w - w - 2);
    const ry = y;
    ctx.beginPath(); roundRect(ctx, rx, ry, w, h, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fill();
    ctx.strokeStyle = color; ctx.stroke();
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + w/2, ry + h/2);
  }

  function tk(v){
    const abs = Math.abs(v);
    if(abs >= 1e6) return (v/1e6).toFixed(2) + 'M';
    if(abs >= 1e3) return (v/1e3).toFixed(1) + 'k';
    return v.toFixed(2);
  }
  function css(varName){ return getComputedStyle(document.documentElement).getPropertyValue(varName).trim(); }
  function roundRect(ctx, x, y, w, h, r){
    ctx.moveTo(x+r, y); ctx.lineTo(x+w-r, y); ctx.quadraticCurveTo(x+w, y, x+w, y+r);
    ctx.lineTo(x+w, y+h-r); ctx.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
    ctx.lineTo(x+r, y+h); ctx.quadraticCurveTo(x, y+h, x, y+h-r);
    ctx.lineTo(x, y+r); ctx.quadraticCurveTo(x, y, x+r, y);
  }
}

function theoValueAtS(S, params){
  const T = params.days/365;
  const c1 = callBS(S, params.K1, params.rf, params.q, params.iv, T).price;
  const c2 = callBS(S, params.K2, params.rf, params.q, params.iv, T).price;
  return (c1 - c2);
}

function saveToHistory(params, core){
  const item = { t: Date.now(), ...params, ...core };
  const key = 'bullcall.pro.history';
  const arr = JSON.parse(localStorage.getItem(key) || '[]');
  arr.unshift(item);
  localStorage.setItem(key, JSON.stringify(arr.slice(0,100)));
}

function openHistory(){
  const key = 'bullcall.pro.history';
  const arr = JSON.parse(localStorage.getItem(key) || '[]');
  historyList.innerHTML = '';
  if(arr.length===0){
    const p = document.createElement('p'); p.textContent = 'No history yet'; p.className = 'muted'; historyList.appendChild(p);
  } else {
    arr.forEach((it, idx)=>{
      const row = document.createElement('div'); row.className = 'history-item';
      const left = document.createElement('div');
      left.innerHTML = `<strong>${idx+1}.</strong> S ${fmt(it.S)}  |  ${it.days}d  |  IV ${(it.iv*100).toFixed(1)}%  |  ${fmt(it.K1)} @ ${fmt(it.ask1)}  →  ${fmt(it.K2)} @ ${fmt(it.bid2)}  |  NetDebit ${fmt(it.netDebit)}`;
      const right = document.createElement('div');
      const loadBtn = document.createElement('button'); loadBtn.textContent = 'Load';
      loadBtn.onclick = ()=>{
        $('#spot').value = it.S; $('#days').value = it.days; $('#iv').value = (it.iv*100).toFixed(2);
        $('#k1').value = it.K1; $('#ask1').value = it.ask1; $('#k2').value = it.K2; $('#bid2').value = it.bid2;
        $('#rf').value = (it.rf*100).toFixed(2); $('#q').value = (it.q*100).toFixed(2); $('#mult').value = it.mult;
        historyDialog.close(); form.requestSubmit();
      };
      right.appendChild(loadBtn);
      row.appendChild(left); row.appendChild(right); historyList.appendChild(row);
    });
  }
  if(typeof historyDialog.showModal === 'function'){ historyDialog.showModal(); } else { alert('History not supported'); }
}

form.addEventListener('submit', e=>{
  e.preventDefault();
  const params = readInputs();
  const v = validate(params);
  if(!v.ok){ alert(v.msg); return; }
  const core = computeCore(params);
  const theo = computeTheo(params);
  renderResults(core, theo, params.mult);
  const probs = computeProbs(params, core);
  $('#p1').textContent = pfmt(probs.p1);
  $('#p2').textContent = pfmt(probs.p2);
  $('#pBE').textContent = pfmt(probs.pBE);
  resultsCard.hidden = false;
  drawChart(params, core, theo);
  saveToHistory(params, core);
});

resetBtn.addEventListener('click', ()=>{
  form.reset(); resultsCard.hidden = true; chartCard.hidden = true;
});

historyBtn.addEventListener('click', openHistory);
clearHistoryBtn.addEventListener('click', ()=>{ localStorage.removeItem('bullcall.pro.history'); openHistory(); });

// export chart
exportBtn.addEventListener('click', ()=>{
  const link = document.createElement('a');
  link.download = 'bullcall-chart.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
});

// install prompt
window.addEventListener('beforeinstallprompt', (e)=>{
  e.preventDefault(); deferredPrompt = e; installBtn.hidden = false;
});
installBtn.addEventListener('click', async ()=>{
  if(!deferredPrompt) return;
  deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; installBtn.hidden = true;
});

// PWA service worker
if('serviceWorker' in navigator){
  window.addEventListener('load', ()=>{
    navigator.serviceWorker.register('service-worker.js');
  });
}
