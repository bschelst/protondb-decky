import { fetchNoCors } from '@decky/api'
import { Router } from '@decky/ui'
import { BehaviorSubject } from 'rxjs'
import { Settings, SettingsContext } from '../hooks/useSettings'
import { GATEWAY_BASE_URL, GATEWAY_API_KEY } from '../constants'
import {
  getTranslations,
  translate,
  TranslationKey
} from '../hooks/useTranslations'

const FETCH_TIMEOUT_MS = 2000

// Helper function to add timeout to fetch requests
async function fetchWithTimeout(
  fetchPromise: Promise<Response>,
  timeoutMs: number = FETCH_TIMEOUT_MS
): Promise<Response> {
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Request timeout')), timeoutMs)
  })
  return Promise.race([fetchPromise, timeoutPromise])
}

// Store app ID observable - components can subscribe to this
export const storeAppId$ = new BehaviorSubject<string>('')

// Tier colors matching the library badge
const TIER_COLORS: Record<
  string,
  { bg: string; text: string; border: string }
> = {
  platinum: {
    bg: 'rgb(180, 199, 220)',
    text: '#000000',
    border: 'rgb(180, 199, 220)'
  },
  gold: {
    bg: 'rgb(207, 181, 59)',
    text: '#000000',
    border: 'rgb(207, 181, 59)'
  },
  silver: {
    bg: 'rgb(166, 166, 166)',
    text: '#000000',
    border: 'rgb(166, 166, 166)'
  },
  bronze: {
    bg: 'rgb(205, 127, 50)',
    text: '#000000',
    border: 'rgb(205, 127, 50)'
  },
  borked: { bg: 'rgb(255, 0, 0)', text: '#000000', border: 'rgb(255, 0, 0)' },
  pending: { bg: 'rgb(68, 68, 68)', text: '#FFFFFF', border: 'rgb(68, 68, 68)' }
}

// Track if we're currently in the store
let isStoreMounted = false
let storeWebSocket: WebSocket | null = null
let historyUnlisten: (() => void) | null = null
let messageId = 1
// Changes every time the user leaves the store, so timers and sockets left
// over from an earlier visit can tell they are outdated
let storeVisit = 0
// How many times we try to reach the debugger before giving up on a visit
const STORE_CONNECT_RETRIES = 5
const HISTORY_RETRY_MS = 3000

interface Tab {
  id: string
  url: string
  webSocketDebuggerUrl: string
}

interface StoreOverlayPayload {
  appId: string
  tierLabel: string
  tierColor: { bg: string; text: string; border: string }
  trendBorderCss: string
  infoBtnColor: { bg: string; text: string }
  analysisData: string
  historyData: string
  recentReportsData: string
  versionsData: string
  settingsData: string
}

type StoreBadgeSize = NonNullable<Settings['storeBadgeSize']>
type StoreBadgePosition = Settings['storeBadgePosition']

interface StoreBadgeStyle {
  wrapperCss: string
  badgeCss: string
  badgeHtml: string
  infoBtnCss: string
  infoIconPx: number
  showInfoButton: boolean
}

// Data fetched for the game currently shown, so a settings change can redraw
// the badge without fetching again
let lastStorePayload: StoreOverlayPayload | null = null

interface SteamHistory {
  location?: { pathname?: string }
  listen: (cb: (info: { pathname: string }) => void) => () => void
}

function isSteamHistory(value: unknown): value is SteamHistory {
  return typeof (value as SteamHistory | undefined)?.listen === 'function'
}

// steam router history, the main window from Decky's Router is owning it
function getSteamHistory(): SteamHistory | null {
  const mainWindow = Router?.WindowStore?.GamepadUIMainWindowInstance as
    | { m_history?: unknown }
    | undefined
  return isSteamHistory(mainWindow?.m_history) ? mainWindow.m_history : null
}

// Track if WebSocket is ready for injection
let wsReady = false

function fetchGatewayJson(url: string, timeoutMs = 5000): Promise<any> {
  return fetchWithTimeout(
    fetchNoCors(url, {
      method: 'GET',
      headers: { 'X-API-Key': GATEWAY_API_KEY }
    }),
    timeoutMs
  )
    .then((r) => (r.status === 200 ? r.json() : null))
    .catch(() => null)
}

function serializeForScript(value: unknown): string {
  return value ? JSON.stringify(value) : 'null'
}

function buildOverlayPreambleCode(payload: StoreOverlayPayload): string {
  const translations = getTranslations()
  return `
    var T = ${JSON.stringify(translations)};
    function fmt(tpl, vars) {
      var s = String(tpl || '');
      if (!vars) return s;
      for (var k in vars) {
        if (Object.prototype.hasOwnProperty.call(vars, k)) {
          s = s.replace('{' + k + '}', String(vars[k]));
        }
      }
      return s;
    }
    const analysisData = ${payload.analysisData};
    const historyData = ${payload.historyData};
    const recentReportsData = ${payload.recentReportsData};
    const versionsData = ${payload.versionsData};
    var historyMonths = historyData && historyData.months ? historyData.months : null;
    var recentReports = recentReportsData && recentReportsData.reports ? recentReportsData.reports : null;
    var protonVersions = versionsData && versionsData.versions ? versionsData.versions : null;
    var settingsTips = ${payload.settingsData};
    var settingsOptions = settingsTips && settingsTips.launch_options ? settingsTips.launch_options : null;
    var gameAppId = ${payload.appId};

    function esc(s) {
      if (s === null || s === undefined) return '';
      return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    var gameName = '—';
    try {
      var titleEl = document.querySelector('#appHubAppName') || document.querySelector('.apphub_AppName');
      if (titleEl) gameName = esc(titleEl.textContent.trim());
    } catch(e) {}
  `
}

