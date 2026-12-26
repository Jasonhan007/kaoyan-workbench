/* ══════════════════════════════════════════════════════════
   考研工作台 · 逻辑层
   数据全部存于 LocalStorage: ky_workbench_v1
   ══════════════════════════════════════════════════════════ */
(function () {
'use strict';

/* ── 常量 ─────────────────────────────────────────────── */
var STORE_KEY = 'ky_workbench_v1';

var SUBJECTS = [
  { key: 'politics', name: '政治', short: '政', color: '#E07B00', max: 100 },
  { key: 'english',  name: '英语', short: '英', color: '#E5484D', max: 100 },
  { key: 'math',     name: '数学', short: '数', color: '#0A84FF', max: 150 },
  // key 沿用 cs408 以兼容历史成绩数据，显示名按专业课展示
  { key: 'cs408',    name: '专业课', short: '专', color: '#1FA84A', max: 150 }
];
var SUBJECT_MAP = {};
SUBJECTS.forEach(function (s) { SUBJECT_MAP[s.key] = s; });

/* ── 题型模板：按「答对题数」或「直接得分」折算单科总分 ──
   count 模式：填答对题数，得分 = 题数 × 每题分；score 模式：直接填该题型得分。
   模板分数之和必须等于该科满分（政治/英语 100，数学/专业课 150）。 */
var QUESTION_TYPES = {
  politics: [
    { key: 'single',   name: '单选题', mode: 'count', count: 16, per: 1 },
    { key: 'multi',    name: '多选题', mode: 'count', count: 17, per: 2 },
    { key: 'analysis', name: '分析题', mode: 'score', max: 50 }
  ],
  english: [
    { key: 'cloze',   name: '完形填空', mode: 'count', count: 20, per: 0.5 },
    { key: 'reading', name: '阅读理解', mode: 'count', count: 20, per: 2 },
    { key: 'newtype', name: '新题型',   mode: 'count', count: 5,  per: 2 },
    { key: 'trans',   name: '翻译',     mode: 'score', max: 15 },
    { key: 'writing', name: '写作',     mode: 'score', max: 25 }
  ],
  math: [
    { key: 'choice',   name: '选择题', mode: 'count', count: 10, per: 5 },
    { key: 'blank',    name: '填空题', mode: 'count', count: 6,  per: 5 },
    { key: 'solution', name: '解答题', mode: 'score', max: 70 }
  ],
  cs408: [
    { key: 'choice',        name: '选择题',     mode: 'count', count: 40, per: 2 },
    { key: 'comprehensive', name: '综合应用题', mode: 'score', max: 70 }
  ]
};
function questionTypes(key) { return QUESTION_TYPES[key] || []; }
function partsMax(key) {
  var sum = 0;
  questionTypes(key).forEach(function (q) {
    sum += q.mode === 'count' ? q.count * q.per : q.max;
  });
  return Math.round(sum * 10) / 10;
}
/* 归一化题型输入（用于备份导入：越界值钳制到合法范围） */
function normParts(key, raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  var out = {}, any = false;
  questionTypes(key).forEach(function (q) {
    if (!Object.prototype.hasOwnProperty.call(raw, q.key)) return;
    var v = num(raw[q.key]);
    if (v === null) return;
    v = q.mode === 'count' ? clamp(Math.round(v), 0, q.count) : Math.round(clamp(v, 0, q.max) * 10) / 10;
    out[q.key] = v;
    any = true;
  });
  return any ? out : null;
}
/* 校验题型输入并算总分：空白题型不计入 parts，越界/非整数返回错误 */
function readParts(key, raw) {
  var parts = {}, total = 0, err = null, filled = 0;
  questionTypes(key).forEach(function (q) {
    var v = num(raw ? raw[q.key] : null);
    if (v === null) return;
    filled++;
    if (q.mode === 'count') {
      if (Math.round(v) !== v) { err = err || (q.name + '要填整数题数'); return; }
      if (v < 0 || v > q.count) { err = err || (q.name + '题数需在 0–' + q.count + ' 之间'); return; }
      parts[q.key] = v;
      total += v * q.per;
    } else {
      if (v < 0 || v > q.max) { err = err || (q.name + '得分需在 0–' + q.max + ' 之间'); return; }
      parts[q.key] = Math.round(v * 10) / 10;
      total += v;
    }
  });
  if (!err && !filled) err = '请至少填写一个题型';
  return { ok: !err, error: err, parts: parts, total: Math.round(total * 10) / 10 };
}
/* 展示用：把题型输入折算成总分与逐项文案（越界值钳制，不报错） */
function partsStat(key, raw) {
  var total = 0, items = [];
  questionTypes(key).forEach(function (q) {
    var v = num(raw ? raw[q.key] : null), got = 0, txt = '—';
    if (v !== null) {
      if (q.mode === 'count') {
        v = clamp(Math.round(v), 0, q.count);
        got = v * q.per;
        txt = v + '/' + q.count;
      } else {
        v = clamp(v, 0, q.max);
        got = v;
        txt = v + '/' + q.max;
      }
    }
    total += got;
    items.push({ q: q, v: v, got: Math.round(got * 10) / 10, txt: txt });
  });
  return { total: Math.round(total * 10) / 10, items: items };
}

var DEFAULT_SETTINGS = {
  school: '杭州电子科技大学',
  major: '11408',
  // examDate 保留给旧版本备份做兼容，始终与 examStart 同步
  examDate: '2027-12-18',
  examStart: '2027-12-18',
  examEnd: '2027-12-19',
  // 查分日官方尚未公布：这里只是预留的预估日（考试后约两个月），页面全程标注「预估/待官宣」
  scoreDate: '2028-02-22',
  // true = 官方尚未官宣，页面显示「预估/待官宣」；用户勾选“已官宣”后变为 false
  examPending: true,
  scorePending: true,
  targets: { politics: 65, english: 65, math: 100, cs408: 125 },
  // 可编辑的参考线（总分口径）：复试线 / 录取均分；填 0 表示不显示
  refs: { retest: 325, admit: 355 }
};
var PENDING_TAG = '预估/待官宣';
var REF_STYLE = {
  retest: { name: '复试线', color: '#8B5CF6', text: '#6D4AE0' },
  admit: { name: '录取均分', color: '#0EA5A4', text: '#0B8685' }
};
var TARGET_STYLE = { name: '个人目标', color: '#E07B00', text: '#B25A00' };
function refLines() {
  var refs = state.settings.refs || {};
  var out = [];
  Object.keys(REF_STYLE).forEach(function (k) {
    var v = num(refs[k]);
    if (v !== null && v > 0) out.push({ key: k, name: REF_STYLE[k].name, value: v, color: REF_STYLE[k].color, text: REF_STYLE[k].text });
  });
  return out;
}
function pendingTagHTML() { return '<span class="pending-tag">' + PENDING_TAG + '</span>'; }
var MAX_TODOS = 5; // 每天最多事项数
var MAX_MILESTONES = 40; // 重要日程最多条数
var MAX_MILESTONE_TITLE = 24;
var MAX_MILESTONE_NOTE = 80;
/* 常用考研节点：只用作名称快捷填入，日期由用户按官方通知自行填写 */
var MILESTONE_TPL = ['考研报名', '网上确认', '准考证打印', '初试', '成绩查询', '复试', '调剂'];
/* 考前最小清单（仅考前 2 天展示，勾选状态轻量持久化） */
var EXAM_PREP = [
  { id: 'admit',      text: '准考证：打印好，或保存好电子版' },
  { id: 'idcard',     text: '身份证：和准考证放在一起' },
  { id: 'stationery', text: '文具：黑色签字笔、2B 铅笔、橡皮' },
  { id: 'route',      text: '考场：确认考点地址、路线和出发时间' },
  { id: 'rules',      text: '按准考证核对可携带物品与考场规则' },
  { id: 'rest',       text: '作息：定好闹钟，今晚早点休息' }
];

/* ── 日期工具 ─────────────────────────────────────────── */
function pad(n) { return (n < 10 ? '0' : '') + n; }
function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function today() { return keyOf(new Date()); }
function parseKey(k) {
  var p = String(k).split('-');
  return new Date(+p[0], +p[1] - 1, +p[2]);
}
function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
function dayDiff(a, b) { // b - a 的整天数
  var x = parseKey(a), y = parseKey(b);
  x.setHours(0, 0, 0, 0); y.setHours(0, 0, 0, 0);
  return Math.round((y - x) / 86400000);
}
var WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function fmtMD(k) { var d = parseKey(k); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }
function fmtMDW(k) { var d = parseKey(k); return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WD[d.getDay()]; }
function fmtShort(k) { var d = parseKey(k); return (d.getMonth() + 1) + '/' + d.getDate(); }
function fmtDot(k) { var d = parseKey(k); return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate()); }
function fmtDotRange(a, b) {
  if (a === b) return fmtDot(a);
  var da = parseKey(a), db = parseKey(b);
  return da.getFullYear() === db.getFullYear()
    ? fmtDot(a) + '–' + pad(db.getMonth() + 1) + '.' + pad(db.getDate())
    : fmtDot(a) + '–' + fmtDot(b);
}
function fmtMDText(k) { var d = parseKey(k); return d.getMonth() + 1 + '月' + d.getDate() + '日'; }
function fmtDateTime(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function nowStamp() {
  var d = new Date();
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
}
/* 严格校验 YYYY-MM-DD 且为真实存在的日期 */
function validDateKey(k) {
  if (typeof k !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return false;
  var d = parseKey(k);
  return !isNaN(d.getTime()) && keyOf(d) === k;
}

function num(v) {
  if (v === null || v === undefined || v === '') return null;
  var n = Number(v);
  if (!isFinite(n)) return null;
  return Math.round(n * 10) / 10;
}
/* 有效成绩：必须是数字，且在 0 ~ 该科满分之间；越界/负数视为无效，不参与统计 */
function scoreOf(key, v) {
  var n = num(v);
  if (n === null || !SUBJECT_MAP[key]) return null;
  return n >= 0 && n <= SUBJECT_MAP[key].max ? n : null;
}
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

/* ── 示例数据（虚构；仅在用户主动选择「先看看示例」后写入，可随时清空） ── */
function seed() {
  var t = new Date();
  function back(n) { return keyOf(addDays(t, -n)); }
  var st = {
    v: STATE_VERSION,
    demo: true,
    prepChecks: {},
    finalResult: null,
    lastExportAt: '',
    milestones: [
      { id: uid(), title: '网上确认', date: keyOf(addDays(t, 20)), note: '示例：按报考点要求上传材料' },
      { id: uid(), title: '准考证打印', date: keyOf(addDays(t, 80)), note: '示例：考前下载并打印' },
      { id: uid(), title: '成绩查询', date: keyOf(addDays(t, 150)), note: '示例：以官方通知为准' }
    ],
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    records: [
      { id: uid(), date: back(100), type: 'single', subject: 'math', score: 88 },
      { id: uid(), date: back(88),  type: 'full', politics: 55, english: 55, math: 96, cs408: 90 },
      { id: uid(), date: back(72),  type: 'single', subject: 'english', score: 58 },
      { id: uid(), date: back(58),  type: 'single', subject: 'cs408', score: 86 },
      { id: uid(), date: back(51),  type: 'full', politics: 58, english: 60, math: 106, cs408: 98, year: 2024, note: '第一次完整模考' },
      { id: uid(), date: back(37),  type: 'single', subject: 'politics', score: 57 },
      { id: uid(), date: back(30),  type: 'single', subject: 'math', score: 112 },
      { id: uid(), date: back(23),  type: 'single', subject: 'english', score: 61 },
      { id: uid(), date: back(16),  type: 'full', politics: 62, english: 63, math: 112, cs408: 101, year: 2025, note: '数学概率大题全错，时间不够' },
      { id: uid(), date: back(7),   type: 'single', subject: 'cs408', score: 104, year: 2024 },
      { id: uid(), date: back(3),   type: 'single', subject: 'politics', score: 64 }
    ],
    study: {},
    checks: {},
    todos: {}
  };
  // 示例的考试日相对今天，四个阶段都能在示例里看到
  st.settings.examStart = keyOf(addDays(t, 96));
  st.settings.examEnd = keyOf(addDays(t, 97));
  st.settings.examDate = st.settings.examStart;
  // 示例里的查分日也随示例初试日相对变化；日期均为虚构，页面仍标注「预估/待官宣」
  st.settings.scoreDate = keyOf(addDays(t, 161));
  st.todos[today()] = [
    { id: uid(), text: '英语 2016 阅读精读 + 背 1 个 unit', done: false },
    { id: uid(), text: '政治马原第 4 章选择题 30 道', done: false }
  ];
  st.todos[keyOf(addDays(t, 1))] = [
    { id: uid(), text: '专业课计算机网络第 3 章 + 数学级数错题复盘', done: false }
  ];
  st.todos[back(1)] = [{ id: uid(), text: '数学错题复盘：级数与微分方程', done: true }];
  st.todos[back(2)] = [
    { id: uid(), text: '专业课操作系统第二章', done: true },
    { id: uid(), text: '政治马原第 3 章 + 英语长难句 20 句', done: true }
  ];
  st.todos[keyOf(addDays(t, 3))] = [{ id: uid(), text: '阶段模考：数学 + 专业课全真模拟', done: false }];
  return st;
}

/* 事项归一化：兼容旧的单条对象结构，每个日期最多 5 条 */
function normTodos(t) {
  var out = {};
  Object.keys(t || {}).forEach(function (k) {
    var v = t[k], arr = [];
    if (Array.isArray(v)) arr = v;
    else if (v && typeof v === 'object' && v.text) arr = [v];
    arr = arr
      .filter(function (x) { return x && typeof x.text === 'string' && x.text.trim(); })
      .slice(0, MAX_TODOS)
      .map(function (x) { return { id: x.id || uid(), text: x.text.trim(), done: !!x.done }; });
    if (arr.length) out[k] = arr;
  });
  return out;
}

/* 重要日程归一化：兼容缺失/损坏字段，去重 id，按日期升序 */
function normMilestones(v) {
  var out = [], seen = {};
  (Array.isArray(v) ? v : []).forEach(function (x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return;
    var title = typeof x.title === 'string'
      ? x.title.trim().replace(/\s+/g, ' ').slice(0, MAX_MILESTONE_TITLE) : '';
    if (!title || !validDateKey(x.date)) return;
    var id = (typeof x.id === 'string' && x.id && !seen[x.id]) ? x.id : uid();
    seen[id] = true;
    out.push({
      id: id, title: title, date: x.date,
      note: typeof x.note === 'string' ? x.note.trim().slice(0, MAX_MILESTONE_NOTE) : ''
    });
  });
  out.sort(milestoneOrder);
  return out.slice(0, MAX_MILESTONES);
}
function milestoneOrder(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.title < b.title ? -1 : (a.title > b.title ? 1 : 0);
}
function sortedMilestones() {
  return (state && Array.isArray(state.milestones) ? state.milestones : []).slice().sort(milestoneOrder);
}
function upcomingMilestones() {
  var t = today();
  return sortedMilestones().filter(function (m) { return m.date >= t; });
}
function nextMilestone() {
  var up = upcomingMilestones();
  return up.length ? up[0] : null;
}
function milestoneDuplicate(title, date, exceptId) {
  var key = title.toLowerCase() + '\u0000' + date;
  return sortedMilestones().some(function (m) {
    return m.id !== exceptId && (m.title.toLowerCase() + '\u0000' + m.date) === key;
  });
}
function fmtMilestoneDate(dk) {
  var d = parseKey(dk);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WD[d.getDay()];
}

/* ── 持久化 ───────────────────────────────────────────── */
var state = null;
var STATE_VERSION = 8;
/* 显示版本号：每次发布更新时 +0.1（与 index.html 里的静态回退值保持同步） */
var APP_VERSION = '1.0';
var recoveryRaw = null; // 存档损坏时保留原始文本，只读不改写
var SNAPSHOT_KEY = STORE_KEY + '__snapshot';

/* 空档案：不预置任何成绩、事项或打卡 */
function emptyState() {
  return {
    v: STATE_VERSION, demo: false, settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    records: [], study: {}, checks: {}, todos: {}, prepChecks: {}, finalResult: null, lastExportAt: '', milestones: []
  };
}

/* 旧版未改动的示例档案：11 条成绩 + 今天的 3 条示例待办，且没有 demo 标记。
   只有完全吻合才认作示例，并只在迁移时补上 demo:true，避免把真实档案误标成示例。 */
function looksLikeLegacySeed(d) {
  if (!d || d.demo !== undefined || !Array.isArray(d.records) || d.records.length !== 11) return false;
  var marks = ['数学 2019 真题第二遍 + 专业课第 5 章', '英语 2016 阅读精读 + 背 1 个 unit', '政治马原第 4 章选择题 30 道'];
  var todos = d.todos && typeof d.todos === 'object' ? d.todos : {};
  var hasTodo = Object.keys(todos).some(function (k) {
    var arr = todos[k];
    return Array.isArray(arr) && marks.every(function (m) { return arr.some(function (x) { return x && x.text === m; }); });
  });
  if (!hasTodo) return false;
  var sigs = d.records.map(function (r) {
    if (!r || typeof r !== 'object') return '';
    return r.type === 'full'
      ? [r.politics, r.english, r.math, r.cs408].join('/')
      : r.subject + ':' + r.score;
  }).slice().sort();
  var expect = ['math:88', '55/55/96/90', 'english:58', 'cs408:86', '58/60/106/98', 'politics:57', 'math:112', 'english:61', '62/63/112/101', 'cs408:104', 'politics:64'].sort();
  return sigs.join('|') === expect.join('|');
}

function normPrepChecks(v) {
  var out = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    EXAM_PREP.forEach(function (it) { if (v[it.id]) out[it.id] = true; });
  }
  return out;
}
function normFinalResult(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  var out = { at: typeof v.at === 'string' ? v.at : '' };
  for (var i = 0; i < SUBJECTS.length; i++) {
    var sj = SUBJECTS[i], sc = scoreOf(sj.key, v[sj.key]);
    if (sc === null) return null;
    out[sj.key] = sc;
  }
  return out;
}

/* 一次性数据迁移：老存档自动跟上院校/考试科目/考试日期字段的变更 */
function migrate(d) {
  var v = d.v || 1;
  if (v < 2) {
    var st = d.settings || {};
    // 仅在仍是旧默认值时才替换，避免覆盖用户自己改过的院校
    if (st.school === '杭州电子科技大学') st.school = '武汉理工大学';
    if (st.major === '11408') st.major = '数二英二';
    d.v = 2;
  }
  if (v < 3) {
    var s = d.settings || (d.settings = {});
    var legacy = validDateKey(s.examDate) ? s.examDate : DEFAULT_SETTINGS.examStart;
    if (!validDateKey(s.examStart)) s.examStart = legacy;
    if (!validDateKey(s.examEnd) || s.examEnd < s.examStart) {
      s.examEnd = s.examStart === DEFAULT_SETTINGS.examStart ? DEFAULT_SETTINGS.examEnd : s.examStart;
    }
    if (!validDateKey(s.scoreDate) || s.scoreDate < s.examEnd) s.scoreDate = '';
    if (d.demo === undefined && looksLikeLegacySeed(d)) d.demo = true;
    d.v = 3;
  }
  if (v < 4) {
    var s4 = d.settings || (d.settings = {});
    // 仅在仍是旧默认值时替换，避免覆盖用户自己改过的院校与考试日期
    if (s4.school === '武汉理工大学') s4.school = '南京邮电大学';
    if (s4.examStart === '2026-12-19' && s4.examEnd === '2026-12-20') {
      s4.examStart = '2027-12-18';
      s4.examEnd = '2027-12-19';
      s4.examDate = '2027-12-18';
      s4.scoreDate = '';
    }
    // 「目标年薪」功能已移除
    delete s4.salaryGoal;
    d.v = 4;
  }
  if (v < 5) {
    var s5 = d.settings || (d.settings = {});
    // v0.4 曾把默认初试设为 12.18–12.19；v0.5 起默认只有 2027.12.18 一天
    if (s5.examStart === '2027-12-18' && s5.examEnd === '2027-12-19') {
      s5.examEnd = '2027-12-18';
      s5.examDate = s5.examStart;
      if (!validDateKey(s5.scoreDate) || s5.scoreDate < s5.examEnd) s5.scoreDate = '';
    }
    d.v = 5;
  }
  if (v < 6) {
    // v0.6 新增自定义重要日程；旧档案补为空数组，不预置任何虚构日期
    if (!Array.isArray(d.milestones)) d.milestones = [];
    d.v = 6;
  }
  if (v < 7) {
    var s7 = d.settings || (d.settings = {});
    // v0.8 默认目标院校改为杭州电子科技大学、考试科目改为 11408；
    // 仅在仍是旧默认值时替换，避免覆盖用户自己改过的院校与考试科目
    if (s7.school === '南京邮电大学') s7.school = '杭州电子科技大学';
    if (s7.major === '数二英二') s7.major = '11408';
    d.v = 7;
  }
  if (v < 8) {
    var s8 = d.settings || (d.settings = {});
    // v1.0：初试默认恢复为两天（12.18–12.19），仅修正 v0.5–v0.9 的单天默认值
    if (s8.examStart === '2027-12-18' && s8.examEnd === '2027-12-18') {
      s8.examEnd = '2027-12-19';
      s8.examDate = s8.examStart;
    }
    // v1.0：个人目标默认调整为 政65/英65/数100/专125（合计 355）；
    // 只有四科全部仍是 v0.8 旧默认值（65/65/120/105）时才迁移，用户改过任何一科都不动
    var t8 = s8.targets;
    if (t8 && num(t8.politics) === 65 && num(t8.english) === 65 && num(t8.math) === 120 && num(t8.cs408) === 105) {
      s8.targets = Object.assign({}, t8, { math: 100, cs408: 125 });
    }
    // 查分日旧默认是空（或早于新的初试结束日）：补上预留的预估日，仍标注「预估/待官宣」
    if (!validDateKey(s8.scoreDate) || s8.scoreDate < s8.examEnd) s8.scoreDate = DEFAULT_SETTINGS.scoreDate;
    // 参考线只补缺省，不覆盖用户已有值
    if (!s8.refs || typeof s8.refs !== 'object' || Array.isArray(s8.refs)) s8.refs = {};
    if (num(s8.refs.retest) === null) s8.refs.retest = DEFAULT_SETTINGS.refs.retest;
    if (num(s8.refs.admit) === null) s8.refs.admit = DEFAULT_SETTINGS.refs.admit;
    // 旧版本没有官宣状态：统一按“尚未官宣”处理
    if (s8.examPending !== false) s8.examPending = true;
    if (s8.scorePending !== false) s8.scorePending = true;
    d.v = 8;
  }
  return d;
}

/* 校验并补齐一份档案（本机读取与导入共用）；不做日期相对变化，不改成绩值 */
function normalizeState(d) {
  d = migrate(d);
  d.settings = Object.assign({}, DEFAULT_SETTINGS, d.settings || {});
  d.settings.targets = Object.assign({}, DEFAULT_SETTINGS.targets, (d.settings && d.settings.targets) || {});
  SUBJECTS.forEach(function (sj) {
    var v = num(d.settings.targets[sj.key]);
    d.settings.targets[sj.key] = v === null ? 0 : clamp(v, 0, sj.max);
  });
  d.settings.refs = Object.assign({}, DEFAULT_SETTINGS.refs, (d.settings && d.settings.refs) || {});
  Object.keys(REF_STYLE).forEach(function (k) {
    var rv = num(d.settings.refs[k]);
    d.settings.refs[k] = rv === null ? 0 : clamp(rv, 0, 500);
  });
  d.settings.examPending = d.settings.examPending !== false;
  d.settings.scorePending = d.settings.scorePending !== false;
  delete d.settings.startDate;
  delete d.settings.targetTotal;
  delete d.settings.dailyGoalMin;
  delete d.settings.dailySubjectMin;
  delete d.settings.salaryGoal;
  var s = d.settings;
  if (!validDateKey(s.examStart)) s.examStart = validDateKey(s.examDate) ? s.examDate : DEFAULT_SETTINGS.examStart;
  if (!validDateKey(s.examEnd) || s.examEnd < s.examStart) {
    s.examEnd = s.examStart === DEFAULT_SETTINGS.examStart ? DEFAULT_SETTINGS.examEnd : s.examStart;
  }
  if (!validDateKey(s.scoreDate) || s.scoreDate < s.examEnd) s.scoreDate = '';
  s.examDate = s.examStart; // 兼容旧版本字段
  d.demo = d.demo === true;
  d.records = Array.isArray(d.records) ? d.records : [];
  d.study = d.study && typeof d.study === 'object' ? d.study : {};
  d.checks = d.checks && typeof d.checks === 'object' ? d.checks : {};
  d.todos = normTodos(d.todos);
  d.milestones = normMilestones(d.milestones);
  d.prepChecks = normPrepChecks(d.prepChecks);
  d.finalResult = normFinalResult(d.finalResult);
  d.lastExportAt = typeof d.lastExportAt === 'string' ? d.lastExportAt : '';
  d.v = STATE_VERSION;
  return d;
}

/* 读取结果分三种：ok / empty / corrupt；localStorage 不可用时抛出，由 boot 单独处理 */
function loadState() {
  var raw = localStorage.getItem(STORE_KEY);
  if (raw === null || raw === undefined || raw === '') return { status: 'empty' };
  var d;
  try { d = JSON.parse(raw); } catch (e) { return { status: 'corrupt', raw: raw }; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return { status: 'corrupt', raw: raw };
  return { status: 'ok', state: normalizeState(d) };
}
/* 兼容旧调用：有档案读档案，没有则给空档案（不再自动写入示例） */
function load() {
  var res = loadState();
  return res.status === 'ok' ? res.state : emptyState();
}
function save() {
  if (recoveryRaw !== null) return false; // 损坏存档等待用户决定前，禁止覆盖
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); return true; }
  catch (e) { toast('本机存储写入失败，请先导出备份'); return false; }
}

/* 操作前自动快照：只保留最近一份，可撤销一次 */
function takeSnapshot(reason) {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ at: new Date().toISOString(), reason: reason || '操作前', state: JSON.parse(JSON.stringify(state)) }));
    return true;
  } catch (e) { return false; }
}
function snapshotInfo() {
  try {
    var raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    var s = JSON.parse(raw);
    if (!s || !s.state || !Array.isArray(s.state.records)) return null;
    return s;
  } catch (e) { return null; }
}
function restoreLatestSnapshot() {
  var snap = snapshotInfo();
  if (!snap) return false;
  // 先把当前状态存为快照，撤销本身也能撤销回来
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ at: new Date().toISOString(), reason: '撤销前', state: JSON.parse(JSON.stringify(state)) }));
  } catch (e) { /* 快照写不进去也继续恢复用户明确要求恢复的数据 */ }
  state = normalizeState(snap.state);
  save();
  refresh();
  return true;
}

