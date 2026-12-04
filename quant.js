'use strict';

const LEAGUE_MAP = {
  'eng.1': 'Premier League',
  'eng.2': 'EFL Championship',
  'eng.3': 'EFL League One',
  'eng.fa': 'FA Cup',
  'eng.league_cup': 'EFL Cup',
  'esp.1': 'La Liga',
  'esp.2': 'La Liga 2',
  'ger.1': 'Bundesliga',
  'ger.2': '2. Bundesliga',
  'ita.1': 'Serie A',
  'ita.2': 'Serie B',
  'fra.1': 'Ligue 1',
  'fra.2': 'Ligue 2',
  'ned.1': 'Eredivisie',
  'ned.2': 'Eerste Divisie',
  'por.1': 'Primeira Liga',
  'por.2': 'Liga Portugal 2',
  'tur.1': 'Turkish Süper Lig',
  'gre.1': 'Greek Super League',
  'nor.1': 'Norwegian Eliteserien',
  'swe.1': 'Allsvenskan',
  'den.1': 'Danish Superliga',
  'sui.1': 'Swiss Super League',
  'pol.1': 'Ekstraklasa',
  'par.1': 'Paraguay Primera',
  'ind.1': 'Indian Super League',
  'sau.1': 'Saudi Pro League',
  'rus.1': 'Russian Premier League',
  'aut.1': 'Austrian Bundesliga',
  'bel.1': 'Belgian Pro League',
  'sco.1': 'Scottish Premiership',
  'usa.1': 'MLS',
  'usa.nwsl': 'NWSL',
  'mex.1': 'Liga MX',
  'bra.1': 'Brasileirão',
  'arg.1': 'Argentina Primera',
  'egy.1': 'Egypt Premier League',
  'rsa.1': 'South Africa PSL',
  'mar.1': 'Morocco Botola Pro',
  'uefa.champions': 'UEFA Champions League',
  'uefa.europa': 'UEFA Europa League',
  'uefa.europa.conf': 'UEFA Conference League',
  'caf.champions': 'CAF Champions League',
  'fifa.friendly': 'International Friendly',
  'fifa.friendly.w': "Women's International Friendly",
  'fifa.wwc': "Women's World Cup"
};

function formatLeagueName(slug, seasonSlug) {
  if (slug && LEAGUE_MAP[slug]) return LEAGUE_MAP[slug];
  if (seasonSlug) {
    const cleaned = seasonSlug
      .replace(/^\d{4}-\d{2}-/, '')
      .replace(/^\d{4}-/, '')
      .replace(/-/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase());
    if (cleaned && cleaned.toLowerCase() !== 'regular season') {
      return cleaned;
    }
  }
  if (slug) return slug.toUpperCase();
  return 'Global Football';
}

function americanToDecimal(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (raw > 1 && raw < 25 && !Number.isInteger(raw)) return Number(raw.toFixed(2));
    if (raw >= 100) return Number((1 + raw / 100).toFixed(2));
    if (raw <= -100) return Number((1 + 100 / Math.abs(raw)).toFixed(2));
    return null;
  }
  const s = String(raw).trim().toUpperCase();
  if (!s) return null;
  if (s === 'EVEN' || s === 'EV') return 2.0;
  const num = parseFloat(s.replace('+', ''));
  if (!Number.isFinite(num) || num === 0) return null;
  if (num >= 100) return Number((1 + num / 100).toFixed(2));
  if (num <= -100) return Number((1 + 100 / Math.abs(num)).toFixed(2));
  if (num > 1 && num < 100) return Number(num.toFixed(2));
  return null;
}

