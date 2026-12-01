(() => {
      'use strict';

      const STORAGE_KEY = 'taskdesk_tg_todo_v1';
      // Zero-blue architectural palette for custom lists
      const LIST_COLORS = ['#E89358', '#58B478', '#E3A73C', '#DF574E', '#C47D6A', '#9A8F85', '#B5A642', '#7BA888'];
      const THEMES = ['smoked-amber', 'botanical-jade', 'frosted-linen'];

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
      // Titles of the demo tasks older builds seeded on first run. A one-time
      // migration in loadState() strips them so the inbox starts clean.
      const SAMPLE_TITLES = [
        'Finalize API rate-limit middleware & unit tests',
        'Review pull requests before afternoon standup',
        'Renew domain & check SSL auto-renewal logs',
        'Pick up coffee beans, oats, and USB-C cable',
        'Plan weekend hike route & download offline map',
        'Back up local dotfiles to private repo'
      ];

      function createDefaultState() {
        return {
          lists: [
            { id: 'work', name: 'Work', color: '#58B478' },
            { id: 'personal', name: 'Personal', color: '#E89358' },
            { id: 'errands', name: 'Errands', color: '#E3A73C' }
          ],
          tasks: [],
          ui: {
            theme: 'smoked-amber',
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

      // Optional demo data — only loaded from Settings → "Load Sample Tasks".
      function createSampleState() {
        const now = new Date().toISOString();
        const today = getLocalDateStr(0);
        const tomorrow = getLocalDateStr(1);
        const nextWeek = getLocalDateStr(4);
        const yesterday = getLocalDateStr(-1);

        const tasks = [
            {
              id: uid('t'),
              title: 'Finalize API rate-limit middleware & unit tests',
              notes: 'Verify token bucket behavior under burst traffic and update the deployment checklist.',
              completed: false,
              completedAt: null,
              listId: 'work',
              priority: 'high',
              dueDate: today,
              dueTime: '17:00',
              recurrence: 'none',
              pinned: true,
              tags: ['backend', 'release'],
              subtasks: [
                { id: uid('st'), title: 'Add Redis fallback for local dev', completed: true },
                { id: uid('st'), title: 'Write 429 retry-after header test', completed: false },
                { id: uid('st'), title: 'Update OpenAPI error schema', completed: false }
              ],
              focusMinutes: 25,
              order: 0,
              trashed: false,
              trashedAt: null,
              createdAt: now,
              updatedAt: now
            },
            {
              id: uid('t'),
              title: 'Review pull requests before afternoon standup',
              notes: 'Focus on auth refactor PR #142 and database migration script.',
              completed: false,
              completedAt: null,
              listId: 'work',
              priority: 'medium',
              dueDate: today,
              dueTime: '14:30',
              recurrence: 'weekdays',
              pinned: false,
              tags: ['review'],
              subtasks: [],
              focusMinutes: 0,
              order: 1,
              trashed: false,
              trashedAt: null,
              createdAt: now,
              updatedAt: now
            },
            {
              id: uid('t'),
              title: 'Renew domain & check SSL auto-renewal logs',
              notes: 'Check registrar billing card expiry before renewal window.',
              completed: false,
              completedAt: null,
              listId: 'inbox',
              priority: 'high',
              dueDate: yesterday,
              dueTime: null,
              recurrence: 'none',
              pinned: false,
              tags: ['ops'],
              subtasks: [],
              focusMinutes: 0,
              order: 2,
              trashed: false,
              trashedAt: null,
              createdAt: now,
              updatedAt: now
            },
            {
              id: uid('t'),
              title: 'Pick up coffee beans, oats, and USB-C cable',
              notes: '',
              completed: false,
              completedAt: null,
              listId: 'errands',
              priority: 'low',
              dueDate: tomorrow,
              dueTime: null,
              recurrence: 'none',
              pinned: false,
              tags: ['shopping'],
              subtasks: [
                { id: uid('st'), title: 'Medium roast whole beans', completed: false },
                { id: uid('st'), title: '2m braided USB-C cable', completed: false }
              ],
              focusMinutes: 0,
              order: 3,
              trashed: false,
              trashedAt: null,
              createdAt: now,
              updatedAt: now
            },
            {
              id: uid('t'),
              title: 'Plan weekend hike route & download offline map',
              notes: 'Check weather forecast on Thursday night.',
              completed: false,
              completedAt: null,
              listId: 'personal',
              priority: 'none',
              dueDate: nextWeek,
              dueTime: null,
              recurrence: 'none',
              pinned: false,
              tags: ['outdoors'],
              subtasks: [],
              focusMinutes: 0,
              order: 4,
              trashed: false,
              trashedAt: null,
              createdAt: now,
              updatedAt: now
            },
            {
              id: uid('t'),
              title: 'Back up local dotfiles to private repo',
              notes: 'Included zshrc, tmux.conf, and neovim init.',
              completed: true,
              completedAt: now,
              listId: 'personal',
              priority: 'low',
              dueDate: today,
              dueTime: null,
              recurrence: 'monthly',
              pinned: false,
              tags: ['ops'],
              subtasks: [],
              focusMinutes: 15,
              order: 5,
              trashed: false,
              trashedAt: null,
              createdAt: now,
              updatedAt: now
            }
          ];
        const base = createDefaultState();
        base.tasks = tasks;
        return base;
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
          // One-time cleanup: builds before schema v2 seeded demo tasks into
          // browser storage on first run. Strip them so the inbox starts clean.
          if (!parsed.ui || parsed.ui.version == null) {
            parsed.tasks = parsed.tasks.filter(t => !SAMPLE_TITLES.includes(t.title));
          }
          parsed.ui = Object.assign({
            theme: 'smoked-amber',
            activeView: 'inbox',
            selectedTaskId: null,
            sortBy: 'manual',
            filterPriority: 'all',
            filterTag: null,
            searchQuery: '',
            showCompletedInLists: true
          }, parsed.ui || {});
          parsed.ui.version = 2;
          // Migrate old blue theme keys cleanly to warm glass themes
          if (!THEMES.includes(parsed.ui.theme)) {
            parsed.ui.theme = 'smoked-amber';
          }
          // Migrate old blue list dot colors if present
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
          showToast('Action undone');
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

        let list = state.tasks.filter(t => {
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
        statsProgressBar: document.getElementById('statsProgressBar'),
        statsSummaryText: document.getElementById('statsSummaryText'),
        statsStorageText: document.getElementById('statsStorageText'),
        viewTitle: document.getElementById('viewTitle'),
        viewSubtitle: document.getElementById('viewSubtitle'),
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
        el.themeOptionGrid.querySelectorAll('.theme-card').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.setTheme === state.ui.theme);
        });
      }

      function renderRail() {
        let html = '';
        SMART_VIEWS.forEach(v => {
          const count = countForView(v.id);
          const isActive = state.ui.activeView === v.id;
          const badgeClass = v.id === 'trash' ? 'danger' : (v.id === 'completed' ? 'muted' : '');
          html += `
            <button class="rail-item ${isActive ? 'active' : ''}" data-view="${v.id}" title="${v.label}">
              <svg class="icon" viewBox="0 0 24 24">${v.icon}</svg>
              <span class="rail-label">${v.label}</span>
              ${count > 0 ? `<span class="rail-badge ${badgeClass}">${count}</span>` : ''}
            </button>
          `;
        });
        html += '<div class="rail-divider"></div>';
        state.lists.forEach(list => {
          const count = countForView(list.id);
          const isActive = state.ui.activeView === list.id;
          html += `
            <button class="rail-item ${isActive ? 'active' : ''}" data-view="${list.id}" title="${escapeHtml(list.name)}">
              <span style="width:11px;height:11px;border-radius:9999px;background:${list.color};display:inline-block;margin:3px 0;"></span>
              <span class="rail-label">${escapeHtml(list.name)}</span>
              ${count > 0 ? `<span class="rail-badge muted">${count}</span>` : ''}
            </button>
          `;
        });
        el.railNav.innerHTML = html;
      }

      function renderSidebar() {
        el.sidebarSmartViews.innerHTML = SMART_VIEWS.map(v => {
          const count = countForView(v.id);
          const active = state.ui.activeView === v.id ? 'active' : '';
          return `
            <button class="nav-row ${active}" data-view="${v.id}">
              <svg class="icon icon-sm" viewBox="0 0 24 24" style="color:${active ? 'var(--accent-bright)' : 'var(--text-secondary)'}">${v.icon}</svg>
              <span class="nav-row-title">${v.label}</span>
              ${count > 0 ? `<span class="nav-row-count">${count}</span>` : ''}
            </button>
          `;
        }).join('');

        el.sidebarCustomLists.innerHTML = state.lists.map(list => {
          const count = countForView(list.id);
          const active = state.ui.activeView === list.id ? 'active' : '';
          return `
            <div class="nav-row ${active}" data-view="${list.id}" role="button" tabindex="0">
              <span class="nav-row-dot" style="background:${list.color}"></span>
              <span class="nav-row-title">${escapeHtml(list.name)}</span>
              ${count > 0 ? `<span class="nav-row-count has-actions">${count}</span>` : ''}
              <div class="nav-row-actions">
                <button type="button" class="sidebar-add-btn" data-edit-list="${list.id}" title="Edit list">
                  <svg class="icon icon-xs" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                </button>
                <button type="button" class="sidebar-add-btn" data-delete-list="${list.id}" title="Delete list">
                  <svg class="icon icon-xs" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                </button>
              </div>
            </div>
          `;
        }).join('');

        const tags = getAllTagsWithCounts();
        if (tags.length === 0) {
          el.sidebarTags.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">No tags yet. Type #tag when adding a task.</span>';
        } else {
          el.sidebarTags.innerHTML = tags.map(([tag, count]) => `
            <button type="button" class="tag-chip ${state.ui.filterTag === tag ? 'active' : ''}" data-tag="${escapeHtml(tag)}">
              <span>#${escapeHtml(tag)}</span>
              <span class="tabular" style="opacity:0.75;font-size:11px;">${count}</span>
            </button>
          `).join('');
        }

        const nonTrashed = state.tasks.filter(t => !t.trashed);
        const doneCount = nonTrashed.filter(t => t.completed).length;
        const activeCount = nonTrashed.length - doneCount;
        const pct = nonTrashed.length > 0 ? Math.round((doneCount / nonTrashed.length) * 100) : 0;
        el.statsProgressText.textContent = `${pct}%`;
        el.statsProgressBar.style.width = `${pct}%`;
        el.statsSummaryText.textContent = `${activeCount} active · ${doneCount} done`;
        el.statsStorageText.textContent = `${getStorageSizeKB()} KB`;
      }

      function renderMobileTabs() {
        const tabs = [
          ...SMART_VIEWS.slice(0, 5),
          ...state.lists.map(l => ({ id: l.id, label: l.name, color: l.color }))
        ];
        el.mobileTabsBar.innerHTML = tabs.map(t => `
          <button type="button" class="mobile-tab ${state.ui.activeView === t.id ? 'active' : ''}" data-view="${t.id}">
            ${t.color ? `<span style="width:7px;height:7px;border-radius:9999px;background:${t.color};display:inline-block;"></span>` : ''}
            <span>${escapeHtml(t.label)}</span>
          </button>
        `).join('');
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
          ? `<span style="width:10px;height:10px;border-radius:9999px;background:${custom.color};display:inline-block;"></span>${escapeHtml(title)}`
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

        el.toggleCompletedBtn.classList.toggle('active', state.ui.showCompletedInLists);
        el.bulkModeBtn.classList.toggle('active', bulkMode);
        el.sortSelect.value = state.ui.sortBy;

        el.priorityFilters.querySelectorAll('.pill-btn').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.prio === state.ui.filterPriority);
        });

        if (state.ui.filterTag) {
          el.activeTagResetBtn.style.display = 'inline-flex';
          el.activeTagResetBtn.classList.add('active');
          el.activeTagResetBtn.textContent = `#${state.ui.filterTag} ×`;
        } else {
          el.activeTagResetBtn.style.display = 'none';
        }

        el.bulkBar.classList.toggle('visible', bulkMode);
        el.bulkCountLabel.textContent = `${bulkSelectedIds.size} selected`;
        el.composerForm.style.display = view === 'trash' ? 'none' : 'block';
      }

      function renderTaskRow(task) {
        const today = getLocalDateStr(0);
        const isSelected = state.ui.selectedTaskId === task.id;
        const isBulkChecked = bulkSelectedIds.has(task.id);
        const listObj = state.lists.find(l => l.id === task.listId);
        const isOverdue = !task.completed && task.dueDate && task.dueDate < today;
        const isToday = !task.completed && task.dueDate === today;
        const subtasks = task.subtasks || [];
        const subDone = subtasks.filter(s => s.completed).length;

        const metaParts = [];
        if (task.dueDate) {
          const cls = isOverdue ? 'overdue' : (isToday ? 'today' : '');
          metaParts.push(`<span class="meta-badge ${cls}">${escapeHtml(formatDueLabel(task.dueDate, task.dueTime))}</span>`);
        }
        if (task.recurrence && task.recurrence !== 'none') {
          metaParts.push(`<span class="meta-badge">↻ ${task.recurrence}</span>`);
        }
        if (task.priority !== 'none') {
          metaParts.push(`<span class="meta-badge prio-${task.priority}">${task.priority}</span>`);
        }
        if (listObj && state.ui.activeView !== listObj.id) {
          metaParts.push(`<span class="meta-badge"><span style="width:6px;height:6px;border-radius:9999px;background:${listObj.color};display:inline-block;"></span>${escapeHtml(listObj.name)}</span>`);
        }
        if (subtasks.length > 0) {
          metaParts.push(`<span class="meta-badge">${subDone}/${subtasks.length} subtasks</span>`);
        }
        if (task.focusMinutes > 0) {
          metaParts.push(`<span class="meta-badge">${task.focusMinutes}m focus</span>`);
        }
        (task.tags || []).forEach(tag => {
          metaParts.push(`<span class="meta-badge" style="color:var(--accent-bright)">#${escapeHtml(tag)}</span>`);
        });

        const draggableAttr = (state.ui.sortBy === 'manual' && !bulkMode && state.ui.activeView !== 'trash') ? 'draggable="true"' : '';

        return `
          <div class="task-row ${task.completed ? 'completed' : ''} ${isSelected ? 'selected' : ''}" data-task-id="${task.id}" ${draggableAttr}>
            <div class="task-check-wrap">
              ${bulkMode ? `
                <button type="button" class="bulk-checkbox ${isBulkChecked ? 'checked' : ''}" data-bulk-toggle="${task.id}" aria-label="Select task">
                  ${isBulkChecked ? '<svg class="icon icon-xs" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                </button>
              ` : `
                <button type="button" class="task-checkbox prio-${task.priority} ${task.completed ? 'checked' : ''}" data-toggle-complete="${task.id}" aria-label="Toggle task complete">
                  ${task.completed ? '<svg class="icon icon-xs" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                </button>
              `}
            </div>
            <div class="task-body">
              <div class="task-title-line">
                <div class="task-title">${escapeHtml(task.title)}</div>
              </div>
              ${task.notes ? `<div class="task-note-preview">${escapeHtml(task.notes)}</div>` : ''}
              ${metaParts.length > 0 ? `<div class="task-meta">${metaParts.join('')}</div>` : ''}
            </div>
            <div class="task-row-right">
              ${state.ui.activeView !== 'trash' ? `
                <button type="button" class="pin-btn ${task.pinned ? 'pinned' : ''}" data-toggle-pin="${task.id}" title="${task.pinned ? 'Unstar' : 'Star task'}">
                  <svg class="icon icon-sm" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                </button>
              ` : ''}
              ${state.ui.sortBy === 'manual' && !bulkMode && state.ui.activeView !== 'trash' ? `
                <div class="drag-handle" title="Drag to reorder">
                  <svg class="icon icon-sm" viewBox="0 0 24 24"><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></svg>
                </div>
              ` : ''}
            </div>
          </div>
        `;
      }

      function renderTaskFeed() {
        const tasks = getFilteredTasks();
        if (tasks.length === 0) {
          const isSearch = Boolean(state.ui.searchQuery.trim() || state.ui.filterPriority !== 'all' || state.ui.filterTag);
          el.taskFeedInner.innerHTML = `
            <div class="empty-state">
              <div class="empty-icon">
                <svg class="icon" viewBox="0 0 24 24"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
              </div>
              <div class="empty-title">${isSearch ? 'No matching tasks' : (state.ui.activeView === 'trash' ? 'Trash is empty' : 'All clear here')}</div>
              <div class="empty-desc">${isSearch
                ? 'Try clearing your search query or priority/tag filters.'
                : (state.ui.activeView === 'trash'
                  ? 'Deleted tasks will stay here until you permanently remove them.'
                  : 'Use the quick-add bar below to capture a task with #tags or !high priority.')}</div>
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
          return;
        }
        el.inspectorPane.classList.remove('closed');

        el.inspCompleteBtn.className = `task-checkbox prio-${task.priority} ${task.completed ? 'checked' : ''}`;
        el.inspCompleteBtn.innerHTML = task.completed
          ? '<svg class="icon icon-xs" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>'
          : '';

        if (document.activeElement !== el.inspTitle) el.inspTitle.value = task.title;
        if (document.activeElement !== el.inspNotes) el.inspNotes.value = task.notes || '';
        el.inspList.value = task.listId || 'inbox';
        el.inspPriority.value = task.priority || 'none';
        el.inspDueDate.value = task.dueDate || '';
        el.inspDueTime.value = task.dueTime || '';
        el.inspRecurrence.value = task.recurrence || 'none';

        el.inspPinBtn.classList.toggle('active', Boolean(task.pinned));
        el.inspPinBtn.style.color = task.pinned ? 'var(--warning)' : '';

        const subtasks = task.subtasks || [];
        const subDone = subtasks.filter(s => s.completed).length;
        el.inspSubtaskRatio.textContent = `${subDone}/${subtasks.length}`;
        el.inspSubtaskList.innerHTML = subtasks.map(st => `
          <div class="subtask-row">
            <button type="button" class="subtask-check ${st.completed ? 'checked' : ''}" data-toggle-subtask="${st.id}">
              ${st.completed ? '<svg class="icon icon-xs" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
            </button>
            <span class="subtask-text ${st.completed ? 'completed' : ''}">${escapeHtml(st.title)}</span>
            <button type="button" class="sidebar-add-btn" data-delete-subtask="${st.id}" title="Remove subtask">
              <svg class="icon icon-xs" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
          </div>
        `).join('');

        el.inspTagsList.innerHTML = (task.tags || []).map(tag => `
          <span class="removable-tag">
            #${escapeHtml(tag)}
            <button type="button" data-remove-tag="${escapeHtml(tag)}" title="Remove tag">
              <svg class="icon icon-xs" viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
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
        el.inspRestoreBtn.style.display = task.trashed ? 'inline-flex' : 'none';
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
        el.searchClearBtn.style.display = state.ui.searchQuery ? 'flex' : 'none';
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
        showToast('Task added');
      }

      function toggleTaskComplete(taskId) {
        const task = state.tasks.find(t => t.id === taskId);
        if (!task) return;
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
          showToast('Task completed', true);
        }

        saveState();
        renderAll();
      }

      function toggleTaskPin(taskId) {
        const task = state.tasks.find(t => t.id === taskId);
        if (!task) return;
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
          showToast('Permanently deleted', true);
        } else {
          task.trashed = true;
          task.trashedAt = new Date().toISOString();
          if (state.ui.selectedTaskId === taskId) state.ui.selectedTaskId = null;
          saveState();
          renderAll();
          showToast('Moved to Trash', true);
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
        el.focusTimerDisplay.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        el.focusStartPauseBtn.textContent = focusRunning ? 'Pause' : 'Start Focus';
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
         MODALS & TOASTS
         ========================================================= */
      function openModal(id) {
        document.getElementById(id).classList.add('open');
        if (id === 'settingsModal') {
          el.storageDetailText.textContent = `Using ${getStorageSizeKB()} KB in browser localStorage (${state.tasks.length} total tasks, ${state.lists.length} custom lists).`;
        }
      }

      function closeModal(id) {
        document.getElementById(id).classList.remove('open');
      }

      function closeAllModals() {
        document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
      }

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
          <button type="button" class="color-swatch ${c === selectedListColor ? 'selected' : ''}" data-color="${c}" style="background:${c}" aria-label="Select color ${c}"></button>
        `).join('');
      }

      function closeMobileSidebar() {
        el.sidebarPane.classList.remove('mobile-open');
        el.drawerBackdrop.classList.remove('open');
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
          showToast('List deleted (tasks moved to Inbox)', true);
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
        el.searchClearBtn.style.display = state.ui.searchQuery ? 'flex' : 'none';
      });

      el.searchClearBtn.addEventListener('click', () => {
        state.ui.searchQuery = '';
        el.searchInput.value = '';
        saveState();
        renderWorkspaceHeader();
        renderTaskFeed();
        el.searchClearBtn.style.display = 'none';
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
          if (bulkSelectedIds.has(t.id)) {
            t.completed = true;
            t.completedAt = now;
            t.updatedAt = now;
          }
        });
        bulkSelectedIds.clear();
        bulkMode = false;
        saveState();
        renderAll();
        showToast('Selected tasks completed', true);
      });

      el.bulkHighPrioBtn.addEventListener('click', () => {
        if (bulkSelectedIds.size === 0) return;
        snapshotForUndo();
        const now = new Date().toISOString();
        state.tasks.forEach(t => {
          if (bulkSelectedIds.has(t.id)) {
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
        showToast('Selected tasks deleted', true);
      });

      el.mobileMenuBtn.addEventListener('click', () => {
        el.sidebarPane.classList.toggle('mobile-open');
        el.drawerBackdrop.classList.toggle('open');
      });
      el.drawerBackdrop.addEventListener('click', closeMobileSidebar);

      el.railThemeBtn.addEventListener('click', () => {
        const idx = THEMES.indexOf(state.ui.theme);
        state.ui.theme = THEMES[(idx + 1) % THEMES.length];
        saveState();
        applyTheme();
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
      document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
        backdrop.addEventListener('click', e => {
          if (e.target === backdrop) backdrop.classList.remove('open');
        });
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
        e.preventDefault();
        el.taskFeedInner.querySelectorAll('.drag-over').forEach(r => r.classList.remove('drag-over'));
        row.classList.add('drag-over');
      });

      el.taskFeedInner.addEventListener('drop', e => {
        if (!draggedTaskId) return;
        const targetRow = e.target.closest('.task-row');
        if (!targetRow) return;
        e.preventDefault();
        const targetId = targetRow.dataset.taskId;
        if (targetId === draggedTaskId) return;

        const visible = getFilteredTasks().filter(t => !t.completed);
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

      el.inspTitle.addEventListener('input', () => {
        const t = getSelectedTask();
        if (!t) return;
        t.title = el.inspTitle.value;
        t.updatedAt = new Date().toISOString();
        saveState();
        renderTaskFeed();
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
        t.updatedAt = new Date().toISOString();
        saveState();
        renderAll();
      });

      el.inspDueTime.addEventListener('change', () => {
        const t = getSelectedTask();
        if (!t) return;
        t.dueTime = el.inspDueTime.value || null;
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
        showToast('Backup JSON exported');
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
        snapshotForUndo();
        const now = new Date().toISOString();
        state.tasks.forEach(t => {
          if (t.completed && !t.trashed) {
            t.trashed = true;
            t.trashedAt = now;
          }
        });
        saveState();
        renderAll();
        closeModal('settingsModal');
        showToast('Completed tasks moved to Trash', true);
      });

      el.emptyTrashBtn.addEventListener('click', () => {
        snapshotForUndo();
        state.tasks = state.tasks.filter(t => !t.trashed);
        saveState();
        renderAll();
        closeModal('settingsModal');
        showToast('Trash emptied', true);
      });

      el.resetDemoBtn.addEventListener('click', () => {
        snapshotForUndo();
        const demo = createSampleState();
        state.tasks = demo.tasks;
        state.lists = demo.lists;
        state.ui.selectedTaskId = null;
        state.ui.activeView = 'inbox';
        saveState();
        renderAll();
        closeModal('settingsModal');
        showToast('Sample tasks restored', true);
      });

      document.addEventListener('keydown', e => {
        const tag = (e.target.tagName || '').toLowerCase();
        const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

        if (e.key === 'Escape') {
          if (document.querySelector('.modal-backdrop.open')) {
            closeAllModals();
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

        if (e.key === '/') {
          e.preventDefault();
          el.searchInput.focus();
        } else if (e.key.toLowerCase() === 'n') {
          e.preventDefault();
          el.composerInput.focus();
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
        } else if (e.key === ' ' && state.ui.selectedTaskId) {
          e.preventDefault();
          toggleTaskComplete(state.ui.selectedTaskId);
        }
      });

      // Persist initial seed if storage is empty, then render
      try {
        if (!localStorage.getItem(STORAGE_KEY)) saveState();
      } catch (err) {}
      renderAll();
    })();