/* ── 派生数据 ─────────────────────────────────────────── */
/* 目标总分 = 四科目标之和 */
function settingsTargetSum(t) {
  var sum = 0;
  SUBJECTS.forEach(function (s) { sum += num(t[s.key]) || 0; });
  return Math.round(sum * 10) / 10;
}
function targetSum() { return settingsTargetSum(state.settings.targets); }
/* 顶栏副标题里的目标文案：没设目标时不要写成「目标 0 分」 */
function goalSubText() {
  var tg = targetSum();
  return (tg > 0 ? '目标 ' + tg + ' 分' : '未设置目标') + ' · 满分 500';
}
function todosOf(dk) {
  return Array.isArray(state.todos[dk]) ? state.todos[dk] : [];
}
function todoTotalOf(todos) {
  return Object.keys(todos || {}).reduce(function (a, k) { return a + (Array.isArray(todos[k]) ? todos[k].length : 0); }, 0);
}
function todoCount() {
  return todoTotalOf(state.todos);
}
/* 每日每科完成打勾 */
function checksOf(dk) { return state.checks[dk] || {}; }
function toggleCheck(dk, key) {
  var c = state.checks[dk] || (state.checks[dk] = {});
  if (c[key]) delete c[key]; else c[key] = true;
  if (!Object.keys(c).length) delete state.checks[dk];
  save();
}
/* 考试日期区间（初试第一天、最后一天、查分日）；兼容旧字段 examDate */
function examRangeOf(s) {
  var start = validDateKey(s.examStart) ? s.examStart : (validDateKey(s.examDate) ? s.examDate : DEFAULT_SETTINGS.examStart);
  var end = validDateKey(s.examEnd) && s.examEnd >= start ? s.examEnd : start;
  var scoreDate = validDateKey(s.scoreDate) && s.scoreDate >= end ? s.scoreDate : '';
  return { start: start, end: end, scoreDate: scoreDate };
}
/* 当前阶段只看日期，不再用含糊的百分比：
   study 备考 ｜ sprint 考前 2 天 ｜ exam 初试进行中 ｜ post 考后等成绩 ｜ result 出分/已录正式成绩 */
function phaseOf(dateKey, s, finalResult) {
  var r = examRangeOf(s);
  var toStart = dayDiff(dateKey, r.start), toEnd = dayDiff(dateKey, r.end);
  var base = { today: dateKey, start: r.start, end: r.end, scoreDate: r.scoreDate, toStart: toStart, toEnd: toEnd, totalDays: dayDiff(r.start, r.end) + 1 };
  if (dateKey < r.start) {
    base.key = toStart <= 2 ? 'sprint' : 'study';
    base.left = toStart;
    return base;
  }
  if (dateKey <= r.end) {
    base.key = 'exam';
    base.left = 0;
    base.dayIndex = dayDiff(r.start, dateKey) + 1;
    return base;
  }
  base.daysSince = dayDiff(r.end, dateKey);
  var hasScore = r.scoreDate && dateKey >= r.scoreDate; // 未设置查分日时，不猜出分时间
  if (hasScore || finalResult) { base.key = 'result'; return base; }
  base.key = 'post';
  if (r.scoreDate) base.daysToScore = dayDiff(dateKey, r.scoreDate);
  return base;
}
function currentPhase() {
  return phaseOf(today(), state.settings, state.finalResult);
}
/* 最该补的一科：按「分数缺口 ÷ 该科满分」排序 */
function weakestSubject() {
  var worst = null;
  SUBJECTS.forEach(function (sj) {
    var l = latestSubject(sj.key);
    var tg = num(state.settings.targets[sj.key]) || 0;
    if (!l || tg <= 0) return;
    var gap = Math.round((tg - l.value) * 10) / 10;
    if (gap <= 0) return;
    var ratio = gap / sj.max;
    if (!worst || ratio > worst.ratio) {
      worst = { key: sj.key, name: sj.name, color: sj.color, gap: gap, ratio: ratio };
    }
  });
  return worst;
}

function sortedRecords() {
  return state.records.slice().sort(function (a, b) {
    return a.date === b.date ? 0 : (a.date < b.date ? -1 : 1);
  });
}
function fullTests() {
  return sortedRecords().filter(function (r) { return r.type === 'full'; });
}
/* 完整测试：四科都是有效分数才计入总分曲线 */
function fullRecordComplete(r) {
  return !!r && r.type === 'full' && SUBJECTS.every(function (s) { return scoreOf(s.key, r[s.key]) !== null; });
}
function fullRecordSum(r) {
  var sum = 0;
  SUBJECTS.forEach(function (s) { sum += scoreOf(s.key, r[s.key]); });
  return round1(sum);
}
/* 某科目：单科记录 + 完整测试中的该科成绩（越界分数按无效处理）
   source: 'all'（默认）｜'full'（仅完整测试）｜'single'（仅单科小测） */
function subjectSeries(key, source) {
  return sortedRecords().filter(function (r) {
    return r.type === 'full' || r.subject === key;
  }).map(function (r) {
    return {
      date: r.date,
      value: scoreOf(key, r.type === 'full' ? r[key] : r.score),
      full: r.type === 'full',
      year: r.year || null,
      id: r.id
    };
  }).filter(function (p) {
    if (p.value === null) return false;
    if (source === 'full') return p.full;
    if (source === 'single') return !p.full;
    return true;
  });
}
/* ── 单科统计 / 已记录科目 ─────────────────────────────── */
function round1(v) { return Math.round(v * 10) / 10; }
function latestOf(series) { return series.length ? series[series.length - 1] : null; }
function latestSubject(key) { return latestOf(subjectSeries(key)); }

/* 已记录科目 = 至少有一条有效成绩（单科记录，或完整测试中的该科分数）的科目数 */
function recordedCount() {
  var n = 0;
  SUBJECTS.forEach(function (sj) { if (latestSubject(sj.key)) n++; });
  return n;
}
/* 单科目标：未填 / 填 0 / 非法都视为「未设置」，不参与差距计算 */
function subjectTarget(key) {
  var t = num(state.settings.targets[key]);
  return t === null || t <= 0 ? null : t;
}
/* 单科：最近成绩、该科目标、差距、完成度 */
function subjectStat(key) {
  var sj = SUBJECT_MAP[key];
  var l = latestSubject(key);
  var tg = subjectTarget(key);
  var st = { key: key, sj: sj, has: !!l, score: null, date: null, target: tg, gap: null, pct: 0 };
  if (!l) return st;
  st.score = l.value;
  st.date = l.date;
  if (tg !== null) {
    st.gap = round1(tg - l.value);
    st.pct = clamp(l.value / tg * 100, 0, 100);
  } else {
    st.pct = clamp(l.value / sj.max * 100, 0, 100);
  }
  return st;
}
/* 最近一次成绩所属科目：单科取该科；完整测试取距目标缺口最大的一科（最需要关注） */
function latestScoredSubject() {
  var recs = sortedRecords();
  for (var i = recs.length - 1; i >= 0; i--) {
    var r = recs[i];
    if (r.type === 'single') {
      var v = scoreOf(r.subject, r.score);
      if (v !== null) return { key: r.subject, value: v, date: r.date, id: r.id };
    } else {
      var pick = null;
      SUBJECTS.forEach(function (sj) {
        var sv = scoreOf(sj.key, r[sj.key]);
        if (sv === null) return;
        var tg = subjectTarget(sj.key);
        var gap = tg === null ? -1e9 : tg - sv;
        if (!pick || gap > pick.gap) pick = { key: sj.key, value: sv, date: r.date, id: r.id, gap: gap };
      });
      if (pick) return pick;
    }
  }
  return null;
}
/* 单科差距文案：英语最近成绩 62/100，距离该科目标还差 18 分 */
function subjectGapSentence(key) {
  var st = subjectStat(key);
  if (!st.has) return st.sj.name + '还没有成绩记录';
  var head = st.sj.name + '最近成绩 ' + st.score + '/' + st.sj.max;
  if (st.target === null) return head + '，该科还未设置目标';
  if (st.gap > 0) return head + '，距离该科目标还差 ' + st.gap + ' 分';
  if (st.gap < 0) return head + '，已超过该科目标 ' + Math.abs(st.gap) + ' 分';
  return head + '，已达到该科目标';
}
/* 页头 / 成绩页副标题：已记录科目 k/4，以及当前最该看的那一科或总分 */
function scoreSummaryText() {
  var n = recordedCount();
  var head = '已记录科目 ' + n + '/' + SUBJECTS.length;
  if (!n) return head + '，还没有成绩记录，先记录一科试试';
  var lt = latestTotal();
  var target = targetSum();
  if (lt) {
    if (target > 0) {
      var g = round1(target - lt.value);
      return head + '，最近完整测试 ' + lt.value + '/500，' +
        (g > 0 ? '距离目标总分还差 ' + g + ' 分' : (g < 0 ? '已超过目标总分 ' + Math.abs(g) + ' 分' : '已达到目标总分'));
    }
    return head + '，最近完整测试 ' + lt.value + '/500 · 未设置目标总分';
  }
  var raw = latestScoredSubject();
  return raw ? head + '，' + subjectGapSentence(raw.key) : head;
}

/* 总分曲线：只画「完整测试且四科齐全」的真实总分，单科记录不混入、不插值补造 */
function totalSeries() {
  var out = [];
  sortedRecords().forEach(function (r) {
    if (!fullRecordComplete(r)) return;
    out.push({ date: r.date, value: fullRecordSum(r), full: true, estimated: false, id: r.id, year: r.year || null });
  });
  return out;
}
/* 参考：四科「各自最近一次」成绩的合计（估算）。只作参考，不进入总分曲线，不参与「最近总分」 */
function estimatedTotalSeries() {
  var recs = sortedRecords();
  var latest = {}, known = 0, out = [];
  recs.forEach(function (r) {
    if (r.type === 'full') {
      SUBJECTS.forEach(function (s) {
        var v = scoreOf(s.key, r[s.key]);
        if (v !== null) { if (latest[s.key] === undefined) known++; latest[s.key] = v; }
      });
    } else if (r.type === 'single') {
      var sv = scoreOf(r.subject, r.score);
      if (sv === null) return;
      if (latest[r.subject] === undefined) known++;
      latest[r.subject] = sv;
    } else return;
    if (known === SUBJECTS.length) {
      var total = 0;
      SUBJECTS.forEach(function (s) { total += latest[s.key]; });
      out.push({ date: r.date, value: round1(total), full: false, estimated: true, id: r.id });
    }
  });
  return out;
}
/* 最近一次完整测试（真实总分）；没有就返回 null，不拿残缺数据或估算冒充 */
function latestTotal() {
  var ts = totalSeries();
  if (!ts.length) return null;
  var last = ts[ts.length - 1];
  return { value: last.value, date: last.date, estimated: false, full: true, id: last.id, year: last.year };
}
function latestEstimatedTotal() {
  var es = estimatedTotalSeries();
  if (!es.length) return null;
  var last = es[es.length - 1];
  var parts = SUBJECTS.map(function (s) {
    var l = latestSubject(s.key);
    return { key: s.key, value: l ? l.value : null, date: l ? l.date : null };
  });
  return { value: last.value, date: last.date, estimated: true, parts: parts };
}

/* ── 图表：折线（SVG） ────────────────────────────────── */
function smoothPath(pts) {
  if (!pts.length) return '';
  if (pts.length === 1) return 'M' + pts[0][0] + ',' + pts[0][1];
  var d = 'M' + pts[0][0] + ',' + pts[0][1];
  for (var i = 0; i < pts.length - 1; i++) {
    var p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || pts[i + 1];
    var k = 0.2;
    var c1x = p1[0] + (p2[0] - p0[0]) * k, c1y = p1[1] + (p2[1] - p0[1]) * k;
    var c2x = p2[0] - (p3[0] - p1[0]) * k, c2y = p2[1] - (p3[1] - p1[1]) * k;
    d += ' C' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' + c2y.toFixed(1) +
         ' ' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1);
  }
  return d;
}

/* 同一年份可多次记录：曲线只连该年最高分，其他记录标记为 dotOnly（只画圆点） */
function yearBestPoints(points) {
  var best = {};
  var out = points.map(function (p) {
    return { date: p.date, value: p.value, full: p.full, estimated: p.estimated, year: p.year, id: p.id, dotOnly: false };
  });
  out.forEach(function (p) {
    if (!p.year) return;
    if (!best[p.year] || p.value > best[p.year].value) best[p.year] = p;
  });
  out.forEach(function (p) {
    if (p.year && best[p.year] !== p) p.dotOnly = true;
  });
  return out;
}

function lineChart(points, opt) {
  opt = opt || {};
  var W = 320, H = 168, pl = 34, pr = 12, pt = 22, pb = 26;
  var color = opt.color || '#0A7CFF';
  var goal = opt.goal;
  /* 参考线：opt.refs 为 [{ value, name, color, text }]；旧的 goal 参数仍兼容（单科目标线） */
  var refList = [];
  if (Array.isArray(opt.refs)) {
    opt.refs.forEach(function (r) {
      if (r && r.value !== null && r.value !== undefined && r.value !== '' && isFinite(num(r.value))) {
        refList.push({ value: num(r.value), name: r.name || '参考', color: r.color || 'rgba(224,123,0,.64)', text: r.text || 'rgba(180,90,0,.98)' });
      }
    });
  }
  if (goal !== undefined && goal !== null) refList.push({ value: goal, name: opt.goalName || '目标', color: 'rgba(224,123,0,.6)', text: 'rgba(180,90,0,.98)' });
  var gid = 'g' + Math.random().toString(36).slice(2, 7);

  if (!points.length) {
    return '<div class="empty-box">' + (opt.empty || '还没有数据<br>点下方按钮记录第一次成绩') + '</div>';
  }

  var values = points.map(function (p) { return p.value; });
  var lo = Math.min.apply(null, values), hi = Math.max.apply(null, values);
  refList.forEach(function (r) { lo = Math.min(lo, r.value); hi = Math.max(hi, r.value); });
  if (hi === lo) { hi = lo + 20; lo = Math.max(0, lo - 20); }
  var pad = (hi - lo) * 0.18;
  lo = Math.max(0, lo - pad); hi = hi + pad;

  var n = points.length;
  function X(i) { return n === 1 ? (pl + (W - pl - pr) / 2) : pl + (W - pl - pr) * (i / (n - 1)); }
  function Y(v) { return pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo)); }

  var xy = points.map(function (p, i) { return [X(i), Y(p.value)]; });
  /* 传入的点全部按真实记录绘制；保留 dotOnly 分支仅兼容旧调用 */
  var lineXY = [];
  points.forEach(function (p, i) { if (!p.dotOnly) lineXY.push(xy[i]); });
  var line = smoothPath(lineXY);
  var area = '';
  if (line && lineXY.length > 1) {
    area = line + ' L' + lineXY[lineXY.length - 1][0].toFixed(1) + ',' + (H - pb) +
           ' L' + lineXY[0][0].toFixed(1) + ',' + (H - pb) + ' Z';
  }

  var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img">';
  svg += '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
         '<stop offset="0%" stop-color="' + color + '" stop-opacity=".34"/>' +
         '<stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></linearGradient>' +
         '<filter id="f' + gid + '" x="-60%" y="-60%" width="220%" height="220%">' +
         '<feGaussianBlur stdDeviation="3.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' +
         '</defs>';

  // 网格与 Y 轴刻度
  var dec = (hi - lo) < 6 ? 1 : 0;
  for (var g = 0; g <= 2; g++) {
    var v = lo + (hi - lo) * (g / 2);
    var y = Y(v);
    svg += '<line x1="' + pl + '" y1="' + y.toFixed(1) + '" x2="' + (W - pr) + '" y2="' + y.toFixed(1) +
           '" stroke="rgba(43,42,51,.08)" stroke-width="1"/>';
    svg += '<text x="' + (pl - 5) + '" y="' + (y + 3.6).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="rgba(43,42,51,.62)">' +
           (Math.round(v * 10) / 10).toFixed(dec) + '</text>';
  }
  // 参考线（个人目标 / 复试线 / 录取均分）：同值的线用交替虚线画出，标签合并并错开避免重叠
  var refLabels = ''; // 标签最后绘制（位于曲线之上），并带白色光晕，避免被数据曲线压住看不清
  if (refList.length) {
    var refGroups = [];
    refList.forEach(function (r) {
      for (var gi = 0; gi < refGroups.length; gi++) {
        if (Math.abs(refGroups[gi].value - r.value) < 0.05) { refGroups[gi].items.push(r); return; }
      }
      refGroups.push({ value: r.value, items: [r] });
    });
    refGroups.sort(function (a, b) { return b.value - a.value; });
    refGroups.forEach(function (g) {
      var k = g.items.length;
      g.y = Y(g.value);
      g.items.forEach(function (r, i) {
        var dash = k === 1 ? '4 4' : '4 ' + (4 * k - 4);
        svg += '<line x1="' + pl + '" y1="' + g.y.toFixed(1) + '" x2="' + (W - pr) + '" y2="' + g.y.toFixed(1) +
               '" stroke="' + r.color + '" stroke-width="1.25" stroke-dasharray="' + dash + '" stroke-dashoffset="' + (i * 4) + '" stroke-linecap="butt"/>';
      });
    });
    /* 标签排布：优先放在各自参考线上方；若与上面的标签相撞，就改放到线下；
       仍然相撞时再上下微调，保证每条线都有贴近且互不重叠的文字。
       标签统一靠左排，把右侧留给最新成绩的数据点，避免遮住当前分数。 */
    var labelTop = 11, labelBottom = H - pb - 2;
    var placed = [];
    function labelFree(ty) {
      var box = { top: ty - 8.5, bottom: ty + 3 };
      for (var pi = 0; pi < placed.length; pi++) {
        if (box.top < placed[pi].bottom + 1 && placed[pi].top < box.bottom + 1) return false;
      }
      return true;
    }
    refGroups.forEach(function (g) {
      var above = clamp(g.y - 6, labelTop, labelBottom);
      var below = clamp(g.y + 12.5, labelTop, labelBottom);
      var ty = labelFree(above) ? above : (labelFree(below) ? below : null);
      for (var step = 1; ty === null && step <= 48; step++) {
        if (above - step >= labelTop && labelFree(above - step)) ty = above - step;
        else if (below + step <= labelBottom && labelFree(below + step)) ty = below + step;
      }
      if (ty === null) ty = above;
      placed.push({ top: ty - 8.5, bottom: ty + 3 });
      var label = g.items.map(function (r) { return r.name; }).join(' / ') + ' ' + (Math.round(g.value * 10) / 10);
      var fill = g.items.length > 1 ? 'rgba(43,42,51,.84)' : g.items[0].text;
      /* 白色描边光晕：即使数据曲线或相邻虚线穿过标签，文字仍然清晰可读 */
      refLabels += '<text x="' + (pl + 5) + '" y="' + ty.toFixed(1) + '" text-anchor="start" font-size="10.5" fill="' + fill +
             '" paint-order="stroke" stroke="#FFFFFF" stroke-width="3.2" stroke-linejoin="round" stroke-opacity=".92">' + esc(label) + '</text>';
    });
  }

  if (area) svg += '<path d="' + area + '" fill="url(#' + gid + ')"/>';
  if (line) svg += '<path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" filter="url(#f' + gid + ')" opacity=".95"/>';

  // 数据点：最高分/普通记录实心白心；同一年份的其他尝试只画小圆点
  var sel = opt.sel;
  points.forEach(function (p, i) {
    var last = i === n - 1;
    var isSel = sel === i;
    if (p.dotOnly) {
      svg += '<circle cx="' + xy[i][0].toFixed(1) + '" cy="' + xy[i][1].toFixed(1) + '" r="' + (isSel ? 4.6 : 3) +
             '" fill="#fff" stroke="' + color + '" stroke-width="1.5" opacity="' + (isSel ? .95 : .55) + '"/>';
      return;
    }
    if (n > 14 && !last && !isSel) return;
    svg += '<circle cx="' + xy[i][0].toFixed(1) + '" cy="' + xy[i][1].toFixed(1) + '" r="' + (isSel ? 5 : (last ? 4.2 : 2.8)) +
           '" fill="#fff" stroke="' + color + '" stroke-width="2"/>';
  });

  // 参考线标签放在曲线和数据点之后、选中提示之前：文字不会被曲线压住，提示仍是最上层
  svg += refLabels;

  // 选中标记
  if (sel !== undefined && sel !== null && points[sel]) {
    var sx = xy[sel][0], sy = xy[sel][1];
    svg += '<line x1="' + sx.toFixed(1) + '" y1="' + sy.toFixed(1) + '" x2="' + sx.toFixed(1) + '" y2="' + (H - pb) +
           '" stroke="' + color + '" stroke-width="1" stroke-dasharray="3 3" opacity=".55"/>';
    var label = String(points[sel].value) + (opt.unit || '') +
      (points[sel].year ? '  ' + points[sel].year + ' 真题' : '') +
      '  ' + fmtShort(points[sel].date);
    var tw = label.length * 6.1 + 14;
    var tx = clamp(sx - tw / 2, 2, W - tw - 2);
    var ty = Math.max(2, sy - 30);
    svg += '<g><rect x="' + tx.toFixed(1) + '" y="' + ty.toFixed(1) + '" width="' + tw.toFixed(1) + '" height="19" rx="9.5" ' +
           'fill="rgba(22,26,40,.94)" stroke="rgba(255,255,255,.22)" stroke-width=".5"/>' +
           '<text x="' + (tx + tw / 2).toFixed(1) + '" y="' + (ty + 13).toFixed(1) + '" text-anchor="middle" font-size="10.5" fill="#fff">' +
           esc(label) + '</text></g>';
  }

  // X 轴标签
  svg += '<text x="' + pl + '" y="' + (H - 7) + '" font-size="10.5" fill="rgba(43,42,51,.62)">' + fmtShort(points[0].date) + '</text>';
  if (n > 1) {
    svg += '<text x="' + (W - pr) + '" y="' + (H - 7) + '" text-anchor="end" font-size="10.5" fill="rgba(43,42,51,.62)">' + fmtShort(points[n - 1].date) + '</text>';
  }
  if (n > 2) {
    svg += '<text x="' + (W / 2 + 10) + '" y="' + (H - 7) + '" text-anchor="middle" font-size="10.5" fill="rgba(43,42,51,.55)">' + n + ' 次记录</text>';
  }

  // 点击热区
  for (var i2 = 0; i2 < n; i2++) {
    var x0 = n === 1 ? 0 : (xy[i2][0] - (xy[1][0] - xy[0][0]) / 2);
    var wdt = n === 1 ? W : (xy[1][0] - xy[0][0]);
    var hx = clamp(x0, 0, W);
    var hw = Math.max(0, clamp(x0 + wdt, 0, W) - hx); // 最右热区不超出画布，避免透明热区探出卡片
    svg += '<rect class="hit" data-i="' + i2 + '" x="' + hx.toFixed(1) + '" y="0" width="' + hw.toFixed(1) +
           '" height="' + H + '" fill="transparent" style="cursor:pointer"/>';
  }
  svg += '</svg>';
  return '<div class="chart-wrap-inner">' + svg + '</div>';
}

