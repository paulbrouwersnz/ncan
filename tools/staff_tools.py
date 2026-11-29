# -*- coding: utf-8 -*-
"""The staff tools cards, written from one list (partials/staff-tools.json).

My NCAN (/me/) shows them as its Club tools section, below a person's own
athletes and Your account, between marker comments that tools/sync-partials.py
fills with every group of cards:

    <!-- @tools:me -->  ... generated ...  <!-- /@tools:me -->

(/admin/, which had the same boxes on a page of their own, now only forwards to
/me/.)

Groups are by the job, not by who may use them, so one group can hold a
coach's tool and an admin's. Each group is a <details class="admin-tools__group"
data-lowest="..."> that folds (me.js remembers which on that device), with the
lowest role of any tool in it, and each card for a higher role than that
carries its own data-lowest and a small "Admins" label. me.js hides every
[data-lowest] the signed-in role does not reach (an admin can "View as" a coach
or the committee). Hiding is only for tidiness: each tool's own page, and the
club's API behind it, still refuse anyone below its role.

A tool with a 'panel' is a box holding its own controls rather than a link to
a page: PANELS has their markup (act-as: View as, run by act-as.js).
"""
import html
import io
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIST = os.path.join(ROOT, 'partials', 'staff-tools.json')
RANK = ['coach', 'committee', 'admin']
LABEL = {'admin': 'Admins'}
# each marked page: the role it is written for, and its heading levels (the
# groups sit under the page's "Club tools" heading)
PAGES = {'me': {'role': 'admin', 'group': 'h3', 'tool': 'h4'}}
INDENT = '        '

# the controls inside a panel box, one line each (indented to fit the card)
PANELS = {
    'act-as': [
        '<div class="act-as" id="act-as">',
        '  <p class="act-as__row">',
        '    <label for="act-as-role">View the site as</label>',
        '    <select id="act-as-role">',
        '      <option value="">Myself (admin)</option>',
        '      <option value="coach">A coach</option>',
        '      <option value="committee">The committee</option>',
        '      <option value="family">A family&hellip;</option>',
        '    </select>',
        '  </p>',
        '  <p class="act-as__find" id="act-as-find" hidden>',
        '    <label class="visually-hidden" for="act-as-q">Find a family by email or athlete&rsquo;s name</label>',
        '    <input type="search" id="act-as-q" placeholder="Email or athlete&rsquo;s name" autocomplete="off" maxlength="80">',
        '  </p>',
        '  <ul class="act-as__found" id="act-as-found" hidden></ul>',
        '  <p class="act-as__status" id="act-as-status" role="status"></p>',
        '</div>',
    ],
}


def load(path=LIST):
    with io.open(path, encoding='utf-8') as fh:
        return json.load(fh)


def check(data, exists=None):
    """Problems with the list, as sentences ([] when it is fine). exists(href)
    says whether an address is a page on the site; left out, they aren't checked."""
    out = []
    groups = data.get('groups') or []
    names = [g.get('name') for g in groups]
    if len(set(names)) != len(names):
        out.append('two groups share a name')
    seen = set()
    last = {}          # group -> highest rank listed in it so far
    for t in data.get('tools') or []:
        title = t.get('title') or '(no title)'
        panel = t.get('panel')
        for key in ('title', 'blurb', 'lowest', 'group') + (() if panel else ('href',)):
            if not t.get(key):
                out.append('%s: %s is missing' % (title, key))
        if panel and panel not in PANELS:
            out.append('%s: no panel called %r' % (title, panel))
        if panel and t.get('href'):
            out.append('%s: a panel has no href' % title)
        if t.get('lowest') and t['lowest'] not in RANK:
            out.append('%s: lowest must be one of %s' % (title, ', '.join(RANK)))
        if t.get('group') and t['group'] not in names:
            out.append('%s: no group called %r' % (title, t['group']))
        elif t.get('group') and t.get('lowest') in RANK:
            rank = RANK.index(t['lowest'])
            if rank < last.get(t['group'], 0):
                # the boxes everyone in a group can use come first, then the
                # higher roles' ones, so a coach's list has no gaps
                out.append("%s: a %s tool listed after a higher role's in %s"
                           % (title, t['lowest'], t['group']))
            last[t['group']] = max(rank, last.get(t['group'], 0))
        href = t.get('href') or ''
        if href and not href.startswith('/'):
            out.append('%s: href must start with / (a page on this site)' % title)
        elif href and exists and not exists(href):
            out.append('%s: %s is not a page on the site' % (title, href))
        if href and href in seen:
            out.append('%s: %s is listed twice' % (title, href))
        seen.add(href)
    for name in names:
        if not any(t.get('group') == name for t in data.get('tools') or []):
            out.append('group %r has no tools' % name)
    return out


