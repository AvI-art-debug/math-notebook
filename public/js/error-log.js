/* ═══════════════════════════════════════════════════════════
   Error Log Tracker — Vanilla JS
   Complete port of the React tracker with server sync
   ═══════════════════════════════════════════════════════════ */

// ── Constants ──
const STATUS = {
  red:    { hex: '#EF4444', light: '#FEF2F2', label: 'Red',    days: 2,  note: 'every 2d' },
  yellow: { hex: '#F59E0B', light: '#FFFBEB', label: 'Yellow', days: 4,  note: 'every 4d' },
  green:  { hex: '#22C55E', light: '#F0FDF4', label: 'Green',  days: 7,  note: 'every 7-14d' },
};

const ERRORS = [
  { code: 'C', label: 'Concept gap', color: '#6366F1', bg: '#EEF2FF', hint: "Don't understand why the method works", fix: 'Re-derive from first principles.' },
  { code: 'F', label: 'Formula gap', color: '#0EA5E9', bg: '#F0F9FF', hint: 'Forgot a formula or rule',              fix: 'Add it to Anki immediately.' },
  { code: 'S', label: 'Setup gap',   color: '#F59E0B', bg: '#FFFBEB', hint: "Knew concept but couldn't form approach", fix: 'Do more varied problems.' },
  { code: 'E', label: 'Execution gap',color: '#EF4444', bg: '#FEF2F2', hint: 'Right approach, wrong arithmetic',      fix: 'Slow down. Write every step.' },
];

const STORAGE_KEY = 'mathNotebookErrorLog';

// ── State ──
let state = {
  topics: [],
  errors: [],
};
let currentTab = 'due';
let activeFilter = 'all';
let reviewingTopicId = null;
let collapsedChapters = {};

// ── DOM References ──
const $ = (sel, ctx = document) => ctx.querySelector(sel);
const $$ = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

// ── Initialization ──
document.addEventListener('DOMContentLoaded', async () => {
  await loadData();
  render();
  bindGlobalEvents();
  checkUrlParams();
});

// ══════════════════════════════════════════════════════════
// DATA MANAGEMENT
// ══════════════════════════════════════════════════════════

async function loadData() {
  try {
    const res = await fetch('/api/errors');
    if (res.ok) {
      const data = await res.json();
      if (data && (data.topics || data.errors)) {
        state = {
          topics: data.topics || [],
          errors: data.errors || [],
        };
        saveToLocalStorage(state);
        return;
      }
    }
  } catch (e) {
    console.warn('Server unavailable, using localStorage');
  }
  state = loadFromLocalStorage();
}

function loadFromLocalStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      return { topics: d.topics || [], errors: d.errors || [] };
    }
  } catch (e) { console.warn('localStorage parse error'); }
  return { topics: [], errors: [] };
}

function saveToLocalStorage(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) { console.warn('localStorage save failed'); }
}

async function saveData() {
  saveToLocalStorage(state);
  try {
    await fetch('/api/errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(state),
    });
  } catch (e) {
    console.warn('Server save failed');
  }
}

// ══════════════════════════════════════════════════════════
// UTILITIES
// ══════════════════════════════════════════════════════════

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function today() {
  return new Date().toISOString().split('T')[0];
}

function daysBetween(dateStr1, dateStr2) {
  const d1 = new Date(dateStr1);
  const d2 = new Date(dateStr2);
  return Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
}