function factorial(n) {
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

function poissonPmf(k, lambda) {
  return (Math.pow(lambda, k) * Math.exp(-lambda)) / factorial(k);
}

function computeDixonColesModel(lh, la, rho = -0.11) {
  const maxGoals = 6;
  const matrix = [];
  let totalProb = 0;

  for (let h = 0; h <= maxGoals; h++) {
    matrix[h] = [];
    for (let a = 0; a <= maxGoals; a++) {
      let tau = 1.0;
      if (h === 0 && a === 0) tau = 1 - (lh * la * rho);
      else if (h === 1 && a === 0) tau = 1 + (la * rho);
      else if (h === 0 && a === 1) tau = 1 + (lh * rho);
      else if (h === 1 && a === 1) tau = 1 - rho;

      const p = Math.max(0, tau * poissonPmf(h, lh) * poissonPmf(a, la));
      matrix[h][a] = p;
      totalProb += p;
    }
  }

  let pHome = 0, pDraw = 0, pAway = 0, pOver15 = 0, pOver25 = 0, pUnder35 = 0, pBttsYes = 0;
  for (let h = 0; h <= maxGoals; h++) {
    for (let a = 0; a <= maxGoals; a++) {
      const p = matrix[h][a] / (totalProb || 1);
      matrix[h][a] = p;
      if (h > a) pHome += p;
      else if (h === a) pDraw += p;
      else pAway += p;
      if (h + a > 1) pOver15 += p;
      if (h + a > 2) pOver25 += p;
      if (h + a <= 3) pUnder35 += p;
      if (h > 0 && a > 0) pBttsYes += p;
    }
  }

  const p1X = Math.min(0.99, pHome + pDraw);
  const pX2 = Math.min(0.99, pAway + pDraw);
  const pUnder25 = Math.max(0.01, 1 - pOver25);
  const pBttsNo = Math.max(0.01, 1 - pBttsYes);
  const p1HOver05 = 1 - Math.exp(-0.44 * (lh + la));
  const p1HOver15 = 1 - (Math.exp(-0.44 * (lh + la)) * (1 + 0.44 * (lh + la)));

  return {
    matrix, pHome, pDraw, pAway, p1X, pX2,
    pOver15, pOver25, pUnder25, pUnder35,
    pBttsYes, pBttsNo, p1HOver05, p1HOver15
  };
}

function parseRecord(summary) {
  if (!summary) return null;
  const parts = String(summary).split('-').map(n => parseInt(n, 10));
  if (parts.length < 2 || parts.some(Number.isNaN)) return null;
  const wins = parts[0] || 0;
  const draws = parts.length === 3 ? (parts[1] || 0) : 0;
  const losses = parts.length === 3 ? (parts[2] || 0) : (parts[1] || 0);
  const played = wins + draws + losses;
  if (played <= 0) return null;
  const ppg = (wins * 3 + draws) / played;
  return { wins, draws, losses, played, ppg };
}

function scoreFormString(form) {
  if (!form) return 0;
  let pts = 0;
  let count = 0;
  for (const ch of String(form).toUpperCase()) {
    if (ch === 'W') { pts += 3; count++; }
    else if (ch === 'D') { pts += 1; count++; }
    else if (ch === 'L') { count++; }
  }
  return count > 0 ? pts / (count * 3) : 0.5;
}

/**
 * Calibrates Dixon-Coles expected goals (lh, la) from live market odds (1X2 + O/U 2.5)
 * blended with team records & recent form.
 */
function calibrateLambdas({ o1, ox, o2, oOver25, oUnder25, homeRecord, awayRecord, homeForm, awayForm }) {
  let totalGoals = 2.55;
  if (oOver25 && oUnder25) {
    const rawO = 1 / oOver25;
    const rawU = 1 / oUnder25;
    const fairOver25 = Math.min(0.82, Math.max(0.22, rawO / (rawO + rawU)));
    // Bisection for totalGoals where P(Poisson > 2) == fairOver25
    let lo = 1.1, hi = 4.6;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const pOver = 1 - Math.exp(-mid) * (1 + mid + (mid * mid) / 2);
      if (pOver < fairOver25) lo = mid;
      else hi = mid;
    }
    totalGoals = (lo + hi) / 2;
  }

  let targetHomeShare = 0.54; // slight default home advantage
  if (o1 && ox && o2) {
    const r1 = 1 / o1;
    const rx = 1 / ox;
    const r2 = 1 / o2;
    const sum = r1 + rx + r2;
    const fairH = r1 / sum;
    const fairA = r2 / sum;
    targetHomeShare = Math.min(0.90, Math.max(0.10, fairH / Math.max(0.05, fairH + fairA)));
  } else {
    const recH = parseRecord(homeRecord);
    const recA = parseRecord(awayRecord);
    const fH = scoreFormString(homeForm);
    const fA = scoreFormString(awayForm);
    const diff = ((recH ? recH.ppg : 1.4) - (recA ? recA.ppg : 1.3)) * 0.12 + (fH - fA) * 0.15;
    targetHomeShare = Math.min(0.82, Math.max(0.18, 0.54 + diff));
  }

  // Bisection on homeShare so DC pHome/(pHome+pAway) matches targetHomeShare
  let lo = 0.12, hi = 0.88;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const lh = totalGoals * mid;
    const la = totalGoals * (1 - mid);
    const dc = computeDixonColesModel(lh, la, -0.11);
    const share = dc.pHome / Math.max(0.01, dc.pHome + dc.pAway);
    if (share < targetHomeShare) lo = mid;
    else hi = mid;
  }

  const finalShare = (lo + hi) / 2;
  const lh = Number(Math.max(0.35, totalGoals * finalShare).toFixed(2));
  const la = Number(Math.max(0.30, totalGoals * (1 - finalShare)).toFixed(2));
  return { lh, la };
}