/* ── Toast ────────────────────────────────────────────── */
var toastTimer = null;
function toast(msg) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('on'); }, 1700);
}

/* ── 小组件 ───────────────────────────────────────────── */
function sparkline(points, color) {
  /* 按传入的真实记录点绘制，不再按年份挑「最高分」，不丢同年的其他尝试 */
  if (points.length < 2) return '';
  var W = 300, H = 54, pl = 3, pr = 3, pt = 10, pb = 8;
  var vs = points.map(function (p) { return p.value; });
  var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
  if (hi === lo) { hi = lo + 10; lo = Math.max(0, lo - 10); }
  var pad = (hi - lo) * .2; lo -= pad; hi += pad;
  function X(i) { return pl + (W - pl - pr) * (i / (points.length - 1)); }
  function Y(v) { return pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo)); }
  var xy = points.map(function (p, i) { return [X(i), Y(p.value)]; });
  var line = smoothPath(xy);
  var gid = 'sp' + Math.random().toString(36).slice(2, 7);
  var area = line + ' L' + xy[xy.length - 1][0].toFixed(1) + ',' + H + ' L' + xy[0][0].toFixed(1) + ',' + H + ' Z';
  var last = xy[xy.length - 1];
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:54px;display:block;overflow:visible">' +
    '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0%" stop-color="' + color + '" stop-opacity=".3"/>' +
    '<stop offset="100%" stop-color="' + color + '" stop-opacity="0"/></linearGradient></defs>' +
    '<path d="' + area + '" fill="url(#' + gid + ')"/>' +
    '<path d="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round" opacity=".9"/>' +
    '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3.6" fill="#fff" stroke="' + color + '" stroke-width="2"/></svg>';
}
function tickSVG() {
  return '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
/* 齿轮图标：8 齿精确轮廓（与标签栏「设置」图标同款） */
var GEAR_PATH = 'M10.50,2.52 L13.50,2.52 L13.68,5.00 L15.76,5.86 L17.64,4.23 L19.77,6.36 L18.14,8.24 ' +
  'L19.00,10.32 L21.48,10.50 L21.48,13.50 L19.00,13.68 L18.14,15.76 L19.77,17.64 L17.64,19.77 L15.76,18.14 ' +
  'L13.68,19.00 L13.50,21.48 L10.50,21.48 L10.32,19.00 L8.24,18.14 L6.36,19.77 L4.23,17.64 L5.86,15.76 ' +
  'L5.00,13.68 L2.52,13.50 L2.52,10.50 L5.00,10.32 L5.86,8.24 L4.23,6.36 L6.36,4.23 L8.24,5.86 L10.32,5.00 Z';
function gearSVG(size) {
  size = size || 16;
  var sw = size <= 18 ? 2 : 1.8;   // 小尺寸略加粗，保持视觉重量
  return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '">' +
    '<path d="' + GEAR_PATH + '" fill="none" stroke="currentColor" stroke-width="' + sw + '" stroke-linejoin="round"/>' +
    '<circle cx="12" cy="12" r="3.3" fill="none" stroke="currentColor" stroke-width="' + sw + '"/></svg>';
}
function chevSVG() {
  return '<svg class="chev" viewBox="0 0 24 24" width="16" height="16"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

/* ── 头部 ─────────────────────────────────────────────── */
var TAB_TITLE = { today: '今日', scores: '成绩', calendar: '日历', settings: '设置' };
function renderTop() {
  var s = state.settings, t = today();
  Array.prototype.forEach.call(document.querySelectorAll('[data-app-version]'), function (el) {
    el.textContent = 'v' + APP_VERSION;
    if (el.id === 'versionBadge') el.setAttribute('aria-label', '当前版本 v' + APP_VERSION);
  });
  var ph = currentPhase();
  var mark = ph.key === 'study' || ph.key === 'sprint' ? String(ph.left)
    : ph.key === 'exam' ? '考'
    : ph.key === 'result' ? (state.finalResult ? '分' : '绩')
    : '歇';
  document.getElementById('topMark').textContent = mark;
  document.getElementById('topTitle').textContent = TAB_TITLE[curTab];
  var sub = s.school + ' · ' + s.major;
  if (curTab === 'today') {
    if (ph.key === 'study') sub = goalSubText();
    else if (ph.key === 'sprint') sub = fmtMDText(ph.start) + ' 开考 · 不打卡，只做考前清单';
    else if (ph.key === 'exam') sub = '初试第 ' + ph.dayIndex + ' 天 / 共 ' + ph.totalDays + ' 天';
    else if (ph.key === 'post') sub = '初试已结束 · 成绩还没出来';
    else sub = state.finalResult ? '初试正式成绩' : '初试已结束';
  } else if (curTab === 'scores') {
    var n = recordedCount(), lt = latestTotal();
    if (!n) sub = '还没有成绩记录';
    else if (lt) {
      var tg = targetSum();
      sub = '最近完整测试 ' + lt.value + (tg > 0 ? ' / 目标 ' + tg : ' / 500 · 未设置目标');
    } else {
      var raw = latestScoredSubject();
      var st = raw ? subjectStat(raw.key) : null;
      sub = '已记录科目 ' + n + '/' + SUBJECTS.length +
        (st ? ' · ' + st.sj.name + ' ' + st.score + '/' + st.sj.max : '');
    }
  } else if (curTab === 'calendar') {
    sub = fmtMDW(t);
  } else if (curTab === 'settings') {
    sub = goalSubText();
  }
  document.getElementById('topSub').textContent = sub;
  // 示例数据横幅：只要当前档案是示例，任何页面都明确标注
  var db = document.getElementById('demoBanner');
  if (db) {
    db.hidden = !state.demo;
    var dt = db.querySelector('.demo-txt');
    if (dt) dt.textContent = '示例数据 · 成绩、事项与日程均为虚构，不是你的记录';
  }
  var qa = document.getElementById('quickAdd');
  if (qa) qa.hidden = (curTab === 'today' && ph.key !== 'study');
}

/* ── 今日页 ───────────────────────────────────────────── */
/* 初试两天对应的上下午科目（仅用于首页提醒，具体以准考证为准） */
var EXAM_SLOTS = {
  1: [
    { time: '上午 8:30–11:30', name: '思想政治理论', color: '#D97706' },
    { time: '下午 14:00–17:00', name: '外国语（英语一）', color: '#E5484D' }
  ],
  2: [
    { time: '上午 8:30–11:30', name: '业务课一（数学一）', color: '#0A84FF' },
    { time: '下午 14:00–17:00', name: '业务课二（408）', color: '#1FA84A' }
  ]
};
function heroHeadHTML(ph, dateText, pending) {
  return '<div class="cd-top"><span class="cd-school">' + esc(state.settings.school) + '</span>' +
    '<span class="cd-when"><span class="cd-date">' + dateText + '</span>' +
    (pending ? pendingTagHTML() : '') + '</span></div>';
}
function renderCountdown() {
  var s = state.settings, ph = currentPhase();
  var h = '';
  if (ph.key === 'study') {
    var weeks = Math.floor(ph.left / 7), rest = ph.left % 7;
    h += '<div class="card cd cd-study" data-act="exam-edit" role="button" tabindex="0" aria-label="考试日期，点击修改">';
    h += heroHeadHTML(ph, fmtDotRange(ph.start, ph.end), s.examPending);
    h += '<div class="cd-body"><div class="cd-main">' +
      '<div class="cd-days"><span class="n num">' + ph.left + '</span><span class="u">天</span></div>' +
      '<div class="cd-meta">距离初试第一天 · 剩余 <b>' + weeks + '</b> 周 <b>' + rest + '</b> 天</div>' +
      '<div class="cd-chips"><span class="chip phase" style="color:#0A7CFF"><i style="background:#0A7CFF"></i>备考中</span>' +
      '<span class="chip">' + ph.totalDays + ' 天考试</span></div>' +
      '</div></div></div>';
  } else if (ph.key === 'sprint') {
    var d0 = parseKey(ph.start);
    h += '<div class="card cd cd-sprint" data-act="exam-edit" role="button" tabindex="0" aria-label="考试日期，点击修改">';
    h += heroHeadHTML(ph, fmtDot(ph.today) + ' · ' + WD[parseKey(ph.today).getDay()]);
    h += '<div class="cd-body"><div class="cd-main">' +
      '<div class="cd-chips"><span class="chip phase" style="color:#C2410C"><i style="background:#C2410C"></i>考前 2 天</span>' +
      '<span class="chip">初试 ' + fmtMDText(ph.start) + '–' + fmtMDText(ph.end).replace(/^\d+月/, '') + '</span>' +
      (s.examPending ? '<span class="chip pending">' + PENDING_TAG + '</span>' : '') + '</div>' +
      '<div class="cd-days"><span class="n num">' + ph.left + '</span><span class="u">天后开考</span></div>' +
      '<div class="cd-meta">' + d0.getFullYear() + ' 年初试 · 共 ' + ph.totalDays + ' 天 · 这两天不安排新的打卡</div>' +
      '</div></div></div>';
  } else if (ph.key === 'exam') {
    var slots = EXAM_SLOTS[ph.dayIndex];
    if (ph.totalDays !== 2) slots = null; // 非默认两天制时不猜科目安排
    h += '<div class="card cd cd-exam">';
    h += heroHeadHTML(ph, fmtDot(ph.today) + ' · ' + WD[parseKey(ph.today).getDay()]);
    h += '<div class="cd-body"><div class="cd-main exam-main">' +
      '<div class="cd-chips"><span class="chip phase" style="color:#B91C1C"><i style="background:#B91C1C"></i>初试进行中</span>' +
      '<span class="chip">第 ' + ph.dayIndex + ' 天 / 共 ' + ph.totalDays + ' 天</span></div>' +
      '<div class="exam-greet">' + (ph.dayIndex >= ph.totalDays ? '最后一科，稳住。' : '今天只看今天的科目。') + '</div>';
    if (slots) {
      h += '<div class="exam-list">';
      slots.forEach(function (sl) {
        h += '<div class="exam-row" style="--c:' + sl.color + '"><i></i>' +
          '<span class="exam-when">' + sl.time + '</span><span class="exam-what">' + sl.name + '</span></div>';
      });
      h += '</div>';
    } else {
      h += '<div class="exam-greet small">按准考证安排的场次参加考试。</div>';
    }
    h += '<div class="exam-note">' + (s.examPending ? '初试日期为' + PENDING_TAG + '，' : '') + '具体场次与时间以准考证为准 · 考完一科，放下一科。</div>' +
      '</div></div></div>';
  } else if (ph.key === 'post') {
    h += '<div class="card cd cd-calm">';
    h += heroHeadHTML(ph, fmtDotRange(ph.start, ph.end) + ' 初试', s.examPending);
    h += '<div class="cd-body"><div class="cd-main">' +
      '<div class="cd-chips"><span class="chip phase" style="color:#3F6B57"><i style="background:#3F6B57"></i>初试已结束</span>' +
      '<span class="chip">考后第 ' + (ph.daysSince + 1) + ' 天</span></div>' +
      '<div class="calm-title">辛苦了，先休息。</div>' +
      '<div class="cd-meta">成绩出来之前，不用制定计划，也不用打卡。</div>' +
      '</div></div></div>';
  } else {
    h += renderResultHero(ph);
  }
  document.getElementById('countdownCard').innerHTML = h;
}

/* 出分 / 已录正式成绩：正式成绩单独展示，不混入模考曲线 */
function renderResultHero(ph) {
  var fr = state.finalResult, s = state.settings;
  var h = '<div class="card cd cd-result">';
  /* 查分日显示在右上角时只保留一项，避免在 390px 卡片上挤折院校名；初试日期仍在
     成绩阶段的说明与设置里可查。 */
  h += heroHeadHTML(ph, ph.scoreDate ? fmtDot(ph.scoreDate) + ' 查分' : fmtDotRange(ph.start, ph.end) + ' 初试',
    ph.scoreDate ? s.scorePending : s.examPending);
  h += '<div class="cd-body"><div class="cd-main">';
  if (fr) {
    var sum = 0;
    h += '<div class="result-kicker">初试正式成绩</div>' +
      '<div class="result-total"><span class="n num">' + round1(fullRecordSum(fr)) + '</span><span class="u">/ 500</span></div>' +
      '<div class="result-grid">';
    SUBJECTS.forEach(function (sj) {
      sum += fr[sj.key];
      h += '<div class="result-cell"><div class="t"><i style="background:' + sj.color + '"></i>' + sj.name + '</div>' +
        '<div class="v num">' + fr[sj.key] + '<em>/' + sj.max + '</em></div></div>';
    });
    h += '</div><div class="cd-meta">这是正式成绩，单独展示，不计入模考曲线。' + (fr.at ? '<span class="nowrap">记录于 ' + esc(fmtDateTime(fr.at)) + '</span>' : '') + '</div>';
  } else {
    h += '<div class="cd-chips"><span class="chip phase" style="color:#3F6B57"><i style="background:#3F6B57"></i>已到查分日</span></div>' +
      '<div class="calm-title">查到成绩后，记在这里。</div>' +
      '<div class="cd-meta">正式成绩只用于回看，不会计入模考曲线。具体查分安排以官方通知为准。</div>';
  }
  h += '</div></div></div>';
  return h;
}

/* 考前 2 天：不打卡，只留一份轻量考前清单 */
function renderSprintPrep() {
  var checked = state.prepChecks || {};
  var doneN = EXAM_PREP.filter(function (it) { return checked[it.id]; }).length;
  var h = '<div class="card prep-card">' +
    '<div class="card-head"><h2 class="card-title">考前最小清单</h2><span class="card-hint">' + doneN + '/' + EXAM_PREP.length + ' 已确认</span></div>' +
    '<div class="prep-list">';
  EXAM_PREP.forEach(function (it) {
    var on = !!checked[it.id];
    h += '<button class="prep-item' + (on ? ' on' : '') + '" data-act="prep-toggle" data-id="' + it.id + '" aria-pressed="' + on + '">' +
      '<span class="tick' + (on ? ' on' : '') + '"><span class="tick-face">' + tickSVG() + '</span></span>' +
      '<span class="prep-txt">' + esc(it.text) + '</span></button>';
  });
  h += '</div><div class="quiet-note"><b>这两天不再安排新的打卡。</b>翻翻错题和公式，按平时的节奏就好；真正的状态在考场上，不在这张清单里。</div></div>';
  document.getElementById('planCard').innerHTML = h;
  document.getElementById('gapCard').innerHTML = '';
  document.getElementById('recentCard').innerHTML = '';
}

/* 考后等成绩：只保留「等成绩」这一件事 */
function renderPostDay(ph) {
  var h = '<div class="card post-card">';
  h += '<div class="card-head"><h2 class="card-title">等成绩</h2><span class="card-hint">不用打卡</span></div>';
  if (ph.scoreDate) {
    h += '<div class="score-box"><div class="score-box-k">查分日期</div>' +
      '<div class="score-box-v">' + fmtMDW(ph.scoreDate) + (state.settings.scorePending ? ' ' + pendingTagHTML() : '') + '</div>' +
      '<div class="score-box-d">' + (ph.daysToScore > 0 ? '还有 <b>' + ph.daysToScore + '</b> 天' : '就是今天') + ' · 具体查分时间以官方通知为准</div></div>';
  } else {
    h += '<div class="score-box unset"><div class="score-box-k">查分日期 · 还没设置</div>' +
      '<div class="score-box-d">查分日期以官方通知为准。知道后可以记在这里，不猜、不预设倒计时。</div></div>';
  }
  h += '<div class="btn-row"><button class="btn-ghost" data-act="exam-edit">' + (ph.scoreDate ? '调整查分日期' : '记下查分日期') + '</button>' +
    '<button class="btn-ghost" data-act="final-edit">记下正式成绩</button></div>' +
    '<div class="quiet-note">是否开始下一段备考，等成绩出来、也想清楚之后再说。<button class="link-btn" data-act="go-scores">回看模考记录</button></div></div>';
  document.getElementById('planCard').innerHTML = h;
  document.getElementById('gapCard').innerHTML = '';
  document.getElementById('recentCard').innerHTML = '';
}

/* 出分 / 正式成绩：不催进度、不比较，留一个记录成绩和导出备份的入口 */
function renderResultDay(ph) {
  var fr = state.finalResult;
  var h = '<div class="card post-card">';
  if (!fr) {
    h += '<div class="card-head"><h2 class="card-title">初试成绩</h2><span class="card-hint">查到分数后再记</span></div>' +
      '<p class="calm-p">初试成绩已经可以查询了。查到分数后再记下来，不用着急。</p>' +
      '<button class="btn-primary" data-act="final-edit">记下正式成绩</button>';
  } else {
    h += '<div class="card-head"><h2 class="card-title">这一程，到这里。</h2></div>' +
      '<p class="calm-p">成绩已经记下来了。不论结果如何，你都不用在今天决定下一步。</p>' +
      '<div class="btn-row"><button class="btn-ghost" data-act="final-edit">调整正式成绩</button>' +
      '<button class="btn-ghost" data-act="go-scores">回看模考记录</button></div>' +
      '<div class="quiet-note">需要留底时，可在 <button class="link-btn" data-act="go-settings">设置 → 导出备份</button> 保存一份完整档案。正式成绩不计入模考曲线。</div>';
  }
  h += '</div>';
  document.getElementById('planCard').innerHTML = h;
  document.getElementById('gapCard').innerHTML = '';
  document.getElementById('recentCard').innerHTML = '';
}

/* 单科差距徽标：还差 / 已超出 / 已达成 / 未设目标 */
function gapBadgeHTML(st) {
  var cls = '', k = '目标', v = '<b>未设置</b>';
  if (st.gap !== null) {
    if (st.gap > 0) { k = '还差'; v = st.gap + '<small>分</small>'; }
    else if (st.gap < 0) { k = '已超出'; v = Math.abs(st.gap) + '<small>分</small>'; cls = ' good'; }
    else { k = '已达成'; v = '<b>目标</b>'; cls = ' good'; }
  }
  return '<div class="gap-badge' + cls + '"><div class="k">' + k + '</div><div class="v num">' + v + '</div></div>';
}
/* 四科明细网格 */
function subjectGridHTML() {
  var h = '';
  SUBJECTS.forEach(function (sj) {
    var st = subjectStat(sj.key);
    var gapTxt = !st.has ? '未记录' : (st.gap === null ? '未设目标' :
      (st.gap > 0 ? '差 ' + st.gap : (st.gap < 0 ? '超 ' + Math.abs(st.gap) : '已达')));
    h += '<div class="gap-item" data-act="pick-subject" data-key="' + sj.key + '">';
    h += '<div class="t"><i style="background:' + sj.color + '"></i>' + sj.name + '</div>';
    h += '<div class="l"><span class="s num">' + (st.has ? st.score : '—') + '<em>/' + sj.max + '</em></span>' +
         '<span class="d' + (st.gap !== null && st.gap <= 0 ? ' good' : '') + (st.has ? '' : ' muted') + '">' + gapTxt + '</span></div>';
    h += '<div class="bar"><i style="width:' + st.pct.toFixed(1) + '%;background:linear-gradient(90deg,' +
         sj.color + ',' + sj.color + '99);box-shadow:none"></i></div>';
    h += '</div>';
  });
  return h;
}

/* 估算合计只作参考说明；若与最近完整测试同值同值则不必重复 */
function estimateNoteHTML() {
  var le = latestEstimatedTotal();
  if (!le) return '';
  var lt = latestTotal();
  if (lt && le.date === lt.date && Math.abs(le.value - lt.value) < 0.05) return '';
  /* 首页只保留结论，四科各自的最新分已在下方的科目网格里 */
  return '<div class="est-box" data-act="go-scores" role="button" tabindex="0">' +
    '<div class="est-main"><span class="est-k">单科最近分合计</span><span class="est-v num">' + le.value + '</span><span class="est-tag">估算 · 仅供参考</span></div>' +
    '<div class="est-sub">四科各自最近一次拼成，不是一次完整考试，不计入总分曲线。</div></div>';
}

function renderGap() {
  var n = recordedCount();
  var lt = latestTotal();
  var target = targetSum();
  var h = '<div class="card">';
  h += '<div class="card-head"><h2 class="card-title">目标差距</h2>' +
       '<span class="card-hint">已记录科目 ' + n + '/' + SUBJECTS.length + '</span></div>';

  if (!n) {
    h += '<div class="gap-empty"><span class="ge-txt">还没有成绩记录<br><small>记录一科，看看离目标还差多少</small></span>' +
         '<button class="btn-ghost sm" data-act="go-scores">去记录</button></div></div>';
    document.getElementById('gapCard').innerHTML = h;
    return;
  }

  if (lt) {
    /* 只有完整测试（四科齐全）才给出「最近完整测试」和总分差距 */
    var gap = round1(target - lt.value);
    h += '<div class="gap-hero">';
    h += '<div class="gap-main"><div class="gap-cap">最近完整测试 · ' + fmtShort(lt.date) + (lt.year ? ' · ' + lt.year + ' 真题' : '') + '</div>' +
         '<div class="gap-row"><span class="gap-score num">' + lt.value + '</span>' +
         '<span class="gap-goal">/ ' + (target > 0 ? target + ' 个人目标' : '500 满分') + '</span></div></div>';
    h += '</div>';
    /* 同时对照三条线：复试线、录取均分（可编辑参考线）与个人目标 */
    var comps = [];
    refLines().forEach(function (l) {
      comps.push({ name: l.name, value: l.value, color: l.color, gap: round1(l.value - lt.value), ref: true });
    });
    if (target > 0) comps.push({ name: '个人目标', value: target, color: TARGET_STYLE.color, gap: gap, ref: false });
    if (comps.length) {
      h += '<div class="ref-compare" style="grid-template-columns:repeat(' + comps.length + ',minmax(0,1fr))">' + comps.map(function (c) {
        var dv, cls = '';
        if (c.gap > 0) dv = '<em>还差</em><span class="rv-n">' + c.gap + '</span><small>分</small>';
        else if (c.gap < 0) { dv = '<em>已超</em><span class="rv-n">' + Math.abs(c.gap) + '</span><small>分</small>'; cls = ' good'; }
        else { dv = '持平'; cls = ' even'; }
        return '<div class="ref-cmp' + cls + '">' +
          '<div class="ref-k"><i style="background:' + c.color + '"></i>' + c.name + '</div>' +
          '<div class="ref-v num">' + dv + '</div>' +
          '<div class="ref-base">' + (c.ref ? '参考' : '目标') + ' <b class="num">' + c.value + '</b> 分</div></div>';
      }).join('') + '</div>';
      h += '<div class="ref-note">参考线仅作自我对照，不是官方分数线；可在设置里修改。</div>';
    }
    h += sparkline(totalSeries(), '#E07B00');
    h += estimateNoteHTML();
  } else {
    /* 还没有完整测试：只显示最近一科与该科目标的差距，不比较总分 */
    var raw = latestScoredSubject();
    var st = raw ? subjectStat(raw.key) : null;
    if (st) {
      h += '<div class="gap-hero">';
      h += '<div class="gap-main"><div class="gap-cap">' + st.sj.name + ' · 最近成绩' +
           (st.date ? ' · ' + fmtShort(st.date) : '') + '</div>' +
           '<div class="gap-row"><span class="gap-score num">' + st.score + '</span>' +
           '<span class="gap-goal">/ ' + st.sj.max + (st.target !== null ? ' · 目标 ' + st.target : '') + '</span></div></div>';
      h += gapBadgeHTML(st);
      h += '</div>';
      h += sparkline(subjectSeries(st.key), st.sj.color);
    }
    h += estimateNoteHTML();
    h += '<div class="gap-lock"><i class="lk"></i>' + (n === SUBJECTS.length
      ? '还没有完整测试；单科分不能直接算总分差距，记录一次完整测试后才显示'
      : '四科都有成绩才显示单科合计估算；完整测试才计入总分曲线') + '</div>';
  }

  h += '<div class="gap-grid">' + subjectGridHTML() + '</div>';
  var w = weakestSubject();
  if (w && (lt || n > 1)) {
    h += '<div class="gap-tip"><i style="background:' + w.color + '"></i>最该补 <b>' + w.name + '</b> · 还差 ' +
         '<b>' + w.gap + '</b> 分（占该科满分 ' + Math.round(w.ratio * 100) + '%）</div>';
  }
  h += '</div>';
  document.getElementById('gapCard').innerHTML = h;
}

/* 今日计划 = 今日四科打卡 + 待办事项（每日时长目标已移除） */
function plusSVG(size) {
  size = size || 16;
  return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size +
    '"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
}
/* 待办分区（首页与日历共用同一套计数：完成数/任务数） */
function todoBlockHTML(dk, opts) {
  opts = opts || {};
  var list = todosOf(dk);
  var doneN = list.filter(function (x) { return x.done; }).length;
  var full = list.length >= MAX_TODOS;
  var h = '<div class="plan-sep">';
  if (opts.showTitle !== false) h += '<span class="ps-title">待办事项</span>';
  h += '<span class="ps-date">' + fmtMD(dk) + (dk === today() ? ' · 今天' : '') + '</span>' +
       '<span class="ps-count">' + doneN + '/' + list.length + ' 完成</span>';
  if (full) {
    h += '<span class="ps-full">已满 ' + MAX_TODOS + '</span>';
  } else {
    h += '<button class="icon-btn sm" data-act="todo-add" data-d="' + dk + '" aria-label="添加事项">' + plusSVG(15) + '</button>';
  }
  h += '</div>';
  if (!list.length) {
    h += '<div class="todo-row empty" data-act="todo-add" data-d="' + dk + '">' +
         (opts.emptyText || '＋ 添加今天的计划') + '</div>';
  } else {
    h += '<div class="todo-list">';
    list.forEach(function (it) {
      h += '<div class="todo-row">' +
        '<button class="tick' + (it.done ? ' on' : '') + '" data-act="todo-toggle" data-d="' + dk + '" data-id="' + it.id +
        '" aria-label="完成"><span class="tick-face">' + tickSVG() + '</span></button>' +
        '<div class="todo-txt' + (it.done ? ' done' : '') + '" data-act="todo-edit" data-d="' + dk + '" data-id="' + it.id + '">' +
        esc(it.text) + '</div>' +
        '<span data-act="todo-edit" data-d="' + dk + '" data-id="' + it.id + '">' + chevSVG() + '</span>' +
        '</div>';
    });
    h += '</div>';
  }
  return h;
}
function renderPlan() {
  var t = today(), ck = checksOf(t);
  var sdone = SUBJECTS.filter(function (sj) { return ck[sj.key]; }).length;
  var hint = sdone === SUBJECTS.length ? '今日全部完成'
    : (sdone === 0 ? '点科目打卡' : sdone + '/' + SUBJECTS.length + ' 已打卡');
  var h = '<div class="card plan-card">';
  h += '<div class="card-head"><h2 class="card-title">今日计划</h2>' +
       '<span class="card-hint">' + hint + '</span></div>';
  h += '<div class="check-grid">';
  SUBJECTS.forEach(function (sj) {
    var done = !!ck[sj.key];
    h += '<button class="subj-check' + (done ? ' on' : '') + '" data-act="plan-toggle" data-key="' + sj.key + '" ' +
         'style="--c:' + sj.color + '" aria-pressed="' + (done ? 'true' : 'false') + '">' +
         '<span class="sc-ico">' + sj.short + '</span>' +
         '<span class="sc-name">' + sj.name + '</span>' +
         '<span class="sc-tick">' + tickSVG() + '</span></button>';
  });
  h += '</div>';
  h += todoBlockHTML(t);
  h += '</div>';
  document.getElementById('planCard').innerHTML = h;
}

function renderRecent() {
  var list = sortedRecords().slice(-3).reverse();
  var box = document.getElementById('recentCard');
  if (!list.length) { box.innerHTML = ''; return; }
  var h = '<div class="card">';
  h += '<div class="card-head"><h2 class="card-title">最近成绩</h2>' +
       '<button class="btn-ghost sm" data-act="go-scores">全部记录</button></div>';
  h += '<div style="margin-top:-2px">' + list.map(recordRowHTML).join('') + '</div>';
  h += '</div>';
  box.innerHTML = h;
}

function recordRowHTML(r) {
  var isFull = r.type === 'full';
  var color = isFull ? '#0A7CFF' : (SUBJECT_MAP[r.subject] ? SUBJECT_MAP[r.subject].color : '#8E8E93');
  var icon = isFull ? '总' : SUBJECT_MAP[r.subject].short;
  var title = isFull ? '完整测试' : SUBJECT_MAP[r.subject].name;
  var score, sub;
  if (isFull) {
    var sum = 0;
    SUBJECTS.forEach(function (s) { sum += num(r[s.key]) || 0; });
    score = Math.round(sum * 10) / 10;
    sub = SUBJECTS.map(function (s) { return s.short + ' ' + (num(r[s.key]) === null ? '-' : r[s.key]); }).join(' · ');
  } else {
    score = r.score;
    var pt = r.parts ? partsStat(r.subject, r.parts) : null;
    if (pt) {
      sub = '题型 · ' + pt.items.map(function (it) { return it.q.name + ' ' + it.txt; }).join(' · ');
    } else {
      sub = '单科成绩 · 满分 ' + (SUBJECT_MAP[r.subject] ? SUBJECT_MAP[r.subject].max : 100);
    }
  }
  var isParts = !isFull && !!r.parts;
  return '<div class="rec-row' + (r.id === justAddedId ? ' fresh' : '') + '" data-act="open-record" data-id="' + r.id + '">' +
    '<div class="rec-icon" style="background:linear-gradient(150deg,' + color + ',' + color + 'aa)">' + icon + '</div>' +
    '<div class="rec-main"><div class="rec-t">' + title +
    (isFull ? '<span class="tag full">总分</span>' : (isParts ? '<span class="tag">题型</span>' : '<span class="tag">单科</span>')) +
    (r.year ? '<span class="tag year">' + r.year + ' 真题</span>' : '') + '</div>' +
    '<div class="rec-s">' + sub + '</div>' +
    (r.note ? '<div class="rec-note">' + esc(r.note) + '</div>' : '') + '</div>' +
    '<div class="rec-score"><div class="v num">' + score + (isFull ? '<small>/500</small>' : (isParts ? '<small>/' + SUBJECT_MAP[r.subject].max + '</small>' : '')) + '</div>' +
    '<div class="d">' + fmtShort(r.date) + '</div></div></div>';
}

/* ── 重要日程（报名 / 确认 / 准考证 / 查分 / 复试等自定义节点） ── */
function milestoneRowHTML(m) {
  var d = parseKey(m.date), diff = dayDiff(today(), m.date);
  var rel = diff > 0 ? diff + ' 天后' : (diff === 0 ? '今天' : '已过 ' + (-diff) + ' 天');
  return '<button class="ms-item' + (diff < 0 ? ' is-past' : '') + '" data-act="milestone-edit" data-id="' + esc(m.id) + '">' +
    '<span class="ms-date"><b class="num">' + d.getDate() + '</b><small>' + (d.getMonth() + 1) + ' 月</small></span>' +
    '<span class="ms-item-main"><span class="ms-item-title">' + esc(m.title) + '</span>' +
    '<span class="ms-item-sub">' + fmtMilestoneDate(m.date) + (m.note ? ' · ' + esc(m.note) : '') + '</span></span>' +
    '<span class="ms-days' + (diff === 0 ? ' is-today' : '') + '">' + rel + '</span></button>';
}
function renderMilestones() {
  var box = document.getElementById('milestonesCard');
  if (!box) return;
  var ph = currentPhase();
  var all = sortedMilestones();
  var upcoming = upcomingMilestones();
  /* 考后阶段没有自定义节点时保持页面清淡；只要还有即将到来的节点就继续显示 */
  if (!upcoming.length && ph.key !== 'study' && ph.key !== 'sprint') { box.innerHTML = ''; return; }
  /* 有日程时头部用来「管理」，没有日程时直接把「添加」放在头部，空状态只留一行说明 */
  var headBtn = all.length
    ? '<button class="btn-ghost sm" data-act="milestone-list">管理 ' + all.length + '</button>'
    : '<button class="btn-ghost sm accent" data-act="milestone-new">＋ 添加日程</button>';
  var h = '<div class="card ms-card">' +
    '<div class="card-head"><h2 class="card-title">重要日程</h2>' + headBtn + '</div>';
  if (!upcoming.length) {
    h += '<div class="ms-idle">' + (all.length
      ? '暂无即将到来的日程，已过去的节点可在「管理」里回看或修改'
      : '报名、确认、准考证、查分、复试……把重要节点记在这里，倒计时和日历都会同步提醒') + '</div>';
  } else {
    var next = upcoming[0], days = dayDiff(today(), next.date);
    h += '<button class="ms-next' + (days === 0 ? ' is-today' : '') + (days > 0 && days <= 7 ? ' is-soon' : '') +
      '" data-act="milestone-edit" data-id="' + esc(next.id) + '">' +
      '<span class="ms-next-main"><span class="ms-next-k">' + (days === 0 ? '就是今天' : '下一个节点') + '</span>' +
      '<span class="ms-next-title">' + esc(next.title) + '</span>' +
      '<span class="ms-next-date">' + fmtMilestoneDate(next.date) + (next.note ? ' · ' + esc(next.note) : '') + '</span></span>' +
      '<span class="ms-next-num' + (days === 0 ? ' is-today' : '') + '">' +
      (days === 0 ? '<span class="v"><b>今天</b></span>' : '<span class="v"><b class="num">' + days + '</b><small>天后</small></span>') +
      '</span></button>';
    if (upcoming.length > 1) {
      h += '<div class="ms-list">' + upcoming.slice(1, 3).map(milestoneRowHTML).join('') + '</div>';
      if (upcoming.length > 3) h += '<div class="ms-more">还有 ' + (upcoming.length - 3) + ' 个节点，点「管理」查看全部</div>';
    }
  }
  h += '</div>';
  box.innerHTML = h;
}

function renderToday() {
  var ph = currentPhase();
  renderCountdown();
  renderMilestones();
  if (ph.key === 'study') {
    renderPlan();      /* 含待办分区：只在正常备考阶段出现 */
    renderGap();
    renderRecent();
  } else if (ph.key === 'sprint') {
    renderSprintPrep(); /* 考前 2 天：不打卡，只留考前最小清单 */
  } else if (ph.key === 'exam') {
    document.getElementById('planCard').innerHTML = '';
    document.getElementById('gapCard').innerHTML = '';
    document.getElementById('recentCard').innerHTML = '';
  } else if (ph.key === 'post') {
    renderPostDay(ph);
  } else {
    renderResultDay(ph);
  }
}

/* ── 成绩页 ───────────────────────────────────────────── */
var trendKey = 'total';
var trendSel = null;
var subjectSource = 'all'; /* 单科曲线数据来源：all / full / single */
var typeSel = null;       /* 题型趋势当前科目 */
var typeSelManual = false; /* 用户手动切换过后不再自动改选 */
var justAddedId = null;   /* 新增记录的视觉强调 */
var freshTimer = null;
var recordExpanded = false; /* 全部记录默认只展开最近 5 条，按需展开 */
function markFresh(id) {
  justAddedId = id;
  clearTimeout(freshTimer);
  freshTimer = setTimeout(function () { justAddedId = null; }, 1800);
}

function seriesFor(key) {
  return key === 'total' ? totalSeries() : subjectSeries(key);
}
function renderGoalGrid() {
  var s = state.settings;
  var n = recordedCount();
  var goalSum = targetSum();
  var h = '<div class="card">';
  h += '<div class="card-head"><h2 class="card-title">四科目标</h2><span class="card-hint">' +
       (goalSum > 0 ? '目标总分 ' + goalSum : '未设置目标总分') + ' · 已记录 ' + n + '/' + SUBJECTS.length + '</span></div>';
  SUBJECTS.forEach(function (sj) {
    var st = subjectStat(sj.key);
    var gapTxt = !st.has ? '' : (st.gap === null ? '未设置目标' :
      (st.gap > 0 ? '还差 ' + st.gap + ' 分' : (st.gap < 0 ? '已超 ' + Math.abs(st.gap) + ' 分' : '已达成')));
    h += '<div class="gap-item" style="margin-bottom:8px" data-act="pick-subject" data-key="' + sj.key + '">';
    h += '<div class="t"><i style="background:' + sj.color + '"></i>' + sj.name +
         '<span style="margin-left:auto;color:rgba(43,42,51,.42)">最近 ' + (st.has ? st.score + ' 分' : '未记录') +
         (st.has && st.date ? ' · ' + fmtShort(st.date) : '') + '</span></div>';
    h += '<div class="l"><span class="s num">' + (st.has ? st.score : '—') + '<em>/ ' +
         (st.target !== null ? st.target + ' 目标' : sj.max + ' 满分') + '</em></span>' +
         '<span class="d' + (st.gap !== null && st.gap <= 0 ? ' good' : '') + '">' + gapTxt + '</span></div>';
    h += '<div class="bar"><i style="width:' + st.pct.toFixed(1) + '%;background:linear-gradient(90deg,' + sj.color + ',' + sj.color + '99);box-shadow:none"></i></div>';
    h += '</div>';
  });
  h += '<div class="rec-s" style="margin-top:6px">点击单科看曲线' +
       (n === SUBJECTS.length ? '' : ' · 四科齐全后显示总分差距') + '</div></div>';
  document.getElementById('goalGrid').innerHTML = h;
}

function renderTrend() {
  var seg = document.getElementById('trendSeg');
  var opts = [{ k: 'total', n: '总分' }].concat(SUBJECTS.map(function (s) { return { k: s.key, n: s.name }; }));
  var idx = Math.max(0, opts.findIndex(function (o) { return o.k === trendKey; }));
  var html = '<div class="seg-thumb" style="width:calc((100% - 6px)/' + opts.length + ');transform:translateX(' + (idx * 100) + '%)"></div>';
  opts.forEach(function (o) {
    html += '<button class="' + (o.k === trendKey ? 'on' : '') + '" data-act="trend" data-key="' + o.k + '">' + o.n + '</button>';
  });
  seg.innerHTML = html;

  var isTotal = trendKey === 'total';
  var color = isTotal ? '#0A84FF' : SUBJECT_MAP[trendKey].color;
  var totalGoal = targetSum();
  var goal = isTotal ? null : subjectTarget(trendKey);
  /* 总分图上的三条可对照线：个人目标、复试线、录取均分（后两者可在设置修改）；单科图只画该科目标 */
  var trendRefs = [];
  if (isTotal) {
    if (totalGoal > 0) trendRefs.push({ name: TARGET_STYLE.name, value: totalGoal, color: TARGET_STYLE.color, text: TARGET_STYLE.text });
    refLines().forEach(function (l) { trendRefs.push({ name: l.name, value: l.value, color: l.color, text: l.text }); });
  }
  var pts, emptyTip, trendNote, hintText;
  var srcEl = document.getElementById('subjectSource');
  var noteEl = document.getElementById('trendNote');
  var legendEl = document.getElementById('trendLegend');
  if (isTotal) {
    pts = totalSeries(); // 只含四科齐全的完整测试；单科成绩与估算合计都不混入
    if (subjectSource !== 'all') { subjectSource = 'all'; }
    if (srcEl) { srcEl.hidden = true; srcEl.innerHTML = ''; }
    emptyTip = pts.length ? '' : (recordedCount() < SUBJECTS.length
      ? '四科都有成绩后<br>记录一次完整测试，就会显示真实总分曲线'
      : '还没有完整测试<br>记录一次四科齐全的完整测试后显示');
    hintText = pts.length
      ? '仅完整测试（四科齐全）· 共 ' + pts.length + ' 次 · 最近 ' + pts[pts.length - 1].value
      : (recordedCount() < SUBJECTS.length ? '已记录 ' + recordedCount() + '/' + SUBJECTS.length + ' 科' : '暂无完整测试');
    var le = latestEstimatedTotal();
    if (le) {
      var lt = latestTotal();
      trendNote = (lt && le.date === lt.date && Math.abs(le.value - lt.value) < 0.05)
        ? '总分曲线只画完整测试；单科记录不参与，也不会被插值补成曲线。'
        : '单科最近分合计 <b>' + le.value + '</b> 只是估算，未画入曲线；总分曲线只画完整测试。';
    } else {
      trendNote = '总分曲线只画四科齐全的完整测试；单科记录不参与，也不会被插值补成曲线。';
    }
  } else {
    var allPts = subjectSeries(trendKey);
    pts = subjectSeries(trendKey, subjectSource);
    var nFull = allPts.filter(function (p) { return p.full; }).length;
    var nSingle = allPts.length - nFull;
    if (srcEl) {
      srcEl.hidden = false;
      var srcs = [
        { k: 'all', n: '全部', c: allPts.length },
        { k: 'full', n: '完整测试', c: nFull },
        { k: 'single', n: '单科小测', c: nSingle }
      ];
      srcEl.innerHTML = '<span class="src-label">曲线来源</span>' + srcs.map(function (o) {
        return '<button class="src-chip' + (subjectSource === o.k ? ' on' : '') + '" data-act="subject-source" data-source="' + o.k + '">' +
          o.n + ' ' + o.c + '</button>';
      }).join('');
    }
    emptyTip = allPts.length
      ? '当前筛选下没有数据<br>切换为「全部」查看该科全部成绩'
      : '还没有数据<br>点下方按钮记录第一次成绩';
    hintText = pts.length
      ? (subjectSource === 'all' ? '全部来源 · ' : (subjectSource === 'full' ? '仅完整测试 · ' : '仅单科小测 · ')) +
        pts.length + ' 个数据点 · 最近 ' + pts[pts.length - 1].value
      : '当前筛选暂无数据';
    trendNote = '单科曲线含单科小测，以及完整测试里的该科成绩；可用上方筛选分开看，不按年份挑选或省略。';
  }
  document.getElementById('trendChart').innerHTML = lineChart(pts, {
    color: color, goal: goal, refs: trendRefs, sel: trendSel, empty: emptyTip
  });
  if (legendEl) {
    if (isTotal && trendRefs.length) {
      legendEl.hidden = false;
      legendEl.innerHTML = trendRefs.map(function (r) {
        return '<span class="lg-item"><span class="lg-line" style="--c:' + r.color + '"></span>' +
          esc(r.name) + ' <b>' + r.value + '</b></span>';
      }).join('') + '<span class="lg-tip">参考线可在设置修改</span>';
    } else {
      legendEl.hidden = true;
      legendEl.innerHTML = '';
    }
  }
  document.getElementById('trendHint').textContent = hintText;
  if (noteEl) noteEl.innerHTML = trendNote;
}

/* ── 题型得分趋势 ─────────────────────────────────────── */
function partsRecordCount(key) {
  var n = 0;
  state.records.forEach(function (r) {
    if (r && r.type === 'single' && r.subject === key && r.parts) n++;
  });
  return n;
}
function pickTypeSubject() {
  var best = null, bestN = -1;
  SUBJECTS.forEach(function (s) {
    var n = partsRecordCount(s.key);
    if (n > bestN) { bestN = n; best = s.key; }
  });
  return best || 'english';
}
/* 每个题型一条序列：按记录日期升序，value 为该题型得分率(0-100) */
function typeTrendData(key) {
  var rows = questionTypes(key).map(function (q) {
    var max = q.mode === 'count' ? q.count * q.per : q.max;
    return { q: q, max: max, pts: [] };
  });
  var byKey = {};
  rows.forEach(function (r) { byKey[r.q.key] = r; });
  sortedRecords().forEach(function (rec) {
    if (!rec || rec.type !== 'single' || rec.subject !== key || !rec.parts) return;
    var st = partsStat(key, rec.parts);
    st.items.forEach(function (it) {
      var row = byKey[it.q.key];
      if (!row || it.v === null) return;
      row.pts.push({
        date: rec.date, id: rec.id, max: row.max, got: it.got,
        value: row.max ? Math.round(it.got / row.max * 1000) / 10 : 0
      });
    });
  });
  return rows;
}
function typeTrendHintText(rows) {
  var n = rows.reduce(function (m, r) { return Math.max(m, r.pts.length); }, 0);
  if (!n) return '按题型记录后显示';
  return n + ' 次 · 最近得分率';
}
function typeTrendRowHTML(sj, row) {
  var pts = row.pts, last = pts.length ? pts[pts.length - 1] : null;
  var spark = pts.length >= 2
    ? sparkline(pts.map(function (p) { return { value: p.value, date: p.date }; }), sj.color)
    : '<span class="qt-rt-few">' + (pts.length ? '仅 1 次记录' : '暂无记录') + '</span>';
  return '<div class="qt-rt">' +
    '<div class="qt-rt-head"><span class="qt-rt-name">' + row.q.name +
      '</span><span class="qt-rt-val">' + (last ? last.got + '/' + row.max : '—') + '</span></div>' +
    '<div class="qt-rt-spark' + (pts.length >= 2 ? '' : ' is-empty') + '">' + spark + '</div>' +
    '<div class="qt-rt-pct' + (last ? '' : ' is-empty') + '"' + (last ? ' style="color:' + sj.color + '"' : '') + '>' +
      (last ? last.value + '<small>%</small>' : '—') + '</div>' +
    '</div>';
}
function renderTypeTrend() {
  var box = document.getElementById('typeTrendBody');
  var seg = document.getElementById('typeSeg');
  if (!box || !seg) return;
  if (!typeSel || !SUBJECT_MAP[typeSel] || (!typeSelManual && !partsRecordCount(typeSel))) {
    typeSel = pickTypeSubject();
  }
  var idx = Math.max(0, SUBJECTS.findIndex(function (s) { return s.key === typeSel; }));
  var segHtml = '<div class="seg-thumb" style="width:calc((100% - 6px)/' + SUBJECTS.length +
    ');transform:translateX(' + (idx * 100) + '%)"></div>';
  SUBJECTS.forEach(function (s) {
    segHtml += '<button class="' + (s.key === typeSel ? 'on' : '') + '" data-act="type-subject" data-key="' +
      s.key + '">' + s.name + '</button>';
  });

  var rows = typeTrendData(typeSel);
  var any = rows.some(function (r) { return r.pts.length > 0; });
  document.getElementById('typeTrendHint').textContent = typeTrendHintText(rows);
  if (!any) {
    /* 还没有任何题型数据时不需要科目切换，收成一行说明，避免整块虚线空盒 */
    seg.hidden = true;
    box.innerHTML = '<div class="inline-empty">还没有题型数据。记录单科成绩时选「按题型」，这里会按科目显示各题型得分率的变化。</div>';
    return;
  }
  seg.hidden = false;
  seg.innerHTML = segHtml;
  var h = '<div class="qt-rt-list">' + rows.map(function (r) {
    return typeTrendRowHTML(SUBJECT_MAP[typeSel], r);
  }).join('') + '</div>';
  var withData = rows.filter(function (r) { return r.pts.length; });
  var weakest = withData.reduce(function (min, r) {
    var last = r.pts[r.pts.length - 1];
    return (!min || last.value < min.last.value) ? { row: r, last: last } : min;
  }, null);
  if (weakest && weakest.last.value < 100) {
    h += '<div class="qt-rt-foot">最该补 <b>' + weakest.row.q.name + '</b> · 最近 ' +
      weakest.last.got + '/' + weakest.row.max + '（' + weakest.last.value + '%）</div>';
  } else if (weakest) {
    h += '<div class="qt-rt-foot">各题型最近一次都是满分，保持状态</div>';
  }
  box.innerHTML = h;
}

/* ── 强弱项分析：从成绩与题型记录生成下一步建议 ─────────── */
function rateTier(rate) {
  if (rate < 60) return { key: 'low', label: '薄弱' };
  if (rate < 85) return { key: 'mid', label: '待加强' };
  return { key: 'good', label: '较稳' };
}
function subjectMomentumData() {
  return SUBJECTS.map(function (sj) {
    var pts = subjectSeries(sj.key);
    var last = pts.length ? pts[pts.length - 1] : null;
    var prev = pts.length >= 2 ? pts[pts.length - 2] : null;
    return {
      key: sj.key, name: sj.name, color: sj.color, count: pts.length,
      last: last, prev: prev, delta: prev ? round1(last.value - prev.value) : null
    };
  });
}
function analysisData() {
  var allTypes = [];
  SUBJECTS.forEach(function (sj) {
    typeTrendData(sj.key).forEach(function (row) {
      var pts = row.pts;
      if (!pts.length) return;
      var last = pts[pts.length - 1], prev = pts.length >= 2 ? pts[pts.length - 2] : null;
      allTypes.push({
        subject: sj.key, subjectName: sj.name, color: sj.color, q: row.q, max: row.max,
        last: last, prev: prev, delta: prev ? round1(last.value - prev.value) : null,
        tier: rateTier(last.value)
      });
    });
  });
  allTypes.sort(function (a, b) {
    if (a.last.value !== b.last.value) return a.last.value - b.last.value;
    return b.max - a.max;
  });
  var weakTypes = allTypes.filter(function (w) { return w.tier.key !== 'good'; });
  var strongTypes = allTypes.filter(function (w) { return w.tier.key === 'good'; }).sort(function (a, b) {
    if (b.last.value !== a.last.value) return b.last.value - a.last.value;
    return b.max - a.max;
  });
  var momentum = subjectMomentumData();
  var withDelta = momentum.filter(function (m) { return m.delta !== null; });
  var improved = withDelta.slice().sort(function (a, b) { return b.delta - a.delta; })[0] || null;
  var declined = withDelta.slice().sort(function (a, b) { return a.delta - b.delta; })[0] || null;
  if (improved && improved.delta <= 0) improved = null;
  if (declined && declined.delta >= 0) declined = null;
  return {
    allTypes: allTypes, weakTypes: weakTypes, strongTypes: strongTypes,
    momentum: momentum, withDelta: withDelta, improved: improved, declined: declined
  };
}
function renderAnalysis() {
  var box = document.getElementById('analysisCard');
  if (!box) return;
  var ana = analysisData(), weak = ana.weakTypes, strong = ana.strongTypes, all = ana.allTypes, withDelta = ana.withDelta;
  var n = recordedCount();
  var h = '<div class="card ana-card">' +
    '<div class="card-head"><h2 class="card-title">强弱项分析</h2><span class="card-hint">' +
    (all.length || withDelta.length ? '自动分析 · 基于现有记录' : '记录成绩后自动分析') + '</span></div>';

  /* 结论先行：只给一条下一阶段最该做的事 */
  var kicker = '下一阶段最该补', title = '', desc = '';
  if (weak.length) {
    var w = weak[0];
    title = '优先补「' + esc(w.subjectName) + ' · ' + esc(w.q.name) + '」';
    desc = '最近 <b>' + w.last.got + '/' + w.max + '</b>，得分率 <b>' + w.last.value + '%</b>，属于' + w.tier.label + '题型。';
    if (w.delta === null) desc += '目前只有 1 次题型记录，先把这一类题的做法巩固下来。';
    else if (w.delta <= -5) desc += '较上次下降 ' + Math.abs(w.delta) + ' 个百分点，建议先回看错题、找出失分原因。';
    else if (w.delta >= 5) desc += '较上次提高 ' + w.delta + ' 个百分点，继续保持，再集中补一补同类题。';
    else desc += '与上次接近，建议再做一组同类题巩固。';
  } else if (all.length) {
    var low = all[0];
    kicker = '当前判断';
    if (low.last.value >= 100) {
      title = '题型没有明显短板';
      desc = '各题型最近一次都是满分，保持手感，隔几天回顾一次错题就好。';
    } else {
      title = '暂时没有明显薄弱题型';
      desc = '各题型最近得分率都不低于 85%；相对最低的是「' + esc(low.subjectName) + ' · ' + esc(low.q.name) + '」' +
        low.last.value + '%。保持节奏，下一阶段重点看下面有没有退步科目。';
    }
  } else if (n === 0) {
    kicker = '开始记录';
    title = '还没有可分析的科目';
    desc = '先记录单科成绩或一次完整测试；记录单科时选「按题型」，这里会自动定位到薄弱题型。';
  } else {
    var ws = weakestSubject();
    if (ws) {
      title = '先把「' + esc(ws.name) + '」补上来';
      desc = '最近成绩离目标还差 <b>' + ws.gap + ' 分</b>，是当前分差占比最大的科目。记录单科成绩时选「按题型」，下一步就能定位到具体题型。';
    } else {
      title = '再记录一次，就能看出变化';
      desc = '目前没有低于目标的科目，也还没有题型明细。继续记录单科成绩（可选「按题型」），这里会自动指出薄弱项和进步 / 退步科目。';
    }
  }
  h += '<div class="ana-focus"><div class="ana-kicker"><i></i>' + kicker + '</div>' +
    '<div class="ana-focus-title">' + title + '</div><div class="ana-focus-desc">' + desc + '</div></div>';

  /* 薄弱题型：按最近一次得分率从低到高，低于 85% 才列入 */
  h += '<div class="ana-section"><div class="ana-label"><span>薄弱题型</span><em>' +
    (all.length ? '按最近得分率 · 低于 85%' : '按题型记录后显示') + '</em></div>';
  if (!all.length) {
    h += '<div class="ana-hint">还没有题型明细。记录单科成绩时选「按题型」，就能定位到具体模块。</div>';
  } else if (!weak.length) {
    h += '<div class="ana-ok"><i></i><span>暂无明显薄弱题型' + (strong.length ? '，下面的相对优势可以继续保持。' : '。') + '</span></div>';
  } else {
    h += weak.slice(0, 3).map(function (w) {
      return '<div class="ana-type">' +
        '<div class="ana-type-top"><span class="ana-type-name">' + esc(w.subjectName) + ' · ' + esc(w.q.name) + '</span>' +
        '<span class="ana-tier ' + w.tier.key + '">' + w.tier.label + '</span>' +
        '<span class="ana-type-val num">' + w.last.value + '<small>%</small></span></div>' +
        '<div class="ana-bar"><i style="width:' + clamp(w.last.value, 0, 100).toFixed(1) + '%;background:' + w.color + '"></i></div>' +
        '<div class="ana-type-sub">最近 ' + w.last.got + '/' + w.max + ' · ' + fmtShort(w.last.date) +
        (w.delta === null ? ' · 仅 1 次记录' : ' · 较上次 ' + (w.delta > 0 ? '+' : '') + w.delta + ' 个百分点') + '</div></div>';
    }).join('');
    if (weak.length > 3) h += '<div class="ana-hint" style="margin-top:8px">以上是最薄弱的 3 项，共 ' + weak.length + ' 项低于 85%。</div>';
  }
  if (strong.length) {
    h += '<div class="ana-strength"><b>相对优势</b><span>' + strong.slice(0, 2).map(function (w) {
      return esc(w.subjectName) + ' · ' + esc(w.q.name) + ' ' + w.last.value + '%';
    }).join('　') + '</span></div>';
  } else if (all.length) {
    h += '<div class="ana-hint" style="margin-top:9px">暂无达到 85% 的优势题型，先把上面的薄弱项补起来。</div>';
  }
  h += '</div>';

  /* 科目变化：各科最近两次成绩直接相减 */
  h += '<div class="ana-section"><div class="ana-label"><span>进步 / 退步科目</span><em>最近两次成绩对比</em></div>';
  if (!withDelta.length) {
    h += '<div class="ana-hint">每科至少记录两次成绩后，才能比较进步或退步。</div>';
  } else {
    h += '<div class="ana-moves">' + withDelta.map(function (m) {
      var dir = m.delta > 0 ? 'up' : (m.delta < 0 ? 'down' : 'flat');
      var arrow = m.delta > 0 ? '↑' : (m.delta < 0 ? '↓' : '→');
      return '<div class="ana-move"><div class="ana-move-top"><span class="ana-move-name"><i style="background:' + m.color + '"></i>' + m.name + '</span>' +
        '<span class="ana-move-delta ' + dir + '">' + arrow + ' ' + (m.delta > 0 ? '+' : '') + m.delta + ' 分</span></div>' +
        '<span class="ana-move-sub">' + m.prev.value + ' → ' + m.last.value + '</span></div>';
    }).join('') + '</div>';
    var bits = [];
    if (ana.improved) bits.push('<span class="up">进步最大：' + ana.improved.name + ' +' + ana.improved.delta + ' 分</span>');
    if (ana.declined) bits.push('<span class="down">需要留意：' + ana.declined.name + ' ' + ana.declined.delta + ' 分</span>');
    if (!ana.improved && !ana.declined) bits.push('<b>各科与上次相比持平</b>');
    else if (!ana.declined) bits.push('<b>暂无明显退步科目</b>');
    else if (!ana.improved) bits.push('<b>暂无明显进步科目</b>');
    h += '<div class="ana-move-sum">' + bits.join('；') + '。</div>';
    if (withDelta.length < SUBJECTS.length) {
      h += '<div class="ana-hint">其余 ' + (SUBJECTS.length - withDelta.length) + ' 科记录不足 2 次，暂不比较。</div>';
    }
  }
  h += '</div>';
  if (all.length || withDelta.length) {
    h += '<div class="ana-foot">按各科最近两次成绩与各题型最近得分率自动分析；记录较少时仅供参考。</div>';
  }
  h += '</div>';
  box.innerHTML = h;
}

function renderRecordList() {
  var list = sortedRecords().slice().reverse();
  document.getElementById('recordCount').textContent = list.length ? '共 ' + list.length + ' 条' : '';
  var box = document.getElementById('recordList');
  if (!list.length) {
    box.innerHTML = '';
    return;
  }
  var shown = recordExpanded ? list : list.slice(0, 5);
  box.innerHTML = shown.map(recordRowHTML).join('') +
    (shown.length < list.length
      ? '<button class="btn-ghost records-more" data-act="records-more">展开全部 ' + list.length + ' 条记录</button>'
      : '');
}

function renderScores() {
  var hasRecords = recordedCount() > 0;
  /* 还没有成绩时只留「入门引导 + 四科目标」，不显示整屏的空图表与空分析 */
  document.getElementById('scoresOnboard').hidden = hasRecords;
  ['analysisCard', 'trendCard', 'typeTrendCard', 'recordsTitle', 'recordList'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) el.hidden = !hasRecords;
  });
  renderGoalGrid();
  if (hasRecords) {
    renderAnalysis();
    renderTrend();
    renderTypeTrend();
    renderRecordList();
  }
}

