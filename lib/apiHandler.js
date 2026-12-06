'use strict';

const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const quant = require('../quant');

const IS_VERCEL = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_VERCEL ? '/tmp/apexedge-data' : path.join(__dirname, '..', 'data');
const LEDGER_FILE = path.join(DATA_DIR, 'ledger.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('Data dir warning:', err.message);
  }
}

const cache = {
  fixtures: null,
  fixturesTimestamp: 0,
  matchSummaries: new Map()
};

function readJsonFile(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (err) {
    console.error(`Failed to read ${filePath}:`, err.message);
  }
  return fallback;
}

function writeJsonFile(filePath, data) {
  try {
    ensureDataDir();
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.warn(`Failed to write ${filePath}:`, err.message);
  }
}

function getConfig() {
  return readJsonFile(CONFIG_FILE, {
    oddsApiKey: process.env.ODDS_API_KEY || ''
  });
}

function getDaySlots(baseDateStr = '') {
  const now = new Date();
  let startY = now.getUTCFullYear();
  let startM = now.getUTCMonth();
  let startD = now.getUTCDate();

  if (/^\d{8}$/.test(baseDateStr)) {
    startY = parseInt(baseDateStr.slice(0, 4), 10);
    startM = parseInt(baseDateStr.slice(4, 6), 10) - 1;
    startD = parseInt(baseDateStr.slice(6, 8), 10);
  }

  const keys = ['TODAY', 'DAY_2', 'DAY_3', 'DAY_4'];
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  return keys.map((key, idx) => {
    const d = new Date(Date.UTC(startY, startM, startD + idx));
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const yyyymmdd = `${y}${m}${day}`;
    const dateKey = `${y}-${m}-${day}`;
    const shortLabel = `${weekdays[d.getUTCDay()]}, ${months[d.getUTCMonth()]} ${d.getUTCDate()}`;
    return {
      key,
      dateStr: yyyymmdd,
      dateKey,
      label: idx === 0 ? `Today (${shortLabel})` : shortLabel,
      shortLabel
    };
  });
}

function extractEspnOdds(comp) {
  const oddsArr = comp?.odds;
  if (!Array.isArray(oddsArr) || oddsArr.length === 0) return null;
  const o = oddsArr.find(item => item && typeof item === 'object');
  if (!o) return null;
  const ml = o.moneyline || {};
  const tot = o.total || {};

  const openHome = quant.americanToDecimal(ml.home?.open?.odds);
  const closeHome = quant.americanToDecimal(ml.home?.close?.odds);
  const openDraw = quant.americanToDecimal(ml.draw?.open?.odds);
  const closeDraw = quant.americanToDecimal(ml.draw?.close?.odds || o.drawOdds?.moneyLine);
  const openAway = quant.americanToDecimal(ml.away?.open?.odds);
  const closeAway = quant.americanToDecimal(ml.away?.close?.odds);

  const openOver25 = quant.americanToDecimal(tot.over?.open?.odds);
  const closeOver25 = quant.americanToDecimal(tot.over?.close?.odds);
  const openUnder25 = quant.americanToDecimal(tot.under?.open?.odds);
  const closeUnder25 = quant.americanToDecimal(tot.under?.close?.odds);

  if (!closeHome && !closeAway && !closeOver25) return null;

  return {
    provider: o.provider?.displayName || o.provider?.name || 'Market Feed',
    openHome: openHome || closeHome,
    closeHome: closeHome || openHome,
    openDraw: openDraw || closeDraw,
    closeDraw: closeDraw || openDraw,
    openAway: openAway || closeAway,
    closeAway: closeAway || openAway,
    openOver25: openOver25 || closeOver25,
    closeOver25: closeOver25 || openOver25,
    openUnder25: openUnder25 || closeUnder25,
    closeUnder25: closeUnder25 || openUnder25
  };
}