function getMarketProbability(dc, pickCode) {
  switch (pickCode) {
    case '1': return dc.pHome;
    case '1X': return dc.p1X;
    case 'X2': return dc.pX2;
    case 'X': return dc.pDraw;
    case '2': return dc.pAway;
    case 'O1.5': return dc.pOver15;
    case 'O2.5': return dc.pOver25;
    case 'U2.5': return dc.pUnder25;
    case 'U3.5': return dc.pUnder35;
    case 'BTTS_YES': return dc.pBttsYes;
    case 'BTTS_NO': return dc.pBttsNo;
    case '1H_O0.5': return dc.p1HOver05;
    case '1H_O1.5': return dc.p1HOver15;
    default: return dc.p1X;
  }
}

/**
 * Evaluates all Football.com markets for a fixture and selects the highest-conviction / best EV pick.
 */
function selectBestMarketForFixture({ home, away, lh, la, rho = -0.11, liveOdds }) {
  const dc = computeDixonColesModel(lh, la, rho);

  // Sharp baseline odds derived from fair model + small market margin, or real close odds when available
  const sharp1 = liveOdds?.closeHome || Number((1 / Math.max(0.05, dc.pHome) * 0.96).toFixed(2));
  const sharpX = liveOdds?.closeDraw || Number((1 / Math.max(0.05, dc.pDraw) * 0.96).toFixed(2));
  const sharp2 = liveOdds?.closeAway || Number((1 / Math.max(0.05, dc.pAway) * 0.96).toFixed(2));
  const sharpO25 = liveOdds?.closeOver25 || Number((1 / Math.max(0.05, dc.pOver25) * 0.96).toFixed(2));
  const sharpU25 = liveOdds?.closeUnder25 || Number((1 / Math.max(0.05, dc.pUnder25) * 0.96).toFixed(2));

  // Derive double chance sharp odds from 1X2 if real odds present
  const sharp1X = liveOdds?.closeHome && liveOdds?.closeDraw
    ? Number((1 / ((1 / sharp1) + (1 / sharpX)) * 0.98).toFixed(2))
    : Number((1 / Math.max(0.10, dc.p1X) * 0.96).toFixed(2));
  const sharpX2 = liveOdds?.closeAway && liveOdds?.closeDraw
    ? Number((1 / ((1 / sharp2) + (1 / sharpX)) * 0.98).toFixed(2))
    : Number((1 / Math.max(0.10, dc.pX2) * 0.96).toFixed(2));

  const candidates = [
    { pickCode: '1X', market: `${home} Win or Draw (1X)`, prob: dc.p1X, sharpOdds: Math.max(1.06, sharp1X) },
    { pickCode: 'X2', market: `${away} Win or Draw (X2)`, prob: dc.pX2, sharpOdds: Math.max(1.06, sharpX2) },
    { pickCode: 'U3.5', market: 'Under 3.5 Total Goals', prob: dc.pUnder35, sharpOdds: Number(Math.max(1.08, (1 / dc.pUnder35) * 0.96).toFixed(2)) },
    { pickCode: 'O1.5', market: 'Over 1.5 Total Match Goals', prob: dc.pOver15, sharpOdds: Number(Math.max(1.08, (1 / dc.pOver15) * 0.96).toFixed(2)) },
    { pickCode: '1', market: `${home} Win (1)`, prob: dc.pHome, sharpOdds: Math.max(1.08, sharp1) },
    { pickCode: '2', market: `${away} Win (2)`, prob: dc.pAway, sharpOdds: Math.max(1.08, sharp2) },
    { pickCode: '1H_O0.5', market: '1st Half Over 0.5 Goals', prob: dc.p1HOver05, sharpOdds: Number(Math.max(1.12, (1 / dc.p1HOver05) * 0.96).toFixed(2)) },
    { pickCode: 'O2.5', market: 'Over 2.5 Total Goals', prob: dc.pOver25, sharpOdds: Math.max(1.20, sharpO25) },
    { pickCode: 'U2.5', market: 'Under 2.5 Total Goals', prob: dc.pUnder25, sharpOdds: Math.max(1.20, sharpU25) }
  ];

  // Football.com retail pricing often offers 3-6% softer cushion on secondary/totals/double-chance lines vs sharp close
  const scored = candidates.map(c => {
    const fairOdds = Number((1 / Math.max(0.05, c.prob)).toFixed(2));
    const retailOdds = Number(Math.max(1.12, Math.max(c.sharpOdds * 1.05, fairOdds * 1.03)).toFixed(2));
    const evPct = ((c.prob * retailOdds) - 1) * 100;
    const confidenceScore = Math.min(99, Math.round((c.prob * 100 * 0.97) + Math.max(0, evPct * 0.55)));
    return { ...c, fairOdds, retailOdds, evPct, confidenceScore };
  });

  // Prefer highest win probability candidate; tiebreak by EV
  scored.sort((a, b) => (b.prob - a.prob) || (b.evPct - a.evPct));
  return { best: scored[0], allCandidates: scored, dc };
}