function addDays(dateStr, n) {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + n);
  return d.toISOString().split('T')[0];
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${months[d.getMonth()]} ${d.getDate()}`;
}

function formatRelativeDate(dateStr) {
  const diff = daysBetween(today(), dateStr);
  if (diff < 0) return `${Math.abs(diff)}d overdue`;
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return `in ${diff}d`;
}

function getDueClass(dateStr) {
  const diff = daysBetween(today(), dateStr);
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  return '';
}

function getNextDue(status, lastReview) {
  const cfg = STATUS[status];
  if (!cfg) return addDays(lastReview || today(), 2);
  return addDays(lastReview || today(), cfg.days);
}

function topicIsDue(topic) {
  if (!topic.nextDue) return true;
  return daysBetween(today(), topic.nextDue) <= 0;
}

function getErrorByCode(code) {
  return ERRORS.find(e => e.code === code) || ERRORS[0];
}

function showToast(msg) {
  let toast = $('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2500);
}

// ══════════════════════════════════════════════════════════
// CORE ACTIONS
// ══════════════════════════════════════════════════════════

async function addTopic(chapter, subtopic, statusKey) {
  const topic = {
    id: generateId(),
    chapter: chapter.trim(),
    subtopic: subtopic.trim(),
    status: statusKey,
    streak: 0,
    created: today(),
    lastReview: null,
    nextDue: today(),
    reviews: [],
  };
  state.topics.push(topic);
  await saveData();
  showToast(`Added: ${topic.subtopic}`);
  render();
}

async function reviewTopic(id, newStatus, clean, errorType, question, note) {
  const topic = state.topics.find(t => t.id === id);
  if (!topic) return;

  const reviewEntry = {
    date: today(),
    prevStatus: topic.status,
    newStatus,
    clean,
    errorType: clean ? null : errorType,
    question: question || '',
    note: note || '',
  };

  topic.reviews.push(reviewEntry);
  topic.lastReview = today();
  topic.status = newStatus;
  topic.nextDue = getNextDue(newStatus, today());
  topic.streak = clean ? (topic.streak + 1) : 0;

  // Log error if not clean
  if (!clean && errorType) {
    state.errors.push({
      id: generateId(),
      topicId: id,
      topicName: topic.subtopic,
      chapter: topic.chapter,
      date: today(),
      errorType,
      question: question || '',
      note: note || '',
    });
  }

  await saveData();
  showToast(`Reviewed: ${topic.subtopic}`);
  render();
}

async function deleteTopic(id) {
  state.topics = state.topics.filter(t => t.id !== id);
  state.errors = state.errors.filter(e => e.topicId !== id);
  await saveData();
  showToast('Topic deleted');
  render();
}

// ══════════════════════════════════════════════════════════
// RENDERING
// ══════════════════════════════════════════════════════════

function render() {
  renderHeader();
  renderContent();
}

function renderHeader() {
  const dueCount = state.topics.filter(topicIsDue).length;
  const tabDueBadge = $('#tab-due-badge');
  if (tabDueBadge) {
    tabDueBadge.textContent = dueCount;
    tabDueBadge.className = 'tab-badge' + (dueCount === 0 ? ' zero' : '');
  }
  const tabErrorsBadge = $('#tab-errors-badge');
  if (tabErrorsBadge) {
    tabErrorsBadge.textContent = state.errors.length;
    tabErrorsBadge.className = 'tab-badge' + (state.errors.length === 0 ? ' zero' : '');
  }
}

function renderContent() {
  $$('.tab-panel').forEach(p => p.classList.remove('active'));
  $$('.el-tab').forEach(t => t.classList.remove('active'));

  const activePanel = $(`#panel-${currentTab}`);
  const activeTabBtn = $(`.el-tab[data-tab="${currentTab}"]`);
  if (activePanel) activePanel.classList.add('active');
  if (activeTabBtn) activeTabBtn.classList.add('active');

  switch (currentTab) {
    case 'due':    renderDueTab(); break;
    case 'all':    renderAllTab(); break;
    case 'errors': renderErrorsTab(); break;
  }
}