/* ── 日历页 ───────────────────────────────────────────── */
var calView = null; // 'YYYY-MM'
var selDay = null;

function monthKeys(view) {
  var p = view.split('-'), y = +p[0], m = +p[1] - 1;
  var first = new Date(y, m, 1);
  var offset = (first.getDay() + 6) % 7; // 周一为第一列
  var start = addDays(first, -offset);
  var out = [];
  for (var i = 0; i < 42; i++) {
    var d = addDays(start, i);
    out.push({ key: keyOf(d), day: d.getDate(), inMonth: d.getMonth() === m });
  }
  return out;
}
function calDotsHTML(dk) {
  var dots = todosOf(dk).slice(0, MAX_TODOS).map(function (x) {
    return '<i class="dot' + (x.done ? ' done' : '') + '"></i>';
  }).join('');
  return dots || '<i class="dot-slot"></i>';
}
function updateCalSub() {
  var p = calView.split('-'), y = +p[0], m = +p[1] - 1;
  var n = 0, d = new Date(y, m, 1);
  while (d.getMonth() === m) { n += todosOf(keyOf(d)).length; d = addDays(d, 1); }
  document.getElementById('calSub').textContent =
    '本月 ' + n + ' 个事项 · 每天最多 ' + MAX_TODOS + ' 个事项';
}
function renderCalendar() {
  var view = calView, p = view.split('-');
  document.getElementById('calMonth').textContent = p[0] + ' 年 ' + (+p[1]) + ' 月';
  document.getElementById('calWeek').innerHTML = ['一', '二', '三', '四', '五', '六', '日']
    .map(function (w) { return '<span>' + w + '</span>'; }).join('');
  var cells = monthKeys(view), t = today();
  var h = cells.map(function (c) {
    var cls = 'cal-cell' + (c.inMonth ? '' : ' out') + (c.key === t ? ' today' : '') + (c.key === selDay ? ' sel' : '');
    return '<div class="' + cls + '" data-act="cal-day" data-d="' + c.key + '">' +
      '<span class="d num">' + c.day + '</span>' +
      '<span class="dots">' + calDotsHTML(c.key) + '</span></div>';
  }).join('');
  document.getElementById('calGrid').innerHTML = h;
  updateCalSub();
  renderDayDetail();
}