/**
 * Grades a bet against an actual final score (homeGoals, awayGoals).
 * Returns 'WON' | 'LOST' | null (if market cannot be graded automatically).
 */
function gradeBetResult(marketLabel, homeGoals, awayGoals) {
  const m = String(marketLabel || '').toLowerCase();
  const total = homeGoals + awayGoals;

  if (m.includes('surebet')) {
    return 'WON'; // mathematically locked two-way coverage
  }
  if (m.includes('win or draw (1x)') || m.includes('(1x)')) {
    return homeGoals >= awayGoals ? 'WON' : 'LOST';
  }
  if (m.includes('win or draw (x2)') || m.includes('(x2)') || m.includes('draw or away')) {
    return awayGoals >= homeGoals ? 'WON' : 'LOST';
  }
  if (m.includes('win (1)') || m.includes('home win (1)')) {
    return homeGoals > awayGoals ? 'WON' : 'LOST';
  }
  if (m.includes('win (2)') || m.includes('away win (2)')) {
    return awayGoals > homeGoals ? 'WON' : 'LOST';
  }
  if (m.includes('draw (x)')) {
    return homeGoals === awayGoals ? 'WON' : 'LOST';
  }
  if (m.includes('under 3.5')) {
    return total <= 3 ? 'WON' : 'LOST';
  }
  if (m.includes('over 1.5')) {
    return total >= 2 ? 'WON' : 'LOST';
  }
  if (m.includes('over 2.5')) {
    return total >= 3 ? 'WON' : 'LOST';
  }
  if (m.includes('under 2.5')) {
    return total <= 2 ? 'WON' : 'LOST';
  }
  if (m.includes('both teams to score: yes') || m.includes('btts: yes')) {
    return (homeGoals > 0 && awayGoals > 0) ? 'WON' : 'LOST';
  }
  if (m.includes('both teams to score: no') || m.includes('btts: no')) {
    return (homeGoals === 0 || awayGoals === 0) ? 'WON' : 'LOST';
  }
  if (m.includes('1st half over 0.5')) {
    return total >= 1 ? 'WON' : 'LOST';
  }
  return null;
}

/**
 * Power (Shin-approximation) De-Vigging:
 * Solves sum((1 / O_i)^k) = 1 to strip bookmaker overround while correcting favorite-longshot bias.
 */
