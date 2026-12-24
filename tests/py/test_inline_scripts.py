# -*- coding: utf-8 -*-
"""Every page has the content security policy, and nothing the policy would stop. Run with

    python -m unittest discover -s tests/py
"""
import os
import re
import sys
import unittest
from html.parser import HTMLParser

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from pages import pages  # noqa: E402

POLICY = "script-src 'self' https://js.stripe.com; object-src 'none'; base-uri 'self'"
DATA_TYPES = ('application/json', 'application/ld+json')   # not run, so not stopped


class Page(HTMLParser):
    """problems: what the policy would stop; policy: its text, if it comes before any script."""
    def __init__(self, markup):
        HTMLParser.__init__(self)
        self.problems, self.policy, self.scripts = [], None, 0
        self.feed(markup)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'meta' and (a.get('http-equiv') or '').lower() == 'content-security-policy' and not self.scripts:
            self.policy = a.get('content')
        if tag == 'script' and a.get('type') not in DATA_TYPES:
            self.scripts += 1
            src = a.get('src')
            if not src:
                self.problems.append('a script written into the page (line %d)' % self.getpos()[0])
            elif not re.match(r'/(?!/)|https://js\.stripe\.com/', src):
                self.problems.append('a script from elsewhere: ' + src)
        if tag in ('object', 'embed', 'base'):
            self.problems.append('<%s>' % tag)
        for name, value in attrs:
            if name.startswith('on'):
                self.problems.append('%s= on <%s> (line %d)' % (name, tag, self.getpos()[0]))
            if re.match(r'\s*javascript:', value or '', re.I):
                self.problems.append('a javascript: link (line %d)' % self.getpos()[0])


def read(path):
    with open(path, encoding='utf-8') as f:
        return Page(f.read())


class InlineScripts(unittest.TestCase):
    def test_every_page(self):
        found = [(address, path) for _, address, path in pages()]
        self.assertGreater(len(found), 50)
        for address, path in found + [('/404.html', os.path.join(ROOT, '404.html'))]:
            with self.subTest(page=address):
                page = read(path)
                self.assertEqual(page.policy, POLICY)
                self.assertEqual(page.problems, [])

    def test_what_is_refused(self):
        for bad in ('<script>x()</script>', '<script src="https://example.com/a.js"></script>',
                    '<script src="//example.com/a.js"></script>', '<form onsubmit="return false">',
                    '<a href="javascript:x()">', '<base href="/">'):
            self.assertEqual(len(Page(bad).problems), 1, bad)
        for good in ('<script src="/assets/js/a.js"></script>', '<script type="application/ld+json">{}</script>',
                     '<script async src="https://js.stripe.com/v3/pricing-table.js"></script>'):
            self.assertEqual(Page(good).problems, [], good)


if __name__ == '__main__':
    unittest.main()