function renderDueTab() {
  const container = $('#panel-due');
  const dueTopics = state.topics
    .filter(topicIsDue)
    .sort((a, b) => new Date(a.nextDue) - new Date(b.nextDue));

  // Summary
  const redCount = state.topics.filter(t => t.status === 'red').length;
  const yellowCount = state.topics.filter(t => t.status === 'yellow').length;
  const greenCount = state.topics.filter(t => t.status === 'green').length;

  let html = `
    <div class="el-summary">
      <div class="el-summary-chip">
        <span class="el-summary-dot" style="background:${STATUS.red.hex}"></span>
        ${redCount} Red
      </div>
      <div class="el-summary-chip">
        <span class="el-summary-dot" style="background:${STATUS.yellow.hex}"></span>
        ${yellowCount} Yellow
      </div>
      <div class="el-summary-chip">
        <span class="el-summary-dot" style="background:${STATUS.green.hex}"></span>
        ${greenCount} Green
      </div>
    </div>
  `;

  if (dueTopics.length === 0) {
    html += `
      <div class="el-empty">
        <div class="el-empty-icon">🎉</div>
        <div class="el-empty-text">All caught up!</div>
        <div class="el-empty-sub">No topics due for review right now</div>
      </div>
    `;
  } else {
    html += `<div class="el-section-label">${dueTopics.length} topic${dueTopics.length !== 1 ? 's' : ''} due</div>`;
    dueTopics.forEach(topic => {
      html += renderTopicCard(topic);
    });
  }

  container.innerHTML = html;
  bindCardEvents(container);
}

function renderAllTab() {
  const container = $('#panel-all');
  const chapters = {};
  state.topics.forEach(t => {
    if (!chapters[t.chapter]) chapters[t.chapter] = [];
    chapters[t.chapter].push(t);
  });

  if (state.topics.length === 0) {
    container.innerHTML = `
      <div class="el-empty">
        <div class="el-empty-icon">📚</div>
        <div class="el-empty-text">No topics yet</div>
        <div class="el-empty-sub">Tap + to add your first topic</div>
      </div>
    `;
    return;
  }

  let html = '';
  const sortedChapters = Object.keys(chapters).sort();
  sortedChapters.forEach(chapter => {
    const topics = chapters[chapter].sort((a, b) => a.subtopic.localeCompare(b.subtopic));
    const isCollapsed = collapsedChapters[chapter];
    html += `
      <div class="el-chapter-group">
        <div class="el-chapter-header ${isCollapsed ? 'collapsed' : ''}" data-chapter="${escapeHtml(chapter)}">
          <span class="el-chapter-name">${escapeHtml(chapter)}</span>
          <span style="display:flex;align-items:center;gap:8px">
            <span class="el-chapter-count">${topics.length}</span>
            <span class="el-chapter-chevron">▼</span>
          </span>
        </div>
        <div class="el-chapter-body ${isCollapsed ? 'collapsed' : ''}" style="max-height:${isCollapsed ? '0' : (topics.length * 80 + 20) + 'px'}">
          ${topics.map(t => renderTopicCard(t, true)).join('')}
        </div>
      </div>
    `;
  });

  container.innerHTML = html;
  bindCardEvents(container);
  bindChapterToggle(container);
}

function renderErrorsTab() {
  const container = $('#panel-errors');

  // Stats
  const errCounts = {};
  ERRORS.forEach(e => errCounts[e.code] = 0);
  state.errors.forEach(e => {
    if (errCounts[e.errorType] !== undefined) errCounts[e.errorType]++;
  });

  let html = `
    <div class="el-stats">
      ${ERRORS.map(e => `
        <div class="el-stat-box">
          <div class="el-stat-count" style="color:${e.color}">${errCounts[e.code]}</div>
          <div class="el-stat-label">${e.code} — ${e.label.split(' ')[0]}</div>
        </div>
      `).join('')}
    </div>
    <div class="el-filters">
      <button class="el-filter-chip ${activeFilter === 'all' ? 'active' : ''}" data-filter="all">All</button>
      ${ERRORS.map(e => `
        <button class="el-filter-chip ${activeFilter === e.code ? 'active' : ''}" data-filter="${e.code}">${e.code} — ${e.label}</button>
      `).join('')}
    </div>
  `;

  const filtered = activeFilter === 'all'
    ? [...state.errors]
    : state.errors.filter(e => e.errorType === activeFilter);

  filtered.sort((a, b) => new Date(b.date) - new Date(a.date));

  if (filtered.length === 0) {
    html += `
      <div class="el-empty">
        <div class="el-empty-icon">✅</div>
        <div class="el-empty-text">No errors logged</div>
        <div class="el-empty-sub">${activeFilter === 'all' ? 'Keep practicing!' : `No ${activeFilter}-type errors found`}</div>
      </div>
    `;
  } else {
    filtered.forEach(err => {
      const etype = getErrorByCode(err.errorType);
      html += `
        <div class="el-error-card" style="border-left-color:${etype.color}">
          <div class="el-error-top">
            <span class="el-error-type" style="background:${etype.bg};color:${etype.color}">${etype.code} · ${etype.label}</span>
            <span class="el-error-date">${formatDate(err.date)}</span>
          </div>
          <div class="el-error-topic">${escapeHtml(err.topicName)} — ${escapeHtml(err.chapter)}</div>
          ${err.question ? `<div class="el-error-question">${escapeHtml(err.question)}</div>` : ''}
          ${err.note ? `<div class="el-error-note">${escapeHtml(err.note)}</div>` : ''}
        </div>
      `;
    });
  }

  container.innerHTML = html;
  bindFilterEvents(container);
}

