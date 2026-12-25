import './styles/index.css';

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let graphController = null;
let focusMode = false;
let activeFilter = null; // { key, label, matcher }

// --- Smooth anchor & top scrolling (native compositor scroll + URL hash sync) ---
function scrollToTarget(target, { updateHash = true, moveFocus = false } = {}) {
  const behavior = prefersReducedMotion ? 'auto' : 'smooth';
  if (!target || target === '#top') {
    window.scrollTo({ top: 0, behavior });
    if (updateHash && window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    return;
  }
  const id = target.replace(/^#/, '');
  const el = document.getElementById(id);
  if (!el) return;
  const offset = window.innerWidth < 768 ? 104 : 48;
  const top = Math.max(0, el.getBoundingClientRect().top + window.scrollY - offset);
  window.scrollTo({ top, behavior });
  if (updateHash && window.location.hash !== `#${id}`) {
    history.replaceState(null, '', `#${id}`);
  }
  if (moveFocus) {
    el.focus({ preventScroll: true });
  }
}

document.addEventListener('click', (e) => {
  const trigger = e.target.closest('[data-scroll-target]');
  if (!trigger) return;
  e.preventDefault();
  const target = trigger.getAttribute('data-scroll-target');
  const isKeyboardClick = e.detail === 0;
  const isSkipLink = trigger.classList.contains('sr-only');
  scrollToTarget(target, { updateHash: true, moveFocus: isKeyboardClick || isSkipLink });
});

// --- Focus Mode toggle (desktop sidebar collapse with inert + focus management) ---
const sidebarShell = document.getElementById('desktop-sidebar-shell');
const enterFocusBtn = document.getElementById('enter-focus-btn');
const exitFocusBtn = document.getElementById('exit-focus-btn');

function setFocusMode(next, { restoreFocus = false } = {}) {
  focusMode = Boolean(next);
  if (sidebarShell) {
    sidebarShell.inert = focusMode;
    sidebarShell.classList.toggle('w-0', focusMode);
    sidebarShell.classList.toggle('opacity-0', focusMode);
    sidebarShell.classList.toggle('pointer-events-none', focusMode);
    sidebarShell.classList.toggle('overflow-hidden', focusMode);
    sidebarShell.classList.toggle('w-80', !focusMode);
    sidebarShell.classList.toggle('opacity-100', !focusMode);
  }
  if (exitFocusBtn) {
    exitFocusBtn.inert = !focusMode;
    exitFocusBtn.classList.toggle('opacity-100', focusMode);
    exitFocusBtn.classList.toggle('translate-y-0', focusMode);
    exitFocusBtn.classList.toggle('opacity-0', !focusMode);
    exitFocusBtn.classList.toggle('translate-y-5', !focusMode);
    exitFocusBtn.classList.toggle('pointer-events-none', !focusMode);
  }
  if (graphController) graphController.setFocusMode(focusMode);

  if (focusMode && exitFocusBtn) {
    exitFocusBtn.focus({ preventScroll: true });
  } else if (!focusMode && restoreFocus && enterFocusBtn) {
    enterFocusBtn.focus({ preventScroll: true });
  }
}

enterFocusBtn?.addEventListener('click', () => setFocusMode(true));
exitFocusBtn?.addEventListener('click', () => setFocusMode(false, { restoreFocus: true }));

// --- Scrollspy (CSS scroll-target-group + IntersectionObserver fallback) ---
const navLists = Array.from(document.querySelectorAll('nav[data-nav-list="true"]'));
const mainSections = Array.from(document.querySelectorAll('main > section[id]'));

if (navLists.length > 0 && mainSections.length > 0) {
  const supportsScrollTargetGroup =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('scroll-target-group: auto');

  if (supportsScrollTargetGroup) {
    const syncNativeAriaCurrent = () => {
      for (const nav of navLists) {
        const currentLink = nav.querySelector('a:target-current');
        nav.querySelectorAll('a[href^="#"]').forEach((link) => {
          if (link === currentLink) {
            link.setAttribute('aria-current', 'location');
          } else {
            link.removeAttribute('aria-current');
          }
        });
      }
    };
    syncNativeAriaCurrent();
    document.addEventListener('scrollend', syncNativeAriaCurrent, { passive: true });
    window.addEventListener('hashchange', syncNativeAriaCurrent, { passive: true });
  } else if ('IntersectionObserver' in window) {
    const setActiveSection = (id) => {
      for (const nav of navLists) {
        nav.querySelectorAll('a[href^="#"]').forEach((link) => {
          const isActive = link.getAttribute('href') === `#${id}`;
          link.classList.toggle('target-current', isActive);
          if (isActive) {
            link.setAttribute('aria-current', 'location');
          } else {
            link.removeAttribute('aria-current');
          }
        });
      }
    };

    const spyObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        }
      },
      { rootMargin: '-40% 0px -55% 0px', threshold: 0 }
    );
    mainSections.forEach((sec) => spyObserver.observe(sec));
    setActiveSection(mainSections[0].id);
  }
}

