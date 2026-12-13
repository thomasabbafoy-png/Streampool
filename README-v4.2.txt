Scrollodex Vibe v4.2 — filter behaviour updates

Changes
- “Skip pre-2005 titles” now excludes both films and TV series when a release year before 2005 is known. Titles without a known year remain eligible.
- “Include non-English” boosts films and series whose recorded original language is not English. It does not exclude English-language titles.
- “Include animation” boosts animated films and series. It does not exclude live-action titles.
- When either inclusion preference is enabled and Format is set to Either, the three picks aim to include at least one film and one TV series whenever both formats are available. This balance is also used when replacing a passed/vetoed card where a suitable replacement exists.
- All five yes/no controls are off by default on a fresh install: Certified Worth It, No Bleakness, Skip pre-2005 titles, Include non-English, and Include animation. Previously saved user preferences are retained.

Data caveats
Wikidata is community maintained. Original-language and animation metadata can be incomplete. “Include non-English” uses recorded original-language metadata, not the language of audio tracks or subtitles. Inclusion preferences increase the ranking of matching titles; they are not exclusive filters.

Files
Open index.html in a browser with internet access. For browsers that block API requests from file:// URLs, serve this folder from a local web server.