function buildOverlayAnalysisHelpersCode(appId: string): string {
  return `
    function buildAnalysisTable(a) {
      if (!a) return '<p style="color:#aaa;">' + esc(T.noAnalysisData) + '</p>';
      var trend = a.trend || {};
      var confidence = a.confidence || {};
      var freshness = a.freshness || {};
      var stats = a.stats || {};
      var ws = a.working_status || null;
      var trendIcons = { improving: '🟢', declining: '🔴', stable: '⚪', unknown: '❓' };
      var trendLabels = { improving: T.trendImproving, declining: T.trendDeclining, stable: T.trendStable };
      var wsIcons = { working: '✅', not_working: '❌', unknown: '❓' };
      var wsLabels = { working: T.statusWorking, not_working: T.statusNotWorking, unknown: T.statusUnknown };
      function pct(v) { return v !== undefined && v !== null ? (v * 100).toFixed(1) + '%' : '—'; }
      var rows = [
        [T.detailGameName, gameName],
        [T.detailGameAppId, '${appId}'],
        [T.detailWorkingStatus, ws ? (wsIcons[ws.status] || '❓') + ' ' + (wsLabels[ws.status] || ws.status.replace('_', ' ')) + ' (' + fmt(T.detailCertainty, { level: ws.confidence || T.statusUnknown }) + ')' : T.detailUnknown],
        [T.detailRecentlyBroken, ws ? (ws.recently_broken ? T.yes : T.no) : '—'],
        [T.detailTimeframe, ws && ws.timeframe_days != null ? fmt(T.detailLastDays, { days: ws.timeframe_days }) : '—'],
        [T.detailLastPositiveReport, ws && ws.last_positive_report_age != null ? fmt(T.daysAgo, { days: ws.last_positive_report_age }) : '—'],
        [T.detailConfidence, (confidence.level || '—') + ' (' + (confidence.score || 0) + '/100)'],
        [T.detailConfidenceFactors, (confidence.factors || []).join(', ') || '—'],
        [T.detailTrend, trend.direction === 'unknown' ? T.detailNotEnoughData : (trendIcons[trend.direction] || '❓') + ' ' + (trendLabels[trend.direction] || trend.direction)],
        [T.detailRecentPositiveRatio, pct(trend.recent_positive_ratio)],
        [T.detailOlderPositiveRatio, pct(trend.older_positive_ratio)],
        [T.detailFreshness, (freshness.label || '—') + ' (' + fmt(T.daysAgo, { days: freshness.latest_report_age || 0 }) + ')'],
        [T.detailStale, freshness.is_stale ? T.yes : T.no],
        [T.detailTotalReports, stats.total_reports || 0],
        [T.detailRecentReports, stats.recent_reports || 0]
      ];
      var html = '<table style="width:100%;border-collapse:collapse;font-size:13px;color:#e0e0e0;">';
      rows.forEach(function(row, i) {
        var sub = row[0].startsWith('—');
        var bg = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'transparent';
        var labelColor = sub ? '#888' : '#c0c0c0';
        var labelPad = sub ? '6px 10px 6px 20px' : '6px 10px';
        html += '<tr style="background:' + bg + '"><td style="padding:' + labelPad + ';color:' + labelColor + ';width:55%;font-weight:bold;vertical-align:top;">' + esc(row[0]) + '</td><td style="padding:6px 10px;vertical-align:top;">' + esc(row[1]) + '</td></tr>';
      });
      html += '</table>';
      return html;
    }

    function buildChartSvg(months) {
      if (!months || months.length === 0) return '<p style="color:#888;text-align:center;padding:40px 0;">' + esc(T.noReportData) + '</p>';
      var now = new Date();
      var cutoff = new Date(now.getFullYear() - 5, now.getMonth(), 1);
      var filtered = months.filter(function(m) {
        var parts = m.month.split('-');
        return new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, 1) >= cutoff;
      });
      if (filtered.length === 0) return '<p style="color:#888;text-align:center;padding:40px 0;">' + esc(T.noRecentData) + '</p>';
      var maxVal = 1;
      filtered.forEach(function(m) { maxVal = Math.max(maxVal, m.positive, m.negative); });
      var w = 500, h = 180, pad = 40, chartW = w - pad - 30, chartH = h - 30;
      function x(i) { return pad + (i / (filtered.length - 1 || 1)) * chartW; }
      function y(v) { return 10 + chartH - (v / maxVal) * chartH; }
      function line(data, key) {
        return data.map(function(d, i) { return (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ',' + y(d[key]).toFixed(1); }).join(' ');
      }
      function area(data, key) {
        var l = line(data, key);
        return l + ' L' + x(data.length - 1).toFixed(1) + ',' + (10 + chartH) + ' L' + pad + ',' + (10 + chartH) + ' Z';
      }
      var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:220px;" xmlns="http://www.w3.org/2000/svg">';
      svg += '<defs><linearGradient id="gp" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#4caf50" stop-opacity="0.4"/><stop offset="100%" stop-color="#4caf50" stop-opacity="0.05"/></linearGradient>';
      svg += '<linearGradient id="gn" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#f44336" stop-opacity="0.4"/><stop offset="100%" stop-color="#f44336" stop-opacity="0.05"/></linearGradient></defs>';
      svg += '<path d="' + area(filtered, 'positive') + '" fill="url(#gp)"/>';
      svg += '<path d="' + line(filtered, 'positive') + '" fill="none" stroke="#4caf50" stroke-width="2"/>';
      svg += '<path d="' + area(filtered, 'negative') + '" fill="url(#gn)"/>';
      svg += '<path d="' + line(filtered, 'negative') + '" fill="none" stroke="#f44336" stroke-width="2"/>';
      var shortMonths = T.chartShortMonths.split(',');
      function fmtMonth(m) { var p = m.split('-'); return shortMonths[parseInt(p[1]) - 1] + " '" + p[0].slice(2); }
      var step = Math.max(1, Math.floor(filtered.length / 6));
      for (var i = 0; i < filtered.length; i += step) {
        svg += '<text x="' + x(i).toFixed(1) + '" y="' + (h - 2) + '" fill="#888" font-size="9" text-anchor="middle">' + fmtMonth(filtered[i].month) + '</text>';
      }
      for (var v = 0; v <= maxVal; v += Math.max(1, Math.ceil(maxVal / 4))) {
        svg += '<text x="' + (pad - 4) + '" y="' + (y(v) + 3).toFixed(1) + '" fill="#888" font-size="9" text-anchor="end">' + v + '</text>';
      }
      svg += '<circle cx="' + (w - 80) + '" cy="12" r="4" fill="#4caf50"/><text x="' + (w - 72) + '" y="16" fill="#ccc" font-size="11">' + esc(T.chartGood) + '</text>';
      svg += '<circle cx="' + (w - 35) + '" cy="12" r="4" fill="#f44336"/><text x="' + (w - 27) + '" y="16" fill="#ccc" font-size="11">' + esc(T.chartBad) + '</text>';
      svg += '</svg>';
      return svg;
    }

    var reportsPageSize = 5;
    var reportsVisible = reportsPageSize;

    function buildSingleReportHtml(r) {
      if (!r || typeof r !== 'object') return '';
      var ts = typeof r.timestamp === 'number' ? r.timestamp : 0;
      var d = new Date(ts * 1000);
      var dateStr = ts > 0 ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
      var isPositive = r.rating === 'Gold' || r.rating === 'Platinum' || r.rating === 'Silver';
      var color = isPositive ? '#4ade80' : '#f87171';
      var label = isPositive ? T.reportWorks : T.reportIssues;
      var meta = [r.os ? T.reportOsPrefix + esc(r.os) : null, r.proton_version ? 'Proton: ' + esc(r.proton_version) : null, r.is_steam_deck ? 'Steam Deck' : null].filter(Boolean).join(' · ') || '—';
      var rawNotes = r.notes ? (r.notes.length > 200 ? r.notes.substring(0, 200) + '…' : r.notes) : '';
      var notes = rawNotes ? esc(rawNotes) : esc(T.reportNoRemarks);
      var notesColor = rawNotes ? '#ccc' : '#666';
      var h = '<div style="background:rgba(255,255,255,0.04);border-radius:6px;padding:10px 12px;margin-bottom:8px;border-left:3px solid ' + color + ';">';
      h += '<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span style="font-weight:bold;color:' + color + ';font-size:13px;">' + label + '</span><span style="color:#888;font-size:11px;">' + dateStr + '</span></div>';
      h += '<div style="font-size:11px;color:#aaa;margin-bottom:4px;text-align:right;">' + meta + '</div>';
      h += '<div style="font-size:12px;color:' + notesColor + ';line-height:1.4;font-style:italic;">' + notes + '</div>';
      h += '</div>';
      return h;
    }

    function renderReportsPage(reports) {
      var panel = document.getElementById('pdb-panel-reports');
      if (!panel || !reports || !Array.isArray(reports)) return;
      var html = '';
      var count = Math.min(reportsVisible, reports.length);
      for (var i = 0; i < count; i++) { html += buildSingleReportHtml(reports[i]); }
      var remaining = reports.length - count;
      if (remaining > 0) {
        html += '<div id="pdb-reports-more" style="text-align:center;padding:10px 0;font-size:12px;color:#7ab3f0;cursor:pointer;background:rgba(122,179,240,0.08);border-radius:6px;margin-top:4px;">' + esc(fmt(T.showMoreReports, { remaining: remaining })) + '</div>';
      }
      panel.innerHTML = html;
      var moreBtn = document.getElementById('pdb-reports-more');
      if (moreBtn) {
        moreBtn.onclick = function() {
          reportsVisible += reportsPageSize;
          renderReportsPage(reports);
        };
      }
    }

    function buildReportsHtml(reports) {
      if (!reports || reports.length === 0) return '<p style="color:#888;text-align:center;padding:40px 0;">' + esc(T.noRecentReports) + '</p>';
      reportsVisible = reportsPageSize;
      var html = '';
      var count = Math.min(reportsVisible, reports.length);
      for (var i = 0; i < count; i++) { html += buildSingleReportHtml(reports[i]); }
      var remaining = reports.length - count;
      if (remaining > 0) {
        html += '<div id="pdb-reports-more" style="text-align:center;padding:10px 0;font-size:12px;color:#7ab3f0;cursor:pointer;background:rgba(122,179,240,0.08);border-radius:6px;margin-top:4px;">' + esc(fmt(T.showMoreReports, { remaining: remaining })) + '</div>';
      }
      return html;
    }

    function buildVersionsHtml(versions, totalReports) {
      if (!versions || versions.length === 0) return '<p style="color:#888;text-align:center;padding:40px 0;">' + esc(T.noVersionData) + '</p>';
      var html = '<div style="font-size:11px;color:#888;margin-bottom:8px;text-align:center;">' + esc(fmt(T.versionsTotalReports, { total: totalReports || 0 })) + '</div>';
      html += '<div style="display:flex;justify-content:space-between;font-size:10px;color:#666;padding:0 12px 4px;margin-bottom:2px;border-bottom:1px solid rgba(255,255,255,0.06);"><span>' + esc(T.version) + '</span><span>' + esc(T.versionsPositiveRatings) + '</span></div>';
      versions.forEach(function(v) {
        var isCurrent = v.version === 'Proton Official' || v.version === 'Proton 10';
        var ratio = typeof v.positive_ratio === 'number' ? v.positive_ratio : 0;
        var pct = Math.round(ratio * 100);
        var color = ratio >= 0.75 ? '#4ade80' : ratio >= 0.5 ? '#facc15' : '#f87171';
        var borderColor = isCurrent ? '#7ab3f0' : 'rgba(255,255,255,0.12)';
        var bg = isCurrent ? 'rgba(122,179,240,0.10)' : 'rgba(255,255,255,0.04)';
        var nameColor = isCurrent ? '#7ab3f0' : '#e0e0e0';
        var ts = typeof v.latest_timestamp === 'number' ? v.latest_timestamp : 0;
        var age = ts > 0 ? Math.round((Date.now() / 1000 - ts) / 86400) : -1;
        var ageStr = age < 0 ? '—' : age === 0 ? T.today : fmt(T.daysAgoShort, { days: age });
        html += '<div style="background:' + bg + ';border-radius:6px;padding:8px 12px;margin-bottom:6px;border-left:3px solid ' + borderColor + ';">';
        html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">';
        html += '<span style="font-weight:bold;font-size:13px;color:' + nameColor + ';">' + esc(v.version);
        if (isCurrent) html += '<span style="font-size:10px;color:#7ab3f0;margin-left:6px;font-weight:normal;">' + esc(T.steamDeckDefault) + '</span>';
        html += '</span>';
        var vCount = typeof v.total_reports === 'number' ? v.total_reports : 0;
        html += '<span style="color:#aaa;font-size:11px;">' + vCount + ' ' + esc(vCount !== 1 ? T.reportPlural : T.reportSingular) + '</span></div>';
        html += '<div style="display:flex;align-items:center;gap:8px;">';
        html += '<div style="flex:1;height:6px;background:rgba(255,255,255,0.08);border-radius:3px;overflow:hidden;"><div style="width:' + Math.min(100, Math.max(0, pct)) + '%;height:100%;background:' + color + ';border-radius:3px;"></div></div>';
        html += '<span style="font-size:11px;color:' + color + ';min-width:32px;">' + pct + '%</span></div>';
        html += '<div style="font-size:10px;color:#666;margin-top:2px;">' + esc(T.latestPrefix) + esc(ageStr) + '</div>';
        html += '</div>';
      });
      return html;
    }

    function storeCopyToClipboard(text) {
      try {
        var input = document.createElement('input');
        input.value = text;
        input.style.position = 'absolute';
        input.style.left = '-9999px';
        document.body.appendChild(input);
        input.focus();
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      } catch(e) {
        try { navigator.clipboard.writeText(text); } catch(e2) {}
      }
    }

    function buildSettingsHtml(options, tips) {
      if (!options || options.length === 0) return '<p style="color:#888;text-align:center;padding:40px 0;">' + esc(T.settingsTabEmpty) + '</p>';
      var totalReports = tips ? (tips.total_reports || 0) : 0;
      var withSettings = tips ? (tips.reports_with_settings || 0) : 0;
      var html = '<div style="font-size:11px;color:#888;margin-bottom:8px;text-align:center;">' + esc(fmt(T.settingsTabCount, { 'with': withSettings, total: totalReports })) + '</div>';
      html += '<div style="font-size:10px;color:#666;margin-bottom:8px;text-align:center;line-height:1.4;">' + esc(T.storeSettingsTabHint) + '</div>';
      options.forEach(function(opt, idx) {
        if (!opt || !opt.option) return;
        var text = esc(opt.option) + '=' + esc(opt.value);
        var count = typeof opt.count === 'number' ? opt.count : 0;
        var total = typeof opt.total_with_options === 'number' ? opt.total_with_options : 0;
        var pct = total > 0 ? Math.round((count / total) * 100) : 0;
        html += '<div style="background:rgba(255,255,255,0.04);border-radius:6px;padding:8px 12px;margin-bottom:6px;border-left:3px solid rgba(255,255,255,0.12);">';
        html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:2px;">';
        html += '<span style="font-weight:bold;font-size:12px;color:#e0e0e0;font-family:monospace;flex:1;">' + text + '</span>';
        html += '<span id="pdb-apply-' + idx + '" style="padding:4px 10px;font-size:11px;color:#7dd3fc;cursor:pointer;background:rgba(255,255,255,0.06);border-radius:4px;margin-left:8px;white-space:nowrap;">' + esc(T.apply) + '</span>';
        html += '<span id="pdb-copy-' + idx + '" style="padding:4px 10px;font-size:11px;color:#aaa;cursor:pointer;background:rgba(255,255,255,0.06);border-radius:4px;margin-left:4px;white-space:nowrap;">' + esc(T.settingsTabCopy) + '</span>';
        html += '</div>';
        html += '<div id="pdb-conflict-' + idx + '" style="display:none;margin-top:6px;padding:6px 8px;background:rgba(255,255,255,0.06);border-radius:4px;font-size:10px;"></div>';
        html += '<div style="font-size:10px;color:#666;">' + count + ' ' + esc(count !== 1 ? T.reportPlural : T.reportSingular) + ' (' + pct + '%)</div>';
        html += '</div>';
      });
      return html;
    }

    function wireSettingsCopyButtons(options) {
      if (!options || !Array.isArray(options)) return;
      options.forEach(function(opt, idx) {
        if (!opt || !opt.option) return;
        var btn = document.getElementById('pdb-copy-' + idx);
        if (!btn) return;
        var copyText = String(opt.option) + '=' + String(opt.value || '');
        btn.onclick = function() {
          storeCopyToClipboard(copyText);
          btn.textContent = T.settingsTabCopied;
          btn.style.color = '#4ade80';
          setTimeout(function() { btn.textContent = T.settingsTabCopy; btn.style.color = '#aaa'; }, 2000);
        };
      });
    }

    function getSteamApps() {
      return (window.SteamClient || (typeof SteamClient !== 'undefined' ? SteamClient : null));
    }

    function applyOptionDirect(optText, btn) {
      try {
        var sa = getSteamApps();
        if (sa && sa.Apps && sa.Apps.SetAppLaunchOptions) {
          sa.Apps.SetAppLaunchOptions(gameAppId, optText);
          btn.textContent = T.applied;
          btn.style.color = '#4ade80';
          setTimeout(function() { btn.textContent = T.apply; btn.style.color = '#7dd3fc'; }, 2000);
        }
      } catch(e) {}
    }

    function wireSettingsApplyButtons(options) {
      if (!options || !Array.isArray(options)) return;
      var sa = getSteamApps();
      if (!sa || !sa.Apps || !sa.Apps.SetAppLaunchOptions) return;
      options.forEach(function(opt, idx) {
        if (!opt || !opt.option) return;
        var btn = document.getElementById('pdb-apply-' + idx);
        if (!btn) return;
        var optText = String(opt.option) + '=' + String(opt.value || '');
        btn.onclick = function() {
          try {
            var sa2 = getSteamApps();
            if (!sa2 || !sa2.Apps) { applyOptionDirect(optText, btn); return; }
            if (!sa2.Apps.RegisterForAppDetails) { applyOptionDirect(optText, btn); return; }
            var done = false;
            var reg = sa2.Apps.RegisterForAppDetails(gameAppId, function(details) {
              if (done) return;
              done = true;
              if (reg && reg.unregister) reg.unregister();
              var current = (details && typeof details.strLaunchOptions === 'string') ? details.strLaunchOptions : '';
              if (!current.trim()) {
                applyOptionDirect(optText, btn);
              } else {
                showConflictUI(idx, current, optText, btn);
              }
            });
            setTimeout(function() {
              if (!done) {
                done = true;
                if (reg && reg.unregister) reg.unregister();
                applyOptionDirect(optText, btn);
              }
            }, 1500);
          } catch(e) {
            applyOptionDirect(optText, btn);
          }
        };
      });
    }

    function showConflictUI(idx, current, optText, applyBtn) {
      var container = document.getElementById('pdb-conflict-' + idx);
      if (!container) return;
      container.style.display = 'block';
      var label = document.createElement('div');
      label.style.cssText = 'color:#facc15;margin-bottom:4px;';
      label.textContent = T.launchOptionsConflict;
      var preview = document.createElement('div');
      preview.style.cssText = 'color:#aaa;font-family:monospace;margin-bottom:6px;word-break:break-all;';
      preview.textContent = current;
      var actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:6px;';
      var appendBtn = document.createElement('span');
      appendBtn.style.cssText = 'padding:3px 8px;font-size:10px;color:#4ade80;cursor:pointer;background:rgba(74,222,128,0.1);border-radius:3px;';
      appendBtn.textContent = T.launchOptionsAppend;
      var replaceBtn = document.createElement('span');
      replaceBtn.style.cssText = 'padding:3px 8px;font-size:10px;color:#f87171;cursor:pointer;background:rgba(248,113,113,0.1);border-radius:3px;';
      replaceBtn.textContent = T.launchOptionsReplace;
      var cancelBtn = document.createElement('span');
      cancelBtn.style.cssText = 'padding:3px 8px;font-size:10px;color:#aaa;cursor:pointer;background:rgba(255,255,255,0.06);border-radius:3px;';
      cancelBtn.textContent = T.cancel;
      actions.appendChild(appendBtn);
      actions.appendChild(replaceBtn);
      actions.appendChild(cancelBtn);
      container.textContent = '';
      container.appendChild(label);
      container.appendChild(preview);
      container.appendChild(actions);
      appendBtn.onclick = function() {
        try {
          var sa = getSteamApps();
          if (!sa || !sa.Apps || !sa.Apps.SetAppLaunchOptions) return;
          var merged = current.indexOf(optText) >= 0 ? current : current + ' ' + optText;
          sa.Apps.SetAppLaunchOptions(gameAppId, merged);
          container.style.display = 'none';
          applyBtn.textContent = T.applied;
          applyBtn.style.color = '#4ade80';
          setTimeout(function() { applyBtn.textContent = T.apply; applyBtn.style.color = '#7dd3fc'; }, 2000);
        } catch(e) {}
      };
      replaceBtn.onclick = function() {
        try {
          var sa = getSteamApps();
          if (!sa || !sa.Apps || !sa.Apps.SetAppLaunchOptions) return;
          sa.Apps.SetAppLaunchOptions(gameAppId, optText);
          container.style.display = 'none';
          applyBtn.textContent = T.applied;
          applyBtn.style.color = '#4ade80';
          setTimeout(function() { applyBtn.textContent = T.apply; applyBtn.style.color = '#7dd3fc'; }, 2000);
        } catch(e) {}
      };
      cancelBtn.onclick = function() {
        container.style.display = 'none';
      };
    }
  `
}

