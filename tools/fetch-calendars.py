# -*- coding: utf-8 -*-
"""Bring the calendars edited on the calendar editor into the site, at publish time.

    python tools/fetch-calendars.py                   fetch them into assets/calendar/
    python tools/fetch-calendars.py --compare-live    print "true" when the API's
                                                      calendars differ from the live site's

Coaches, the committee and admins edit the club calendars on /admin/calendars/;
the club's API keeps them (GET /v1/calendars, GET /v1/calendars/<slug>.ics). The
Publish site workflow (.github/workflows/pages.yml) runs this before
tools/build-calendar-list.py --page-only, so the published assets/calendar/
carries the API's calendars.json and one .ics per calendar, at the same
addresses phones already subscribe to (https://ncan.nz/assets/calendar/<slug>.ics).
The publish commits nothing; the Refresh calendars workflow
(.github/workflows/calendars.yml) runs this once a week and commits the result,
so the repository's copy, the last resort below, is never far behind.

On the site, assets/js/calendar.js reads the API's calendars as the page loads,
so an edit shows on /calendar/ within a minute; the published files are what it
falls back on when the API can't be reached. Subscribers get a change at the next
publish, which the workflow runs every half hour when the calendars have changed
(--compare-live), plus their own calendar app's refresh time.

It never stops a publish and never publishes half a set. If the API can't be
reached, or its list or any calendar's .ics doesn't look right, the calendars
already on the live site are used instead, so subscribers don't go back to older
ones; they must pass the same checks. If those can't be used either, every file
is left as it is in the repository. A calendar still in the folder but no longer
in the API (deleted on the editor) keeps its file, so a subscriber's link still
answers, but is no longer listed on the page.

Standard library only. See tools/README.md ("Calendars").
"""
import argparse
import io
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAL_DIR = os.path.join(ROOT, 'assets', 'calendar')
MANIFEST = os.path.join(CAL_DIR, 'calendars.json')
API = os.environ.get('CALENDARS_API', 'https://api.ncan.nz/v1/calendars').rstrip('/')
LIVE = os.environ.get('CALENDARS_LIVE', 'https://ncan.nz/assets/calendar/calendars.json')
SLUG = re.compile(r'^[a-z0-9][a-z0-9-]{0,60}$')
COLOUR = re.compile(r'^#[0-9a-fA-F]{6}$')


def warn(words):
    print('::warning::' + words if os.environ.get('GITHUB_ACTIONS') else 'warning: ' + words)


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'ncan-site-publish',
                                               'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=20) as res:
        return res.read().decode('utf-8')


def manifest_entries(listing):
    """The calendars.json entries for the listing's public calendars, in its order.
    Raises ValueError when the listing doesn't look right."""
    cals = listing.get('calendars') if isinstance(listing, dict) else None
    if not isinstance(cals, list) or not cals:
        raise ValueError('no calendars are listed')
    out, seen = [], set()
    for c in cals:
        if not isinstance(c, dict) or c.get('public') is False:
            continue
        slug = c.get('slug') or ''
        if not SLUG.match(slug):
            raise ValueError('a calendar has a bad name: %r' % slug)
        if c.get('file') != slug + '.ics':
            raise ValueError('calendar %s: file %r is not %s.ics' % (slug, c.get('file'), slug))
        if slug in seen:
            raise ValueError('calendar %s is listed twice' % slug)
        seen.add(slug)
        name = (c.get('name') or '').strip()
        if not name:
            raise ValueError('calendar %s has no name' % slug)
        entry = {'file': c['file'], 'name': name}
        if COLOUR.match(c.get('colour') or ''):
            entry['colour'] = c['colour']
        out.append(entry)
    if not out:
        raise ValueError('no public calendars are listed')
    return out


def check_ics(slug, text):
    """Raises ValueError unless text looks like a whole calendar."""
    body = text.strip()
    if not body.startswith('BEGIN:VCALENDAR') or not body.endswith('END:VCALENDAR'):
        raise ValueError('calendar %s: not a whole .ics' % slug)


def live_listing(manifest):
    """The live site's calendars.json as the API would list it: its entries have
    no slug, which is the file's name without .ics."""
    cals = manifest.get('calendars') if isinstance(manifest, dict) else None
    if not isinstance(cals, list):
        raise ValueError('no calendars are listed')
    return dict(manifest, calendars=[
        dict(c, slug=re.sub(r'\.ics$', '', str(c.get('file') or '')))
        for c in cals if isinstance(c, dict)])


def read_feeds(base, entries):
    """{file: text} for every entry, read from the folder at base. Raises unless
    all of them are there and whole."""
    feeds = {}
    for e in entries:
        text = fetch(base + '/' + e['file'])
        check_ics(e['file'][:-4], text)
        feeds[e['file']] = text
    return feeds


def read_api():
    listing = json.loads(fetch(API))
    entries = manifest_entries(listing)
    return listing, entries, read_feeds(API, entries)


def read_live():
    listing = live_listing(json.loads(fetch(LIVE)))
    entries = manifest_entries(listing)
    return listing, entries, read_feeds(LIVE.rsplit('/', 1)[0], entries)


def write(path, text):
    tmp = path + '.tmp'
    with io.open(tmp, 'w', encoding='utf-8', newline='') as f:
        f.write(text)
    os.replace(tmp, path)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--compare-live', action='store_true',
                    help='print "true" if the API\'s calendars differ from the live site\'s')
    args = ap.parse_args()

    if args.compare_live:
        try:
            listing = json.loads(fetch(API))
            manifest_entries(listing)
        except Exception as e:  # noqa: BLE001 - any failure: nothing new to publish
            warn('calendars could not be read from %s (%s)' % (API, e))
            print('false')
            return 0
        try:
            live = json.loads(fetch(LIVE)).get('version')
        except Exception:  # noqa: BLE001 - the live file missing or unreadable
            live = None
        print('true' if live != listing.get('version') else 'false')
        return 0

    # each source is all or nothing: its list and every calendar, or the next one
    source = 'the API'
    try:
        listing, entries, feeds = read_api()
    except Exception as e:  # noqa: BLE001 - any failure: the live site's instead
        warn('calendars could not be read from %s (%s); using those on the live site' % (API, e))
        source = 'the live site'
        try:
            listing, entries, feeds = read_live()
        except Exception as e2:  # noqa: BLE001 - any failure: publish the files as they are
            warn("calendars could not be read from %s either (%s); the repository's files are "
                 'left as they are, and may be out of date' % (LIVE, e2))
            return 0
    version = listing.get('version')

    listed = set(feeds)
    for name in sorted(os.listdir(CAL_DIR)):
        if name.endswith('.ics') and name not in listed:
            warn('calendars: %s is no longer in %s\'s list; its file stays but is not listed'
                 % (name, source))

    changed = 0
    for name, text in feeds.items():
        path = os.path.join(CAL_DIR, name)
        old = None
        if os.path.exists(path):
            with io.open(path, encoding='utf-8', newline='') as f:
                old = f.read()
        if old != text:
            write(path, text)
            changed += 1
    manifest = {'version': version, 'updated': listing.get('updated') or '',
                'source': 'api', 'calendars': entries}
    write(MANIFEST, json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
    print('calendars: version %s from %s, %d calendar(s), %d file(s) changed'
          % (version, source, len(entries), changed))
    return 0


if __name__ == '__main__':
    sys.exit(main())
