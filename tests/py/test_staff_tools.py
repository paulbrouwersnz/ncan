# -*- coding: utf-8 -*-
"""Tests for tools/staff_tools.py, the staff tools cards on My NCAN (/me/). Run with

    python -m unittest discover -s tests/py
"""
import copy
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import staff_tools as S  # noqa: E402

DATA = S.load()
ME = S.render(DATA, 'me')
ROLES = {t['title']: t['lowest'] for t in DATA['tools']}


def titles(markup):
    """Every box's title: a link, or a panel's plain heading."""
    return re.findall(r'<h4>(?:<a class="card__link" href="[^"]*">)?([^<]*)', markup)


def heads(markup):
    return re.findall(r'<h3 class="admin-tools__head">([^<]*?)(?: <span|</h3>)', markup)


def groups(markup):
    """[(lowest, markup of that group)] in page order."""
    return re.findall(r'<details class="admin-tools__group" data-lowest="([a-z]+)" data-group="[a-z0-9-]+" open>(.*?)</details>',
                      markup, re.S)


def seen(markup, role):
    """The tools role would see: me.js hides every [data-lowest] it doesn't reach."""
    reach = S.RANK.index(role)
    out = []
    for low, m in groups(markup):
        if S.RANK.index(low) > reach:
            continue
        for card_low, title in re.findall(r'<article class="card[^"]*"(?: data-lowest="([a-z]+)")?>\s*'
                                          r'<div class="card__body">\s*<h4>(?:<a[^>]*>)?([^<]*)', m):
            if not card_low or S.RANK.index(card_low) <= reach:
                out.append(title)
    return out


def exists(href):
    path = href.split('#')[0].strip('/')
    return os.path.exists(os.path.join(ROOT, path, 'index.html'))


class TheList(unittest.TestCase):
    def test_list_is_fine(self):
        self.assertEqual(S.check(DATA, exists), [])

    def test_every_lowest_is_a_role(self):
        for t in DATA['tools']:
            self.assertIn(t['lowest'], S.RANK, t['title'])

    def test_the_groups_are_by_the_job(self):
        self.assertEqual([g['name'] for g in DATA['groups']],
                         ['Athletes', 'Results and meetings', 'Coaching', 'Events', 'Sharing and socials',
                          'Members', 'Committee', 'Sign-in and access'])

    def test_problems_found(self):
        bad = copy.deepcopy(DATA)
        bad['tools'][0]['lowest'] = 'parent'
        bad['tools'][1]['group'] = 'Nowhere'
        bad['tools'][2]['href'] = 'https://example.com/'
        bad['tools'][3]['href'] = '/no-such-page/'
        bad['tools'].append(dict(bad['tools'][4]))    # listed twice
        # a coach's tool after an admin's in the same group
        coach = [x for x in bad['tools'] if x['lowest'] == 'coach' and x['group'] != 'Athletes'][0]
        bad['tools'].append(dict(coach, href='/athletes/x/', group='Sharing and socials'))
        bad['groups'].append({'name': 'Empty'})
        out = ' | '.join(S.check(bad, exists))
        for words in ('lowest must be one of', 'no group called', 'must start with /',
                      'not a page on the site', 'listed twice', "after a higher role's", 'has no tools'):
            self.assertIn(words, out)


class ThePage(unittest.TestCase):
    def test_every_group_and_tool_written(self):
        self.assertEqual(heads(ME), [g['name'] for g in DATA['groups']])
        self.assertEqual(sorted(titles(ME)), sorted(t['title'] for t in DATA['tools']))
        self.assertEqual(sorted(S.PAGES), ['me'])

    def test_groups_fold(self):
        self.assertEqual(re.findall(r'data-group="([a-z0-9-]+)"', ME),
                         [S.slug(g['name']) for g in DATA['groups']])
        self.assertEqual(S.slug('Sign-in and access'), 'sign-in-and-access')
        self.assertEqual(ME.count('<summary class="admin-tools__summary">'), len(DATA['groups']))

    def test_each_group_says_its_lowest_role(self):
        for low, markup in groups(ME):
            self.assertEqual(low, S.lowest([{'lowest': ROLES[t]} for t in titles(markup)]))

    def test_what_each_role_would_see(self):
        self.assertEqual(seen(ME, 'coach'), [t['title'] for t in DATA['tools'] if t['lowest'] == 'coach'])
        committee = seen(ME, 'committee')
        self.assertIn('Club champs review', committee)
        self.assertIn('Club committee', committee)
        self.assertNotIn('Needs a look', committee)
        self.assertEqual(seen(ME, 'admin'), [t['title'] for g in DATA['groups']
                                             for t in DATA['tools'] if t['group'] == g['name']])
        self.assertEqual((len(seen(ME, 'coach')), len(seen(ME, 'committee')), len(seen(ME, 'admin'))), (8, 10, 26))

    def test_admin_only_boxes_say_so(self):
        # in a group coaches see, an admin's box is marked and labelled
        athletes = groups(ME)[0][1]
        self.assertIn('<article class="card" data-lowest="admin">', athletes)
        self.assertIn('Needs a look</a> <span class="admin-count" id="admin-count-review" hidden></span>'
                      ' <span class="admin-tools__who">Admins</span>', athletes)
        self.assertNotIn('Athletes</a> <span class="admin-tools__who">', athletes)
        # a group only admins see says so once, on its heading
        self.assertIn('Members <span class="admin-tools__who">Admins</span></h3>', ME)
        self.assertNotIn('Membership changes</a> <span class="admin-tools__who">', ME)

    def test_view_as_is_a_panel(self):
        self.assertIn('<article class="card card--panel">', ME)
        self.assertIn('<h4>View as</h4>', ME)
        for part in ('id="act-as-role"', 'id="act-as-q"', 'id="act-as-found"', 'id="act-as-status"'):
            self.assertIn(part, ME)
        bad = copy.deepcopy(DATA)
        bad['tools'][-1]['panel'] = 'nothing'
        bad['tools'][-2].pop('href')
        out = ' | '.join(S.check(bad))
        self.assertIn('no panel called', out)
        self.assertIn('href is missing', out)

    def test_count_badges(self):
        for count in ('review', 'recaps', 'shares', 'champs', 'records'):
            self.assertIn('id="admin-count-%s"' % count, ME)

    def test_apply_is_stable(self):
        text = '<div>\n        <!-- @tools:me --><!-- /@tools:me -->\n</div>\n'
        once, changed = S.apply(text, DATA)
        self.assertEqual(changed, ['tools:me'])
        twice, changed = S.apply(once, DATA)
        self.assertEqual((twice, changed), (once, []))

    def test_page_is_in_step(self):
        with open(os.path.join(ROOT, 'me', 'index.html'), encoding='utf-8') as fh:
            text = fh.read()
        self.assertIn('<!-- @tools:me -->', text)
        self.assertEqual(S.apply(text, DATA)[1], [])

    def test_admin_only_forwards(self):
        with open(os.path.join(ROOT, 'admin', 'index.html'), encoding='utf-8') as fh:
            text = fh.read()
        self.assertIn('<meta name="ncan-redirect" content="/me/">', text)
        self.assertNotIn('@tools', text)

    def test_old_pages_are_gone(self):
        for path in ('coaches-tools', 'committee-tools'):
            self.assertFalse(os.path.exists(os.path.join(ROOT, path)), path)


if __name__ == '__main__':
    unittest.main()