// Where the badge sits on the store page. 'bc' is bottom middle.
const STORE_POSITION_CSS: Record<StoreBadgePosition, string> = {
  tl: 'top: 20px; left: 20px;',
  tm: 'top: 20px; left: 50%; transform: translateX(-50%);',
  tr: 'top: 20px; right: 20px;',
  bl: 'bottom: 20px; left: 20px;',
  bc: 'bottom: 20px; left: 50%; transform: translateX(-50%);',
  br: 'bottom: 20px; right: 20px;'
}

// Matches the regular, small and minimalist sizes of the library badge
const STORE_SIZE_STYLES: Record<
  StoreBadgeSize,
  {
    badgeCss: string
    iconPx: number
    labelCss: string | null
    infoPadding: string
    infoIconPx: number
  }
> = {
  regular: {
    badgeCss: 'flex-direction: row; padding: 6px 18px;',
    iconPx: 28,
    labelCss:
      'margin-left: 10px; font-size: 24px; line-height: 24px; white-space: nowrap;',
    infoPadding: '6px 10px',
    infoIconPx: 28
  },
  small: {
    badgeCss: 'flex-direction: column; padding: 6px 8px;',
    iconPx: 20,
    labelCss: 'font-size: 12px; line-height: 12px; white-space: nowrap;',
    infoPadding: '6px 8px',
    infoIconPx: 20
  },
  minimalist: {
    badgeCss: 'flex-direction: row; padding: 6px;',
    iconPx: 20,
    labelCss: null,
    infoPadding: '6px',
    infoIconPx: 20
  }
}