function renderDayDetail() {
  var box = document.getElementById('dayDetail');
  if (!selDay) { box.innerHTML = ''; return; }
  var list = todosOf(selDay);
  var doneN = list.filter(function (x) { return x.done; }).length;
  var h = '<div class="card">';
  h += '<div class="card-head"><h2 class="card-title">' + fmtMDW(selDay) + '</h2>' +
       '<span class="card-hint">' + doneN + '/' + list.length + ' 完成' +
       (selDay === today() ? ' · 今天' : '') + '</span></div>';
  if (!list.length) {
    h += '<div class="empty-box">这一天还没有安排</div>';
  } else {
    h += '<div class="todo-list">';
    list.forEach(function (it) {
      h += '<div class="todo-row">';
      h += '<button class="tick' + (it.done ? ' on' : '') + '" data-act="todo-toggle" data-d="' + selDay +
           '" data-id="' + it.id + '" aria-label="完成"><span class="tick-face">' + tickSVG() + '</span></button>';
      h += '<div class="todo-txt' + (it.done ? ' done' : '') + '" data-act="todo-edit" data-d="' + selDay +
           '" data-id="' + it.id + '">' + esc(it.text) + '</div>';
      h += '<span data-act="todo-edit" data-d="' + selDay + '" data-id="' + it.id + '">' + chevSVG() + '</span>';
      h += '</div>';
    });
    h += '</div>';
  }
  if (list.length < MAX_TODOS) {
    h += '<button class="btn-primary" data-act="todo-add" data-d="' + selDay + '">＋ 添加事项</button>';
  } else {
    h += '<div class="card-foot">这一天已满 ' + MAX_TODOS + ' 个事项</div>';
  }
  h += '</div>';
  box.innerHTML = h;
}

/* ── 设置页 ───────────────────────────────────────────── */
var SET_ICO = {
  school: '<path d="M3 9.2 12 4.5l9 4.7-9 4.7-9-4.7Z"/><path d="M6.2 11.4v4.4c0 1.6 2.6 2.8 5.8 2.8s5.8-1.2 5.8-2.8v-4.4"/><path d="M21 9.2v5.2"/>',
  date: '<rect x="3.5" y="5.5" width="17" height="15" rx="4.2"/><path d="M3.5 10.5h17M8.5 3.5v4M15.5 3.5v4"/>',
  schedule: '<path d="M6 21V4"/><path d="M6 5h11l-2.4 3.8L17 13H6"/>',
  export: '<path d="M12 4v10.5"/><path d="m8 7.5 4-3.5 4 3.5"/><path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  import: '<path d="M12 15V4.5"/><path d="m8 11.5 4 3.5 4-3.5"/><path d="M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15"/>',
  local: '<rect x="3.5" y="4.5" width="17" height="5" rx="1.8"/><path d="M5 9.5v8.2A1.7 1.7 0 0 0 6.7 19.4h10.6a1.7 1.7 0 0 0 1.7-1.7V9.5"/><path d="M10 13.4h4"/>',
  seed: '<path d="M12 3.5 13.7 8 18 9.7 13.7 11.4 12 15.9 10.3 11.4 6 9.7 10.3 8Z"/><path d="m18.3 15.4.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z"/>',
  wipe: '<path d="M4.5 6.5h15"/><path d="M9.5 4h5"/><path d="M6.8 6.5 7.6 18.6a1.5 1.5 0 0 0 1.5 1.4h5.8a1.5 1.5 0 0 0 1.5-1.4l.8-12.1"/><path d="M10.2 10.4v6M13.8 10.4v6"/>',
  total: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/>',
  snapshot: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 5v4.2h4.2"/><path d="M12 8.2v4.2l2.8 1.7"/>'
};
function setIcon(name, color, char) {
  var inner = char ? '<span>' + char + '</span>' :
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (SET_ICO[name] || '') + '</svg>';
  return '<span class="set-ico' + (char ? ' char' : '') + '" style="--c:' + color + '">' + inner + '</span>';
}
function renderSettings() {
  var s = state.settings;
  var r = examRangeOf(s);
  var snap = snapshotInfo();
  var msNext = nextMilestone(), msCount = state.milestones.length;
  var exportTxt = state.lastExportAt ? '上次导出 ' + fmtDateTime(state.lastExportAt) : '尚未导出过';
  var h = '';

  h += '<div class="set-group"><h3>目标</h3><div class="set-list">';
  h += '<div class="set-row" data-act="exam-edit">' + setIcon('school', '#0A84FF') +
       '<div class="set-lb">目标院校 / 考试科目<small>' + esc(s.school) + ' · ' + esc(s.major) + '</small></div>' +
       '<div class="set-field">' + chevSVG() + '</div></div>';
  h += '<div class="set-row" data-act="exam-edit">' + setIcon('date', '#9C4BE0') +
       '<div class="set-lb">考试与查分日期' +
       ((s.examPending || (r.scoreDate && s.scorePending)) ? ' ' + pendingTagHTML() : '') +
       '<small>初试 ' + fmtDotRange(r.start, r.end) + ' · ' +
       (r.scoreDate ? '查分 ' + fmtDot(r.scoreDate) : '查分日期未设置') + '</small></div>' +
       '<div class="set-field">' + chevSVG() + '</div></div>';
  h += '<div class="set-row" data-act="milestone-list">' + setIcon('schedule', '#FF9500') +
       '<div class="set-lb">重要日程<small>' + (msNext
         ? '下一个：' + esc(msNext.title) + ' · ' + (dayDiff(today(), msNext.date) === 0 ? '就是今天' : '还有 ' + dayDiff(today(), msNext.date) + ' 天')
         : (msCount ? '共 ' + msCount + ' 个 · 暂无即将到来的节点' : '报名、确认、准考证、查分、复试…')) +
       '</small></div><div class="set-field">' + (msCount ? '<span class="set-count">' + msCount + ' 个</span>' : '') + chevSVG() + '</div></div>';
  h += '</div></div>';

  h += '<div class="set-group"><h3>四科目标分数<span class="set-badge">已记录 ' + recordedCount() + '/' + SUBJECTS.length + ' 科</span></h3><div class="set-list">';
  SUBJECTS.forEach(function (sj) {
    var st = subjectStat(sj.key);
    h += '<div class="set-row">' + setIcon('', sj.color, sj.short) +
         '<div class="set-lb">' + sj.name + '<small>满分 ' + sj.max + ' · ' + (st.has ? '最近 ' + st.score + ' 分' : '未记录') + '</small>' +
         '<small class="set-err" id="err_t_' + sj.key + '" role="alert" hidden></small></div>' +
         '<div class="set-field"><input type="number" inputmode="decimal" step="0.1" min="0" max="' + sj.max + '" data-set="t_' + sj.key + '" aria-label="' + sj.name + '目标分" value="' + (num(s.targets[sj.key]) || 0) + '"><span>分</span></div></div>';
  });
  h += '<div class="set-row">' + setIcon('total', '#0A84FF') +
       '<div class="set-lb">目标总分<small>四科目标之和 · 不是当前成绩</small>' +
       '<small class="set-err" id="err_total" role="alert" hidden></small></div>' +
       '<div class="set-field"><input type="number" inputmode="decimal" step="0.1" min="0" max="500" id="targetTotalInput" data-set="targetTotal" aria-label="目标总分" value="' + targetSum() + '" style="width:74px"><span>/500</span></div></div>';
  h += '</div><div class="set-help">目标总分 = 四科目标之和。改单科，总分实时更新；改总分，按四科当前目标比例自动分配（每科不超过满分，四舍五入到 0.1 分）。某科填 0 表示不设该科目标；留空或越界不会保存，离开输入框会恢复上次有效值。</div></div>';

  h += '<div class="set-group"><h3>参考线<span class="set-badge">总分对照 · 仅作参考</span></h3><div class="set-list">';
  Object.keys(REF_STYLE).forEach(function (rk) {
    var rs = REF_STYLE[rk];
    var rv = num(s.refs[rk]);
    h += '<div class="set-row">' + setIcon('', rs.color, rk === 'retest' ? '复' : '均') +
         '<div class="set-lb">' + rs.name + '<small>' + (rk === 'retest' ? '目标复试线' : '拟录取均分') + ' · 填 0 隐藏</small>' +
         '<small class="set-err" id="err_ref_' + rk + '" role="alert" hidden></small></div>' +
         '<div class="set-field"><input type="number" inputmode="decimal" step="0.1" min="0" max="500" data-set="ref_' + rk + '" aria-label="' + rs.name + '参考线" value="' + (rv === null ? 0 : rv) + '"><span>分</span></div></div>';
  });
  h += '</div><div class="set-help">参考线是自己设置的总分对照线，不是官方公布的分数线。填写 0 可隐藏该线；有效值会立即保存，并同步画在成绩趋势的总分图上，也用于目标差距区对照。</div></div>';

  h += '<div class="set-group"><h3>数据</h3><div class="set-list">';
  h += '<div class="set-row" data-act="data-export">' + setIcon('export', '#0A84FF') +
       '<div class="set-lb">导出数据<small>JSON 备份 · ' + exportTxt + '</small></div>' +
       '<div class="set-field"><span class="set-count">' + state.records.length + ' 条</span>' + chevSVG() + '</div></div>';
  h += '<div class="set-row" data-act="data-import">' + setIcon('import', '#23A85A') +
       '<div class="set-lb">导入数据<small>先预览差异，再选择合并或覆盖</small></div>' +
       '<div class="set-field">' + chevSVG() + '</div></div>';
  h += '<div class="set-row">' + setIcon('local', '#8E8E93') +
       '<div class="set-lb">本机数据<small>成绩 ' + state.records.length + ' 条 · 事项 ' + todoCount() + ' 个 · 日程 ' + msCount +
       ' 个 · 已记录科目 ' + recordedCount() + '/' + SUBJECTS.length + (state.demo ? ' · 当前是示例数据' : '') + '</small></div></div>';
  if (snap) {
    h += '<div class="set-row" data-act="snapshot-restore">' + setIcon('snapshot', '#5856D6') +
         '<div class="set-lb">撤销上次操作<small>' + esc(snap.reason) + ' · ' + fmtDateTime(snap.at) + ' 的快照</small></div>' +
         '<div class="set-field"><span class="link-act">撤销</span></div></div>';
  } else {
    h += '<div class="set-row muted-row">' + setIcon('snapshot', '#8E8E93') +
         '<div class="set-lb">自动快照<small>覆盖导入、清空、重新载入示例前会自动保存，可撤销一次</small></div></div>';
  }
  h += '<div class="set-row" data-act="seed">' + setIcon('seed', '#E07B00') +
       '<div class="set-lb">' + (state.demo ? '重新载入示例' : '载入示例数据') + '<small>用虚构示例替换本机（会先确认并快照）</small></div><div class="set-field">' + chevSVG() + '</div></div>';
  h += '<div class="set-row danger" data-act="wipe">' + setIcon('wipe', '#E5484D') +
       '<div class="set-lb">清空全部数据<small>成绩 / 事项 / 日程 / 设置全部删除（会先确认并快照）</small></div>' +
       '<div class="set-field">' + chevSVG() + '</div></div>';
  h += '</div></div>';

  document.getElementById('settingsGroups').innerHTML = h;
}