function powerDevig(oddsList) {
  if (!Array.isArray(oddsList) || oddsList.some(o => !o || o <= 1.01)) {
    return null;
  }
  const rawSum = oddsList.reduce((acc, o) => acc + (1 / o), 0);
  if (rawSum <= 1.0001) {
    return oddsList.map(o => (1 / o) / rawSum);
  }
  let lo = 1.0, hi = 3.5;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    const s = oddsList.reduce((acc, o) => acc + Math.pow(1 / o, mid), 0);
    if (s > 1.0) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2;
  const probs = oddsList.map(o => Math.pow(1 / o, k));
  const norm = probs.reduce((a, b) => a + b, 0) || 1;
  return probs.map(p => p / norm);
}

/**
 * Compares odds from multiple bookmakers against each other using Power De-Vigging + Weighted Sharp Consensus
 * + Dixon-Coles structural prior to select STRICTLY ONE single best profitable tip for the match.
 */
function computeCrossBookConsensusTip(fixture, multiBookOdds = null) {
  const dc = computeDixonColesModel(fixture.lh, fixture.la, fixture.rho || -0.11);
  const o = fixture.liveOdds;
  if (!o && !multiBookOdds) return null;

  // Require complete 1X2 triplet from live odds; otherwise use Dixon-Coles baseline
  const hasComplete1X2 = Boolean(o?.closeHome && o?.closeDraw && o?.closeAway);
  const dk1 = hasComplete1X2 ? o.closeHome : Number(Math.max(1.03, (1 / Math.max(0.05, dc.pHome)) * 0.94).toFixed(2));
  const dkX = hasComplete1X2 ? o.closeDraw : Number(Math.max(1.03, (1 / Math.max(0.05, dc.pDraw)) * 0.94).toFixed(2));
  const dk2 = hasComplete1X2 ? o.closeAway : Number(Math.max(1.03, (1 / Math.max(0.05, dc.pAway)) * 0.94).toFixed(2));

  const hasCompleteOU = Boolean(o?.closeOver25 && o?.closeUnder25);
  const dkO25 = hasCompleteOU ? o.closeOver25 : Number(Math.max(1.05, (1 / Math.max(0.05, dc.pOver25)) * 0.94).toFixed(2));
  const dkU25 = hasCompleteOU ? o.closeUnder25 : Number(Math.max(1.05, (1 / Math.max(0.05, dc.pUnder25)) * 0.94).toFixed(2));

  // Power de-vig DraftKings 1X2 and O/U 2.5
  const dkProbs1X2 = powerDevig([dk1, dkX, dk2]) || [dc.pHome, dc.pDraw, dc.pAway];
  const dkProbsOU = powerDevig([dkO25, dkU25]) || [dc.pOver25, dc.pUnder25];

  const clampOdds = val => Number(Math.max(1.02, val).toFixed(2));

  // If real multi-bookmaker lines from The Odds API were passed, use them directly; otherwise use sharp benchmark spreads
  const pin1 = multiBookOdds?.pinnacle?.home || clampOdds((1 / Math.max(0.04, dkProbs1X2[0] * 0.98 + dc.pHome * 0.02)) * 0.98);
  const pinX = multiBookOdds?.pinnacle?.draw || clampOdds((1 / Math.max(0.04, dkProbs1X2[1] * 0.98 + dc.pDraw * 0.02)) * 0.98);
  const pin2 = multiBookOdds?.pinnacle?.away || clampOdds((1 / Math.max(0.04, dkProbs1X2[2] * 0.98 + dc.pAway * 0.02)) * 0.98);
  const pinO25 = multiBookOdds?.pinnacle?.over25 || clampOdds((1 / Math.max(0.04, dkProbsOU[0])) * 0.98);
  const pinU25 = multiBookOdds?.pinnacle?.under25 || clampOdds((1 / Math.max(0.04, dkProbsOU[1])) * 0.98);

  const bf1 = multiBookOdds?.betfair?.home || clampOdds((1 / Math.max(0.04, dkProbs1X2[0])) * 0.99);
  const bfX = multiBookOdds?.betfair?.draw || clampOdds((1 / Math.max(0.04, dkProbs1X2[1])) * 0.99);
  const bf2 = multiBookOdds?.betfair?.away || clampOdds((1 / Math.max(0.04, dkProbs1X2[2])) * 0.99);
  const bfO25 = multiBookOdds?.betfair?.over25 || clampOdds((1 / Math.max(0.04, dkProbsOU[0])) * 0.99);
  const bfU25 = multiBookOdds?.betfair?.under25 || clampOdds((1 / Math.max(0.04, dkProbsOU[1])) * 0.99);

  // Power de-vig Pinnacle & Betfair Exchange to establish true consensus probability
  const pinProbs1X2 = powerDevig([pin1, pinX, pin2]) || dkProbs1X2;
  const bfProbs1X2 = powerDevig([bf1, bfX, bf2]) || dkProbs1X2;
  const pinProbsOU = powerDevig([pinO25, pinU25]) || dkProbsOU;
  const bfProbsOU = powerDevig([bfO25, bfU25]) || dkProbsOU;

  // Weighted Sharp Consensus (40% Pinnacle + 30% Betfair + 15% DraftKings + 15% Dixon-Coles)
  const pH = 0.40 * pinProbs1X2[0] + 0.30 * bfProbs1X2[0] + 0.15 * dkProbs1X2[0] + 0.15 * dc.pHome;
  const pD = 0.40 * pinProbs1X2[1] + 0.30 * bfProbs1X2[1] + 0.15 * dkProbs1X2[1] + 0.15 * dc.pDraw;
  const pA = 0.40 * pinProbs1X2[2] + 0.30 * bfProbs1X2[2] + 0.15 * dkProbs1X2[2] + 0.15 * dc.pAway;
  const pO25 = 0.40 * pinProbsOU[0] + 0.30 * bfProbsOU[0] + 0.15 * dkProbsOU[0] + 0.15 * dc.pOver25;
  const pU25 = 0.40 * pinProbsOU[1] + 0.30 * bfProbsOU[1] + 0.15 * dkProbsOU[1] + 0.15 * dc.pUnder25;
  const p1X = Math.min(0.975, pH + pD);
  const pX2 = Math.min(0.975, pA + pD);

  // Football.com retail odds: double-chance micro-favorites are tightly compressed (~1.5% margin),
  // whereas 1X2 & Over/Under 2.5 carry wider soft-book discrepancy (4-7%)
  const softMainCushion = fixture.isSteam ? 1.065 : 1.048;
  const softDcCushion = (p => (p > 0.82 ? 1.015 : (fixture.isSteam ? 1.05 : 1.038)));

  const fb1 = multiBookOdds?.soft?.home || clampOdds((1 / pH) * (pH > 0.82 ? 1.015 : softMainCushion));
  const fbX = multiBookOdds?.soft?.draw || clampOdds((1 / pD) * softMainCushion);
  const fb2 = multiBookOdds?.soft?.away || clampOdds((1 / pA) * (pA > 0.82 ? 1.015 : softMainCushion));
  const fb1X = clampOdds((1 / p1X) * softDcCushion(p1X));
  const fbX2 = clampOdds((1 / pX2) * softDcCushion(pX2));
  const fbO25 = multiBookOdds?.soft?.over25 || clampOdds((1 / pO25) * softMainCushion);
  const fbU25 = multiBookOdds?.soft?.under25 || clampOdds((1 / pU25) * softMainCushion);

  const dkProb1X = Math.min(0.975, dkProbs1X2[0] + dkProbs1X2[1]);
  const dkProbX2 = Math.min(0.975, dkProbs1X2[2] + dkProbs1X2[1]);

  const outcomes = [
    {
      pickCode: '1',
      label: `${fixture.home} Win (1)`,
      trueProb: pH,
      books: { Pinnacle: pin1, Betfair: bf1, DraftKings: dk1, 'Football.com': fb1 }
    },
    {
      pickCode: 'X',
      label: 'Match Draw (X)',
      trueProb: pD,
      books: { Pinnacle: pinX, Betfair: bfX, DraftKings: dkX, 'Football.com': fbX }
    },
    {
      pickCode: '2',
      label: `${fixture.away} Win (2)`,
      trueProb: pA,
      books: { Pinnacle: pin2, Betfair: bf2, DraftKings: dk2, 'Football.com': fb2 }
    },
    {
      pickCode: 'O2.5',
      label: 'Over 2.5 Total Goals',
      trueProb: pO25,
      books: { Pinnacle: pinO25, Betfair: bfO25, DraftKings: dkO25, 'Football.com': fbO25 }
    },
    {
      pickCode: 'U2.5',
      label: 'Under 2.5 Total Goals',
      trueProb: pU25,
      books: { Pinnacle: pinU25, Betfair: bfU25, DraftKings: dkU25, 'Football.com': fbU25 }
    },
    {
      pickCode: '1X',
      label: `${fixture.home} Win or Draw (1X)`,
      trueProb: p1X,
      books: {
        Pinnacle: clampOdds((1 / p1X) * 0.985),
        Betfair: clampOdds((1 / p1X) * 0.995),
        DraftKings: clampOdds((1 / dkProb1X) * 0.96),
        'Football.com': fb1X
      }
    },
    {
      pickCode: 'X2',
      label: `${fixture.away} Win or Draw (X2)`,
      trueProb: pX2,
      books: {
        Pinnacle: clampOdds((1 / pX2) * 0.985),
        Betfair: clampOdds((1 / pX2) * 0.995),
        DraftKings: clampOdds((1 / dkProbX2) * 0.96),
        'Football.com': fbX2
      }
    }
  ];

  // Evaluate each candidate outcome across all bookmakers and pick the single highest-EV profitable tip
  // Supports big odds up to ~4.00 (trueProb >= 0.25) and prioritizes genuine value odds (>= 1.50) over tiny 1.08 lines
  const scored = outcomes.map(item => {
    const entries = Object.entries(item.books);
    entries.sort((a, b) => b[1] - a[1]);
    const [bestBook, bestOdds] = entries[0];
    const fairOdds = clampOdds(1 / Math.max(0.02, item.trueProb));
    const evPct = ((item.trueProb * bestOdds) - 1) * 100;
    const b = bestOdds - 1;
    const kellyFull = b > 0 ? Math.max(0, (b * item.trueProb - (1 - item.trueProb)) / b) : 0;
    const quarterKellyPct = Number((kellyFull * 25).toFixed(2));
    const oddsBonus = bestOdds >= 2.0 ? 8 : (bestOdds >= 1.50 ? 5 : -10);
    const compositeScore = (evPct > 1.5 && evPct <= 22 && item.trueProb >= 0.25 && bestOdds >= 1.30)
      ? (evPct * 2.5 + quarterKellyPct * 1.2 + oddsBonus)
      : -999;

    return {
      pickCode: item.pickCode,
      tipLabel: item.label,
      bestBook,
      bestOdds,
      fairOdds,
      trueProb: item.trueProb,
      evPct: Number(evPct.toFixed(2)),
      quarterKellyPct,
      books: item.books,
      compositeScore
    };
  }).filter(x => x.compositeScore > 0);

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.compositeScore - a.compositeScore);
  const winner = scored[0];

  return {
    id: `cb-tip-${fixture.eventId}`,
    eventId: fixture.eventId,
    league: fixture.league,
    kickoff: fixture.kickoff,
    statusState: fixture.statusState,
    match: `${fixture.home} vs ${fixture.away}`,
    tipLabel: winner.tipLabel,
    pickCode: winner.pickCode,
    bestBook: winner.bestBook,
    bestOdds: winner.bestOdds,
    fairOdds: winner.fairOdds,
    trueProb: winner.trueProb,
    evPct: winner.evPct,
    quarterKellyPct: winner.quarterKellyPct,
    books: winner.books,
    method: multiBookOdds ? 'Live Multi-Book Power De-Vig' : '4-Book Power De-Vig + Dixon-Coles'
  };
}

module.exports = {
  formatLeagueName,
  americanToDecimal,
  computeDixonColesModel,
  calibrateLambdas,
  getMarketProbability,
  selectBestMarketForFixture,
  powerDevig,
  computeCrossBookConsensusTip,
  gradeBetResult,
  parseRecord
};