// Builds the badge look from the settings. Size, position, rounded corners and
// the analysis button follow the same settings the library badge uses.
function buildStoreBadgeStyle(
  payload: StoreOverlayPayload,
  settings: Settings
): StoreBadgeStyle {
  const size: StoreBadgeSize = settings.storeBadgeSize || 'regular'
  const position: StoreBadgePosition = settings.storeBadgePosition || 'bc'
  const sizeStyle = STORE_SIZE_STYLES[size] || STORE_SIZE_STYLES.regular
  const positionCss = STORE_POSITION_CSS[position] || STORE_POSITION_CSS.bc
  const radius = settings.roundedCorners === true ? '8px' : '0'
  const icon = `<span style="font-size: ${sizeStyle.iconPx}px; line-height: ${sizeStyle.iconPx}px;">⚛️</span>`
  const label = sizeStyle.labelCss
    ? `<span style="${sizeStyle.labelCss}">${payload.tierLabel}</span>`
    : ''
  return {
    wrapperCss: `position: fixed; ${positionCss} z-index: 999999; display: flex; align-items: center; gap: 8px;`,
    badgeCss: `background: ${payload.tierColor.bg}; ${sizeStyle.badgeCss} border-radius: ${radius}; color: ${payload.tierColor.text}; cursor: pointer; display: flex; align-items: center; width: max-content; height: max-content; ${payload.trendBorderCss}`,
    badgeHtml: icon + label,
    infoBtnCss: `background: ${payload.infoBtnColor.bg}; padding: ${sizeStyle.infoPadding}; border-radius: ${radius}; color: ${payload.infoBtnColor.text}; cursor: pointer; display: flex; align-items: center; justify-content: center;`,
    infoIconPx: sizeStyle.infoIconPx,
    showInfoButton: settings.showAnalysisButton !== false
  }
}

