# -*- coding: utf-8 -*-
"""Tests for tools/staff_tools.py, the staff tools cards on /admin/ and /me/. Run with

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
HTML = S.render(DATA, 'admin')
ME = S.render(DATA, 'me')
ROLES = {t['title']: t['lowest'] for t in DATA['tools']}


def titles(markup):
    return re.findall(r'class="card__link" href="[^"]*">([^<]*)</a>', markup)


def heads(markup, level='h2'):
    return re.findall(r'<%s class="admin-tools__head">([^<]*?)(?: <span|</%s>)' % (level, level), markup)


def groups(markup):
    """[(lowest, markup of that group)] in page order."""
    return re.findall(r'<div class="admin-tools__group" data-lowest="([a-z]+)">(.*?)\n\s*</div>(?=\s*(?:<div class="admin-tools__group"|$))',
                      markup, re.S)


def seen(markup, role):
    """The tools role would see: admin.js and me.js hide every [data-lowest] it doesn't reach."""
    reach = S.RANK.index(role)
    out = []
    for low, m in groups(markup):
        if S.RANK.index(low) > reach:
            continue
        for card_low, title in re.findall(r'<article class="card"(?: data-lowest="([a-z]+)")?>.*?class="card__link" href="[^"]*">([^<]*)</a>', m, re.S):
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
        bad['tools'].append(dict(bad['tools'][-1]))   # listed twice
        # a coach's tool after an admin's in the same group
        bad['tools'].append(dict(bad['tools'][5], href='/athletes/x/', group='Sharing and socials'))
        bad['groups'].append({'name': 'Empty'})
        out = ' | '.join(S.check(bad, exists))
        for words in ('lowest must be one of', 'no group called', 'must start with /',
                      'not a page on the site', 'listed twice', "after a higher role's", 'has no tools'):
            self.assertIn(words, out)


class ThePages(unittest.TestCase):
    def test_every_group_and_tool_written(self):
        names = [g['name'] for g in DATA['groups']]
        self.assertEqual(heads(HTML), names)
        self.assertEqual(heads(ME, 'h3'), names)
        for markup in (HTML, ME):
            self.assertEqual(sorted(titles(markup)), sorted(t['title'] for t in DATA['tools']))
        self.assertIn('<h4><a class="card__link"', ME)
        self.assertNotIn('<h3><a class="card__link"', ME)

    def test_each_group_says_its_lowest_role(self):
        for low, markup in groups(HTML):
            self.assertEqual(low, S.lowest([{'lowest': ROLES[t]} for t in titles(markup)]))

    def test_what_each_role_would_see(self):
        for markup in (HTML, ME):
            self.assertEqual(seen(markup, 'coach'), [t['title'] for t in DATA['tools'] if t['lowest'] == 'coach'])
            committee = seen(markup, 'committee')
            self.assertIn('Club champs review', committee)
            self.assertIn('Club committee', committee)
            self.assertNotIn('Needs a look', committee)
            self.assertEqual(seen(markup, 'admin'), [t['title'] for g in DATA['groups']
                                                     for t in DATA['tools'] if t['group'] == g['name']])
        self.assertEqual((len(seen(ME, 'coach')), len(seen(ME, 'committee')), len(seen(ME, 'admin'))), (6, 7, 18))

    def test_admin_only_boxes_say_so(self):
        # in a group coaches see, an admin's box is marked and labelled
        athletes = groups(HTML)[0][1]
        self.assertIn('<article class="card" data-lowest="admin">', athletes)
        self.assertIn('Needs a look</a> <span class="admin-count" id="admin-count-review" hidden></span>'
                      ' <span class="admin-tools__who">Admins</span>', athletes)
        self.assertNotIn('Athletes</a> <span class="admin-tools__who">', athletes)
        # a group only admins see says so once, on its heading
        self.assertIn('Members <span class="admin-tools__who">Admins</span></h2>', HTML)
        self.assertNotIn('Membership changes</a> <span class="admin-tools__who">', HTML)

    def test_count_badge(self):
        for markup in (HTML, ME):
            self.assertIn('id="admin-count-review"', markup)

    def test_apply_is_stable(self):
        text = '<div>\n        <!-- @tools:admin --><!-- /@tools:admin -->\n        <!-- @tools:me --><!-- /@tools:me -->\n</div>\n'
        once, changed = S.apply(text, DATA)
        self.assertEqual(changed, ['tools:admin', 'tools:me'])
        twice, changed = S.apply(once, DATA)
        self.assertEqual((twice, changed), (once, []))

    def test_pages_are_in_step(self):
        for page in ('admin', 'me'):
            with open(os.path.join(ROOT, page, 'index.html'), encoding='utf-8') as fh:
                text = fh.read()
            self.assertIn('<!-- @tools:%s -->' % page, text)
            self.assertEqual(S.apply(text, DATA)[1], [], page)

    def test_old_pages_are_gone(self):
        for path in ('coaches-tools', 'committee-tools'):
            self.assertFalse(os.path.exists(os.path.join(ROOT, path)), path)


if __name__ == '__main__':
    unittest.main()
