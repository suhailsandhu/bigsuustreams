import { exec } from 'child_process';
import { promisify } from 'util';
import type { 
  ScoreboardGame, ScoreboardResponse, GameSummaryResponse, CompetitorTeam, 
  TeamLeaderSummary, AthleteBoxscoreStat, GameLeadersDisplay, LeaderStatLine,
  ConferenceStandings, StandingsTeam, ShotItem, ShotChartData, WinProbabilityPoint
} from '../types/scoreboard.ts';
import { getBasketballStreams, getFootballStreams } from './streamService.ts';
import { getTodayDateString } from '../utils/date.ts';

const execAsync = promisify(exec);
let espnUseTorUntil = 0;

interface ScoreboardCache {
  data: ScoreboardResponse;
  timestamp: number;
}

const scoreboardCache = new Map<string, ScoreboardCache>();
const summaryCache = new Map<string, { data: GameSummaryResponse; timestamp: number }>();
let standingsCache: { data: ConferenceStandings[]; timestamp: number } | null = null;

const ESPN_HEADERS: Record<string, string> = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Referer': 'https://www.espn.com/',
  'Origin': 'https://www.espn.com'
};

async function fetchEspnViaTor(url: string, timeoutSec: number = 12): Promise<{ data: any | null; ok: boolean }> {
  try {
    const safeUrl = url.replace(/"/g, '');
    const cmd = `curl -s -m ${timeoutSec} -x socks5h://127.0.0.1:9050 -H "User-Agent: ${ESPN_HEADERS['User-Agent']}" -H "Accept: application/json, text/plain, */*" -H "Referer: https://www.espn.com/" "${safeUrl}"`;
    const { stdout } = await execAsync(cmd, { maxBuffer: 10 * 1024 * 1024 });
    if (!stdout || !stdout.trim().startsWith('{')) {
      return { data: null, ok: false };
    }
    const data = JSON.parse(stdout);
    return { data, ok: true };
  } catch (err: any) {
    console.warn(`[ESPN Tor] Fetch failed for ${url}:`, err?.message || err);
    return { data: null, ok: false };
  }
}

async function fetchEspnJson(url: string): Promise<{ data: any | null; ok: boolean }> {
  if (Date.now() < espnUseTorUntil) {
    return fetchEspnViaTor(url);
  }
  try {
    const res = await fetch(url, {
      headers: ESPN_HEADERS,
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
      console.warn(`[ESPN] ${res.status} ${res.statusText} for ${url}`);
      if (res.status === 403 || res.status === 429) {
        espnUseTorUntil = Date.now() + 10 * 60 * 1000;
        return fetchEspnViaTor(url);
      }
      return { data: null, ok: false };
    }
    const data = await res.json();
    return { data, ok: true };
  } catch (err: any) {
    console.warn(`[ESPN] Fetch failed for ${url}:`, err?.message || err);
    return fetchEspnViaTor(url);
  }
}

function extractAbbrFromLogoOrName(logoUrl: string | undefined, name: string): string {
  const match = (logoUrl || '').match(/\/scoreboard\/([a-z0-9]+)\.png/i);
  if (match?.[1]) return match[1].toUpperCase();
  const words = (name || '').trim().split(/\s+/);
  const last = words[words.length - 1] || name || 'TBD';
  return last.slice(0, 3).toUpperCase();
}

function buildFallbackGamesFromStreams(streamsList: any[], league: 'NBA' | 'NFL'): ScoreboardGame[] {
  const defaultColor = league === 'NBA' ? '#f97316' : '#013369';
  return streamsList
    .filter((s: any) => {
      const streamLeague = String(s.league || '').toUpperCase();
      if (streamLeague !== league) return false;
      return Boolean(s.team1?.name && s.team2?.name);
    })
    .map((s: any) => {
      const awayName = s.team1?.name || 'Away Team';
      const homeName = s.team2?.name || 'Home Team';
      const awayLogo = s.team1?.logo || '';
      const homeLogo = s.team2?.logo || '';
      const awayAbbr = extractAbbrFromLogoOrName(awayLogo, awayName);
      const homeAbbr = extractAbbrFromLogoOrName(homeLogo, homeName);

      const isLive = Boolean(
        s.is_live ||
        s.status === 'live' ||
        (Array.isArray(s.live_sources) && s.live_sources.length > 0)
      );
      const state: 'pre' | 'in' | 'post' = s.status === 'ended' ? 'post' : (isLive ? 'in' : 'pre');
      const gameDate = s.match_timestamp ? new Date(s.match_timestamp * 1000) : new Date();

      let displayDetail = state === 'post' ? 'Final' : (isLive ? 'LIVE' : 'Upcoming');
      if (state === 'pre') {
        try {
          displayDetail = gameDate.toLocaleTimeString('en-US', {
            timeZone: 'America/New_York',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true
          }) + ' ET';
        } catch {
          displayDetail = 'Upcoming';
        }
      }

      const streamKey = s.stream_key || `${slugify(awayName)}-vs-${slugify(homeName)}`;
      const awayTeam: CompetitorTeam = {
        id: `${league.toLowerCase()}-away-${slugify(awayName)}`,
        name: awayName.split(/\s+/).pop() || awayName,
        displayName: awayName,
        shortDisplayName: awayName.split(/\s+/).pop() || awayName,
        abbreviation: awayAbbr,
        logo: awayLogo,
        color: defaultColor,
        score: 0
      };
      const homeTeam: CompetitorTeam = {
        id: `${league.toLowerCase()}-home-${slugify(homeName)}`,
        name: homeName.split(/\s+/).pop() || homeName,
        displayName: homeName,
        shortDisplayName: homeName.split(/\s+/).pop() || homeName,
        abbreviation: homeAbbr,
        logo: homeLogo,
        color: defaultColor,
        score: 0
      };

      return {
        id: String(s.id || streamKey),
        espnId: '',
        date: gameDate.toISOString(),
        name: `${awayName} at ${homeName}`,
        shortName: `${awayAbbr} @ ${homeAbbr}`,
        league,
        status: {
          state,
          detail: displayDetail,
          shortDetail: displayDetail,
          isLive,
          period: isLive ? 1 : 0,
          clock: ''
        },
        awayTeam,
        homeTeam,
        stream: {
          available: true,
          isLive,
          streamKey,
          qualities: ['1080p', '720p', '2160p'],
          viewers: s.viewers || 0,
          streamData: s
        }
      };
    });
}

function normalizeName(str: string): string {
  return (str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function slugify(str: string): string {
  return (str || '')
    .toLowerCase()
    .trim()
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export { getTodayDateString };

// Quick cache for game leaders from summary
const leadersCache = new Map<string, { data: GameLeadersDisplay; timestamp: number }>();

async function fetchGameLeadersForCard(eventId: string, isLiveOrPost: boolean, awayAbbr: string, homeAbbr: string): Promise<GameLeadersDisplay | undefined> {
  const cached = leadersCache.get(eventId);
  if (cached && (Date.now() - cached.timestamp < (isLiveOrPost ? 20000 : 300000))) {
    return cached.data;
  }

  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${eventId}`;
    const { data, ok } = await fetchEspnJson(url);
    if (!ok || !data) return undefined;

    if (isLiveOrPost && data.boxscore?.players) {
      // Extract top scorers for each team from boxscore
      let awayLeader: LeaderStatLine | undefined;
      let homeLeader: LeaderStatLine | undefined;

      const playerGroups = data.boxscore.players || [];
      playerGroups.forEach((group: any, idx: number) => {
        const statsObj = group.statistics?.[0];
        const names = statsObj?.names || [];
        const ptsIdx = names.indexOf('PTS');
        const rebIdx = names.indexOf('REB');
        const astIdx = names.indexOf('AST');

        const athletes = (statsObj?.athletes || []).filter((a: any) => !a.didNotPlay);
        athletes.sort((a: any, b: any) => {
          const ptsA = parseInt(a.stats?.[ptsIdx] || '0', 10);
          const ptsB = parseInt(b.stats?.[ptsIdx] || '0', 10);
          return ptsB - ptsA;
        });

        const top = athletes[0];
        if (top) {
          const isAway = idx === 0;
          const statLine: LeaderStatLine = {
            teamId: group.team?.id || '',
            teamAbbreviation: isAway ? awayAbbr : homeAbbr,
            athlete: {
              id: top.athlete?.id || '',
              displayName: top.athlete?.displayName || 'Player',
              jersey: top.athlete?.jersey || '',
              position: top.athlete?.position?.abbreviation || 'F',
              headshot: top.athlete?.headshot?.href || ''
            },
            stat1: top.stats?.[ptsIdx] ?? '0',
            stat2: top.stats?.[rebIdx] ?? '0',
            stat3: top.stats?.[astIdx] ?? '0'
          };

          if (isAway) awayLeader = statLine;
          else homeLeader = statLine;
        }
      });

      if (awayLeader || homeLeader) {
        const result: GameLeadersDisplay = {
          title: 'GAME LEADERS',
          col1: 'PTS',
          col2: 'REB',
          col3: 'AST',
          awayLeader,
          homeLeader
        };
        leadersCache.set(eventId, { data: result, timestamp: Date.now() });
        return result;
      }
    }

    // Season Leaders for scheduled / pregame games
    if (data.leaders && Array.isArray(data.leaders)) {
      let awayLeader: LeaderStatLine | undefined;
      let homeLeader: LeaderStatLine | undefined;

      data.leaders.forEach((teamLead: any, idx: number) => {
        const isAway = idx === 1; // ESPN usually orders home first in summary leaders
        const pts = teamLead.leaders?.find((l: any) => l.name === 'points')?.leaders?.[0];
        const reb = teamLead.leaders?.find((l: any) => l.name === 'rebounds')?.leaders?.[0];
        const ast = teamLead.leaders?.find((l: any) => l.name === 'assists')?.leaders?.[0];

        const athlete = pts?.athlete || reb?.athlete || ast?.athlete;
        if (athlete) {
          const statLine: LeaderStatLine = {
            teamId: teamLead.team?.id || '',
            teamAbbreviation: isAway ? awayAbbr : homeAbbr,
            athlete: {
              id: athlete.id || '',
              displayName: athlete.displayName || 'Player',
              jersey: athlete.jersey || '',
              position: athlete.position?.abbreviation || 'G',
              headshot: athlete.headshot?.href || ''
            },
            stat1: pts?.displayValue || '0.0',
            stat2: reb?.displayValue || '0.0',
            stat3: ast?.displayValue || '0.0'
          };

          if (isAway) awayLeader = statLine;
          else homeLeader = statLine;
        }
      });

      if (awayLeader || homeLeader) {
        const result: GameLeadersDisplay = {
          title: 'SEASON LEADERS',
          col1: 'PPG',
          col2: 'RPG',
          col3: 'APG',
          awayLeader,
          homeLeader
        };
        leadersCache.set(eventId, { data: result, timestamp: Date.now() });
        return result;
      }
    }
  } catch {
    // Graceful fallback
  }

  return undefined;
}

export async function getScoreboard(dateStr?: string): Promise<ScoreboardResponse> {
  const targetDate = dateStr || getTodayDateString();
  const now = Date.now();
  const cached = scoreboardCache.get(targetDate);
  const isToday = targetDate === getTodayDateString();
  const ttlMs = isToday ? 15000 : 300000; // 15s for today, 5min for past/future

  if (cached && (now - cached.timestamp < ttlMs)) {
    return { ...cached.data, fromCache: true };
  }

  // 1. Fetch ESPN NBA Scoreboard
  const espnNbaUrl = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${targetDate}`;

  let nbaEvents: any[] = [];
  let streamsList: any[] = [];
  let espnOk = false;

  try {
    const [nbaRes, streamData] = await Promise.all([
      fetchEspnJson(espnNbaUrl),
      getBasketballStreams().catch(() => ({ streams: [] })),
    ]);

    espnOk = nbaRes.ok;
    nbaEvents = nbaRes.data?.events || [];
    streamsList = (streamData as any).streams || [];
  } catch (err: any) {
    console.warn('Scoreboard fetch error:', err.message);
  }

  // NBA Only - NCAA excluded per user instruction
  const allEvents = nbaEvents.map(e => ({ ...e, _league: 'NBA' as const }));

  // Helper to parse leaders from competition
  function parseTeamLeaders(comp: any, teamId: string, teamName: string, teamLogo: string): TeamLeaderSummary | undefined {
    const leaders = comp?.leaders;
    if (!Array.isArray(leaders) || leaders.length === 0) return undefined;

    let ptsLeader: any = null;
    let rebLeader: any = null;
    let astLeader: any = null;

    for (const cat of leaders) {
      const top = cat.leaders?.[0];
      if (!top) continue;

      const athlete = top.athlete;
      const leaderObj = {
        category: cat.name as any,
        displayName: cat.displayName,
        athlete: {
          id: athlete?.id || '',
          displayName: athlete?.displayName || 'Player',
          shortName: athlete?.shortName || athlete?.displayName || 'Player',
          headshot: athlete?.headshot?.href || '',
          jersey: athlete?.jersey || '',
          position: athlete?.position?.abbreviation || ''
        },
        displayValue: top.displayValue || '',
        value: top.value || 0
      };

      if (cat.name === 'points') ptsLeader = leaderObj;
      else if (cat.name === 'rebounds') rebLeader = leaderObj;
      else if (cat.name === 'assists') astLeader = leaderObj;
    }

    if (!ptsLeader && !rebLeader && !astLeader) return undefined;

    return {
      teamId,
      teamName,
      teamLogo,
      pointsLeader: ptsLeader || undefined,
      reboundsLeader: rebLeader || undefined,
      assistsLeader: astLeader || undefined,
    };
  }

  // 2. Transform ESPN events into clean ScoreboardGame objects
  const games: ScoreboardGame[] = await Promise.all(allEvents.map(async (event: any) => {
    const comp = event.competitions?.[0] || {};
    const competitors = comp.competitors || [];
    const homeComp = competitors.find((c: any) => c.homeAway === 'home') || competitors[0] || {};
    const awayComp = competitors.find((c: any) => c.homeAway === 'away') || competitors[1] || {};

    const homeTeam: CompetitorTeam = {
      id: homeComp.team?.id || '',
      name: homeComp.team?.name || '',
      displayName: homeComp.team?.displayName || 'Home Team',
      shortDisplayName: homeComp.team?.shortDisplayName || homeComp.team?.name || '',
      abbreviation: homeComp.team?.abbreviation || '',
      logo: homeComp.team?.logo || (homeComp.team?.id ? `https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/${homeComp.team.abbreviation?.toLowerCase()}.png` : ''),
      color: homeComp.team?.color ? `#${homeComp.team.color}` : '#f97316',
      score: parseInt(homeComp.score || '0', 10),
      record: homeComp.records?.[0]?.summary || '',
      winner: homeComp.winner || false,
      linescores: (homeComp.linescores || []).map((l: any) => parseInt(l?.displayValue ?? l?.value ?? '0', 10))
    };

    const awayTeam: CompetitorTeam = {
      id: awayComp.team?.id || '',
      name: awayComp.team?.name || '',
      displayName: awayComp.team?.displayName || 'Away Team',
      shortDisplayName: awayComp.team?.shortDisplayName || awayComp.team?.name || '',
      abbreviation: awayComp.team?.abbreviation || '',
      logo: awayComp.team?.logo || (awayComp.team?.id ? `https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/${awayComp.team.abbreviation?.toLowerCase()}.png` : ''),
      color: awayComp.team?.color ? `#${awayComp.team.color}` : '#f97316',
      score: parseInt(awayComp.score || '0', 10),
      record: awayComp.records?.[0]?.summary || '',
      winner: awayComp.winner || false,
      linescores: (awayComp.linescores || []).map((l: any) => parseInt(l?.displayValue ?? l?.value ?? '0', 10))
    };

    // 3. Match with Streams
    const homeNorm = normalizeName(homeTeam.displayName);
    const homeShort = normalizeName(homeTeam.shortDisplayName || homeTeam.name);
    const awayNorm = normalizeName(awayTeam.displayName);
    const awayShort = normalizeName(awayTeam.shortDisplayName || awayTeam.name);

    const matchedStream = streamsList.find((s: any) => {
      const streamKeyNorm = normalizeName(s.stream_key);
      const matchHome = streamKeyNorm.includes(homeNorm) || (homeShort.length > 3 && streamKeyNorm.includes(homeShort));
      const matchAway = streamKeyNorm.includes(awayNorm) || (awayShort.length > 3 && streamKeyNorm.includes(awayShort));
      return matchHome && matchAway;
    });

    const isStreamLive = Boolean(
      matchedStream?.is_live || 
      (Array.isArray(matchedStream?.live_sources) && matchedStream.live_sources.length > 0) ||
      (Array.isArray(matchedStream?.sources) && matchedStream.sources.some((src: any) => src.live === true || src.is_live === true)) ||
      (typeof matchedStream?.viewers === 'number' && matchedStream.viewers > 10)
    );

    const statusType = event.status?.type || {};
    const rawState = (statusType.state || 'pre') as 'pre' | 'in' | 'post';
    const gameTimeMs = event.date ? new Date(event.date).getTime() : 0;
    const isPastScheduledTime = gameTimeMs > 0 && Date.now() >= gameTimeMs;

    // A game can ONLY be live if ESPN reports 'in' OR if it is past scheduled start time and stream is live
    const isLive = rawState === 'in' || 
      (isPastScheduledTime && (rawState as string) !== 'post' && (isStreamLive || Boolean(matchedStream)));

    const state: 'pre' | 'in' | 'post' = (rawState as string) === 'post' ? 'post' : (isLive ? 'in' : rawState);

    const fallbackKey = `${slugify(awayTeam.displayName || awayTeam.name)}-vs-${slugify(homeTeam.displayName || homeTeam.name)}`;
    const effectiveStreamKey = matchedStream?.stream_key || fallbackKey;

    const streamInfo = {
      available: true,
      isLive: isStreamLive,
      streamKey: effectiveStreamKey,
      qualities: ['1080p', '720p', '2160p'],
      viewers: matchedStream?.viewers || 0,
      streamData: matchedStream || {
        id: effectiveStreamKey,
        name: `${awayTeam.displayName} at ${homeTeam.displayName}`,
        category: 'basketball',
        league: 'NBA',
        stream_key: effectiveStreamKey,
        match_timestamp: Math.floor(new Date(event.date).getTime() / 1000),
        viewers: 0,
        is_external: false,
        thumbnail_url: '',
        sources: [
          { quality: '1080p', url: `/api/basketball/hls/${effectiveStreamKey}/1080p.m3u8` },
          { quality: '720p', url: `/api/basketball/hls/${effectiveStreamKey}/720p.m3u8` }
        ],
        live_sources: isStreamLive ? [
          { quality: '1080p', url: `/api/basketball/hls/${effectiveStreamKey}/1080p.m3u8` },
          { quality: '720p', url: `/api/basketball/hls/${effectiveStreamKey}/720p.m3u8` }
        ] : [],
        team1: { name: awayTeam.displayName, logo: awayTeam.logo },
        team2: { name: homeTeam.displayName, logo: homeTeam.logo },
        is_live: isStreamLive,
        status: isLive ? 'live' : (state === 'post' ? 'ended' : 'upcoming')
      }
    };

    // Format tipoff time for center display (US Eastern fallback if server is UTC)
    let displayDetail = statusType.detail || statusType.description || '';
    if (isLive) {
      displayDetail = statusType.shortDetail && !statusType.shortDetail.includes('PM') && !statusType.shortDetail.includes('AM') 
        ? statusType.shortDetail 
        : (statusType.detail && !statusType.detail.includes('PM') && !statusType.detail.includes('AM') ? statusType.detail : 'LIVE');
    } else if (state === 'pre') {
      try {
        const gameDate = new Date(event.date);
        displayDetail = gameDate.toLocaleTimeString('en-US', {
          timeZone: 'America/New_York',
          hour: 'numeric',
          minute: '2-digit',
          hour12: true
        }) + ' ET';
      } catch {
        displayDetail = statusType.shortDetail || 'Upcoming';
      }
    }

    // Game leaders from competition
    const homeLeaders = parseTeamLeaders(comp, homeTeam.id, homeTeam.displayName, homeTeam.logo);
    const awayLeaders = parseTeamLeaders(comp, awayTeam.id, awayTeam.displayName, awayTeam.logo);

    // 4. Fetch rich game leaders (PTS, REB, AST) for NBA games
    let displayLeaders: GameLeadersDisplay | undefined;
    if (event._league === 'NBA' && event.id) {
      displayLeaders = await fetchGameLeadersForCard(event.id, state !== 'pre', awayTeam.abbreviation, homeTeam.abbreviation);
    }

    return {
      id: event.id,
      espnId: event.id,
      date: event.date,
      name: event.name || `${awayTeam.displayName} at ${homeTeam.displayName}`,
      shortName: event.shortName || `${awayTeam.abbreviation} @ ${homeTeam.abbreviation}`,
      league: event._league,
      status: {
        state,
        detail: displayDetail,
        shortDetail: isLive ? (displayDetail === 'LIVE' ? 'LIVE' : (statusType.shortDetail || displayDetail)) : (statusType.shortDetail || displayDetail),
        isLive,
        period: event.status?.period || (isLive ? 1 : 0),
        clock: event.status?.displayClock || ''
      },
      homeTeam,
      awayTeam,
      displayLeaders,
      leaders: (homeLeaders || awayLeaders) ? {
        home: homeLeaders,
        away: awayLeaders
      } : undefined,
      stream: streamInfo
    };
  }));

  // Fallback to live streams when ESPN fails or returns nothing for today
  if (games.length === 0 && isToday && streamsList.length > 0) {
    const fallbackGames = buildFallbackGamesFromStreams(streamsList, 'NBA');
    if (fallbackGames.length > 0) {
      console.warn(`[Scoreboard] ESPN returned 0 NBA events (ok=${espnOk}); serving ${fallbackGames.length} games from stream feed.`);
      games.push(...fallbackGames);
    }
  }

  // Sort: Finished games at the top (past games), then Live games, then Upcoming games
  games.sort((a, b) => {
    if (a.status.state === 'post' && b.status.state !== 'post') return -1;
    if (a.status.state !== 'post' && b.status.state === 'post') return 1;
    if (a.status.isLive && !b.status.isLive) return -1;
    if (!a.status.isLive && b.status.isLive) return 1;
    return new Date(a.date).getTime() - new Date(b.date).getTime();
  });

  // Format readable date
  const y = targetDate.slice(0, 4);
  const m = targetDate.slice(4, 6);
  const d = targetDate.slice(6, 8);
  const dateObj = new Date(parseInt(y, 10), parseInt(m, 10) - 1, parseInt(d, 10));
  const formattedDate = dateObj.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });

  const response: ScoreboardResponse = {
    date: targetDate,
    formattedDate,
    games,
    liveCount: games.filter(g => g.status.isLive).length,
    fromCache: false
  };

  if (espnOk || games.length > 0) {
    scoreboardCache.set(targetDate, { data: response, timestamp: now });
  }
  return response;
}

export async function getGameSummary(eventId: string): Promise<GameSummaryResponse> {
  const now = Date.now();
  const cached = summaryCache.get(eventId);
  if (cached && (now - cached.timestamp < 30000)) {
    return cached.data;
  }

  const url = `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${eventId}`;
  const { data, ok } = await fetchEspnJson(url);
  if (!ok || !data) {
    throw new Error('ESPN summary unavailable');
  }
  const header = data.header || {};
  const comp = header.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const homeComp = competitors.find((c: any) => c.homeAway === 'home') || competitors[0];
  const awayComp = competitors.find((c: any) => c.homeAway === 'away') || competitors[1];

  let boxscore: any = undefined;
  if (data.boxscore?.players) {
    const parseTeamBox = (compData: any, teamPlayers: any) => {
      const statsObj = teamPlayers?.statistics?.[0] || {};
      const labels = statsObj.names || ['MIN', 'PTS', 'REB', 'AST', 'FG', '3PT', 'FT'];
      const athletes: AthleteBoxscoreStat[] = (statsObj.athletes || []).map((a: any) => ({
        athlete: {
          id: a.athlete?.id || '',
          displayName: a.athlete?.displayName || 'Player',
          jersey: a.athlete?.jersey || '',
          position: a.athlete?.position?.abbreviation || '',
          headshot: a.athlete?.headshot?.href || ''
        },
        starter: a.starter || false,
        didNotPlay: a.didNotPlay || false,
        reason: a.reason || '',
        stats: a.stats || []
      }));

      const linescores = (compData?.linescores || []).map((l: any) => {
        if (typeof l === 'number') return l;
        return parseInt(l?.displayValue ?? l?.value ?? '0', 10);
      });

      return {
        team: {
          id: compData?.team?.id || '',
          displayName: compData?.team?.displayName || '',
          logo: compData?.team?.logo || '',
          record: compData?.records?.[0]?.summary || ''
        },
        score: parseInt(compData?.score || '0', 10),
        linescores,
        statLabels: labels,
        athletes
      };
    };

    const homeTeamPlayers = data.boxscore.players.find((p: any) => p.team?.id === homeComp?.team?.id) || data.boxscore.players[1];
    const awayTeamPlayers = data.boxscore.players.find((p: any) => p.team?.id === awayComp?.team?.id) || data.boxscore.players[0];

    boxscore = {
      home: parseTeamBox(homeComp, homeTeamPlayers),
      away: parseTeamBox(awayComp, awayTeamPlayers)
    };
  }

  // Parse Shot Chart data from ESPN plays
  let shotChart: ShotChartData | undefined;
  if (Array.isArray(data.plays) && data.plays.length > 0) {
    const rawShots = data.plays.filter((p: any) => p.shootingPlay && p.coordinate && Math.abs(p.coordinate.x) < 500);
    if (rawShots.length > 0) {
      const shots: ShotItem[] = rawShots.map((p: any) => {
        const ath = p.participants?.find((part: any) => part.athlete)?.athlete;
        const athleteName = ath?.displayName || p.text.split(' makes ')[0]?.split(' misses ')[0] || 'Player';
        return {
          id: p.id || String(p.sequenceNumber),
          athleteId: ath?.id || '',
          athleteName,
          teamId: p.team?.id || '',
          period: p.period?.number || 1,
          periodDisplay: p.period?.displayValue || 'Quarter',
          clock: p.clock?.displayValue || '0:00',
          text: p.text || '',
          scoringPlay: Boolean(p.scoringPlay),
          scoreValue: p.scoreValue || (p.scoringPlay ? (p.pointsAttempted || 2) : 0),
          pointsAttempted: p.pointsAttempted || (p.text?.includes('three') || p.text?.includes('3PT') ? 3 : 2),
          x: p.coordinate.x,
          y: p.coordinate.y
        };
      });

      const homeId = homeComp?.team?.id;
      const awayId = awayComp?.team?.id;

      const homeShots = shots.filter(s => s.teamId === homeId);
      const awayShots = shots.filter(s => s.teamId === awayId);

      const homeMade = homeShots.filter(s => s.scoringPlay).length;
      const homeAtt = homeShots.length;
      const awayMade = awayShots.filter(s => s.scoringPlay).length;
      const awayAtt = awayShots.length;

      shotChart = {
        shots,
        homeStats: {
          made: homeMade,
          attempted: homeAtt,
          pct: homeAtt > 0 ? ((homeMade / homeAtt) * 100).toFixed(1) + '%' : '0.0%'
        },
        awayStats: {
          made: awayMade,
          attempted: awayAtt,
          pct: awayAtt > 0 ? ((awayMade / awayAtt) * 100).toFixed(1) + '%' : '0.0%'
        }
      };
    }
  }

  // Parse Win Probability trajectory
  let winProbability: WinProbabilityPoint[] | undefined;
  if (Array.isArray(data.winprobability) && data.winprobability.length > 0) {
    const playMap = new Map<string, any>();
    if (Array.isArray(data.plays)) {
      for (const p of data.plays) {
        if (p.id) playMap.set(p.id, p);
      }
    }

    const rawPoints = data.winprobability;
    const step = Math.max(1, Math.floor(rawPoints.length / 50));
    const sampled = rawPoints.filter((_: any, idx: number) => idx % step === 0 || idx === rawPoints.length - 1);

    winProbability = sampled.map((wp: any) => {
      const play = playMap.get(wp.playId);
      const homePct = Math.round((wp.homeWinPercentage || 0.5) * 1000) / 10;
      return {
        homeWinPercentage: homePct,
        awayWinPercentage: Math.round((100 - homePct) * 10) / 10,
        homeScore: play?.awayScore !== undefined && play?.homeScore !== undefined ? play.homeScore : 0,
        awayScore: play?.awayScore !== undefined && play?.homeScore !== undefined ? play.awayScore : 0,
        clock: play?.clock?.displayValue || '',
        periodDisplay: play?.period?.displayValue || ''
      };
    });
  }

  const response: GameSummaryResponse = {
    id: eventId,
    name: header.gameNote || `${awayComp?.team?.displayName} at ${homeComp?.team?.displayName}`,
    status: comp.status?.type?.detail || comp.status?.type?.description || '',
    boxscore,
    shotChart,
    winProbability
  };

  summaryCache.set(eventId, { data: response, timestamp: now });
  return response;
}

export async function getStandings(): Promise<ConferenceStandings[]> {
  const now = Date.now();
  if (standingsCache && (now - standingsCache.timestamp < 300000)) {
    return standingsCache.data;
  }

  const { data, ok } = await fetchEspnJson('https://site.api.espn.com/apis/v2/sports/basketball/nba/standings');
  if (!ok || !data) throw new Error('Failed to fetch NBA standings');
  const conferences: ConferenceStandings[] = (data.children || []).map((conf: any) => {
    const rawTeams = (conf.standings?.entries || []).map((entry: any) => {
      const statsMap: Record<string, string> = {};
      const statsVal: Record<string, number> = {};
      (entry.stats || []).forEach((s: any) => {
        statsMap[s.name] = s.displayValue;
        statsVal[s.name] = s.value;
      });

      const wins = parseInt(statsMap['wins'] || statsMap['W'] || '0', 10);
      const losses = parseInt(statsMap['losses'] || statsMap['L'] || '0', 10);
      const seed = statsVal['playoffSeed'] !== undefined ? statsVal['playoffSeed'] : 99;
      const winPctNum = statsVal['winPercent'] !== undefined ? statsVal['winPercent'] : (wins / (wins + losses || 1));

      return {
        id: entry.team?.id || '',
        name: entry.team?.name || '',
        displayName: entry.team?.displayName || '',
        abbreviation: entry.team?.abbreviation || '',
        logo: entry.team?.logos?.[0]?.href || `https://a.espncdn.com/i/teamlogos/nba/500/scoreboard/${entry.team?.abbreviation?.toLowerCase()}.png`,
        wins,
        losses,
        winPercent: statsMap['winPercent'] || '.000',
        gamesBehind: statsMap['gamesBehind'] || '-',
        streak: statsMap['streak'] || '-',
        lastTen: statsMap['Last Ten Games'] || statsMap['L10'] || '-',
        _seed: seed,
        _winPctNum: winPctNum
      };
    });

    // Sort by playoffSeed ascending (1st place to 15th place)
    rawTeams.sort((a: any, b: any) => {
      if (a._seed !== b._seed) return a._seed - b._seed;
      if (b._winPctNum !== a._winPctNum) return b._winPctNum - a._winPctNum;
      return b.wins - a.wins;
    });

    const teams: StandingsTeam[] = rawTeams.map((t: any, index: number) => ({
      id: t.id,
      name: t.name,
      displayName: t.displayName,
      abbreviation: t.abbreviation,
      logo: t.logo,
      rank: index + 1,
      wins: t.wins,
      losses: t.losses,
      winPercent: t.winPercent,
      gamesBehind: t.gamesBehind,
      streak: t.streak,
      lastTen: t.lastTen
    }));

    return {
      name: conf.name || 'Conference',
      teams
    };
  });

  standingsCache = { data: conferences, timestamp: now };
  return conferences;
}

// ============================================================================
// NFL SCOREBOARD & GAME SUMMARY (Football Support)
// ============================================================================

const nflScoreboardCache = new Map<string, { data: ScoreboardResponse; timestamp: number }>();
const nflSummaryCache = new Map<string, { data: GameSummaryResponse; timestamp: number }>();

export async function getNflScoreboard(dateStr?: string): Promise<ScoreboardResponse> {
  const targetDate = dateStr || getTodayDateString();
  const now = Date.now();
  const cached = nflScoreboardCache.get(targetDate);
  const isToday = targetDate === getTodayDateString();
  const ttlMs = isToday ? 15000 : 300000;

  if (cached && (now - cached.timestamp < ttlMs)) {
    return { ...cached.data, fromCache: true };
  }

  const espnNflUrl = dateStr 
    ? `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${targetDate}`
    : `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard`;

  let nflEvents: any[] = [];
  let streamsList: any[] = [];
  let espnOk = false;

  try {
    const [nflRes, streamData] = await Promise.all([
      fetchEspnJson(espnNflUrl),
      getFootballStreams().catch(() => ({ streams: [] }))
    ]);

    espnOk = nflRes.ok;
    nflEvents = nflRes.data?.events || [];
    streamsList = (streamData as any).streams || [];
  } catch (err: any) {
    console.warn('NFL Scoreboard fetch error:', err.message);
  }

  const games: ScoreboardGame[] = nflEvents.map((event: any) => {
    const comp = event.competitions?.[0] || {};
    const competitors = comp.competitors || [];
    const homeComp = competitors.find((c: any) => c.homeAway === 'home') || competitors[0] || {};
    const awayComp = competitors.find((c: any) => c.homeAway === 'away') || competitors[1] || {};

    const homeTeam: CompetitorTeam = {
      id: homeComp.team?.id || '',
      name: homeComp.team?.name || '',
      displayName: homeComp.team?.displayName || 'Home Team',
      shortDisplayName: homeComp.team?.shortDisplayName || homeComp.team?.name || '',
      abbreviation: homeComp.team?.abbreviation || '',
      logo: homeComp.team?.logo || (homeComp.team?.abbreviation ? `https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/${homeComp.team.abbreviation.toLowerCase()}.png` : ''),
      color: homeComp.team?.color ? `#${homeComp.team.color}` : '#013369',
      score: parseInt(homeComp.score || '0', 10),
      record: homeComp.records?.[0]?.summary || '',
      winner: homeComp.winner || false,
      linescores: (homeComp.linescores || []).map((l: any) => parseInt(l?.displayValue ?? l?.value ?? '0', 10))
    };

    const awayTeam: CompetitorTeam = {
      id: awayComp.team?.id || '',
      name: awayComp.team?.name || '',
      displayName: awayComp.team?.displayName || 'Away Team',
      shortDisplayName: awayComp.team?.shortDisplayName || awayComp.team?.name || '',
      abbreviation: awayComp.team?.abbreviation || '',
      logo: awayComp.team?.logo || (awayComp.team?.abbreviation ? `https://a.espncdn.com/i/teamlogos/nfl/500/scoreboard/${awayComp.team.abbreviation.toLowerCase()}.png` : ''),
      color: awayComp.team?.color ? `#${awayComp.team.color}` : '#D50A0A',
      score: parseInt(awayComp.score || '0', 10),
      record: awayComp.records?.[0]?.summary || '',
      winner: awayComp.winner || false,
      linescores: (awayComp.linescores || []).map((l: any) => parseInt(l?.displayValue ?? l?.value ?? '0', 10))
    };

    const homeNorm = normalizeName(homeTeam.displayName);
    const homeShort = normalizeName(homeTeam.shortDisplayName || homeTeam.name);
    const awayNorm = normalizeName(awayTeam.displayName);
    const awayShort = normalizeName(awayTeam.shortDisplayName || awayTeam.name);

    // Match with game-specific stream first, then fall back to RedZone if no specific stream is available
    let matchedStream = streamsList.find((s: any) => {
      const streamKeyNorm = normalizeName(s.stream_key);
      const matchHome = streamKeyNorm.includes(homeNorm) || (homeShort.length > 3 && streamKeyNorm.includes(homeShort));
      const matchAway = streamKeyNorm.includes(awayNorm) || (awayShort.length > 3 && streamKeyNorm.includes(awayShort));
      return matchHome && matchAway;
    });

    if (!matchedStream) {
      matchedStream = streamsList.find((s: any) => {
        const streamKeyNorm = normalizeName(s.stream_key);
        return streamKeyNorm.includes(homeNorm) || streamKeyNorm.includes(awayNorm);
      });
    }

    const statusType = event.status?.type || {};
    const rawState = (statusType.state || 'pre') as 'pre' | 'in' | 'post';
    const gameTimeMs = event.date ? new Date(event.date).getTime() : 0;
    const isPastScheduledTime = gameTimeMs > 0 && Date.now() >= gameTimeMs;

    // Only fallback to RedZone if the game is actually today and in progress / past kickoff
    if (!matchedStream && (rawState === 'in' || (isPastScheduledTime && rawState !== 'post'))) {
      matchedStream = streamsList.find((s: any) => normalizeName(s.stream_key).includes('redzone'));
    }

    const isStreamLive = Boolean(
      matchedStream?.is_live || 
      (Array.isArray(matchedStream?.live_sources) && matchedStream.live_sources.length > 0) ||
      (Array.isArray(matchedStream?.sources) && matchedStream.sources.some((src: any) => src.live === true || src.is_live === true)) ||
      (typeof matchedStream?.viewers === 'number' && matchedStream.viewers > 10)
    );

    // A game can ONLY be live if ESPN reports 'in' OR if it is past scheduled kickoff and rawState is not 'pre' and stream is confirmed live
    const isLive = rawState === 'in' || 
      (isPastScheduledTime && rawState !== 'pre' && (rawState as string) !== 'post' && isStreamLive);
    const state: 'pre' | 'in' | 'post' = (rawState as string) === 'post' ? 'post' : (isLive ? 'in' : rawState);

    // Parse football quarter and live game clock
    const clock = event.status?.displayClock || '';
    const period = event.status?.period || 0;
    let quarterAndClock = statusType.shortDetail || '';

    if (period > 0 && clock) {
      const qPrefix = period <= 4 ? `Q${period}` : (period === 5 ? 'OT' : `OT${period - 4}`);
      if (clock === '0:00' || clock === '0.0') {
        quarterAndClock = `End of ${qPrefix}`;
      } else {
        quarterAndClock = `${qPrefix} ${clock}`;
      }
    } else if (statusType.description?.toLowerCase().includes('half') || statusType.shortDetail?.toLowerCase().includes('half')) {
      quarterAndClock = 'Halftime';
    } else if (statusType.shortDetail && statusType.shortDetail !== 'LIVE') {
      quarterAndClock = statusType.shortDetail;
    } else if (period > 0) {
      quarterAndClock = `Q${period}`;
    }

    let displayDetail = statusType.detail || statusType.description || quarterAndClock || '';
    if (isLive) {
      displayDetail = quarterAndClock || statusType.shortDetail || 'LIVE';
    } else if (state === 'pre') {
      try {
        const gameDate = new Date(event.date);
        displayDetail = gameDate.toLocaleTimeString('en-US', {
          timeZone: 'America/New_York',
          hour: 'numeric',
          minute: '2-digit',
          hour12: true
        }) + ' ET';
      } catch {
        displayDetail = statusType.shortDetail || 'Upcoming';
      }
    }

    const fallbackKey = `${slugify(awayTeam.displayName || awayTeam.name)}-vs-${slugify(homeTeam.displayName || homeTeam.name)}`;
    const effectiveStreamKey = matchedStream?.stream_key || fallbackKey;

    const streamInfo = {
      available: true,
      isLive: isStreamLive,
      streamKey: effectiveStreamKey,
      qualities: ['1080p', '720p', '2160p'],
      viewers: matchedStream?.viewers || 0,
      streamData: matchedStream || {
        id: effectiveStreamKey,
        name: `${awayTeam.displayName} at ${homeTeam.displayName}`,
        category: 'football',
        league: 'NFL',
        stream_key: effectiveStreamKey,
        match_timestamp: Math.floor(new Date(event.date).getTime() / 1000),
        viewers: 0,
        is_external: false,
        thumbnail_url: '',
        sources: [
          { quality: '1080p', url: `/api/football/hls/${effectiveStreamKey}/1080p.m3u8` },
          { quality: '720p', url: `/api/football/hls/${effectiveStreamKey}/720p.m3u8` }
        ],
        live_sources: isStreamLive ? [
          { quality: '1080p', url: `/api/football/hls/${effectiveStreamKey}/1080p.m3u8` },
          { quality: '720p', url: `/api/football/hls/${effectiveStreamKey}/720p.m3u8` }
        ] : [],
        team1: { name: awayTeam.displayName, logo: awayTeam.logo },
        team2: { name: homeTeam.displayName, logo: homeTeam.logo },
        is_live: isStreamLive,
        status: isLive ? 'live' : (state === 'post' ? 'ended' : 'upcoming')
      }
    };

    return {
      id: event.id,
      espnId: event.id,
      date: event.date,
      name: `${awayTeam.displayName} at ${homeTeam.displayName}`,
      shortName: `${awayTeam.abbreviation} @ ${homeTeam.abbreviation}`,
      league: 'NFL',
      status: {
        state,
        detail: displayDetail,
        shortDetail: isLive ? (quarterAndClock || 'LIVE') : (statusType.shortDetail || displayDetail),
        isLive,
        period: event.status?.period || (isLive ? 1 : 0),
        clock: event.status?.displayClock || ''
      },
      homeTeam,
      awayTeam,
      stream: streamInfo
    };
  });

  // Fallback to live streams when ESPN fails or returns nothing for today
  if (games.length === 0 && isToday && streamsList.length > 0) {
    const fallbackGames = buildFallbackGamesFromStreams(streamsList, 'NFL');
    if (fallbackGames.length > 0) {
      console.warn(`[Scoreboard] ESPN returned 0 NFL events (ok=${espnOk}); serving ${fallbackGames.length} games from stream feed.`);
      games.push(...fallbackGames);
    }
  }

  const parsedYear = targetDate.slice(0, 4);
  const parsedMonth = targetDate.slice(4, 6);
  const parsedDay = targetDate.slice(6, 8);
  const dateObj = new Date(parseInt(parsedYear, 10), parseInt(parsedMonth, 10) - 1, parseInt(parsedDay, 10));
  const formattedDate = dateObj.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });

  const result: ScoreboardResponse = {
    date: targetDate,
    formattedDate,
    games,
    liveCount: games.filter(g => g.status.isLive).length,
    fromCache: false
  };

  if (espnOk || games.length > 0) {
    nflScoreboardCache.set(targetDate, { data: result, timestamp: now });
  }
  return result;
}

export async function getNflGameSummary(eventId: string): Promise<GameSummaryResponse> {
  const now = Date.now();
  const cached = nflSummaryCache.get(eventId);
  if (cached && (now - cached.timestamp < 30000)) {
    return cached.data;
  }

  const url = `https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${eventId}`;
  const { data, ok } = await fetchEspnJson(url);
  if (!ok || !data) throw new Error('ESPN NFL summary API unavailable');

  const comp = data.header?.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const homeComp = competitors.find((c: any) => c.homeAway === 'home') || competitors[0] || {};
  const awayComp = competitors.find((c: any) => c.homeAway === 'away') || competitors[1] || {};

  function parseNflTeamBox(playerGroup: any, compObj: any) {
    const rawLinescores = compObj?.linescores || [];
    const linescores = rawLinescores.map((l: any) => parseInt(l?.displayValue ?? l?.value ?? '0', 10));
    const statsCategories = playerGroup?.statistics || [];

    // Parse top offensive football players
    const athletes: AthleteBoxscoreStat[] = [];
    const passing = statsCategories.find((s: any) => s.name === 'passing');
    const rushing = statsCategories.find((s: any) => s.name === 'rushing');
    const receiving = statsCategories.find((s: any) => s.name === 'receiving');

    if (passing?.athletes) {
      passing.athletes.forEach((a: any) => {
        athletes.push({
          athlete: {
            id: a.athlete?.id || '',
            displayName: a.athlete?.displayName || 'Player',
            jersey: a.athlete?.jersey || '',
            position: 'QB',
            headshot: a.athlete?.headshot?.href || ''
          },
          stats: [
            a.stats?.[0] || '-', // C/ATT
            a.stats?.[1] || '0', // YDS
            a.stats?.[3] || '0', // TD
            a.stats?.[4] || '0', // INT
            a.stats?.[7] || '-'  // RTG
          ]
        });
      });
    }

    if (rushing?.athletes) {
      rushing.athletes.slice(0, 4).forEach((a: any) => {
        athletes.push({
          athlete: {
            id: a.athlete?.id || '',
            displayName: a.athlete?.displayName || 'Player',
            jersey: a.athlete?.jersey || '',
            position: 'RB',
            headshot: a.athlete?.headshot?.href || ''
          },
          stats: [
            a.stats?.[0] || '-', // CAR
            a.stats?.[1] || '0', // YDS
            a.stats?.[3] || '0', // TD
            '-',
            a.stats?.[2] || '-'  // AVG
          ]
        });
      });
    }

    if (receiving?.athletes) {
      receiving.athletes.slice(0, 4).forEach((a: any) => {
        athletes.push({
          athlete: {
            id: a.athlete?.id || '',
            displayName: a.athlete?.displayName || 'Player',
            jersey: a.athlete?.jersey || '',
            position: 'WR',
            headshot: a.athlete?.headshot?.href || ''
          },
          stats: [
            a.stats?.[0] || '-', // REC
            a.stats?.[1] || '0', // YDS
            a.stats?.[3] || '0', // TD
            '-',
            a.stats?.[2] || '-'  // AVG
          ]
        });
      });
    }

    return {
      team: {
        id: compObj.team?.id || '',
        displayName: compObj.team?.displayName || 'Team',
        name: compObj.team?.name || '',
        logo: compObj.team?.logo || '',
        record: compObj.records?.[0]?.summary || ''
      },
      score: parseInt(compObj.score || '0', 10),
      linescores,
      statLabels: ['ATT/CAR/REC', 'YDS', 'TD', 'INT', 'RTG/AVG'],
      athletes
    };
  }

  const playerGroups = data.boxscore?.players || [];
  const awayGroup = playerGroups[0] || {};
  const homeGroup = playerGroups[1] || {};

  const awayBox = parseNflTeamBox(awayGroup, awayComp);
  const homeBox = parseNflTeamBox(homeGroup, homeComp);

  const result: GameSummaryResponse = {
    id: eventId,
    boxscore: {
      away: awayBox,
      home: homeBox
    }
  };

  nflSummaryCache.set(eventId, { data: result, timestamp: now });
  return result;
}

