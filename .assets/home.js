/* Blog homepage only (body.site-home): the "Recently Updated" / "All Notes"
 * tabs, and fuzzy search (title + description + full post content, via
 * .assets/search-index.json) on both of their lists. See home.css for the
 * matching styles and modules/local/org/publish.el's
 * `my/org-generate-search-index' for how the index is built. */
document.addEventListener('DOMContentLoaded', function () {
  enhanceHomeIndex();
  enhanceHomeTabs();
  enhanceRecentList();

  // Shared by both homepage search bars (Recently Updated + All Notes): a
  // per-post {title, description, content} index fetched once from
  // .assets/search-index.json (generated at publish time — see
  // `my/org-generate-search-index' in modules/local/org/publish.el), keyed
  // by each post's href so it can be matched up with its <li>.
  var searchIndexPromise = null;

  function loadSearchIndex(onReady) {
    if (!document.body.classList.contains('site-home')) {
      onReady({});
      return;
    }

    if (!searchIndexPromise) {
      searchIndexPromise = fetch('.assets/search-index.json')
        .then(function (response) { return response.ok ? response.json() : []; })
        .then(function (records) {
          var byUrl = {};
          records.forEach(function (record) { byUrl[record.url] = record; });
          return byUrl;
        })
        .catch(function () { return {}; });
    }

    searchIndexPromise.then(onReady);
  }

  // Subsequence match: every character of TERM appears in WORD in order,
  // possibly with gaps — the usual definition of "fuzzy" (as in fzf-style
  // finders), so a typo'd or abbreviated term ("plcy") still hits "policy".
  // Scoped to a single word (see `matchesQuery') rather than the whole text,
  // since a subsequence check against one long blob of prose is so loose it
  // matches almost anything — e.g. "noising" is trivially a subsequence of
  // "a policy is generated using..." even though the words are unrelated.
  function fuzzyContains(word, term) {
    var from = 0;

    for (var i = 0; i < term.length; i++) {
      from = word.indexOf(term.charAt(i), from);
      if (from === -1) return false;
      from += 1;
    }

    return true;
  }

  function tokenize(text) {
    return text.toLowerCase().split(/[^a-z0-9]+/i).filter(Boolean);
  }

  // Each whitespace-separated word in the query must fuzzy-match at least
  // one whole word in TEXT (order between query words doesn't matter, so
  // "gradient policy" still finds "The Policy Gradient Theorem").
  function matchesQuery(query, text) {
    var terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return true;

    var words = tokenize(text);
    return terms.every(function (term) {
      return words.some(function (word) { return fuzzyContains(word, term); });
    });
  }

  // The <li>'s own text already covers title/date/description (see
  // `my/org-post-entry'); the search index contributes the post's content.
  function searchTextFor(li, searchIndex) {
    var link = li.querySelector('a');
    var href = link && link.getAttribute('href');
    var record = href && searchIndex && searchIndex[href];
    var text = li.textContent || '';

    return record ? text + ' ' + record.content : text;
  }

  // Tags: every post card carries <span class="site-tags" data-tags="a,b">
  // (see `my/org-tags-html' in publish.el). A query can filter on them with
  // `tag:a,b' (spaces around the commas are fine, and several `tag:' tokens
  // merge), alongside ordinary words, which still search title/description/
  // content. A post must carry every listed tag — the same AND the plain
  // search words already use. The filter button in each search bar only
  // rewrites that `tag:' token, so the input text stays the single source
  // of truth for both ways of filtering.
  function postTags(li) {
    var el = li.querySelector('.site-tags');
    var raw = el && el.getAttribute('data-tags');
    return raw ? raw.split(',') : [];
  }

  // Lower-cased tag -> its spelling in #+FILETAGS, across every post.
  var knownTagCache;

  function knownTags() {
    if (!knownTagCache) {
      knownTagCache = new Map();
      document.querySelectorAll('.site-tags').forEach(function (el) {
        (el.getAttribute('data-tags') || '').split(',').forEach(function (tag) {
          var key = tag.toLowerCase();
          if (tag && !knownTagCache.has(key)) knownTagCache.set(key, tag);
        });
      });
    }

    return knownTagCache;
  }

  function parseQuery(raw) {
    var tags = [];
    var text = raw.replace(
      /(^|\s)tags?:([^\s,]*(?:\s*,\s*[^\s,]*)*)/gi,
      function (_, lead, list) {
        list.split(',').forEach(function (tag) {
          var key = tag.trim().toLowerCase();
          if (key && tags.indexOf(key) === -1) tags.push(key);
        });
        return lead;
      });

    return { text: text.replace(/\s+/g, ' ').trim(), tags: tags };
  }

  // Exact (case-insensitive) match on a known tag. A term that isn't one —
  // e.g. `tag:mat' while still typing — matches as a prefix instead, so the
  // list narrows as you type rather than going blank until the name is done.
  function tagMatchesTerm(tag, term) {
    return tag === term || (!knownTags().has(term) && tag.indexOf(term) === 0);
  }

  function matchesTags(filterTags, li) {
    if (!filterTags.length) return true;

    var tags = postTags(li).map(function (tag) { return tag.toLowerCase(); });
    return filterTags.every(function (term) {
      return tags.some(function (tag) { return tagMatchesTerm(tag, term); });
    });
  }

  function matchesPost(parsed, li, searchIndex) {
    return matchesTags(parsed.tags, li) &&
      matchesQuery(parsed.text, searchTextFor(li, searchIndex));
  }

  function markActiveTags(root, filterTags) {
    root.querySelectorAll('.site-tags .site-tag').forEach(function (chip) {
      var tag = chip.textContent.toLowerCase();
      chip.classList.toggle('is-active', filterTags.some(function (term) {
        return tagMatchesTerm(tag, term);
      }));
    });
  }

  // Rewrites INPUT's `tag:' token to TAGS (dropping any half-typed name
  // that isn't a real tag), keeps the rest of the query, and re-runs the
  // search through the input's own listener.
  function setQueryTags(input, tags) {
    var known = knownTags();
    var names = tags
      .filter(function (key) { return known.has(key); })
      .map(function (key) { return known.get(key); });
    var text = parseQuery(input.value).text;

    input.value = names.length
      ? 'tag:' + names.join(',') + ' ' + text
      : text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function toggleQueryTag(input, key) {
    var tags = parseQuery(input.value).tags;
    var at = tags.indexOf(key);

    if (at === -1) tags.push(key);
    else tags.splice(at, 1);
    setQueryTags(input, tags);
  }

  // Clicking a tag chip on a card toggles it in that panel's search.
  document.addEventListener('click', function (e) {
    var chip = e.target.closest && e.target.closest('.site-tags .site-tag');
    var panel = chip && chip.closest('.site-panel');
    var input = panel && panel.querySelector('.site-search');

    if (!input) return;
    e.preventDefault();
    toggleQueryTag(input, chip.textContent.toLowerCase());
  });

  // Wraps SEARCH-INPUT with a filter button inside its right edge, which
  // opens a tag picker. GET-POSTS returns the post <li>s currently in scope
  // — every post for Recently Updated, the open folder's (recursive) posts
  // for All Notes — so the picker only offers tags that can actually match.
  // Returns a `sync(tags)' for the list's filter to call whenever the query
  // changes, including programmatic resets that fire no input event.
  function enhanceTagFilter(searchInput, getPosts) {
    var wrap = document.createElement('div');
    var button = document.createElement('button');
    var badge = document.createElement('span');
    var picker = document.createElement('div');
    var head = document.createElement('div');
    var clearBtn = document.createElement('button');
    var finder = document.createElement('input');
    var options = document.createElement('div');
    var hint = document.createElement('p');
    var selected = [];

    wrap.className = 'site-search-wrap';
    searchInput.parentNode.insertBefore(wrap, searchInput);
    wrap.appendChild(searchInput);

    button.type = 'button';
    button.className = 'site-search-filter';
    button.title = 'Filter by tags';
    button.setAttribute('aria-label', 'Filter by tags');
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', searchInput.id + '-tags');
    button.innerHTML =
      '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<path d="M2.5 3.5h11L9.25 8.6v3.9l-2.5 1.25V8.6L2.5 3.5Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
      '</svg>';
    badge.className = 'site-search-filter-count';
    badge.hidden = true;
    button.appendChild(badge);
    wrap.appendChild(button);

    picker.id = searchInput.id + '-tags';
    picker.className = 'site-tag-picker';
    picker.hidden = true;

    head.className = 'site-tag-picker-head';
    head.innerHTML = '<span>Filter by tags</span>';
    clearBtn.type = 'button';
    clearBtn.className = 'site-tag-picker-clear';
    clearBtn.textContent = 'Clear';
    head.appendChild(clearBtn);

    finder.type = 'search';
    finder.className = 'site-tag-picker-find';
    finder.placeholder = 'Find a tag…';
    finder.autocomplete = 'off';
    finder.spellcheck = false;
    finder.setAttribute('aria-label', 'Find a tag');

    options.className = 'site-tag-picker-options';
    options.setAttribute('role', 'group');
    options.setAttribute('aria-label', 'Tags');

    hint.className = 'site-tag-picker-hint';
    hint.innerHTML =
      'Or type <code>tag:a,b</code> in the search bar. ' +
      'Posts must carry every selected tag.';

    picker.appendChild(head);
    picker.appendChild(finder);
    picker.appendChild(options);
    picker.appendChild(hint);
    wrap.appendChild(picker);

    function renderOptions() {
      var counts = new Map();
      var needle = finder.value.trim().toLowerCase();

      getPosts().forEach(function (li) {
        postTags(li).forEach(function (tag) {
          var key = tag.toLowerCase();
          counts.set(key, (counts.get(key) || 0) + 1);
        });
      });
      // A selected tag stays listed even outside the current scope, so it
      // can always be unticked from here.
      selected.forEach(function (key) {
        if (knownTags().has(key) && !counts.has(key)) counts.set(key, 0);
      });

      var keys = Array.from(counts.keys())
        .filter(function (key) { return !needle || key.indexOf(needle) !== -1; })
        .sort(function (a, b) {
          return counts.get(b) - counts.get(a) || a.localeCompare(b);
        });

      options.innerHTML = '';

      if (!keys.length) {
        var empty = document.createElement('p');
        empty.className = 'site-tag-picker-empty';
        empty.textContent = counts.size ? 'No tags match “' + finder.value.trim() + '”.' : 'No tagged posts here.';
        options.appendChild(empty);
        return;
      }

      keys.forEach(function (key) {
        var option = document.createElement('button');
        option.type = 'button';
        option.className = 'site-tag-option';
        option.dataset.tag = key;
        option.innerHTML = '<span class="name"></span><span class="count"></span>';
        option.querySelector('.name').textContent = knownTags().get(key) || key;
        option.querySelector('.count').textContent = counts.get(key);
        option.addEventListener('click', function () {
          toggleQueryTag(searchInput, key);
        });
        options.appendChild(option);
      });

      markOptions();
    }

    function markOptions() {
      options.querySelectorAll('.site-tag-option').forEach(function (option) {
        option.setAttribute(
          'aria-pressed', String(selected.indexOf(option.dataset.tag) !== -1));
      });
    }

    function open() {
      picker.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      finder.value = '';
      renderOptions();
      finder.focus();
    }

    function close(refocus) {
      picker.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      if (refocus) button.focus();
    }

    button.addEventListener('click', function () {
      if (picker.hidden) open();
      else close();
    });

    clearBtn.addEventListener('click', function () {
      setQueryTags(searchInput, []);
    });

    finder.addEventListener('input', renderOptions);

    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !picker.hidden) {
        e.preventDefault();
        close(true);
      }
    });

    // composedPath, not wrap.contains(e.target): the clicked element may
    // already be detached by the time this runs (e.g. an empty-state
    // message replaced on re-render).
    document.addEventListener('click', function (e) {
      if (!picker.hidden && e.composedPath().indexOf(wrap) === -1) close();
    });

    return {
      sync: function (tags) {
        selected = tags;
        var active = tags.some(function (key) { return knownTags().has(key); });
        button.classList.toggle('is-active', active);
        badge.hidden = !tags.length;
        badge.textContent = tags.length ? String(tags.length) : '';
        clearBtn.disabled = !tags.length;
        markOptions();
      }
    };
  }

  function enhanceRecentList() {
    var BATCH_SIZE = 8;
    var recent = document.querySelector('.site-recent');
    var list = recent && recent.querySelector(':scope > ul.org-ul');
    var items = list ? Array.prototype.slice.call(list.children) : [];
    var searchInput = document.getElementById('site-search-recent');

    if (!items.length) return;

    var lazyEnabled = items.length > BATCH_SIZE;
    var shown = lazyEnabled ? Math.min(BATCH_SIZE, items.length) : items.length;
    var searching = false;
    var sentinel = document.createElement('div');
    sentinel.className = 'site-recent-sentinel';
    sentinel.setAttribute('aria-hidden', 'true');

    var observer = lazyEnabled && new IntersectionObserver(function (entries) {
      if (entries.some(function (entry) { return entry.isIntersecting; })) {
        revealNextBatch();
      }
    }, { rootMargin: '400px' });

    if (lazyEnabled) {
      items.forEach(function (li, index) { li.hidden = index >= BATCH_SIZE; });
      list.parentElement.appendChild(sentinel);
      observer.observe(sentinel);
    }

    function revealNextBatch() {
      items.slice(shown, shown + BATCH_SIZE).forEach(function (li) {
        li.hidden = false;
      });
      shown += BATCH_SIZE;

      if (shown >= items.length) {
        observer.disconnect();
        sentinel.remove();
        return;
      }

      // The observer only fires on enter/exit transitions. If this batch
      // didn't push the sentinel back outside the viewport (+ rootMargin),
      // no further callback will ever come, so keep revealing synchronously.
      if (sentinel.getBoundingClientRect().top < window.innerHeight + 400) {
        revealNextBatch();
      }
    }

    if (!searchInput) return;

    var tagFilter = enhanceTagFilter(searchInput, function () { return items; });
    var emptyNote = document.createElement('p');
    emptyNote.className = 'site-recent-empty';
    emptyNote.hidden = true;
    recent.appendChild(emptyNote);

    var searchIndex = null;
    loadSearchIndex(function (data) {
      searchIndex = data;
      applyFilter(searchInput.value);
    });

    searchInput.addEventListener('input', function () {
      applyFilter(searchInput.value);
    });

    function applyFilter(rawQuery) {
      var parsed = parseQuery(rawQuery);

      tagFilter.sync(parsed.tags);
      markActiveTags(recent, parsed.tags);

      if (!parsed.text && !parsed.tags.length) {
        emptyNote.hidden = true;
        if (searching && lazyEnabled) {
          items.forEach(function (li, index) { li.hidden = index >= shown; });
          if (shown < items.length) {
            list.parentElement.appendChild(sentinel);
            observer.observe(sentinel);
          }
        } else if (searching) {
          items.forEach(function (li) { li.hidden = false; });
        }
        searching = false;
        return;
      }

      // A search shows every match at once — pause the batched reveal so it
      // doesn't fight the search over which items are visible.
      if (!searching && lazyEnabled) {
        observer.disconnect();
        sentinel.remove();
      }
      searching = true;

      var matchCount = 0;
      items.forEach(function (li) {
        li.hidden = !matchesPost(parsed, li, searchIndex);
        if (!li.hidden) matchCount += 1;
      });

      emptyNote.hidden = matchCount > 0;
      emptyNote.textContent = 'No posts match “' + rawQuery.trim() + '”.';
    }
  }

  function enhanceHomeTabs() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.site-tab'));
    var panels = Array.prototype.slice.call(document.querySelectorAll('.site-panel'));

    if (!tabs.length || !panels.length) return;

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var target = tab.dataset.panel;

        tabs.forEach(function (t) {
          var active = t === tab;
          t.classList.toggle('is-active', active);
          t.setAttribute('aria-selected', String(active));
        });

        panels.forEach(function (panel) {
          panel.hidden = panel.dataset.panel !== target;
        });
      });
    });
  }

  // All Notes is a drill-down directory browser: only one folder's contents
  // are ever on screen. Clicking a folder replaces the list with its own
  // children; the bar above (back button + breadcrumb) is the way out; and
  // the search box runs a fuzzy, recursive search scoped to whatever
  // directory is currently open, rendering a flat list of matches (each
  // tagged with its path, since nesting can no longer show where a result
  // lives).
  function enhanceHomeIndex() {
    var searchInput = document.getElementById('site-search-index');
    var panel = document.querySelector('.site-index');
    var rootList = panel && panel.querySelector(':scope > ul.org-ul');

    if (!searchInput || !panel || !rootList) return;

    var backBtn = document.createElement('button');
    var crumbs = document.createElement('nav');
    var bar = document.createElement('div');
    var resultsList = document.createElement('ul');
    var navStack = [{ name: 'All Notes', list: rootList, li: null }];
    var searchIndex = null;

    backBtn.type = 'button';
    backBtn.className = 'site-index-back';
    backBtn.setAttribute('aria-label', 'Back to parent folder');
    backBtn.innerHTML =
      '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<path d="M10 3.5 5.5 8 10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>';
    backBtn.addEventListener('click', function () {
      if (navStack.length > 1) {
        navStack.pop();
        searchInput.value = '';
        showLevel();
      }
    });

    crumbs.className = 'site-index-crumbs';
    crumbs.setAttribute('aria-label', 'Breadcrumb');

    bar.className = 'site-index-bar';
    bar.appendChild(backBtn);
    bar.appendChild(crumbs);
    panel.insertBefore(bar, rootList);

    resultsList.className = 'site-index-results';
    resultsList.hidden = true;
    panel.insertBefore(resultsList, rootList);

    var tagFilter = enhanceTagFilter(searchInput, function () {
      var all = [];
      collectPosts(currentEntry().list, [], all);
      return all.map(function (item) { return item.li; });
    });

    restructureList(rootList);
    showLevel();

    loadSearchIndex(function (data) {
      searchIndex = data;
      applyFilter(searchInput.value);
    });

    searchInput.addEventListener('input', function () {
      applyFilter(searchInput.value);
    });

    function currentEntry() {
      return navStack[navStack.length - 1];
    }

    function renderCrumbs() {
      crumbs.innerHTML = '';

      navStack.forEach(function (entry, i) {
        if (i > 0) {
          var sep = document.createElement('span');
          sep.className = 'site-index-sep';
          sep.setAttribute('aria-hidden', 'true');
          sep.textContent = '/';
          crumbs.appendChild(sep);
        }

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = entry.name;

        if (i === navStack.length - 1) {
          btn.setAttribute('aria-current', 'page');
        } else {
          btn.addEventListener('click', function () {
            navStack = navStack.slice(0, i + 1);
            searchInput.value = '';
            showLevel();
          });
        }

        crumbs.appendChild(btn);
      });

      backBtn.disabled = navStack.length <= 1;
    }

    function showLevel() {
      // Every nested ul.org-ul already exists in the DOM (it's how Org
      // exports the tree) — drill-down just decides which <li>s render.
      // A hidden ancestor blocks all of its descendants no matter what
      // their own `hidden` says, so an ancestor folder's <li> must stay
      // un-hidden (only its own row is hidden) for the current level —
      // however deep — to be reachable at all.
      var activeFolders = new Set(navStack.slice(1).map(function (entry) { return entry.li; }));
      var currentChildren = new Set(currentEntry().list.children);

      panel.querySelectorAll('li').forEach(function (li) {
        var row = li.querySelector(':scope > .row');
        var childUl = li.querySelector(':scope > ul.org-ul');

        if (activeFolders.has(li)) {
          li.hidden = false;
          if (row) row.hidden = true;
          if (childUl) childUl.hidden = false;
        } else if (currentChildren.has(li)) {
          li.hidden = false;
          if (row) row.hidden = false;
          if (childUl) childUl.hidden = true;
        } else {
          li.hidden = true;
        }
      });

      renderCrumbs();
      searchInput.placeholder = 'Search in ' + currentEntry().name + '… (or tag:name)';
      applyFilter(searchInput.value);
    }

    // Folders arrive from Org as "<li>Name (N)<ul>…</ul></li>"; posts as
    // "<li><a><b>Title</b></a> <i>date</i> <span class=site-desc>…</span></li>".
    // Both get restructured once, up front, into the shape the drill-down
    // view and its CSS expect — after which every folder's own click
    // handler is already wired, however deep it's nested.
    function restructureList(ul) {
      Array.prototype.forEach.call(ul.children, function (li) {
        var childUl = li.querySelector(':scope > ul.org-ul');

        if (childUl) {
          restructureFolderLi(li, childUl);
          restructureList(childUl);
        } else {
          restructurePostLi(li);
        }
      });
    }

    function restructureFolderLi(li, childUl) {
      li.classList.add('folder');

      var textNode = Array.prototype.find.call(li.childNodes, function (node) {
        return node.nodeType === Node.TEXT_NODE && /\S/.test(node.textContent);
      });
      var name = '';
      var count = '';

      if (textNode) {
        var match = textNode.textContent.match(/^\s*(.*?)\s*\((\d+)\)\s*$/);
        if (match) {
          name = match[1];
          count = match[2];
        }
      }

      var row = document.createElement('div');
      row.className = 'row folder-row';
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');
      row.innerHTML =
        '<svg class="folder-icon" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<path d="M2.5 5.5a1 1 0 0 1 1-1h4l1.5 2h7.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-9Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>' +
        '</svg>' +
        '<span class="name"></span><span class="count"></span>' +
        '<svg class="enter" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';
      row.querySelector('.name').textContent = name;
      row.querySelector('.count').textContent = count;

      li.insertBefore(row, textNode || childUl);
      if (textNode) textNode.remove();

      function enter() {
        navStack.push({ name: name, list: childUl, li: li });
        searchInput.value = '';
        showLevel();
      }

      row.addEventListener('click', enter);
      row.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enter(); }
      });
    }

    function restructurePostLi(li) {
      li.classList.add('post');

      var link = li.querySelector(':scope > a');
      if (!link) return;

      link.classList.add('row', 'post-row');

      // Move the date inside the link so the whole title+date row is one
      // real hit target; the description stays a separate paragraph after
      // it, so a link inside a description (rare, but it happens) stays
      // its own click target rather than being swallowed by the post link.
      var dateEl = li.querySelector(':scope > i');
      if (dateEl) {
        dateEl.classList.add('date');
        link.appendChild(dateEl);
      }

      var descEl = li.querySelector(':scope > span.site-desc');
      if (descEl) descEl.title = descEl.textContent.trim();
    }

    function collectPosts(ul, relPath, results) {
      Array.prototype.forEach.call(ul.children, function (li) {
        var childUl = li.querySelector(':scope > ul.org-ul');

        if (childUl) {
          var nameEl = li.querySelector(':scope > .folder-row > .name');
          collectPosts(childUl, relPath.concat(nameEl ? nameEl.textContent : ''), results);
        } else {
          results.push({ li: li, relPath: relPath });
        }
      });
    }

    function applyFilter(rawQuery) {
      var query = rawQuery.trim();
      var parsed = parseQuery(query);
      var entry = currentEntry();

      tagFilter.sync(parsed.tags);

      if (!parsed.text && !parsed.tags.length) {
        resultsList.hidden = true;
        entry.list.hidden = false;
        markActiveTags(panel, []);
        return;
      }

      var all = [];
      collectPosts(entry.list, [], all);
      var matches = all.filter(function (item) {
        return matchesPost(parsed, item.li, searchIndex);
      });

      entry.list.hidden = true;
      resultsList.innerHTML = '';
      resultsList.hidden = false;

      if (!matches.length) {
        var empty = document.createElement('li');
        empty.className = 'site-index-empty';
        empty.textContent = 'No posts match “' + query + '” in ' + entry.name + '.';
        resultsList.appendChild(empty);
        return;
      }

      matches.forEach(function (item) {
        var clone = item.li.cloneNode(true);
        // The source <li> (and its row) may be `hidden` in the normal
        // browsing view — e.g. a match two folders deeper than the one
        // being searched — but the clone always needs to render.
        clone.hidden = false;
        var clonedRow = clone.querySelector(':scope > .row');
        if (clonedRow) clonedRow.hidden = false;

        if (item.relPath.length) {
          var tag = document.createElement('span');
          tag.className = 'result-path';
          tag.textContent = item.relPath.join(' / ');
          clone.insertBefore(tag, clone.firstChild);
        }

        resultsList.appendChild(clone);
      });

      markActiveTags(panel, parsed.tags);
    }
  }
});