/* ── 目标分：校验与分配 ───────────────────────────────── */
function setFieldError(key, msg) {
  var el = document.getElementById('err_' + key);
  if (!el) return;
  el.textContent = msg || '';
  el.hidden = !msg;
  var inp = key === 'total' ? document.getElementById('targetTotalInput') : document.querySelector('[data-set="' + key + '"]');
  if (inp) {
    if (msg) { inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', 'err_' + key); }
    else { inp.removeAttribute('aria-invalid'); inp.removeAttribute('aria-describedby'); }
  }
}
/* 把总分按四科当前目标比例分到各科，每科不超过满分；最大余数法保证合计精确等于 total */
function distributeTotal(total) {
  var cur = state.settings.targets;
  var w = SUBJECTS.map(function (sj) { return Math.max(0, num(cur[sj.key]) || 0); });
  var wSum = w.reduce(function (a, b) { return a + b; }, 0);
  if (wSum <= 0) return null;
  var raws = [], out = {}, given = 0;
  SUBJECTS.forEach(function (sj, i) {
    var x = total * w[i] / wSum;
    var fl = Math.min(sj.max, Math.floor(x * 10) / 10);
    raws.push({ key: sj.key, floor: fl, frac: x - fl, max: sj.max });
  });
  var remain = Math.round((total - raws.reduce(function (a, r) { return a + r.floor; }, 0)) * 10);
  raws.forEach(function (r) { out[r.key] = r.floor; });
  // 先按小数部分大到小补齐；若该科已满则顺延给下一科
  while (remain > 0) {
    var pick = null;
    raws.forEach(function (r) { if (out[r.key] + 0.1 <= r.max + 1e-9 && (pick === null || r.frac > pick.frac)) pick = r; });
    if (!pick) break;
    out[pick.key] = Math.round((out[pick.key] + 0.1) * 10) / 10;
    pick.frac = -1; // 本轮已补过；仍不够再循环时继续参与
    remain--;
  }
  // 若因满分封顶还有余数，逐科再分配
  var guard = 0;
  while (remain > 0 && guard++ < 200) {
    var any = false;
    for (var i = 0; i < SUBJECTS.length && remain > 0; i++) {
      var k = SUBJECTS[i].key;
      if (out[k] + 0.1 <= SUBJECTS[i].max + 1e-9) { out[k] = Math.round((out[k] + 0.1) * 10) / 10; remain--; any = true; }
    }
    if (!any) break;
  }
  SUBJECTS.forEach(function (sj) { out[sj.key] = Math.round((out[sj.key] || 0) * 10) / 10; });
  return out;
}

/* ── 破坏性操作确认 ───────────────────────────────────── */
function confirmSeed() {
  var hasReal = !state.demo && (state.records.length > 0 || todoCount() > 0 || state.milestones.length > 0);
  var h = '<div class="sheet-title">' + (state.demo ? '重新载入示例' : '载入示例数据') + '</div>' +
    '<div class="sheet-sub">示例只用于演示界面，包含虚构的 11 条成绩、几条示例待办和 3 个示例日程，不是真实档案。</div>' +
    (hasReal
      ? '<div class="imp-warn">本机当前有 ' + state.records.length + ' 条成绩、' + todoCount() + ' 个待办、' + state.milestones.length +
        ' 个日程。继续会用示例替换它们（设置也会回到默认），示例与真实档案不会混合存放。</div>'
      : '<div class="imp-warn">当前本机没有真实成绩、待办和日程；示例会被明确标记为「示例数据」。</div>') +
    '<div class="imp-note">继续前会自动给当前本机状态留一份快照，可在设置页「撤销上次操作」恢复一次。</div>' +
    '<button class="btn-primary danger-btn" id="sdOk">确认载入示例（替换本机）</button>' +
    '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost" id="sdCancel">取消</button></div>' + sheetFoot();
  openSheet(h, function (root) {
    root.querySelector('#sdCancel').onclick = closeSheet;
    root.querySelector('#sdOk').onclick = function () {
      var snapOk = takeSnapshot('载入示例数据前');
      state = seed(); // seed() 自带 demo:true
      save(); refresh(); closeSheet();
      toast('已载入示例数据' + (snapOk ? ' · 可在设置撤销' : '（快照保存失败）'));
    };
  });
}
function confirmRestoreSnapshot() {
  var snap = snapshotInfo();
  if (!snap) { toast('没有可撤销的快照'); renderSettings(); return; }
  var ss = normalizeState(JSON.parse(JSON.stringify(snap.state)));
  var h = '<div class="sheet-title">撤销上次操作</div>' +
    '<div class="sheet-sub">将恢复到 ' + esc(fmtDateTime(snap.at)) + ' 的快照（' + esc(snap.reason) + '）</div>' +
    '<div class="backup-preview">' +
    bpRow('快照里的成绩', ss.records.length + ' 条') +
    bpRow('快照里的待办', todoTotalOf(ss.todos) + ' 个') +
    bpRow('快照里的日程', (ss.milestones || []).length + ' 个') +
    bpRow('快照类型', ss.demo ? '示例数据' : '真实档案（本机）') +
    bpRow('当前状态', state.demo ? '示例数据' : '真实档案', 'warn') +
    '</div>' +
    '<div class="imp-note">恢复前会把当前状态也存为快照，所以撤销一步之后还能再撤销回来（仅保留最近一份）。</div>' +
    '<button class="btn-primary" id="rsOk">确认恢复快照</button>' +
    '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost" id="rsCancel">取消</button></div>' + sheetFoot();
  openSheet(h, function (root) {
    root.querySelector('#rsCancel').onclick = closeSheet;
    root.querySelector('#rsOk').onclick = function () {
      if (restoreLatestSnapshot()) { closeSheet(); toast('已恢复到上次操作前'); }
      else { toast('恢复失败，快照不可用'); }
    };
  });
}

/* ── 数据备份：导出 / 导入 ─────────────────────────────── */
function buildBackup() {
  return {
    app: 'kaoyan-workbench',
    schema: STORE_KEY,
    version: STATE_VERSION,
    exportedAt: new Date().toISOString(),
    data: JSON.parse(JSON.stringify(state))
  };
}
function backupText() { return JSON.stringify(buildBackup(), null, 2); }

function exportData() {
  state.lastExportAt = new Date().toISOString();
  if (!save()) { toast('本机存储不可用，导出内容仍可用'); }
  var text = backupText();
  var name = 'kaoyan-workbench-' + nowStamp() + '.json';
  try {
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
    renderSettings();
    toast('已导出 ' + state.records.length + ' 条成绩 · ' + name);
  } catch (e) {
    toast('导出失败，请重试');
  }
}

/* 备份文件校验 + 归一化：坏数据被过滤，不会污染本机存档 */
function normalizeImportedRecords(arr) {
  var out = [], seen = {}, ignored = 0;
  (Array.isArray(arr) ? arr : []).forEach(function (r) {
    if (!r || typeof r !== 'object') { ignored++; return; }
    if (!validDateKey(r.date)) { ignored++; return; }
    var obj = null;
    if (r.type === 'single') {
      if (!SUBJECT_MAP[r.subject]) { ignored++; return; }
      var pIn = normParts(r.subject, r.parts);
      var sc = pIn ? readParts(r.subject, pIn).total : scoreOf(r.subject, r.score);
      if (sc === null) { ignored++; return; }
      obj = { id: '', date: r.date, type: 'single', subject: r.subject, score: sc };
      if (pIn) obj.parts = pIn;
    } else if (r.type === 'full') {
      var cols = {}, filled = 0;
      SUBJECTS.forEach(function (sj) {
        var v = scoreOf(sj.key, r[sj.key]);
        cols[sj.key] = v;
        if (v !== null) filled++;
      });
      if (!filled) { ignored++; return; }
      obj = { id: '', date: r.date, type: 'full' };
      SUBJECTS.forEach(function (sj) { obj[sj.key] = cols[sj.key]; });
    } else { ignored++; return; }
    if (r.year !== null && r.year !== undefined && r.year !== '') {
      var y = num(r.year);
      if (y !== null && Math.round(y) === y && y >= 1990 && y <= 2100) obj.year = Math.round(y);
    }
    if (typeof r.note === 'string' && r.note.trim()) obj.note = r.note.trim().slice(0, 200);
    var id = (typeof r.id === 'string' && r.id && !seen[r.id]) ? r.id : uid();
    seen[id] = true;
    obj.id = id;
    out.push(obj);
  });
  return { records: out, ignored: ignored };
}
function normalizeImportedChecks(c) {
  var out = {};
  if (!c || typeof c !== 'object') return out;
  Object.keys(c).forEach(function (dk) {
    if (!validDateKey(dk) || !c[dk] || typeof c[dk] !== 'object') return;
    var day = {};
    SUBJECTS.forEach(function (sj) { if (c[dk][sj.key]) day[sj.key] = true; });
    if (Object.keys(day).length) out[dk] = day;
  });
  return out;
}
function recordedCountOf(records) {
  var seen = {};
  records.forEach(function (r) {
    if (r.type === 'single') seen[r.subject] = true;
    else SUBJECTS.forEach(function (sj) { if (r[sj.key] !== null && r[sj.key] !== undefined) seen[sj.key] = true; });
  });
  return SUBJECTS.filter(function (sj) { return seen[sj.key]; }).length;
}
function normalizeImportedState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  var d = (raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)) ? raw.data : raw;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  var hasKnown = Array.isArray(d.records) ||
    (d.settings && typeof d.settings === 'object') ||
    (d.todos && typeof d.todos === 'object') ||
    Array.isArray(d.milestones);
  if (!hasKnown) return null;

  var src = (d.settings && typeof d.settings === 'object') ? d.settings : {};
  var impStart = validDateKey(src.examStart) ? src.examStart
    : (validDateKey(src.examDate) ? src.examDate : DEFAULT_SETTINGS.examStart);
  var impEnd = validDateKey(src.examEnd) && src.examEnd >= impStart ? src.examEnd : keyOf(addDays(parseKey(impStart), 1));
  var settings = {
    school: (typeof src.school === 'string' && src.school.trim()) ? src.school.trim().slice(0, 24) : DEFAULT_SETTINGS.school,
    major: (typeof src.major === 'string' && src.major.trim()) ? src.major.trim().slice(0, 24) : DEFAULT_SETTINGS.major,
    examDate: impStart,
    examStart: impStart,
    examEnd: impEnd,
    scoreDate: validDateKey(src.scoreDate) ? src.scoreDate : DEFAULT_SETTINGS.scoreDate,
    examPending: src.examPending !== false,
    scorePending: src.scorePending !== false,
    targets: {},
    refs: {}
  };
  SUBJECTS.forEach(function (sj) {
    var t = num((src.targets || {})[sj.key]);
    settings.targets[sj.key] = t === null ? DEFAULT_SETTINGS.targets[sj.key] : clamp(t, 0, sj.max);
  });
  Object.keys(REF_STYLE).forEach(function (k) {
    var rv = num((src.refs || {})[k]);
    settings.refs[k] = rv === null ? DEFAULT_SETTINGS.refs[k] : clamp(rv, 0, 500);
  });

  var rec = normalizeImportedRecords(d.records);
  var todos = normTodos(d.todos);
  var checks = normalizeImportedChecks(d.checks);
  var study = (d.study && typeof d.study === 'object' && !Array.isArray(d.study)) ? JSON.parse(JSON.stringify(d.study)) : {};
  var prepChecks = normPrepChecks(d.prepChecks);
  var finalResult = normFinalResult(d.finalResult);
  var milestones = normMilestones(d.milestones);
  var out = {
    v: STATE_VERSION, demo: false, settings: settings, records: rec.records, study: study,
    checks: checks, prepChecks: prepChecks, finalResult: finalResult, todos: todos,
    milestones: milestones,
    lastExportAt: (raw.exportedAt && !isNaN(new Date(raw.exportedAt).getTime())) ? String(raw.exportedAt) : null
  };

  var singles = 0, fulls = 0, todoTotal = 0;
  out.records.forEach(function (r) { if (r.type === 'full') fulls++; else singles++; });
  Object.keys(todos).forEach(function (k) { todoTotal += todos[k].length; });
  var targetSum = 0;
  SUBJECTS.forEach(function (sj) { targetSum += settings.targets[sj.key] || 0; });

  var warnings = [];
  if (rec.ignored) warnings.push('已忽略 ' + rec.ignored + ' 条无效成绩');
  if (raw.exportedAt && isNaN(new Date(raw.exportedAt).getTime())) warnings.push('备份时间格式异常');

  return {
    state: out,
    stats: {
      records: out.records.length, singles: singles, fulls: fulls,
      todos: todoTotal, todoDays: Object.keys(todos).length,
      checkDays: Object.keys(checks).length,
      prepChecks: Object.keys(prepChecks).filter(function (k) { return prepChecks[k]; }).length,
      finalResult: finalResult,
      milestones: milestones.length,
      demo: d.demo === true,
      recorded: recordedCountOf(out.records),
      targetSum: Math.round(targetSum * 10) / 10
    },
    meta: {
      exportedAt: raw.exportedAt ? String(raw.exportedAt) : null,
      version: raw.version !== undefined ? String(raw.version) : null
    },
    warnings: warnings
  };
}
function parseBackup(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  var raw;
  try { raw = JSON.parse(text); } catch (e) { return null; }
  return normalizeImportedState(raw);
}

/* 合并导入：保留本机设置与现有数据，补充备份里的成绩 / 打勾 / 缺的事项 */
function mergeImportedState(cur, imp) {
  var out = JSON.parse(JSON.stringify(cur));
  out.v = STATE_VERSION;
  var ids = {};
  out.records.forEach(function (r) { if (r && r.id) ids[r.id] = true; });
  imp.records.forEach(function (r) {
    if (!r || !r.id || ids[r.id]) return;
    ids[r.id] = true;
    out.records.push(JSON.parse(JSON.stringify(r)));
  });
  Object.keys(imp.todos).forEach(function (dk) {
    var list = out.todos[dk] || (out.todos[dk] = []);
    var texts = {};
    list.forEach(function (t) { texts[t.text] = true; });
    imp.todos[dk].forEach(function (t) {
      if (list.length >= MAX_TODOS || texts[t.text]) return;
      list.push({ id: uid(), text: t.text, done: !!t.done });
      texts[t.text] = true;
    });
  });
  Object.keys(imp.checks).forEach(function (dk) {
    var curC = out.checks[dk] || (out.checks[dk] = {});
    SUBJECTS.forEach(function (sj) { if (imp.checks[dk][sj.key]) curC[sj.key] = true; });
  });
  Object.keys(imp.study || {}).forEach(function (k) {
    if (!(k in out.study)) out.study[k] = imp.study[k];
  });
  /* 重要日程：同一 id 不重复，同名同日也跳过，避免合并同一节点时出现两份 */
  out.milestones = Array.isArray(out.milestones) ? out.milestones : [];
  var msIds = {}, msKeys = {};
  out.milestones.forEach(function (m) {
    msIds[m.id] = true;
    msKeys[m.title.toLowerCase() + '\u0000' + m.date] = true;
  });
  (imp.milestones || []).forEach(function (m) {
    var key = m.title.toLowerCase() + '\u0000' + m.date;
    if (msIds[m.id] || msKeys[key] || out.milestones.length >= MAX_MILESTONES) return;
    msIds[m.id] = true;
    msKeys[key] = true;
    out.milestones.push(JSON.parse(JSON.stringify(m)));
  });
  out.milestones = normMilestones(out.milestones);
  return out;
}
function applyBackup(backup, mode) {
  if (!backup || !backup.state) return false;
  var imp = JSON.parse(JSON.stringify(backup.state));
  /* 覆盖或合并前先给「当前档案」留一份单槽快照，误操作可撤销一次 */
  takeSnapshot(mode === 'merge' ? '合并导入前' : '覆盖导入前');
  state = (mode === 'merge') ? mergeImportedState(state, imp) : imp;
  if (state.demo === true) state.demo = false;
  if (!save()) { toast('导入内容已载入内存，但写入本机失败，请先导出备份'); }
  refresh();
  return true;
}

/* 导入预览弹层 */
function bpRow(k, v, cls) {
  return '<div class="bp-row' + (cls ? ' ' + cls : '') + '"><span class="bp-k">' + k + '</span><span class="bp-v">' + v + '</span></div>';
}
function signedDelta(d) {
  if (!d) return '';
  return '<span class="imp-delta ' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '+' : '') + d + '</span>';
}
function importSheet(backup) {
  var st = backup.stats, meta = backup.meta;
  var target = backup.state.settings;
  var cur = state;
  var curTodos = todoTotalOf(cur), impTodos = st.todos;
  var curFulls = cur.records.filter(function (r) { return r.type === 'full'; }).length;
  var curRec = cur.records.length;
  var curTarget = targetSum();
  var curSettings = cur.settings;
  var demoNow = cur.demo === true;
  var mode = 'replace';
  var impRange = examRangeOf(target);
  var mergePreview = mergeImportedState(cur, backup.state);
  var mergeAddRecords = mergePreview.records.length - cur.records.length;
  var mergeAddTodos = todoTotalOf(mergePreview) - curTodos;
  var mergeAddMilestones = mergePreview.milestones.length - cur.milestones.length;
  var h = '<div class="sheet-title">导入数据</div>' +
    '<div class="sheet-sub">' + (meta.exportedAt ? '备份时间 ' + esc(fmtDateTime(meta.exportedAt)) + ' · ' : '') +
    '请先核对下面「本机 → 备份」的差异，再选择方式</div>';
  if (demoNow) {
    h += '<div class="imp-warn">本机当前是示例数据，只能覆盖，不会把示例混入你的档案。</div>';
  }
  if (st.demo) h += '<div class="imp-warn">这份备份来自示例数据，不是真实成绩，请勿当作档案导入。</div>';
  h += '<div class="imp-compare">' +
    '<div class="imp-cmp-head"><span>对比项</span><span>本机</span><span>备份</span><span>变化</span></div>' +
    '<div class="imp-cmp-row"><span>成绩记录</span><b>' + curRec + '</b><b>' + st.records + '</b>' + signedDelta(st.records - curRec) + '</div>' +
    '<div class="imp-cmp-row"><span>完整测试</span><b>' + curFulls + '</b><b>' + st.fulls + '</b>' + signedDelta(st.fulls - curFulls) + '</div>' +
    '<div class="imp-cmp-row"><span>待办事项</span><b>' + curTodos + '</b><b>' + impTodos + '</b>' + signedDelta(impTodos - curTodos) + '</div>' +
    '<div class="imp-cmp-row"><span>重要日程</span><b>' + cur.milestones.length + '</b><b>' + st.milestones + '</b>' + signedDelta(st.milestones - cur.milestones.length) + '</div>' +
    '<div class="imp-cmp-row"><span>已记录科目</span><b>' + recordedCount() + ' / 4</b><b>' + st.recorded + ' / 4</b>' + signedDelta(st.recorded - recordedCount()) + '</div>' +
    '<div class="imp-cmp-row"><span>目标总分</span><b>' + (curTarget > 0 ? curTarget : '未设置') + '</b><b>' + (st.targetSum > 0 ? st.targetSum : '未设置') + '</b>' + signedDelta(st.targetSum - curTarget) + '</div>' +
    '</div>';
  h += '<div class="backup-preview">';
  h += bpRow('备份里的目标', esc(target.school) + ' · ' + esc(target.major) + ' · 目标总分 ' + (st.targetSum > 0 ? st.targetSum : '未设置'));
  h += bpRow('备份里的日期', '初试 ' + fmtDotRange(impRange.start, impRange.end) + ' · ' +
    (impRange.scoreDate ? '查分 ' + fmtDot(impRange.scoreDate) : '查分未设置'));
  h += bpRow('备份里的日程', st.milestones ? '共 ' + st.milestones + ' 个重要节点' : '无重要日程');
  backup.warnings.forEach(function (w) { h += bpRow('提示', esc(w), 'warn'); });
  h += '</div>';
  h += '<div class="field"><label>导入方式</label><div class="seg-btn" id="impMode">' +
       '<button class="on" data-m="replace">覆盖导入</button><button data-m="merge"' + (demoNow ? ' disabled' : '') + '>合并导入</button></div></div>';
  h += '<div class="imp-note" id="impNote"></div>';
  h += '<button class="btn-primary" id="impOk">确认覆盖本机数据</button>' +
       '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost" id="impCancel">取消，不改动本机</button></div>' + sheetFoot();
  openSheet(h, function (root) {
    var noteEl = root.querySelector('#impNote');
    var okEl = root.querySelector('#impOk');
    var notes = {
      replace: '覆盖：用备份的 ' + st.records + ' 条成绩替换本机现有 ' + curRec + ' 条，同时替换待办、日程、设置与日期。本机会先自动保存一份可撤销快照（仅保留最近一次）。',
      merge: '合并：保留本机 ' + curRec + ' 条成绩和现有设置，将补充 ' + mergeAddRecords + ' 条成绩、' +
        Math.max(0, mergeAddTodos) + ' 个待办、' + Math.max(0, mergeAddMilestones) + ' 个日程，并保留备份里多出的打勾记录；同一 id 不重复。'
    };
    var labels = { replace: st.demo ? '确认导入示例（覆盖本机）' : '确认覆盖本机数据', merge: '确认合并导入' };
    function syncMode() {
      noteEl.textContent = notes[mode];
      okEl.textContent = labels[mode];
      okEl.classList.toggle('danger-btn', mode === 'replace');
    }
    root.querySelectorAll('#impMode button').forEach(function (b) {
      b.onclick = function () {
        mode = b.getAttribute('data-m');
        root.querySelectorAll('#impMode button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        syncMode();
      };
    });
    syncMode();
    root.querySelector('#impOk').onclick = function () {
      /* 两段式确认：覆盖是破坏性操作，第一次点只提醒，第二次才执行 */
      if (mode === 'replace' && !okEl.getAttribute('data-armed')) {
        okEl.setAttribute('data-armed', '1');
        okEl.textContent = '再点一次，确认覆盖本机现有数据';
        noteEl.textContent = '覆盖将替换本机现有 ' + curRec + ' 条成绩和全部设置；本机会先留一份快照，可在设置里撤销一次。';
        return;
      }
      if (!applyBackup(backup, mode)) { toast('导入失败'); return; }
      closeSheet();
      toast(mode === 'merge' ? '已合并备份 · 共 ' + state.records.length + ' 条成绩'
        : '已导入 ' + state.records.length + ' 条成绩 · 可在设置撤销一次');
    };
    root.querySelector('#impCancel').onclick = closeSheet;
  });
}

/* 选择备份文件（iOS 走「文件」App） */
function pickImportFile() {
  var inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.style.display = 'none';
  var handled = false;
  inp.onchange = function () {
    handled = true;
    var f = inp.files && inp.files[0];
    if (inp.parentNode) inp.parentNode.removeChild(inp);
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) { toast('备份文件过大（超过 2MB）'); return; }
    var fr = new FileReader();
    fr.onload = function () {
      var backup = parseBackup(String(fr.result || ''));
      if (!backup) { toast('不是有效的备份文件'); return; }
      importSheet(backup);
    };
    fr.onerror = function () { toast('读取文件失败，请重试'); };
    fr.readAsText(f);
  };
  document.body.appendChild(inp);
  inp.click();
  setTimeout(function () {
    if (!handled && inp.parentNode) inp.parentNode.removeChild(inp);
  }, 60000);
}

/* ── 弹层 ─────────────────────────────────────────────── */
var sheetOpen = false;
function openSheet(html, mount) {
  var root = document.getElementById('sheetRoot');
  var body = document.getElementById('sheetBody');
  body.innerHTML = html;
  root.classList.add('on');
  root.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  sheetOpen = true;
  if (mount) mount(body);
}
function closeSheet() {
  if (!sheetOpen) return;
  var root = document.getElementById('sheetRoot');
  root.classList.remove('on');
  root.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  sheetOpen = false;
  setTimeout(function () { if (!sheetOpen) document.getElementById('sheetBody').innerHTML = ''; }, 430);
}
function sheetFoot(extra) {
  return '<div style="height:6px"></div>' + (extra || '');
}

/* 添加/编辑事项（每天最多 MAX_TODOS 条） */
function setTodos(dk, arr) {
  arr = arr.filter(function (x) { return x && x.text; }).slice(0, MAX_TODOS);
  if (arr.length) state.todos[dk] = arr;
  else delete state.todos[dk];
}
function todoSheet(dk, id) {
  var list = todosOf(dk);
  var item = id ? (list.filter(function (x) { return x.id === id; })[0] || null) : null;
  if (!item && list.length >= MAX_TODOS) {
    toast('这一天已满 ' + MAX_TODOS + ' 个事项');
    return;
  }
  var h = '<div class="sheet-title">' + (item ? '编辑事项' : '添加事项') + '</div>' +
    '<div class="sheet-sub">' + fmtMDW(dk) + ' · 已有 ' + list.length + '/' + MAX_TODOS + ' 个</div>' +
    '<div class="field"><label>事项内容</label><textarea id="tdText" placeholder="例如：数学 2019 真题第二遍 + 专业课第 5 章">' +
    esc(item ? item.text : '') + '</textarea></div>' +
    '<button class="btn-primary" id="tdSave">保存</button>';
  if (item) {
    h += '<div class="btn-row" style="margin-top:9px">' +
      '<button class="btn-ghost" id="tdToggle">' + (item.done ? '标记为未完成' : '标记为已完成') + '</button>' +
      '<button class="btn-ghost danger" id="tdDel">删除事项</button></div>';
  }
  openSheet(h, function (root) {
    var ta = root.querySelector('#tdText');
    setTimeout(function () { ta.focus(); }, 260);
    root.querySelector('#tdSave').onclick = function () {
      var v = ta.value.trim();
      if (!v) { toast('请输入事项内容'); return; }
      if (item) {
        setTodos(dk, todosOf(dk).map(function (x) {
          return x.id === item.id ? { id: x.id, text: v, done: !!x.done } : x;
        }));
      } else {
        if (todosOf(dk).length >= MAX_TODOS) { toast('已满 ' + MAX_TODOS + ' 个'); return; }
        setTodos(dk, todosOf(dk).concat([{ id: uid(), text: v, done: false }]));
      }
      save(); closeSheet(); renderTodoViews(dk);
      toast('已保存 · ' + todosOf(dk).length + '/' + MAX_TODOS + ' 条');
    };
    var tg = root.querySelector('#tdToggle');
    if (tg) tg.onclick = function () {
      setTodos(dk, todosOf(dk).map(function (x) {
        return x.id === item.id ? { id: x.id, text: x.text, done: !x.done } : x;
      }));
      save(); closeSheet(); renderTodoViews(dk);
      toast(!item.done ? '已标记完成' : '已标记未完成');
    };
    var dl = root.querySelector('#tdDel');
    if (dl) dl.onclick = function () {
      setTodos(dk, todosOf(dk).filter(function (x) { return x.id !== item.id; }));
      save(); closeSheet(); renderTodoViews(dk); toast('已删除');
    };
  });
}