function buildOverlayUiCode(
  payload: StoreOverlayPayload,
  style: StoreBadgeStyle
): string {
  return `
    const wrapper = document.createElement('div');
    wrapper.id = 'protondb-store-badge';
    wrapper.style.cssText = ${JSON.stringify(style.wrapperCss)};

    const badge = document.createElement('div');
    badge.style.cssText = ${JSON.stringify(style.badgeCss)};
    badge.innerHTML = ${JSON.stringify(style.badgeHtml)};
    badge.title = ${JSON.stringify('ProtonDB: ' + payload.tierLabel)};
    badge.onclick = function() { window.open('https://www.protondb.com/app/${payload.appId}', '_blank'); };
    wrapper.appendChild(badge);

    if (analysisData && ${style.showInfoButton}) {
      const infoBtn = document.createElement('div');
      infoBtn.id = 'protondb-store-info-btn';
      infoBtn.style.cssText = ${JSON.stringify(style.infoBtnCss)};
      infoBtn.innerHTML = '<svg viewBox="0 0 512 512" width="${style.infoIconPx}" height="${style.infoIconPx}" fill="currentColor"><path d="M32 32v432a16 16 0 0 0 16 16h432" stroke="currentColor" stroke-width="32" fill="none" stroke-linecap="round"/><rect x="96" y="224" width="80" height="192" rx="8"/><rect x="224" y="128" width="80" height="288" rx="8"/><rect x="352" y="64" width="80" height="352" rx="8"/></svg>';
      infoBtn.title = T.showAnalysis;
      infoBtn.onclick = function(e) {
        e.stopPropagation();
        var overlay = document.getElementById('protondb-store-analysis-overlay');
        if (overlay) { overlay.remove(); return; }
        var ov = document.createElement('div');
        ov.id = 'protondb-store-analysis-overlay';
        ov.style.cssText = 'position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 9999999; background: #1a1d23; border-radius: 8px; padding: 20px; min-width: 520px; max-width: 90vw; width: 600px; max-height: 80vh; overflow-y: auto; box-shadow: 0 8px 32px rgba(0,0,0,0.6); color: #e0e0e0; outline: none;';
        var tabBtnStyle = 'flex:1;padding:8px 0;text-align:center;font-size:13px;font-weight:bold;cursor:pointer;border:none;border-radius:0;background:transparent;';
        var activeTabStyle = tabBtnStyle + 'color:#fff;border-bottom:2px solid #7ab3f0;background:rgba(255,255,255,0.1);';
        var inactiveTabStyle = tabBtnStyle + 'color:#888;border-bottom:2px solid transparent;';
        var header = '<div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:12px;"><h3 style="margin:0;color:#fff;font-size:16px;font-weight:bold;">' + esc(T.analysisTitle) + '</h3><a href="https://protondb.schelstraete.org" target="_blank" style="color:#7ab3f0;font-size:11px;text-decoration:none;">protondb.schelstraete.org</a></div>';
        var tabs = '<div style="display:flex;margin-bottom:8px;"><button id="pdb-tab-details" style="' + activeTabStyle + '">' + esc(T.tabDetails) + '</button><button id="pdb-tab-reports" style="' + inactiveTabStyle + '">' + esc(T.tabReports) + '</button><button id="pdb-tab-versions" style="' + inactiveTabStyle + '">' + esc(T.tabVersions) + '</button><button id="pdb-tab-settings" style="' + inactiveTabStyle + '">' + esc(T.tabSettings) + '</button></div>';
        var detailsContent = '<div id="pdb-panel-details">' + buildAnalysisTable(analysisData) + '</div>';
        var reportsContent = '<div id="pdb-panel-reports" style="display:none;"></div>';
        var versionsContent = '<div id="pdb-panel-versions" style="display:none;"></div>';
        var settingsContent = '<div id="pdb-panel-settings" style="display:none;"></div>';
        ov.innerHTML = header + tabs + detailsContent + reportsContent + versionsContent + settingsContent;
        var closeBtnDiv = document.createElement('div');
        closeBtnDiv.style.cssText = 'margin-top:14px;display:flex;justify-content:flex-end;';
        var closeBtnEl = document.createElement('button');
        closeBtnEl.textContent = T.close;
        closeBtnEl.style.cssText = 'background:rgb(100,120,150);color:#fff;border:none;border-radius:6px;padding:10px 28px;cursor:pointer;font-size:16px;min-height:44px;';
        closeBtnEl.addEventListener('click', function(evt) { evt.stopPropagation(); evt.preventDefault(); ov.remove(); }, true);
        closeBtnDiv.appendChild(closeBtnEl);
        ov.appendChild(closeBtnDiv);
        document.body.appendChild(ov);
        ov.addEventListener('click', function(evt) { evt.stopPropagation(); });
        function switchTab(active) {
          var panels = ['details', 'reports', 'versions', 'settings'];
          panels.forEach(function(p) {
            var panel = document.getElementById('pdb-panel-' + p);
            var tab = document.getElementById('pdb-tab-' + p);
            if (panel) panel.style.display = p === active ? '' : 'none';
            if (tab) tab.style.cssText = p === active ? activeTabStyle : inactiveTabStyle;
          });
        }
        function lazyLoadReports() {
          var panel = document.getElementById('pdb-panel-reports');
          if (!panel) return;
          var html = '';
          if (historyMonths) {
            html += '<div style="font-size:12px;color:#888;margin-bottom:8px;text-align:center;">' + esc(fmt(T.chartLast5Years, { gameName: gameName })) + '</div>';
            html += buildChartSvg(historyMonths);
            html += '<div style="border-top:1px solid rgba(255,255,255,0.08);margin:12px 0 8px;"></div>';
          }
          if (recentReports === null) {
            html += '<p style="color:#888;text-align:center;padding:20px 0;">' + esc(T.noRecentReports) + '</p>';
          } else {
            html += buildReportsHtml(recentReports);
          }
          panel.innerHTML = html;
          var moreBtn = document.getElementById('pdb-reports-more');
          if (moreBtn) {
            moreBtn.onclick = function() {
              reportsVisible += reportsPageSize;
              renderReportsPage(recentReports);
            };
          }
        }
        function lazyLoadVersions() {
          var panel = document.getElementById('pdb-panel-versions');
          if (!panel) return;
          if (protonVersions === null) {
            panel.textContent = T.noVersionData;
            panel.style.cssText += 'color:#888;text-align:center;padding:40px 0;';
            return;
          }
          panel.innerHTML = buildVersionsHtml(protonVersions, versionsData ? versionsData.total_reports : 0);
        }
        function lazyLoadSettings() {
          var panel = document.getElementById('pdb-panel-settings');
          if (!panel) return;
          if (settingsOptions === null) {
            panel.textContent = T.settingsTabEmpty;
            panel.style.cssText += 'color:#888;text-align:center;padding:40px 0;';
            return;
          }
          panel.innerHTML = buildSettingsHtml(settingsOptions, settingsTips);
          wireSettingsCopyButtons(settingsOptions);
          wireSettingsApplyButtons(settingsOptions);
        }
        document.getElementById('pdb-tab-details').onclick = function() { switchTab('details'); };
        document.getElementById('pdb-tab-reports').onclick = function() { switchTab('reports'); lazyLoadReports(); };
        document.getElementById('pdb-tab-versions').onclick = function() { switchTab('versions'); lazyLoadVersions(); };
        document.getElementById('pdb-tab-settings').onclick = function() { switchTab('settings'); lazyLoadSettings(); };
      };
      wrapper.appendChild(infoBtn);
    }

    document.body.appendChild(wrapper);
  `
}

