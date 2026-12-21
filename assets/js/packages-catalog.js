/*
 * packages-catalog — progressive enhancement for the packages-catalog shortcode.
 *
 * Wires every [data-packages-catalog] root on the page (multiple instances
 * supported; all lookups are scoped to the root, never global ids):
 *   - live package filter with aria-live match announcements, ecosystem /
 *     jump-link visibility sync, retired <details> auto-open + restore, and
 *     bfcache (pageshow) re-application;
 *   - lazy multi-forge write-access ledger on <details data-write-access>:
 *     same-origin JSON only, forge tab filters, organization filter, org
 *     selection with a native <progress> meter, public-only repository
 *     rendering via createElement/textContent (no innerHTML, ever).
 */
(function () {
  'use strict';

  function toArray(list) {
    return Array.prototype.slice.call(list);
  }

  function clear(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function chip(cls, text) {
    var s = document.createElement('span');
    s.className = 'wa__chip ' + cls;
    s.textContent = text;
    return s;
  }

  /* Only absolute http(s) URLs with a hostname and no credentials are ever assigned to anchor hrefs. */
  function httpUrl(u) {
    if (typeof u !== 'string') return null;
    var trimmed = u.trim();
    if (!trimmed) return null;
    try {
      var parsed = new URL(trimmed);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname) return null;
      if (parsed.username || parsed.password) return null;
      return parsed.href;
    } catch (e) {
      return null;
    }
  }

  /* Fetch guard: same-origin http(s) only (relative URLs resolve against the page). */
  function sameOriginUrl(src) {
    if (typeof src !== 'string') return null;
    var trimmed = src.trim();
    if (!trimmed) return null;
    try {
      var parsed = new URL(trimmed, window.location.href);
      if (parsed.origin !== window.location.origin) return null;
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      if (parsed.username || parsed.password) return null;
      return parsed.href;
    } catch (e) {
      return null;
    }
  }

  function cleanHost(host) {
    if (typeof host !== 'string') return null;
    var h = host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (!h || !/^[A-Za-z0-9.-]+$/.test(h)) return null;
    return h;
  }

  function encodePathSegments(path) {
    if (typeof path !== 'string') return null;
    var segs = path.split('/').filter(function (s) { return s.length > 0; });
    if (!segs.length) return null;
    if (segs.some(function (s) { return s === '.' || s === '..'; })) return null;
    return segs.map(encodeURIComponent).join('/');
  }

  function fallbackForgeUrl(host, path) {
    var h = cleanHost(host);
    var p = encodePathSegments(path);
    if (!h || !p) return null;
    return httpUrl('https://' + h + '/' + p);
  }

  function focusWithoutScroll(el) {
    try {
      el.focus({ preventScroll: true });
    } catch (e) {
      el.focus();
    }
  }

  function scrollNearest(el) {
    if (!el || typeof el.scrollIntoView !== 'function') return;
    try {
      el.scrollIntoView({ block: 'nearest' });
    } catch (e) {
      el.scrollIntoView();
    }
  }

  /* ——— live package filter ——— */

  function initFilter(root, syncUrl) {
    var input = root.querySelector('[data-pkg-filter]');
    var status = root.querySelector('[data-pkg-filter-status]');
    var emptyBox = root.querySelector('[data-pkg-filter-empty]');
    var emptyMsg = root.querySelector('[data-pkg-filter-empty-msg]');
    var clearBtn = root.querySelector('[data-pkg-filter-clear]');
    if (!input) return;

    var rows = toArray(root.querySelectorAll('.pkg-row'));
    var ecos = toArray(root.querySelectorAll('.packages-eco'));
    var jump = toArray(root.querySelectorAll('.packages-dist__row, .packages-toc__link'));
    var retired = toArray(root.querySelectorAll('.retired-wa, .retired-reg'));
    var saved = new Map();

    function sectionFor(link) {
      var href = link.getAttribute('href') || '';
      if (href.charAt(0) !== '#') return null;
      var id = href.slice(1);
      if (window.CSS && typeof window.CSS.escape === 'function') id = window.CSS.escape(id);
      try {
        return root.querySelector('#' + id);
      } catch (e) {
        return null;
      }
    }

    function updateUrl(raw) {
      if (!syncUrl) return;
      try {
        var url = new URL(window.location.href);
        if (raw) url.searchParams.set('q', raw);
        else url.searchParams.delete('q');
        if (url.href !== window.location.href && window.history && typeof window.history.replaceState === 'function') {
          window.history.replaceState(null, '', url.href);
        }
      } catch (e) {
        /* ignore restricted history contexts */
      }
    }

    function apply(shouldSyncUrl) {
      var raw = (input.value || '').trim();
      var q = raw.toLowerCase();
      var words = q ? q.split(/\s+/).filter(Boolean) : [];
      var shown = 0;

      rows.forEach(function (row) {
        var hay = (
          (row.getAttribute('data-name') || '') + ' ' +
          (row.getAttribute('data-summary') || '') + ' ' +
          (row.getAttribute('data-ecosystem') || '') + ' ' +
          (row.getAttribute('data-role') || '') + ' ' +
          (row.getAttribute('data-notes') || '')
        ).toLowerCase();
        var ok = !words.length || words.every(function (w) { return hay.indexOf(w) !== -1; });
        row.hidden = !ok;
        if (ok) shown += 1;
      });

      var shownEcos = 0;
      ecos.forEach(function (eco) {
        if (eco.getAttribute('data-ecosystem') === 'upstream') return;
        var hasVisible = Boolean(eco.querySelector('.pkg-row:not([hidden])'));
        eco.hidden = !hasVisible;
        if (hasVisible) shownEcos += 1;
      });

      retired.forEach(function (group) {
        var wrap = group.classList.contains('retired-reg') &&
          group.parentElement &&
          group.parentElement.classList.contains('retired-reg-wrap')
          ? group.parentElement
          : null;
        if (q) {
          if (!saved.has(group)) saved.set(group, group.open);
          var hide = !group.querySelector('.pkg-row:not([hidden])');
          group.hidden = hide;
          if (wrap) wrap.hidden = hide;
          group.open = !hide;
        } else if (saved.has(group)) {
          group.hidden = false;
          if (wrap) wrap.hidden = false;
          group.open = saved.get(group);
          saved['delete'](group);
        }
      });

      jump.forEach(function (link) {
        var section = sectionFor(link);
        if (section) link.hidden = section.hidden;
      });

      if (emptyBox) {
        var noMatch = Boolean(q) && shown === 0;
        emptyBox.hidden = !noMatch;
        if (emptyMsg) {
          emptyMsg.textContent = noMatch ? 'No packages match "' + raw + '".' : '';
        }
      }

      if (status) {
        if (!q) {
          status.textContent = '';
        } else if (shown === 0) {
          status.textContent = 'No matching packages';
        } else if (shownEcos > 1) {
          status.textContent = shown + ' match' + (shown === 1 ? '' : 'es') + ' across ' + shownEcos + ' ecosystems';
        } else {
          status.textContent = shown + ' match' + (shown === 1 ? '' : 'es');
        }
      }

      if (shouldSyncUrl) updateUrl(raw);
    }

    if (syncUrl && !input.value) {
      try {
        var initialQ = new URLSearchParams(window.location.search).get('q');
        if (initialQ) input.value = initialQ;
      } catch (e) {
        /* ignore malformed query string */
      }
    }

    input.addEventListener('input', function () { apply(true); });
    input.addEventListener('keydown', function (event) {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape' && input.value) {
        event.preventDefault();
        input.value = '';
        apply(true);
      } else if (event.key === 'ArrowDown') {
        var firstRow = rows.find(function (row) { return !row.hidden; });
        var firstLink = firstRow ? firstRow.querySelector('.pkg-row__name a, a') : null;
        if (firstLink && typeof firstLink.focus === 'function') {
          event.preventDefault();
          firstLink.focus();
        }
      }
    });
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        input.value = '';
        apply(true);
        focusWithoutScroll(input);
      });
    }
    window.addEventListener('pageshow', function (event) {
      if (event.persisted) apply(false);
    });
    apply(false);
  }

  /* ——— lazy multi-forge write-access ledger ——— */

  function initWriteAccess(details) {
    var dataCache = null;
    var inflight = null;
    var maxOrg = 1;
    var activeKey = null; /* forge:org */
    var forgeFilter = 'all';
    var notablesEmpty = null;
    var reposEmpty = null;

    var notablesHost = details.querySelector('[data-wa-notables]');
    var orgsHost = details.querySelector('[data-wa-orgs]');
    var status = details.querySelector('[data-wa-status]');
    var panel = details.querySelector('[data-wa-repos]');
    var list = details.querySelector('[data-wa-repos-list]');
    var title = details.querySelector('[data-wa-repos-title]');
    var meta = details.querySelector('[data-wa-repos-meta]');
    var orgFilter = details.querySelector('[data-wa-org-filter]');
    var orgSort = details.querySelector('[data-wa-org-sort]');
    var orgEmpty = details.querySelector('[data-wa-org-empty]');
    var orgEmptyMsg = details.querySelector('[data-wa-org-empty-msg]');
    var orgClear = details.querySelector('[data-wa-org-clear]');
    var tabs = details.querySelector('[data-wa-forges]');

    function allOrgs() {
      if (!dataCache) return [];
      var out = [];
      (dataCache.forges || []).forEach(function (f) {
        if (forgeFilter !== 'all' && f.id !== forgeFilter) return;
        (f.orgs || []).forEach(function (o) {
          out.push({
            org: o.org,
            count: o.count || 0,
            public_count: o.public_count,
            private_count: o.private_count || 0,
            forge: f.id,
            host: f.host || o.host,
            url: o.url,
            /* repos array is public-only (private names never ship in JSON) */
            repos: o.repos
          });
        });
      });
      var sortMode = orgSort && orgSort.value === 'alpha' ? 'alpha' : 'count';
      out.sort(function (a, b) {
        if (sortMode === 'alpha') {
          var byName = String(a.org).toLowerCase().localeCompare(String(b.org).toLowerCase());
          if (byName !== 0) return byName;
          return b.count - a.count;
        }
        if (b.count !== a.count) return b.count - a.count;
        return String(a.org).toLowerCase().localeCompare(String(b.org).toLowerCase());
      });
      return out;
    }

    function allNotables() {
      if (!dataCache) return null;
      var out = [];
      (dataCache.forges || []).forEach(function (f) {
        (f.notables || []).forEach(function (n) {
          out.push({
            name: n.name || n.full_name,
            access: n.access || 'write',
            url: n.url,
            forge: n.forge || f.id
          });
        });
      });
      /* back-compat: top-level notables array */
      if (!out.length && dataCache.notables) {
        dataCache.notables.forEach(function (n) {
          out.push({
            name: n.name || n.full_name,
            access: n.access || 'write',
            url: n.url,
            forge: n.forge || 'github'
          });
        });
      }
      out.sort(function (a, b) {
        return String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase());
      });
      return out;
    }

    function ensureNotablesEmpty() {
      if (notablesEmpty || !notablesHost || !notablesHost.parentNode) return;
      notablesEmpty = document.createElement('p');
      notablesEmpty.className = 'wa__empty';
      notablesEmpty.textContent = 'No highlights for this forge.';
      notablesEmpty.hidden = true;
      notablesHost.parentNode.insertBefore(notablesEmpty, notablesHost.nextSibling);
    }

    function renderNotables() {
      if (!notablesHost) return;
      var items = allNotables();
      /* before JSON: filter the static server-rendered rows */
      if (!items) {
        var any = false;
        toArray(notablesHost.querySelectorAll('.wa__row')).forEach(function (row) {
          var f = row.getAttribute('data-forge') || 'github';
          var show = forgeFilter === 'all' || f === forgeFilter;
          row.hidden = !show;
          if (show) any = true;
        });
        ensureNotablesEmpty();
        if (notablesEmpty) notablesEmpty.hidden = any;
        return;
      }
      clear(notablesHost);
      var visible = 0;
      items.forEach(function (n) {
        if (forgeFilter !== 'all' && n.forge !== forgeFilter) return;
        visible += 1;
        var row = document.createElement('div');
        row.className = 'wa__row';
        row.setAttribute('role', 'listitem');
        row.setAttribute('data-forge', n.forge);
        var href = httpUrl(n.url);
        var a;
        if (href) {
          a = document.createElement('a');
          a.href = href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        } else {
          a = document.createElement('span');
        }
        a.className = 'wa__repo';
        a.textContent = n.name;
        row.appendChild(a);
        row.appendChild(chip('wa__chip--forge-' + n.forge, n.forge));
        row.appendChild(chip('wa__chip--' + n.access, n.access));
        notablesHost.appendChild(row);
      });
      ensureNotablesEmpty();
      if (notablesEmpty) notablesEmpty.hidden = visible > 0;
    }

    function renderOrgs(filter) {
      if (!orgsHost) return;
      clear(orgsHost);
      var rawFilter = (filter || '').trim();
      var q = rawFilter.toLowerCase();
      var orgs = allOrgs();
      maxOrg = 1;
      orgs.forEach(function (o) { if (o.count > maxOrg) maxOrg = o.count; });

      var shown = 0;
      orgs.forEach(function (org) {
        if (q && String(org.org).toLowerCase().indexOf(q) === -1) return;
        shown += 1;
        var key = org.forge + ':' + org.org;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'wa__org-row' + (activeKey === key ? ' is-active' : '');
        if (panel && panel.id) btn.setAttribute('aria-controls', panel.id);
        btn.setAttribute('aria-pressed', String(activeKey === key));
        btn.setAttribute('data-key', key);

        var name = document.createElement('span');
        name.className = 'wa__org-name';
        name.textContent = org.org;

        var meter = document.createElement('progress');
        meter.className = 'wa__org-meter';
        meter.max = maxOrg;
        meter.value = org.count;
        meter.setAttribute('aria-hidden', 'true');

        var n = document.createElement('span');
        n.className = 'wa__org-n';
        n.textContent = String(org.count);

        btn.appendChild(name);
        btn.appendChild(chip('wa__chip--forge-' + org.forge, org.forge));
        btn.appendChild(meter);
        btn.appendChild(n);
        btn.addEventListener('click', function () { selectOrg(org); });
        orgsHost.appendChild(btn);
      });

      if (status && dataCache) {
        if (q && (shown > 0 || !orgEmpty)) {
          status.hidden = false;
          status.textContent = shown > 0
            ? 'Showing ' + shown + ' of ' + orgs.length + ' organization' + (orgs.length === 1 ? '' : 's') + ' matching "' + rawFilter + '".'
            : 'No organizations match "' + rawFilter + '".';
        } else {
          status.hidden = true;
          status.textContent = '';
        }
      }

      if (orgEmpty) {
        var noOrgMatch = Boolean(dataCache && q && shown === 0);
        orgEmpty.hidden = !noOrgMatch;
        if (orgEmptyMsg) {
          orgEmptyMsg.textContent = noOrgMatch ? 'No organizations match "' + rawFilter + '".' : '';
        }
      }
    }

    function selectOrg(org) {
      activeKey = org.forge + ':' + org.org;
      toArray(details.querySelectorAll('.wa__org-row')).forEach(function (button) {
        var current = button.getAttribute('data-key') === activeKey;
        button.classList.toggle('is-active', current);
        button.setAttribute('aria-pressed', String(current));
      });

      if (!panel || !list) return;
      panel.hidden = false;
      if (title) title.textContent = org.org;
      if (meta) {
        clear(meta);
        meta.appendChild(chip('wa__chip--forge-' + org.forge, org.forge));
        meta.appendChild(document.createTextNode(' '));
        var host = cleanHost(org.host);
        var href = httpUrl(org.url) || fallbackForgeUrl(host, org.org);
        if (href) {
          var a = document.createElement('a');
          a.href = href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = (host || href.replace(/^https?:\/\//, '').replace(/\/.*$/, '')) + '/' + org.org;
          meta.appendChild(a);
        }
        var pub = org.public_count != null ? org.public_count : (org.repos || []).length;
        var priv = org.private_count || 0;
        var bits = org.count + ' repo' + (org.count === 1 ? '' : 's');
        if (priv > 0) bits += ' · ' + pub + ' public · ' + priv + ' private (not listed)';
        meta.appendChild(document.createTextNode(' · ' + bits));
      }
      if (reposEmpty && reposEmpty.parentNode) {
        reposEmpty.parentNode.removeChild(reposEmpty);
        reposEmpty = null;
      }
      clear(list);
      /* Public names only — private repos exist only as aggregate counts above */
      var publicRows = 0;
      (org.repos || []).forEach(function (repo) {
        if (repo.private) return;
        publicRows += 1;
        var row = document.createElement('div');
        row.className = 'wa__row';
        row.setAttribute('role', 'listitem');
        var rhref = httpUrl(repo.url) || fallbackForgeUrl(org.host, repo.full_name);
        var ra;
        if (rhref) {
          ra = document.createElement('a');
          ra.href = rhref;
          ra.target = '_blank';
          ra.rel = 'noopener noreferrer';
        } else {
          ra = document.createElement('span');
        }
        ra.className = 'wa__repo';
        ra.textContent = repo.name || repo.full_name || '';
        row.appendChild(ra);
        row.appendChild(chip('wa__chip--' + (repo.access || 'write'), repo.access || 'write'));
        list.appendChild(row);
      });
      if (publicRows === 0) {
        list.hidden = true;
        if ((org.private_count || 0) > 0 && list.parentNode) {
          reposEmpty = document.createElement('p');
          reposEmpty.className = 'wa__empty';
          reposEmpty.textContent = org.private_count + ' private ' + (org.private_count === 1 ? 'repository' : 'repositories') + ' (names not listed).';
          list.parentNode.insertBefore(reposEmpty, list.nextSibling);
        }
      } else {
        list.hidden = false;
      }
      if (title) focusWithoutScroll(title);
      scrollNearest(panel);
    }

    function loadWriteAccess() {
      if (dataCache) return Promise.resolve(dataCache);
      if (inflight) return inflight;
      var rawSrc = details.getAttribute('data-write-access-src');
      if (!rawSrc || !rawSrc.trim()) {
        return Promise.resolve(null);
      }
      var src = sameOriginUrl(rawSrc);
      if (!src) {
        if (status) {
          status.hidden = false;
          status.textContent = 'Organization list unavailable.';
        }
        return Promise.resolve(null);
      }
      if (status) {
        status.hidden = false;
        status.textContent = 'Loading…';
      }
      inflight = fetch(src)
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (data) {
          /* back-compat: old single-forge shape */
          if (!data.forges && data.orgs) {
            data.forges = [{
              id: 'github',
              name: 'GitHub',
              host: 'github.com',
              total: data.total,
              org_count: data.org_count,
              notables: data.notables || [],
              orgs: data.orgs
            }];
          }
          dataCache = data;
          if (status) status.hidden = true;
          renderOrgs(orgFilter ? orgFilter.value : '');
          renderNotables();
          return data;
        })
        .catch(function (err) {
          if (status) {
            status.hidden = false;
            status.textContent = 'Could not load list (' + err.message + ').';
          }
          return null;
        })
        .then(function (res) {
          inflight = null;
          return res;
        });
      return inflight;
    }

    if (orgFilter) {
      orgFilter.addEventListener('input', function () {
        renderOrgs(orgFilter.value);
      });
      orgFilter.addEventListener('keydown', function (event) {
        if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.key === 'Escape' && orgFilter.value) {
          event.preventDefault();
          orgFilter.value = '';
          renderOrgs('');
        } else if (event.key === 'ArrowDown' && orgsHost) {
          var firstOrg = orgsHost.querySelector('button.wa__org-row');
          if (firstOrg && typeof firstOrg.focus === 'function') {
            event.preventDefault();
            focusWithoutScroll(firstOrg);
          }
        }
      });
    }

    if (orgSort) {
      orgSort.addEventListener('change', function () {
        renderOrgs(orgFilter ? orgFilter.value : '');
      });
    }

    if (orgClear) {
      orgClear.addEventListener('click', function () {
        if (orgFilter) orgFilter.value = '';
        renderOrgs('');
        if (orgFilter) focusWithoutScroll(orgFilter);
      });
    }

    if (tabs) {
      tabs.addEventListener('click', function (event) {
        var target = event.target;
        var btn = target && target.closest ? target.closest('.wa__forge') : null;
        if (!btn || !tabs.contains(btn)) return;
        forgeFilter = btn.getAttribute('data-forge') || 'all';
        toArray(tabs.querySelectorAll('.wa__forge')).forEach(function (b) {
          var on = b === btn;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        activeKey = null;
        if (panel) panel.hidden = true;
        renderOrgs(orgFilter ? orgFilter.value : '');
        renderNotables();
      });
    }

    details.addEventListener('toggle', function () {
      if (details.open) loadWriteAccess();
    });
    if (details.open) loadWriteAccess();
    return loadWriteAccess;
  }

  function openDetailsForHash(root, rawHash, onOpenDetails) {
    if (!rawHash || rawHash.charAt(0) !== '#') return;
    var id;
    try {
      id = decodeURIComponent(rawHash.slice(1));
    } catch (e) {
      id = rawHash.slice(1);
    }
    if (!id) return;
    var esc = window.CSS && typeof window.CSS.escape === 'function'
      ? window.CSS.escape(id)
      : id.replace(/([^\w-])/g, '\\$1');
    var target = null;
    try {
      target = root.querySelector('#' + esc);
    } catch (e) {
      return;
    }
    if (!target) return;
    var opened = [];
    if (target.tagName && target.tagName.toLowerCase() === 'details') {
      target.open = true;
      opened.push(target);
    } else {
      var childDetails = target.querySelector('details');
      if (childDetails && childDetails.parentElement === target) {
        childDetails.open = true;
        opened.push(childDetails);
      }
    }
    var cur = target.parentElement;
    while (cur && cur !== root) {
      if (cur.tagName && cur.tagName.toLowerCase() === 'details') {
        cur.open = true;
        opened.push(cur);
      }
      cur = cur.parentElement;
    }
    if (typeof onOpenDetails === 'function') {
      opened.forEach(onOpenDetails);
    }
  }

  function initCatalog(root, syncUrl) {
    initFilter(root, syncUrl);
    var loaders = new Map();
    toArray(root.querySelectorAll('details[data-write-access]')).forEach(function (details) {
      loaders.set(details, initWriteAccess(details));
    });
    function onOpenDetails(el) {
      var load = loaders.get(el);
      if (typeof load === 'function') load();
    }
    toArray(root.querySelectorAll('.packages-toc__link, .packages-dist__row')).forEach(function (link) {
      link.addEventListener('click', function () {
        var href = link.getAttribute('href') || '';
        if (href.charAt(0) === '#') openDetailsForHash(root, href, onOpenDetails);
      });
    });
    window.addEventListener('hashchange', function () {
      openDetailsForHash(root, window.location.hash, onOpenDetails);
    });
    if (window.location && window.location.hash) {
      openDetailsForHash(root, window.location.hash, onOpenDetails);
    }
  }

  function boot() {
    var roots = toArray(document.querySelectorAll('[data-packages-catalog]'));
    var syncUrl = roots.length === 1;
    roots.forEach(function (root) { initCatalog(root, syncUrl); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