/* 重要日程：列表管理弹层 */
function milestoneListSheet() {
  var all = sortedMilestones();
  var t = today();
  var up = all.filter(function (m) { return m.date >= t; });
  var list = up.concat(all.filter(function (m) { return m.date < t; }).reverse());
  var h = '<div class="sheet-title">重要日程</div>' +
    '<div class="sheet-sub">已记录 ' + all.length + ' 个节点 · 即将到来 ' + up.length + ' 个。首页会显示最近的一个和剩余天数。</div>';
  if (!list.length) {
    h += '<div class="empty-box ms-empty">还没有日程<br>把报名、确认、准考证、查分、复试等节点记在这里，首页就不会错过。</div>';
  } else {
    h += '<div class="ms-manage-list">' + list.map(milestoneRowHTML).join('') + '</div>';
  }
  h += '<button class="btn-primary" data-act="milestone-new" style="margin-top:14px">＋ 添加日程</button>' +
    '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost" id="msDone">完成</button></div>' + sheetFoot();
  openSheet(h, function (root) {
    root.querySelector('#msDone').onclick = closeSheet;
  });
}

/* 添加 / 编辑 / 删除重要日程 */
function milestoneSheet(id) {
  var item = id ? (state.milestones.filter(function (x) { return x.id === id; })[0] || null) : null;
  /* 从示例数据进入时，清空示例后原来的日程已不存在：直接打开添加表单，不把用户挡在门外 */
  if (id && !item) { toast('示例日程已清空，记下你自己的日程吧'); id = null; }
  var h = '<div class="sheet-title">' + (item ? '编辑日程' : '添加重要日程') + '</div>' +
    '<div class="sheet-sub">记下报名、确认、准考证、查分、复试等节点，首页帮你倒计时。</div>';
  if (!item) {
    h += '<div class="field"><label>常用节点<span class="lab-opt">点一下填入名称，日期按官方通知填</span></label><div class="ms-tpl" id="msTpl">' +
      MILESTONE_TPL.map(function (t) { return '<button type="button" data-t="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') +
      '</div></div>';
  }
  h += '<div class="field"><label for="msTitle">日程名称</label>' +
    '<input type="text" id="msTitle" maxlength="' + MAX_MILESTONE_TITLE + '" autocomplete="off" placeholder="例如：网上确认" value="' + esc(item ? item.title : '') + '"></div>' +
    '<div class="field"><label for="msDate">日期</label>' +
    '<input type="date" id="msDate" value="' + esc(item ? item.date : '') + '"></div>' +
    '<div class="field"><label for="msNote">备注<span class="lab-opt">选填</span></label>' +
    '<input type="text" id="msNote" maxlength="' + MAX_MILESTONE_NOTE + '" autocomplete="off" placeholder="例如：报考点网上确认，上传材料" value="' + esc(item ? item.note : '') + '"></div>' +
    '<button class="btn-primary" id="msSave">' + (item ? '保存修改' : '保存日程') + '</button>';
  if (item) {
    h += '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost danger" id="msDel">删除日程</button></div>';
  }
  h += sheetFoot();
  openSheet(h, function (root) {
    var titleEl = root.querySelector('#msTitle'), dateEl = root.querySelector('#msDate'), noteEl = root.querySelector('#msNote');
    var tpl = root.querySelector('#msTpl');
    if (tpl) {
      tpl.onclick = function (e) {
        var b = e.target.closest && e.target.closest('button[data-t]');
        if (!b) return;
        titleEl.value = b.getAttribute('data-t');
        titleEl.focus();
      };
    }
    root.querySelector('#msSave').onclick = function () {
      var title = titleEl.value.trim().replace(/\s+/g, ' ').slice(0, MAX_MILESTONE_TITLE);
      var date = dateEl.value, note = noteEl.value.trim().slice(0, MAX_MILESTONE_NOTE);
      if (!title) { toast('请填写日程名称'); titleEl.focus(); return; }
      if (!validDateKey(date)) { toast('请选择日程日期'); dateEl.focus(); return; }
      if (milestoneDuplicate(title, date, item ? item.id : null)) { toast('已有同名同日的日程'); return; }
      if (item) {
        item.title = title; item.date = date; item.note = note;
      } else {
        if (state.milestones.length >= MAX_MILESTONES) { toast('最多记录 ' + MAX_MILESTONES + ' 个日程'); return; }
        state.milestones.push({ id: uid(), title: title, date: date, note: note });
      }
      state.milestones = normMilestones(state.milestones);
      if (!save()) return;
      closeSheet();
      refresh();
      var diff = dayDiff(today(), date);
      toast(item ? '已保存日程' : (diff > 0 ? '已添加日程 · ' + diff + ' 天后' : (diff === 0 ? '已添加日程 · 就是今天' : '已添加日程')));
    };
    var del = root.querySelector('#msDel');
    if (del) {
      del.onclick = function () {
        state.milestones = state.milestones.filter(function (x) { return x.id !== item.id; });
        if (!save()) return;
        closeSheet();
        refresh();
        toast('已删除日程');
      };
    }
  });
}

/* 记录成绩 */
/* 真题年份选择：今年、明年及前 5 年快选 + 手动输入 */
function yearField(r) {
  var cur = new Date().getFullYear();
  var latest = cur + 1;
  var y = num(r.year);
  var h = '<div class="field"><label>真题年份<span class="lab-opt">选填 · 做真题时填</span></label><div class="year-row">';
  for (var i = 0; i < 7; i++) {
    var yy = latest - i;
    h += '<button class="year-chip' + (y === yy ? ' on' : '') + '" data-y="' + yy + '">' + yy + '</button>';
  }
  h += '<input type="number" inputmode="numeric" id="rcYear" placeholder="其他年份" maxlength="4" value="' + (y === null ? '' : y) + '">';
  h += '</div></div>';
  return h;
}
function noteField(r) {
  return '<div class="field"><label>备注<span class="lab-opt">选填</span></label>' +
    '<textarea class="sm" id="rcNote" placeholder="例如：概率大题全错、时间不够没做完">' + esc(r.note || '') + '</textarea></div>';
}
/* 年份/备注读取与校验 */
function readYear(root) {
  var el = root.querySelector('#rcYear');
  if (!el || el.value.trim() === '') return { ok: true, year: null };
  var y = num(el.value);
  if (y === null || Math.round(y) !== y || y < 1990 || y > 2100) return { ok: false, year: null };
  return { ok: true, year: Math.round(y) };
}

function recordSheet(rec) {
  var editing = !!rec;
  var type = editing ? rec.type : 'full';
  var r = editing ? rec : { date: today(), type: 'full', subject: 'math', score: '' };
  /* 单科录入方式：parts = 按题型填对题数/得分；score = 直接填单科总分 */
  var singleMode = (editing && type === 'single' && rec.parts) ? 'parts'
    : (editing && type === 'single' ? 'score' : 'parts');
  var partVals = {};
  function initPartVals() {
    partVals = {};
    if (editing && rec.parts && rec.subject === r.subject) {
      questionTypes(r.subject).forEach(function (q) {
        if (rec.parts[q.key] !== undefined && rec.parts[q.key] !== null) partVals[q.key] = rec.parts[q.key];
      });
    }
  }
  initPartVals();

  function collectParts(root) {
    var raw = {};
    root.querySelectorAll('input[data-qt]').forEach(function (i) {
      raw[i.getAttribute('data-qt')] = i.value === '' ? null : num(i.value);
    });
    return raw;
  }
  function body() {
    var h = '<div class="sheet-title">' + (editing ? '编辑记录' : '记录成绩') + '</div>' +
      '<div class="sheet-sub">' + (type === 'full' ? '一次完整测试，自动计算总分' : '单科测试：可按题型填答对题数，自动折算得分') + '</div>';
    if (!editing) {
      h += '<div class="seg-btn"><button class="' + (type === 'full' ? 'on' : '') + '" data-t="full">完整测试</button>' +
           '<button class="' + (type === 'single' ? 'on' : '') + '" data-t="single">单科成绩</button></div>';
    }
    h += '<div class="field"><label>日期</label><input type="date" id="rcDate" value="' + r.date + '"></div>';
    h += yearField(r);
    if (type === 'full') {
      h += '<div class="field"><label>各科分数</label><div class="field-grid">';
      SUBJECTS.forEach(function (sj) {
        h += '<div class="field-inline"><input type="number" inputmode="decimal" data-k="' + sj.key + '" placeholder="' + sj.name +
             '" value="' + (num(r[sj.key]) === null ? '' : r[sj.key]) + '"><span class="unit">/' + sj.max + '</span></div>';
      });
      h += '</div></div>';
      h += '<div class="sum-box"><span class="k">自动计算总分</span><span class="v num" id="rcSum">0<small>/500</small></span></div>';
    } else {
      h += '<div class="field"><label>科目</label><div class="seg-btn" style="margin-bottom:0">';
      SUBJECTS.forEach(function (sj) {
        var on = r.subject === sj.key;
        h += '<button class="' + (on ? 'on' : '') + '" data-s="' + sj.key + '" style="padding:9px 4px;font-size:13px' +
             (on ? ';background:linear-gradient(150deg,' + sj.color + ',' + sj.color + 'cc);border-color:transparent;box-shadow:0 8px 18px ' + sj.color + '47' : '') +
             '">' + sj.name + '</button>';
      });
      h += '</div></div>';
      /* 录入方式切换 */
      h += '<div class="field" style="margin-top:13px"><label>录入方式</label>' +
           '<div class="seg-btn qt-toggle" style="margin-bottom:0">' +
           '<button class="' + (singleMode === 'parts' ? 'on' : '') + '" data-mode="parts">按题型</button>' +
           '<button class="' + (singleMode === 'score' ? 'on' : '') + '" data-mode="score">直接填分</button></div></div>';
      if (singleMode === 'parts') {
        h += '<div class="field"><label>题型得分<span class="lab-opt">填答对题数或该题得分，自动折算</span></label><div class="qt-list">';
        questionTypes(r.subject).forEach(function (q) {
          var v = partVals[q.key];
          h += '<div class="qt-row"><div class="qt-name">' + q.name + '<em>' +
               (q.mode === 'count' ? '每题 ' + q.per + ' 分 · 共 ' + q.count + ' 题' : '满分 ' + q.max + ' 分') +
               '</em></div><div class="qt-in"><input type="number" inputmode="decimal" step="' +
               (q.mode === 'count' ? '1' : '0.5') + '" data-qt="' + q.key + '" placeholder="0" value="' +
               (v === undefined || v === null ? '' : v) + '"><span class="unit">' +
               (q.mode === 'count' ? '/' + q.count + ' 题' : '/' + q.max + ' 分') + '</span></div></div>';
        });
        h += '</div></div>';
        h += '<div class="sum-box"><span class="k">自动计算得分</span><span class="v num" id="rcSum">0<small>/' +
             partsMax(r.subject) + '</small></span></div>';
        h += '<div class="qt-break" id="rcBreak"></div>';
        h += '<div class="qt-note">同一年份可以记录多次 · 曲线图取该年最高分，其他记录只显示为圆点</div>';
      } else {
        h += '<div class="field"><label>分数</label><div class="field-inline">' +
             '<input type="number" inputmode="decimal" id="rcScore" style="text-align:left;padding:13px 14px;border-radius:15px;background:#fff;border:.5px solid rgba(122,106,84,.16);width:100%" placeholder="0" value="' +
             (num(r.score) === null ? '' : r.score) + '"><span class="unit" id="rcMax">/' + (SUBJECT_MAP[r.subject] ? SUBJECT_MAP[r.subject].max : 100) + '</span></div></div>';
      }
    }
    h += noteField(r);
    h += '<button class="btn-primary" id="rcSave">保存记录</button>';
    if (editing) h += '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost danger" id="rcDel">删除这条记录</button></div>';
    h += sheetFoot();
    return h;
  }
  function recalcSum(root) {
    var el = root.querySelector('#rcSum');
    if (!el) return;
    if (type === 'full') {
      var sum = 0;
      root.querySelectorAll('input[data-k]').forEach(function (i) { sum += num(i.value) || 0; });
      el.innerHTML = (Math.round(sum * 10) / 10) + '<small>/500</small>';
    } else if (singleMode === 'parts') {
      var st = partsStat(r.subject, collectParts(root));
      el.innerHTML = st.total + '<small>/' + partsMax(r.subject) + '</small>';
      var br = root.querySelector('#rcBreak');
      if (br) br.textContent = st.items.map(function (it) { return it.q.name + ' ' + it.txt; }).join(' · ');
    }
  }
  /* 把当前输入写回 r，避免切换记录类型时丢失已填内容 */
  function syncInputs(root) {
    var dEl = root.querySelector('#rcDate');
    if (dEl && dEl.value) r.date = dEl.value;
    var yEl = root.querySelector('#rcYear');
    if (yEl) r.year = yEl.value.trim() === '' ? null : num(yEl.value);
    var nEl = root.querySelector('#rcNote');
    if (nEl) r.note = nEl.value.trim();
    var sEl = root.querySelector('#rcScore');
    if (sEl) r.score = sEl.value === '' ? null : num(sEl.value);
    root.querySelectorAll('input[data-k]').forEach(function (i) {
      r[i.getAttribute('data-k')] = i.value === '' ? null : num(i.value);
    });
    var qtEls = root.querySelectorAll('input[data-qt]');
    if (qtEls.length) partVals = collectParts(root);
  }
  function mountFn(root) {
    root.querySelectorAll('[data-t]').forEach(function (b) {
      b.onclick = function () {
        syncInputs(root);
        type = b.getAttribute('data-t');
        r.type = type;
        if (type === 'single') {
          singleMode = 'parts';
          partVals = {};
          if (!SUBJECT_MAP[r.subject]) r.subject = 'math';
          r.score = null;
        }
        redraw();
      };
    });
    root.querySelectorAll('[data-s]').forEach(function (b) {
      b.onclick = function () {
        var key = b.getAttribute('data-s');
        if (key === r.subject && singleMode === 'parts') return;
        syncInputs(root);
        r.subject = key;
        if (singleMode === 'parts') { partVals = {}; redraw(); }
        else {
          root.querySelectorAll('[data-s]').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          var mx = root.querySelector('#rcMax');
          if (mx) mx.textContent = '/' + SUBJECT_MAP[r.subject].max;
        }
      };
    });
    root.querySelectorAll('[data-mode]').forEach(function (b) {
      b.onclick = function () {
        var mode = b.getAttribute('data-mode');
        if (mode === singleMode) return;
        syncInputs(root);
        if (mode === 'score') {
          var st = partsStat(r.subject, collectParts(root));
          r.score = st.total > 0 ? st.total : null;
        }
        singleMode = mode;
        redraw();
      };
    });
    // 年份快选：点击写入输入框并高亮，再点取消
    root.querySelectorAll('.year-chip').forEach(function (b) {
      b.onclick = function () {
        var yi = root.querySelector('#rcYear');
        var same = b.classList.contains('on');
        root.querySelectorAll('.year-chip').forEach(function (x) { x.classList.remove('on'); });
        if (same) { yi.value = ''; }
        else { yi.value = b.getAttribute('data-y'); b.classList.add('on'); }
      };
    });
    var yi2 = root.querySelector('#rcYear');
    if (yi2) yi2.oninput = function () {
      var v = yi2.value.trim();
      root.querySelectorAll('.year-chip').forEach(function (x) {
        x.classList.toggle('on', x.getAttribute('data-y') === v);
      });
    };
    root.querySelectorAll('input[data-k],input[data-qt]').forEach(function (i) {
      i.oninput = function () { recalcSum(root); };
    });
    recalcSum(root);
    root.querySelector('#rcSave').onclick = function () {
      var date = root.querySelector('#rcDate').value || today();
      var yInfo = readYear(root);
      if (!yInfo.ok) { toast('年份请填 4 位数字，如 2025'); return; }
      var note = (root.querySelector('#rcNote').value || '').trim();
      if (type === 'full') {
        var obj = { id: editing ? rec.id : uid(), date: date, type: 'full' };
        var filled = 0, sum = 0;
        SUBJECTS.forEach(function (sj) {
          var v = num(root.querySelector('input[data-k="' + sj.key + '"]').value);
          obj[sj.key] = v;
          if (v !== null) { filled++; sum += v; }
          if (v !== null && (v < 0 || v > sj.max)) {
            obj['__bad'] = v < 0 ? (sj.name + ' 分数不能为负') : (sj.name + ' 超过满分 ' + sj.max);
          }
        });
        if (obj.__bad) { toast(obj.__bad); return; }
        if (filled === 0) { toast('请至少填写一科分数'); return; }
        delete obj.__bad;
        if (yInfo.year !== null) obj.year = yInfo.year;
        if (note) obj.note = note;
        if (editing) { replaceRecord(obj); } else { state.records.push(obj); markFresh(obj.id); }
        save(); refresh(); closeSheet();
        toast('总分 ' + (Math.round(sum * 10) / 10) + ' 已记录 · 第 ' + state.records.length + ' 条');
      } else if (singleMode === 'parts') {
        syncInputs(root);
        var any = false;
        questionTypes(r.subject).forEach(function (q) { if (partVals[q.key] !== undefined && partVals[q.key] !== null) any = true; });
        if (!any) { toast('请至少填写一个题型'); return; }
        var res = readParts(r.subject, partVals);
        if (!res.ok) { toast(res.error); return; }
        var o3 = { id: editing ? rec.id : uid(), date: date, type: 'single', subject: r.subject, score: res.total, parts: res.parts };
        if (yInfo.year !== null) o3.year = yInfo.year;
        if (note) o3.note = note;
        if (editing) { replaceRecord(o3); } else { state.records.push(o3); markFresh(o3.id); }
        save(); refresh(); closeSheet();
        toast(SUBJECT_MAP[r.subject].name + ' ' + res.total + ' 分已记录（按题型）');
      } else {
        var sc = num(root.querySelector('#rcScore').value);
        if (sc === null) { toast('请输入分数'); return; }
        var mx = SUBJECT_MAP[r.subject].max;
        if (sc < 0) { toast('分数不能为负'); return; }
        if (sc > mx) { toast('超过该科满分 ' + mx); return; }
        var o2 = { id: editing ? rec.id : uid(), date: date, type: 'single', subject: r.subject, score: sc };
        if (yInfo.year !== null) o2.year = yInfo.year;
        if (note) o2.note = note;
        if (editing) { replaceRecord(o2); } else { state.records.push(o2); markFresh(o2.id); }
        save(); refresh(); closeSheet();
        toast(SUBJECT_MAP[r.subject].name + ' ' + sc + ' 分已记录');
      }
    };
    var del = root.querySelector('#rcDel');
    if (del) del.onclick = function () {
      state.records = state.records.filter(function (x) { return x.id !== rec.id; });
      save(); refresh(); closeSheet(); toast('已删除');
    };
  }
  function redraw() { openSheet(body(), mountFn); }
  openSheet(body(), mountFn);
}
function replaceRecord(obj) {
  for (var i = 0; i < state.records.length; i++) {
    if (state.records[i].id === obj.id) { state.records[i] = obj; return; }
  }
  state.records.push(obj);
}

/* 考试信息 */
function examSheet() {
  var s = state.settings;
  var cur = examRangeOf(s);
  var h = '<div class="sheet-title">考试信息</div><div class="sheet-sub">初试日期决定首页阶段，倒计时按开始日期（第一天）计算；查分日只影响考后的等待状态。未官宣的日期会标注「' + PENDING_TAG + '」，可随时修改或取消标注。</div>' +
    '<div class="field"><label>目标院校 / 考试科目</label><div class="field-grid">' +
    '<input type="text" id="exSchool" value="' + esc(s.school) + '"><input type="text" id="exMajor" value="' + esc(s.major) + '"></div></div>' +
    '<div class="field"><label>初试开始日期 ' + (s.examPending ? pendingTagHTML() : '') + '<span class="lab-opt">第 1 天 · 倒计时基准</span></label><input type="date" id="exStart" value="' + cur.start + '">' +
    '<label class="chk-row"><input type="checkbox" id="exExamKnown"' + (s.examPending ? '' : ' checked') + '><span>初试日期已官宣，取消“预估/待官宣”标注</span></label></div>' +
    '<div class="field"><label>初试结束日期 ' + (s.examPending ? pendingTagHTML() : '') + '<span class="lab-opt">最后 1 天</span></label><input type="date" id="exEnd" value="' + cur.end + '"></div>' +
    '<div class="field"><label>查分日期 ' + (cur.scoreDate && s.scorePending ? pendingTagHTML() : '') + '<span class="lab-opt">' + (cur.scoreDate ? '预留预估日 · 以官方通知为准' : '选填 · 出分后可填实际日期') + '</span></label><input type="date" id="exScore" value="' + cur.scoreDate + '">' +
    '<label class="chk-row"><input type="checkbox" id="exScoreKnown"' + (s.scorePending ? '' : ' checked') + '><span>查分日期已官宣，取消“预估/待官宣”标注</span></label></div>' +
    '<div class="ex-preview" id="exPreview"></div>' +
    '<div class="set-err" id="exErr" role="alert" hidden></div>' +
    '<button class="btn-primary" id="exSave">保存</button>' +
    '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost" data-act="go-settings">去设置页调整目标</button></div>' + sheetFoot();
  openSheet(h, function (root) {
    var startEl = root.querySelector('#exStart');
    var endEl = root.querySelector('#exEnd');
    var scoreEl = root.querySelector('#exScore');
    var errEl = root.querySelector('#exErr');
    var pvEl = root.querySelector('#exPreview');
    function check(focus) {
      var a = startEl.value, b = endEl.value, c = scoreEl.value;
      var msg = '';
      if (!validDateKey(a)) msg = '请选择有效的初试开始日期';
      else if (!validDateKey(b)) msg = '请选择有效的初试结束日期';
      else if (b < a) msg = '初试结束日期不能早于开始日期';
      else if (dayDiff(a, b) > 6) msg = '初试通常只有 2 天，开始与结束日期请勿相隔超过 7 天';
      else if (c && !validDateKey(c)) msg = '查分日期格式无效，请重新选择或留空';
      else if (c && c <= b) msg = '查分日期应晚于初试结束日期（通常次年 2 月）';
      errEl.textContent = msg;
      errEl.hidden = !msg;
      if (msg) {
        if (focus) { (a && b && b < a ? endEl : (c ? scoreEl : startEl)).focus(); }
        pvEl.textContent = '';
        return false;
      }
      var ph = phaseOf(today(), { examStart: a, examEnd: b, scoreDate: c || '', examDate: a }, state.finalResult);
      var desc = {
        study: '备考中 · 距初试 ' + ph.toStart + ' 天',
        sprint: '考前 2 天 · 距初试 ' + ph.toStart + ' 天',
        exam: '初试进行中 · 第 ' + ph.dayIndex + '/' + ph.totalDays + ' 天',
        post: '考后等成绩' + (ph.daysToScore ? ' · 距查分 ' + ph.daysToScore + ' 天' : ''),
        result: '已到查分日 / 已有正式成绩'
      };
      pvEl.innerHTML = '保存后今天会进入：<b>' + desc[ph.key] + '</b>' +
        (ph.key === 'sprint' ? '<br>首页将隐藏打卡与待办，只保留考前清单。' : '');
      return true;
    }
    [startEl, endEl, scoreEl].forEach(function (inp) {
      inp.addEventListener('input', function () { check(false); });
      inp.addEventListener('change', function () { check(false); });
    });
    // 改开始日期时，若结束日期早于它，顺手把结束日期推到同一天，减少手工纠错
    startEl.addEventListener('change', function () {
      if (validDateKey(startEl.value) && (!validDateKey(endEl.value) || endEl.value < startEl.value)) endEl.value = startEl.value;
      check(false);
    });
    check(false);
    root.querySelector('#exSave').onclick = function () {
      if (!check(true)) return;
      var sch = root.querySelector('#exSchool').value.trim();
      var mj = root.querySelector('#exMajor').value.trim();
      state.settings.school = sch || DEFAULT_SETTINGS.school;
      state.settings.major = mj || DEFAULT_SETTINGS.major;
      state.settings.examStart = startEl.value;
      state.settings.examEnd = endEl.value;
      state.settings.examDate = startEl.value; /* 旧字段保留别名，兼容旧备份/旧调用 */
      state.settings.scoreDate = scoreEl.value || '';
      state.settings.examPending = !root.querySelector('#exExamKnown').checked;
      state.settings.scorePending = !root.querySelector('#exScoreKnown').checked;
      save(); refresh(); closeSheet();
      var p = currentPhase();
      var nm = { study: '备考', sprint: '考前 2 天', exam: '初试进行中', post: '考后等成绩', result: '成绩/结果' }[p.key];
      toast('已保存 · 今天处于「' + nm + '」');
    };
  });
}

/* 快捷记录 */
function quickSheet() {
  var h = '<div class="sheet-title">快速记录</div><div class="sheet-sub">想记点什么？</div>' +
    '<div class="ac-list">' +
    '<div class="ac-item" data-q="record"><span style="font-size:17px">◎</span>记录一次测试成绩</div>' +
    '<div class="ac-item" data-q="todo"><span style="font-size:17px">✓</span>添加今日事项</div>' +
    '</div>' + sheetFoot();
  openSheet(h, function (root) {
    root.querySelectorAll('[data-q]').forEach(function (it) {
      it.onclick = function () {
        var q = it.getAttribute('data-q');
        setTimeout(function () {
          if (q === 'record') recordSheet(null);
          else if (q === 'todo') todoSheet(today());
        }, 120);
      };
    });
  });
}

/* 正式成绩：单独存档，只用于回看；不进入任何模考或单科曲线 */
function finalSheet() {
  var fr = state.finalResult;
  var h = '<div class="sheet-title">' + (fr ? '调整初试正式成绩' : '记下初试正式成绩') + '</div>' +
    '<div class="sheet-sub">正式成绩单独保存，只用于回看：不计入模考和单科曲线，也不改变「最近完整测试」与目标差距。</div>';
  SUBJECTS.forEach(function (sj) {
    h += '<div class="field"><label>' + sj.name + '<span class="lab-opt">满分 ' + sj.max + '</span></label>' +
      '<div class="field-inline"><input type="number" inputmode="decimal" step="0.1" min="0" max="' + sj.max + '" id="fin_' + sj.key + '" ' +
      'value="' + (fr && fr[sj.key] !== undefined ? fr[sj.key] : '') + '" placeholder="0–' + sj.max + '"><span class="unit">分</span></div></div>';
  });
  h += '<div class="set-err" id="finErr" role="alert" hidden></div>' +
    '<button class="btn-primary" id="finSave">' + (fr ? '保存调整' : '保存正式成绩') + '</button>' +
    (fr ? '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost danger" id="finDel">删除这份正式成绩</button></div>' : '') +
    sheetFoot();
  openSheet(h, function (root) {
    var errEl = root.querySelector('#finErr');
    function err(msg, focusEl) {
      errEl.textContent = msg;
      errEl.hidden = !msg;
      if (msg && focusEl) focusEl.focus();
      return false;
    }
    SUBJECTS.forEach(function (sj) {
      var inp = root.querySelector('#fin_' + sj.key);
      inp.addEventListener('input', function () { errEl.hidden = true; });
    });
    root.querySelector('#finSave').onclick = function () {
      var out = { at: new Date().toISOString() };
      for (var i = 0; i < SUBJECTS.length; i++) {
        var sj = SUBJECTS[i];
        var inp = root.querySelector('#fin_' + sj.key);
        var raw = inp.value.trim();
        if (raw === '') return err('请填写' + sj.name + '成绩（0–' + sj.max + '）', inp);
        var v = num(raw);
        if (v === null || v < 0 || v > sj.max) return err(sj.name + '成绩需在 0–' + sj.max + ' 之间，可填 0.1 的倍数', inp);
        out[sj.key] = v;
      }
      state.finalResult = out;
      if (!save()) return;
      closeSheet();
      refresh();
      toast('已保存 · 正式成绩只用于回看');
    };
    var del = root.querySelector('#finDel');
    if (del) del.onclick = function () {
      state.finalResult = null;
      if (!save()) return;
      closeSheet();
      refresh();
      toast('已删除正式成绩 · 可随时重新记录');
    };
  });
}

/* 示例档案只读式隔离：要写入自己的成绩 / 待办 / 正式成绩前，先明确清空示例并快照，避免真假混在一起 */
function withRealArchive(after) {
  if (!state.demo) { if (after) after(); return; }
  openSheet('<div class="sheet-title">先开始你自己的档案</div>' +
    '<div class="sheet-sub">当前是示例数据（成绩、待办和日程都是虚构的），不能直接用来记你的成绩或待办。</div>' +
    '<div class="imp-warn">继续会先保存一份示例快照，然后清空示例成绩、待办、日程和打卡，换成空白档案；目标分、院校和考试日期恢复为默认值，可在设置里改。示例快照可在「设置 → 撤销上次操作」找回。</div>' +
    '<button class="btn-primary" id="srGo">清空示例，开始记录我的数据</button>' +
    '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost" id="srCancel">再看看示例</button></div>' + sheetFoot(),
    function (root) {
      root.querySelector('#srGo').onclick = function () {
        takeSnapshot('清空示例数据前');
        state = emptyState();
        save();
        closeSheet();
        refresh();
        toast('示例已清空 · 现在记录的都是你自己的数据');
        if (after) after();
      };
      root.querySelector('#srCancel').onclick = closeSheet;
    });
}

/* ── 交互 ─────────────────────────────────────────────── */
var curTab = 'today';

/* 底部标签栏滑块：跟随当前 tab 平滑移动（iOS Liquid Glass 风格） */
function updateTabIndicator() {
  var bar = document.querySelector('.tabbar-glass');
  var ind = document.getElementById('tabIndicator');
  if (!bar || !ind) return;
  var btn = bar.querySelector('.tab.active');
  if (!btn) return;
  var br = bar.getBoundingClientRect();
  var r = btn.getBoundingClientRect();
  ind.style.width = r.width.toFixed(1) + 'px';
  ind.style.transform = 'translate3d(' + (r.left - br.left).toFixed(1) + 'px,0,0)';
}

function switchTab(name) {
  curTab = name;
  /* 进日历始终回到今天，保证与首页「今日」看到同一份数据 */
  if (name === 'calendar') selDay = today();
  Array.prototype.forEach.call(document.querySelectorAll('.page'), function (p) {
    p.classList.toggle('active', p.id === 'page-' + name);
  });
  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
    b.classList.toggle('active', b.getAttribute('data-tab') === name);
  });
  window.scrollTo(0, 0);
  refresh();
  requestAnimationFrame(updateTabIndicator);
  setTimeout(updateTabIndicator, 320);
}
function renderPage() {
  if (curTab === 'today') renderToday();
  else if (curTab === 'scores') renderScores();
  else if (curTab === 'calendar') renderCalendar();
  else renderSettings();
}
function refresh() {
  renderTop();
  renderPage();
}
/* 事项变化后的局部刷新，避免整页重建 */
function renderTodoViews(dk) {
  if (curTab === 'today') { renderPlan(); return; }
  if (curTab === 'calendar') {
    var dots = document.querySelector('.cal-cell[data-d="' + dk + '"] .dots');
    if (dots) dots.innerHTML = calDotsHTML(dk);
    renderDayDetail();
    updateCalSub();
  }
}
/* 统一的进度文案：完成数/任务数 */
function todoProgressText(dk) {
  var list = todosOf(dk);
  var done = list.filter(function (x) { return x.done; }).length;
  return done + '/' + list.length + ' 项';
}
function toggleTodo(dk, id) {
  var list = todosOf(dk).map(function (x) {
    return x.id === id ? { id: x.id, text: x.text, done: !x.done } : x;
  });
  setTodos(dk, list);
  save();
  var it = todosOf(dk).filter(function (x) { return x.id === id; })[0];
  renderTodoViews(dk);
  toast(it ? (it.done ? '已完成 ' + todoProgressText(dk) : '已取消 · ' + todoProgressText(dk)) : '已删除');
}