// --- Interactive Tag Filtering & Skill-Node Cross-Highlighting ---
const filterItems = Array.from(document.querySelectorAll('[data-filter-item="true"]'));
const filterButtons = Array.from(document.querySelectorAll('[data-filter-tag]'));
const filterBar = document.getElementById('tag-filter-bar');
const filterLabelEl = document.getElementById('tag-filter-label');
const filterCountEl = document.getElementById('tag-filter-count');
const jumpFilterBtn = document.getElementById('jump-filter-btn');
const clearFilterBtn = document.getElementById('clear-filter-btn');
const filterLiveStatus = document.getElementById('filter-live-status');

function announceFilter(message) {
  if (!filterLiveStatus) return;
  filterLiveStatus.textContent = '';
  requestAnimationFrame(() => {
    filterLiveStatus.textContent = message;
  });
}

function getItemTags(item) {
  const raw = item.getAttribute('data-tags') || '';
  return raw ? raw.split('|') : [];
}

function applyTagFilter(next) {
  activeFilter = next;
  if (!activeFilter) {
    document.body.classList.remove('has-tag-filter');
    filterItems.forEach((item) => item.classList.remove('filter-match'));
    filterButtons.forEach((btn) => btn.setAttribute('aria-pressed', 'false'));
    if (filterBar) filterBar.hidden = true;
    announceFilter('Tag filter cleared.');
    return 0;
  }

  let matches = 0;
  filterItems.forEach((item) => {
    const tags = getItemTags(item);
    const isMatch = tags.some((t) => activeFilter.matcher(t));
    item.classList.toggle('filter-match', isMatch);
    if (isMatch) matches++;
  });

  if (matches === 0) {
    activeFilter = null;
    return 0;
  }

  document.body.classList.add('has-tag-filter');
  filterButtons.forEach((btn) => {
    const tag = btn.getAttribute('data-filter-tag') || '';
    btn.setAttribute('aria-pressed', String(activeFilter.matcher(tag)));
  });

  if (filterLabelEl) filterLabelEl.textContent = activeFilter.label;
  if (filterCountEl) filterCountEl.textContent = `(${matches} ${matches === 1 ? 'match' : 'matches'})`;
  if (filterBar) filterBar.hidden = false;
  announceFilter(`Filtering by ${activeFilter.label}: ${matches} matching ${matches === 1 ? 'entry' : 'entries'}.`);
  return matches;
}

function toggleExactTag(tagKey, tagLabel) {
  if (activeFilter && activeFilter.key === tagKey) {
    applyTagFilter(null);
    return;
  }
  applyTagFilter({
    key: tagKey,
    label: tagLabel,
    matcher: (t) => t === tagKey,
  });
}