function buildStoreOverlayScript(
  payload: StoreOverlayPayload,
  style: StoreBadgeStyle
): string {
  return `
    (function() {
      const existing = document.getElementById('protondb-store-badge');
      if (existing) existing.remove();
      const existingOverlay = document.getElementById('protondb-store-analysis-overlay');
      if (existingOverlay) existingOverlay.remove();
${buildOverlayPreambleCode(payload)}
${buildOverlayAnalysisHelpersCode(payload.appId)}
${buildOverlayUiCode(payload, style)}
    })();
  `
}

function isStoreSocketReady(): boolean {
  return (
    !!storeWebSocket && storeWebSocket.readyState === WebSocket.OPEN && wsReady
  )
}

// Draw the badge from already fetched data, using the current settings
function renderStoreBadge(payload: StoreOverlayPayload) {
  if (!storeWebSocket || !isStoreSocketReady()) {
    return
  }
  const style = buildStoreBadgeStyle(payload, SettingsContext.value)
  storeWebSocket.send(
    JSON.stringify({
      id: messageId++,
      method: 'Runtime.evaluate',
      params: { expression: buildStoreOverlayScript(payload, style) }
    })
  )
}

// Called when a store setting changes, so the badge on screen updates
// without having to leave the page
function refreshStoreBadge() {
  if (!SettingsContext.value.enableStoreBadge) {
    removeBadgeFromStore()
    return
  }
  const appId = storeAppId$.value
  if (!appId) {
    return
  }
  if (lastStorePayload?.appId === appId) {
    renderStoreBadge(lastStorePayload)
  } else {
    injectBadgeIntoStore(appId)
  }
}

