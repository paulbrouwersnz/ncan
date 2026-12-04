# [North Canterbury Athletic Club Incorporated website](https://ncan.nz/)
Replacement site for the North Canterbury Athletic Club Incorporated, a track and field and cross country running club based in Rangiora, New Zealand.

Formerly hosted at www.sporty.co.nz/northcantathletics/

## Intent
- Modernise the website and make it more mobile-friendly.
- No adds
- More dynamic information, e.g. club calendar, results, records, news, etc.
- Bring over as much relevant content as possible from the old site, especially the gallery and history pages.
- Make the club as transparent as possible, e.g. committee members, constitution, financials, etc.

## Challenges
- Establishing a workflow for maintaining the site, especially for non-technical committee members.
- Maintaining the site over time, especially if the original developer is no longer available.
- Keeping calendars and other dynamic content up to date.
- Limiting pages to a manageable number, while still providing enough information for members and the public.

## Notes
- Currently changes are made by emailing the request to paul@brouwers.nz
- ncan.nz domain registered with https://domains.co.nz/.  Cost is around NZ$40/year.
- Hosted on GitHub Pages, which is free for public repositories.
- The site itself is static: JavaScript fetches data from JSON files and renders it in the browser, which keeps it simple and fast.  Tools used to keep the pages in sync are included in the repository; [tools/README.md](tools/README.md) explains each, and how the site is laid out.
- Anything private (athlete pages, results sources, training plan editing, the club admin pages, header photo settings, sign-in) comes from the club's own API at api.ncan.nz, kept in a separate private repository (ncan-api). Nothing private is stored in this public repository.
- Pages keep what they're showing (an athlete's season, filters, one calendar event, one photo) in readable addresses such as `ncan.nz/athlete/#/sam-brown/track/pbs/2025-26`, so links can be shared or printed as QR codes; [Readable addresses](tools/README.md#readable-addresses-deep-links) lists them.
- Shared links to junior training plans, calendar events and records can go through sharing pages on api.ncan.nz, which give Facebook, WhatsApp and Messenger a proper preview card. They're switched on in ncan-api (`NCAN_SHARE_PAGES` in its `.env`, then `./update.sh`); this site uses them whenever the API says they're on.
- Gallery photos are served from the club's NAS at photos.ncan.nz.
- The facebook sync is currently managed with a GitHub action.
