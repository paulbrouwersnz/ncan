# -*- coding: utf-8 -*-
"""Tests for the link names in actions/update-facebook-posts/build-html.py. Run with

    python -m unittest discover -s tests/py
"""
import importlib.util
import os
import unittest

TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..',
                    'actions', 'update-facebook-posts', 'build-html.py')
spec = importlib.util.spec_from_file_location('build_html', TOOL)
B = importlib.util.module_from_spec(spec)
spec.loader.exec_module(B)


class LinkNames(unittest.TestCase):
    def test_share_title_first_then_title(self):
        self.assertEqual(B.page_title('<title>Long name - Site</title>'
                                      '<meta property="og:title" content="Strength &amp; Conditioning">'),
                         'Strength & Conditioning')
        self.assertEqual(B.page_title('<title>\n  Colgate\n Games </title><svg><title>icon</title></svg>'),
                         'Colgate Games')
        self.assertEqual(B.page_title('<p>nothing</p>'), '')

    def test_long_name_is_cut_at_a_word(self):
        name = B.page_title('<title>%s</title>' % ('word ' * 40))
        self.assertLessEqual(len(name), B.MAX_TITLE + 1)
        self.assertTrue(name.endswith('word\u2026'))

    def test_falls_back_to_the_site(self):
        self.assertEqual(B.link_name('https://www.athletics.org.nz/x', fetch=lambda u: ''),
                         'View on athletics.org.nz')
        self.assertEqual(B.link_name('https://ncan.nz/', fetch=lambda u: 'The club'), 'The club')

    def test_facebook_is_not_asked(self):
        def fetch(url):
            self.fail('asked for ' + url)
        for url in ('https://www.facebook.com/x', 'https://m.facebook.com/x', 'https://fb.me/x'):
            self.assertEqual(B.link_name(url, fetch=fetch), 'View on Facebook')

    def test_name_is_escaped(self):
        was, B.link_name = B.link_name, lambda url: '<b>"A" & B</b>'
        try:
            self.assertIn('>&lt;b&gt;&quot;A&quot; &amp; B&lt;/b&gt;</a>', B.render_link('https://ncan.nz/'))
        finally:
            B.link_name = was


if __name__ == '__main__':
    unittest.main()