function renderTopicCard(topic, showChapter = false) {
  const dueClass = getDueClass(topic.nextDue);
  const statusColor = STATUS[topic.status]?.hex || '#94a3b8';
  return `
    <div class="el-card" data-topic-id="${topic.id}">
      <div class="el-card-status ${dueClass}" style="background:${statusColor}"></div>
      <div class="el-card-body">
        <div class="el-card-title">${escapeHtml(topic.subtopic)}</div>
        ${showChapter ? '' : `<div class="el-card-chapter">${escapeHtml(topic.chapter)}</div>`}
      </div>
      <div class="el-card-meta">
        <span class="el-card-due ${dueClass}">${topic.nextDue ? formatRelativeDate(topic.nextDue) : 'New'}</span>
        ${topic.streak > 0 ? `<span class="el-card-streak">🔥 ${topic.streak}</span>` : ''}
      </div>
    </div>
  `;
}

function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ══════════════════════════════════════════════════════════
// EVENT BINDING
// ══════════════════════════════════════════════════════════

function bindGlobalEvents() {
  // Tabs
  $$('.el-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      currentTab = tab.dataset.tab;
      renderContent();
    });
  });

  // FAB
  const fab = $('#fab-add');
  if (fab) fab.addEventListener('click', () => openSheet('add'));

  // Overlay
  const overlay = $('#sheet-overlay');
  if (overlay) overlay.addEventListener('click', closeSheet);

  // Export
  const exportBtn = $('#btn-export');
  if (exportBtn) exportBtn.addEventListener('click', exportData);

  // Import
  const importBtn = $('#btn-import');
  if (importBtn) importBtn.addEventListener('click', importData);
}

function bindCardEvents(container) {
  $$('.el-card', container).forEach(card => {
    card.addEventListener('click', () => {
      const topicId = card.dataset.topicId;
      openSheet('review', topicId);
    });
  });
}

function bindChapterToggle(container) {
  $$('.el-chapter-header', container).forEach(header => {
    header.addEventListener('click', () => {
      const chapter = header.dataset.chapter;
      collapsedChapters[chapter] = !collapsedChapters[chapter];
      renderContent();
    });
  });
}

function bindFilterEvents(container) {
  $$('.el-filter-chip', container).forEach(chip => {
    chip.addEventListener('click', () => {
      activeFilter = chip.dataset.filter;
      renderContent();
    });
  });
}

// ══════════════════════════════════════════════════════════
// BOTTOM SHEETS
// ══════════════════════════════════════════════════════════