def lowest(tools):
    """The lowest role any of these tools is for."""
    return RANK[min(RANK.index(t['lowest']) for t in tools)]


def slug(name):
    """"Sign-in and access" -> "sign-in-and-access", for remembering a group's fold."""
    return re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')


def groups_for(data, role):
    """[(group, its lowest role, the tools role reaches)] in list order; empty groups left out."""
    reach = RANK.index(role)
    shown = []
    for g in data['groups']:
        tools = [t for t in data['tools']
                 if t['group'] == g['name'] and RANK.index(t['lowest']) <= reach]
        if tools:
            shown.append((g, lowest(tools), tools))
    return shown


def esc(text):
    return html.escape(text, quote=False)


def tag(role):
    """The small label saying who a box or group is for ("Admins"), or ''."""
    return ' <span class="admin-tools__who">%s</span>' % esc(LABEL[role]) if role in LABEL else ''


def card(t, pad, level, low):
    badge = ''
    if t.get('count'):
        badge = ' <span class="admin-count" id="admin-count-%s" hidden></span>' % esc(t['count'])
    # a tool for a higher role than the rest of its group says so, and is hidden from the rest
    above = t['lowest'] != low
    attrs = ' data-lowest="%s"' % esc(t['lowest']) if above else ''
    label = tag(t['lowest']) if above else ''
    if t.get('panel'):
        lines = [pad + '<article class="card card--panel"%s>' % attrs,
                 pad + '  <div class="card__body">',
                 pad + '    <%s>%s%s%s</%s>' % (level, esc(t['title']), badge, label, level),
                 pad + '    <p>%s</p>' % esc(t['blurb'])]
        lines += [pad + '    ' + line for line in PANELS[t['panel']]]
    else:
        lines = [pad + '<article class="card"%s>' % attrs,
                 pad + '  <div class="card__body">',
                 pad + '    <%s><a class="card__link" href="%s">%s</a>%s%s</%s>'
                 % (level, html.escape(t['href']), esc(t['title']), badge, label, level),
                 pad + '    <p>%s</p>' % esc(t['blurb'])]
    return '\n'.join(lines + [pad + '  </div>', pad + '</article>'])


def render(data, page, nl='\n'):
    """The markup between a page's markers: every group its role reaches, each
    a folding <details> with its lowest role for me.js to show or hide."""
    p = PAGES[page]
    lines = []
    for g, low, tools in groups_for(data, p['role']):
        lines.append(INDENT + '<details class="admin-tools__group" data-lowest="%s" data-group="%s" open>'
                     % (esc(low), slug(g['name'])))
        pad = INDENT + '  '
        lines.append(pad + '<summary class="admin-tools__summary"><%s class="admin-tools__head">%s%s</%s></summary>'
                     % (p['group'], esc(g['name']), tag(low), p['group']))
        lines.append(pad + '<div class="cards">')
        lines.extend(card(t, pad + '  ', p['tool'], low) for t in tools)
        lines.append(pad + '</div>')
        if g.get('more'):
            lines.append(pad + '<p class="admin-tools__note">%s</p>' % esc(g['more']))
        lines.append(INDENT + '</details>')
    return nl + nl.join(nl.join(lines).split('\n')) + nl + INDENT


def apply(text, data):
    """(text with every @tools block it carries rewritten, [blocks changed])."""
    nl = '\r\n' if '\r\n' in text else '\n'
    changed = []
    for page in PAGES:
        open_tag = '<!-- @tools:%s -->' % page
        close_tag = '<!-- /@tools:%s -->' % page
        if open_tag not in text or close_tag not in text:
            continue
        start = text.index(open_tag) + len(open_tag)
        end = text.index(close_tag)
        block = render(data, page, nl)
        if text[start:end] != block:
            text = text[:start] + block + text[end:]
            changed.append('tools:' + page)
    return text, changed
