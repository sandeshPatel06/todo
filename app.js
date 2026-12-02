(() => {
  'use strict';

  const STORAGE_KEY = 'taskdesk_tg_todo_v1';
  // Zero-blue architectural palette for custom lists
  const LIST_COLORS = ['#E89358', '#58B478', '#E3A73C', '#DF574E', '#C47D6A', '#9A8F85', '#B5A642', '#7BA888'];
  const THEMES = ['smoked-amber', 'botanical-jade', 'frosted-linen', 'blueprint'];
  const THEME_META = {
    'smoked-amber': { label: 'Smoked Amber', color: '#0F0E0D' },
    'botanical-jade': { label: 'Botanical Jade', color: '#0B100D' },
    'frosted-linen': { label: 'Frosted Linen', color: '#E6DFD6' },
    'blueprint': { label: 'Blueprint', color: '#001848' }
  };

  /* =========================================================
     DATE & ID HELPERS (Local Timezone Safe)
     ========================================================= */
  function getLocalDateStr(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function nextRecurrenceDate(currentDateStr, recurrence) {
    const base = currentDateStr || getLocalDateStr(0);
    const [y, m, d] = base.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (recurrence === 'daily') {
      dt.setDate(dt.getDate() + 1);
    } else if (recurrence === 'weekdays') {
      do { dt.setDate(dt.getDate() + 1); } while (dt.getDay() === 0 || dt.getDay() === 6);
    } else if (recurrence === 'weekly') {
      dt.setDate(dt.getDate() + 7);
    } else if (recurrence === 'monthly') {
      dt.setMonth(dt.getMonth() + 1);
    } else {
      return null;
    }
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function formatDueLabel(dueDate, dueTime) {
    if (!dueDate) return '';
    const today = getLocalDateStr(0);
    const tomorrow = getLocalDateStr(1);
    const yesterday = getLocalDateStr(-1);
    let label = '';
    if (dueDate === today) label = 'Today';
    else if (dueDate === tomorrow) label = 'Tomorrow';
    else if (dueDate === yesterday) label = 'Yesterday';
    else {
      const [y, m, d] = dueDate.split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      const sameYear = dt.getFullYear() === new Date().getFullYear();
      label = dt.toLocaleDateString(undefined, sameYear
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', day: 'numeric', year: 'numeric' });
    }
    if (dueTime) label += ` · ${dueTime}`;
    return label;
  }

  function formatRelativeTime(iso) {
    if (!iso) return '';
    const dt = new Date(iso);
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
      ' ' + dt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* =========================================================
     STORAGE & DEFAULT STATE (clean — no seeded tasks)
     ========================================================= */

  function createDefaultState() {
    return {
      lists: [
        { id: 'inbox', name: 'Inbox', color: '#E89358' },
        { id: 'work', name: 'Work', color: '#018ABE' },
        { id: 'personal', name: 'Personal', color: '#02457A' }
      ],
      tasks: [],
      ui: {
        theme: 'blueprint',
        activeView: 'inbox',
        selectedTaskId: null,
        sortBy: 'manual',
        filterPriority: 'all',
        filterTag: null,
        searchQuery: '',
        showCompletedInLists: true,
        version: 2
      }
    };
  }

  let state = loadState();
  let bulkMode = false;
  let bulkSelectedIds = new Set();
  let editingListId = null;
  let selectedListColor = LIST_COLORS[0];
  let composerDueMode = 0; // 0: none, 1: today, 2: tomorrow, 3: +7 days
  let composerPriority = 'none';
  let draggedTaskId = null;
  let undoSnapshot = null;
  let lastFocusedElement = null;

  let focusTimerInterval = null;
  let focusSecondsRemaining = 25 * 60;
  let focusDurationMinutes = 25;
  let focusRunning = false;
  let focusTaskId = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.lists)) {
        return createDefaultState();
      }
      if (!parsed.ui || parsed.ui.version == null) {
      }
      parsed.ui = Object.assign({
        theme: 'blueprint',
        activeView: 'inbox',
        selectedTaskId: null,
        sortBy: 'manual',
        filterPriority: 'all',
        filterTag: null,
        searchQuery: '',
        showCompletedInLists: true
      }, parsed.ui || {});
      parsed.ui.version = 2;
      if (!THEMES.includes(parsed.ui.theme)) {
        parsed.ui.theme = 'blueprint';
      }
      parsed.lists.forEach(l => {
        if (l.color === '#64B5EF' || l.color === '#2AABEE') l.color = '#E89358';
      });
      return parsed;
    } catch (err) {
      return createDefaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      showToast('Storage quota warning: could not persist change.');
    }
  }

  function getStorageSizeKB() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || '';
      return ((raw.length * 2) / 1024).toFixed(1);
    } catch (err) {
      return '0.0';
    }
  }

  function snapshotForUndo() {
    undoSnapshot = JSON.stringify({ tasks: state.tasks, lists: state.lists });
  }

  function restoreUndo() {
    if (!undoSnapshot) return;
    try {
      const prev = JSON.parse(undoSnapshot);
      state.tasks = prev.tasks;
      state.lists = prev.lists;
      undoSnapshot = null;
      saveState();
      renderAll();
      showToast('Undone');
    } catch (err) {}
  }

  /* =========================================================
     SMART VIEW & FILTER LOGIC
     ========================================================= */
  const SMART_VIEWS = [
    { id: 'inbox', label: 'Inbox', icon: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>' },
    { id: 'today', label: 'Today', icon: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>' },
    { id: 'upcoming', label: 'Upcoming', icon: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>' },
    { id: 'pinned', label: 'Starred', icon: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>' },
    { id: 'completed', label: 'Completed', icon: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>' },
    { id: 'trash', label: 'Trash', icon: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>' }
  ];

  function countForView(viewId) {
    const today = getLocalDateStr(0);
    return state.tasks.filter(t => {
      if (viewId === 'trash') return t.trashed;
      if (t.trashed) return false;
      if (viewId === 'completed') return t.completed;
      if (t.completed) return false;
      if (viewId === 'inbox') return true;
      if (viewId === 'today') return t.dueDate && t.dueDate <= today;
      if (viewId === 'upcoming') return t.dueDate && t.dueDate > today;
      if (viewId === 'pinned') return t.pinned;
      return t.listId === viewId;
    }).length;
  }

  function getFilteredTasks() {
    const today = getLocalDateStr(0);
    const view = state.ui.activeView;
    const q = (state.ui.searchQuery || '').trim().toLowerCase();
    const prio = state.ui.filterPriority;
    const tag = state.ui.filterTag;

    const list = state.tasks.filter(t => {
      if (view === 'trash') {
        if (!t.trashed) return false;
      } else {
        if (t.trashed) return false;
        if (view === 'completed') {
          if (!t.completed) return false;
        } else {
          if (!state.ui.showCompletedInLists && t.completed) return false;
          if (view === 'today') {
            if (!t.dueDate || t.dueDate > today) return false;
          } else if (view === 'upcoming') {
            if (!t.dueDate || t.dueDate <= today) return false;
          } else if (view === 'pinned') {
            if (!t.pinned) return false;
          } else if (view !== 'inbox') {
            if (t.listId !== view) return false;
          }
        }
      }

      if (prio !== 'all' && t.priority !== prio) return false;
      if (tag && !(t.tags || []).includes(tag)) return false;

      if (q) {
        const hay = `${t.title} ${t.notes || ''} ${(t.tags || []).join(' ')} ${(t.subtasks || []).map(s => s.title).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const prioRank = { high: 3, medium: 2, low: 1, none: 0 };
    const sortBy = state.ui.sortBy;

    list.sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      if (sortBy === 'manual') {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return (a.order ?? 0) - (b.order ?? 0);
      }
      if (sortBy === 'priority') {
        const diff = prioRank[b.priority] - prioRank[a.priority];
        return diff !== 0 ? diff : (a.order ?? 0) - (b.order ?? 0);
      }
      if (sortBy === 'dueDate') {
        const ad = a.dueDate || '9999-12-31';
        const bd = b.dueDate || '9999-12-31';
        if (ad !== bd) return ad.localeCompare(bd);
        return prioRank[b.priority] - prioRank[a.priority];
      }
      if (sortBy === 'createdAt') {
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      }
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      return 0;
    });

    return list;
  }

  function getAllTagsWithCounts() {
    const map = new Map();
    state.tasks.forEach(t => {
      if (t.trashed) return;
      (t.tags || []).forEach(tag => {
        map.set(tag, (map.get(tag) || 0) + 1);
      });
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }

  /* =========================================================
     DOM REFERENCES
     ========================================================= */
  const el = {
    themeColorMeta: document.getElementById('themeColorMeta'),
    railNav: document.getElementById('railNav'),
    railThemeBtn: document.getElementById('railThemeBtn'),
    railSettingsBtn: document.getElementById('railSettingsBtn'),
    sidebarPane: document.getElementById('sidebarPane'),
    drawerBackdrop: document.getElementById('drawerBackdrop'),
    mobileMenuBtn: document.getElementById('mobileMenuBtn'),
    mobileTabsBar: document.getElementById('mobileTabsBar'),
    searchInput: document.getElementById('searchInput'),
    searchClearBtn: document.getElementById('searchClearBtn'),
    sidebarSmartViews: document.getElementById('sidebarSmartViews'),
    sidebarCustomLists: document.getElementById('sidebarCustomLists'),
    sidebarTags: document.getElementById('sidebarTags'),
    addListBtn: document.getElementById('addListBtn'),
    statsProgressText: document.getElementById('statsProgressText'),
    statsProgressTrack: document.getElementById('statsProgressTrack'),
    statsProgressBar: document.getElementById('statsProgressBar'),
    statsSummaryText: document.getElementById('statsSummaryText'),
    statsStorageText: document.getElementById('statsStorageText'),
    viewTitle: document.getElementById('viewTitle'),
    viewSubtitle: document.getElementById('viewSubtitle'),
    headerFocusPill: document.getElementById('headerFocusPill'),
    headerFocusLabel: document.getElementById('headerFocusLabel'),
    headerEmptyTrashBtn: document.getElementById('headerEmptyTrashBtn'),
    bulkModeBtn: document.getElementById('bulkModeBtn'),
    toggleCompletedBtn: document.getElementById('toggleCompletedBtn'),
    shortcutsBtn: document.getElementById('shortcutsBtn'),
    headerSettingsBtn: document.getElementById('headerSettingsBtn'),
    priorityFilters: document.getElementById('priorityFilters'),
    activeTagResetBtn: document.getElementById('activeTagResetBtn'),
    sortSelect: document.getElementById('sortSelect'),
    bulkBar: document.getElementById('bulkBar'),
    bulkCountLabel: document.getElementById('bulkCountLabel'),
    bulkSelectAllBtn: document.getElementById('bulkSelectAllBtn'),
    bulkCompleteBtn: document.getElementById('bulkCompleteBtn'),
    bulkHighPrioBtn: document.getElementById('bulkHighPrioBtn'),
    bulkDeleteBtn: document.getElementById('bulkDeleteBtn'),
    bulkCancelBtn: document.getElementById('bulkCancelBtn'),
    taskFeedInner: document.getElementById('taskFeedInner'),
    composerForm: document.getElementById('composerForm'),
    composerInput: document.getElementById('composerInput'),
    compDueBtn: document.getElementById('compDueBtn'),
    compDueLabel: document.getElementById('compDueLabel'),
    compPrioBtn: document.getElementById('compPrioBtn'),
    compPrioLabel: document.getElementById('compPrioLabel'),
    compListSelect: document.getElementById('compListSelect'),
    inspectorPane: document.getElementById('inspectorPane'),
    inspectorCloseBtn: document.getElementById('inspectorCloseBtn'),
    inspPinBtn: document.getElementById('inspPinBtn'),
    inspDuplicateBtn: document.getElementById('inspDuplicateBtn'),
    inspDeleteBtn: document.getElementById('inspDeleteBtn'),
    inspTrashBanner: document.getElementById('inspTrashBanner'),
    inspBannerRestoreBtn: document.getElementById('inspBannerRestoreBtn'),
    inspBannerDeleteBtn: document.getElementById('inspBannerDeleteBtn'),
    inspCompleteBtn: document.getElementById('inspCompleteBtn'),
    inspTitle: document.getElementById('inspTitle'),
    inspNotes: document.getElementById('inspNotes'),
    inspList: document.getElementById('inspList'),
    inspPriority: document.getElementById('inspPriority'),
    inspDueDate: document.getElementById('inspDueDate'),
    inspDueTime: document.getElementById('inspDueTime'),
    inspRecurrence: document.getElementById('inspRecurrence'),
    inspSubtaskRatio: document.getElementById('inspSubtaskRatio'),
    inspSubtaskList: document.getElementById('inspSubtaskList'),
    inspSubtaskInput: document.getElementById('inspSubtaskInput'),
    inspSubtaskAddBtn: document.getElementById('inspSubtaskAddBtn'),
    inspTagsList: document.getElementById('inspTagsList'),
    inspTagInput: document.getElementById('inspTagInput'),
    inspTagAddBtn: document.getElementById('inspTagAddBtn'),
    inspFocusLogged: document.getElementById('inspFocusLogged'),
    focusTimerDisplay: document.getElementById('focusTimerDisplay'),
    focusActiveNote: document.getElementById('focusActiveNote'),
    focusStartPauseBtn: document.getElementById('focusStartPauseBtn'),
    focusResetBtn: document.getElementById('focusResetBtn'),
    inspMetaTime: document.getElementById('inspMetaTime'),
    inspRestoreBtn: document.getElementById('inspRestoreBtn'),
    listModal: document.getElementById('listModal'),
    listModalTitle: document.getElementById('listModalTitle'),
    listForm: document.getElementById('listForm'),
    listNameInput: document.getElementById('listNameInput'),
    listColorSwatches: document.getElementById('listColorSwatches'),
    settingsModal: document.getElementById('settingsModal'),
    themeOptionGrid: document.getElementById('themeOptionGrid'),
    exportJsonBtn: document.getElementById('exportJsonBtn'),
    importJsonBtn: document.getElementById('importJsonBtn'),
    importFileInput: document.getElementById('importFileInput'),
    storageDetailText: document.getElementById('storageDetailText'),
    clearCompletedBtn: document.getElementById('clearCompletedBtn'),
    emptyTrashBtn: document.getElementById('emptyTrashBtn'),
    resetDemoBtn: document.getElementById('resetDemoBtn'),
    shortcutsModal: document.getElementById('shortcutsModal'),
    toastContainer: document.getElementById('toastContainer')
  };

  /* =========================================================
     RENDERING
     ========================================================= */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.ui.theme);
    const meta = THEME_META[state.ui.theme] || THEME_META['blueprint'];
    if (el.themeColorMeta) el.themeColorMeta.setAttribute('content', meta.color);
    el.railThemeBtn.title = `Theme: ${meta.label} — click to cycle`;
    el.themeOptionGrid.querySelectorAll('.theme-card').forEach(btn => {
      const isSelected = btn.dataset.setTheme === state.ui.theme;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function renderRail() {
    let html = '';
    SMART_VIEWS.forEach(v => {
      const count = countForView(v.id);
      const isActive = state.ui.activeView === v.id;
      const badgeClass = v.id === 'trash' ? 'danger' : (v.id === 'completed' ? 'muted' : '');
      html += `
        <button type="button" class="rail-item ${isActive ? 'active' : ''}" data-view="${v.id}" title="${v.label}" aria-label="${v.label}${count > 0 ? `, ${count}` : ''}" ${isActive ? 'aria-current="page"' : ''}>
          <svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${v.icon}</svg>
          <span class="rail-label">${v.label}</span>
          ${count > 0 ? `<span class="rail-badge ${badgeClass}" aria-hidden="true">${count}</span>` : ''}
        </button>
      `;
    });
    html += '<div class="rail-divider" role="separator"></div>';
    state.lists.forEach(list => {
      const count = countForView(list.id);
      const isActive = state.ui.activeView === list.id;
      html += `
        <button type="button" class="rail-item ${isActive ? 'active' : ''}" data-view="${list.id}" title="${escapeHtml(list.name)}" aria-label="${escapeHtml(list.name)}${count > 0 ? `, ${count}` : ''}" ${isActive ? 'aria-current="page"' : ''}>
          <span aria-hidden="true" style="width:11px;height:11px;border-radius:9999px;background:${list.color};display:inline-block;margin:3px 0;"></span>
          <span class="rail-label">${escapeHtml(list.name)}</span>
          ${count > 0 ? `<span class="rail-badge muted" aria-hidden="true">${count}</span>` : ''}
        </button>
      `;
    });
    el.railNav.innerHTML = html;
  }

  function renderSidebar() {
    el.sidebarSmartViews.innerHTML = SMART_VIEWS.map(v => {
      const count = countForView(v.id);
      const isActive = state.ui.activeView === v.id;
      return `
        <button type="button" class="nav-row ${isActive ? 'active' : ''}" data-view="${v.id}" ${isActive ? 'aria-current="page"' : ''}>
          <svg class="icon icon-sm" aria-hidden="true" viewBox="0 0 24 24" style="color:${isActive ? 'var(--accent-bright)' : 'var(--text-secondary)'}">${v.icon}</svg>
          <span class="nav-row-title">${v.label}</span>
          ${count > 0 ? `<span class="nav-row-count">${count}</span>` : ''}
        </button>
      `;
    }).join('');

    el.sidebarCustomLists.innerHTML = state.lists.map(list => {
      const count = countForView(list.id);
      const isActive = state.ui.activeView === list.id;
      return `
        <div class="nav-row-item ${isActive ? 'active' : ''}">
          <button type="button" class="nav-row ${isActive ? 'active' : ''}" data-view="${list.id}" ${isActive ? 'aria-current="page"' : ''}>
            <span class="nav-row-dot" aria-hidden="true" style="background:${list.color}"></span>
            <span class="nav-row-title">${escapeHtml(list.name)}</span>
            ${count > 0 ? `<span class="nav-row-count has-actions">${count}</span>` : ''}
          </button>
          <div class="nav-row-actions">
            <button type="button" class="sidebar-add-btn" data-edit-list="${list.id}" title="Edit list" aria-label="Edit ${escapeHtml(list.name)} list">
              <svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            </button>
            <button type="button" class="sidebar-add-btn danger" data-delete-list="${list.id}" title="Delete list" aria-label="Delete ${escapeHtml(list.name)} list">
              <svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');

    const tags = getAllTagsWithCounts();
    if (tags.length === 0) {
      el.sidebarTags.innerHTML = '<span class="tag-cloud-empty">No tags yet. Type #tag when adding a task.</span>';
    } else {
      el.sidebarTags.innerHTML = tags.map(([tag, count]) => {
        const isActive = state.ui.filterTag === tag;
        return `
          <button type="button" class="tag-chip ${isActive ? 'active' : ''}" data-tag="${escapeHtml(tag)}" aria-pressed="${isActive}">
            <span>#${escapeHtml(tag)}</span>
            <span class="tabular" style="opacity:0.8;font-size:11px;">${count}</span>
          </button>
        `;
      }).join('');
    }

    const nonTrashed = state.tasks.filter(t => !t.trashed);
    const doneCount = nonTrashed.filter(t => t.completed).length;
    const activeCount = nonTrashed.length - doneCount;
    const pct = nonTrashed.length > 0 ? Math.round((doneCount / nonTrashed.length) * 100) : 0;
    el.statsProgressText.textContent = `${pct}%`;
    el.statsProgressBar.style.width = `${pct}%`;
    el.statsProgressTrack.setAttribute('aria-valuenow', String(pct));
    el.statsSummaryText.textContent = `${activeCount} active · ${doneCount} done`;
    el.statsStorageText.textContent = `${getStorageSizeKB()} KB`;
  }

  function renderMobileTabs() {
    const tabs = [
      ...SMART_VIEWS.slice(0, 5),
      ...state.lists.map(l => ({ id: l.id, label: l.name, color: l.color }))
    ];
    el.mobileTabsBar.innerHTML = tabs.map(t => {
      const isActive = state.ui.activeView === t.id;
      return `
        <button type="button" class="mobile-tab ${isActive ? 'active' : ''}" data-view="${t.id}" ${isActive ? 'aria-current="page"' : ''}>
          ${t.color ? `<span class="meta-dot" aria-hidden="true" style="background:${t.color}"></span>` : ''}
          <span>${escapeHtml(t.label)}</span>
        </button>
      `;
    }).join('');
  }

  function renderListSelectors() {
    const optionsHtml = `<option value="inbox">Inbox</option>` +
      state.lists.map(l => `<option value="${l.id}">${escapeHtml(l.name)}</option>`).join('');
    const prevComp = el.compListSelect.value;
    el.compListSelect.innerHTML = optionsHtml;
    if (state.lists.some(l => l.id === state.ui.activeView)) {
      el.compListSelect.value = state.ui.activeView;
    } else if (prevComp && (prevComp === 'inbox' || state.lists.some(l => l.id === prevComp))) {
      el.compListSelect.value = prevComp;
    } else {
      el.compListSelect.value = 'inbox';
    }
    el.inspList.innerHTML = optionsHtml;
  }

  function renderWorkspaceHeader() {
    const view = state.ui.activeView;
    const smart = SMART_VIEWS.find(v => v.id === view);
    const custom = state.lists.find(l => l.id === view);
    const title = smart ? smart.label : (custom ? custom.name : 'Inbox');

    el.viewTitle.innerHTML = custom
      ? `<span aria-hidden="true" style="width:10px;height:10px;border-radius:9999px;background:${custom.color};display:inline-block;flex-shrink:0;"></span><span>${escapeHtml(title)}</span>`
      : escapeHtml(title);

    const filtered = getFilteredTasks();
    const activeInView = filtered.filter(t => !t.completed).length;
    const doneInView = filtered.filter(t => t.completed).length;

    if (view === 'trash') {
      el.viewSubtitle.textContent = `${filtered.length} deleted item${filtered.length === 1 ? '' : 's'}`;
    } else if (view === 'completed') {
      el.viewSubtitle.textContent = `${filtered.length} completed task${filtered.length === 1 ? '' : 's'}`;
    } else {
      el.viewSubtitle.textContent = `${activeInView} remaining${doneInView > 0 ? ` · ${doneInView} completed` : ''}`;
    }

    const trashedCount = countForView('trash');
    el.headerEmptyTrashBtn.hidden = !(view === 'trash' && trashedCount > 0);
    el.toggleCompletedBtn.hidden = view === 'trash' || view === 'completed';

    el.toggleCompletedBtn.classList.toggle('active', state.ui.showCompletedInLists);
    el.toggleCompletedBtn.setAttribute('aria-pressed', String(state.ui.showCompletedInLists));
    el.bulkModeBtn.classList.toggle('active', bulkMode);
    el.bulkModeBtn.setAttribute('aria-pressed', String(bulkMode));
    el.sortSelect.value = state.ui.sortBy;

    el.priorityFilters.querySelectorAll('.pill-btn').forEach(btn => {
      const isActive = btn.dataset.prio === state.ui.filterPriority;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });

    if (state.ui.filterTag) {
      el.activeTagResetBtn.hidden = false;
      el.activeTagResetBtn.classList.add('active');
      el.activeTagResetBtn.textContent = `#${state.ui.filterTag} ×`;
      el.activeTagResetBtn.setAttribute('aria-label', `Clear tag filter ${state.ui.filterTag}`);
    } else {
      el.activeTagResetBtn.hidden = true;
    }

    el.bulkBar.classList.toggle('visible', bulkMode);
    el.bulkCountLabel.textContent = `${bulkSelectedIds.size} selected`;
    el.bulkCompleteBtn.hidden = view === 'trash';
    el.bulkHighPrioBtn.hidden = view === 'trash';
    el.bulkDeleteBtn.textContent = view === 'trash' ? 'Delete Forever' : 'Delete';

    el.composerForm.hidden = view === 'trash';
  }

  function renderTaskRow(task) {
    const today = getLocalDateStr(0);
    const isSelected = state.ui.selectedTaskId === task.id;
    const isBulkChecked = bulkSelectedIds.has(task.id);
    const listObj = state.lists.find(l => l.id === task.listId);
    const isOverdue = !task.completed && !task.trashed && task.dueDate && task.dueDate < today;
    const isToday = !task.completed && !task.trashed && task.dueDate === today;
    const subtasks = task.subtasks || [];
    const subDone = subtasks.filter(s => s.completed).length;

    const metaParts = [];
    if (task.dueDate) {
      const cls = isOverdue ? 'overdue' : (isToday ? 'today' : '');
      metaParts.push(`<span class="meta-badge ${cls}">${escapeHtml(formatDueLabel(task.dueDate, task.dueTime))}</span>`);
    }
    if (task.recurrence && task.recurrence !== 'none') {
      metaParts.push(`<span class="meta-badge" title="Repeats ${task.recurrence}">↻ ${task.recurrence}</span>`);
    }
    if (task.priority !== 'none') {
      metaParts.push(`<span class="meta-badge prio-${task.priority}">${task.priority}</span>`);
    }
    if (listObj && state.ui.activeView !== listObj.id) {
      metaParts.push(`<span class="meta-badge"><span class="meta-dot" aria-hidden="true" style="background:${listObj.color}"></span>${escapeHtml(listObj.name)}</span>`);
    }
    if (subtasks.length > 0) {
      metaParts.push(`
        <span class="meta-badge" title="${subDone} of ${subtasks.length} subtasks done">
          <svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
          <span>${subDone}/${subtasks.length}</span>
        </span>
      `);
    }
    if (task.focusMinutes > 0) {
      metaParts.push(`<span class="meta-badge">${task.focusMinutes}m focus</span>`);
    }
    (task.tags || []).forEach(tag => {
      metaParts.push(`<span class="meta-tag">#${escapeHtml(tag)}</span>`);
    });

    const canDrag = state.ui.sortBy === 'manual' && !bulkMode && state.ui.activeView !== 'trash';
    const draggableAttr = canDrag ? 'draggable="true"' : '';
    const safeTitle = escapeHtml(task.title || 'Untitled task');

    return `
      <div class="task-row ${task.completed ? 'completed' : ''} ${isSelected ? 'selected' : ''}" data-task-id="${task.id}" tabindex="0" aria-selected="${isSelected}" ${draggableAttr}>
        <div class="task-check-wrap">
          ${bulkMode ? `
            <button type="button" class="bulk-checkbox ${isBulkChecked ? 'checked' : ''}" data-bulk-toggle="${task.id}" aria-label="Select ${safeTitle}" aria-pressed="${isBulkChecked}">
              ${isBulkChecked ? '<svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
            </button>
          ` : (task.trashed ? `
            <span class="task-checkbox prio-${task.priority} ${task.completed ? 'checked' : ''}" aria-hidden="true" style="opacity:0.55;cursor:default;">
              ${task.completed ? '<svg class="icon icon-xs" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
            </span>
          ` : `
            <button type="button" class="task-checkbox prio-${task.priority} ${task.completed ? 'checked' : ''}" data-toggle-complete="${task.id}" aria-label="${task.completed ? 'Mark incomplete' : 'Mark complete'}: ${safeTitle}" aria-pressed="${task.completed}">
              ${task.completed ? '<svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
            </button>
          `)}
        </div>
        <div class="task-body">
          <div class="task-title-line">
            <div class="task-title">${safeTitle}</div>
          </div>
          ${task.notes ? `<div class="task-note-preview">${escapeHtml(task.notes)}</div>` : ''}
          ${metaParts.length > 0 ? `<div class="task-meta">${metaParts.join('')}</div>` : ''}
        </div>
        <div class="task-row-right">
          ${task.trashed ? `
            <button type="button" class="icon-btn" data-restore-task="${task.id}" title="Restore task" aria-label="Restore ${safeTitle}">
              <svg class="icon icon-sm" aria-hidden="true" viewBox="0 0 24 24"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
            </button>
            <button type="button" class="icon-btn danger" data-delete-forever="${task.id}" title="Delete permanently" aria-label="Delete ${safeTitle} permanently">
              <svg class="icon icon-sm" aria-hidden="true" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          ` : `
            <button type="button" class="pin-btn ${task.pinned ? 'pinned' : ''}" data-toggle-pin="${task.id}" title="${task.pinned ? 'Unstar' : 'Star task'}" aria-label="${task.pinned ? 'Unstar' : 'Star'}: ${safeTitle}" aria-pressed="${task.pinned}">
              <svg class="icon icon-sm" aria-hidden="true" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
            </button>
          `}
          ${canDrag ? `
            <div class="drag-handle" title="Drag to reorder" aria-hidden="true">
              <svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></svg>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function getEmptyStateConfig(isSearch) {
    const view = state.ui.activeView;
    if (isSearch) {
      return {
        title: 'No matches',
        desc: 'Try clearing your search or filters.',
        actions: '<button type="button" class="btn-secondary-sm" data-empty-action="clear-filters" aria-label="Clear all filters">Clear Filters</button>'
      };
    }
    if (view === 'trash') {
      return {
        title: 'Trash is empty',
        desc: 'Deleted tasks stay here until you remove them.',
        actions: ''
      };
    }
    if (view === 'completed') {
      return {
        title: 'No completed tasks',
        desc: 'Tasks you check off will show here.',
        actions: ''
      };
    }
    if (view === 'pinned') {
      return {
        title: 'No pinned tasks',
        desc: 'Pin a task to keep it here.',
        actions: ''
      };
    }
    if (view === 'today') {
      return {
        title: 'Nothing due today',
        desc: 'Capture a task or set a due date.',
        actions: '<button type="button" class="btn-primary-sm" data-empty-action="focus-composer" aria-label="Capture a task for today">Capture Task</button>'
      };
    }
    if (view === 'upcoming') {
      return {
        title: 'No upcoming tasks',
        desc: 'Add a task with a future date.',
        actions: '<button type="button" class="btn-primary-sm" data-empty-action="focus-composer" aria-label="Capture an upcoming task">Capture Task</button>'
      };
    }
    return {
      title: 'All clear here',
      desc: 'Capture a task below.',
      actions: `<button type="button" class="btn-primary-sm" data-empty-action="focus-composer" aria-label="Capture a new task">Capture Task</button>`
    };
  }

  function renderTaskFeed() {
    const tasks = getFilteredTasks();
    if (tasks.length === 0) {
      const isSearch = Boolean(state.ui.searchQuery.trim() || state.ui.filterPriority !== 'all' || state.ui.filterTag);
      const cfg = getEmptyStateConfig(isSearch);
      el.taskFeedInner.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon" aria-hidden="true">
            <svg class="icon" viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
          </div>
          <div class="empty-title">${cfg.title}</div>
          <div class="empty-desc">${cfg.desc}</div>
          ${cfg.actions ? `<div class="empty-actions">${cfg.actions}</div>` : ''}
        </div>
      `;
      return;
    }

    const activeTasks = tasks.filter(t => !t.completed);
    const completedTasks = tasks.filter(t => t.completed);

    let html = '';
    if (state.ui.activeView === 'trash' || state.ui.activeView === 'completed') {
      html += `
        <div class="task-group">
          <div class="task-group-header">
            <span>${state.ui.activeView === 'trash' ? 'Deleted Tasks' : 'Completed Tasks'}</span>
            <span class="tabular">${tasks.length}</span>
          </div>
          ${tasks.map(renderTaskRow).join('')}
        </div>
      `;
    } else {
      if (activeTasks.length > 0) {
        html += `
          <div class="task-group">
            <div class="task-group-header">
              <span>Active Tasks</span>
              <span class="tabular">${activeTasks.length}</span>
            </div>
            ${activeTasks.map(renderTaskRow).join('')}
          </div>
        `;
      }
      if (completedTasks.length > 0) {
        html += `
          <div class="task-group">
            <div class="task-group-header">
              <span>Completed</span>
              <span class="tabular">${completedTasks.length}</span>
            </div>
            ${completedTasks.map(renderTaskRow).join('')}
          </div>
        `;
      }
    }

    el.taskFeedInner.innerHTML = html;
  }

  function renderInspector() {
    const task = state.tasks.find(t => t.id === state.ui.selectedTaskId);
    if (!task) {
    el.inspectorPane.classList.add('closed');
    el.inspectorPane.inert = true;
    el.inspectorPane.setAttribute('aria-hidden', 'true');
    el.inspectorPane.setAttribute('aria-expanded', 'false');
      return;
    }
    el.inspectorPane.classList.remove('closed');
    el.inspectorPane.inert = false;
    el.inspectorPane.setAttribute('aria-hidden', 'false');
    el.inspectorPane.setAttribute('aria-expanded', 'true');

    el.inspTrashBanner.classList.toggle('visible', Boolean(task.trashed));

    el.inspCompleteBtn.className = `task-checkbox prio-${task.priority} ${task.completed ? 'checked' : ''}`;
    el.inspCompleteBtn.disabled = Boolean(task.trashed);
    el.inspCompleteBtn.setAttribute('aria-pressed', String(Boolean(task.completed)));
    el.inspCompleteBtn.innerHTML = task.completed
      ? '<svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>'
      : '';

    if (document.activeElement !== el.inspTitle) el.inspTitle.value = task.title;
    if (document.activeElement !== el.inspNotes) el.inspNotes.value = task.notes || '';
    el.inspList.value = task.listId || 'inbox';
    el.inspPriority.value = task.priority || 'none';
    el.inspDueDate.value = task.dueDate || '';
    el.inspDueTime.value = task.dueTime || '';
    el.inspRecurrence.value = task.recurrence || 'none';

    const todayStr = getLocalDateStr(0);
    const tomorrowStr = getLocalDateStr(1);
    const nextWeekStr = getLocalDateStr(7);
    document.querySelectorAll('[data-qdate]').forEach(btn => {
      const m = btn.dataset.qdate;
      const isMatch = (m === 'today' && task.dueDate === todayStr) ||
        (m === 'tomorrow' && task.dueDate === tomorrowStr) ||
        (m === 'nextweek' && task.dueDate === nextWeekStr);
      btn.classList.toggle('active', isMatch);
    });

    el.inspPinBtn.classList.toggle('active', Boolean(task.pinned));
    el.inspPinBtn.setAttribute('aria-pressed', String(Boolean(task.pinned)));
    el.inspPinBtn.style.color = task.pinned ? 'var(--warning)' : '';

    const subtasks = task.subtasks || [];
    const subDone = subtasks.filter(s => s.completed).length;
    el.inspSubtaskRatio.textContent = `${subDone}/${subtasks.length}`;
    el.inspSubtaskList.innerHTML = subtasks.map(st => `
      <div class="subtask-row">
        <button type="button" class="subtask-check ${st.completed ? 'checked' : ''}" data-toggle-subtask="${st.id}" aria-label="${st.completed ? 'Mark subtask incomplete' : 'Mark subtask complete'}: ${escapeHtml(st.title)}" aria-pressed="${st.completed}">
          ${st.completed ? '<svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
        </button>
        <span class="subtask-text ${st.completed ? 'completed' : ''}">${escapeHtml(st.title)}</span>
        <button type="button" class="sidebar-add-btn danger" data-delete-subtask="${st.id}" title="Remove subtask" aria-label="Remove subtask ${escapeHtml(st.title)}">
          <svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </div>
    `).join('');

    el.inspTagsList.innerHTML = (task.tags || []).map(tag => `
      <span class="removable-tag">
        #${escapeHtml(tag)}
        <button type="button" data-remove-tag="${escapeHtml(tag)}" title="Remove tag" aria-label="Remove tag ${escapeHtml(tag)}">
          <svg class="icon icon-xs" aria-hidden="true" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>
      </span>
    `).join('');

    el.inspFocusLogged.textContent = `${task.focusMinutes || 0}m logged`;
    if (focusTaskId !== task.id && !focusRunning) {
      focusTaskId = task.id;
      focusSecondsRemaining = focusDurationMinutes * 60;
    }
    updateFocusDisplay();

    el.inspMetaTime.textContent = task.trashed
      ? `Deleted ${formatRelativeTime(task.trashedAt)}`
      : `Updated ${formatRelativeTime(task.updatedAt)}`;
    el.inspRestoreBtn.hidden = !task.trashed;
  }

  function renderComposerChips() {
    const dueLabels = ['No date', 'Today', 'Tomorrow', '+7 Days'];
    el.compDueLabel.textContent = dueLabels[composerDueMode];
    el.compDueBtn.classList.toggle('active', composerDueMode !== 0);

    const prioLabels = { none: 'Priority: None', low: 'Priority: Low', medium: 'Priority: Med', high: 'Priority: High' };
    el.compPrioLabel.textContent = prioLabels[composerPriority];
    el.compPrioBtn.classList.toggle('active', composerPriority !== 'none');
  }

  function renderAll() {
    applyTheme();
    renderRail();
    renderSidebar();
    renderMobileTabs();
    renderListSelectors();
    renderWorkspaceHeader();
    renderTaskFeed();
    renderInspector();
    renderComposerChips();
    el.searchInput.value = state.ui.searchQuery || '';
    el.searchClearBtn.hidden = !state.ui.searchQuery;
  }

  /* =========================================================
     TASK MUTATIONS
     ========================================================= */
  function addTaskFromComposer(rawText) {
    let text = rawText.trim();
    if (!text) return;

    const tags = [];
    text = text.replace(/(^|\s)#([a-zA-Z0-9_-]+)/g, (match, space, tag) => {
      const clean = tag.toLowerCase();
      if (!tags.includes(clean)) tags.push(clean);
      return space;
    });

    let priority = composerPriority;
    text = text.replace(/(^|\s)!(high|med|medium|low)\b/gi, (match, space, p) => {
      const norm = p.toLowerCase();
      priority = norm === 'med' ? 'medium' : norm;
      return space;
    });

    text = text.replace(/\s+/g, ' ').trim();
    if (!text) return;

    let dueDate = null;
    if (composerDueMode === 1) dueDate = getLocalDateStr(0);
    else if (composerDueMode === 2) dueDate = getLocalDateStr(1);
    else if (composerDueMode === 3) dueDate = getLocalDateStr(7);
    else if (state.ui.activeView === 'today') dueDate = getLocalDateStr(0);
    else if (state.ui.activeView === 'upcoming') dueDate = getLocalDateStr(1);

    const minOrder = state.tasks.reduce((min, t) => Math.min(min, t.order ?? 0), 0);
    const now = new Date().toISOString();
    const newTask = {
      id: uid('t'),
      title: text,
      notes: '',
      completed: false,
      completedAt: null,
      listId: el.compListSelect.value || 'inbox',
      priority,
      dueDate,
      dueTime: null,
      recurrence: 'none',
      pinned: state.ui.activeView === 'pinned',
      tags,
      subtasks: [],
      focusMinutes: 0,
      order: minOrder - 1,
      trashed: false,
      trashedAt: null,
      createdAt: now,
      updatedAt: now
    };

    state.tasks.unshift(newTask);
    saveState();
    renderAll();
    showToast('Task captured');
  }

  function toggleTaskComplete(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task || task.trashed) return;
    snapshotForUndo();
    const now = new Date().toISOString();
    task.completed = !task.completed;
    task.completedAt = task.completed ? now : null;
    task.updatedAt = now;

    if (task.completed && task.recurrence && task.recurrence !== 'none') {
      const nextDate = nextRecurrenceDate(task.dueDate, task.recurrence);
      if (nextDate) {
        const nextTask = {
          ...task,
          id: uid('t'),
          completed: false,
          completedAt: null,
          dueDate: nextDate,
          subtasks: (task.subtasks || []).map(s => ({ ...s, id: uid('st'), completed: false })),
          createdAt: now,
          updatedAt: now
        };
        state.tasks.unshift(nextTask);
        showToast(`Completed · Next scheduled for ${formatDueLabel(nextDate, task.dueTime)}`, true);
      }
    } else if (task.completed) {
      showToast('Task done', true);
    }

    saveState();
    renderAll();
  }

  function toggleTaskPin(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task || task.trashed) return;
    task.pinned = !task.pinned;
    task.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
  }

  function deleteTask(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return;
    snapshotForUndo();
    if (task.trashed) {
      state.tasks = state.tasks.filter(t => t.id !== taskId);
      if (state.ui.selectedTaskId === taskId) state.ui.selectedTaskId = null;
      saveState();
      renderAll();
      showToast('Deleted forever', true);
    } else {
      task.trashed = true;
      task.trashedAt = new Date().toISOString();
      if (state.ui.selectedTaskId === taskId) state.ui.selectedTaskId = null;
      saveState();
      renderAll();
      showToast('Moved to trash', true);
    }
  }

  function restoreTask(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return;
    task.trashed = false;
    task.trashedAt = null;
    task.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
    showToast('Task restored');
  }

  function duplicateTask(taskId) {
    const task = state.tasks.find(t => t.id === taskId);
    if (!task) return;
    const now = new Date().toISOString();
    const copy = {
      ...task,
      id: uid('t'),
      title: `${task.title} (Copy)`,
      completed: false,
      completedAt: null,
      trashed: false,
      trashedAt: null,
      subtasks: (task.subtasks || []).map(s => ({ ...s, id: uid('st') })),
      tags: [...(task.tags || [])],
      createdAt: now,
      updatedAt: now
    };
    state.tasks.unshift(copy);
    state.ui.selectedTaskId = copy.id;
    saveState();
    renderAll();
    showToast('Task duplicated');
  }

  /* =========================================================
     FOCUS TIMER
     ========================================================= */
  function updateFocusDisplay() {
    const mins = Math.floor(focusSecondsRemaining / 60);
    const secs = focusSecondsRemaining % 60;
    const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    el.focusTimerDisplay.textContent = formatted;
    el.focusStartPauseBtn.textContent = focusRunning ? 'Pause' : 'Start Focus';

    document.querySelectorAll('[data-focus-min]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.focusMin) === focusDurationMinutes);
    });

    const activeFocusTask = focusTaskId ? state.tasks.find(t => t.id === focusTaskId) : null;
    if (focusRunning && activeFocusTask) {
      el.headerFocusPill.hidden = false;
      el.headerFocusLabel.textContent = formatted;
      el.headerFocusPill.title = `Focusing on: ${activeFocusTask.title}`;
    } else {
      el.headerFocusPill.hidden = true;
    }

    if (focusRunning && activeFocusTask && state.ui.selectedTaskId !== focusTaskId) {
      el.focusActiveNote.hidden = false;
      el.focusActiveNote.textContent = `Running on "${activeFocusTask.title}"`;
    } else {
      el.focusActiveNote.hidden = true;
    }
  }

  function stopFocusTimer() {
    if (focusTimerInterval) {
      clearInterval(focusTimerInterval);
      focusTimerInterval = null;
    }
    focusRunning = false;
    updateFocusDisplay();
  }

  function toggleFocusTimer() {
    if (focusRunning) {
      stopFocusTimer();
      return;
    }
    focusTaskId = state.ui.selectedTaskId;
    focusRunning = true;
    updateFocusDisplay();
    focusTimerInterval = setInterval(() => {
      focusSecondsRemaining--;
      if (focusSecondsRemaining <= 0) {
        stopFocusTimer();
        const t = state.tasks.find(x => x.id === focusTaskId);
        if (t) {
          t.focusMinutes = (t.focusMinutes || 0) + focusDurationMinutes;
          t.updatedAt = new Date().toISOString();
          saveState();
          renderAll();
        }
        focusSecondsRemaining = focusDurationMinutes * 60;
        updateFocusDisplay();
        showToast(`Focus session complete (+${focusDurationMinutes}m logged)`);
      } else {
        updateFocusDisplay();
      }
    }, 1000);
  }

  /* =========================================================
     MODALS (<dialog>) & TOASTS
     ========================================================= */
  function syncSettingsModalState() {
    const completedCount = state.tasks.filter(t => t.completed && !t.trashed).length;
    const trashedCount = state.tasks.filter(t => t.trashed).length;
    el.storageDetailText.textContent = `Using ${getStorageSizeKB()} KB in browser localStorage (${state.tasks.length} total tasks, ${state.lists.length} custom lists).`;
    el.clearCompletedBtn.textContent = completedCount > 0 ? `Clear Completed (${completedCount})` : 'Clear Completed';
    el.clearCompletedBtn.disabled = completedCount === 0;
    el.emptyTrashBtn.textContent = trashedCount > 0 ? `Empty Trash (${trashedCount})` : 'Empty Trash';
    el.emptyTrashBtn.disabled = trashedCount === 0;
  }

  function openModal(id) {
    const dialog = document.getElementById(id);
    if (!dialog) return;
    lastFocusedElement = document.activeElement;
    if (id === 'settingsModal') syncSettingsModalState();
    if (!dialog.open) dialog.showModal();
    trapFocus(dialog);
  }

  function trapFocus(dialog) {
    const focusable = dialog.querySelectorAll(
      'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    dialog._focusTrapHandler = e => {
      if (e.key !== 'Tab') return;
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last || !dialog.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    dialog.addEventListener('keydown', dialog._focusTrapHandler);
    if (first) setTimeout(() => first.focus(), 40);
  }

  function untrapFocus(dialog) {
    if (dialog._focusTrapHandler) {
      dialog.removeEventListener('keydown', dialog._focusTrapHandler);
      dialog._focusTrapHandler = null;
    }
  }

  function closeModal(id) {
    const dialog = document.getElementById(id);
    if (dialog && dialog.open) {
      untrapFocus(dialog);
      dialog.close();
    }
  }

  function closeAllModals() {
    document.querySelectorAll('dialog.modal-dialog[open]').forEach(d => {
      untrapFocus(d);
      d.close();
    });
  }

  document.querySelectorAll('dialog.modal-dialog').forEach(dialog => {
    dialog.addEventListener('click', e => {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function' && document.contains(lastFocusedElement)) {
        lastFocusedElement.focus();
      }
      lastFocusedElement = null;
    });
  });

  function showToast(message, withUndo = false) {
    el.toastContainer.innerHTML = '';
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<span>${escapeHtml(message)}</span>${withUndo ? '<button type="button" class="toast-action">Undo</button>' : ''}`;
    if (withUndo) {
      toast.querySelector('.toast-action').addEventListener('click', () => {
        restoreUndo();
        toast.remove();
      });
    }
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, 4200);
  }

  /* =========================================================
     LOADING STATES (UI/UX Pro Max Priority 2)
     ========================================================= */
  function setButtonLoading(btn, isLoading) {
    if (!btn) return;
    if (isLoading) {
      btn.classList.add('btn-loading');
      btn.setAttribute('aria-busy', 'true');
      btn.disabled = true;
    } else {
      btn.classList.remove('btn-loading');
      btn.removeAttribute('aria-busy');
      btn.disabled = false;
    }
  }

  /* =========================================================
     FORM ERROR STATES (UI/UX Pro Max Priority 8)
     ========================================================= */
  function showFieldError(input, message) {
    if (!input) return;
    input.classList.add('error');
    input.setAttribute('aria-invalid', 'true');
    // Remove existing error
    const existing = input.parentNode.querySelector('.field-error');
    if (existing) existing.remove();
    const errorEl = document.createElement('span');
    errorEl.className = 'field-error';
    errorEl.textContent = message;
    errorEl.setAttribute('aria-live', 'polite');
    input.parentNode.appendChild(errorEl);
  }

  function clearFieldError(input) {
    if (!input) return;
    input.classList.remove('error');
    input.removeAttribute('aria-invalid');
    const existing = input.parentNode.querySelector('.field-error');
    if (existing) existing.remove();
  }

  /* =========================================================
     DEEP LINKING SUPPORT (UI/UX Pro Max Priority 9)
     ========================================================= */
  function handleDeepLink() {
    const hash = window.location.hash.replace('#', '');
    if (!hash) return;
    const validViews = ['inbox', 'today', 'upcoming', 'pinned', 'trash', 'completed'];
    if (validViews.includes(hash)) {
      state.ui.activeView = hash;
      state.ui.selectedTaskId = null;
      saveState();
      renderAll();
    } else if (hash.startsWith('task:')) {
      const taskId = hash.replace('task:', '');
      const task = state.tasks.find(t => t.id === taskId);
      if (task) {
        state.ui.selectedTaskId = taskId;
        saveState();
        renderTaskFeed();
        renderInspector();
      }
    }
  }

  window.addEventListener('hashchange', handleDeepLink);

  function openListModal(listId = null) {
    editingListId = listId;
    const existing = listId ? state.lists.find(l => l.id === listId) : null;
    el.listModalTitle.textContent = existing ? 'Edit List' : 'New List';
    el.listNameInput.value = existing ? existing.name : '';
    selectedListColor = existing ? existing.color : LIST_COLORS[0];
    renderColorSwatches();
    openModal('listModal');
    setTimeout(() => el.listNameInput.focus(), 40);
  }

  function renderColorSwatches() {
    el.listColorSwatches.innerHTML = LIST_COLORS.map(c => `
      <button type="button" class="color-swatch ${c === selectedListColor ? 'selected' : ''}" data-color="${c}" style="background:${c}" aria-label="Select color ${c}" aria-pressed="${c === selectedListColor}"></button>
    `).join('');
  }

  function closeMobileSidebar() {
    el.sidebarPane.classList.remove('mobile-open');
    el.drawerBackdrop.classList.remove('open');
    el.drawerBackdrop.setAttribute('aria-hidden', 'true');
    el.mobileMenuBtn.setAttribute('aria-expanded', 'false');
    el.sidebarPane.setAttribute('aria-expanded', 'false');
  }

  /* =========================================================
     EVENT LISTENERS
     ========================================================= */
  function switchView(viewId) {
    state.ui.activeView = viewId;
    bulkSelectedIds.clear();
    saveState();
    renderAll();
    closeMobileSidebar();
  }

  [el.railNav, el.sidebarSmartViews, el.mobileTabsBar].forEach(container => {
    container.addEventListener('click', e => {
      const btn = e.target.closest('[data-view]');
      if (btn) switchView(btn.dataset.view);
    });
  });

  el.sidebarCustomLists.addEventListener('click', e => {
    const editBtn = e.target.closest('[data-edit-list]');
    if (editBtn) {
      e.stopPropagation();
      openListModal(editBtn.dataset.editList);
      return;
    }
    const delBtn = e.target.closest('[data-delete-list]');
    if (delBtn) {
      e.stopPropagation();
      const lid = delBtn.dataset.deleteList;
      snapshotForUndo();
      state.lists = state.lists.filter(l => l.id !== lid);
      state.tasks.forEach(t => { if (t.listId === lid) t.listId = 'inbox'; });
      if (state.ui.activeView === lid) state.ui.activeView = 'inbox';
      saveState();
      renderAll();
      showToast('List deleted — tasks moved to Inbox', true);
      return;
    }
    const row = e.target.closest('[data-view]');
    if (row) switchView(row.dataset.view);
  });

  el.sidebarTags.addEventListener('click', e => {
    const btn = e.target.closest('[data-tag]');
    if (!btn) return;
    const tag = btn.dataset.tag;
    state.ui.filterTag = state.ui.filterTag === tag ? null : tag;
    saveState();
    renderAll();
    closeMobileSidebar();
  });

  el.activeTagResetBtn.addEventListener('click', () => {
    state.ui.filterTag = null;
    saveState();
    renderAll();
  });

  el.searchInput.addEventListener('input', () => {
    state.ui.searchQuery = el.searchInput.value;
    saveState();
    renderWorkspaceHeader();
    renderTaskFeed();
    el.searchClearBtn.hidden = !state.ui.searchQuery;
  });

  el.searchClearBtn.addEventListener('click', () => {
    state.ui.searchQuery = '';
    el.searchInput.value = '';
    saveState();
    renderWorkspaceHeader();
    renderTaskFeed();
    el.searchClearBtn.hidden = true;
    el.searchInput.focus();
  });

  el.priorityFilters.addEventListener('click', e => {
    const btn = e.target.closest('[data-prio]');
    if (!btn) return;
    state.ui.filterPriority = btn.dataset.prio;
    saveState();
    renderWorkspaceHeader();
    renderTaskFeed();
  });

  el.priorityFilters.addEventListener('keydown', e => {
    const btn = e.target.closest('[data-prio]');
    if (!btn) return;
    const buttons = Array.from(el.priorityFilters.querySelectorAll('[data-prio]'));
    const idx = buttons.indexOf(btn);
    let nextIdx = idx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      nextIdx = (idx + 1) % buttons.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      nextIdx = (idx - 1 + buttons.length) % buttons.length;
    }
    if (nextIdx !== idx) {
      buttons[nextIdx].focus();
      buttons[nextIdx].click();
    }
  });

  el.sortSelect.addEventListener('change', () => {
    state.ui.sortBy = el.sortSelect.value;
    saveState();
    renderTaskFeed();
  });

  el.toggleCompletedBtn.addEventListener('click', () => {
    state.ui.showCompletedInLists = !state.ui.showCompletedInLists;
    saveState();
    renderWorkspaceHeader();
    renderTaskFeed();
  });

  el.headerFocusPill.addEventListener('click', () => {
    if (!focusTaskId) return;
    const t = state.tasks.find(x => x.id === focusTaskId && !x.trashed);
    if (!t) return;
    state.ui.selectedTaskId = t.id;
    saveState();
    renderTaskFeed();
    renderInspector();
  });

  function emptyTrashNow() {
    const trashedCount = countForView('trash');
    if (trashedCount === 0) return;
    snapshotForUndo();
    if (state.ui.selectedTaskId) {
      const sel = state.tasks.find(t => t.id === state.ui.selectedTaskId);
      if (sel && sel.trashed) state.ui.selectedTaskId = null;
    }
    state.tasks = state.tasks.filter(t => !t.trashed);
    saveState();
    renderAll();
    showToast('Trash emptied', true);
  }

  el.headerEmptyTrashBtn.addEventListener('click', emptyTrashNow);

  el.bulkModeBtn.addEventListener('click', () => {
    bulkMode = !bulkMode;
    bulkSelectedIds.clear();
    renderWorkspaceHeader();
    renderTaskFeed();
  });

  el.bulkCancelBtn.addEventListener('click', () => {
    bulkMode = false;
    bulkSelectedIds.clear();
    renderWorkspaceHeader();
    renderTaskFeed();
  });

  el.bulkSelectAllBtn.addEventListener('click', () => {
    const visible = getFilteredTasks();
    if (bulkSelectedIds.size === visible.length) {
      bulkSelectedIds.clear();
    } else {
      visible.forEach(t => bulkSelectedIds.add(t.id));
    }
    renderWorkspaceHeader();
    renderTaskFeed();
  });

  el.bulkCompleteBtn.addEventListener('click', () => {
    if (bulkSelectedIds.size === 0) return;
    snapshotForUndo();
    const now = new Date().toISOString();
    state.tasks.forEach(t => {
      if (bulkSelectedIds.has(t.id) && !t.trashed) {
        t.completed = true;
        t.completedAt = now;
        t.updatedAt = now;
      }
    });
    bulkSelectedIds.clear();
    bulkMode = false;
    saveState();
    renderAll();
    showToast('Selected tasks done', true);
  });

  el.bulkHighPrioBtn.addEventListener('click', () => {
    if (bulkSelectedIds.size === 0) return;
    snapshotForUndo();
    const now = new Date().toISOString();
    state.tasks.forEach(t => {
      if (bulkSelectedIds.has(t.id) && !t.trashed) {
        t.priority = 'high';
        t.updatedAt = now;
      }
    });
    bulkSelectedIds.clear();
    bulkMode = false;
    saveState();
    renderAll();
    showToast('Priority set to High', true);
  });

  el.bulkDeleteBtn.addEventListener('click', () => {
    if (bulkSelectedIds.size === 0) return;
    snapshotForUndo();
    const now = new Date().toISOString();
    if (state.ui.activeView === 'trash') {
      state.tasks = state.tasks.filter(t => !bulkSelectedIds.has(t.id));
    } else {
      state.tasks.forEach(t => {
        if (bulkSelectedIds.has(t.id)) {
          t.trashed = true;
          t.trashedAt = now;
        }
      });
    }
    if (bulkSelectedIds.has(state.ui.selectedTaskId)) state.ui.selectedTaskId = null;
    bulkSelectedIds.clear();
    bulkMode = false;
    saveState();
    renderAll();
    showToast(state.ui.activeView === 'trash' ? 'Selected tasks deleted forever' : 'Selected tasks moved to trash', true);
  });

  el.mobileMenuBtn.addEventListener('click', () => {
    const isOpen = el.sidebarPane.classList.toggle('mobile-open');
    el.drawerBackdrop.classList.toggle('open', isOpen);
    el.drawerBackdrop.setAttribute('aria-hidden', String(!isOpen));
    el.mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
    el.sidebarPane.setAttribute('aria-expanded', String(isOpen));
  });
  el.drawerBackdrop.addEventListener('click', closeMobileSidebar);

  el.railThemeBtn.addEventListener('click', () => {
    const idx = THEMES.indexOf(state.ui.theme);
    state.ui.theme = THEMES[(idx + 1) % THEMES.length];
    saveState();
    applyTheme();
    showToast(`Theme: ${THEME_META[state.ui.theme].label}`);
  });

  el.railSettingsBtn.addEventListener('click', () => openModal('settingsModal'));
  el.headerSettingsBtn.addEventListener('click', () => openModal('settingsModal'));
  el.shortcutsBtn.addEventListener('click', () => openModal('shortcutsModal'));
  el.addListBtn.addEventListener('click', () => openListModal(null));

  el.themeOptionGrid.addEventListener('click', e => {
    const card = e.target.closest('[data-set-theme]');
    if (!card) return;
    state.ui.theme = card.dataset.setTheme;
    saveState();
    applyTheme();
  });

  el.themeOptionGrid.addEventListener('keydown', e => {
    const card = e.target.closest('[data-set-theme]');
    if (!card) return;
    const cards = Array.from(el.themeOptionGrid.querySelectorAll('[data-set-theme]'));
    const idx = cards.indexOf(card);
    let nextIdx = idx;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      nextIdx = (idx + 1) % cards.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      nextIdx = (idx - 1 + cards.length) % cards.length;
    }
    if (nextIdx !== idx) {
      cards[nextIdx].focus();
      cards[nextIdx].click();
    }
  });

  el.listColorSwatches.addEventListener('click', e => {
    const sw = e.target.closest('[data-color]');
    if (!sw) return;
    selectedListColor = sw.dataset.color;
    renderColorSwatches();
  });

  el.listForm.addEventListener('submit', e => {
    e.preventDefault();
    const name = el.listNameInput.value.trim();
    if (!name) return;
    if (editingListId) {
      const list = state.lists.find(l => l.id === editingListId);
      if (list) {
        list.name = name;
        list.color = selectedListColor;
      }
    } else {
      const newList = { id: uid('list'), name, color: selectedListColor };
      state.lists.push(newList);
      state.ui.activeView = newList.id;
    }
    saveState();
    closeModal('listModal');
    renderAll();
  });

  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });

  el.composerForm.addEventListener('submit', e => {
    e.preventDefault();
    addTaskFromComposer(el.composerInput.value);
    el.composerInput.value = '';
  });

  el.compDueBtn.addEventListener('click', () => {
    composerDueMode = (composerDueMode + 1) % 4;
    renderComposerChips();
  });

  el.compPrioBtn.addEventListener('click', () => {
    const cycle = ['none', 'low', 'medium', 'high'];
    composerPriority = cycle[(cycle.indexOf(composerPriority) + 1) % cycle.length];
    renderComposerChips();
  });

  el.taskFeedInner.addEventListener('click', e => {
    const emptyAction = e.target.closest('[data-empty-action]');
    if (emptyAction) {
      const action = emptyAction.dataset.emptyAction;
      if (action === 'clear-filters') {
        state.ui.searchQuery = '';
        state.ui.filterPriority = 'all';
        state.ui.filterTag = null;
        saveState();
        renderAll();
      } else if (action === 'focus-composer') {
        el.composerInput.focus();
      }
      return;
    }

    const compBtn = e.target.closest('[data-toggle-complete]');
    if (compBtn) {
      e.stopPropagation();
      toggleTaskComplete(compBtn.dataset.toggleComplete);
      return;
    }
    const pinBtn = e.target.closest('[data-toggle-pin]');
    if (pinBtn) {
      e.stopPropagation();
      toggleTaskPin(pinBtn.dataset.togglePin);
      return;
    }
    const restoreBtn = e.target.closest('[data-restore-task]');
    if (restoreBtn) {
      e.stopPropagation();
      restoreTask(restoreBtn.dataset.restoreTask);
      return;
    }
    const delForeverBtn = e.target.closest('[data-delete-forever]');
    if (delForeverBtn) {
      e.stopPropagation();
      deleteTask(delForeverBtn.dataset.deleteForever);
      return;
    }
    const bulkBtn = e.target.closest('[data-bulk-toggle]');
    if (bulkBtn) {
      e.stopPropagation();
      const id = bulkBtn.dataset.bulkToggle;
      if (bulkSelectedIds.has(id)) bulkSelectedIds.delete(id);
      else bulkSelectedIds.add(id);
      renderWorkspaceHeader();
      renderTaskFeed();
      return;
    }
    const row = e.target.closest('.task-row');
    if (row) {
      const id = row.dataset.taskId;
      if (bulkMode) {
        if (bulkSelectedIds.has(id)) bulkSelectedIds.delete(id);
        else bulkSelectedIds.add(id);
        renderWorkspaceHeader();
        renderTaskFeed();
      } else {
        state.ui.selectedTaskId = state.ui.selectedTaskId === id ? null : id;
        saveState();
        renderTaskFeed();
        renderInspector();
      }
    }
  });

  el.taskFeedInner.addEventListener('keydown', e => {
    const row = e.target.closest('.task-row');
    if (!row || e.target !== row) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      row.click();
    }
  });

  el.taskFeedInner.addEventListener('dragstart', e => {
    const row = e.target.closest('.task-row');
    if (!row) return;
    draggedTaskId = row.dataset.taskId;
    row.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });

  el.taskFeedInner.addEventListener('dragend', e => {
    const row = e.target.closest('.task-row');
    if (row) row.classList.remove('dragging');
    el.taskFeedInner.querySelectorAll('.drag-over').forEach(r => r.classList.remove('drag-over'));
    draggedTaskId = null;
  });

  el.taskFeedInner.addEventListener('dragover', e => {
    if (!draggedTaskId) return;
    const row = e.target.closest('.task-row');
    if (!row || row.dataset.taskId === draggedTaskId) return;
    const dragged = state.tasks.find(t => t.id === draggedTaskId);
    const target = state.tasks.find(t => t.id === row.dataset.taskId);
    if (!dragged || !target || Boolean(dragged.pinned) !== Boolean(target.pinned) || Boolean(dragged.completed) !== Boolean(target.completed)) return;
    e.preventDefault();
    el.taskFeedInner.querySelectorAll('.drag-over').forEach(r => r.classList.remove('drag-over'));
    row.classList.add('drag-over');
  });

  el.taskFeedInner.addEventListener('drop', e => {
    if (!draggedTaskId) return;
    const targetRow = e.target.closest('.task-row');
    if (!targetRow) return;
    const targetId = targetRow.dataset.taskId;
    if (targetId === draggedTaskId) return;

    const dragged = state.tasks.find(t => t.id === draggedTaskId);
    const target = state.tasks.find(t => t.id === targetId);
    if (!dragged || !target || Boolean(dragged.pinned) !== Boolean(target.pinned) || Boolean(dragged.completed) !== Boolean(target.completed)) return;

    e.preventDefault();
    const visible = getFilteredTasks().filter(t => !t.completed && Boolean(t.pinned) === Boolean(dragged.pinned));
    const fromIdx = visible.findIndex(t => t.id === draggedTaskId);
    const toIdx = visible.findIndex(t => t.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;

    const [moved] = visible.splice(fromIdx, 1);
    visible.splice(toIdx, 0, moved);
    visible.forEach((t, idx) => { t.order = idx; });

    saveState();
    renderTaskFeed();
  });

  function getSelectedTask() {
    return state.tasks.find(t => t.id === state.ui.selectedTaskId);
  }

  el.inspectorCloseBtn.addEventListener('click', () => {
    state.ui.selectedTaskId = null;
    saveState();
    renderTaskFeed();
    renderInspector();
  });

  /* Swipe-to-close inspector on mobile */
  let inspectorTouchStartX = 0;
  let inspectorTouchStartY = 0;
  el.inspectorPane.addEventListener('touchstart', e => {
    inspectorTouchStartX = e.touches[0].clientX;
    inspectorTouchStartY = e.touches[0].clientY;
  }, { passive: true });

  el.inspectorPane.addEventListener('touchend', e => {
    if (el.inspectorPane.classList.contains('closed')) return;
    const touchEndX = e.changedTouches[0].clientX;
    const touchEndY = e.changedTouches[0].clientY;
    const dx = touchEndX - inspectorTouchStartX;
    const dy = Math.abs(touchEndY - inspectorTouchStartY);
    if (dx > 100 && dy < 100) {
      state.ui.selectedTaskId = null;
      saveState();
      renderTaskFeed();
      renderInspector();
    }
  }, { passive: true });

  el.inspCompleteBtn.addEventListener('click', () => {
    if (state.ui.selectedTaskId) toggleTaskComplete(state.ui.selectedTaskId);
  });

  el.inspPinBtn.addEventListener('click', () => {
    if (state.ui.selectedTaskId) toggleTaskPin(state.ui.selectedTaskId);
  });

  el.inspDuplicateBtn.addEventListener('click', () => {
    if (state.ui.selectedTaskId) duplicateTask(state.ui.selectedTaskId);
  });

  el.inspDeleteBtn.addEventListener('click', () => {
    if (state.ui.selectedTaskId) deleteTask(state.ui.selectedTaskId);
  });

  el.inspRestoreBtn.addEventListener('click', () => {
    if (state.ui.selectedTaskId) restoreTask(state.ui.selectedTaskId);
  });

  el.inspBannerRestoreBtn.addEventListener('click', () => {
    if (state.ui.selectedTaskId) restoreTask(state.ui.selectedTaskId);
  });

  el.inspBannerDeleteBtn.addEventListener('click', () => {
    if (state.ui.selectedTaskId) deleteTask(state.ui.selectedTaskId);
  });

  el.inspTitle.addEventListener('input', () => {
    const t = getSelectedTask();
    if (!t) return;
    t.title = el.inspTitle.value;
    t.updatedAt = new Date().toISOString();
    saveState();
    renderTaskFeed();
  });

  el.inspTitle.addEventListener('blur', () => {
    const t = getSelectedTask();
    if (!t) return;
    const trimmed = el.inspTitle.value.trim();
    if (!trimmed) {
      t.title = 'Untitled task';
      el.inspTitle.value = t.title;
      t.updatedAt = new Date().toISOString();
      saveState();
      renderTaskFeed();
    } else if (trimmed !== t.title) {
      t.title = trimmed;
      el.inspTitle.value = trimmed;
      saveState();
      renderTaskFeed();
    }
  });

  el.inspNotes.addEventListener('input', () => {
    const t = getSelectedTask();
    if (!t) return;
    t.notes = el.inspNotes.value;
    t.updatedAt = new Date().toISOString();
    saveState();
    renderTaskFeed();
  });

  el.inspList.addEventListener('change', () => {
    const t = getSelectedTask();
    if (!t) return;
    t.listId = el.inspList.value;
    t.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
  });

  el.inspPriority.addEventListener('change', () => {
    const t = getSelectedTask();
    if (!t) return;
    t.priority = el.inspPriority.value;
    t.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
  });

  el.inspDueDate.addEventListener('change', () => {
    const t = getSelectedTask();
    if (!t) return;
    t.dueDate = el.inspDueDate.value || null;
    if (!t.dueDate) t.dueTime = null;
    t.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
  });

  el.inspDueTime.addEventListener('change', () => {
    const t = getSelectedTask();
    if (!t) return;
    t.dueTime = el.inspDueTime.value || null;
    if (t.dueTime && !t.dueDate) {
      t.dueDate = getLocalDateStr(0);
    }
    t.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
  });

  el.inspRecurrence.addEventListener('change', () => {
    const t = getSelectedTask();
    if (!t) return;
    t.recurrence = el.inspRecurrence.value;
    t.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
  });

  document.querySelectorAll('[data-qdate]').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = getSelectedTask();
      if (!t) return;
      const mode = btn.dataset.qdate;
      if (mode === 'today') t.dueDate = getLocalDateStr(0);
      else if (mode === 'tomorrow') t.dueDate = getLocalDateStr(1);
      else if (mode === 'nextweek') t.dueDate = getLocalDateStr(7);
      else if (mode === 'clear') { t.dueDate = null; t.dueTime = null; }
      t.updatedAt = new Date().toISOString();
      saveState();
      renderAll();
    });
  });

  function addSubtaskFromInput() {
    const t = getSelectedTask();
    const val = el.inspSubtaskInput.value.trim();
    if (!t || !val) return;
    if (!t.subtasks) t.subtasks = [];
    t.subtasks.push({ id: uid('st'), title: val, completed: false });
    t.updatedAt = new Date().toISOString();
    el.inspSubtaskInput.value = '';
    saveState();
    renderAll();
  }

  el.inspSubtaskAddBtn.addEventListener('click', addSubtaskFromInput);
  el.inspSubtaskInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSubtaskFromInput();
    }
  });

  el.inspSubtaskList.addEventListener('click', e => {
    const t = getSelectedTask();
    if (!t) return;
    const tog = e.target.closest('[data-toggle-subtask]');
    if (tog) {
      const st = (t.subtasks || []).find(s => s.id === tog.dataset.toggleSubtask);
      if (st) st.completed = !st.completed;
      t.updatedAt = new Date().toISOString();
      saveState();
      renderAll();
      return;
    }
    const del = e.target.closest('[data-delete-subtask]');
    if (del) {
      t.subtasks = (t.subtasks || []).filter(s => s.id !== del.dataset.deleteSubtask);
      t.updatedAt = new Date().toISOString();
      saveState();
      renderAll();
    }
  });

  function addTagFromInput() {
    const t = getSelectedTask();
    const val = el.inspTagInput.value.trim().replace(/^#/, '').toLowerCase();
    if (!t || !val) return;
    if (!t.tags) t.tags = [];
    if (!t.tags.includes(val)) t.tags.push(val);
    t.updatedAt = new Date().toISOString();
    el.inspTagInput.value = '';
    saveState();
    renderAll();
  }

  el.inspTagAddBtn.addEventListener('click', addTagFromInput);
  el.inspTagInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTagFromInput();
    }
  });

  el.inspTagsList.addEventListener('click', e => {
    const btn = e.target.closest('[data-remove-tag]');
    const t = getSelectedTask();
    if (!btn || !t) return;
    t.tags = (t.tags || []).filter(tag => tag !== btn.dataset.removeTag);
    t.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
  });

  document.querySelectorAll('[data-focus-min]').forEach(btn => {
    btn.addEventListener('click', () => {
      stopFocusTimer();
      focusDurationMinutes = Number(btn.dataset.focusMin);
      focusSecondsRemaining = focusDurationMinutes * 60;
      updateFocusDisplay();
    });
  });

  el.focusStartPauseBtn.addEventListener('click', toggleFocusTimer);
  el.focusResetBtn.addEventListener('click', () => {
    stopFocusTimer();
    focusSecondsRemaining = focusDurationMinutes * 60;
    updateFocusDisplay();
  });

  el.exportJsonBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `taskdesk-backup-${getLocalDateStr(0)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Backup exported');
  });

  el.importJsonBtn.addEventListener('click', () => el.importFileInput.click());
  el.importFileInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        if (!Array.isArray(imported.tasks) || !Array.isArray(imported.lists)) {
          showToast('Invalid backup file format');
          return;
        }
        snapshotForUndo();
        state.tasks = imported.tasks;
        state.lists = imported.lists;
        if (imported.ui && THEMES.includes(imported.ui.theme)) state.ui.theme = imported.ui.theme;
        state.ui.selectedTaskId = null;
        saveState();
        renderAll();
        closeModal('settingsModal');
        showToast('Backup imported successfully', true);
      } catch (err) {
        showToast('Could not parse JSON file');
      }
    };
    reader.readAsText(file);
    el.importFileInput.value = '';
  });

  el.clearCompletedBtn.addEventListener('click', () => {
    const completed = state.tasks.filter(t => t.completed && !t.trashed);
    if (completed.length === 0) return;
    snapshotForUndo();
    const now = new Date().toISOString();
    completed.forEach(t => {
      t.trashed = true;
      t.trashedAt = now;
    });
    saveState();
    renderAll();
    closeModal('settingsModal');
    showToast('Completed tasks moved to Trash', true);
  });

  el.emptyTrashBtn.addEventListener('click', () => {
    emptyTrashNow();
    closeModal('settingsModal');
  });

  el.resetDemoBtn.addEventListener('click', () => {
    state.tasks = [];
    saveState();
    renderAll();
    closeModal('settingsModal');
    showToast('All tasks cleared');
  });

  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

    if (e.key === 'Escape') {
      if (document.querySelector('dialog.modal-dialog[open]')) {
        closeAllModals();
      } else if (el.sidebarPane.classList.contains('mobile-open')) {
        closeMobileSidebar();
      } else if (isTyping) {
        e.target.blur();
      } else if (state.ui.selectedTaskId) {
        state.ui.selectedTaskId = null;
        saveState();
        renderTaskFeed();
        renderInspector();
      } else if (state.ui.searchQuery) {
        state.ui.searchQuery = '';
        saveState();
        renderAll();
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      el.searchInput.focus();
      return;
    }

    if (isTyping) return;
    if (document.querySelector('dialog.modal-dialog[open]')) return;

    if (e.key === '/') {
      e.preventDefault();
      el.searchInput.focus();
    } else if (e.key.toLowerCase() === 'n') {
      e.preventDefault();
      if (!el.composerForm.hidden) el.composerInput.focus();
    } else if (e.key === '?') {
      e.preventDefault();
      openModal('shortcutsModal');
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const list = getFilteredTasks();
      if (list.length === 0) return;
      e.preventDefault();
      const idx = list.findIndex(t => t.id === state.ui.selectedTaskId);
      let nextIdx = 0;
      if (e.key === 'ArrowDown') nextIdx = idx < list.length - 1 ? idx + 1 : 0;
      else nextIdx = idx > 0 ? idx - 1 : list.length - 1;
      state.ui.selectedTaskId = list[nextIdx].id;
      saveState();
      renderTaskFeed();
      renderInspector();
    } else if (e.key === ' ' && state.ui.selectedTaskId && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      toggleTaskComplete(state.ui.selectedTaskId);
    }
  });

  // Persist initial seed if storage is empty, then render
  try {
    if (!localStorage.getItem(STORAGE_KEY)) saveState();
  } catch (err) {}
  handleDeepLink();
  renderAll();
})();