function openSheet(type, topicId) {
  const overlay = $('#sheet-overlay');
  const sheet = $('#sheet');
  const sheetBody = $('#sheet-body');
  const sheetTitle = $('#sheet-title');

  if (type === 'add') {
    sheetTitle.textContent = 'Add Topic';
    sheetBody.innerHTML = renderAddForm();
    bindAddForm(sheetBody);
  } else if (type === 'review') {
    reviewingTopicId = topicId;
    const topic = state.topics.find(t => t.id === topicId);
    if (!topic) return;
    sheetTitle.textContent = 'Review Topic';
    sheetBody.innerHTML = renderReviewForm(topic);
    bindReviewForm(sheetBody, topic);
  }

  overlay.classList.add('open');
  sheet.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeSheet() {
  const overlay = $('#sheet-overlay');
  const sheet = $('#sheet');
  overlay.classList.remove('open');
  sheet.classList.remove('open');
  document.body.style.overflow = '';
  reviewingTopicId = null;
}

// ── Add Form ──
function renderAddForm() {
  return `
    <div class="el-form-group">
      <label class="el-form-label">Chapter / Unit</label>
      <input type="text" class="el-form-input" id="add-chapter" placeholder="e.g. Quadratic Equations" autocomplete="off">
    </div>
    <div class="el-form-group">
      <label class="el-form-label">Subtopic</label>
      <input type="text" class="el-form-input" id="add-subtopic" placeholder="e.g. Nature of Roots" autocomplete="off">
    </div>
    <div class="el-form-group">
      <label class="el-form-label">Initial Status</label>
      <div class="el-status-options">
        <button class="el-status-btn selected" data-status="red" style="">🔴 Red</button>
        <button class="el-status-btn" data-status="yellow">🟡 Yellow</button>
        <button class="el-status-btn" data-status="green">🟢 Green</button>
      </div>
    </div>
    <button class="el-submit-btn" id="add-submit">Add Topic</button>
  `;
}

function bindAddForm(container) {
  let selectedStatus = 'red';

  $$('.el-status-btn', container).forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.el-status-btn', container).forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      selectedStatus = btn.dataset.status;
    });
  });

  const submitBtn = $('#add-submit', container);
  submitBtn.addEventListener('click', async () => {
    const chapter = $('#add-chapter', container).value.trim();
    const subtopic = $('#add-subtopic', container).value.trim();
    if (!chapter || !subtopic) {
      showToast('Fill in both fields');
      return;
    }
    await addTopic(chapter, subtopic, selectedStatus);
    closeSheet();
  });

  // Focus first input
  setTimeout(() => $('#add-chapter', container)?.focus(), 350);
}

// ── Review Form ──
function renderReviewForm(topic) {
  const statusColor = STATUS[topic.status]?.hex || '#94a3b8';
  return `
    <div class="el-review-topic-info">
      <div class="el-card-status" style="background:${statusColor};width:10px;height:10px"></div>
      <div>
        <div class="el-review-topic-name">${escapeHtml(topic.subtopic)}</div>
        <div class="el-review-topic-chapter">${escapeHtml(topic.chapter)} · ${STATUS[topic.status]?.label || ''} · Streak: ${topic.streak}</div>
      </div>
    </div>

    <div class="el-form-group">
      <label class="el-form-label">Was it clean? (No mistakes)</label>
      <div class="el-clean-toggle">
        <button class="el-clean-btn yes" data-clean="true">✅ Yes, clean</button>
        <button class="el-clean-btn no" data-clean="false">❌ No, had errors</button>
      </div>
    </div>

    <div id="review-error-section" class="hidden">
      <div class="el-form-group">
        <label class="el-form-label">Error Type</label>
        <div class="el-error-options">
          ${ERRORS.map(e => `
            <button class="el-error-btn" data-error="${e.code}" style="border-color:${e.bg}">
              <span class="error-code" style="color:${e.color}">${e.code}</span>
              <span class="error-hint">${e.hint}</span>
            </button>
          `).join('')}
        </div>
      </div>
      <div class="el-form-group">
        <label class="el-form-label">Question / Problem</label>
        <textarea class="el-form-textarea" id="review-question" placeholder="What was the question?"></textarea>
      </div>
      <div class="el-form-group">
        <label class="el-form-label">Notes</label>
        <textarea class="el-form-textarea" id="review-note" placeholder="What went wrong? What to remember?" style="min-height:60px"></textarea>
      </div>
    </div>

    <div class="el-form-group">
      <label class="el-form-label">New Status</label>
      <div class="el-status-options">
        <button class="el-status-btn ${topic.status === 'red' ? 'selected' : ''}" data-status="red">🔴 Red</button>
        <button class="el-status-btn ${topic.status === 'yellow' ? 'selected' : ''}" data-status="yellow">🟡 Yellow</button>
        <button class="el-status-btn ${topic.status === 'green' ? 'selected' : ''}" data-status="green">🟢 Green</button>
      </div>
    </div>

    <button class="el-submit-btn" id="review-submit">Save Review</button>

    <button class="el-submit-btn" id="review-delete" style="background:transparent;color:#EF4444;border:1px solid rgba(239,68,68,0.3);margin-top:8px;font-size:13px">
      🗑 Delete Topic
    </button>
  `;
}