function bind() {
  document.addEventListener('click', function (e) {
    var tabBtn = e.target.closest && e.target.closest('.tab');
    if (tabBtn) { switchTab(tabBtn.getAttribute('data-tab')); return; }

    var hit = e.target.closest && e.target.closest('.hit');
    if (hit) {
      var i = +hit.getAttribute('data-i');
      trendSel = (trendSel === i ? null : i);
      renderTrend();
      return;
    }

    var el = e.target.closest && e.target.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    var dk = el.getAttribute('data-d') || today();

    switch (act) {
      case 'milestone-list':
        withRealArchive(milestoneListSheet);
        break;
      case 'milestone-new':
        withRealArchive(function () { milestoneSheet(null); });
        break;
      case 'milestone-edit': {
        var mid = el.getAttribute('data-id');
        withRealArchive(function () { milestoneSheet(mid); });
        break;
      }
      case 'todo-toggle': {
        var tid = el.getAttribute('data-id');
        withRealArchive(function () { toggleTodo(dk, tid); });
        break;
      }
      case 'todo-edit':
      case 'todo-add': {
        var teid = el.getAttribute('data-id');
        withRealArchive(function () { todoSheet(dk, teid); });
        break;
      }
      case 'pick-subject':
        trendKey = el.getAttribute('data-key');
        trendSel = null;
        subjectSource = 'all';
        switchTab('scores');
        break;
      case 'go-scores':
        switchTab('scores');
        break;
      case 'records-more':
        recordExpanded = true;
        renderRecordList();
        break;
      case 'go-settings':
        closeSheet(); switchTab('settings');
        break;
      case 'plan-toggle': {
        var pk = el.getAttribute('data-key');
        withRealArchive(function () {
          toggleCheck(dk, pk);
          renderPlan();
          toast(checksOf(dk)[pk] ? SUBJECT_MAP[pk].name + ' 已完成' : SUBJECT_MAP[pk].name + ' 取消完成');
        });
        break;
      }
      case 'open-record': {
        var id = el.getAttribute('data-id');
        var rec = state.records.filter(function (x) { return x.id === id; })[0];
        if (rec) recordSheet(rec);
        break;
      }
      case 'trend':
        trendKey = el.getAttribute('data-key');
        trendSel = null;
        subjectSource = 'all';
        renderTrend();
        break;
      case 'subject-source':
        subjectSource = el.getAttribute('data-source') || 'all';
        trendSel = null;
        renderTrend();
        break;
      case 'type-subject':
        typeSel = el.getAttribute('data-key');
        typeSelManual = true;
        renderTypeTrend();
        break;
      case 'cal-day': {
        var prev = document.querySelector('.cal-cell.sel');
        if (prev && prev !== el) prev.classList.remove('sel');
        el.classList.add('sel');
        selDay = dk;
        renderDayDetail();
        break;
      }
      case 'exam-edit': examSheet(); break;
      case 'prep-toggle': {
        var pid = el.getAttribute('data-id');
        state.prepChecks = state.prepChecks || {};
        if (state.prepChecks[pid]) delete state.prepChecks[pid]; else state.prepChecks[pid] = true;
        save();
        renderSprintPrep();
        break;
      }
      case 'final-edit': withRealArchive(finalSheet); break;
      case 'start-real': withRealArchive(null); break;
      case 'data-export': exportData(); break;
      case 'data-import': pickImportFile(); break;
      case 'seed': confirmSeed(); break;
      case 'snapshot-restore': confirmRestoreSnapshot(); break;
      case 'wipe':
        openSheet('<div class="sheet-title">清空全部数据</div>' +
          '<div class="sheet-sub">成绩 ' + state.records.length + ' 条、待办 ' + todoCount() + ' 个、日程 ' + state.milestones.length + ' 个和设置都会被删除。' +
          '删除前会自动保存一份当前档案快照，可在设置里撤销一次；建议先「导出数据」。</div>' +
          '<button class="btn-primary" id="wpOk" style="background:linear-gradient(150deg,rgba(255,69,58,.95),rgba(255,120,110,.9));box-shadow:0 8px 22px rgba(255,69,58,.3)">确认清空</button>' +
          '<div class="btn-row" style="margin-top:9px"><button class="btn-ghost" id="wpCancel">取消</button></div>', function (root) {
            root.querySelector('#wpOk').onclick = function () {
              takeSnapshot('清空全部数据前');
              state = emptyState();
              save(); refresh(); closeSheet(); toast('已清空');
            };
            root.querySelector('#wpCancel').onclick = closeSheet;
          });
        break;
    }
  });

  document.getElementById('addRecordBtn').onclick = function () { withRealArchive(function () { recordSheet(null); }); };
  document.getElementById('quickAdd').onclick = function () { withRealArchive(quickSheet); };
  document.getElementById('sheetBackdrop').onclick = closeSheet;
  document.getElementById('calPrev').onclick = function () { shiftMonth(-1); };
  document.getElementById('calNext').onclick = function () { shiftMonth(1); };
  document.getElementById('calTodayBtn').onclick = function () { selDay = today(); setView(today()); };
  document.getElementById('calMonth').onclick = function () { selDay = today(); setView(today()); };

  // 设置项输入
  document.addEventListener('input', function (e) {
    var el = e.target;
    if (!el.getAttribute) return;
    var k = el.getAttribute('data-set');
    if (!k) return;
    var s = state.settings;
    var isTarget = k.charAt(0) === 't' && k.charAt(1) === '_';
    if (k === 'targetTotal') {
      var rawT = el.value.trim();
      if (rawT === '') { setFieldError('total', '请输入目标总分（0–500）'); return; }
      var vT = num(rawT);
      if (vT === null || vT < 0 || vT > 500) { setFieldError('total', '目标总分需在 0–500 之间'); return; }
      var parts = distributeTotal(vT);
      if (!parts) { setFieldError('total', '请先在下面给至少一科填一个正数目标，再改总分'); return; }
      s.targets = parts;
      setFieldError('total', '');
      SUBJECTS.forEach(function (sj) {
        var inp = document.querySelector('[data-set="t_' + sj.key + '"]');
        if (inp) inp.value = parts[sj.key];
        setFieldError('t_' + sj.key, '');
      });
      save(); renderTop();
    } else if (isTarget) {
      var sk = k.slice(2);
      var sj = SUBJECT_MAP[sk];
      var rawS = el.value.trim();
      if (rawS === '') { setFieldError(k, '请填 0–' + sj.max + '（0 表示不设目标）'); return; }
      var v = num(rawS);
      if (v === null || v < 0 || v > sj.max) { setFieldError(k, sj.name + '目标需在 0–' + sj.max + ' 之间'); return; }
      setFieldError(k, '');
      s.targets[sk] = v;
      save();
      var tt = document.getElementById('targetTotalInput');
      if (tt) tt.value = targetSum();
      renderTop();
    } else if (k.indexOf('ref_') === 0) {
      var rk = k.slice(4);
      if (!REF_STYLE[rk]) return;
      var rawR = el.value.trim();
      if (rawR === '') { setFieldError(k, '请填 0–500（0 表示不显示该参考线）'); return; }
      var vR = num(rawR);
      if (vR === null || vR < 0 || vR > 500) { setFieldError(k, '参考线需在 0–500 之间'); return; }
      setFieldError(k, '');
      s.refs[rk] = vR;
      save(); renderTop();
    }
  });
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (!el || !el.getAttribute) return;
    var k = el.getAttribute('data-set');
    if (!k) return;
    if (k === 'targetTotal') {
      /* 失焦：无效输入恢复为最后一次保存的有效目标总分 */
      setFieldError('total', '');
      el.value = targetSum();
      SUBJECTS.forEach(function (sj) {
        var inp = document.querySelector('[data-set="t_' + sj.key + '"]');
        if (inp) inp.value = num(state.settings.targets[sj.key]) || 0;
        setFieldError('t_' + sj.key, '');
      });
    } else if (k.charAt(0) === 't' && k.charAt(1) === '_') {
      setFieldError(k, '');
      el.value = num(state.settings.targets[k.slice(2)]) || 0;
    } else if (k.indexOf('ref_') === 0) {
      setFieldError(k, '');
      el.value = num(state.settings.refs[k.slice(4)]) || 0;
    }
  });

  window.addEventListener('storage', function (ev) {
    if (ev.key === STORE_KEY) {
      var ld = loadState();
      if (ld.status === 'ok') { state = ld.state; refresh(); }
      else if (ld.status === 'empty') { state = emptyState(); refresh(); }
    }
  });
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      if (!sheetOpen) refresh();
      lastDay = today();
    }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });
  window.addEventListener('resize', function () { requestAnimationFrame(updateTabIndicator); });
  window.addEventListener('orientationchange', function () { setTimeout(updateTabIndicator, 120); });
  bindTopbar();
}

/* 顶栏：滚动前完全透明，滚动后浮出玻璃层（rAF 节流，避免滚动掉帧） */
function bindTopbar() {
  var bar = document.querySelector('.topbar');
  if (!bar) return;
  var ticking = false;
  function update() {
    ticking = false;
    bar.classList.toggle('scrolled', window.scrollY > 6);
  }
  window.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }, { passive: true });
  update();
}
function shiftMonth(n) {
  var p = calView.split('-');
  var d = new Date(+p[0], +p[1] - 1 + n, 1);
  setView(keyOf(d));
}
function setView(k) {
  calView = k.slice(0, 7);
  renderCalendar();
}

/* ── 启动 ─────────────────────────────────────────────── */
var lastDay = today();
var appStarted = false;
function proceedBoot() {
  if (!appStarted) {
    if (!calView) calView = today().slice(0, 7);
    if (!selDay) selDay = today();
    bind();
    appStarted = true;
    setInterval(function () {
      var t = today();
      if (t !== lastDay) { lastDay = t; if (!sheetOpen) refresh(); }
    }, 30000);
  }
  switchTab('today');
}
/* 存档损坏 / 存储不可用时的恢复界面：绝不自动覆盖原始存档 */
function showRecovery(raw, blockedMsg) {
  var app = document.querySelector('.app');
  var rec = document.getElementById('recovery');
  if (app) app.hidden = true;
  rec.hidden = false;
  if (blockedMsg) {
    rec.innerHTML = '<div class="recovery-card"><div class="recovery-badge" aria-hidden="true">!</div>' +
      '<h1>暂时读不到本机存储</h1>' +
      '<p class="recovery-p">' + esc(blockedMsg) + '</p>' +
      '<p class="recovery-p">数据没有被改动。允许本站使用浏览器存储（或退出无痕模式）后刷新页面即可。</p>' +
      '<button class="btn-primary" id="recReload">重新加载</button></div>';
    rec.querySelector('#recReload').onclick = function () { location.reload(); };
    return;
  }
  rec.innerHTML = '<div class="recovery-card"><div class="recovery-badge" aria-hidden="true">!</div>' +
    '<h1>本机存档读取失败</h1>' +
    '<p class="recovery-p">这份存档不是有效的 JSON 或结构异常（' + raw.length + ' 个字符）。在你看懂并选择处理方式前，它<b>不会被自动覆盖</b>。</p>' +
    '<p class="recovery-p">如果你之前导出过备份，可以清空后重新加载页面，再用「设置 → 导入数据」恢复。</p>' +
    '<div class="recovery-actions">' +
    '<button class="btn-primary" id="recDownload">先下载原始存档文本</button>' +
    '<button class="btn-ghost danger" id="recFresh">清空损坏存档，用空白档案重新开始</button>' +
    '</div>' +
    '<p class="recovery-small">「重新开始」只删除这份损坏的当前存档，需要再点一次确认；在此之前原始文本不会被改动。</p></div>';
  rec.querySelector('#recDownload').onclick = function () {
    try {
      var blob = new Blob([raw], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'kaoyan-workbench-raw-' + nowStamp() + '.txt';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 1500);
    } catch (e) {
      openSheet('<div class="sheet-title">请手动保存原始存档</div><div class="sheet-sub">下面是你本机存档的原始文本，可以全选复制到备忘录或电脑里再处理。</div><textarea class="raw-box" readonly>' + esc(raw) + '</textarea>' + sheetFoot());
    }
  };
  var freshBtn = rec.querySelector('#recFresh');
  var armed = false;
  freshBtn.onclick = function () {
    if (!armed) {
      armed = true;
      freshBtn.textContent = '再点一次：确认清空损坏存档并重新开始';
      freshBtn.classList.add('danger-btn');
      return;
    }
    try { localStorage.removeItem(STORE_KEY); } catch (e) { alert('浏览器不允许清除存储，请手动在站点设置里清除本站数据。'); return; }
    recoveryRaw = null;
    state = emptyState();
    save();
    rec.hidden = true;
    if (app) app.hidden = false;
    proceedBoot();
    toast('已用空白档案重新开始');
  };
  bind();
  appStarted = true;
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheetOpen) closeSheet(); });
}

function boot() {
  var res;
  try { res = loadState(); }
  catch (e) { showRecovery(null, '浏览器禁止了本机存储（LocalStorage），可能是无痕模式、站点数据被禁用或存储空间已满。'); return; }
  if (res.status === 'corrupt') {
    recoveryRaw = res.raw;
    showRecovery(res.raw);
    return;
  }
  if (res.status === 'ok') {
    state = res.state;
    save();            // 把迁移（版本升级、字段补齐）结果落盘
  } else {
    state = emptyState();  // 首次打开或本机为空：给空白档案，不再擅自塞入示例数据
    save();                // 即使写入失败也继续渲染；后续写入失败会 toast 提示
  }
  proceedBoot();
}

/* 调试 / 自动化挂钩（不影响正常使用） */
window.KY = {
  APP_VERSION: APP_VERSION,
  get state() { return state; }, save: save, load: load, seed: seed, refresh: refresh,
  reload: function () { state = load(); save(); refresh(); return state; },
  today: today, keyOf: keyOf, addDays: addDays, dayDiff: dayDiff,
  toggleTodo: toggleTodo, setTodos: setTodos, todosOf: todosOf, todoCount: todoCount,
  toggleCheck: toggleCheck, checksOf: checksOf, currentPhase: currentPhase,
  phaseOf: phaseOf, lineChart: lineChart,
  weakestSubject: weakestSubject,
  switchTab: switchTab, updateTabIndicator: updateTabIndicator, subjectSeries: subjectSeries, totalSeries: totalSeries,
  latestTotal: latestTotal, targetSum: targetSum,
  recordedCount: recordedCount, subjectStat: subjectStat, latestScoredSubject: latestScoredSubject,
  subjectGapSentence: subjectGapSentence, scoreSummaryText: scoreSummaryText,
  MAX_TODOS: MAX_TODOS, openSheet: openSheet, closeSheet: closeSheet,
  recordSheet: recordSheet, todoSheet: todoSheet, examSheet: examSheet, STORE_KEY: STORE_KEY,
  exportData: exportData, backupText: backupText, buildBackup: buildBackup,
  parseBackup: parseBackup, normalizeImportedState: normalizeImportedState,
  applyBackup: applyBackup, importSheet: importSheet, pickImportFile: pickImportFile,
  mergeImportedState: mergeImportedState,
  SUBJECTS: SUBJECTS, SUBJECT_MAP: SUBJECT_MAP, QUESTION_TYPES: QUESTION_TYPES,
  questionTypes: questionTypes, readParts: readParts, partsStat: partsStat, partsMax: partsMax,
  yearBestPoints: yearBestPoints, typeTrendData: typeTrendData, renderTypeTrend: renderTypeTrend,
  sortedMilestones: sortedMilestones, upcomingMilestones: upcomingMilestones, nextMilestone: nextMilestone,
  normMilestones: normMilestones, milestoneSheet: milestoneSheet, milestoneListSheet: milestoneListSheet,
  renderMilestones: renderMilestones, renderAnalysis: renderAnalysis, analysisData: analysisData,
  rateTier: rateTier, subjectMomentumData: subjectMomentumData
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

})();