// Inject badge into store page via WebSocket debugger
async function injectBadgeIntoStore(appId: string) {
  // Check if store badge is enabled in settings
  if (!SettingsContext.value.enableStoreBadge) {
    return
  }

  if (!isStoreSocketReady()) {
    return
  }

  // Fetch ProtonDB tier and gateway data in parallel so the injected page script
  // never has to make authenticated cross-origin requests.
  let tier = 'pending'
  let tierLabel = translate('noReport')
  let trendBorderCss = ''

  const [
    tierResult,
    analysisResult,
    historyResult,
    recentReportsResult,
    versionsResult,
    settingsResult
  ] = await Promise.allSettled([
    fetchWithTimeout(
      fetchNoCors(
        `https://www.protondb.com/api/v1/reports/summaries/${appId}.json`
      )
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null),
    fetchGatewayJson(
      `${GATEWAY_BASE_URL}/api/v1/analysis/${appId}?user_gpu_vendor=amd&user_proton_version=10`
    ),
    fetchGatewayJson(`${GATEWAY_BASE_URL}/api/v1/reports/history/${appId}`),
    fetchGatewayJson(
      `${GATEWAY_BASE_URL}/api/v1/reports/recent/${appId}?limit=20`
    ),
    fetchGatewayJson(`${GATEWAY_BASE_URL}/api/v1/reports/versions/${appId}`),
    fetchGatewayJson(`${GATEWAY_BASE_URL}/api/v1/reports/settings/${appId}`)
  ])

  if (tierResult.status === 'fulfilled' && tierResult.value?.tier) {
    tier = tierResult.value.tier
    const tierKey = `tier${tier}` as TranslationKey
    const translatedTier = translate(tierKey)
    tierLabel =
      translatedTier !== tierKey ? translatedTier : tier.toUpperCase()
  }

  if (analysisResult.status === 'fulfilled' && analysisResult.value?.trend) {
    const direction = analysisResult.value.trend.direction
    if (direction === 'improving') {
      trendBorderCss =
        'border: 2px solid #4ade80; box-shadow: 0 0 6px #4ade8055;'
    } else if (direction === 'declining') {
      trendBorderCss =
        'border: 2px solid #f87171; box-shadow: 0 0 6px #f8717155;'
    }
  }

  // Get tier colors
  const tierColor = TIER_COLORS[tier] || TIER_COLORS.pending

  // Info button color based on working status (matches library badge)
  const workingStatus =
    analysisResult.status === 'fulfilled'
      ? analysisResult.value?.working_status?.status
      : undefined
  const infoBtnColor =
    workingStatus === 'working'
      ? { bg: 'rgb(74, 194, 100)', text: '#000000' }
      : workingStatus === 'not_working'
        ? { bg: 'rgb(200, 30, 30)', text: '#000000' }
        : { bg: 'rgb(166, 166, 166)', text: '#000000' }

  // Build analysis data for overlay (JSON-safe)
  const analysisData = serializeForScript(
    analysisResult.status === 'fulfilled' ? analysisResult.value : null
  )
  const historyData = serializeForScript(
    historyResult.status === 'fulfilled' ? historyResult.value : null
  )
  const recentReportsData = serializeForScript(
    recentReportsResult.status === 'fulfilled'
      ? recentReportsResult.value
      : null
  )
  const versionsData = serializeForScript(
    versionsResult.status === 'fulfilled' ? versionsResult.value : null
  )
  const settingsData = serializeForScript(
    settingsResult.status === 'fulfilled' ? settingsResult.value : null
  )

  // The user may have moved to another game, left the store or turned the
  // badge off while the requests were running
  if (
    storeAppId$.value !== appId ||
    !SettingsContext.value.enableStoreBadge ||
    !isStoreSocketReady()
  ) {
    return
  }

  lastStorePayload = {
    appId,
    tierLabel,
    tierColor,
    trendBorderCss,
    infoBtnColor,
    analysisData,
    historyData,
    recentReportsData,
    versionsData,
    settingsData
  }
  renderStoreBadge(lastStorePayload)
}

// Remove badge from store page
function removeBadgeFromStore() {
  if (!storeWebSocket || storeWebSocket.readyState !== WebSocket.OPEN) {
    return
  }

  const removeScript = `
    (function() {
      const badge = document.getElementById('protondb-store-badge');
      if (badge) badge.remove();
      const overlay = document.getElementById('protondb-store-analysis-overlay');
      if (overlay) overlay.remove();
    })();
  `

  storeWebSocket.send(
    JSON.stringify({
      id: messageId++,
      method: 'Runtime.evaluate',
      params: { expression: removeScript }
    })
  )
}

// Extract app ID from Steam store URL - only from app pages
function extractAppIdFromUrl(url: string): string {
  // Only match URLs that are specifically app pages
  if (!url.includes('https://store.steampowered.com/app/')) {
    return ''
  }
  const match = url.match(/\/app\/([\d]+)\/?/)
  return match?.[1] ?? ''
}

// Update the app ID from URL
function updateAppIdFromUrl(url: string) {
  const appId = extractAppIdFromUrl(url)
  if (storeAppId$.value !== appId) {
    storeAppId$.next(appId)

    // Inject or remove badge based on app ID
    if (appId) {
      injectBadgeIntoStore(appId)
    } else {
      removeBadgeFromStore()
    }
  }
}

// Wait longer after each failed attempt, so a debugger port that is slow to
// come up still gets picked up instead of using every try in three seconds
function storeRetryDelay(retriesLeft: number): number {
  const attempt = STORE_CONNECT_RETRIES - retriesLeft
  return Math.min(1000 * 2 ** attempt, 4000)
}