function bindReviewForm(container, topic) {
  let clean = null;
  let selectedError = null;
  let selectedStatus = topic.status;

  // Clean toggle
  $$('.el-clean-btn', container).forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.el-clean-btn', container).forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      clean = btn.dataset.clean === 'true';
      const errorSection = $('#review-error-section', container);
      if (clean) {
        errorSection.classList.add('hidden');
        selectedError = null;
        // auto upgrade status
        if (topic.status === 'red') {
          selectedStatus = 'yellow';
        } else if (topic.status === 'yellow') {
          selectedStatus = 'green';
        }
        updateStatusSelection(container, selectedStatus);
      } else {
        errorSection.classList.remove('hidden');
      }
    });
  });

  // Error type
  $$('.el-error-btn', container).forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.el-error-btn', container).forEach(b => {
        b.classList.remove('selected');
        b.style.background = '';
        b.style.borderColor = '';
        b.style.color = '';
      });
      btn.classList.add('selected');
      selectedError = btn.dataset.error;
      const etype = getErrorByCode(selectedError);
      btn.style.background = etype.color;
      btn.style.borderColor = etype.color;
      btn.style.color = '#fff';
    });
  });

  // Status
  $$('.el-status-btn', container).forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.el-status-btn', container).forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      selectedStatus = btn.dataset.status;
    });
  });

  // Submit
  $('#review-submit', container).addEventListener('click', async () => {
    if (clean === null) {
      showToast('Select clean or not');
      return;
    }
    if (!clean && !selectedError) {
      showToast('Select an error type');
      return;
    }
    const question = $('#review-question', container)?.value || '';
    const note = $('#review-note', container)?.value || '';
    await reviewTopic(topic.id, selectedStatus, clean, selectedError, question, note);
    closeSheet();
  });

  // Delete
  $('#review-delete', container).addEventListener('click', async () => {
    if (confirm(`Delete "${topic.subtopic}"?`)) {
      await deleteTopic(topic.id);
      closeSheet();
    }
  });
}

function updateStatusSelection(container, status) {
  $$('.el-status-btn', container).forEach(b => b.classList.remove('selected'));
  const target = $(`.el-status-btn[data-status="${status}"]`, container);
  if (target) target.classList.add('selected');
}

// ══════════════════════════════════════════════════════════
// IMPORT / EXPORT
// ══════════════════════════════════════════════════════════

function exportData() {
  const json = JSON.stringify(state, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `math-errors-${today()}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Data exported');
}

function importData() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json';
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (data.topics) {
        state = {
          topics: data.topics || [],
          errors: data.errors || [],
        };
        await saveData();
        render();
        showToast('Data imported');
      } else {
        showToast('Invalid file format');
      }
    } catch (err) {
      showToast('Import failed');
    }
  };
  input.click();
}

// ══════════════════════════════════════════════════════════
// URL PARAMS & CLIPBOARD
// ══════════════════════════════════════════════════════════

function checkUrlParams() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('addNew') === 'true') {
    setTimeout(() => openSheet('add'), 400);
  }

  // Try reading clipboard for question pre-fill
  if (navigator.clipboard && navigator.clipboard.readText) {
    navigator.clipboard.readText().then(text => {
      if (text && text.length > 10 && text.length < 2000) {
        window._clipboardQuestion = text;
      }
    }).catch(() => {
      // Clipboard access denied — that's fine
    });
  }
}