const SKILL_TAG_ALIASES = {
  'c / c++': ['c++', 'c'],
  'clojure / cljs': ['clojure', 'clojurescript'],
  'vue.js': ['vue', 'vue.js'],
  'sql / mysql': ['mysql', 'sql'],
  'computer vision': ['computer-vision', 'yolo', 'apriltags'],
  'synthetic data (blender api)': ['synthetic-data', 'blender', 'blender api'],
  'llm orchestration': ['llm', 'local llm'],
  'tts / stt': ['tts', 'stt'],
  'voice interfaces': ['voice'],
  'space systems': ['space', 'satellite', 'tt&c', 'ecss'],
  'telemetry & tracking (tt&c)': ['tt&c'],
  'link resilience': ['tt&c', 'satellite', 'space'],
  'satellite design': ['satellite', 'space', 'ecss'],
  'payment systems': ['emvco', 'visa', 'amex', 'pure', 'ccd', 'testing', 'verification'],
  'emvco / visa / amex l2': ['emvco', 'visa', 'amex'],
  'pure & ccd card testing': ['pure', 'ccd', 'testing'],
  '3d modelling': ['blender', 'blender api', 'parametric-design'],
  'ai & computer vision': ['computer-vision', 'yolo', 'llm', 'local llm', 'synthetic-data'],
  'specialised engineering': ['space', 'satellite', 'tt&c', 'emvco', 'fintech'],
  'web & mobile': ['next.js', 'vue', 'flutter', 'ios', 'tailwind css', 'web'],
  infrastructure: ['aws', 'ec2', 's3', 'apache', 'backend', 'cloudflare'],
  'design & 3d': ['blender', 'parametric-design', 'architecture', 'design'],
  languages: ['c++', 'python', 'clojure', 'clojurescript', 'php'],
};

function filterBySkillName(skillName) {
  const norm = skillName.trim().toLowerCase();
  if (activeFilter && activeFilter.key === `skill:${norm}`) {
    applyTagFilter(null);
    return;
  }
  const aliases = SKILL_TAG_ALIASES[norm] || [norm];
  const matcher = (t) =>
    aliases.includes(t) ||
    t === norm ||
    (norm.length >= 3 && (t.includes(norm) || norm.includes(t)));

  applyTagFilter({
    key: `skill:${norm}`,
    label: skillName,
    matcher,
  });
}

document.addEventListener('click', (e) => {
  const tagBtn = e.target.closest('[data-filter-tag]');
  if (!tagBtn) return;
  const tagKey = tagBtn.getAttribute('data-filter-tag');
  const tagLabel = tagBtn.getAttribute('data-filter-label') || tagKey;
  if (tagKey) toggleExactTag(tagKey, tagLabel);
});

clearFilterBtn?.addEventListener('click', () => applyTagFilter(null));

jumpFilterBtn?.addEventListener('click', () => {
  const firstMatch = document.querySelector('[data-filter-item="true"].filter-match');
  if (!firstMatch) return;
  const parentSection = firstMatch.closest('section[data-reveal="true"]');
  if (parentSection) parentSection.classList.add('is-revealed');
  const behavior = prefersReducedMotion ? 'auto' : 'smooth';
  const offset = window.innerWidth < 768 ? 116 : 64;
  const top = Math.max(0, firstMatch.getBoundingClientRect().top + window.scrollY - offset);
  window.scrollTo({ top, behavior });
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (focusMode) {
    setFocusMode(false, { restoreFocus: true });
  } else if (activeFilter) {
    applyTagFilter(null);
  }
});

// --- Lightweight section reveal via IntersectionObserver ---
const revealSections = document.querySelectorAll('section[data-reveal="true"]');
if (!prefersReducedMotion && 'IntersectionObserver' in window && revealSections.length > 0) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.01 }
  );
  revealSections.forEach((sec) => {
    const rect = sec.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.95) {
      sec.classList.add('is-revealed');
    } else {
      sec.classList.add('reveal-pending');
      io.observe(sec);
    }
  });
}

// --- Deferred WebGL Skills Graph island ---
const mountGraph = async () => {
  const canvas = document.getElementById('skills-graph-canvas');
  if (!canvas) return;
  const { mountSkillsGraph } = await import('./skillsGraph.js');
  graphController = mountSkillsGraph(canvas, {
    initialFocusMode: focusMode,
    onSkillClick: filterBySkillName,
  });
};

if ('requestIdleCallback' in window) {
  window.requestIdleCallback(mountGraph, { timeout: 600 });
} else {
  setTimeout(mountGraph, 120);
}
