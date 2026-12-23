# -*- coding: utf-8 -*-
"""Tests for tools/build-site.py's minify_css. Run with

    python -m unittest discover -s tests/py
"""
import importlib.util
import os
import unittest

TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'tools', 'build-site.py')
spec = importlib.util.spec_from_file_location('build_site', TOOL)
build_site = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build_site)
small = build_site.minify_css


class MinifyCss(unittest.TestCase):
    def test_notes_and_space_go(self):
        self.assertEqual(small('/* a note */\n.a,\n.b {\n  color: red;\n  margin: 0 auto;\n}\n'),
                         '.a,.b{color:red;margin:0 auto}')

    def test_selectors_keep_their_meaning(self):
        self.assertEqual(small('.a :hover { top: 0 }'), '.a :hover{top:0}')
        self.assertEqual(small('.a:hover { top: 0 }'), '.a:hover{top:0}')
        self.assertEqual(small('.a/* note */.b { top: 0 }'), '.a.b{top:0}')
        self.assertEqual(small('.a /* note */ .b { top: 0 }'), '.a .b{top:0}')
        self.assertEqual(small('.a > .b + .c { top: 0 }'), '.a > .b + .c{top:0}')

    def test_calc_keeps_its_spaces(self):
        self.assertEqual(small('a { top: calc(1px + (2px - 3%)) }'), 'a{top:calc(1px + (2px - 3%))}')

    def test_strings_and_addresses_are_untouched(self):
        for kept in ('"a  /* not a note */ ; }"', "'it\\'s {  }'", 'url(data:image/png;base64,AA  ==)',
                     'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 8 8\'%3E /* x */")'):
            self.assertEqual(small('a { b: %s; }' % kept), 'a{b:%s}' % kept)

    def test_media_and_empty_custom_property(self):
        self.assertEqual(small('@media (min-width: 40em) and (hover: none) { a { --x: ; } }'),
                         '@media (min-width:40em) and (hover:none){a{--x: }}')


if __name__ == '__main__':
    unittest.main()
