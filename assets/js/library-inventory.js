// /athletics-nz-library-inventory/: the library index
(function () {
  'use strict';

  /* The library index -------------------------------------------------
     Everything is read from assets/data/athletics-nz-library-inventory.json.
     The file is a flat list of folders whose "path" carries the nesting
     ("A / B / C"), so the tree is rebuilt here rather than stored twice. */

  var DATA_URL = '/assets/data/athletics-nz-library-inventory.json';
  var SEP = ' / ';

  var out = document.getElementById('lib-out');
  var status = document.getElementById('lib-status');
  var meta = document.getElementById('lib-meta');
  var searchInput = document.getElementById('lib-search');
  var folderSel = document.getElementById('lib-folder');
  var typeSel = document.getElementById('lib-type');
  var expandBtn = document.getElementById('lib-expand');
  var collapseBtn = document.getElementById('lib-collapse');

  var tree = null;
  var allFiles = [];

  /* The inventory reports the real extension (pdf, docx, mp4, png).
     Badges are coloured by family rather than by extension, so a
     format we have not seen before still lands somewhere sensible. */
  var FAMILIES = {
    pdf: ['pdf'],
    doc: ['doc', 'docx', 'odt', 'rtf'],
    sheet: ['xls', 'xlsx', 'csv', 'ods'],
    slides: ['ppt', 'pptx', 'odp'],
    video: ['mp4', 'mov', 'webm', 'avi', 'mkv', 'video'],
    image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'],
    archive: ['zip', 'rar', '7z']
  };

  function familyOf(type) {
    var t = (type || '').toLowerCase();
    for (var name in FAMILIES) {
      if (FAMILIES[name].indexOf(t) !== -1) { return name; }
    }
    return 'other';
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) { node.className = cls; }
    if (text !== undefined && text !== null) { node.textContent = text; }
    return node;
  }

  /* 120607 -> "118 KB". The portal's own "size" string is kept for the
     title attribute; this is the short form for the badge. */
  function humanSize(bytes) {
    if (!bytes) { return ''; }
    if (bytes >= 1024 * 1024 * 1024) { return (bytes / 1073741824).toFixed(1) + ' GB'; }
    if (bytes >= 1024 * 1024) { return Math.round(bytes / 1048576) + ' MB'; }
    return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function prettyDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) { return iso || ''; }
    return Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
  }

  /* Build a nested tree from the flat folder list. A folder may be listed
     without ever appearing as somebody's parent, and a parent may hold no
     files of its own, so nodes are created on demand. */
  function buildTree(folders) {
    var root = { name: '', path: '', children: [], files: [], index: {} };

    function nodeFor(path) {
      if (!path) { return root; }
      var parts = path.split(SEP);
      var node = root;
      var sofar = [];
      parts.forEach(function (part) {
        sofar.push(part);
        var key = sofar.join(SEP);
        if (!node.index[key]) {
          var child = { name: part, path: key, children: [], files: [], index: node.index };
          child.index = {};
          node.index[key] = child;
          node.children.push(child);
        }
        node = node.index[key];
      });
      return node;
    }

    folders.forEach(function (folder) {
      var node = nodeFor(folder.path);
      node.url = folder.url;
      node.folderId = folder.folder_id;
      (folder.files || []).forEach(function (f) {
        var copy = {
          name: f.name,
          type: (f.file_type || 'file').toLowerCase(),
          size: f.size,
          // the capture renamed this field; accept either so an
          // older inventory still renders
          bytes: f.size_bytes || f.size_bytes_approx || 0,
          modified: f.last_modified,
          link: f.url,
          direct: f.link_type === 'direct',
          folderPath: folder.path
        };
        node.files.push(copy);
        allFiles.push(copy);
      });
    });

    return root;
  }

  /* Totals for a node and everything beneath it. */
  function summarise(node) {
    var files = node.files.length;
    var bytes = node.files.reduce(function (s, f) { return s + f.bytes; }, 0);
    node.children.forEach(function (c) {
      var sub = summarise(c);
      files += sub.files;
      bytes += sub.bytes;
    });
    node.totalFiles = files;
    node.totalBytes = bytes;
    return { files: files, bytes: bytes };
  }

  function matches(file, needle, type) {
    if (type && file.type !== type) { return false; }
    if (!needle) { return true; }
    return (file.name + ' ' + file.folderPath).toLowerCase().indexOf(needle) !== -1;
  }

  function buildFile(file) {
    var li = el('li', 'doc lib-file');

    var body = el('div', 'doc__body');
    var h = el('h3', 'doc__title');

    var a = document.createElement('a');
    a.href = file.link;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = file.name;
    if (!file.direct) {
      a.title = 'Opens the portal folder - this one needs a login';
    }
    h.appendChild(a);
    body.appendChild(h);

    var bits = [];
    if (file.size) { bits.push(file.size); }
    if (file.modified) { bits.push('updated ' + prettyDate(file.modified)); }
    if (!file.direct) { bits.push('portal login needed'); }
    var p = el('p', 'doc__meta', bits.join(' · '));
    body.appendChild(p);

    li.appendChild(body);

    var label = file.type && file.type !== 'unknown'
      ? file.type.toUpperCase() : 'FILE';
    var badge = el('span', 'doc__type lib-type lib-type--' + familyOf(file.type),
                   label);
    badge.title = label + ' file';
    li.appendChild(badge);

    return li;
  }

  /* One folder, as a disclosure. Folders start closed so the page opens
     as an outline rather than 252 rows. */
  function buildFolder(node, needle, type, depth) {
    var files = node.files.filter(function (f) { return matches(f, needle, type); });
    var kids = node.children
      .map(function (c) { return buildFolder(c, needle, type, depth + 1); })
      .filter(Boolean);

    if (!files.length && !kids.length) { return null; }

    var shown = files.length + kids.reduce(function (s, k) { return s + k.shown; }, 0);

    var details = el('details', 'lib-folder lib-folder--depth' + Math.min(depth, 3));
    if (needle || type) { details.open = true; }       // a search shows its hits

    var summary = el('summary', 'lib-folder__head');
    var label = el('span', 'lib-folder__name', node.name);
    summary.appendChild(label);

    var count = el('span', 'lib-folder__count',
                   shown + (shown === 1 ? ' file' : ' files'));
    summary.appendChild(count);
    details.appendChild(summary);

    var inner = el('div', 'lib-folder__body');

    if (files.length) {
      var ul = el('ul', 'doc-list lib-list');
      files.forEach(function (f) { ul.appendChild(buildFile(f)); });
      inner.appendChild(ul);
    }
    kids.forEach(function (k) { inner.appendChild(k.node); });

    details.appendChild(inner);
    return { node: details, shown: shown };
  }

  function render() {
    var needle = searchInput.value.trim().toLowerCase();
    var section = folderSel.value;
    var type = typeSel.value;

    out.textContent = '';

    var roots = tree.children.filter(function (c) {
      return !section || c.name === section;
    });

    var total = 0;
    roots.forEach(function (root) {
      var built = buildFolder(root, needle, type, 0);
      if (!built) { return; }
      total += built.shown;
      out.appendChild(built.node);
    });

    if (!total) {
      status.textContent = 'Nothing matches that. Try a different search or section.';
      return;
    }
    status.textContent = total === allFiles.length
      ? 'Showing all ' + allFiles.length + ' files.'
      : 'Showing ' + total + ' of ' + allFiles.length + ' files.';
  }

  function setAll(open) {
    Array.prototype.forEach.call(out.querySelectorAll('details.lib-folder'),
      function (d) { d.open = open; });
  }

  if (!window.fetch) {
    status.textContent = 'This browser cannot load the library index. '
      + 'The data is at ' + DATA_URL + '.';
    return;
  }

  fetch(DATA_URL, { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) { throw new Error('HTTP ' + res.status); }
      return res.json();
    })
    .then(function (data) {
      tree = buildTree(data.folders || []);
      if (!allFiles.length) { throw new Error('no files in the index'); }
      summarise(tree);

      tree.children.forEach(function (c) {
        var opt = document.createElement('option');
        opt.value = c.name;
        opt.textContent = c.name + ' (' + c.totalFiles + ')';
        folderSel.appendChild(opt);
      });

      var types = {};
      allFiles.forEach(function (f) { types[f.type] = (types[f.type] || 0) + 1; });
      Object.keys(types).sort().forEach(function (t) {
        var opt = document.createElement('option');
        opt.value = t;
        opt.textContent = (t === 'unknown' ? 'other' : t) + ' (' + types[t] + ')';
        typeSel.appendChild(opt);
      });

      var parts = [];
      if (data.captured) { parts.push('Captured ' + prettyDate(data.captured)); }
      parts.push(allFiles.length + ' files in ' + (data.folders || []).length + ' folders');
      if (tree.totalBytes) { parts.push(humanSize(tree.totalBytes) + ' in total'); }
      meta.textContent = parts.join(' · ') + '.';

      // the capture says whether it walked the whole library; a
      // partial one must not read as the complete picture
      if (data.complete === false) {
        meta.appendChild(el('strong', 'lib-partial',
          'This capture did not finish, so some folders may be missing.'));
      }

      [folderSel, typeSel].forEach(function (s) {
        s.addEventListener('change', render);
      });
      searchInput.addEventListener('input', render);
      expandBtn.addEventListener('click', function () { setAll(true); });
      collapseBtn.addEventListener('click', function () { setAll(false); });

      render();
    })
    .catch(function (err) {
      status.textContent = 'Sorry, the library index could not be loaded ('
        + err.message + ').';
      expandBtn.disabled = true;
      collapseBtn.disabled = true;
    });
}());