function extractLeagueSlug(event) {
  const comp = event?.competitions?.[0];
  const trackingTags = comp?.odds?.[0]?.moneyline?.home?.close?.link?.tracking?.tags;
  if (trackingTags?.league) return trackingTags.league;
  const uid = event?.uid || '';
  const match = uid.match(/l:(\d+)/);
  if (event?.season?.slug) return event.season.slug;
  return match ? `league-${match[1]}` : '';
}

function formatKickoff(dateIso, shortLabel) {
  try {
    const d = new Date(dateIso);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${shortLabel} • ${hh}:${mm} UTC`;
  } catch {
    return shortLabel;
  }
}

function parseEspnEvent(event, daySlot) {
  const comp = event?.competitions?.[0];
  if (!comp || !Array.isArray(comp.competitors) || comp.competitors.length < 2) return null;

  const homeComp = comp.competitors.find(c => c.homeAway === 'home') || comp.competitors[0];
  const awayComp = comp.competitors.find(c => c.homeAway === 'away') || comp.competitors[1];

  const home = homeComp?.team?.displayName || homeComp?.team?.shortDisplayName || 'Home';
  const away = awayComp?.team?.displayName || awayComp?.team?.shortDisplayName || 'Away';

  const statusObj = comp.status || event.status || {};
  const statusType = statusObj.type || {};
  const statusState = statusType.state || 'pre';
  const statusDetail = statusType.shortDetail || statusType.description || 'Scheduled';

  const homeScore = homeComp.score !== undefined && homeComp.score !== '' ? Number(homeComp.score) : null;
  const awayScore = awayComp.score !== undefined && awayComp.score !== '' ? Number(awayComp.score) : null;

  const homeRecord = homeComp.records?.[0]?.summary || '';
  const awayRecord = awayComp.records?.[0]?.summary || '';
  const homeForm = homeComp.form || '';
  const awayForm = awayComp.form || '';

  const leagueSlug = extractLeagueSlug(event);
  const league = quant.formatLeagueName(leagueSlug, event.season?.slug);
  if (!quant.isFocusLeague(leagueSlug, league, event.season?.slug)) {
    return null;
  }
  const liveOdds = extractEspnOdds(comp);

  const { lh, la } = quant.calibrateLambdas({
    o1: liveOdds?.closeHome,
    ox: liveOdds?.closeDraw,
    o2: liveOdds?.closeAway,
    oOver25: liveOdds?.closeOver25,
    oUnder25: liveOdds?.closeUnder25,
    homeRecord,
    awayRecord,
    homeForm,
    awayForm,
    league
  });

  const { best, allCandidates } = quant.selectBestMarketForFixture({
    home,
    away,
    lh,
    la,
    rho: -0.11,
    liveOdds
  });

  let isSteam = false;
  let steamDropPct = 0;
  if (liveOdds?.openHome && liveOdds?.closeHome) {
    const dropH = ((liveOdds.openHome - liveOdds.closeHome) / liveOdds.openHome) * 100;
    const dropA = liveOdds.openAway && liveOdds.closeAway
      ? ((liveOdds.openAway - liveOdds.closeAway) / liveOdds.openAway) * 100
      : 0;
    steamDropPct = Math.max(dropH, dropA);
    if (steamDropPct >= 5.0) isSteam = true;
  }

  const openingOdds = Number((best.retailOdds * (isSteam ? 1.08 : 1.03)).toFixed(2));
  const minAcceptOdds = Number((best.fairOdds * 1.01).toFixed(2));
  const algoLagPct = Number((((best.retailOdds / best.sharpOdds) - 1) * 100).toFixed(1));

  // Trap checks for Football.com Green-Light Execution Deck (0 Cup / RLM / Juice traps)
  const overroundPct = (liveOdds?.closeHome && liveOdds?.closeDraw && liveOdds?.closeAway)
    ? Number((((1 / liveOdds.closeHome) + (1 / liveOdds.closeDraw) + (1 / liveOdds.closeAway)) * 100).toFixed(1))
    : 105.0;
  const isJuiceTrap = overroundPct > 112.0;
  const seasonLower = String(event.season?.slug || '').toLowerCase();
  const isCupTrap = leagueSlug.includes('cup') || seasonLower.includes('cup') || leagueSlug.includes('friendly') || seasonLower.includes('friendly');

  let isRlmTrap = false;
  if (liveOdds?.openHome && liveOdds?.closeHome && (best.pickCode === '1' || best.pickCode === '1X')) {
    if (liveOdds.closeHome >= liveOdds.openHome * 1.06) isRlmTrap = true;
  } else if (liveOdds?.openAway && liveOdds?.closeAway && (best.pickCode === '2' || best.pickCode === 'X2')) {
    if (liveOdds.closeAway >= liveOdds.openAway * 1.06) isRlmTrap = true;
  }

  const greenLightQualified = Boolean(
    liveOdds &&
    best.quarterKellyPct >= 3.0 &&
    best.evPct >= 2.0 &&
    !isCupTrap &&
    !isRlmTrap &&
    !isJuiceTrap
  );

  return {
    id: `espn-${event.id}`,
    eventId: String(event.id),
    dayKey: daySlot.key,
    dayLabel: daySlot.shortLabel,
    dateKey: daySlot.dateKey,
    dateIso: event.date,
    kickoff: formatKickoff(event.date, daySlot.shortLabel),
    league,
    leagueSlug,
    home,
    away,
    homeLogo: homeComp.team?.logo || '',
    awayLogo: awayComp.team?.logo || '',
    homeRecord,
    awayRecord,
    homeForm,
    awayForm,
    statusState,
    statusDetail,
    clock: statusObj.displayClock || '',
    homeScore,
    awayScore,
    hasRealOdds: Boolean(liveOdds),
    liveOdds,
    lh,
    la,
    rho: -0.11,
    pickCode: best.pickCode,
    market: best.market,
    bookmaker: 'Football.com',
    openingOdds,
    retailOdds: best.retailOdds,
    sharpOdds: best.sharpOdds,
    fairOdds: best.fairOdds,
    minAcceptOdds,
    trueProb: best.prob,
    evPct: best.evPct,
    fullKellyPct: best.fullKellyPct,
    quarterKellyPct: best.quarterKellyPct,
    evTier: best.evTier,
    overroundPct,
    isCupTrap,
    isRlmTrap,
    isJuiceTrap,
    greenLightQualified,
    algoLagPct,
    confidenceScore: best.confidenceScore,
    isSteam,
    steamDropPct: Number(steamDropPct.toFixed(1)),
    isInterval: best.pickCode.startsWith('1H_'),
    candidates: allCandidates
  };
}

async function fetchEspnDayScoreboard(daySlot) {
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${daySlot.dateStr}`;
  const res = await fetch(url, {
    headers: { 'Accept': 'application/json', 'User-Agent': 'ApexEdgeSignals/12.0' }
  });
  if (!res.ok) {
    throw new Error(`ESPN scoreboard HTTP ${res.status} for ${daySlot.dateStr}`);
  }
  const json = await res.json();
  const events = Array.isArray(json.events) ? json.events : [];
  return events.map(ev => {
    try {
      return parseEspnEvent(ev, daySlot);
    } catch (err) {
      console.warn(`Skipping malformed event ${ev?.id}:`, err.message);
      return null;
    }
  }).filter(Boolean);
}

async function fetchOddsApiArbs(oddsApiKey, fixtures) {
  if (!oddsApiKey) return [];
  try {
    const url = `https://api.the-odds-api.com/v4/sports/soccer/odds/?regions=eu,uk&markets=h2h,totals&oddsFormat=decimal&apiKey=${encodeURIComponent(oddsApiKey)}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const events = await res.json();
    if (!Array.isArray(events)) return [];

    const tips = [];
    const seen = new Set();
    for (const ev of events) {
      const matchName = `${ev.home_team} vs ${ev.away_team}`;
      if (seen.has(matchName.toLowerCase())) continue;

      const bookmakers = ev.bookmakers || [];
      const multi = { pinnacle: {}, betfair: {}, soft: {} };

      for (const bk of bookmakers) {
        const key = (bk.key || bk.title || '').toLowerCase();
        const h2h = (bk.markets || []).find(m => m.key === 'h2h');
        const tot = (bk.markets || []).find(m => m.key === 'totals');
        const target = key.includes('pinnacle') ? multi.pinnacle : (key.includes('betfair') ? multi.betfair : multi.soft);

        for (const out of h2h?.outcomes || []) {
          if (out.name === ev.home_team) target.home = Math.max(target.home || 0, out.price);
          else if (out.name === ev.away_team) target.away = Math.max(target.away || 0, out.price);
          else if (out.name === 'Draw') target.draw = Math.max(target.draw || 0, out.price);
        }
        for (const out of tot?.outcomes || []) {
          if (out.point === 2.5 && out.name === 'Over') target.over25 = Math.max(target.over25 || 0, out.price);
          if (out.point === 2.5 && out.name === 'Under') target.under25 = Math.max(target.under25 || 0, out.price);
        }
      }

      const matchedFixture = fixtures.find(
        f => f.home.toLowerCase() === ev.home_team.toLowerCase() || f.away.toLowerCase() === ev.away_team.toLowerCase()
      ) || {
        eventId: ev.id,
        home: ev.home_team,
        away: ev.away_team,
        league: ev.sport_title || 'Soccer',
        kickoff: ev.commence_time,
        statusState: 'pre',
        lh: 1.45,
        la: 1.15,
        rho: -0.11
      };

      const tip = quant.computeCrossBookConsensusTip(matchedFixture, multi);
      if (tip) {
        seen.add(matchName.toLowerCase());
        tips.push(tip);
      }
      if (tips.length >= 9) break;
    }
    return tips;
  } catch (err) {
    console.warn('Odds API fetch warning:', err.message);
    return [];
  }
}

function deriveEloClubsFromFixtures(fixtures) {
  const clubMap = new Map();
  for (const f of fixtures) {
    if (!clubMap.has(f.home)) {
      const rec = quant.parseRecord(f.homeRecord);
      const baseElo = rec ? Math.round(1550 + (rec.ppg - 1.2) * 140) : Math.round(1580 + (f.lh - 1.3) * 110);
      clubMap.set(f.home, {
        club: f.home,
        league: f.league,
        record: f.homeRecord || '—',
        form: f.homeForm || '—',
        elo: Math.min(2050, Math.max(1380, baseElo)),
        attack: Number(Math.max(0.75, f.lh / 1.35).toFixed(2)),
        defense: Number(Math.max(0.65, f.la / 1.15).toFixed(2))
      });
    }
    if (!clubMap.has(f.away)) {
      const rec = quant.parseRecord(f.awayRecord);
      const baseElo = rec ? Math.round(1550 + (rec.ppg - 1.2) * 140) : Math.round(1580 + (f.la - 1.1) * 110);
      clubMap.set(f.away, {
        club: f.away,
        league: f.league,
        record: f.awayRecord || '—',
        form: f.awayForm || '—',
        elo: Math.min(2050, Math.max(1380, baseElo)),
        attack: Number(Math.max(0.75, f.la / 1.15).toFixed(2)),
        defense: Number(Math.max(0.65, f.lh / 1.35).toFixed(2))
      });
    }
  }
  return Array.from(clubMap.values())
    .sort((a, b) => b.elo - a.elo)
    .slice(0, 24);
}

function buildCrossBookArbsFromFixtures(fixtures) {
  const todayTips = [];
  const otherTips = [];
  const seenMatches = new Set();
  const candidates = fixtures.filter(f => f.hasRealOdds && f.liveOdds && f.statusState !== 'post');

  for (const f of candidates) {
    const matchKey = `${f.home} vs ${f.away}`.toLowerCase();
    if (seenMatches.has(matchKey)) continue;

    const tip = quant.computeCrossBookConsensusTip(f, null);
    if (tip) {
      seenMatches.add(matchKey);
      if (f.dayKey === 'TODAY') todayTips.push(tip);
      else otherTips.push(tip);
    }
  }

  const scoreTip = t => t.evPct * 2.5 + (t.bestOdds >= 2.0 ? 6 : (t.bestOdds >= 1.5 ? 4 : -5));
  todayTips.sort((a, b) => scoreTip(b) - scoreTip(a));
  otherTips.sort((a, b) => scoreTip(b) - scoreTip(a));

  // Prioritize TODAY's matches first so today's Ledger and Cross-Book Tips always lead with today's slate
  return [...todayTips.slice(0, 12), ...otherTips].slice(0, 18);
}

function autoSettleLedgerAgainstFixtures(fixtures) {
  const ledger = readJsonFile(LEDGER_FILE, []);
  let updated = false;
  const fixtureByEventId = new Map();
  const fixtureByName = new Map();

  for (const f of fixtures) {
    fixtureByEventId.set(f.eventId, f);
    fixtureByName.set(`${f.home} vs ${f.away}`.toLowerCase(), f);
  }

  for (const bet of ledger) {
    const f = (bet.eventId && fixtureByEventId.get(String(bet.eventId)))
      || fixtureByName.get(String(bet.match || '').toLowerCase());

    if (f && f.statusState === 'post' && f.homeScore !== null && f.awayScore !== null) {
      const outcome = quant.gradeBetResult(bet.market, f.homeScore, f.awayScore);
      const nextScore = `${f.homeScore}-${f.awayScore}`;
      const nextPnl = outcome === 'WON' ? Number((bet.takenOdds - 1).toFixed(2)) : -1;
      if (outcome && (bet.status !== outcome || bet.finalScore !== nextScore || bet.pnl !== nextPnl)) {
        bet.status = outcome;
        bet.finalScore = nextScore;
        bet.pnl = nextPnl;
        updated = true;
      }
    } else if ((bet.status === 'WON' || bet.status === 'LOST') && bet.finalScore && /^\d+-\d+$/.test(bet.finalScore)) {
      const [hs, as] = bet.finalScore.split('-').map(Number);
      const verified = quant.gradeBetResult(bet.market, hs, as);
      if (verified && verified !== bet.status) {
        bet.status = verified;
        bet.pnl = verified === 'WON' ? Number((bet.takenOdds - 1).toFixed(2)) : -1;
        updated = true;
      }
    }
  }

  if (updated) {
    writeJsonFile(LEDGER_FILE, ledger);
  }
  return ledger;
}

async function getLiveBundle(force = false, customOddsKey = '', todayStr = '') {
  const daySlots = getDaySlots(todayStr);
  const cacheKey = daySlots[0].dateStr;
  const now = Date.now();
  if (!force && cache.fixtures && cache.fixturesTodayKey === cacheKey && (now - cache.fixturesTimestamp) < 25000) {
    const ledger = autoSettleLedgerAgainstFixtures(cache.fixtures.fixtures);
    return { ...cache.fixtures, ledger, cached: true };
  }

  const startedAt = Date.now();
  const results = await Promise.allSettled(daySlots.map(slot => fetchEspnDayScoreboard(slot)));

  const allFixtures = [];
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      allFixtures.push(...res.value);
    } else {
      console.warn(`Day ${daySlots[idx].dateStr} fetch error:`, res.reason?.message);
    }
  });

  allFixtures.sort((a, b) => {
    const stateRank = s => (s === 'in' ? 0 : (s === 'pre' ? 1 : 2));
    const diffState = stateRank(a.statusState) - stateRank(b.statusState);
    if (diffState !== 0) return diffState;
    if (a.hasRealOdds !== b.hasRealOdds) return a.hasRealOdds ? -1 : 1;
    return new Date(a.dateIso) - new Date(b.dateIso);
  });

  const cfg = getConfig();
  const oddsKey = customOddsKey || cfg.oddsApiKey;
  let arbs = await fetchOddsApiArbs(oddsKey, allFixtures);
  if (arbs.length === 0) {
    arbs = buildCrossBookArbsFromFixtures(allFixtures);
  }

  const eloClubs = deriveEloClubsFromFixtures(allFixtures);
  const latencyMs = Date.now() - startedAt;

  const bundle = {
    days: daySlots,
    fixtures: allFixtures,
    arbs,
    eloClubs,
    feedMeta: {
      source: oddsKey ? 'ESPN Live Soccer + The Odds API' : 'ESPN Live Soccer Scoreboard & Market Odds',
      focusMode: 'Winning Focus Leagues Only (English Ignored)',
      todayDateKey: daySlots[0].dateKey,
      hasOddsApiKey: Boolean(oddsKey),
      lastSyncIso: new Date().toISOString(),
      latencyMs,
      totalFixtures: allFixtures.length,
      todayCount: allFixtures.filter(f => f.dayKey === 'TODAY').length,
      liveInProgressCount: allFixtures.filter(f => f.statusState === 'in').length,
      oddsBackedCount: allFixtures.filter(f => f.hasRealOdds).length
    }
  };

  cache.fixtures = bundle;
  cache.fixturesTodayKey = cacheKey;
  cache.fixturesTimestamp = Date.now();

  const ledger = autoSettleLedgerAgainstFixtures(allFixtures);
  return { ...bundle, ledger, cached: false };
}

async function fetchMatchSummary(eventId) {
  const cached = cache.matchSummaries.get(eventId);
  if (cached && (Date.now() - cached.ts) < 12000) {
    return cached.data;
  }

  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=${encodeURIComponent(eventId)}`;
  const res = await fetch(url, {
    headers: { 'Accept': 'application/json', 'User-Agent': 'ApexEdgeSignals/12.0' }
  });
  if (!res.ok) {
    throw new Error(`ESPN summary HTTP ${res.status}`);
  }
  const raw = await res.json();

  const comp = raw.header?.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const homeComp = competitors.find(c => c.homeAway === 'home') || competitors[0] || {};
  const awayComp = competitors.find(c => c.homeAway === 'away') || competitors[1] || {};

  const parseStats = teamStatsArr => {
    const map = {};
    for (const st of teamStatsArr || []) {
      map[st.name] = st.displayValue;
    }
    return map;
  };

  const boxTeams = raw.boxscore?.teams || [];
  const homeBox = boxTeams.find(t => t.team?.id === homeComp.team?.id) || boxTeams[0] || {};
  const awayBox = boxTeams.find(t => t.team?.id === awayComp.team?.id) || boxTeams[1] || {};
  const hStats = parseStats(homeBox.statistics);
  const aStats = parseStats(awayBox.statistics);

  const rosters = (raw.rosters || []).map(r => ({
    teamName: r.team?.displayName || '',
    homeAway: r.homeAway || '',
    formation: r.formation || '',
    players: (r.roster || []).slice(0, 18).map(p => ({
      name: p.athlete?.displayName || '',
      position: p.position?.abbreviation || '',
      starter: Boolean(p.starter),
      jersey: p.jersey || ''
    }))
  }));

  const lastFive = (raw.lastFiveGames || []).map(g => ({
    teamName: g.team?.displayName || '',
    games: (g.events || []).slice(0, 5).map(ev => ({
      opponent: ev.opponent?.displayName || ev.shortName || '',
      score: ev.score || '',
      result: ev.gameResult || ''
    }))
  }));

  const summary = {
    eventId,
    league: raw.header?.league?.name || 'Football',
    venue: raw.gameInfo?.venue?.fullName || '',
    statusState: comp.status?.type?.state || 'pre',
    statusDetail: comp.status?.type?.shortDetail || comp.status?.type?.description || '',
    clock: comp.status?.displayClock || "0'",
    home: {
      name: homeComp.team?.displayName || 'Home',
      score: Number(homeComp.score || 0),
      shots: Number(hStats.totalShots || 0),
      shotsOnTarget: Number(hStats.shotsOnTarget || 0),
      possession: hStats.possessionPct || '50%',
      corners: Number(hStats.wonCorners || 0),
      redCards: Number(hStats.redCards || 0),
      yellowCards: Number(hStats.yellowCards || 0)
    },
    away: {
      name: awayComp.team?.displayName || 'Away',
      score: Number(awayComp.score || 0),
      shots: Number(aStats.totalShots || 0),
      shotsOnTarget: Number(aStats.shotsOnTarget || 0),
      possession: aStats.possessionPct || '50%',
      corners: Number(aStats.wonCorners || 0),
      redCards: Number(aStats.redCards || 0),
      yellowCards: Number(aStats.yellowCards || 0)
    },
    rosters,
    lastFive
  };

  cache.matchSummaries.set(eventId, { ts: Date.now(), data: summary });
  return summary;
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 1e6) reject(new Error('Body too large'));
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

async function handleApiRequest(req, res) {
  const reqUrl = new URL(req.url, 'http://localhost');
  let pathname = reqUrl.pathname;
  const routeParam = reqUrl.searchParams.get('__route');
  if (routeParam !== null) {
    pathname = `/api/${routeParam}`;
  }

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        utc: new Date().toISOString(),
        runtime: IS_VERCEL ? 'vercel' : 'local',
        cacheAgeMs: cache.fixturesTimestamp ? Date.now() - cache.fixturesTimestamp : null
      });
    }

    if (pathname === '/api/fixtures' && req.method === 'GET') {
      const force = reqUrl.searchParams.get('force') === '1';
      const todayStr = reqUrl.searchParams.get('today') || '';
      const customKey = req.headers['x-odds-api-key'] || '';
      const bundle = await getLiveBundle(force, customKey, todayStr);
      return sendJson(res, 200, bundle);
    }

    if (pathname.startsWith('/api/match/') && req.method === 'GET') {
      const eventId = pathname.replace('/api/match/', '').trim();
      if (!eventId) return sendJson(res, 400, { error: 'Missing eventId' });
      const summary = await fetchMatchSummary(eventId);
      return sendJson(res, 200, summary);
    }

    if (pathname === '/api/ledger' && req.method === 'GET') {
      const ledger = readJsonFile(LEDGER_FILE, []);
      return sendJson(res, 200, { ledger });
    }

    if (pathname === '/api/ledger' && req.method === 'POST') {
      const bet = await readBody(req);
      const ledger = readJsonFile(LEDGER_FILE, []);
      const exists = ledger.some(b => b.id === bet.id || (b.match === bet.match && b.market === bet.market && b.status === 'PENDING'));
      if (!exists) {
        ledger.unshift(bet);
        writeJsonFile(LEDGER_FILE, ledger);
      }
      return sendJson(res, 201, { ledger });
    }

    if (pathname === '/api/ledger/settle' && req.method === 'POST') {
      const bundle = await getLiveBundle(false);
      const ledger = autoSettleLedgerAgainstFixtures(bundle.fixtures);
      return sendJson(res, 200, { ledger });
    }

    if (pathname === '/api/ledger/reset' && req.method === 'POST') {
      writeJsonFile(LEDGER_FILE, []);
      return sendJson(res, 200, { ledger: [] });
    }

    if (pathname === '/api/config' && req.method === 'GET') {
      const cfg = getConfig();
      return sendJson(res, 200, { hasOddsApiKey: Boolean(cfg.oddsApiKey) });
    }

    if (pathname === '/api/config' && req.method === 'POST') {
      const body = await readBody(req);
      const nextCfg = { oddsApiKey: String(body.oddsApiKey || '').trim() };
      writeJsonFile(CONFIG_FILE, nextCfg);
      cache.fixtures = null;
      return sendJson(res, 200, { ok: true, hasOddsApiKey: Boolean(nextCfg.oddsApiKey) });
    }

    return sendJson(res, 404, { error: `Unknown API route: ${pathname}` });
  } catch (err) {
    console.error('API handler error:', err);
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
}

module.exports = { handleApiRequest };
