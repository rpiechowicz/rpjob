"""The portals the offers come from. Each is a module with the same face:

- SOURCE (the key kept in the database), NAME and BASE (what a person sees: the name, the address)
- fetch_list() -> the portal's raw list; list_items(raw) -> ListItem for every IT posting in it
- fetch_detail(external_id, client) -> one posting's raw detail, or None when it is gone
- parse_detail(raw) -> Detail; _client() and pause() for the detail loop
- DETAIL_CATEGORIES: the categories whose details are fetched (None = every one)
- MAX_DETAILS_PER_RUN (optional): at most this many detail pages in one run
"""

from types import ModuleType

from rpjob.sources import jjit, nfj, solid

SOURCES: dict[str, ModuleType] = {m.SOURCE: m for m in (nfj, jjit, solid)}