// Connect to Chrome WebSocket debugger to listen for store navigation
async function connectToStoreDebugger(
  visit: number,
  retries = STORE_CONNECT_RETRIES
): Promise<void> {
  if (retries <= 0 || visit !== storeVisit || !isStoreMounted) {
    return
  }

  try {
    // Fetch available browser tabs from debugger port
    const response = await fetchNoCors('http://localhost:8080/json')
    const tabs: Tab[] = await response.json()

    // The user may have left the store while we were waiting
    if (visit !== storeVisit || !isStoreMounted) {
      return
    }

    // Find the Steam store tab
    const storeTab = tabs.find((tab) =>
      tab.url.includes('store.steampowered.com')
    )

    if (!storeTab) {
      // Store tab not found, retry after delay
      setTimeout(
        () => connectToStoreDebugger(visit, retries - 1),
        storeRetryDelay(retries - 1)
      )
      return
    }

    // Initial app ID from current URL
    updateAppIdFromUrl(storeTab.url)

    // Connect to WebSocket debugger
    storeWebSocket = new WebSocket(storeTab.webSocketDebuggerUrl)
    let opened = false
    let urlRequestId = 0

    storeWebSocket.onopen = (event) => {
      opened = true
      const ws = event.target as WebSocket
      // Enable page events to receive navigation notifications
      ws.send(JSON.stringify({ id: messageId++, method: 'Page.enable' }))
      // Enable runtime for script injection
      ws.send(JSON.stringify({ id: messageId++, method: 'Runtime.enable' }))

      // Mark WebSocket as ready after a short delay for Runtime to initialize
      setTimeout(() => {
        if (visit !== storeVisit) return
        wsReady = true
        // Steam may have moved the store to another page (e.g. its home page)
        // before we started listening, so ask the page where it is now
        urlRequestId = messageId++
        ws.send(
          JSON.stringify({
            id: urlRequestId,
            method: 'Runtime.evaluate',
            params: { expression: 'location.href', returnByValue: true }
          })
        )

        // The page does not always answer. Fall back to the URL the tab list
        // gave us, so the badge still shows up.
        setTimeout(() => {
          if (visit !== storeVisit || urlRequestId === 0) return
          urlRequestId = 0
          const appId = storeAppId$.value
          if (appId) {
            injectBadgeIntoStore(appId)
          }
        }, 1000)
      }, 300)
    }

    storeWebSocket.onmessage = (event) => {
      if (visit !== storeVisit) return

      try {
        const data = JSON.parse(event.data)
        // The page's current URL, asked for once the connection was ready
        const url = data.id === urlRequestId && data.result?.result?.value
        if (typeof url === 'string') {
          // Answered, so the fallback timer has nothing left to do
          urlRequestId = 0
          const appId = extractAppIdFromUrl(url)
          if (appId && appId === storeAppId$.value) {
            // Still on the page we connected to: draw its badge
            injectBadgeIntoStore(appId)
          } else {
            // The page changed: draw or remove the badge to match
            updateAppIdFromUrl(url)
          }
          return
        }
        // Listen for frame navigation events
        if (data.method === 'Page.frameNavigated' && data.params?.frame?.url) {
          // Delay injection to let the page load
          setTimeout(() => {
            updateAppIdFromUrl(data.params.frame.url)
          }, 500)
        }
      } catch (e) {
        // Silently ignore parse errors
      }
    }

    // No onerror handler: a failed socket always closes too, and onclose
    // handles reconnecting
    storeWebSocket.onclose = () => {
      // Closed because the user left the store
      if (visit !== storeVisit) return
      storeWebSocket = null
      wsReady = false
      // Reconnect if still mounted. A connection that worked gets a fresh
      // set of retries; one that never opened uses one up.
      const next = opened ? STORE_CONNECT_RETRIES : retries - 1
      setTimeout(
        () => connectToStoreDebugger(visit, next),
        storeRetryDelay(next)
      )
    }
  } catch (e) {
    if (isStoreMounted) {
      setTimeout(
        () => connectToStoreDebugger(visit, retries - 1),
        storeRetryDelay(retries - 1)
      )
    }
  }
}

// Disconnect from WebSocket debugger
function disconnectStoreDebugger() {
  // Remove badge before disconnecting
  removeBadgeFromStore()

  isStoreMounted = false
  storeVisit++
  wsReady = false
  lastStorePayload = null
  storeAppId$.next('')

  if (storeWebSocket) {
    storeWebSocket.close()
    storeWebSocket = null
  }
}

// Handle location changes in Steam's router
function handleLocationChange(pathname: string) {
  if (pathname === '/steamweb') {
    // User entered the store view. Steam can report this several times per
    // visit, so only connect the first time.
    if (!isStoreMounted) {
      isStoreMounted = true
      connectToStoreDebugger(storeVisit)
    }
  } else if (isStoreMounted) {
    // User left the store view
    disconnectStoreDebugger()
  }
}

// Initialize store patching
export function initStorePatch(): () => void {
  let historyTimer: ReturnType<typeof setInterval> | null = null

  function attachToHistory(): boolean {
    const History = getSteamHistory()
    if (!History) return false

    // Check initial location
    handleLocationChange(History.location?.pathname || '')

    // Listen for route changes
    historyUnlisten = History.listen((info: { pathname: string }) => {
      handleLocationChange(info.pathname)
    })
    return true
  }

  // In desktop mode there is no Big Picture window yet, so keep looking for it
  if (!attachToHistory()) {
    console.warn('[ProtonDB Store] Steam history not found yet, will retry')
    historyTimer = setInterval(() => {
      if (!attachToHistory()) return
      if (historyTimer) clearInterval(historyTimer)
      historyTimer = null
    }, HISTORY_RETRY_MS)
  }

  // Redraw the badge when a store setting changes
  let previous = SettingsContext.value
  const settingsSub = SettingsContext.subscribe((current) => {
    const changed =
      current.enableStoreBadge !== previous.enableStoreBadge ||
      current.storeBadgeSize !== previous.storeBadgeSize ||
      current.storeBadgePosition !== previous.storeBadgePosition ||
      current.roundedCorners !== previous.roundedCorners ||
      current.showAnalysisButton !== previous.showAnalysisButton
    previous = current
    if (changed && isStoreMounted) {
      refreshStoreBadge()
    }
  })

  // Return cleanup function
  return () => {
    settingsSub.unsubscribe()
    if (historyTimer) {
      clearInterval(historyTimer)
      historyTimer = null
    }
    if (historyUnlisten) {
      historyUnlisten()
      historyUnlisten = null
    }
    disconnectStoreDebugger()
  }
}
